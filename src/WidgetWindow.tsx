import { StrictMode, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { setVisibleInterval } from "./hooks/visibleInterval";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  Cpu,
  Crown,
  Droplet,
  Flame,
  Gamepad2,
  HardDrive,
  Headphones,
  Landmark,
  Layers,
  ListChecks,
  Lock,
  MemoryStick,
  Mic,
  Minus,
  Moon,
  Music,
  Pause,
  Pin,
  PinOff,
  Play,
  Plus,
  RotateCcw,
  Save,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  StickyNote,
  Sun,
  Timer,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useEntitlements } from "./store/entitlements";
import { openSettingsAt } from "./settingsNav";
import { initTheme } from "./theme";
import { initUiFont } from "./uiFont";
import { currentLanguage, dateLocale, useT, weekHeader, weekStartsOn } from "./i18n";
import { useWeather } from "./hooks/useWeather";
import { usePrayerTimes } from "./hooks/usePrayerTimes";
import { PRAYER_KEYS } from "./prayerTimes";
import {
  isDesktopWidgetId,
  type DesktopWidgetId,
  type DesktopWidgetsState,
  type WaterSyncPayload,
} from "./desktopWidgets";
import "./widget.css";

interface SystemMetrics {
  cpu: number;
  ram: number;
  disk_free_gb: number;
  net_up: number;
  net_down: number;
  uptime_secs: number;
}

interface MediaInfo {
  title: string;
  artist: string;
  is_playing: boolean;
  has_media: boolean;
  artwork?: string[];
}

const STICKY_NOTE_KEY = "kiro-widget-sticky-note";
const WATER_SYNC_KEY = "kiro-water-sync";
const WATER_GOAL_KEY = "kiro-water-goal";
const WATER_CUP_ML_KEY = "kiro-water-cup-ml";
const WATER_STREAK_KEY = "kiro-water-streak";
const WATER_STREAK_DAY_KEY = "kiro-water-streak-day";

const todayWaterKey = (offsetDays = 0) => {
  const d = new Date();
  if (offsetDays !== 0) d.setDate(d.getDate() + offsetDays);
  return `kiro-water-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

function readInt(key: string, fallback: number): number {
  try {
    const n = parseInt(localStorage.getItem(key) ?? "", 10);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  } catch {
    return fallback;
  }
}

function formatBytesSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps < 1024) return `${Math.max(0, Math.round(bps || 0))} B/s`;
  const kb = bps / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB/s`;
  return `${(kb / 1024).toFixed(1)} MB/s`;
}

function formatLiters(ml: number): string {
  if (ml >= 1000) return `${(ml / 1000).toFixed(ml % 100 === 0 ? 1 : 2)}L`;
  return `${ml}ml`;
}

function formatMMSS(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function formatUptime(secs: number): string {
  if (!Number.isFinite(secs) || secs <= 0) return "—";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const tr = currentLanguage().startsWith("tr");
  if (tr) return h > 0 ? `${h}s ${m}dk` : `${m}dk`;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function playPomoChime() {
  try {
    const ctx = new AudioContext();
    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.14, now + startOffset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.02);
    };
    playTone(587.33, 0, 0.35);
    playTone(880, 0.22, 0.55);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1500);
  } catch {
    /* ignore */
  }
}

type WidgetLook = "card" | "clear" | "minimal";
const LOOK_ORDER: WidgetLook[] = ["card", "clear", "minimal"];

