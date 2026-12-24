import { ServerAPI } from "decky-frontend-lib";
import { SETTINGS, Setting, sanitizeApiKey } from "../utils/Settings";

/*
 * GGDealsService interroge l'API GG.deals pour un Steam App ID.
 * Doc : https://gg.deals/api/prices/
 */

export interface GGPrices {
  currentRetail: string | null;
  currentKeyshops: string | null;
  historicalRetail: string | null;
  historicalKeyshops: string | null;
  currency: string;
}

export interface GGData {
  title: string;
  url: string;
  prices: GGPrices;
}

export type GGResult = {
  data: GGData | null;
  error?: string;
  /** Diagnostic affichable — ne contient jamais la clé elle-même. */
  diag?: string;
};

const VALID_REGIONS = [
  "au", "be", "br", "ca", "ch", "de", "dk", "es", "eu",
  "fi", "fr", "gb", "ie", "it", "nl", "no", "pl", "se", "us",
];

class GGDealsService {
  private serverApi: ServerAPI | undefined;
  private readonly HOST = "api.gg.deals";
  private readonly PATH = "/v1/prices/by-steam-app-id/";
  private readonly MAX_RESPONSE_BYTES = 1024 * 1024;

  public init(serverApi: ServerAPI) {
    this.serverApi = serverApi;
  }

  private isValidAppId(appId: string): boolean {
    return /^\d{1,12}$/.test(appId);
  }

  private buildUrl(apiKey: string, appId: string, region: string): string {
    const url = new URL(`https://${this.HOST}${this.PATH}`);
    url.searchParams.set("ids", appId);
    url.searchParams.set("key", apiKey);
    url.searchParams.set("region", region);
    return url.toString();
  }

  private isAllowedUrl(urlString: string): boolean {
    try {
      const url = new URL(urlString);
      return url.protocol === "https:" && url.hostname === this.HOST && url.pathname === this.PATH;
    } catch {
      return false;
    }
  }

  private parseBodyString(result: unknown): string | null {
    if (
      result &&
      typeof result === "object" &&
      "body" in result &&
      typeof (result as any).body === "string"
    ) {
      return (result as any).body;
    }
    if (typeof result === "string") return result;
    return null;
  }

  /** Décrit la clé sans la révéler : longueur + extrémités. */
  private describeKey(key: string): string {
    if (!key) return "cle vide";
    return `${key.length} car. (${key.slice(0, 3)}…${key.slice(-3)})`;
  }

  public async getPrices(appId: string): Promise<GGResult> {
    if (!this.serverApi) return { data: null, error: "ServerAPI non initialisée" };
    if (!this.isValidAppId(appId)) return { data: null, error: "App ID invalide" };

    const apiKey = sanitizeApiKey(await SETTINGS.load(Setting.API_KEY));
    if (!apiKey) return { data: null, error: "NO_KEY" };

    let region = (await SETTINGS.load(Setting.REGION)) || "fr";
    if (!VALID_REGIONS.includes(region)) region = "fr";

    const keyDesc = this.describeKey(apiKey);
    const requestUrl = this.buildUrl(apiKey, appId, region);
    if (!this.isAllowedUrl(requestUrl)) {
      return { data: null, error: "URL refusée par la politique de sécurité" };
    }

    try {
      const res = await this.serverApi.fetchNoCors(requestUrl, { method: "GET" });

      if (!res.success) {
        return {
          data: null,
          error: "Échec réseau : impossible de joindre api.gg.deals",
          diag: `${keyDesc} | région : ${region}`,
        };
      }

      const status = (res.result as any)?.status;
      const body = this.parseBodyString(res.result);

      if (!body || body.length > this.MAX_RESPONSE_BYTES) {
        return {
          data: null,
          error: "Réponse vide ou trop volumineuse",
          diag: `HTTP ${status ?? "?"} | ${keyDesc}`,
        };
      }

      let parsed: any;
      try {
        parsed = JSON.parse(body);
      } catch {
        return {
          data: null,
          error: "Réponse illisible (JSON invalide)",
          diag: `HTTP ${status ?? "?"} | début : ${body.slice(0, 60)}`,
        };
      }

      if (!parsed || parsed.success !== true) {
        const msg = parsed?.data?.message || parsed?.data?.name || "Erreur renvoyée par GG.deals";
        const code = parsed?.data?.code ?? status;
        return {
          data: null,
          error: String(msg),
          diag: `code ${code ?? "?"} | ${keyDesc} | région : ${region}`,
        };
      }

      const entry = parsed.data ? parsed.data[appId] : null;
      if (!entry) return { data: null, error: "NOT_FOUND" };

      const prices = entry.prices || {};
      return {
        data: {
          title: typeof entry.title === "string" ? entry.title : "",
          url: typeof entry.url === "string" ? entry.url : "",
          prices: {
            currentRetail: prices.currentRetail ?? null,
            currentKeyshops: prices.currentKeyshops ?? null,
            historicalRetail: prices.historicalRetail ?? null,
            historicalKeyshops: prices.historicalKeyshops ?? null,
            currency: typeof prices.currency === "string" ? prices.currency : "",
          },
        },
        diag: keyDesc,
      };
    } catch (e) {
      return { data: null, error: "Exception : " + e, diag: keyDesc };
    }
  }
}

export const ggDealsService = new GGDealsService();
