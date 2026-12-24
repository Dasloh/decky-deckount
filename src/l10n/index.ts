import { fr } from "./fr";
import { en } from "./en";
import { es } from "./es";
import { ru } from "./ru";
import { zh } from "./zh";
import { ja } from "./ja";
import { ar } from "./ar";

/*
 * Système de traduction + détection automatique de la langue de Steam.
 *
 * Important : Steam n'expose aucune API publique et documentée pour connaître
 * la langue de l'interface. On interroge donc plusieurs sources connues, dans
 * l'ordre, chacune isolée dans un try/catch : si toutes échouent, on retombe
 * sur l'anglais sans jamais casser le plugin.
 */

const locales: Record<string, Record<string, string>> = { en, fr, es, ru, zh, ja, ar };

const FALLBACK = "en";
let currentLocale = FALLBACK;

/** Langues s'écrivant de droite à gauche. */
const RTL_LOCALES = ["ar"];

/** Langue réellement détectée (null si aucune détection n'a abouti). */
let detectedLocale: string | null = null;
/** Source ayant permis la détection, utile pour le diagnostic. */
let detectionSource: string = "aucune";

/**
 * Steam désigne ses langues par des noms complets ("french", "english"…),
 * alors que le web utilise des codes BCP-47 ("fr-FR", "en-GB").
 * Ce tableau couvre les deux formes.
 */
const STEAM_NAMES: Record<string, string> = {
  english: "en",
  french: "fr",
  spanish: "es",
  latam: "es", // espagnol d'Amérique latine
  russian: "ru",
  schinese: "zh", // chinois simplifié
  tchinese: "zh", // chinois traditionnel (repli sur le simplifié)
  japanese: "ja",
  arabic: "ar",
};

/**
 * Normalise une valeur quelconque vers un code de langue géré par le plugin.
 * Renvoie null si la valeur ne correspond à aucune langue connue.
 */
function normalize(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const v = value.trim().toLowerCase();

  // Nom Steam complet : "french", "english"
  if (STEAM_NAMES[v]) return STEAM_NAMES[v];

  // Code BCP-47 : "fr", "fr-FR", "en_US"
  const base = v.split(/[-_]/)[0];
  if (locales[base]) return base;

  return null;
}

/**
 * Tente de déterminer la langue de l'interface Steam.
 * Chaque source est optionnelle et isolée : une API absente ou renommée par
 * une mise à jour de Steam ne provoque aucune erreur visible.
 */
export function detectSteamLanguage(): { locale: string | null; source: string } {
  const w = window as any;

  // Source 1 — LocalizationManager interne de Steam (liste de locales utilisées).
  try {
    const list = w?.LocalizationManager?.m_rgLocalesToUse;
    if (Array.isArray(list)) {
      for (const item of list) {
        const n = normalize(item);
        if (n) return { locale: n, source: "LocalizationManager" };
      }
    }
  } catch {
    /* source indisponible */
  }

  // Source 2 — autres champs connus du LocalizationManager.
  try {
    const lm = w?.LocalizationManager;
    for (const field of ["m_strLanguage", "m_strPreferredLocale", "m_strLocale"]) {
      const n = normalize(lm?.[field]);
      if (n) return { locale: n, source: "LocalizationManager." + field };
    }
  } catch {
    /* source indisponible */
  }

  // Source 3 — réglages du client Steam (nom de champ variable selon versions,
  // on balaie donc les champs dont le nom évoque la langue).
  try {
    const settings = w?.SteamClient?.Settings?.GetCurrentSettings?.();
    if (settings && typeof settings === "object") {
      for (const key of Object.keys(settings)) {
        if (!/lang/i.test(key)) continue;
        const n = normalize((settings as any)[key]);
        if (n) return { locale: n, source: "SteamClient.Settings." + key };
      }
    }
  } catch {
    /* source indisponible */
  }

  // Source 4 — locale du navigateur embarqué (CEF). La plus fiable en pratique.
  try {
    const langs = w?.navigator?.languages;
    if (Array.isArray(langs)) {
      for (const item of langs) {
        const n = normalize(item);
        if (n) return { locale: n, source: "navigator.languages" };
      }
    }
    const n = normalize(w?.navigator?.language);
    if (n) return { locale: n, source: "navigator.language" };
  } catch {
    /* source indisponible */
  }

  // Source 5 — attribut lang du document.
  try {
    const n = normalize(w?.document?.documentElement?.lang);
    if (n) return { locale: n, source: "document.lang" };
  } catch {
    /* source indisponible */
  }

  return { locale: null, source: "aucune" };
}

/** Exécute la détection une fois et mémorise le résultat. */
export function initLocaleDetection() {
  const result = detectSteamLanguage();
  detectedLocale = result.locale;
  detectionSource = result.source;
}

export function getDetectedLocale(): string | null {
  return detectedLocale;
}

export function getDetectionSource(): string {
  return detectionSource;
}

/**
 * Applique un réglage de langue.
 * "auto" => langue détectée, sinon repli sur l'anglais.
 */
export function setLocale(setting: string) {
  if (setting === "auto" || !setting) {
    currentLocale = detectedLocale && locales[detectedLocale] ? detectedLocale : FALLBACK;
    return;
  }
  currentLocale = locales[setting] ? setting : FALLBACK;
}

export function getActiveLocale(): string {
  return currentLocale;
}

/** Vrai si la langue active s'écrit de droite à gauche. */
export function isRTL(): boolean {
  return RTL_LOCALES.indexOf(currentLocale) !== -1;
}

/**
 * Traduit une clé. `vars` remplace les marqueurs {nom} présents dans la chaîne.
 * Repli : anglais, puis la clé brute (jamais d'erreur ni de texte vide).
 */
export function t(key: string, vars?: Record<string, string | number>): string {
  let str = locales[currentLocale]?.[key] ?? locales[FALLBACK]?.[key] ?? key;
  if (vars) {
    for (const k of Object.keys(vars)) {
      str = str.split("{" + k + "}").join(String(vars[k]));
    }
  }
  return str;
}

/** Options proposées dans le menu : Automatique + chaque langue disponible. */
export function getLanguageOptions(): { data: string; label: string }[] {
  return [
    { data: "auto", label: t("settings.language.auto") },
    ...Object.keys(locales).map((code) => ({
      data: code,
      label: locales[code]["language.name"] || code,
    })),
  ];
}
