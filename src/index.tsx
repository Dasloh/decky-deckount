import { definePlugin, ServerAPI, staticClasses } from "decky-frontend-lib";
import { FaTags } from "react-icons/fa";

import DeckyMenuOption from "./components/DeckyMenuOption";
import { injectStore } from "./patches/StoreInjector";
import { Cache } from "./utils/Cache";
import { Settings, SETTINGS, Setting } from "./utils/Settings";
import { ggDealsService } from "./service/GGDealsService";
import UpdateSection from "./components/UpdateSection";
import { startUpdateChecks } from "./service/UpdateService";
import { initLocaleDetection, setLocale } from "./l10n";

export default definePlugin((serverApi: ServerAPI) => {
  Cache.init();
  Settings.init(serverApi);
  ggDealsService.init(serverApi);

  // Détecte la langue de Steam une fois au chargement, puis applique le
  // réglage enregistré ("auto" par défaut).
  initLocaleDetection();
  SETTINGS.load(Setting.LOCALE)
    .then((l) => setLocale(String(l || "auto")))
    .catch(() => setLocale("auto"));

  const stopStoreInjector = injectStore(serverApi);
  const stopUpdateChecks = startUpdateChecks(serverApi);

  return {
    title: <div className={staticClasses.Title}>Deckount</div>,
    content: (
      <div>
        <DeckyMenuOption serverApi={serverApi} />
        <UpdateSection serverApi={serverApi} />
      </div>
    ),
    icon: <FaTags />,
    onDismount() {
      stopStoreInjector();
      stopUpdateChecks();
    },
  };
});
