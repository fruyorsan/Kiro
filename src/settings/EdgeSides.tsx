import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowLeftRight } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { Dropdown } from "./Dropdown";
import { useT } from "../i18n";
import { loadSettingsCached, useSettingsSync } from "../hooks/useSettingsSync";

type Side = "left" | "right";

const read = (key: string, fallback: Side): Side => {
  const saved = localStorage.getItem(key);
  return saved === "left" || saved === "right" ? saved : fallback;
};

const save = (key: string, value: Side) => {
  localStorage.setItem(key, value);
  invoke("save_setting", { key, value }).catch(() => { });
};

export function EdgeSides() {
  const t = useT();
  const [volume, setVolume] = useState<Side>(() => read("kiro-volume-side", "left"));
  const [brightness, setBrightness] = useState<Side>(() => read("kiro-brightness-side", "right"));

  useEffect(() => {
    let alive = true;
    loadSettingsCached()
      .then((map) => {
        if (!alive) return;
        const vol = map["kiro-volume-side"];
        if (vol === "left" || vol === "right") setVolume(vol);
        const br = map["kiro-brightness-side"];
        if (br === "left" || br === "right") setBrightness(br);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useSettingsSync({
    "kiro-volume-side": (v) => {
      if (v === "left" || v === "right") setVolume(v);
    },
    "kiro-brightness-side": (v) => {
      if (v === "left" || v === "right") setBrightness(v);
    },
  });
  const opposite = (side: Side): Side => (side === "left" ? "right" : "left");
  const options = [
    { value: "left", label: t("overlays.side.left") },
    { value: "right", label: t("overlays.side.right") },
  ];

  const changeVolume = (value: string) => {
    const next = value as Side;
    setVolume(next);
    save("kiro-volume-side", next);
    if (brightness === next) {
      setBrightness(opposite(next));
      save("kiro-brightness-side", opposite(next));
    }
  };

  const changeBrightness = (value: string) => {
    const next = value as Side;
    setBrightness(next);
    save("kiro-brightness-side", next);
    if (volume === next) {
      setVolume(opposite(next));
      save("kiro-volume-side", opposite(next));
    }
  };

  return (
    <>
      <SettingRow icon={ArrowLeftRight} label={t("overlays.volumeSide")} desc={t("overlays.side.desc")}>
        <Dropdown value={volume} onChange={changeVolume} options={options} />
      </SettingRow>
      <SettingRow icon={ArrowLeftRight} label={t("overlays.brightnessSide")} desc={t("overlays.side.desc")}>
        <Dropdown value={brightness} onChange={changeBrightness} options={options} />
      </SettingRow>
    </>
  );
}
