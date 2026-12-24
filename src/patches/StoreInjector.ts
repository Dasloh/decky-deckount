import { ServerAPI } from "decky-frontend-lib";
import { CACHE } from "../utils/Cache";
import { GGResult, ggDealsService } from "../service/GGDealsService";
import { SETTINGS, Setting } from "../utils/Settings";
import { t, setLocale, isRTL } from "../l10n";

/*
 * StoreInjector : pont entre Decky et la webview du magasin Steam.
 *
 * Depuis le client Steam de décembre 2026 (interface en modules ES), l'objet
 * « m_history » que le plugin cherchait dans les modules de Steam n'est plus
 * exporté : l'ancien code s'arrêtait là, sans erreur visible.
 *
 * Nouveau fonctionnement :
 * 1) l'adresse affichée est lue sur l'objet global window.SteamUIStore ;
 * 2) à chaque nouvelle fiche de jeu, on demande les prix à GG.deals ;
 * 3) le backend Python (main.py) retrouve la page et y insère l'encart.
 *
 * L'idée d'injection via le débogueur local vient du projet GPL-3.0
 * « Deckdeals » (Optideck).
 */

const POLL_MS = 500;
const ANCHOR_RETRIES = 8;
const RETRY_MS = 750;
/** Essais pendant lesquels seul l'emplacement demandé est accepté. */
const STRICT_TRIES = 3;
const PRICE_CACHE_MS = 10 * 60 * 1000;

type RenderState = {
  status: "off" | "loading" | "ok" | "nokey" | "notfound" | "error";
  data?: any;
  error?: string;
  diag?: string;
};

const DISPLAY_SETTINGS = [
  Setting.ENABLED,
  Setting.POSITION,
  Setting.SHOW_KEYSHOPS,
  Setting.REGION,
  Setting.LOCALE,
];

type StoreView = { url: string; loading: boolean };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Dernier résultat d'insertion, affiché par le bouton de diagnostic. */
let lastResult = "-";

const isStoreUrl = (url: unknown): url is string =>
  typeof url === "string" && url.startsWith("https://store.steampowered.com/");

/**
 * Lit l'adresse du navigateur du magasin, sans jamais le créer ni le modifier.
 * Tout est optionnel : si Steam renomme un champ, on renvoie null.
 */
const readStoreView = (): StoreView | null => {
  const w = window as any;
  try {
    const b = w.SteamUIStore?.WindowStore?.GamepadUIMainWindowInstance?.m_StoreBrowser;
    if (b && typeof b.m_URL === "string") return { url: b.m_URL, loading: Boolean(b.m_bLoading) };
  } catch {
    /* source indisponible */
  }
  try {
    const all = w.BrowserAndBackstackInstances;
    const b = Array.isArray(all) ? all.find((x: any) => isStoreUrl(x?.m_URL)) : null;
    if (b) return { url: b.m_URL, loading: Boolean(b.m_bLoading) };
  } catch {
    /* source indisponible */
  }
  return null;
};

