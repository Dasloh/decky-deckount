import { ServerAPI } from "decky-frontend-lib";
import { CACHE } from "./Cache";

export enum Setting {
  ENABLED = "enabled",
  API_KEY = "apiKey",
  REGION = "region",
  SHOW_KEYSHOPS = "showKeyshops",
  LOCALE = "locale",
  POSITION = "position",
  NOTIFIED_VERSION = "notifiedVersion",
}

/**
 * Nettoie une clé API saisie à la main / collée.
 *
 * Le clavier virtuel du Steam Deck et les copier-coller depuis un navigateur
 * introduisent très souvent espaces, retours ligne, espaces insécables,
 * caractères de largeur nulle ou guillemets — tout cela provoque un
 * « Invalid key » côté GG.deals.
 */
export function sanitizeApiKey(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\s\u00A0]/g, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
}

export let SETTINGS: Settings;

export class Settings {
  private readonly serverAPI: ServerAPI;

  public defaults: Record<Setting, any> = {
    enabled: true,
    apiKey: "",
    region: "fr",
    showKeyshops: true,
    locale: "auto",
    position: "top",
    notifiedVersion: "",
  };

  constructor(serverAPI: ServerAPI) {
    this.serverAPI = serverAPI;
  }

  static init(serverAPI: ServerAPI) {
    SETTINGS = new Settings(serverAPI);
  }

  async load(key: Setting) {
    const cacheValue = await CACHE.loadValue(key);
    if (cacheValue !== undefined) {
      return cacheValue;
    }

    return this.serverAPI
      .callPluginMethod("settings_load", {
        key: key,
        defaults: this.defaults[key],
      })
      .then(async (response) => {
        if (response.success && response.result != undefined) {
          CACHE.setValue(key, response.result);
          return response.result;
        }
        CACHE.setValue(key, this.defaults[key]);
        return this.defaults[key];
      });
  }

  async save(key: Setting, value: any) {
    CACHE.setValue(key, value);
    await this.serverAPI.callPluginMethod("settings_save", {
      key: key,
      value: value,
    });
  }
}
