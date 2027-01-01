import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Timer } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { Dropdown } from "./Dropdown";
import { useT } from "../i18n";
import { loadSettingsCached, useSettingsSync } from "../hooks/useSettingsSync";

const DELAYS = ["0", "100", "200", "300", "500", "800"];

export function PreviewDelay() {
  const t = useT();
  const [value, setValue] = useState(() => {
    const saved = localStorage.getItem("kiro-dock-preview-delay");
    return saved && DELAYS.includes(saved) ? saved : "300";
  });

  useEffect(() => {
    let alive = true;
    loadSettingsCached()
      .then((map) => {
        if (!alive) return;
        const raw = map["kiro-dock-preview-delay"];
        if (raw !== undefined && raw !== null) {
          const s = String(raw);
          if (DELAYS.includes(s)) setValue(s);
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useSettingsSync({
    "kiro-dock-preview-delay": (v) => {
      const s = v == null ? "300" : String(v);
      if (DELAYS.includes(s)) setValue(s);
    },
  });

  const change = (next: string) => {
    setValue(next);
    localStorage.setItem("kiro-dock-preview-delay", next);
    invoke("save_setting", { key: "kiro-dock-preview-delay", value: next }).catch(() => { });
  };

  return (
    <SettingRow icon={Timer} label={t("dock.previewDelay")} desc={t("dock.previewDelay.desc")}>
      <Dropdown
        value={value}
        onChange={change}
        options={DELAYS.map((ms) => ({ value: ms, label: ms === "0" ? t("overlays.edgeDelay.instant") : `${Number(ms) / 1000} s` }))}
      />
    </SettingRow>
  );
}
