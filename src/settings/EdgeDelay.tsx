import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Timer } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { Dropdown } from "./Dropdown";
import { useT } from "../i18n";
import { loadSettingsCached, useSettingsSync } from "../hooks/useSettingsSync";

const DELAYS = ["0", "150", "300", "600", "1000"];

export function EdgeDelay() {
  const t = useT();
  const [value, setValue] = useState(() => {
    const saved = localStorage.getItem("kiro-edge-delay");
    return saved && DELAYS.includes(saved) ? saved : "300";
  });

  useEffect(() => {
    let alive = true;
    loadSettingsCached()
      .then((map) => {
        if (!alive) return;
        const raw = map["kiro-edge-delay"];
        if (raw !== undefined && raw !== null) {
          const s = String(raw);
          if (DELAYS.includes(s)) setValue(s);
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useSettingsSync({
    "kiro-edge-delay": (v) => {
      const s = v == null ? "300" : String(v);
      if (DELAYS.includes(s)) setValue(s);
    },
  });

  const change = (next: string) => {
    setValue(next);
    localStorage.setItem("kiro-edge-delay", next);
    invoke("save_setting", { key: "kiro-edge-delay", value: next }).catch(() => { });
  };

  return (
    <SettingRow icon={Timer} label={t("overlays.edgeDelay")} desc={t("overlays.edgeDelay.desc")} divider={false}>
      <Dropdown
        value={value}
        onChange={change}
        options={DELAYS.map((ms) => ({ value: ms, label: ms === "0" ? t("overlays.edgeDelay.instant") : `${Number(ms) / 1000} s` }))}
      />
    </SettingRow>
  );
}
