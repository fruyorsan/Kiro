import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Timer } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { Dropdown } from "./Dropdown";
import { useT } from "../i18n";
import { loadSettingsCached, useSettingsSync } from "../hooks/useSettingsSync";

const DELAYS = ["0", "200", "400", "700", "1000", "2000"];

export function NotchEdgeDelay() {
  const t = useT();
  const [value, setValue] = useState(() => {
    const saved = localStorage.getItem("kiro-notch-edge-delay");
    return saved && DELAYS.includes(saved) ? saved : "200";
  });

  useEffect(() => {
    let alive = true;
    loadSettingsCached()
      .then((map) => {
        if (!alive) return;
        const raw = map["kiro-notch-edge-delay"];
        if (raw !== undefined && raw !== null) {
          const s = String(raw);
          if (DELAYS.includes(s)) setValue(s);
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useSettingsSync({
    "kiro-notch-edge-delay": (v) => {
      const s = v == null ? "200" : String(v);
      if (DELAYS.includes(s)) setValue(s);
    },
  });

  const change = (next: string) => {
    setValue(next);
    localStorage.setItem("kiro-notch-edge-delay", next);
    invoke("save_setting", { key: "kiro-notch-edge-delay", value: next }).catch(() => { });
  };

  return (
    <SettingRow icon={Timer} label={t("notch.edgeDelay")} desc={t("notch.edgeDelay.desc")}>
      <Dropdown
        value={value}
        onChange={change}
        options={DELAYS.map((ms) => ({ value: ms, label: ms === "0" ? t("overlays.edgeDelay.instant") : `${Number(ms) / 1000} s` }))}
      />
    </SettingRow>
  );
}
