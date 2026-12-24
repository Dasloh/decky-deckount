import { useEffect, useState } from "react";
import { ButtonItem, PanelSection, PanelSectionRow, ServerAPI } from "decky-frontend-lib";
import { t } from "../l10n";
import {
  CURRENT_VERSION,
  UpdateCheck,
  checkForUpdate,
  installUpdate,
} from "../service/UpdateService";

const UpdateSection = ({ serverApi }: { serverApi: ServerAPI }) => {
  const [check, setCheck] = useState<UpdateCheck | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  const refresh = async () => {
    setBusy(true);
    setCheck(await checkForUpdate(serverApi));
    setBusy(false);
  };

  useEffect(() => {
    refresh();
  }, []);

  const install = async () => {
    if (check?.status !== "available") return;
    try {
      await installUpdate(check.update);
    } catch (e) {
      setCheck({ status: "failed", error: String(e) });
    }
  };

  const available = check?.status === "available" ? check.update : null;
  const message =
    check?.status === "current"
      ? t("update.current")
      : check?.status === "failed"
      ? `${t("update.failed")} (${check.error})`
      : "";

  return (
    <PanelSection title={`${t("update.section")} — v${CURRENT_VERSION}`}>
      <PanelSectionRow>
        <ButtonItem layout="below" disabled={busy} onClick={available ? install : refresh}>
          {available ? t("update.install", { v: available.version }) : t("update.check")}
        </ButtonItem>
      </PanelSectionRow>
      {message ? (
        <PanelSectionRow>
          <div style={{ fontSize: "11px", color: "#8f98a0" }}>{message}</div>
        </PanelSectionRow>
      ) : null}
    </PanelSection>
  );
};

export default UpdateSection;
