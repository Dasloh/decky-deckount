import { useEffect, useState } from "react";
import { SETTINGS, Setting, sanitizeApiKey } from "../utils/Settings";
import { setLocale } from "../l10n";

export function useSettings() {
  const [enabled, setEnabled] = useState<boolean>(SETTINGS.defaults.enabled);
  const [apiKey, setApiKey] = useState<string>(SETTINGS.defaults.apiKey);
  const [region, setRegion] = useState<string>(SETTINGS.defaults.region);
  const [showKeyshops, setShowKeyshops] = useState<boolean>(SETTINGS.defaults.showKeyshops);
  const [position, setPosition] = useState<string>(SETTINGS.defaults.position);
  const [locale, setLocaleState] = useState<string>(SETTINGS.defaults.locale);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const l = await SETTINGS.load(Setting.LOCALE);
      if (mounted && l) {
        setLocaleState(String(l));
        setLocale(String(l));
      }

      const e = await SETTINGS.load(Setting.ENABLED);
      if (mounted && e !== undefined) setEnabled(Boolean(e));

      const k = await SETTINGS.load(Setting.API_KEY);
      if (mounted && k !== undefined) setApiKey(sanitizeApiKey(k));

      const r = await SETTINGS.load(Setting.REGION);
      if (mounted && r) setRegion(String(r));

      const p = await SETTINGS.load(Setting.POSITION);
      if (mounted && p) setPosition(String(p));

      const s = await SETTINGS.load(Setting.SHOW_KEYSHOPS);
      if (mounted && s !== undefined) setShowKeyshops(Boolean(s));
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const toggleEnabled = () => {
    const v = !enabled;
    setEnabled(v);
    SETTINGS.save(Setting.ENABLED, v);
  };

  // La clé est nettoyée AVANT enregistrement (espaces, caractères invisibles…).
  const saveApiKey = (v: string) => {
    const clean = sanitizeApiKey(v);
    setApiKey(clean);
    SETTINGS.save(Setting.API_KEY, clean);
  };

  const saveRegion = (v: string) => {
    setRegion(v);
    SETTINGS.save(Setting.REGION, v);
  };

  const savePosition = (v: string) => {
    setPosition(v);
    SETTINGS.save(Setting.POSITION, v);
  };

  const toggleShowKeyshops = () => {
    const v = !showKeyshops;
    setShowKeyshops(v);
    SETTINGS.save(Setting.SHOW_KEYSHOPS, v);
  };

  const saveLocale = (v: string) => {
    setLocaleState(v);
    setLocale(v);
    SETTINGS.save(Setting.LOCALE, v);
  };

  return {
    enabled,
    toggleEnabled,
    apiKey,
    saveApiKey,
    region,
    saveRegion,
    position,
    savePosition,
    showKeyshops,
    toggleShowKeyshops,
    locale,
    saveLocale,
  };
}
