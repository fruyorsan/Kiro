import { useEffect, useState } from "react";
import { Volume2, Sun, ArrowLeftToLine, ArrowRightToLine } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { SettingRow } from "./SettingRow";
import { SettingSection } from "./SettingSection";
import { EdgeDelay } from "./EdgeDelay";
import { EdgeSides } from "./EdgeSides";
import { useT } from "../i18n";

type Side = "left" | "right";

const readSide = (key: string, fallback: Side): Side => {
  const saved = localStorage.getItem(key);
  return saved === "left" || saved === "right" ? saved : fallback;
};

interface OverlaysTabProps {
  volumeOverlayEnabled: boolean;
  toggleVolumeOverlay: () => void;
  volumeEdgeEnabled: boolean;
  toggleVolumeEdge: () => void;
  brightnessOverlayEnabled: boolean;
  toggleBrightnessOverlay: () => void;
  brightnessEdgeEnabled: boolean;
  toggleBrightnessEdge: () => void;
}

export function OverlaysTab({
  volumeOverlayEnabled,
  toggleVolumeOverlay,
  volumeEdgeEnabled,
  toggleVolumeEdge,
  brightnessOverlayEnabled,
  toggleBrightnessOverlay,
  brightnessEdgeEnabled,
  toggleBrightnessEdge,
}: OverlaysTabProps) {
  const t = useT();
  const [volumeSide, setVolumeSide] = useState<Side>(() => readSide("kiro-volume-side", "left"));
  const [brightnessSide, setBrightnessSide] = useState<Side>(() => readSide("kiro-brightness-side", "right"));

  useEffect(() => {
    const syncSides = () => {
      setVolumeSide(readSide("kiro-volume-side", "left"));
      setBrightnessSide(readSide("kiro-brightness-side", "right"));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === "kiro-volume-side" || e.key === "kiro-brightness-side" || e.key === null) {
        syncSides();
      }
    };
    window.addEventListener("storage", onStorage);
    const unlisten = listen<{ key: string; value: unknown }>("settings-changed", (e) => {
      if (e.payload.key === "kiro-volume-side") {
        const v = String(e.payload.value);
        if (v === "left" || v === "right") setVolumeSide(v);
      } else if (e.payload.key === "kiro-brightness-side") {
        const v = String(e.payload.value);
        if (v === "left" || v === "right") setBrightnessSide(v);
      }
    });
    return () => {
      window.removeEventListener("storage", onStorage);
      unlisten.then((fn) => fn()).catch(() => {});
    };
  }, []);

  return (
    <>
      <SettingSection id="overlays-main" title={t("overlays.group")} defaultOpen>
        <SettingRow icon={Volume2} label={t("overlays.volume")} desc={t("overlays.volume.desc")}>
          <label className="toggle-switch">
            <input type="checkbox" checked={volumeOverlayEnabled} onChange={toggleVolumeOverlay} />
            <span className="slider"></span>
          </label>
        </SettingRow>

        {volumeOverlayEnabled && (
          <SettingRow
            icon={volumeSide === "left" ? ArrowLeftToLine : ArrowRightToLine}
            label={t("overlays.edgeHover")}
            desc={t(volumeSide === "left" ? "overlays.edgeHover.left" : "overlays.edgeHover.right")}
          >
            <label className="toggle-switch">
              <input type="checkbox" checked={volumeEdgeEnabled} onChange={toggleVolumeEdge} />
              <span className="slider"></span>
            </label>
          </SettingRow>
        )}

        <SettingRow icon={Sun} label={t("overlays.brightness")} desc={t("overlays.brightness.desc")}>
          <label className="toggle-switch">
            <input type="checkbox" checked={brightnessOverlayEnabled} onChange={toggleBrightnessOverlay} />
            <span className="slider"></span>
          </label>
        </SettingRow>

        {brightnessOverlayEnabled && (
          <SettingRow
            icon={brightnessSide === "left" ? ArrowLeftToLine : ArrowRightToLine}
            label={t("overlays.edgeHover")}
            desc={t(brightnessSide === "left" ? "overlays.edgeHover.left" : "overlays.edgeHover.right")}
          >
            <label className="toggle-switch">
              <input type="checkbox" checked={brightnessEdgeEnabled} onChange={toggleBrightnessEdge} />
              <span className="slider"></span>
            </label>
          </SettingRow>
        )}

        <EdgeSides />

        {((volumeOverlayEnabled && volumeEdgeEnabled) || (brightnessOverlayEnabled && brightnessEdgeEnabled)) && <EdgeDelay />}
      </SettingSection>
    </>
  );
}
