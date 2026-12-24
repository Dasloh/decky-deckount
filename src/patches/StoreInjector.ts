import { ServerAPI } from "decky-frontend-lib";
import { CACHE } from "../utils/Cache";
import { ggDealsService } from "../service/GGDealsService";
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

type RenderState = {
  status: "loading" | "ok" | "nokey" | "notfound" | "error";
  data?: any;
  error?: string;
  diag?: string;
};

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

  const renderBox = async (appId: string, state: RenderState, gen: number): Promise<boolean> => {
    // La langue choisie est appliquée avant de composer les libellés, pour que
    // l'encart suive immédiatement un changement de réglage.
    setLocale(await SETTINGS.load(Setting.LOCALE));

    const showKeyshops = await SETTINGS.load(Setting.SHOW_KEYSHOPS);
    const showKeyshopsBool = showKeyshops !== undefined ? showKeyshops : true;

    // Tous les textes affichés sont traduits côté plugin puis transmis en JSON :
    // le script injecté ne contient aucune chaîne en dur.
    const payload = {
      appId,
      status: state.status,
      data: state.data ?? null,
      error: state.error ?? "",
      diag: state.diag ?? "",
      showKeyshops: showKeyshopsBool,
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
      },
    };
    const payloadJson = JSON.stringify(payload);

    const js = `
      (function() {
        try {
          var P = ${payloadJson};
          var T = P.i18n;
          var appId = P.appId;
          var boxId = 'deckount-box-' + appId;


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

          var card = function(label, value, accent) {
            var color = accent ? '#beee11' : '#fff';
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
            grid += card(T.currentRetail, fmt(pr.currentRetail), false);
            if (P.showKeyshops) grid += card(T.currentKeyshops, fmt(pr.currentKeyshops), false);
            grid += card(T.lowestRetail, fmt(pr.historicalRetail), true);
            if (P.showKeyshops) grid += card(T.lowestKeyshops, fmt(pr.historicalKeyshops), true);
            grid += '</div>';
            inner = grid;
          }

          var linkHtml = '';
          if (P.status === 'ok' && P.data && P.data.url) {
            linkHtml = '<a class="btn_blue_steamui btn_medium" href="' + escapeHtml(P.data.url) + '" target="_blank" ' +
              'style="display:block; padding:6px 12px; font-size:13px; text-align:center; text-decoration:none; color:white; border-radius:2px;">' +
              '<span>' + escapeHtml(T.viewOn) + '</span></a>';
          }

          var wrapperDiv = document.createElement('div');
          wrapperDiv.id = boxId;
          wrapperDiv.className = 'game_area_purchase_game_wrapper deckount-injected-module';
          wrapperDiv.style.marginTop = '20px';
          wrapperDiv.style.marginBottom = '20px';
          // Sens d'écriture : l'arabe s'affiche de droite à gauche.
          wrapperDiv.setAttribute('dir', P.rtl ? 'rtl' : 'ltr');
          wrapperDiv.innerHTML =
            '<div class="game_area_purchase_game" style="background:#3b5a7280; padding:16px; border-radius:4px;">' +
              '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">' +
                '<h2 class="title" style="color:#fff; font-size:18px; margin:0;">' + escapeHtml(T.title) + '</h2>' +
                '<span style="color:#8f98a0; font-size:12px;">' + escapeHtml(T.source) + '</span>' +
              '</div>' + inner + linkHtml +
            '</div>';

          // Tout encart précédent est retiré, y compris celui d'un autre jeu.
          document.querySelectorAll('.deckount-injected-module').forEach(function(n) { n.remove(); });

          var anchors = ['#game_area_purchase', '.game_area_purchase', '#game_area_description', '.game_area_description'];
          for (var i = 0; i < anchors.length; i++) {
            var anchor = document.querySelector(anchors[i]);
            if (anchor && anchor.parentNode) {
              anchor.parentNode.insertBefore(wrapperDiv, anchor);
              return 'ok ' + anchors[i];
            }
          }
          return 'no-anchor';
        } catch (e) { return 'js-error: ' + e; }
      })();
    `;

    for (let i = 0; i <= ANCHOR_RETRIES; i++) {
      if (stopped || gen !== generation) return false;
      const res = await serverApi.callPluginMethod<{}, string>("store_inject", {
        app_id: appId,
        expression: js,
      });
      lastResult = `${appId} ${state.status} : ${String(res.result)}`;
      if (res.success && String(res.result).startsWith("ok")) return true;
      // Page pas encore prête : on laisse le temps au contenu d'arriver.
      await sleep(RETRY_MS);
    }
    return false;
  };

  const showPrices = async (appId: string, gen: number) => {
    try {
      if (!(await SETTINGS.load(Setting.ENABLED))) return;
      if (!(await renderBox(appId, { status: "loading" }, gen))) return;

      const result = await ggDealsService.getPrices(appId);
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
    const key = appId && view ? view.url.split("#")[0] : "";
    if (key === currentKey) return;

    currentKey = key;
    generation++;
    CACHE.setValue(CACHE.APP_ID_KEY, appId ?? "");
    if (appId) showPrices(appId, generation);
  };

  const timer = setInterval(tick, POLL_MS);
  tick();

  return () => {
    stopped = true;
    clearInterval(timer);
    CACHE.setValue(CACHE.APP_ID_KEY, "");
  };
};