const appIdFromUrl = (url: string): string | null =>
  isStoreUrl(url) ? url.match(/\/app\/(\d+)(?:[/?#]|$)/)?.[1] ?? null : null;

/** Rapport texte pour le panneau de réglages. */
export const getStoreDiagnostic = async (serverApi: ServerAPI): Promise<string> => {
  const w = window as any;
  const view = readStoreView();
  const res = await serverApi.callPluginMethod<{}, string[]>("store_diag", {});
  const pages = res.success && Array.isArray(res.result) ? res.result : [String(res.result)];
  return [
    `SteamUIStore : ${w.SteamUIStore ? "ok" : "absent"}`,
    `URL : ${view ? view.url.split("?")[0] || "(vide)" : "(introuvable)"}`,
    `App ID : ${(view && appIdFromUrl(view.url)) || "-"}`,
    `Encart : ${lastResult}`,
    ...pages,
  ].join("\n");
};

export const injectStore = (serverApi: ServerAPI) => {
  let stopped = false;
  let currentKey = "";
  // Incrémenté à chaque changement de page : une réponse en retard est ignorée.
  let generation = 0;
  // Page où l'emplacement demandé n'existe pas : inutile de le rechercher encore.
  let fallbackGen = -1;

  const renderBox = async (appId: string, state: RenderState, gen: number): Promise<boolean> => {
    // La langue choisie est appliquée avant de composer les libellés, pour que
    // l'encart suive immédiatement un changement de réglage.
    setLocale(await SETTINGS.load(Setting.LOCALE));

    const showKeyshops = await SETTINGS.load(Setting.SHOW_KEYSHOPS);
    const showKeyshopsBool = showKeyshops !== undefined ? showKeyshops : true;

    const position = (await SETTINGS.load(Setting.POSITION)) || "top";

    // Tous les textes affichés sont traduits côté plugin puis transmis en JSON :
    // le script injecté ne contient aucune chaîne en dur.
    const payload = {
      appId,
      status: state.status,
      data: state.data ?? null,
      error: state.error ?? "",
      diag: state.diag ?? "",
      showKeyshops: showKeyshopsBool,
      position,
      // Passe à true si l'emplacement demandé reste introuvable.
      fallback: false,
      rtl: isRTL(),
      i18n: {
        title: t("store.title"),
        source: t("store.source"),
        loading: t("store.loading"),
        noKey1: t("store.noKey.line1"),
        noKey2: t("store.noKey.line2"),
        notFound: t("store.notFound"),
        currentRetail: t("store.currentRetail"),
        currentKeyshops: t("store.currentKeyshops"),
        lowestRetail: t("store.lowestRetail"),
        lowestKeyshops: t("store.lowestKeyshops"),
        viewOn: t("store.viewOn"),
        unknownError: t("store.unknownError"),
        official: t("store.official"),
        keyshops: t("store.keyshops"),
        low: t("store.low"),
        close: t("store.close"),
      },
    };
    const buildScript = (fallback: boolean) => {
      const payloadJson = JSON.stringify({ ...payload, fallback });
      return `
      (function() {
        try {
          var P = ${payloadJson};
          var T = P.i18n;
          var appId = P.appId;
          var boxId = 'deckount-box-' + appId;

          // Tout encart précédent est retiré, y compris celui d'un autre jeu.
          // Appelé seulement une fois l'emplacement trouvé, pour éviter un clignotement.
          var clearOld = function() {
            document.querySelectorAll('.deckount-injected-module').forEach(function(n) { n.remove(); });
          };
          if (P.status === 'off') { clearOld(); return 'ok off'; }

          var symbols = { EUR: "\\u20AC", USD: "$", GBP: "\\u00A3", PLN: "z\\u0142", CHF: "CHF", SEK: "kr", NOK: "kr", DKK: "kr", CAD: "$", BRL: "R$", AUD: "$" };
          var cur = (P.data && P.data.prices && P.data.prices.currency) ? P.data.prices.currency : "";
          var sym = symbols[cur] || cur;
          var fmt = function(v) {
            if (v === null || v === undefined || v === "") return null;
            if (sym === "$" || sym === "\\u00A3" || sym === "R$") return sym + v;
            return v + " " + sym;
          };

          var escapeHtml = function(value) {
            if (value === null || value === undefined) return '';
            return String(value)
              .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
          };

          // Prix actuel en vert, plus bas historique en gris.
          var CURRENT = '#beee11';
          var LOWEST = '#a3adb8';

          var card = function(label, value, color) {
            var shown = value !== null ? escapeHtml(value) : '<span style="color:#8f98a0;">\\u2014</span>';
            return '<div style="background: rgba(0,0,0,0.25); padding:10px; border-radius:6px; display:flex; flex-direction:column; align-items:center; justify-content:center;">' +
              '<div style="font-size:10px; color:#8f98a0; margin-bottom:4px; text-transform:uppercase; font-weight:bold; letter-spacing:0.5px; text-align:center;">' + escapeHtml(label) + '</div>' +
              '<div style="font-size:16px; color:' + color + '; font-weight:bold;">' + shown + '</div>' +
              '</div>';
          };

          var inner = '';

          if (P.status === 'loading') {
            inner = '<div style="text-align:center; color:#8f98a0; padding:8px;">' + escapeHtml(T.loading) + '</div>';
          } else if (P.status === 'nokey') {
            inner = '<div style="text-align:center; color:#ffcc66; padding:8px; font-size:13px; line-height:1.4;">' +
              escapeHtml(T.noKey1) + '<br>' + escapeHtml(T.noKey2) + '</div>';
          } else if (P.status === 'notfound') {
            inner = '<div style="text-align:center; color:#8f98a0; padding:8px;">' + escapeHtml(T.notFound) + '</div>';
          } else if (P.status === 'error') {
            inner = '<div style="text-align:center; color:#ff7b72; padding:8px; font-size:12px; line-height:1.5;">' +
              escapeHtml(P.error || T.unknownError) +
              (P.diag ? '<div style="color:#8f98a0; font-size:10px; margin-top:6px;">' + escapeHtml(P.diag) + '</div>' : '') +
              '</div>';
          } else if (P.status === 'ok' && P.data) {
            var pr = P.data.prices;
            var cols = P.showKeyshops ? '1fr 1fr' : '1fr';
            var grid = '<div style="display:grid; grid-template-columns:' + cols + '; gap:10px; margin-bottom:10px;">';
            grid += card(T.currentRetail, fmt(pr.currentRetail), CURRENT);
            if (P.showKeyshops) grid += card(T.currentKeyshops, fmt(pr.currentKeyshops), CURRENT);
            grid += card(T.lowestRetail, fmt(pr.historicalRetail), LOWEST);
            if (P.showKeyshops) grid += card(T.lowestKeyshops, fmt(pr.historicalKeyshops), LOWEST);
            grid += '</div>';
            inner = grid;
          }

          var linkHtml = '';
          if (P.status === 'ok' && P.data && P.data.url) {
            linkHtml = '<a class="btn_blue_steamui btn_medium" href="' + escapeHtml(P.data.url) + '" target="_blank" ' +
              'style="display:block; padding:6px 12px; font-size:13px; text-align:center; text-decoration:none; color:white; border-radius:2px;">' +
              '<span>' + escapeHtml(T.viewOn) + '</span></a>';
          }

          if (P.position === 'floating') {
            // Bandeau fixe en bas de page, avec une cale pour ne rien masquer.
            var group = function(label, now, low) {
              return '<div style="display:flex; flex-direction:column; line-height:1.3; white-space:nowrap;">' +
                '<span style="font-size:11px; color:#8f98a0;">' + escapeHtml(label) + '</span>' +
                '<span><b style="font-size:17px; color:' + CURRENT + ';">' + escapeHtml(now === null ? '\\u2014' : now) + '</b>' +
                '<span style="font-size:12px; color:' + LOWEST + '; margin-inline-start:8px;">' + escapeHtml(T.low) + ' ' + escapeHtml(low === null ? '\\u2014' : low) + '</span></span>' +
                '</div>';
            };
            var content = inner;
            if (P.status === 'ok' && P.data) {
              var p2 = P.data.prices;
              content = group(T.official, fmt(p2.currentRetail), fmt(p2.historicalRetail));
              if (P.showKeyshops) content += group(T.keyshops, fmt(p2.currentKeyshops), fmt(p2.historicalKeyshops));
            }

            var bar = document.createElement('div');
            bar.id = boxId;
            bar.className = 'deckount-injected-module';
            bar.setAttribute('dir', P.rtl ? 'rtl' : 'ltr');
            bar.style.cssText = 'position:fixed; bottom:0; left:0; right:0; z-index:1000; box-sizing:border-box; display:flex; align-items:center; gap:24px; padding:8px 16px; background:rgba(23,29,37,0.97); border-top:1px solid #3d4450; color:#fff; font-family:"Motiva Sans", Arial, sans-serif;';
            bar.innerHTML =
              '<div style="display:flex; flex-direction:column; line-height:1.3; white-space:nowrap;"><b style="font-size:14px;">' + escapeHtml(T.title) + '</b><span style="font-size:11px; color:#8f98a0;">' + escapeHtml(T.source) + '</span></div>' +
              '<div style="flex:1; display:flex; align-items:center; justify-content:center; gap:32px;">' + content + '</div>' +
              (linkHtml ? '<div style="flex:none;">' + linkHtml + '</div>' : '') +
              '<button type="button" class="deckount-close" style="flex:none; width:36px; height:36px; border:0; border-radius:2px; background:transparent; color:#8f98a0; font-size:22px; line-height:1; cursor:pointer;">\\u00D7</button>';
            var closeButton = bar.querySelector('.deckount-close');
            closeButton.setAttribute('aria-label', T.close);

            var spacer = document.createElement('div');
            spacer.className = 'deckount-injected-module';
            spacer.style.height = '64px';
            closeButton.addEventListener('click', function() { bar.remove(); spacer.remove(); });

            clearOld();
            document.body.appendChild(spacer);
            document.body.appendChild(bar);
            return 'ok floating';
          }

          var wrapperDiv = document.createElement('div');
          wrapperDiv.id = boxId;
          wrapperDiv.className = 'deckount-injected-module' + (P.position === 'top' ? '' : ' game_area_purchase_game_wrapper');
          wrapperDiv.style.margin = '20px 0';
          // Sens d'écriture : l'arabe s'affiche de droite à gauche.
          wrapperDiv.setAttribute('dir', P.rtl ? 'rtl' : 'ltr');
          wrapperDiv.innerHTML =
            '<div class="game_area_purchase_game" style="background:#3b5a7280; padding:16px; border-radius:4px;">' +
              '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">' +
                '<h2 class="title" style="color:#fff; font-size:18px; margin:0;">' + escapeHtml(T.title) + '</h2>' +
                '<span style="color:#8f98a0; font-size:12px;">' + escapeHtml(T.source) + '</span>' +
              '</div>' + inner + linkHtml +
            '</div>';

          if (P.position === 'top') {
            // Le carrousel d'images : version Deck, puis version bureau.
            var media = [
              '[data-featuretarget="gamehighlight-gamepadcarousel"]',
              '[data-featuretarget="gamehighlight-desktopcarousel"]',
              '#highlight_player_area'
            ];
            for (var m = 0; m < media.length; m++) {
              var el = document.querySelector(media[m]);
              if (!el || !el.parentElement || !el.getClientRects().length) continue;
              // Dans une rangée horizontale, on se place sous toute la rangée.
              for (var up = 0; up < 3; up++) {
                var ps = getComputedStyle(el.parentElement);
                var row = ps.display.indexOf('flex') !== -1 && ps.flexDirection.indexOf('row') === 0;
                if (!row || el.parentElement === document.body) break;
                el = el.parentElement;
              }
              wrapperDiv.style.clear = 'both';
              if (document.documentElement.classList.contains('GamepadMode')) {
                wrapperDiv.style.margin = '12px var(--gpSpace-Gutter, 24px)';
              }
              clearOld();
              el.insertAdjacentElement('afterend', wrapperDiv);
              return 'ok ' + media[m];
            }
            if (!P.fallback) return 'no-anchor';
          }

          // Sur le Deck, Steam masque #game_area_purchase et redessine l'achat
          // juste au-dessus : l'encart arrive donc sous les options d'achat.
          var anchors = ['#game_area_purchase', '.game_area_purchase', '#game_area_description', '.game_area_description'];
          for (var i = 0; i < anchors.length; i++) {
            var anchor = document.querySelector(anchors[i]);
            if (anchor && anchor.parentNode) {
              clearOld();
              anchor.parentNode.insertBefore(wrapperDiv, anchor);
              return 'ok ' + anchors[i];
            }
          }
          return 'no-anchor';
        } catch (e) { return 'js-error: ' + e; }
      })();
    `;
    };

    for (let i = 0; i <= ANCHOR_RETRIES; i++) {
      if (stopped || gen !== generation) return false;
      const res = await serverApi.callPluginMethod<{}, string>("store_inject", {
        app_id: appId,
        expression: buildScript(i >= STRICT_TRIES || fallbackGen === gen),
      });
      lastResult = `${appId} ${state.status} : ${String(res.result)}`;
      if (res.success && String(res.result).startsWith("ok")) {
        if (i >= STRICT_TRIES) fallbackGen = gen;
        return true;
      }
      // Page pas encore prête : on laisse le temps au contenu d'arriver.
      await sleep(RETRY_MS);
    }
    return false;
  };

  // Changer d'affichage ne redemande pas les prix à GG.deals.
  const priceCache = new Map<string, { at: number; result: GGResult }>();
  const getPrices = async (appId: string): Promise<GGResult> => {
    const key = `${appId}|${await SETTINGS.load(Setting.REGION)}`;
    const hit = priceCache.get(key);
    if (hit && Date.now() - hit.at < PRICE_CACHE_MS) return hit.result;
    const result = await ggDealsService.getPrices(appId);
    if (result.data) priceCache.set(key, { at: Date.now(), result });
    return result;
  };

  const showPrices = async (appId: string, gen: number) => {
    try {
      if (!(await SETTINGS.load(Setting.ENABLED))) {
        await renderBox(appId, { status: "off" }, gen);
        return;
      }
      if (!(await renderBox(appId, { status: "loading" }, gen))) return;

      const result = await getPrices(appId);
      if (result.data) {
        await renderBox(appId, { status: "ok", data: result.data }, gen);
      } else if (result.error === "NO_KEY") {
        await renderBox(appId, { status: "nokey" }, gen);
      } else if (result.error === "NOT_FOUND") {
        await renderBox(appId, { status: "notfound" }, gen);
      } else {
        await renderBox(appId, { status: "error", error: result.error, diag: result.diag }, gen);
      }
    } catch (e) {
      lastResult = `${appId} : ${e}`;
    }
  };

  const tick = () => {
    const view = readStoreView();
    // Pendant un chargement la clé est vidée : recharger la même fiche
    // réaffiche donc bien l'encart.
    const appId = view && !view.loading ? appIdFromUrl(view.url) : null;
    // Les réglages d'affichage font partie de la clé : les changer pendant
    // qu'une fiche est ouverte met l'encart à jour aussitôt.
    const key =
      appId && view
        ? [view.url.split("#")[0], ...DISPLAY_SETTINGS.map((k) => String(CACHE.getValue(k)))].join("|")
        : "";
    if (key === currentKey) return;

    currentKey = key;
    generation++;
    CACHE.setValue(CACHE.APP_ID_KEY, appId ?? "");
    if (appId) showPrices(appId, generation);
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  Promise.all(DISPLAY_SETTINGS.map((k) => SETTINGS.load(k)))
    .catch(() => undefined)
    .then(() => {
      if (!stopped) timer = setInterval(tick, POLL_MS);
    });

  return () => {
    stopped = true;
    if (timer !== undefined) clearInterval(timer);
    CACHE.setValue(CACHE.APP_ID_KEY, "");
  };
};
