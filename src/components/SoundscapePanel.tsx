import { useEffect, useState } from "react";
import { CloudRain, Crown, Flame, Pause, Play, Radio, Sparkles, Waves } from "lucide-react";
import {
  ATMOSFER_AUTO_POMO_KEY,
  SOUNDSCAPE_PRESETS,
  soundscapeEngine,
  type SoundscapeChannel,
} from "../soundscapeEngine";
import { entitlementHasLifetime, useEntitlements } from "../store/entitlements";

const CHANNELS: Array<{ id: SoundscapeChannel; labelTr: string; labelEn: string }> = [
  { id: "rain", labelTr: "Yağmur", labelEn: "Rain" },
  { id: "brown", labelTr: "Odak", labelEn: "Focus" },
  { id: "fire", labelTr: "Şömine", labelEn: "Fire" },
  { id: "ocean", labelTr: "Okyanus", labelEn: "Ocean" },
];

function ChannelIcon({ id }: { id: SoundscapeChannel }) {
  if (id === "rain") return <CloudRain size={12.5} strokeWidth={2} />;
  if (id === "fire") return <Flame size={12.5} strokeWidth={2} />;
  if (id === "ocean") return <Waves size={12.5} strokeWidth={2} />;
  return <Radio size={12.5} strokeWidth={2} />;
}

export function SoundscapePanel({ onOpenStore }: { onOpenStore: () => void }) {
  const isTr = (localStorage.getItem("kiro-lang") || navigator.language || "tr")
    .toLowerCase()
    .startsWith("tr");
  const entitlements = useEntitlements();
  const hasLifetime = entitlementHasLifetime(entitlements);
  const [snap, setSnap] = useState(() => soundscapeEngine.getState());
  const [autoPomo, setAutoPomo] = useState(() => localStorage.getItem(ATMOSFER_AUTO_POMO_KEY) === "true");
  const [tick, setTick] = useState(() => Date.now());

  useEffect(() => soundscapeEngine.subscribe(() => setSnap(soundscapeEngine.getState())), []);

  useEffect(() => {
    if (!snap.previewUntil) return;
    const id = window.setInterval(() => setTick(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [snap.previewUntil]);

  const previewLeft = snap.previewUntil ? Math.max(0, Math.ceil((snap.previewUntil - tick) / 1000)) : 0;

  const toggleAutoPomo = () => {
    if (!hasLifetime) return;
    const next = !autoPomo;
    setAutoPomo(next);
    try {
      localStorage.setItem(ATMOSFER_AUTO_POMO_KEY, String(next));
    } catch {
      /* ignore */
    }
  };

  const handlePlayToggle = () => {
    if (snap.active) {
      soundscapeEngine.stopAll();
      return;
    }
    if (hasLifetime) soundscapeEngine.start();
    else soundscapeEngine.startPreview(15_000);
  };

  return (
    <div className="atmos-panel" onClick={(e) => e.stopPropagation()}>
      <div className="atmos-top">
        <div className="atmos-brand">
          <Sparkles size={12} strokeWidth={2.2} />
          <span>{isTr ? "Kiro Atmosfer" : "Kiro Atmosphere"}</span>
          {!hasLifetime && (
            <span className="atmos-vip-pill">
              <Crown size={9} strokeWidth={2.4} /> VIP
            </span>
          )}
        </div>
        <button
          type="button"
          className={`atmos-play-btn${snap.active ? " is-playing" : ""}`}
          onClick={handlePlayToggle}
        >
          {snap.active ? <Pause size={11} /> : <Play size={11} />}
          <span>
            {snap.active
              ? previewLeft > 0
                ? `${previewLeft}s`
                : isTr
                  ? "Durdur"
                  : "Stop"
              : hasLifetime
                ? isTr
                  ? "Başlat"
                  : "Play"
                : isTr
                  ? "15sn Dene"
                  : "15s Try"}
          </span>
        </button>
      </div>

      <div className="atmos-channels">
        {CHANNELS.map((ch) => {
          const val = Math.round(snap.volumes[ch.id] * 100);
          return (
            <div className="atmos-row" key={ch.id}>
              <span className={`atmos-ch-label${val > 0 && snap.active ? " is-live" : ""}`}>
                <ChannelIcon id={ch.id} />
                <span>{isTr ? ch.labelTr : ch.labelEn}</span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={val}
                className="atmos-slider"
                onChange={(e) => {
                  if (!hasLifetime && !snap.active) {
                    soundscapeEngine.startPreview(15_000);
                  }
                  soundscapeEngine.setChannel(ch.id, Number(e.target.value) / 100);
                }}
              />
              <span className="atmos-pct">{val}%</span>
            </div>
          );
        })}
      </div>

      <div className="atmos-foot">
        <div className="atmos-presets">
          {SOUNDSCAPE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="atmos-preset-chip"
              onClick={() => {
                if (hasLifetime) soundscapeEngine.applyPreset(p.id);
                else {
                  soundscapeEngine.applyPreset(p.id);
                  soundscapeEngine.startPreview(15_000);
                }
              }}
            >
              {isTr ? p.labelTr : p.labelEn}
            </button>
          ))}
        </div>
        {hasLifetime ? (
          <button
            type="button"
            className={`atmos-pomo-toggle${autoPomo ? " active" : ""}`}
            onClick={toggleAutoPomo}
            title={isTr ? "Pomodoro başlarken otomatik çal" : "Auto-play during Pomodoro focus"}
          >
            {autoPomo ? "✓ " : ""}
            {isTr ? "Pomodoro" : "Pomodoro"}
          </button>
        ) : (
          <button type="button" className="atmos-upgrade-link" onClick={onOpenStore}>
            {isTr ? "Lifetime →" : "Lifetime →"}
          </button>
        )}
      </div>
    </div>
  );
}
