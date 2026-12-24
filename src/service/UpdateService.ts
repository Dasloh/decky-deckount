import { Navigation, ServerAPI } from "decky-frontend-lib";
import { SETTINGS, Setting } from "../utils/Settings";
import { t } from "../l10n";

/*
 * Mises à jour depuis les releases GitHub.
 *
 * Chaque release publie update.json (version + empreinte SHA-256 du ZIP).
 * Le plugin compare les versions, puis confie l'installation à Decky : c'est
 * Decky qui demande confirmation, télécharge, vérifie l'empreinte et installe.
 * Rien ne s'installe sans l'accord de l'utilisateur.
 */

/** Remplacé à la compilation par la version de package.json. */
declare const __PLUGIN_VERSION__: string;
export const CURRENT_VERSION: string = __PLUGIN_VERSION__;

const REPO = "https://github.com/Dasloh/decky-deckount";
const MANIFEST_URL = `${REPO}/releases/latest/download/update.json`;
const PLUGIN_NAME = "Deckount";
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 30 * 1000;
/** InstallType.UPDATE dans Decky Loader. */
const INSTALL_TYPE_UPDATE = 2;

export type UpdateInfo = { version: string; sha256: string };
export type UpdateCheck =
  | { status: "available"; update: UpdateInfo }
  | { status: "current" }
  | { status: "failed"; error: string };

const parseVersion = (v: unknown): number[] | null => {
  const m = typeof v === "string" ? v.match(/^(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

/** Vrai si a est strictement plus récente que b. */
export const isNewer = (a: string, b: string): boolean => {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

export const checkForUpdate = async (serverApi: ServerAPI): Promise<UpdateCheck> => {
  try {
    const res = await serverApi.fetchNoCors<{ status: number; body: string }>(MANIFEST_URL, {
      method: "GET",
    });
    if (!res.success) return { status: "failed", error: "GitHub injoignable" };
    if (res.result.status !== 200) return { status: "failed", error: `HTTP ${res.result.status}` };

    const data = JSON.parse(res.result.body);
    if (!parseVersion(data?.version) || !/^[0-9a-f]{64}$/.test(String(data?.sha256))) {
      return { status: "failed", error: "update.json invalide" };
    }
    return isNewer(data.version, CURRENT_VERSION)
      ? { status: "available", update: { version: data.version, sha256: data.sha256 } }
      : { status: "current" };
  } catch (e) {
    return { status: "failed", error: String(e) };
  }
};

/** Ouvre la fenêtre de confirmation de Decky pour installer la mise à jour. */
export const installUpdate = async (update: UpdateInfo): Promise<void> => {
  const backend = (window as any).DeckyBackend;
  if (typeof backend?.call !== "function") throw new Error("DeckyBackend indisponible");
  // L'adresse est construite ici : update.json ne peut pas en imposer une autre.
  const zip = `${REPO}/releases/download/v${update.version}/Deckount.zip`;
  await backend.call(
    "utilities/install_plugin",
    zip,
    PLUGIN_NAME,
    update.version,
    update.sha256,
    INSTALL_TYPE_UPDATE
  );
  try {
    Navigation.CloseSideMenus();
  } catch {
    /* le menu restera simplement ouvert */
  }
};

/** Vérifie peu après le démarrage puis toutes les 6 h ; une notification par version. */
export const startUpdateChecks = (serverApi: ServerAPI): (() => void) => {
  const run = async () => {
    const result = await checkForUpdate(serverApi);
    if (result.status !== "available") return;
    const { version } = result.update;
    if ((await SETTINGS.load(Setting.NOTIFIED_VERSION)) === version) return;
    serverApi.toaster.toast({ title: "Deckount", body: t("update.toast", { v: version }) });
    await SETTINGS.save(Setting.NOTIFIED_VERSION, version);
  };
  const first = setTimeout(run, FIRST_CHECK_MS);
  const timer = setInterval(run, CHECK_EVERY_MS);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
};