function ClockWidget() {
  const [now, setNow] = useState(() => new Date());
  const [time24h, setTime24h] = useState(
    () => localStorage.getItem("kiro-time-format-24h") !== "false"
  );
  const [minimalFoot, setMinimalFoot] = useState(
    () => localStorage.getItem("kiro-widget-clock-minimal") === "true"
  );

  useEffect(() => {
    let disposed = false;
    let unlistenFn: (() => void) | undefined;
    invoke<Record<string, unknown>>("load_settings")
      .then((s) => {
        if (!disposed && "kiro-time-format-24h" in s) {
          setTime24h(String(s["kiro-time-format-24h"]) !== "false");
        }
      })
      .catch(() => {});
    listen<{ key: string; value: unknown }>("settings-changed", (e) => {
      if (e.payload.key === "kiro-time-format-24h") {
        setTime24h(String(e.payload.value) !== "false");
      }
    })
      .then((f) => {
        if (disposed) f();
        else unlistenFn = f;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlistenFn?.();
    };
  }, []);

  useEffect(() => {
    const id = setVisibleInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const hours24 = now.getHours();
  const isDay = hours24 >= 6 && hours24 < 19;
  const displayHour = time24h ? hours24 : hours24 % 12 || 12;
  const hh = String(displayHour).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  const ampm = hours24 >= 12 ? "PM" : "AM";
  const dateText = now.toLocaleDateString(dateLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const dayPct = Math.min(100, Math.round(((hours24 * 60 + now.getMinutes()) / 1440) * 100));

  return (
    <div className="dw-content">
      <div className="dw-kicker">
        {isDay ? <Sun size={11} /> : <Moon size={11} />}
        <span>{now.toLocaleDateString(dateLocale(), { weekday: "short" })}</span>
      </div>
      <div
        className="dw-clock-time"
        data-no-drag
        style={{ cursor: "pointer" }}
        onClick={() => {
          const next = !minimalFoot;
          setMinimalFoot(next);
          try {
            localStorage.setItem("kiro-widget-clock-minimal", String(next));
          } catch {}
        }}
      >
        <span>
          {hh}
          <span className="dw-clock-colon">:</span>
          {mm}
        </span>
        <span className="dw-clock-sec">{ss}</span>
        {!time24h && <span className="dw-clock-ampm">{ampm}</span>}
      </div>
      <div className="dw-clock-foot">
        <div className="dw-clock-date">{dateText}</div>
        {!minimalFoot && (
          <div className="dw-bar-track" style={{ height: 3 }}>
            <div className="dw-bar-fill is-day" style={{ width: `${dayPct}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}

function WeatherWidget() {
  const t = useT();
  const {
    temperature,
    weatherCondition,
    weatherIcon: WeatherIcon,
    cityName,
    tempUnit,
    tempMax,
    tempMin,
    humidity,
  } = useWeather(true);
  const unit = tempUnit === "fahrenheit" ? "°F" : "°C";

  return (
    <>
      <div className="dw-weather-orb" aria-hidden="true" />
      <div className="dw-content">
        <div className="dw-kicker">
          <span>{t("widget.weather")}</span>
          {humidity !== null && <span className="dw-weather-extra">{humidity}%</span>}
        </div>
        <div className="dw-weather-main">
          <div className="dw-weather-temp">{temperature !== null ? `${temperature}${unit}` : "—"}</div>
          <div className="dw-weather-icon-box">
            <WeatherIcon size={22} strokeWidth={1.8} />
          </div>
        </div>
        <div className="dw-weather-foot">
          <span className="dw-weather-city">{cityName || "—"}</span>
          <span className="dw-weather-cond">
            {tempMax !== null && tempMin !== null
              ? `↑${tempMax}° ↓${tempMin}°`
              : weatherCondition || ""}
          </span>
        </div>
      </div>
    </>
  );
}

function SystemWidget() {
  const t = useT();
  const [m, setM] = useState<SystemMetrics>({
    cpu: 0,
    ram: 0,
    disk_free_gb: 0,
    net_up: 0,
    net_down: 0,
    uptime_secs: 0,
  });
  const [cpuHist, setCpuHist] = useState<number[]>([]);

  useEffect(() => {
    let alive = true;
    const poll = () => {
      invoke<SystemMetrics>("get_system_metrics")
        .then((res) => {
          if (!alive) return;
          setM(res);
          const v = Math.max(0, Math.min(100, Math.round(res.cpu)));
          setCpuHist((prev) => [...prev.slice(-15), v]);
        })
        .catch(() => {});
    };
    if (!document.hidden) poll();
    const id = setVisibleInterval(poll, 3000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  const cpuPct = Math.max(0, Math.min(100, Math.round(m.cpu)));
  const ramPct = Math.max(0, Math.min(100, Math.round(m.ram)));
  const sparkPoints = useMemo(() => {
    if (cpuHist.length < 2) return "";
    const step = 100 / Math.max(1, cpuHist.length - 1);
    return cpuHist.map((v, i) => `${(i * step).toFixed(1)},${(20 - (v / 100) * 18).toFixed(1)}`).join(" ");
  }, [cpuHist]);

  return (
    <div className="dw-content">
      <div className="dw-kicker">
        <Cpu size={11} />
        <span>{t("widget.system")}</span>
        <span className="dw-sys-uptime">{formatUptime(m.uptime_secs)}</span>
      </div>
      {sparkPoints && (
        <svg className="dw-sys-spark" viewBox="0 0 100 22" preserveAspectRatio="none" aria-hidden="true">
          <polyline
            fill="none"
            stroke="var(--kiro-highlight, #60a5fa)"
            strokeWidth="1.6"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={sparkPoints}
          />
          <polygon
            fill="color-mix(in srgb, var(--kiro-highlight, #60a5fa) 22%, transparent)"
            points={`0,22 ${sparkPoints} 100,22`}
          />
        </svg>
      )}
      <div className="dw-sys-bars">
        <div className="dw-sys-row">
          <div className="dw-sys-row-head">
            <span className="dw-sys-label">
              <Cpu size={11} /> CPU
            </span>
            <span>{cpuPct}%</span>
          </div>
          <div className="dw-bar-track">
            <div className="dw-bar-fill" style={{ width: `${cpuPct}%` }} />
          </div>
        </div>
        <div className="dw-sys-row">
          <div className="dw-sys-row-head">
            <span className="dw-sys-label">
              <MemoryStick size={11} /> RAM
            </span>
            <span>{ramPct}%</span>
          </div>
          <div className="dw-bar-track">
            <div className="dw-bar-fill is-ram" style={{ width: `${ramPct}%` }} />
          </div>
        </div>
      </div>
      <div className="dw-sys-foot">
        <span className="dw-sys-chip">
          <HardDrive size={11} /> {m.disk_free_gb} GB
        </span>
        <span className="dw-sys-chip">
          <ArrowDown size={10} /> {formatBytesSpeed(m.net_down)}
        </span>
        <span className="dw-sys-chip">
          <ArrowUp size={10} /> {formatBytesSpeed(m.net_up)}
        </span>
      </div>
    </div>
  );
}

function MediaWidget() {
  const t = useT();
  const [info, setInfo] = useState<MediaInfo>({
    title: "",
    artist: "",
    is_playing: false,
    has_media: false,
  });

  useEffect(() => {
    const apply = (next: MediaInfo | null) => {
      if (!next) return;
      setInfo((prev) => ({
        ...next,
        artwork:
          next.artwork && next.artwork.length > 0
            ? next.artwork
            : prev.title === next.title
              ? prev.artwork
              : [],
      }));
    };
    let disposed = false;
    let unlistenFn: (() => void) | undefined;
    invoke<MediaInfo | null>("get_media_info")
      .then((next) => {
        if (!disposed) apply(next);
      })
      .catch(() => {});
    listen<MediaInfo>("media-update", (e) => apply(e.payload))
      .then((f) => {
        if (disposed) f();
        else unlistenFn = f;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlistenFn?.();
    };
  }, []);

  const artRaw = info.artwork?.[0];
  const art =
    typeof artRaw === "string" &&
    /^(?:data:image\/(?:png|jpeg|jpg|webp|gif|avif|bmp);base64,|blob:)/i.test(artRaw)
      ? artRaw
      : undefined;

  return (
    <>
      {art && (
        <div
          className="dw-media-ambient"
          style={{ backgroundImage: `url("${art.replace(/["\\\r\n]/g, "")}")` }}
          aria-hidden="true"
        />
      )}
      <div className="dw-content">
        <div className="dw-media-wrap">
          <div
            className="dw-media-art"
            data-no-drag
            style={{ cursor: info.has_media ? "pointer" : "default" }}
            onClick={() => {
              if (info.has_media) invoke("open_lyrics_window").catch(() => {});
            }}
          >
            {art ? <img src={art} alt="" draggable={false} /> : <Music size={22} strokeWidth={1.7} />}
            {info.is_playing && (
              <span className="dw-eq" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            )}
          </div>
          <div className="dw-media-body">
            <div className="dw-media-meta">
              <div className="dw-media-title">
                {info.has_media && info.title ? info.title : t("widget.noMedia")}
              </div>
              <div className="dw-media-artist">{info.has_media ? info.artist : "—"}</div>
            </div>
            <div className="dw-media-controls" data-no-drag>
              <button
                type="button"
                className="dw-media-btn"
                aria-label={t("media.previous")}
                onClick={() => invoke("media_previous").catch(() => {})}
              >
                <SkipBack size={13} />
              </button>
              <button
                type="button"
                className="dw-media-btn primary"
                aria-label={info.is_playing ? t("media.pause") : t("media.play")}
                onClick={() => {
                  setInfo((prev) => ({ ...prev, is_playing: !prev.is_playing }));
                  invoke("media_play_pause").catch(() => {});
                }}
              >
                {info.is_playing ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <button
                type="button"
                className="dw-media-btn"
                aria-label={t("media.next")}
                onClick={() => invoke("media_next").catch(() => {})}
              >
                <SkipForward size={13} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function NoteWidget() {
  const t = useT();
  const [text, setText] = useState(() => localStorage.getItem(STICKY_NOTE_KEY) || "");
  const [savedLabel, setSavedLabel] = useState("");
  const [checklistMode, setChecklistMode] = useState(
    () => localStorage.getItem("kiro-widget-note-checklist") === "true"
  );
  const [newItemText, setNewItemText] = useState("");
  const saveTimer = useRef<number | undefined>(undefined);
  const flashTimer = useRef<number | undefined>(undefined);

  const pendingLocalRef = useRef(false);
  const latestTextRef = useRef(text);
  latestTextRef.current = text;

  useEffect(() => {
    let disposed = false;
    let unlistenFn: (() => void) | undefined;
    invoke<Record<string, unknown>>("load_settings")
      .then((s) => {
        const remote = s[STICKY_NOTE_KEY];
        if (!disposed && !pendingLocalRef.current && typeof remote === "string") {
          setText(remote);
          latestTextRef.current = remote;
          try {
            localStorage.setItem(STICKY_NOTE_KEY, remote);
          } catch {}
        }
      })
      .catch(() => {});
    listen<{ key: string; value: unknown }>("settings-changed", (e) => {
      if (e.payload.key === STICKY_NOTE_KEY && typeof e.payload.value === "string") {
        // Ignore stale echoes while the user has newer unsaved text locally.
        if (pendingLocalRef.current && e.payload.value !== latestTextRef.current) return;
        setText(e.payload.value);
        latestTextRef.current = e.payload.value;
      }
    })
      .then((f) => {
        if (disposed) f();
        else unlistenFn = f;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlistenFn?.();
      window.clearTimeout(saveTimer.current);
      window.clearTimeout(flashTimer.current);
      // A close/disable inside the 400 ms debounce window must not drop the
      // last edit from settings.json; flush it now instead of cancelling.
      if (pendingLocalRef.current) {
        invoke("save_setting", { key: STICKY_NOTE_KEY, value: latestTextRef.current }).catch(() => {});
      }
    };
  }, []);

  const persist = (val: string) => {
    setText(val);
    latestTextRef.current = val;
    pendingLocalRef.current = true;
    try {
      localStorage.setItem(STICKY_NOTE_KEY, val);
    } catch {}
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      invoke("save_setting", { key: STICKY_NOTE_KEY, value: val })
        .then(() => {
          if (latestTextRef.current === val) pendingLocalRef.current = false;
          setSavedLabel(t("notepad.saved"));
          window.clearTimeout(flashTimer.current);
          flashTimer.current = window.setTimeout(() => setSavedLabel(""), 1400);
        })
        .catch(() => {
          if (latestTextRef.current === val) pendingLocalRef.current = false;
        });
    }, 400);
  };

  const lines = text.split(/\r?\n/);

  const toggleLine = (idx: number) => {
    const nextLines = lines.map((line, i) => {
      if (i !== idx) return line;
      if (/^\[x\]\s*/i.test(line)) return line.replace(/^\[x\]\s*/i, "");
      if (/^\[\s?\]\s*/.test(line)) return `[x] ${line.replace(/^\[\s?\]\s*/, "")}`;
      return `[x] ${line}`;
    });
    persist(nextLines.join("\n"));
  };

  const addChecklistItem = () => {
    const val = newItemText.trim();
    if (!val) return;
    setNewItemText("");
    persist(text ? `${text.replace(/\s+$/, "")}\n${val}` : val);
  };

  return (
    <div className="dw-content">
      <div className="dw-kicker">
        <StickyNote size={11} />
        <span>{t("widget.note")}</span>
        <button
          type="button"
          data-no-drag
          className={`dw-icon-btn${checklistMode ? " active" : ""}`}
          style={{ width: 17, height: 17, marginLeft: "auto" }}
          onClick={() => {
            const next = !checklistMode;
            setChecklistMode(next);
            try {
              localStorage.setItem("kiro-widget-note-checklist", String(next));
            } catch {}
          }}
        >
          <ListChecks size={10} />
        </button>
      </div>
      {checklistMode ? (
        <div className="dw-checklist" data-no-drag>
          <div className="dw-checklist-items">
            {lines
              .map((line, origIdx) => ({ line, origIdx }))
              .filter(({ line }) => line.trim().length > 0)
              .map(({ line, origIdx }) => {
                const checked = /^\[x\]\s*/i.test(line);
                const label = line.replace(/^\[[ xX]?\]\s*/, "");
                return (
                  <button
                    key={`${origIdx}-${label}`}
                    type="button"
                    className={`dw-checklist-row${checked ? " is-done" : ""}`}
                    onClick={() => toggleLine(origIdx)}
                  >
                    <span className="dw-check-box">{checked ? "✓" : ""}</span>
                    <span className="dw-check-label">{label}</span>
                  </button>
                );
              })}
          </div>
          <div className="dw-checklist-add">
            <input
              type="text"
              value={newItemText}
              placeholder="+"
              onChange={(e) => setNewItemText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addChecklistItem();
              }}
            />
            <button type="button" onClick={addChecklistItem}>
              <Plus size={10} />
            </button>
          </div>
        </div>
      ) : (
        <textarea
          data-no-drag
          className="dw-note-textarea"
          placeholder={t("widget.notePlaceholder")}
          value={text}
          onChange={(e) => persist(e.target.value)}
        />
      )}
      <div className="dw-note-foot" data-no-drag>
        <span>{savedLabel || `${text.length}`}</span>
        <div className="dw-note-foot-right">
          {text && (
            <button
              type="button"
              className="dw-icon-btn danger"
              style={{ width: 18, height: 18 }}
              title={t("shelf.clear")}
              onClick={() => persist("")}
            >
              <Trash2 size={10} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function WaterWidget() {
  const t = useT();
  const [state, setState] = useState<WaterSyncPayload>(() => {
    const day = todayWaterKey();
    const cupMl = Math.max(100, readInt(WATER_CUP_ML_KEY, 250));
    const goal = Math.max(1, readInt(WATER_GOAL_KEY, 8));
    const ml = readInt(`${day}-ml`, readInt(day, 0) * cupMl);
    const streak = readInt(WATER_STREAK_KEY, 0);
    return { day, ml, goal, cupMl, streak };
  });

  const applySync = useCallback((raw: unknown) => {
    if (!raw) return;
    try {
      const parsed = (typeof raw === "string" ? JSON.parse(raw) : raw) as Partial<WaterSyncPayload>;
      const day = todayWaterKey();
      if (parsed.day !== day) return;
      setState((prev) => {
        const nextGoal = typeof parsed.goal === "number" && parsed.goal > 0 ? parsed.goal : prev.goal;
        const nextCupMl = typeof parsed.cupMl === "number" && parsed.cupMl >= 100 ? parsed.cupMl : prev.cupMl;
        const nextMl = typeof parsed.ml === "number" ? parsed.ml : prev.ml;
        if (nextMl >= nextGoal * nextCupMl) {
          try {
            localStorage.setItem(WATER_STREAK_DAY_KEY, day);
          } catch {}
        }
        return {
          day,
          ml: nextMl,
          goal: nextGoal,
          cupMl: nextCupMl,
          streak: typeof parsed.streak === "number" ? parsed.streak : prev.streak,
        };
      });
    } catch {}
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlistenFn: (() => void) | undefined;
    invoke<Record<string, unknown>>("load_settings")
      .then((s) => {
        if (!disposed) applySync(s[WATER_SYNC_KEY]);
      })
      .catch(() => {});
    listen<{ key: string; value: unknown }>("settings-changed", (e) => {
      if (e.payload.key === WATER_SYNC_KEY) applySync(e.payload.value);
    })
      .then((f) => {
        if (disposed) f();
        else unlistenFn = f;
      })
      .catch(() => {});
    const rollover = setVisibleInterval(() => {
      const today = todayWaterKey();
      setState((prev) => (prev.day === today ? prev : { ...prev, day: today, ml: 0 }));
    }, 60_000);
    return () => {
      disposed = true;
      unlistenFn?.();
      window.clearInterval(rollover);
    };
  }, [applySync]);

  const changeMl = (delta: number) => {
    const day = todayWaterKey();
    const curMl = state.day === day ? state.ml : 0;
    const goalMl = state.goal * state.cupMl;
    const nextMl = Math.max(0, Math.min(10000, curMl + delta));
    let nextStreak = state.streak;
    if (nextMl >= goalMl && localStorage.getItem(WATER_STREAK_DAY_KEY) !== day) {
      const prevDay = localStorage.getItem(WATER_STREAK_DAY_KEY);
      nextStreak = prevDay === todayWaterKey(-1) ? nextStreak + 1 : 1;
      try {
        localStorage.setItem(WATER_STREAK_DAY_KEY, day);
        localStorage.setItem(WATER_STREAK_KEY, String(nextStreak));
      } catch {}
    }
    const payload: WaterSyncPayload = {
      day,
      ml: nextMl,
      goal: state.goal,
      cupMl: state.cupMl,
      streak: nextStreak,
    };
    setState(payload);
    try {
      localStorage.setItem(`${day}-ml`, String(nextMl));
      localStorage.setItem(day, String(Math.round(nextMl / state.cupMl)));
      if (nextMl > curMl) localStorage.setItem("kiro-water-last-at", String(Date.now()));
      localStorage.setItem(WATER_SYNC_KEY, JSON.stringify(payload));
    } catch {}
    invoke("save_setting", { key: WATER_SYNC_KEY, value: JSON.stringify(payload) }).catch(() => {});
  };

  const goalMl = state.goal * state.cupMl;
  const pct = Math.min(100, goalMl > 0 ? (state.ml / goalMl) * 100 : 0);

  return (
    <div className="dw-content">
      <div className="dw-kicker">
        <Droplet size={11} style={{ color: "#38bdf8" }} />
        <span>{t("widget.water")}</span>
      </div>
      <div className="dw-water-main">
        <div className="dw-water-val">
          {formatLiters(state.ml)} <span className="dw-water-goal">/ {formatLiters(goalMl)}</span>
        </div>
        {state.streak > 0 && (
          <span className="dw-water-streak">
            <Flame size={11} /> {state.streak}
          </span>
        )}
      </div>
      <div className="dw-bar-track">
        <div className="dw-bar-fill is-water" style={{ width: `${pct}%` }} />
      </div>
      <div className="dw-water-actions" data-no-drag>
        <button
          type="button"
          className="dw-water-btn"
          disabled={state.ml <= 0}
          onClick={() => changeMl(-state.cupMl)}
          aria-label="-"
        >
          <Minus size={11} />
        </button>
        <button
          type="button"
          className="dw-water-btn primary"
          onClick={() => changeMl(state.cupMl)}
        >
          <Plus size={11} /> {state.cupMl}ml
        </button>
      </div>
    </div>
  );
}

function CalendarWidget() {
  const [today, setToday] = useState(() => new Date());

  useEffect(() => {
    const id = setVisibleInterval(() => {
      const n = new Date();
      setToday((prev) => (prev.getDate() === n.getDate() ? prev : n));
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const headers = weekHeader("narrow");
  const cells = useMemo(() => {
    const year = today.getFullYear();
    const month = today.getMonth();
    const first = new Date(year, month, 1);
    const startOffset = (first.getDay() - weekStartsOn() + 7) % 7;
    const gridStart = new Date(year, month, 1 - startOffset);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      return {
        num: d.getDate(),
        inMonth: d.getMonth() === month,
        isToday:
          d.getDate() === today.getDate() &&
          d.getMonth() === today.getMonth() &&
          d.getFullYear() === today.getFullYear(),
      };
    });
  }, [today]);

  const monthTitle = today.toLocaleDateString(dateLocale(), { month: "long", year: "numeric" });

  return (
    <div className="dw-content">
      <div className="dw-cal-head">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <CalendarDays size={12} style={{ color: "var(--kiro-highlight, #60a5fa)" }} />
          {monthTitle}
        </span>
      </div>
      <div className="dw-cal-grid">
        {headers.map((h, i) => (
          <span key={i} className="dw-cal-wd">
            {h}
          </span>
        ))}
        {cells.map((c, i) => (
          <span
            key={i}
            className={`dw-cal-day${c.inMonth ? "" : " is-dim"}${c.isToday ? " is-today" : ""}`}
          >
            {c.num}
          </span>
        ))}
      </div>
    </div>
  );
}

const POMO_MODES = [
  { id: "focus", labelKey: "widget.pomoFocus", secs: 25 * 60 },
  { id: "break", labelKey: "widget.pomoBreak", secs: 5 * 60 },
  { id: "long", labelKey: "widget.pomoLong", secs: 15 * 60 },
] as const;

function PomodoroWidget() {
  const t = useT();
  const [modeIdx, setModeIdx] = useState(0);
  const [remaining, setRemaining] = useState(POMO_MODES[0].secs);
  const [running, setRunning] = useState(false);
  const [doneCount, setDoneCount] = useState(0);

  const cur = POMO_MODES[modeIdx];
  const progress = Math.max(0, Math.min(1, 1 - remaining / cur.secs));
  const r = 27;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - progress);

  const endAtRef = useRef<number | null>(null);
  const completedRef = useRef(false);

  useEffect(() => {
    if (!running) {
      endAtRef.current = null;
      return;
    }
    completedRef.current = false;
    endAtRef.current = Date.now() + remaining * 1000;
    const id = window.setInterval(() => {
      if (endAtRef.current === null) return;
      const left = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0 && !completedRef.current) {
        completedRef.current = true;
        endAtRef.current = null;
        setRunning(false);
        playPomoChime();
        if (modeIdx === 0) setDoneCount((c) => Math.min(4, c + 1));
      }
    }, 250);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, modeIdx]);

  const selectMode = (idx: number) => {
    setModeIdx(idx);
    setRunning(false);
    setRemaining(POMO_MODES[idx].secs);
  };

  return (
    <div className="dw-content">
      <div className="dw-kicker">
        <Timer size={11} style={{ color: "var(--kiro-highlight, #60a5fa)" }} />
        <span>{t("widget.pomodoro")}</span>
      </div>
      <div className="dw-pomo-body">
        <div className="dw-pomo-ring">
          <svg width="66" height="66" viewBox="0 0 66 66">
            <circle
              cx="33"
              cy="33"
              r={r}
              fill="none"
              stroke="color-mix(in srgb, var(--kiro-text, #fff) 12%, transparent)"
              strokeWidth="4.5"
            />
            <circle
              cx="33"
              cy="33"
              r={r}
              fill="none"
              stroke={modeIdx === 0 ? "var(--kiro-highlight, #60a5fa)" : "#34d399"}
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={dashOffset}
              style={{ transition: "stroke-dashoffset 0.35s linear" }}
            />
          </svg>
          <span className="dw-pomo-ring-text">{formatMMSS(remaining)}</span>
        </div>
        <div className="dw-pomo-side" data-no-drag>
          <div className="dw-pomo-modes">
            {POMO_MODES.map((m, i) => (
              <button
                key={m.id}
                type="button"
                className={`dw-chip-btn${modeIdx === i ? " active" : ""}`}
                onClick={() => selectMode(i)}
              >
                {t(m.labelKey)}
              </button>
            ))}
          </div>
          <div className="dw-pomo-actions">
            <button
              type="button"
              className="dw-media-btn primary"
              style={{ flex: 1, height: 26, borderRadius: 8 }}
              onClick={() => {
                if (remaining === 0) setRemaining(cur.secs);
                setRunning((v) => !v);
              }}
            >
              {running ? <Pause size={12} /> : <Play size={12} />}
            </button>
            <button
              type="button"
              className="dw-media-btn"
              style={{ width: 26, height: 26, borderRadius: 8 }}
              onClick={() => {
                setRunning(false);
                setRemaining(cur.secs);
              }}
            >
              <RotateCcw size={12} />
            </button>
          </div>
          <div className="dw-pomo-pips">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={`dw-pomo-pip${i < doneCount ? " done" : ""}`} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function PrayerWidget() {
  const t = useT();
  const prayer = usePrayerTimes(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setVisibleInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const fmtTime = (d: Date) =>
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

  const countdown = useMemo(() => {
    if (!prayer.next) return "—";
    const diffMin = Math.max(0, Math.round((prayer.next.at.getTime() - nowMs) / 60_000));
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    const tr = currentLanguage().startsWith("tr");
    if (tr) return h > 0 ? `${h}s ${m}dk` : `${m}dk`;
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  }, [prayer.next, nowMs]);

  return (
    <div className="dw-content">
      <div className="dw-kicker">
        <Landmark size={11} style={{ color: "var(--kiro-highlight, #60a5fa)" }} />
        <span>{t("widget.prayer")}</span>
      </div>
      {prayer.next && prayer.times ? (
        <>
          <div className="dw-prayer-next">
            <span className="dw-prayer-next-name">{t(`prayer.${prayer.next.key}`)}</span>
            <span className="dw-prayer-countdown">{countdown}</span>
          </div>
          <div className="dw-prayer-grid">
            {PRAYER_KEYS.map((k) => {
              const isNext = prayer.next?.key === k;
              return (
                <div key={k} className={`dw-prayer-cell${isNext ? " is-next" : ""}`}>
                  <span className="dw-prayer-cell-name">{t(`prayer.${k}`)}</span>
                  <span className="dw-prayer-cell-time">{fmtTime(prayer.times![k])}</span>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div style={{ fontSize: 11.5, opacity: 0.65 }}>{t("widget.prayerLoading")}</div>
      )}
    </div>
  );
}

interface AudioSessionInfo {
  pid: number;
  name: string;
  process_path: string | null;
  volume: number;
  is_muted: boolean;
}

interface AudioDeviceInfo {
  id: string;
  name: string;
  is_default: boolean;
}

type MixerSceneId = "game" | "focus" | "music" | "custom";

const CUSTOM_SCENE_KEY = "kiro-mixer-custom-scene";
const MIXER_BROWSER_MUSIC = [
  "chrome",
  "msedge",
  "edge",
  "brave",
  "firefox",
  "opera",
  "vivaldi",
  "spotify",
  "music",
  "vlc",
  "tidal",
  "itunes",
];
const MIXER_VOICE = ["discord", "teams", "zoom", "slack", "skype", "mumble", "ts3", "webex", "meet"];
const MIXER_MEDIA = ["spotify", "music", "tidal", "deezer", "vlc", "foobar", "aimp", "itunes"];

function shortenDeviceName(name: string): string {
  const cleaned = name
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return name;
  return cleaned.length > 18 ? `${cleaned.slice(0, 17).trimEnd()}…` : cleaned;
}

function readCustomScene(): Record<string, number> {
  try {
    const raw = localStorage.getItem(CUSTOM_SCENE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        out[k.toLowerCase()] = Math.max(0, Math.min(1, v));
      }
    }
    return out;
  } catch {
    return {};
  }
}

function matchKeywords(name: string, keywords: string[]): boolean {
  const lower = name.toLowerCase();
  return keywords.some((kw) => lower.includes(kw));
}

function MixerWidget() {
  const t = useT();
  const entitlements = useEntitlements();
  const hasLifetime = entitlements.allAccess;
  const [sessions, setSessions] = useState<AudioSessionInfo[]>([]);
  const [devices, setDevices] = useState<AudioDeviceInfo[]>([]);
  const [activeScene, setActiveScene] = useState<MixerSceneId | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [showUpsell, setShowUpsell] = useState(false);
  const [allMuted, setAllMuted] = useState(false);
  const draggingPidRef = useRef<number | null>(null);
  const pendingVolRef = useRef<Map<number, number>>(new Map());
  const volTimerRef = useRef<number | null>(null);
  const prevMuteMapRef = useRef<Map<number, boolean>>(new Map());
  const sceneTimerRef = useRef<number | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  const flushPendingVolumes = useCallback(() => {
    if (volTimerRef.current !== null) {
      window.clearTimeout(volTimerRef.current);
      volTimerRef.current = null;
    }
    if (pendingVolRef.current.size === 0) return;
    const entries = Array.from(pendingVolRef.current.entries());
    pendingVolRef.current.clear();
    for (const [pid, volume] of entries) {
      invoke("set_app_volume", { pid, volume }).catch(() => {});
    }
  }, []);

  const loadSessions = useCallback(() => {
    if (draggingPidRef.current !== null) return;
    invoke<AudioSessionInfo[]>("get_audio_sessions")
      .then((list) => {
        if (draggingPidRef.current !== null || !Array.isArray(list)) return;
        setSessions((prev) => {
          const same =
            prev.length === list.length &&
            prev.every((p, i) => {
              const n = list[i];
              return (
                p.pid === n.pid &&
                p.name === n.name &&
                p.is_muted === n.is_muted &&
                Math.abs(p.volume - n.volume) < 0.005
              );
            });
          return same ? prev : list;
        });
      })
      .catch(() => {});
  }, []);

  const loadDevices = useCallback(() => {
    invoke<AudioDeviceInfo[]>("get_audio_devices")
      .then((list) => {
        if (!Array.isArray(list)) return;
        setDevices((prev) => {
          const same =
            prev.length === list.length &&
            prev.every((p, i) => {
              const n = list[i];
              return p.id === n.id && p.name === n.name && p.is_default === n.is_default;
            });
          return same ? prev : list;
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadSessions();
    loadDevices();
    const sessTimer = setVisibleInterval(loadSessions, 2000);
    const devTimer = setVisibleInterval(loadDevices, 6000);
    return () => {
      clearInterval(sessTimer);
      clearInterval(devTimer);
      flushPendingVolumes();
      if (sceneTimerRef.current !== null) window.clearTimeout(sceneTimerRef.current);
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    };
  }, [loadSessions, loadDevices, flushPendingVolumes]);

  const currentDevice = useMemo(
    () => devices.find((d) => d.is_default) ?? devices[0] ?? null,
    [devices]
  );

  const cycleOutputDevice = () => {
    if (devices.length < 2) return;
    const idx = devices.findIndex((d) => d.is_default);
    const next = devices[(idx + 1) % devices.length];
    if (!next) return;
    setDevices((prev) => prev.map((d) => ({ ...d, is_default: d.id === next.id })));
    invoke("set_default_audio_device", { id: next.id })
      .then(() => {
        loadDevices();
        window.setTimeout(loadSessions, 250);
      })
      .catch(() => loadDevices());
  };

  const handleMuteAllToggle = () => {
    if (sessions.length === 0) return;
    if (!allMuted) {
      const snap = new Map<number, boolean>();
      for (const s of sessions) snap.set(s.pid, s.is_muted);
      prevMuteMapRef.current = snap;
      setAllMuted(true);
      setSessions((prev) => prev.map((s) => ({ ...s, is_muted: true })));
      void Promise.all(
        sessions.map((s) => invoke("set_app_mute", { pid: s.pid, muted: true }).catch(() => {}))
      );
    } else {
      const snap = prevMuteMapRef.current;
      setAllMuted(false);
      setSessions((prev) =>
        prev.map((s) => ({ ...s, is_muted: snap.get(s.pid) ?? false }))
      );
      void Promise.all(
        sessions.map((s) =>
          invoke("set_app_mute", { pid: s.pid, muted: snap.get(s.pid) ?? false }).catch(() => {})
        )
      );
    }
  };

  const handleAppVolume = (pid: number, nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setSessions((prev) =>
      prev.map((s) =>
        s.pid === pid ? { ...s, volume: clamped, is_muted: clamped > 0 ? false : s.is_muted } : s
      )
    );
    pendingVolRef.current.set(pid, clamped);
    if (volTimerRef.current === null) {
      volTimerRef.current = window.setTimeout(flushPendingVolumes, 50);
    }
  };

  const handleAppMute = (pid: number, currentMuted: boolean) => {
    const nextMuted = !currentMuted;
    setSessions((prev) =>
      prev.map((s) => (s.pid === pid ? { ...s, is_muted: nextMuted } : s))
    );
    if (!nextMuted) setAllMuted(false);
    invoke("set_app_mute", { pid, muted: nextMuted }).catch(() => {});
  };

  const saveCustomScene = () => {
    if (!hasLifetime) {
      setShowUpsell(true);
      return;
    }
    const map: Record<string, number> = {};
    for (const s of sessions) {
      map[s.name.toLowerCase()] = Number(s.volume.toFixed(2));
    }
    const json = JSON.stringify(map);
    try {
      localStorage.setItem(CUSTOM_SCENE_KEY, json);
    } catch {}
    invoke("save_setting", { key: CUSTOM_SCENE_KEY, value: json }).catch(() => {});
    setSavedNotice(true);
    if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => setSavedNotice(false), 1600);
  };

  const applyScene = (scene: MixerSceneId) => {
    if (!hasLifetime) {
      setShowUpsell((v) => !v);
      return;
    }
    if (sessions.length === 0) return;
    setShowUpsell(false);
    const customMap = scene === "custom" ? readCustomScene() : {};
    const updates = sessions.map((s) => {
      let target = s.volume;
      if (scene === "game") {
        if (matchKeywords(s.name, MIXER_VOICE)) target = 0.9;
        else if (matchKeywords(s.name, MIXER_BROWSER_MUSIC)) target = 0.2;
        else target = 1.0;
      } else if (scene === "focus") {
        target = matchKeywords(s.name, MIXER_VOICE) ? 1.0 : 0.15;
      } else if (scene === "music") {
        target = matchKeywords(s.name, MIXER_MEDIA) ? 1.0 : 0.45;
      } else if (scene === "custom") {
        const saved = customMap[s.name.toLowerCase()];
        if (saved !== undefined) target = saved;
      }
      return { pid: s.pid, volume: target };
    });

    const volByPid = new Map(updates.map((u) => [u.pid, u.volume]));
    setSessions((prev) =>
      prev.map((s) => {
        const vol = volByPid.get(s.pid);
        return vol === undefined ? s : { ...s, volume: vol, is_muted: vol <= 0 ? s.is_muted : false };
      })
    );
    setAllMuted(false);
    setActiveScene(scene);
    if (sceneTimerRef.current !== null) window.clearTimeout(sceneTimerRef.current);
    sceneTimerRef.current = window.setTimeout(() => setActiveScene(null), 2200);

    void Promise.all(
      updates.map((u) =>
        invoke("set_app_volume", { pid: u.pid, volume: u.volume }).catch(() => {})
      )
    );
  };

  const sceneDefs: { id: MixerSceneId; labelKey: string; icon: typeof Gamepad2 }[] = [
    { id: "game", labelKey: "widget.mixer.sceneGame", icon: Gamepad2 },
    { id: "focus", labelKey: "widget.mixer.sceneFocus", icon: Mic },
    { id: "music", labelKey: "widget.mixer.sceneMusic", icon: Music },
    { id: "custom", labelKey: "widget.mixer.sceneCustom", icon: savedNotice ? Check : Save },
  ];

  return (
    <div className="dw-content dw-mixer-root">
      <div className="dw-kicker">
        <SlidersHorizontal size={11} style={{ color: "var(--kiro-highlight, #60a5fa)" }} />
        <span>{t("widget.mixer")}</span>
      </div>

      <div className="dw-mixer-toolbar" data-no-drag>
        <button
          type="button"
          className="dw-mixer-device-btn"
          title={t("widget.mixer.switchDevice")}
          disabled={devices.length < 2}
          onClick={cycleOutputDevice}
        >
          <Headphones size={10.5} />
          <span>{currentDevice ? shortenDeviceName(currentDevice.name) : "—"}</span>
        </button>
        <button
          type="button"
          className={`dw-mixer-muteall-btn${allMuted ? " is-muted" : ""}`}
          title={allMuted ? t("widget.mixer.unmuteAll") : t("widget.mixer.muteAll")}
          disabled={sessions.length === 0}
          onClick={handleMuteAllToggle}
        >
          {allMuted ? <VolumeX size={11} /> : <Volume2 size={11} />}
        </button>
      </div>

      <div className="dw-mixer-list" data-no-drag>
        {sessions.length === 0 ? (
          <div className="dw-mixer-empty">{t("widget.mixer.empty")}</div>
        ) : (
          sessions.map((s) => {
            const pct = s.is_muted ? 0 : Math.round(s.volume * 100);
            return (
              <div key={s.pid} className={`dw-mixer-row${s.is_muted ? " is-muted" : ""}`}>
                <button
                  type="button"
                  className="dw-mixer-mute-btn"
                  aria-label={s.name}
                  onClick={() => handleAppMute(s.pid, s.is_muted)}
                >
                  {s.is_muted || s.volume <= 0 ? <VolumeX size={11} /> : <Volume2 size={11} />}
                </button>
                <span className="dw-mixer-name" title={s.name}>{s.name}</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={pct}
                  className="dw-mixer-slider"
                  onPointerDown={() => { draggingPidRef.current = s.pid; }}
                  onPointerUp={() => { draggingPidRef.current = null; flushPendingVolumes(); }}
                  onPointerCancel={() => { draggingPidRef.current = null; flushPendingVolumes(); }}
                  onChange={(e) => handleAppVolume(s.pid, Number(e.target.value) / 100)}
                />
                <span className="dw-mixer-pct">{pct}%</span>
              </div>
            );
          })
        )}
      </div>

      <div className="dw-mixer-scenes-wrap" data-no-drag>
        <div className="dw-mixer-scenes">
          {!hasLifetime && (
            <span className="dw-mixer-vip-badge" title={t("widget.mixer.lifetimeHint")}>
              <Crown size={9.5} />
            </span>
          )}
          {sceneDefs.map(({ id, labelKey, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`dw-mixer-scene-btn${activeScene === id ? " is-active" : ""}${!hasLifetime ? " is-locked" : ""}`}
              onClick={() => applyScene(id)}
              title={id === "custom" && savedNotice ? t("widget.mixer.saved") : t(labelKey)}
            >
              <Icon size={10} />
              <span>{id === "custom" && savedNotice ? t("widget.mixer.saved") : t(labelKey)}</span>
            </button>
          ))}
          <button
            type="button"
            className="dw-mixer-save-btn"
            title={t("widget.mixer.saveScene")}
            onClick={saveCustomScene}
            disabled={hasLifetime && sessions.length === 0}
          >
            <Plus size={10.5} />
          </button>
        </div>

        {showUpsell && !hasLifetime && (
          <div className="dw-mixer-upsell">
            <span>{t("widget.mixer.lifetimeHint")}</span>
            <button
              type="button"
              onClick={() => void openSettingsAt("store")}
            >
              {t("widget.mixer.openStore")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function WidgetWindow() {
  const t = useT();
  const rawId = new URLSearchParams(window.location.search).get("id");
  const widgetId: DesktopWidgetId = isDesktopWidgetId(rawId) ? rawId : "clock";
  const [pinned, setPinned] = useState(false);
  const [locked, setLocked] = useState(false);
  const [look, setLook] = useState<WidgetLook>(() => {
    const saved = localStorage.getItem(`kiro-widget-look-${widgetId}`);
    return saved === "clear" || saved === "minimal" ? saved : "card";
  });

  const cycleLook = () => {
    const idx = LOOK_ORDER.indexOf(look);
    const next = LOOK_ORDER[(idx + 1) % LOOK_ORDER.length];
    setLook(next);
    try {
      localStorage.setItem(`kiro-widget-look-${widgetId}`, next);
    } catch {}
  };

  useEffect(() => {
    const cleanTheme = initTheme();
    initUiFont();
    return () => {
      if (typeof cleanTheme === "function") cleanTheme();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlistenFn: (() => void) | undefined;
    invoke<DesktopWidgetsState>("desktop_widgets_list")
      .then((s) => {
        if (disposed) return;
        setPinned(!!s.positions?.[widgetId]?.pinned);
        setLocked(!!s.positions?.[widgetId]?.locked);
      })
      .catch(() => {});
    listen<DesktopWidgetsState>("desktop-widgets-changed", (e) => {
      setPinned(!!e.payload.positions?.[widgetId]?.pinned);
      setLocked(!!e.payload.positions?.[widgetId]?.locked);
    })
      .then((f) => {
        if (disposed) f();
        else unlistenFn = f;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlistenFn?.();
    };
  }, [widgetId]);

  const handleDragStart = (e: MouseEvent<HTMLDivElement>) => {
    if (locked || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, textarea, input, select, [data-no-drag]")) return;
    getCurrentWindow().startDragging().catch(() => {});
  };

  const togglePin = () => {
    const next = !pinned;
    setPinned(next);
    invoke("desktop_widget_set_pinned", { id: widgetId, pinned: next }).catch(() => {});
  };

  const toggleLock = () => {
    const next = !locked;
    setLocked(next);
    invoke("desktop_widget_set_locked", { id: widgetId, locked: next }).catch(() => {});
  };

  const closeSelf = () => {
    invoke("desktop_widget_toggle", { id: widgetId }).catch(() => {});
  };

  return (
    <div className="dw-root">
      <div
        className={`dw-card dw-look-${look}${pinned ? " is-pinned" : ""}${locked ? " is-locked" : ""}`}
        onMouseDown={handleDragStart}
      >
        <div
          className={`dw-actions${pinned || locked ? " always-visible" : ""}`}
          data-no-drag
        >
          <button
            type="button"
            className="dw-icon-btn"
            title={
              currentLanguage().startsWith("tr")
                ? { card: "Kart görünümü", clear: "Şeffaf görünüm", minimal: "Minimal görünüm" }[look]
                : { card: "Card style", clear: "Clear style", minimal: "Minimal style" }[look]
            }
            onClick={cycleLook}
          >
            <Layers size={10.5} />
          </button>
          <button
            type="button"
            className={`dw-icon-btn${locked ? " is-lock-on" : ""}`}
            title={locked ? t("widget.unlock") : t("widget.lock")}
            onClick={toggleLock}
          >
            {locked ? <Lock size={10.5} /> : <Unlock size={10.5} />}
          </button>
          <button
            type="button"
            className={`dw-icon-btn${pinned ? " active" : ""}`}
            title={pinned ? t("widget.pinDesktop") : t("widget.pinTop")}
            onClick={togglePin}
          >
            {pinned ? <PinOff size={10.5} /> : <Pin size={10.5} />}
          </button>
          <button
            type="button"
            className="dw-icon-btn danger"
            title={t("widget.close")}
            onClick={closeSelf}
          >
            <X size={10.5} />
          </button>
        </div>

        {widgetId === "clock" && <ClockWidget />}
        {widgetId === "weather" && <WeatherWidget />}
        {widgetId === "system" && <SystemWidget />}
        {widgetId === "media" && <MediaWidget />}
        {widgetId === "note" && <NoteWidget />}
        {widgetId === "water" && <WaterWidget />}
        {widgetId === "calendar" && <CalendarWidget />}
        {widgetId === "pomodoro" && <PomodoroWidget />}
        {widgetId === "prayer" && <PrayerWidget />}
        {widgetId === "mixer" && <MixerWidget />}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WidgetWindow />
  </StrictMode>
);
