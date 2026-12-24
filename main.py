import asyncio
import json
import os
import re
from urllib.parse import urlparse

import decky_plugin
from settings import SettingsManager

settingsDir = os.environ["DECKY_PLUGIN_SETTINGS_DIR"]
settings = SettingsManager(name="settings", settings_directory=settingsDir)
settings.read()

# --- Accès à la page du magasin -------------------------------------------
#
# Steam expose un débogueur Chromium local. Depuis le client de décembre 2026,
# la liste /json peut annoncer pour la page du magasin l'adresse avec laquelle
# la vue a été créée (steamloopback.host) au lieu de l'adresse affichée.
# On demande donc à chaque page sa vraie adresse avant d'y toucher.

DEBUGGER = "http://localhost:8080"
STORE_HOST = "store.steampowered.com"
IGNORED_TYPES = ("iframe", "worker", "service_worker", "shared_worker")
PROBE_TIMEOUT = 2.0
EVAL_TIMEOUT = 5.0


def _is_store_app(url, app_id):
    """Vrai si l'adresse est la fiche du jeu demandé, sur le vrai magasin."""
    try:
        parsed = urlparse(url or "")
    except ValueError:
        return False
    if parsed.scheme != "https" or parsed.hostname != STORE_HOST:
        return False
    match = re.search(r"/app/(\d+)(?:/|$)", parsed.path)
    return bool(match) and match.group(1) == app_id


def _short_url(url):
    """Adresse sans ses paramètres, pour le diagnostic."""
    try:
        parsed = urlparse(url or "")
    except ValueError:
        return "?"
    return "{}{}".format(parsed.netloc or parsed.scheme, parsed.path)[:70]


async def _list_pages(session):
    async with session.get(DEBUGGER + "/json") as res:
        targets = json.loads(await res.text())
    return [
        t for t in targets
        if t.get("webSocketDebuggerUrl") and t.get("type") not in IGNORED_TYPES
    ]


async def _evaluate(session, ws_url, expression, timeout):
    """Exécute du JavaScript dans une page et renvoie sa valeur."""
    async def run():
        async with session.ws_connect(ws_url, max_msg_size=0) as ws:
            await ws.send_json({
                "id": 1,
                "method": "Runtime.evaluate",
                "params": {"expression": expression, "returnByValue": True},
            })
            async for message in ws:
                data = json.loads(message.data)
                if data.get("id") == 1:
                    return data.get("result", {}).get("result", {}).get("value")
        return None

    return await asyncio.wait_for(run(), timeout)


async def _live_url(session, target):
    try:
        value = await _evaluate(
            session, target["webSocketDebuggerUrl"], "location.href", PROBE_TIMEOUT
        )
        return value if isinstance(value, str) else ""
    except Exception:
        return ""


class Plugin:
    async def _main(self):
        decky_plugin.logger.info("Deckount charge")

    async def _unload(self):
        decky_plugin.logger.info("Deckount decharge")

    async def _migration(self):
        pass

    async def settings_load(self, key: str, defaults):
        return settings.getSetting(key, defaults)

    async def settings_save(self, key: str, value):
        # On journalise le nom du réglage, jamais sa valeur (clé API).
        decky_plugin.logger.info("Set {}".format(key))
        return settings.setSetting(key, value)

    async def store_inject(self, app_id: str, expression: str):
        """Exécute l'encart dans la fiche du jeu app_id, et nulle part ailleurs."""
        app_id = str(app_id)
        if not re.fullmatch(r"\d{1,12}", app_id):
            return "bad-app-id"
        try:
            # Fourni par Decky. Importé ici pour qu'un éventuel problème
            # n'empêche jamais les réglages de se charger.
            import aiohttp

            async with aiohttp.ClientSession() as session:
                pages = await _list_pages(session)
                urls = await asyncio.gather(*[_live_url(session, p) for p in pages])
                found = False
                last = None
                for page, url in zip(pages, urls):
                    if not _is_store_app(url, app_id):
                        continue
                    found = True
                    last = await _evaluate(
                        session, page["webSocketDebuggerUrl"], expression, EVAL_TIMEOUT
                    )
                    if isinstance(last, str) and last.startswith("ok"):
                        return last
                if not found:
                    return "no-page"
                return str(last)
        except Exception as e:
            decky_plugin.logger.error("store_inject: {!r}".format(e))
            return "error: {!r}".format(e)

    async def store_diag(self):
        """Liste les pages vues par le débogueur (adresses sans paramètres)."""
        try:
            import aiohttp

            async with aiohttp.ClientSession() as session:
                pages = await _list_pages(session)
                urls = await asyncio.gather(*[_live_url(session, p) for p in pages])
                return [
                    "{} | {} -> {}".format(
                        str(p.get("title", ""))[:30],
                        _short_url(p.get("url")),
                        _short_url(u) if u else "(pas de reponse)",
                    )
                    for p, u in zip(pages, urls)
                ]
        except Exception as e:
            return ["error: {!r}".format(e)]
