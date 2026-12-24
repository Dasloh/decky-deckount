import { useState } from "react";
import { useSettings } from "../hooks/useSettings";
import {
  ButtonItem,
  ServerAPI,
  DropdownItem,
  PanelSection,
  PanelSectionRow,
  TextField,
  ToggleField,
} from "decky-frontend-lib";
import { ggDealsService } from "../service/GGDealsService";
import { t, getLanguageOptions, getDetectedLocale, getActiveLocale, isRTL } from "../l10n";
import { getStoreDiagnostic } from "../patches/StoreInjector";

// Régions gérées par l'API GG.deals, avec leur devise.
const REGIONS: { code: string; currency: string; fallback: string }[] = [
  { code: "fr", currency: "EUR", fallback: "France" },
  { code: "eu", currency: "EUR", fallback: "Eurozone" },
  { code: "be", currency: "EUR", fallback: "Belgium" },
  { code: "es", currency: "EUR", fallback: "Spain" },
  { code: "it", currency: "EUR", fallback: "Italy" },
  { code: "nl", currency: "EUR", fallback: "Netherlands" },
  { code: "ie", currency: "EUR", fallback: "Ireland" },
  { code: "de", currency: "EUR", fallback: "Germany" },
  { code: "fi", currency: "EUR", fallback: "Finland" },
  { code: "gb", currency: "GBP", fallback: "United Kingdom" },
  { code: "ch", currency: "CHF", fallback: "Switzerland" },
  { code: "pl", currency: "PLN", fallback: "Poland" },
  { code: "se", currency: "SEK", fallback: "Sweden" },
  { code: "no", currency: "NOK", fallback: "Norway" },
  { code: "dk", currency: "DKK", fallback: "Denmark" },
  { code: "us", currency: "USD", fallback: "United States" },
  { code: "ca", currency: "CAD", fallback: "Canada" },
  { code: "br", currency: "BRL", fallback: "Brazil" },
  { code: "au", currency: "AUD", fallback: "Australia" },
];

/**
 * Nom du pays dans la langue active, via Intl quand il est disponible.
 * « eu » n'est pas un code pays valide : on garde son libellé de repli.
 */
function regionLabel(code: string, currency: string, fallback: string, locale: string): string {
  let name = fallback;
  if (code !== "eu") {
    try {
      const dn = new (Intl as any).DisplayNames([locale], { type: "region" });
      const resolved = dn.of(code.toUpperCase());
      if (typeof resolved === "string" && resolved.length > 0) name = resolved;
    } catch {
      /* Intl.DisplayNames indisponible : on garde le libellé de repli */
    }
  }
  return `${name} (${currency})`;
}

const DeckyMenuOption = ({ serverApi }: { serverApi: ServerAPI }) => {
  const {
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
  } = useSettings();

  const [testResult, setTestResult] = useState<string>("");
  const [testColor, setTestColor] = useState<string>("#8f98a0");
  const [testing, setTesting] = useState<boolean>(false);

  const activeLocale = getActiveLocale();
  const detected = getDetectedLocale();
  const dir: "rtl" | "ltr" = isRTL() ? "rtl" : "ltr";
  const [diag, setDiag] = useState<string>("");

  const runDiag = async () => {
    setDiag("…");
    try {
      setDiag(await getStoreDiagnostic(serverApi));
    } catch (e) {
      setDiag("✘ " + e);
    }
  };

  const regionOptions = REGIONS.map((r) => ({
    data: r.code,
    label: regionLabel(r.code, r.currency, r.fallback, activeLocale),
  }));

  // Test sur Half-Life 2: Episode Two (App ID 420), toujours présent sur GG.deals.
  const runTest = async () => {
    setTesting(true);
    setTestColor("#8f98a0");
    setTestResult(t("settings.test.running"));
    try {
      const r = await ggDealsService.getPrices("420");
      if (r.data) {
        setTestColor("#beee11");
        setTestResult(
          t("settings.test.ok")
        );
      } else if (r.error === "NO_KEY") {
        setTestColor("#ffcc66");
        setTestResult(t("settings.test.noKey"));
      } else {
        setTestColor("#ff7b72");
        setTestResult(`✘ ${r.error}\n${r.diag ?? ""}`);
      }
    } catch (e) {
      setTestColor("#ff7b72");
      setTestResult("✘ " + e);
    }
    setTesting(false);
  };

  return (
    <PanelSection title={t("settings.section")}>
      <PanelSectionRow>
        <ToggleField
          label={t("settings.enable.label")}
          description={t("settings.enable.desc")}
          checked={enabled}
          onChange={toggleEnabled}
        />
      </PanelSectionRow>

      <PanelSectionRow>
        <TextField
          label={t("settings.apiKey.label")}
          description={t("settings.apiKey.desc")}
          value={apiKey}
          onChange={(e: any) => saveApiKey(e.target.value)}
        />
      </PanelSectionRow>

      <PanelSectionRow>
        <div style={{ fontSize: "11px", color: "#8f98a0", direction: dir }}>
          {apiKey
            ? t("settings.apiKey.stored", { n: apiKey.length })
            : t("settings.apiKey.none")}
        </div>
      </PanelSectionRow>

      <PanelSectionRow>
        <ButtonItem layout="below" disabled={testing} onClick={runTest}>
          {t("settings.test.button")}
        </ButtonItem>
      </PanelSectionRow>

      {testResult ? (
        <PanelSectionRow>
          <div
            style={{
              fontSize: "12px",
              color: testColor,
              lineHeight: 1.4,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              direction: dir,
            }}
          >
            {testResult}
          </div>
        </PanelSectionRow>
      ) : null}

      <PanelSectionRow>
        <DropdownItem
          label={t("settings.position.label")}
          rgOptions={[
            { data: "top", label: t("settings.position.top") },
            { data: "purchase", label: t("settings.position.purchase") },
            { data: "floating", label: t("settings.position.floating") },
          ]}
          selectedOption={position}
          onChange={(o) => savePosition(o.data)}
        />
      </PanelSectionRow>

      <PanelSectionRow>
        <DropdownItem
          label={t("settings.language.label")}
          rgOptions={getLanguageOptions()}
          selectedOption={locale}
          onChange={(o) => saveLocale(o.data)}
        />
      </PanelSectionRow>

      <PanelSectionRow>
        <div style={{ fontSize: "11px", color: "#8f98a0", direction: dir }}>
          {detected
            ? t("settings.language.detected", { lang: detected })
            : t("settings.language.undetected")}
        </div>
      </PanelSectionRow>

      <PanelSectionRow>
        <DropdownItem
          label={t("settings.region.label")}
          rgOptions={regionOptions}
          selectedOption={region}
          onChange={(o) => saveRegion(o.data)}
        />
      </PanelSectionRow>

      <PanelSectionRow>
        <ToggleField
          label={t("settings.keyshops.label")}
          description={t("settings.keyshops.desc")}
          checked={showKeyshops}
          onChange={toggleShowKeyshops}
        />
      </PanelSectionRow>

      <PanelSectionRow>
        <ButtonItem layout="below" onClick={runDiag}>
          {t("settings.diag.button")}
        </ButtonItem>
      </PanelSectionRow>

      {diag ? (
        <PanelSectionRow>
          <div style={{ fontSize: "10px", color: "#8f98a0", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            {diag}
          </div>
        </PanelSectionRow>
      ) : null}
    </PanelSection>
  );
};

export default DeckyMenuOption;
