import { Suspense, lazy } from "react";
import { motion, AnimatePresence, useAnimation } from "framer-motion";
import { useEffect, useState, useCallback, useRef, useMemo, memo } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { UpdateCheckResult } from "./updater";
import "./App.css";
import "./surfaces.css";
import { initTheme, STYLE_OPACITY } from "./theme";
import { hydrateStorageFromSettings } from "./storage";
import { PlayIcon, PauseIcon, SkipBackIcon, SkipForwardIcon, VolumeLowIcon, VolumeHighIcon, MusicNoteIcon } from "./icons";
import { CompactMediaPlayer } from "./CompactMediaPlayer";
import { MediaArtworkSkin, nextMediaSkin, type MediaSkin } from "./components/MediaArtworkSkin";
import { SyncedLyrics } from "./components/SyncedLyrics";
import { executeLocalCommand, parseLocalCommand } from "./localCommands";
import { artTheme, FALLBACK_THEME, type ArtTheme } from "./music/palette";
import { useWeather } from "./hooks/useWeather";
import { useAirQuality, AQI_COLORS } from "./hooks/useAirQuality";
import { useSettingsSync } from "./hooks/useSettingsSync";
import { useTrailingThrottle } from "./hooks/useTrailingThrottle";
import { useCaldav } from "./hooks/useCaldav";
import { NotchCalendar } from "./components/NotchCalendar";
import { NotchClock, StopwatchReadout, requestClockTab } from "./components/NotchClock";
import { MediaSourceButton, type MediaSession } from "./components/MediaSourceButton";
const ConnectionsView = lazy(() => import("./components/ConnectionsView").then((m) => ({ default: m.ConnectionsView })));
const NotchTour = lazy(() => import("./components/NotchTour").then((m) => ({ default: m.NotchTour })));
const NotchWhatsNew = lazy(() => import("./components/NotchWhatsNew").then((m) => ({ default: m.NotchWhatsNew })));
import { useStopwatch } from "./hooks/useStopwatch";
import { t as translate, useT, dateLocale, currentLanguage } from "./i18n";
import { NotchShelf, useShelf } from "./components/NotchShelf";
const NotchPhoneDrop = lazy(() => import("./components/NotchPhoneDrop").then((m) => ({ default: m.NotchPhoneDrop })));
const NotchJarvis = lazy(() => import("./components/NotchJarvis"));
import { parseCcLayout, parsePanelOrder, resolveCcLayout, type CcKind } from "./panelOrder";
import { NotchProgressBorder } from "./components/NotchProgressBorder";
import { WellbeingHubIcon, WellbeingHubPanel, type WellbeingTab } from "./components/FocusPomodoroPanel";
const SoundscapePanel = lazy(() => import("./components/SoundscapePanel").then((m) => ({ default: m.SoundscapePanel })));
import { ATMOSFER_AUTO_POMO_KEY, soundscapeEngine } from "./soundscapeEngine";
import { entitlementHasLifetime, entitlementHasTheme, getEntitlements } from "./store/entitlements";
const BreathPanel = lazy(() => import("./components/BreathPanel").then((m) => ({ default: m.BreathPanel })));
import { bumpWaterIntake } from "./components/WaterTracker";
import { usePomodoro, type PomodoroPhase } from "./hooks/usePomodoro";
import { PET_PLAY_EVENT } from "./petBehaviour";
import { SurfaceShape } from "./components/SurfaceShape";
import { SEASON_SETTING, setSeasonTheme, startLaunchPreview } from "./season";
// Loaded on demand so the ~105 KB season/pack renderer never sits in front of
// the first paint of the notch. React starts the import on the first render
// and swaps the layer in as soon as the chunk is evaluated.
const SeasonLayer = lazy(() =>
  import("./components/SeasonLayer").then((m) => ({ default: m.SeasonLayer })),
);
const AiMarkdown = lazy(() => import("./aiMarkdown").then((m) => ({ default: m.AiMarkdown })));
import { AI_MAX_IMAGES, fileToAiImage, imageFilesFrom, imageFilesFromDataTransfer, type AiImage } from "./aiImage";
import { playAgentSound } from "./agentSounds";
import { AgentLeft, AgentPanel, type AgentActivity } from "./components/AgentStatus";
import type { WidgetConfig } from "./components/StatusWidgetConfig";
import { parseWidgetConfig } from "./widgetCatalog";
import {
  DEFAULT_DUAL_CLOCK_ZONE,
  dayShiftLabel,
  formatZoneTime,
  measureDualClock,
  zoneDayShift,
  zoneDifferenceLabel,
  zoneOffsetLabel,
} from "./dualClock";
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  MemoryStick,
  HardDrive,
  ArrowUpDown,
  Timer,
  Disc3,
  AlignLeft,
  Pin,
  Bell,
  Landmark,
  Sunrise,
  Sun,
  Sunset,
  MoonStar,
  Clock,
  CloudSun,
  StickyNote,
  Droplet,
  Lock,
  Moon,
  RotateCw,
  Power,
  Coffee,
  RefreshCw,
  LogOut,
  Music,
  CalendarDays,
  QrCode,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import {
  NotchMascotEyes,
  MASCOT_EYE_VARIANTS,
  NOTCH_EYE_COLOR_KEY,
  normalizeNotchEyeColor,
  type MascotEyeVariant,
} from "./components/NotchMascotEyes";
import { DESKTOP_WIDGETS, type DesktopWidgetId, type DesktopWidgetsState } from "./desktopWidgets";
import { usePrayerTimes } from "./hooks/usePrayerTimes";
import { PRAYER_KEYS } from "./prayerTimes";
import { setVisibleInterval, setRegionInterval } from "./hooks/visibleInterval";

const AI_PROVIDERS = ["claude", "openai", "gemini", "openrouter", "groq", "deepseek", "mistral", "xai", "perplexity", "freebuff"] as const;

const AI_PROVIDER_LABELS: Record<string, string> = {
  claude: "Claude",
  openai: "ChatGPT",
  gemini: "Gemini",
  openrouter: "OpenRouter",
  groq: "Groq",
  deepseek: "DeepSeek",
  mistral: "Mistral",
  xai: "Grok",
  perplexity: "Perplexity",
  freebuff: "Freebuff",
};

/** Each assistant keeps its own brand colour, so the button and the panel
 *  header say who is answering at a glance. */
const AI_PROVIDER_ACCENTS: Record<string, string> = {
  claude: "#d97757",
  openai: "#10a37f",
  gemini: "#8e75b2",
  openrouter: "#6467f2",
  groq: "#f55036",
  deepseek: "#4d6bfe",
  mistral: "#fa500f",
  xai: "#e2e8f0",
  perplexity: "#20b8cd",
  freebuff: "#a3c76a",
};

function aiProviderName(id: string): string {
  return AI_PROVIDER_LABELS[id] ?? "Claude";
}

// Claude keeps the original setting names so an existing key/model survives.
const AI_KEY_SETTINGS: Record<string, string> = {
  claude: "kiro-ai-key",
  openai: "kiro-ai-key-openai",
  gemini: "kiro-ai-key-gemini",
  openrouter: "kiro-ai-key-openrouter",
  groq: "kiro-ai-key-groq",
  deepseek: "kiro-ai-key-deepseek",
  mistral: "kiro-ai-key-mistral",
  xai: "kiro-ai-key-xai",
  perplexity: "kiro-ai-key-perplexity",
  freebuff: "kiro-ai-key-freebuff",
};

const AI_MODEL_SETTINGS: Record<string, string> = {
  claude: "kiro-ai-model",
  openai: "kiro-ai-model-openai",
  gemini: "kiro-ai-model-gemini",
  openrouter: "kiro-ai-model-openrouter",
  groq: "kiro-ai-model-groq",
  deepseek: "kiro-ai-model-deepseek",
  mistral: "kiro-ai-model-mistral",
  xai: "kiro-ai-model-xai",
  perplexity: "kiro-ai-model-perplexity",
  freebuff: "kiro-ai-model-freebuff",
};

const AI_DEFAULT_MODELS: Record<string, string> = {
  claude: "claude-sonnet-4-5",
  openai: "gpt-4o-mini",
  // Google retires concrete Gemini ids regularly (`gemini-2.0-flash` and
  // `gemini-2.5-flash` are already closed to new users), and the numbered
  // flash releases differ wildly in latency. Measured with this key:
  // `gemini-3.5-flash` and `gemini-3.6-flash` take 14-16 s even for a
  // one-line answer, `gemini-3.8-flash` ~4 s, while the moving
  // `gemini-flash-latest` alias answers in ~2.5 s. Use the alias so the
  // fastest current flash is picked automatically.
  gemini: "gemini-flash-latest",
  // OpenRouter proxies every vendor behind one key, so the id is a free-form
  // `vendor/model` string. A cheap fast model is the least surprising start.
  openrouter: "openai/gpt-4o-mini",
  groq: "llama-3.3-70b-versatile",
  deepseek: "deepseek-chat",
  mistral: "mistral-small-latest",
  xai: "grok-3-mini",
  perplexity: "sonar",
  // Freebuff's own default coding model.
  freebuff: "deepseek-v4.1-flash",
};

const AI_KEY_PLACEHOLDERS: Record<string, string> = {
  claude: "sk-ant-...",
  openai: "sk-...",
  gemini: "AIza...",
  openrouter: "sk-or-v1-...",
  groq: "gsk_...",
  deepseek: "sk-...",
  mistral: "...",
  xai: "xai-...",
  perplexity: "pplx-...",
  freebuff: "cb_...",
};

// Short, curated lists. Nobody should have to know a model id to ask a question.
const AI_MODEL_PRESETS: Record<string, string[]> = {
  claude: ["claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-4-5"],
  openai: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1", "o4-mini"],
  gemini: ["gemini-flash-latest", "gemini-3.7-flash", "gemini-3.1-flash-lite", "gemini-pro-latest"],
  openrouter: [
    "openai/gpt-4o-mini",
    "anthropic/claude-3.5-sonnet",
    "google/gemini-2.0-flash-001",
    "meta-llama/llama-3.3-70b-instruct",
    "deepseek/deepseek-chat",
  ],
  groq: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "qwen/qwen3-32b", "openai/gpt-oss-120b"],
  deepseek: ["deepseek-chat", "deepseek-reasoner"],
  mistral: ["mistral-small-latest", "mistral-large-latest", "open-mistral-nemo"],
  xai: ["grok-3-mini", "grok-3", "grok-2-vision-1212"],
  perplexity: ["sonar", "sonar-pro", "sonar-reasoning-pro"],
  freebuff: [
    "deepseek-v4.1-flash",
    "deepseek-v4.1-flash-fast",
    "solar-pro-4",
    "gpt-6-luna",
  ],
};

// Model ids Google already retired, plus the two flash releases that take
// 14-16 s per answer. An old settings file can still hold one, so rewrite it
// once instead of sending a request that is guaranteed to fail or crawl.
function migrateAiModels() {
  const stored = (localStorage.getItem("kiro-ai-model-gemini") ?? "").trim().toLowerCase();
  if (!stored) return;
  const retired =
    stored.startsWith("gemini-1.0") ||
    stored.startsWith("gemini-1.5") ||
    stored.startsWith("gemini-2.0") ||
    stored.startsWith("gemini-2.5");
  const sluggish = stored === "gemini-3.5-flash" || stored === "gemini-3.6-flash";
  if (retired || sluggish) {
    const model = AI_DEFAULT_MODELS.gemini;
    localStorage.setItem("kiro-ai-model-gemini", model);
    invoke("save_setting", { key: "kiro-ai-model-gemini", value: model }).catch(() => {});
  }
}

function aiHasKey(provider: string): boolean {
  return !!localStorage.getItem(AI_KEY_SETTINGS[provider] ?? "")?.trim();
}

// One critically damped spring for the notch's width, height and corners, so the shape settles
// together without overshooting or wobbling.
const SHELL_SPRING = { type: "spring", stiffness: 400, damping: 40 } as const;

// Timer chime, synthesized with Web Audio so there's no asset. The context is made on the
// Start click so autoplay lets it play when the timer ends.
let timerChimeCtx: AudioContext | null = null;
let timerChimeSuspendId: number | undefined;

const getTimerChimeCtx = (): AudioContext | null => {
  try {
    if (!timerChimeCtx) timerChimeCtx = new AudioContext();
    if (timerChimeCtx.state === "suspended") timerChimeCtx.resume().catch(() => {});
    if (timerChimeSuspendId) window.clearTimeout(timerChimeSuspendId);
    timerChimeSuspendId = window.setTimeout(() => {
      if (timerChimeCtx && timerChimeCtx.state === "running") {
        timerChimeCtx.suspend().catch(() => {});
      }
    }, 3000);
    return timerChimeCtx;
  } catch {
    return null;
  }
};

const playTimerChime = () => {
  const ctx = getTimerChimeCtx();
  if (!ctx) return;
  const start = ctx.currentTime + 0.02;
  const master = ctx.createGain();
  master.gain.value = 0.45;
  master.connect(ctx.destination);

  // Rising bell (A5, C#6, E6) with a quiet harmonic.
  const notes = [
    { freq: 880.0, at: 0 },
    { freq: 1108.73, at: 0.18 },
    { freq: 1318.51, at: 0.36 },
  ];
  notes.forEach(({ freq, at }) => {
    const osc = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const gain = ctx.createGain();
    const harmonicGain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    harmonic.type = "sine";
    harmonic.frequency.value = freq * 2.01;
    harmonicGain.gain.value = 0.12;
    gain.gain.setValueAtTime(0.0001, start + at);
    gain.gain.exponentialRampToValueAtTime(0.32, start + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 1.4);
    osc.connect(gain);
    harmonic.connect(harmonicGain);
    harmonicGain.connect(gain);
    gain.connect(master);
    osc.start(start + at);
    harmonic.start(start + at);
    osc.stop(start + at + 1.5);
    harmonic.stop(start + at + 1.5);
  });
};

// Simple SVG icons
function WifiIcon({ enabled, connected }: { enabled: boolean; connected: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity={!enabled ? 0.4 : connected ? 1 : 0.7}>
      <path d="M5 12.55a11 11 0 0 1 14.08 0" />
      <path d="M1.42 9a16 16 0 0 1 21.16 0" />
      <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
      <line x1="12" y1="20" x2="12.01" y2="20" />
    </svg>
  );
}

function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function batteryTooltip(charging: boolean, level: number, secondsLeft: number | null): string {
  if (charging && level >= 100) return translate("battery.full");
  const state = translate(charging ? "battery.charging" : "battery.onBattery");
  if (secondsLeft === null || secondsLeft <= 0) return translate("battery.status", { state, level });
  return translate(charging ? "battery.untilFull" : "battery.left", { state, level, duration: formatDuration(secondsLeft) });
}

function EthernetIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="16" height="11" rx="2" />
      <path d="M8 15v3h8v-3" />
      <line x1="9" y1="8" x2="9" y2="11" />
      <line x1="12" y1="8" x2="12" y2="11" />
      <line x1="15" y1="8" x2="15" y2="11" />
    </svg>
  );
}

function TrayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="6" height="6" rx="1" />
      <rect x="15" y="3" width="6" height="6" rx="1" />
      <rect x="15" y="15" width="6" height="6" rx="1" />
      <rect x="3" y="15" width="6" height="6" rx="1" />
    </svg>
  );
}

function BatteryIcon({ charging, level, threshold = 20 }: { charging: boolean; level: number; threshold?: number }) {
  const percentage = Math.min(Math.max(level, 0), 100);

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      position: 'relative',
      height: '14px',
      justifyContent: 'center'
    }}>
      <svg width="20" height="10" viewBox="0 0 20 10" fill="none">
        {/* Battery Shell - Centered at 9px within 20px width, ignoring the tip's offset */}
        <rect
          x="2" y="0.75" width="14" height="8.5" rx="2.4"
          stroke="currentColor" strokeOpacity={0.35} strokeWidth="1.1"
        />
        {/* Battery Tip */}
        <path
          d="M17.5 3.5V6.5"
          stroke="currentColor" strokeOpacity={0.35} strokeWidth="1.2" strokeLinecap="round"
        />
        {/* Fill */}
        <rect
          x="3.8" y="2.5"
          width={Math.max(0.5, (percentage / 100) * 10.4)}
          height="5" rx="1"
          fill={charging ? "#32D74B" : (percentage <= threshold ? "#FF453A" : "white")}
        />
      </svg>
      {/* Charging Bolt - Centered on the battery body */}
      {charging && (
        <div style={{
          position: 'absolute',
          top: '50%',
          left: '9px',
          transform: 'translate(-50%, -50%)',
          color: 'white',
          filter: 'drop-shadow(0px 0px 1.5px rgba(0,0,0,0.8))'
        }}>
          <svg width="7" height="10" viewBox="0 0 8 12" fill="currentColor">
            <path d="M4.5 0L0 7H3.5L2.5 12L8 5H4.5L5.5 0H4.5Z" />
          </svg>
        </div>
      )}
    </div>
  );
}

function GreenDownArrowIcon() {
  return (
    <div style={{
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '18px',
      height: '18px',
      borderRadius: '50%',
      background: 'rgba(50, 215, 75, 0.15)',
      border: '1px solid rgba(50, 215, 75, 0.35)',
      boxShadow: '0 0 8px rgba(50, 215, 75, 0.25)',
      flexShrink: 0,
      verticalAlign: 'middle'
    }}>
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#32D74B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <line x1="12" y1="4" x2="12" y2="16"></line>
        <polyline points="18 10 12 16 6 10"></polyline>
        <line x1="6" y1="20" x2="18" y2="20"></line>
      </svg>
    </div>
  );
}

export const Visualizer = memo(function Visualizer({ isPlaying, bars = 5, height = 20 }: { isPlaying: boolean; bars?: number; height?: number }) {
  const barRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const applyBars = (values: number[]) => {
      for (let i = 0; i < bars; i++) {
        const el = barRefs.current[i];
        if (!el) continue;
        const val = values[i] ?? 0.18;
        el.style.transform = `scaleY(${isPlaying ? Math.max(0.2, val) : 0.1})`;
        el.style.opacity = isPlaying ? "0.95" : "0.5";
      }
    };

    if (!isPlaying) {
      applyBars(Array.from({ length: bars }, () => 0.18));
      return;
    }

    // Frames arrive in bursts faster than the screen refreshes; keep the newest and paint
    // directly via refs once per frame to avoid React reconciliation per audio frame.
    let latest: number[] | null = null;
    let frame = 0;
    const unlisten = listen<{ frequencies: number[] }>("audio-visualization", (event) => {
      // The renderer is hidden during a game; repainting bars nobody can see
      // only costs frames.
      if (document.documentElement.classList.contains("perf-lite")) return;
      let data = event.payload.frequencies;
      if (data.length > bars) data = data.slice(0, bars);
      if (data.length < bars) {
        data = data.slice();
        while (data.length < bars) data.push(0.18);
      }
      latest = data;
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (latest) applyBars(latest);
        });
      }
    });

    return () => {
      unlisten.then(fn => fn());
      cancelAnimationFrame(frame);
    };
  }, [isPlaying, bars]);

  return (
    <div className="visualizer-horizontal" style={{ height: `${height}px`, width: `${bars * 6}px` }}>
      {Array.from({ length: bars }, (_, i) => (
        <div
          key={i}
          ref={(el) => { barRefs.current[i] = el; }}
          className="bar-horizontal"
          style={{
            transform: `scaleY(${isPlaying ? 0.2 : 0.1})`,
            opacity: isPlaying ? 0.95 : 0.5,
          }}
        />
      ))}
    </div>
  );
});

function UpdateActivity() {
  return (
    <div className="update-activity">
      <motion.div
        className="update-activity-glow"
        animate={{ opacity: [0.5, 1, 0.5], scale: [0.9, 1, 0.9] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#32D74B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 5v11" />
          <path d="M6 12l6 6 6-6" />
        </svg>
      </motion.div>
    </div>
  );
}

interface WifiStatus {
  enabled: boolean;
  connected: boolean;
}

interface MediaInfo {
  title: string;
  artist: string;
  is_playing: boolean;
  has_media: boolean;
  artwork?: string[];
  position_ms?: number;
  duration_ms?: number;
  seek_enabled?: boolean;
  position_updated_at?: number;
}

const MARQUEE_SPEED = 30; // px/s — constant for all titles
const MARQUEE_MIN_DURATION = 5; // floor so short titles don't flicker

const TitleMarquee = ({ title, className = 'premium-title' }: { title: string; className?: string }) => {
  const textRef = useRef<HTMLSpanElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [scrollDistance, setScrollDistance] = useState(0);
  const [scrollDuration, setScrollDuration] = useState(8);

  useEffect(() => {
    const check = () => {
      if (textRef.current && containerRef.current) {
        const textWidth = textRef.current.scrollWidth;
        const containerWidth = containerRef.current.clientWidth;
        const overflow = textWidth > containerWidth + 1;
        setIsOverflowing(overflow);
        if (overflow) {
          const distance = textWidth - containerWidth;
          setScrollDistance(distance);
          setScrollDuration(Math.max(distance / MARQUEE_SPEED, MARQUEE_MIN_DURATION));
        }
      }
    };
    check();
    const observer = new ResizeObserver(check);
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [title]);

  return (
    <div ref={containerRef} className={`premium-title-wrap${isOverflowing ? ' is-overflowing' : ''}`} style={{ width: '100%', overflow: 'hidden' }}>
      <span
        ref={textRef}
        className={`${className} ${isOverflowing ? 'marquee' : ''}`}
        style={{
          '--scroll-distance': isOverflowing ? `-${scrollDistance}px` : undefined,
          '--scroll-duration': `${scrollDuration}s`,
        } as React.CSSProperties}
      >
        {title}
      </span>
    </div>
  );
};




function TimeDisplay({ hour12, seconds }: { hour12: boolean; seconds: boolean }) {
  const format = () => new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
    hour12,
  });
  const [text, setText] = useState(format);

  useEffect(() => {
    let timer: number;
    // With seconds on, the clock ticks once a second; otherwise there is
    // nothing to repaint until the next minute boundary. Ticking once a second
    // kept the renderer awake 60x more than needed. A reveal after the window
    // was hidden also refreshes, otherwise the first frame shows a stale time.
    const period = seconds ? 1000 : 60_000;
    const schedule = () => {
      timer = window.setTimeout(() => {
        setText(format());
        schedule();
      }, period - (Date.now() % period) + 50);
    };
    // Repaint immediately: this effect also runs when the 24-hour or seconds
    // setting changes, and waiting for the next tick left the old format up.
    setText(format());
    schedule();
    const onVisibility = () => {
      if (!document.hidden) setText(format());
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [hour12, seconds]);

  return <>{text}</>;
}

function App() {
  const t = useT();
  useEffect(() => {
    return initTheme({ backdrop: true });
  }, []);

  const freshInstallRef = useRef<boolean>((() => {
    try {
      return localStorage.getItem("kiro-first-run") === null;
    } catch {
      return false;
    }
  })());
  const [time, setTime] = useState("");
  const [dualTime, setDualTime] = useState("");
  const [dualDayShift, setDualDayShift] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [scale, setScale] = useState(() => {
    const n = parseFloat(localStorage.getItem("kiro-scale") || "1.0");
    return Number.isFinite(n) && n > 0 ? n : 1.0;
  });
  const [timeFormat24h, setTimeFormat24h] = useState(() => localStorage.getItem("kiro-time-format-24h") !== "false");
  // Clicking the notch clock turns seconds on; the choice survives a restart.
  const [clockSeconds, setClockSeconds] = useState(() => localStorage.getItem("kiro-clock-seconds") === "true");
  // Decorative effects (season particles, ambient glow, wallpaper glass) are what
  // a weak GPU struggles to composite while the notch resizes. Errors > General >
  // "Low effects" drops them without touching the tint, so the surface still
  // reads the same.
  const [lowFx, setLowFx] = useState(() => localStorage.getItem("kiro-low-fx") === "true");
  // The clock panel (seconds + stopwatch) stays requested until the user closes
  // it: a notch that collapses mid-countdown has to come back to the stopwatch,
  // not to the quick settings. Deliberately session-only -- when this flag was
  // persisted, the notch reopened on its own after every restart.
  const [clockPanelOpen, setClockPanelOpen] = useState(() => {
    // Older builds persisted this; forget whatever they left behind.
    try {
      localStorage.removeItem("kiro-clock-panel-open");
    } catch {
      /* storage disabled */
    }
    return false;
  });
  const rememberClockPanel = useCallback((open: boolean) => {
    setClockPanelOpen(open);
  }, []);

  // Mirror the choice onto <html> so plain CSS can drop the expensive layers,
  // and keep it for the next launch: a machine that stuttered once will
  // stutter again on the very first reveal.
  useEffect(() => {
    document.documentElement.classList.toggle("kiro-low-fx", lowFx);
    try {
      localStorage.setItem("kiro-low-fx", String(lowFx));
    } catch {
      /* storage disabled */
    }
  }, [lowFx]);


  const [batteryLevel, setBatteryLevel] = useState(100);
  const [isCharging, setIsCharging] = useState(false);
  const [batterySecondsLeft, setBatterySecondsLeft] = useState<number | null>(null);
  const [widgetTip, setWidgetTip] = useState<string | null>(null);
  const [hasBattery, setHasBattery] = useState(() => localStorage.getItem("kiro-has-battery") !== "false");
  const [showPowerPulse, setShowPowerPulse] = useState(false);
  const [showLowBatteryPulse, setShowLowBatteryPulse] = useState(false);
  const [lowBatteryThreshold, setLowBatteryThreshold] = useState(() => parseInt(localStorage.getItem("kiro-low-battery-threshold") || "20"));
  const prevChargingRef = useRef<boolean | null>(null);
  const powerPulseTimeoutRef = useRef<any>(null);
  const lowBatteryPulseTimeoutRef = useRef<any>(null);
  const lowBatteryPulseShownRef = useRef<boolean>(false);

  const [eventPeek, setEventPeek] = useState(false);
  const eventPeekTimeoutRef = useRef<any>(null);
  const updatePulseTimerRef = useRef<any>(null);
  const triggerEventPeek = useCallback((duration = 3000) => {
    setEventPeek(true);
    if (eventPeekTimeoutRef.current) clearTimeout(eventPeekTimeoutRef.current);
    eventPeekTimeoutRef.current = setTimeout(() => setEventPeek(false), duration);
  }, []);

  const [notchMode, setNotchMode] = useState(() => {
    const raw = localStorage.getItem("kiro-notch-mode") || "fixed";
    if (raw === "auto-hide") return "smart";
    return raw;
  });


  useEffect(() => {
    if (hasBattery && isReady && prevChargingRef.current !== null && prevChargingRef.current !== isCharging) {
      setShowPowerPulse(true);
      if (notchMode === 'peek') triggerEventPeek(4000);
      if (powerPulseTimeoutRef.current) clearTimeout(powerPulseTimeoutRef.current);
      powerPulseTimeoutRef.current = setTimeout(() => {
        setShowPowerPulse(false);
      }, 4000);
    }
    prevChargingRef.current = isCharging;
  }, [isCharging, isReady, notchMode, triggerEventPeek, hasBattery]);

  useEffect(() => {
    // Trigger pulse when dropping below threshold while discharging
    if (hasBattery && isReady && batteryLevel <= lowBatteryThreshold && !isCharging && !lowBatteryPulseShownRef.current) {
      setShowLowBatteryPulse(true);
      if (notchMode === 'peek') triggerEventPeek(5000);
      lowBatteryPulseShownRef.current = true;
      if (lowBatteryPulseTimeoutRef.current) clearTimeout(lowBatteryPulseTimeoutRef.current);
      lowBatteryPulseTimeoutRef.current = setTimeout(() => setShowLowBatteryPulse(false), 5000);
    }

    // Reset the "shown" state if battery is charged or threshold is lowered
    if (isCharging || batteryLevel > lowBatteryThreshold) {
      lowBatteryPulseShownRef.current = false;
    }
  }, [batteryLevel, isCharging, lowBatteryThreshold, isReady, notchMode, triggerEventPeek, hasBattery]);

  useEffect(() => {
    return () => {
      if (powerPulseTimeoutRef.current) clearTimeout(powerPulseTimeoutRef.current);
      if (lowBatteryPulseTimeoutRef.current) clearTimeout(lowBatteryPulseTimeoutRef.current);
    };
  }, []);

  // Weather state (managed by useWeather hook)

  // Media state
  const [isPlaying, setIsPlaying] = useState(false);
  const [mediaInfo, setMediaInfo] = useState<MediaInfo>({
    title: "",
    artist: "",
    is_playing: false,
    has_media: false
  });
  const mediaInfoRef = useRef<MediaInfo>(mediaInfo);
  mediaInfoRef.current = mediaInfo;
  const [albumArtUrl, setAlbumArtUrl] = useState<string | null>(null);
  const [albumArtKey, setAlbumArtKey] = useState(0);
  const [musicTheme, setMusicTheme] = useState<ArtTheme>(FALLBACK_THEME);
  const musicThemeCache = useRef(new Map<string, ArtTheme>());
  const [volume, setVolume] = useState(0.5);
  const [isMuted, setIsMuted] = useState(false);
  // Sliders show 0 while muted, like the overlay.
  const displayVolume = isMuted ? 0 : volume;
  // null until the first fetch so the pill doesn't flash a wrong default.
  const [wifiStatus, setWifiStatus] = useState<WifiStatus | null>(null);
  const wifiEnabled = wifiStatus?.enabled ?? false;
  const wifiConnected = wifiStatus?.connected ?? false;
  const [bluetoothEnabled, setBluetoothEnabled] = useState(true);
  const [settingsLegacyMode, setSettingsLegacyMode] = useState(() => localStorage.getItem("kiro-legacy-mode") === "true");
  const [ccView, setCcView] = useState<'main' | 'wifi' | 'bluetooth' | 'audio'>('main');
  const [wellbeingOpen, setWellbeingOpen] = useState(false);
  const [wellbeingTab, setWellbeingTab] = useState<WellbeingTab>(() => {
    try {
      const v = localStorage.getItem("kiro-wellbeing-tab");
      return v === "breath" || v === "water" || v === "soundscape" ? v : "pomodoro";
    } catch {
      return "pomodoro";
    }
  });
  const selectWellbeingTab = useCallback((next: WellbeingTab) => {
    setWellbeingTab(next);
    try {
      localStorage.setItem("kiro-wellbeing-tab", next);
    } catch {
      /* ignore */
    }
  }, []);
  const [breathPinned, setBreathPinned] = useState(false);
  const [phoneDropPinned, setPhoneDropPinned] = useState(false);
  const [phoneDropPickerOpen, setPhoneDropPickerOpen] = useState(false);
  const [phoneDropInputFocused, setPhoneDropInputFocused] = useState(false);
  const [phoneDropActive, setPhoneDropActive] = useState(false);
  const [jarvisPinned, setJarvisPinned] = useState(false);
  const [jarvisBusy, setJarvisBusy] = useState(false);
  const [jarvisInputFocused, setJarvisInputFocused] = useState(false);
  const [shelfPinned, setShelfPinned] = useState(false);
  const [shelfPickerOpen, setShelfPickerOpen] = useState(false);
  const [shelfActivityHeld, setShelfActivityHeld] = useState(false);
  const [aiCopied, setAiCopied] = useState(false);
  const [aiModelTick, setAiModelTick] = useState(0);
  useEffect(() => {
    let lanOn = false;
    let cloudOn = false;
    let alive = true;
    void invoke<{ lan: { active: boolean } | null; cloud: { active: boolean } | null }>("phone_drop_state")
      .then((snap) => {
        if (!alive) return;
        lanOn = Boolean(snap?.lan?.active);
        cloudOn = Boolean(snap?.cloud?.active);
        setPhoneDropActive(lanOn || cloudOn);
      })
      .catch(() => {});
    const offLan = listen("phone-drop-lan-closed", () => {
      lanOn = false;
      void invoke<{ lan: { active: boolean } | null; cloud: { active: boolean } | null }>("phone_drop_state")
        .then((snap) => {
          if (!alive) return;
          lanOn = Boolean(snap?.lan?.active);
          cloudOn = Boolean(snap?.cloud?.active);
          setPhoneDropActive(lanOn || cloudOn);
        })
        .catch(() => setPhoneDropActive(cloudOn));
    });
    const offCloud = listen("phone-drop-cloud-closed", () => {
      cloudOn = false;
      void invoke<{ lan: { active: boolean } | null; cloud: { active: boolean } | null }>("phone_drop_state")
        .then((snap) => {
          if (!alive) return;
          lanOn = Boolean(snap?.lan?.active);
          cloudOn = Boolean(snap?.cloud?.active);
          setPhoneDropActive(lanOn || cloudOn);
        })
        .catch(() => setPhoneDropActive(lanOn));
    });
    const offApproval = listen("phone-drop-approval-request", () => {
      if (!alive) return;
      setPhoneDropActive(true);
      setPhoneDropPinned(true);
      setCcView('main');
      setCcPage(CC_PAGE_PDROP);
      setKiroMode('command-center');
      setIsHovered(true);
    });
    return () => {
      alive = false;
      void offLan.then((fn) => fn());
      void offCloud.then((fn) => fn());
      void offApproval.then((fn) => fn());
    };
  }, []);
  const showConnections = !settingsLegacyMode && ccView !== 'main';
  const [lanStatus, setLanStatus] = useState<{ present: boolean; connected: boolean; name: string } | null>(null);
  const showLan = !settingsLegacyMode && !!lanStatus?.connected && !(wifiStatus?.enabled && wifiStatus.connected);
  const [batterySaverEnabled, setBatterySaverEnabled] = useState(false);
  const [currentBrightness, setCurrentBrightness] = useState(50);

  // System metrics for status widgets
  const [cpuUsage, setCpuUsage] = useState(0);
  const [ramUsage, setRamUsage] = useState(0);
  const [diskSpace, setDiskSpace] = useState(0);
  const [netUpSpeed, setNetUpSpeed] = useState(0);
  const [netDownSpeed, setNetDownSpeed] = useState(0);
  const [uptimeSecs, setUptimeSecs] = useState(0);
  const [statusWidgets, setStatusWidgets] = useState<WidgetConfig>({ left: ["weather"], right: ["battery"] });

  const [windowLabel, setWindowLabel] = useState<string>("");
  useEffect(() => {
    setWindowLabel(getCurrentWebviewWindow().label);
  }, []);
  const isNotchWindow = windowLabel === 'main' || windowLabel.startsWith('main-');

  // Update state
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [showUpdateIndicator, setShowUpdateIndicator] = useState(() => localStorage.getItem("kiro-show-update-indicator") !== "false");
  const [showUpdatePulse, setShowUpdatePulse] = useState(false);

  useEffect(() => {
    if (windowLabel !== 'main') return;

    let unlisten: (() => void) | undefined;
    let disposed = false;

    listen<UpdateCheckResult>("update-available", (event) => {
      setUpdateAvailable(event.payload.available);
      if (!event.payload.available) {
        setShowUpdatePulse(false);
        if (updatePulseTimerRef.current) clearTimeout(updatePulseTimerRef.current);
        return;
      }
      setShowUpdatePulse(true);
      if (notchMode === 'peek') triggerEventPeek(6000);
      if (updatePulseTimerRef.current) clearTimeout(updatePulseTimerRef.current);
      updatePulseTimerRef.current = setTimeout(() => {
        setShowUpdatePulse(false);
      }, 6000);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });

    invoke<UpdateCheckResult>("get_update_state")
      .then((state) => setUpdateAvailable(state.available))
      .catch((e) => console.error("Failed to read update state:", e));

    return () => {
      disposed = true;
      unlisten?.();
      if (updatePulseTimerRef.current) clearTimeout(updatePulseTimerRef.current);
    };
  }, [windowLabel, notchMode, triggerEventPeek]);

  const [isVisible, setIsVisible] = useState(true);
  const [isImpacted, setIsImpacted] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [startupAnimating, setStartupAnimating] = useState(false);
  const [startupGreeting, setStartupGreeting] = useState<{ text: string; period: "morning" | "noon" | "evening" | "night" } | null>(null);

  const [dockMode, setDockMode] = useState(() => {
    const raw = localStorage.getItem("kiro-dock-mode") || "smart";
    if (raw === "auto-hide") return "smart";
    return raw;
  });
  const [dndActive, setDndActive] = useState(false);
  const [dndBusy, setDndBusy] = useState(false);
  // Notch AI (Claude). While open it replaces the quick settings so the whole
  // panel is the conversation: type in the notch, read the answer in the notch.
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiAnswer, setAiAnswer] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  // Seconds since the request started. Long provider queues used to look like
  // a freeze ("Düşünüyor…" for a minute with no sign of life).
  const [aiElapsed, setAiElapsed] = useState(0);
  const [aiError, setAiError] = useState<string | null>(null);
  // One-line note shown under an automatic provider switch ("Claude anahtarı
  // yok, Gemini kullanılıyor"), so the header never changes without a reason.
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [aiProvider, setAiProvider] = useState(() => localStorage.getItem("kiro-ai-provider") || "claude");
  // Screenshots attached to the next question. They live only until the answer
  // arrives: the base64 copy is the biggest thing the webview holds, so it is
  // dropped as soon as it is not needed any more.
  const [aiImages, setAiImages] = useState<AiImage[]>([]);
  const [aiImageBusy, setAiImageBusy] = useState(false);
  // Inline key setup: the notch itself asks for the key, so the user never has
  // to find Settings > General just to start using an assistant.
  const [aiSetup, setAiSetup] = useState(false);
  const [aiKeyDraft, setAiKeyDraft] = useState("");
  const [aiModelDraft, setAiModelDraft] = useState("");
  const [aiKeyVisible, setAiKeyVisible] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);
  const aiInputRef = useRef<HTMLInputElement>(null);
  const aiFileRef = useRef<HTMLInputElement>(null);
  const aiBodyRef = useRef<HTMLDivElement>(null);
  // Answers arrive asynchronously. If the panel was closed (or the provider was
  // switched) while a request was in flight, the late reply must not repopulate
  // the answer we just dropped for memory, or show up under a different provider.
  const aiRequestRef = useRef(0);
  const aiHistoryRef = useRef<Array<{ role: "user" | "assistant"; content: string }>>([]);
  // Id of the stream currently allowed to write into `aiAnswer`. Deltas from an
  // old/aborted request carry a different id and are ignored.
  const aiStreamRef = useRef<string | null>(null);
  // Deltas are batched: reparsing the Markdown on every token made long answers
  // stutter. 70 ms keeps it looking live while cutting the work ~10x.
  const aiStreamBufferRef = useRef("");
  const aiStreamFlushRef = useRef<number | null>(null);
  const clearAiStream = useCallback(() => {
    aiStreamRef.current = null;
    aiStreamBufferRef.current = "";
    if (aiStreamFlushRef.current !== null) {
      window.clearTimeout(aiStreamFlushRef.current);
      aiStreamFlushRef.current = null;
    }
  }, []);
  const [dockEnabled, setDockEnabled] = useState(() => localStorage.getItem("kiro-dock-enabled") !== "false");
  const [isNotchHovered, setIsNotchHovered] = useState(false);
  const [agentActivity, setAgentActivity] = useState<AgentActivity | null>(null);
  const lastAgentKey = useRef("");
  const windowLabelRef = useRef("");
  windowLabelRef.current = windowLabel;
  const isHoveredRef = useRef(false);
  isHoveredRef.current = isHovered;
  const isHiddenRef = useRef(false);
  const isNotchWindowRef = useRef(isNotchWindow);
  isNotchWindowRef.current = isNotchWindow;
  const notchBottomRightRef = useRef(false);
  const scheduleRectRef = useRef<() => void>(() => {});
  const forceResyncRef = useRef<() => void>(() => {});
  const pointerOnSnowmanRef = useRef<(event: { clientX: number; clientY: number }) => boolean>(() => false);
  const openNotchOnHoverRef = useRef<(event?: { clientX: number; clientY: number }) => void>(() => {});
  const closeNotchOnLeaveRef = useRef<(event?: { clientX: number; clientY: number }) => void>(() => {});

  const [isEdgeHovered, setIsEdgeHovered] = useState(false);
  const [isOverlapped, setIsOverlapped] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [interactionState, setInteractionState] = useState<'active' | 'grace' | 'none'>('none');
  const kiroRef = useRef<HTMLDivElement>(null);
  const dockEnabledInitial = useRef(true);
  const dockModeInitial = useRef(true);
  const notchModeInitial = useRef(true);

  const [kiroMode, setKiroMode] = useState<'music' | 'calendar' | 'command-center' | 'status' | 'shelf' | 'tour' | 'agent' | 'whats-new'>('status');

  const isAnyInteraction = isHovered || isNotchHovered || isEdgeHovered;
  const [notchBottomRight, setNotchBottomRight] = useState(() => localStorage.getItem("kiro-notch-position") === "bottom-right");
  notchBottomRightRef.current = notchBottomRight;
  // True for the one frame between "the window was moved" and "the layout is
  // right for the new position": the notch is hidden then so it never paints
  // in the wrong corner of the old window rect.
  const [notchRepositioning, setNotchRepositioning] = useState(false);
  // The bottom-right layout is a floating pill, not an edge strip: it stays
  // visible and only gets out of the way for a fullscreen app (or a window
  // actually covering that corner, handled by the smart-mode overlap check).
  const [pomoAlert, setPomoAlert] = useState<{ finishedPhase: PomodoroPhase; nextPhase: PomodoroPhase; nextMin: number } | null>(null);
  const [waterReminder, setWaterReminder] = useState(false);
  const notchIdleHidden = notchBottomRight
    ? (notchMode === 'smart' && isOverlapped && interactionState === 'none' && !pomoAlert && !waterReminder)
    : ((notchMode === 'smart' && isOverlapped && interactionState === 'none' && !pomoAlert && !waterReminder) ||
       (notchMode === 'peek' && interactionState === 'none' && !eventPeek && !pomoAlert && !waterReminder));
  // Any fullscreen app (including YouTube and borderless games) hides the notch
  // regardless of mode (Fixed, Smart, Peek or Bottom-Right) so it never blocks video or games.
  const isHidden = isFullscreen ||
    (!startupAnimating && kiroMode !== 'tour' && kiroMode !== 'whats-new' && !(agentActivity && isNotchWindow) && notchIdleHidden);
  isHiddenRef.current = isHidden;

  useEffect(() => {
    if (isAnyInteraction) {
      setInteractionState('active');
    } else if (interactionState !== 'none') {
      setInteractionState('grace');
      const timer = setTimeout(() => setInteractionState('none'), 800);
      return () => clearTimeout(timer);
    }
  }, [isAnyInteraction]);

  useEffect(() => {
    if (isNotchWindow) {
      invoke('set_notch_hovered', { hovered: isNotchHovered }).catch(() => { });
    }
  }, [isNotchHovered, isNotchWindow]);

  // Tell the backend when the notch is hidden (smart/peek) so it stays click-through.
  useEffect(() => {
    if (isNotchWindow) {
      invoke('set_notch_hidden', { hidden: !isVisible || isHidden }).catch(() => { });
    }
  }, [isVisible, isHidden, isNotchWindow]);

  // Mirror Windows' own "do not disturb" switch. The moon button used to flip a
  // local boolean only, so it looked completely broken: nothing changed and the
  // state reset on every reload.
  // Re-read it whenever the notch is shown: the FPS boost mutes notifications
  // while a game runs and restores them after, and Windows Settings can change
  // the same switch behind our back.
  useEffect(() => {
    if (!isNotchWindow || !isVisible || isHidden) return;
    invoke<boolean>("get_dnd_enabled")
      .then((value) => setDndActive(value))
      .catch(() => { });
  }, [isExpanded, isVisible, isHidden, isNotchWindow]);

  const applyDnd = useCallback(async (enabled: boolean) => {
    setDndBusy(true);
    try {
      const applied = await invoke<boolean>("set_dnd_enabled", { enabled });
      setDndActive(applied);
    } catch (error) {
      console.error("do not disturb:", error);
    } finally {
      setDndBusy(false);
    }
  }, []);

  const toggleDnd = useCallback(async () => {
    if (dndBusy) return;
    await applyDnd(!dndActive);
  }, [applyDnd, dndActive, dndBusy]);

  const openAiSetup = useCallback((provider: string) => {
    setAiSetup(true);
    setAiError(null);
    setAiKeyVisible(false);
    setAiKeyDraft(localStorage.getItem(AI_KEY_SETTINGS[provider] ?? "") ?? "");
    setAiModelDraft(
      localStorage.getItem(AI_MODEL_SETTINGS[provider] ?? "") ||
        AI_DEFAULT_MODELS[provider] ||
        ""
    );
  }, []);

  const addAiImages = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      const room = AI_MAX_IMAGES - aiImages.length;
      if (room <= 0) {
        setAiError(t("ai.attach.full", { max: AI_MAX_IMAGES }));
        return;
      }
      setAiError(null);
      setAiImageBusy(true);
      try {
        const accepted = files.slice(0, room);
        // Decode in parallel: one 4K screenshot takes long enough to be
        // noticeable on its own.
        const converted = await Promise.all(
          accepted.map((file) => fileToAiImage(file).catch(() => null))
        );
        const ready = converted.filter((image): image is AiImage => image !== null);
        if (ready.length) {
          setAiImages((current) => [...current, ...ready].slice(0, AI_MAX_IMAGES));
        }
        if (ready.length < accepted.length) {
          setAiError(t("ai.attach.error"));
        }
      } finally {
        setAiImageBusy(false);
        // Let the same file be picked again after a remove.
        if (aiFileRef.current) aiFileRef.current.value = "";
      }
    },
    [aiImages.length, t]
  );

  const removeAiImage = useCallback((id: string) => {
    setAiImages((current) => current.filter((image) => image.id !== id));
  }, []);

  const askAi = useCallback(async () => {
    const typed = aiPrompt.trim();
    const images = aiImages;
    // An image alone is a valid question ("what is this?"); ask the model to
    // describe it when the user sent no text.
    const prompt = typed || (images.length ? t("ai.attach.prompt") : "");
    if ((!prompt && !images.length) || aiBusy || aiImageBusy) return;
    setAiNotice(null);

    if (images.length === 0) {
      const local = parseLocalCommand(prompt);
      if (local) {
        try {
          const reply = await executeLocalCommand(local, {
            onStartTimer: (secs) => {
              setAiOpen(false);
              setKiroMode("calendar");
              startTimerSeconds(secs);
            },
            onOpenPomodoro: () => {
              setAiOpen(false);
              selectWellbeingTab("pomodoro");
              setWellbeingOpen(true);
            },
            onDndChange: (en) => setDndActive(en),
          });
          setAiError(null);
          setAiAnswer(reply);
          setAiPrompt("");
        } catch (err) {
          setAiError(typeof err === "string" ? err : String(err));
        }
        return;
      }
    }

    // Claude with no key is answered by the local Claude Code CLI. That CLI is
    // often logged out and then takes seconds to fail, so when the user already
    // stored another provider's key, ask that provider instead. A user who
    // pinned `cli` in the settings keeps the CLI.
    let provider = aiProvider;
    const backend = localStorage.getItem("kiro-ai-backend") ?? "auto";
    if (provider === "claude" && !aiHasKey("claude") && backend !== "cli") {
      const fallback = AI_PROVIDERS.filter((id) => id !== "claude").find((id) => aiHasKey(id));
      if (fallback) {
        provider = fallback;
        setAiProvider(fallback);
        localStorage.setItem("kiro-ai-provider", fallback);
        invoke("save_setting", { key: "kiro-ai-provider", value: fallback }).catch(() => {});
        setAiNotice(t("ai.switched", { provider: aiProviderName(fallback) }));
      }
    }
    // ChatGPT and Gemini cannot work without a key: ask for it right here
    // instead of sending the request just to show an error.
    if (provider !== "claude" && !aiHasKey(provider)) {
      openAiSetup(provider);
      return;
    }

    setAiBusy(true);
    setAiElapsed(0);
    setAiError(null);
    setAiAnswer("");
    const request = ++aiRequestRef.current;
    // The backend streams tokens for HTTP providers. A random id keeps a late
    // event from an aborted question out of the next answer.
    const streamId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${request}`;
    aiStreamRef.current = streamId;
    try {
      const answer = await invoke<string>("ai_ask", {
        prompt,
        images: images.map((image) => image.dataUrl),
        streamId,
        history: aiHistoryRef.current.slice(-6),
      });
      if (request !== aiRequestRef.current) return;
      // Authoritative final text: trims edges and covers providers without
      // streaming (Claude CLI).
      setAiAnswer(answer);
      aiHistoryRef.current = [
        ...aiHistoryRef.current.slice(-6),
        { role: "user", content: prompt },
        { role: "assistant", content: answer },
      ];
      setAiPrompt("");
      setAiImages([]);
    } catch (error) {
      if (request !== aiRequestRef.current) return;
      const message = typeof error === "string" ? error : String(error);
      setAiError(message);
      // A missing key or a retired model id both need the setup panel, not a
      // dead-end error message.
      if (/anahtar|api key|no longer available|not found|does not exist/i.test(message)) {
        openAiSetup(provider);
      }
    } finally {
      if (request === aiRequestRef.current) {
        setAiBusy(false);
        clearAiStream();
      }
    }
  }, [aiPrompt, aiImages, aiBusy, aiImageBusy, aiProvider, openAiSetup, t, clearAiStream]);

  const cancelAi = useCallback(() => {
    // Bumping the request id makes the in-flight answer land in the void. The
    // backend request is allowed to finish (its result is dropped and memory
    // is trimmed), so the panel reacts instantly instead of waiting it out.
    aiRequestRef.current += 1;
    clearAiStream();
    setAiBusy(false);
    setAiElapsed(0);
    setAiError(null);
  }, [clearAiStream]);

  // Append streamed tokens. The final `ai_ask` result replaces the text once
  // the request completes, so a dropped event cannot leave a permanent gap.
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | undefined;
    listen<{ id: string; delta: string }>("ai-stream", (event) => {
      if (!alive || !event.payload) return;
      if (event.payload.id !== aiStreamRef.current) return;
      const delta = event.payload.delta;
      if (!delta) return;
      aiStreamBufferRef.current += delta;
      if (aiStreamFlushRef.current !== null) return;
      // The stream id is captured with the timer: a flush that was already
      // scheduled when the user cancelled (or asked again) must not append its
      // text to the new answer.
      const forStream = event.payload.id;
      aiStreamFlushRef.current = window.setTimeout(() => {
        aiStreamFlushRef.current = null;
        const pending = aiStreamBufferRef.current;
        aiStreamBufferRef.current = "";
        if (!pending || aiStreamRef.current !== forStream) return;
        setAiAnswer((current) => current + pending);
      }, 70);
    })
      .then((off) => {
        if (alive) unlisten = off;
        else off();
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (unlisten) unlisten();
    };
  }, []);

  // The backend may have to substitute another provider (a dead key on the
  // automatic choice). Reflect that in the header and persist it, so the next
  // question skips the failing provider entirely.
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | undefined;
    listen<string>("ai-provider-used", (event) => {
      if (!alive || !event.payload) return;
      const provider = event.payload;
      if (!AI_PROVIDERS.includes(provider as (typeof AI_PROVIDERS)[number])) return;
      setAiProvider((current) => {
        if (current === provider) return current;
        localStorage.setItem("kiro-ai-provider", provider);
        invoke("save_setting", { key: "kiro-ai-provider", value: provider }).catch(() => {});
        setAiNotice(t("ai.switched", { provider: aiProviderName(provider) }));
        return provider;
      });
    })
      .then((off) => {
        if (alive) unlisten = off;
        else off();
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (unlisten) unlisten();
    };
  }, [t]);

  useEffect(() => {
    if (!aiBusy) return;
    const started = Date.now();
    const id = window.setInterval(() => setAiElapsed(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [aiBusy]);

  const saveAiSetup = useCallback(async () => {
    if (aiSaving) return;
    const key = aiKeyDraft.trim();
    const model = aiModelDraft.trim() || AI_DEFAULT_MODELS[aiProvider];
    setAiSaving(true);
    setAiError(null);
    try {
      if (key) {
        const keySetting = AI_KEY_SETTINGS[aiProvider];
        localStorage.setItem(keySetting, key);
        await invoke("save_setting", { key: keySetting, value: key });
      }
      const modelSetting = AI_MODEL_SETTINGS[aiProvider];
      localStorage.setItem(modelSetting, model);
      await invoke("save_setting", { key: modelSetting, value: model });
      setAiSetup(false);
      setTimeout(() => aiInputRef.current?.focus(), 60);
    } catch (error) {
      setAiError(typeof error === "string" ? error : String(error));
    } finally {
      setAiSaving(false);
    }
  }, [aiKeyDraft, aiModelDraft, aiProvider, aiSaving]);

  const openAiConsole = useCallback(() => {
    invoke("ai_open_console", { provider: aiProvider }).catch(() => {});
  }, [aiProvider]);

  const closeAiSetup = useCallback(() => {
    setAiSetup(false);
    setAiError(null);
    setTimeout(() => aiInputRef.current?.focus(), 60);
  }, []);

  const closeAi = useCallback(() => {
    // Invalidate an in-flight request: its answer would otherwise land in the
    // state we are about to clear and be shown the next time the panel opens.
    aiRequestRef.current += 1;
    clearAiStream();
    setAiBusy(false);
    setAiOpen(false);
    setAiSetup(false);
    setAiError(null);
    setAiNotice(null);
    // Closing the panel is the point where the attachments and the rendered
    // answer stop being useful; dropping them here keeps an idle notch at its
    // baseline memory instead of holding the last conversation forever.
    setAiImages([]);
    setAiAnswer("");
  }, [clearAiStream]);

  const chooseAiProvider = useCallback(
    (provider: string) => {
      setAiProvider(provider);
      // A reply for the previous provider must not appear under the new one.
      aiRequestRef.current += 1;
      clearAiStream();
      setAiBusy(false);
      localStorage.setItem("kiro-ai-provider", provider);
      invoke("save_setting", { key: "kiro-ai-provider", value: provider }).catch(() => {});
      setAiError(null);
      setAiNotice(null);
      setAiAnswer("");
      aiHistoryRef.current = [];
      // No key yet? Show the setup right away instead of letting the first
      // question fail. Claude may still run through its local CLI, so only the
      // HTTP-only providers force the setup. While the setup is already open,
      // switching chips just edits the other provider's fields.
      if (aiSetup || (provider !== "claude" && !aiHasKey(provider))) {
        openAiSetup(provider);
      } else {
        setAiSetup(false);
      }
    },
    [aiSetup, openAiSetup, clearAiStream]
  );

  // A new answer has to start at the top: the container keeps its scroll offset
  // between questions, which cut the first line off under the header. Only run
  // on request start/finish; following every streamed delta would pin the view
  // to the first line while the answer grows.
  useEffect(() => {
    if (aiBodyRef.current) aiBodyRef.current.scrollTop = 0;
  }, [aiBusy]);

  // The notch window is normally click-through and does not take the keyboard;
  // borrow it only while the AI input is on screen.
  useEffect(() => {
    if (!aiOpen) return;
    invoke("set_window_keyboard_focus", { enabled: true }).catch(() => {});
    const timer = setTimeout(() => aiInputRef.current?.focus(), 60);
    // Escape has to work even when the focus moved to the answer (clicking the
    // text to select it took the focus off the input, so its handler no longer
    // fired and the panel could only be closed with the X).
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeAi();
    };
    // Borrowing the keyboard moves activation onto the notch, and WebView2
    // emits a transient window blur while that happens. Closing on the first
    // blur event killed the AI panel a few milliseconds after clicking the AI
    // button (the same trap the dock menu had). Wait, then close only when
    // focus has really left the notch.
    let blurTimer: ReturnType<typeof setTimeout> | undefined;
    const onBlur = () => {
      clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (document.hasFocus()) return;
        invoke("set_window_keyboard_focus", { enabled: false, restorePrevious: false }).catch(() => {});
        closeAi();
      }, 350);
    };
    const onFocus = () => clearTimeout(blurTimer);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(timer);
      clearTimeout(blurTimer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      invoke("set_window_keyboard_focus", { enabled: false, restorePrevious: false }).catch(() => {});
    };
  }, [aiOpen, closeAi]);

  const [settingsCornersEnabled, setSettingsCornersEnabled] = useState(() => localStorage.getItem("kiro-corners-enabled") === "true");
  const [windowFullWidth, setWindowFullWidth] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= window.screen.width - 16
  );
  useEffect(() => {
    const check = () => setWindowFullWidth(window.innerWidth >= window.screen.width - 16);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  useEffect(() => {
    let lastSent = "";
    let rafId = 0;
    let resyncTimer: ReturnType<typeof setTimeout> | undefined;
    const updateRect = () => {
      if (kiroRef.current && isNotchWindowRef.current) {
        const rect = kiroRef.current.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        // Use local offsetHeight/fixed headroom instead of live transformed `getBoundingClientRect().top`
        // on hopping pets so pet bobbing never triggers 500ms `update_notch_rect` IPC churn.
        const petsOrSnowmen = Array.from(
          kiroRef.current.querySelectorAll<HTMLElement>('.season-snowman[data-live="1"], .season-crab[data-live="1"]')
        );
        let liftTop = 0;
        let liftBottom = 0;
        for (const node of petsOrSnowmen) {
          const headroom = Math.max(node.offsetHeight + 4, 34);
          if (node.classList.contains('season-pet-bottom')) {
            liftBottom = Math.max(liftBottom, headroom);
          } else {
            liftTop = Math.max(liftTop, headroom);
          }
        }
        const curBottomRight = notchBottomRightRef.current;
        const curHidden = isHiddenRef.current;
        const slidOffscreen = !curBottomRight
          ? rect.bottom <= 2
          : rect.top >= window.innerHeight - 2;
        const top = curHidden || slidOffscreen
          ? (curBottomRight ? Math.max(0, window.innerHeight - rect.height - 10) - liftTop : -liftTop)
          : rect.top - liftTop;
        const bottom = curHidden || slidOffscreen
          ? top + rect.height + liftTop + liftBottom
          : rect.bottom + liftBottom;
        const next = {
          x: Math.round(rect.x),
          y: Math.round(top),
          width: Math.round(rect.width),
          height: Math.round(bottom - top)
        };
        if (next.width <= 0 || next.height <= 0) return;
        const key = `${next.x},${next.y},${next.width},${next.height}`;
        if (key === lastSent) return;
        lastSent = key;
        invoke('update_notch_rect', { rect: next }).catch(() => { lastSent = ""; });
      }
    };

    // Re-measure after the browser has applied the resize. A native window
    // resize event can arrive before React flips the layout (for example the
    // top <-> bottom-right notch switch), and moving the notch does not change
    // its own box size, so ResizeObserver alone never sees that move.
    // Coalesce ResizeObserver bursts during spring animations so we don't call
    // getBoundingClientRect() + querySelectorAll() + IPC twice per frame.
    let throttleTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleRect = () => {
      if (throttleTimer !== undefined) return;
      throttleTimer = setTimeout(() => {
        throttleTimer = undefined;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          updateRect();
        });
      }, 60);
    };

    const forceResync = () => {
      lastSent = "";
      if (throttleTimer !== undefined) {
        clearTimeout(throttleTimer);
        throttleTimer = undefined;
      }
      updateRect();
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        updateRect();
      });
      if (resyncTimer !== undefined) clearTimeout(resyncTimer);
      resyncTimer = setTimeout(updateRect, 150);
    };

    scheduleRectRef.current = scheduleRect;
    forceResyncRef.current = forceResync;

    updateRect();
    window.addEventListener('resize', forceResync);
    window.addEventListener('kiro-snowman-change', updateRect);
    const unlistenGeometry = getCurrentWebviewWindow().listen('notch-geometry-changed', forceResync);
    const observer = new ResizeObserver(scheduleRect);
    if (kiroRef.current) observer.observe(kiroRef.current);

    let transitionTimer: ReturnType<typeof setInterval> | undefined;
    let ticks = 0;
    transitionTimer = setRegionInterval(() => {
      updateRect();
      ticks += 1;
      if (ticks >= 4 && transitionTimer !== undefined) {
        clearInterval(transitionTimer);
        transitionTimer = undefined;
      }
    }, 150);

    return () => {
      scheduleRectRef.current = () => {};
      forceResyncRef.current = () => {};
      if (rafId) cancelAnimationFrame(rafId);
      if (throttleTimer !== undefined) clearTimeout(throttleTimer);
      if (resyncTimer !== undefined) clearTimeout(resyncTimer);
      window.removeEventListener('resize', forceResync);
      window.removeEventListener('kiro-snowman-change', updateRect);
      unlistenGeometry.then((fn) => fn());
      observer.disconnect();
      if (transitionTimer !== undefined) clearInterval(transitionTimer);
    };
  }, [isNotchWindow, windowLabel]);

  useEffect(() => {
    scheduleRectRef.current();
  }, [isExpanded, isHidden, isHovered, kiroMode, scale, notchBottomRight, settingsCornersEnabled, windowFullWidth]);

  useEffect(() => {
    forceResyncRef.current();
  }, [scale, notchBottomRight]);

  useEffect(() => {
    if (!windowLabel) return;

    // Only animate the main top-bar
    if (windowLabel !== 'main') {
      setIsReady(true);
      setIsImpacted(true);
      setIsExpanded(true);
      return;
    }

    const proceedWithStartup = () => {
      let stopped = false;
      let interval: ReturnType<typeof setInterval> | undefined;
      let startTimer1: ReturnType<typeof setTimeout> | undefined;
      let startTimer2: ReturnType<typeof setTimeout> | undefined;
      let greetingTimer: ReturnType<typeof setTimeout> | undefined;
      const checkVisibility = async () => {
        try {
          const win = getCurrentWebviewWindow();
          const visible = await win.isVisible();
          if (visible && !stopped) {
            stopped = true;
            if (interval !== undefined) clearInterval(interval);
            setStartupAnimating(true);
            setIsReady(true);
            startTimer1 = setTimeout(() => {
              setIsImpacted(true);
              setIsExpanded(true);
            }, 240);
            startTimer2 = setTimeout(() => {
              setStartupAnimating(false);
              if (localStorage.getItem("kiro-startup-greeting") === "false") return;
              const h = new Date().getHours();
              const period: "morning" | "noon" | "evening" | "night" =
                h >= 5 && h < 12 ? "morning"
                : h >= 12 && h < 18 ? "noon"
                : h >= 18 && h < 23 ? "evening"
                : "night";
              setStartupGreeting({ text: t(`greeting.${period}`), period });
              triggerEventPeek(3800);
              greetingTimer = setTimeout(() => setStartupGreeting(null), 3600);
            }, 1500);
            return true;
          }
        } catch { }
        return false;
      };

      let attempts = 0;
      interval = setVisibleInterval(async () => {
        attempts++;
        if (attempts > 50 && attempts % 50 !== 0) return;
        if (await checkVisibility() && interval !== undefined) clearInterval(interval);
      }, 100);

      void checkVisibility();
      return () => {
        stopped = true;
        if (interval !== undefined) clearInterval(interval);
        if (startTimer1 !== undefined) clearTimeout(startTimer1);
        if (startTimer2 !== undefined) clearTimeout(startTimer2);
        if (greetingTimer !== undefined) clearTimeout(greetingTimer);
      };
    };

    const DOCK_SYNC_DELAY_MS = 400;
    const waitForSplash = () => {
      let started = false;
      let stopStartup: (() => void) | undefined;
      let syncTimer: any;
      const begin = () => {
        if (started) return;
        started = true;
        syncTimer = setTimeout(() => { stopStartup = proceedWithStartup(); }, DOCK_SYNC_DELAY_MS);
      };
      const unlistenSplash = listen("splash-done", () => {
        begin();
        unlistenSplash.then(fn => fn());
      });
      const safetyTimer = setTimeout(() => {
        begin();
        unlistenSplash.then(fn => fn());
      }, 6000);
      return () => {
        clearTimeout(safetyTimer);
        clearTimeout(syncTimer);
        stopStartup?.();
        unlistenSplash.then(fn => fn());
      };
    };

    return waitForSplash();
  }, [windowLabel]);

  // Settings state
  const [settingsWeatherEnabled, setSettingsWeatherEnabled] = useState(() => localStorage.getItem("kiro-weather-enabled") !== "false");
  const [settingsCalendarEnabled, setSettingsCalendarEnabled] = useState(() => localStorage.getItem("kiro-calendar-enabled") !== "false");
  const [settingsTimerEnabled, setSettingsTimerEnabled] = useState(
    () => (localStorage.getItem("kiro-timer-enabled") ?? localStorage.getItem("kiro-calendar-enabled")) !== "false",
  );
  const [settingsTimerSoundEnabled, setSettingsTimerSoundEnabled] = useState(
    () => localStorage.getItem("kiro-timer-sound-enabled") !== "false",
  );
  const [settingsTimerProgressEnabled, setSettingsTimerProgressEnabled] = useState(
    () => localStorage.getItem("kiro-notch-timer-progress") !== "false",
  );
  const [settingsStopwatchEnabled, setSettingsStopwatchEnabled] = useState(
    () => (localStorage.getItem("kiro-stopwatch-enabled") ?? localStorage.getItem("kiro-calendar-enabled")) !== "false",
  );
  // Clicking the notch clock asks for a precise time, so the clock column is
  // allowed on screen even while the timer and stopwatch widgets are switched
  // off. It goes away again when the panel does.
  const [clockColumnPeek, setClockColumnPeek] = useState(false);
  // Panel the click replaced, so a second click can go back to it. Kept in
  // storage too: the notch may collapse (or the app restart) between the two
  // clicks, and the second click still has to land on the panel it came from.
  const clockPeekReturnRef = useRef<typeof kiroMode | null>(null);
  const CLOCK_RETURN_KEY = "kiro-clock-peek-return";
  const readClockReturn = (): typeof kiroMode | null => {
    if (clockPeekReturnRef.current) return clockPeekReturnRef.current;
    try {
      return (localStorage.getItem(CLOCK_RETURN_KEY) as typeof kiroMode | null) ?? null;
    } catch {
      return null;
    }
  };
  const rememberClockReturn = (mode: typeof kiroMode) => {
    clockPeekReturnRef.current = mode;
    try {
      localStorage.setItem(CLOCK_RETURN_KEY, mode);
    } catch {
      /* storage disabled: the in-memory ref still works for this session */
    }
  };
  const clearClockReturn = () => {
    clockPeekReturnRef.current = null;
    try {
      localStorage.removeItem(CLOCK_RETURN_KEY);
    } catch {
      /* storage disabled */
    }
  };
  const showClockColumn = settingsTimerEnabled || settingsStopwatchEnabled || clockColumnPeek;
  // The peek lives only as long as the calendar panel: leaving it must not
  // leave the timer/stopwatch columns on screen against the user's settings.
  useEffect(() => {
    if (kiroMode !== 'calendar') {
      setClockColumnPeek(false);
      // A clock panel the user asked for keeps its origin so that closing the
      // seconds after a collapse still returns to that panel.
      if (!clockPanelOpen) clearClockReturn();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kiroMode, clockPanelOpen]);
  const [settingsDualClockEnabled, setSettingsDualClockEnabled] = useState(() => localStorage.getItem("kiro-dual-clock-enabled") === "true");
  const [dualClockZone, setDualClockZone] = useState(() => localStorage.getItem("kiro-dual-clock-zone") || DEFAULT_DUAL_CLOCK_ZONE);
  const [dualClockLabel, setDualClockLabel] = useState(() => localStorage.getItem("kiro-dual-clock-label") || DEFAULT_DUAL_CLOCK_ZONE);
  // The calendar column is what the panel shows in calendar mode. The setting
  // only decides whether it shares the panel with the timer/stopwatch columns;
  // with both of those off the calendar is the only content there is, so it
  // must not be dropped just because the widget switch is off.
  const calendarColumn = settingsCalendarEnabled || !showClockColumn;
  const [settingsMusicModeEnabled, setSettingsMusicModeEnabled] = useState(() => localStorage.getItem("kiro-music-mode-enabled") !== "false");
  const [settingsMusicCompactNotch, setSettingsMusicCompactNotch] = useState(() => localStorage.getItem("kiro-music-compact-notch") !== "false");
  const [settingsScrollVolume, setSettingsScrollVolume] = useState(() => localStorage.getItem("kiro-notch-scroll-volume") === "true");
  const [settingsShelfPersist, setSettingsShelfPersist] = useState(() => localStorage.getItem("kiro-shelf-persist") === "true");
  const [settingsRememberMode, setSettingsRememberMode] = useState(() => localStorage.getItem("kiro-notch-remember-mode") === "true");
  const [panelControlCenter, setPanelControlCenter] = useState(() => localStorage.getItem("kiro-panel-control-center-enabled") !== "false");
  const [panelShelf, setPanelShelf] = useState(() => localStorage.getItem("kiro-panel-shelf-enabled") !== "false");
  const [panelOrder, setPanelOrder] = useState(() => parsePanelOrder(localStorage.getItem("kiro-panel-order")));
  // Date shown in the bottom-right pill. Minute precision is enough; the notch
  // re-renders often enough that a plain interval is cheaper than polling.
  const [todayDate, setTodayDate] = useState(() => new Date());
  useEffect(() => {
    const id = setVisibleInterval(() => {
      const now = new Date();
      setTodayDate((prev) =>
        prev.getDate() === now.getDate() &&
        prev.getMonth() === now.getMonth() &&
        prev.getFullYear() === now.getFullYear()
          ? prev
          : now
      );
    }, 60_000);
    return () => clearInterval(id);
  }, []);
  const [ccLayout, setCcLayout] = useState(() => parseCcLayout(localStorage.getItem("kiro-cc-layout")));
  const ccResolved = resolveCcLayout(ccLayout);
  // Control center pager: 0 is tiles/actions/sliders, 1 is widgets/power,
  // 2 is Kiro Drop, 3 is PDF Converter & Shelf, 4 is J.A.R.V.I.S. (always last).
  const CC_PAGE_MAIN = 0;
  const CC_PAGE_SYSTEM = 1;
  const CC_PAGE_PDROP = 2;
  const CC_PAGE_SHELF = 3;
  const CC_PAGE_JARVIS = 4;
  const CC_PAGE_COUNT = 5;
  const [ccPage, setCcPage] = useState(CC_PAGE_MAIN);
  const [desktopWidgets, setDesktopWidgets] = useState<DesktopWidgetsState>({ enabled: [], positions: {} });
  const [powerConfirm, setPowerConfirm] = useState<null | "sleep" | "restart" | "shutdown">(null);
  const [powerHint, setPowerHint] = useState<string | null>(null);
  const [keepAwake, setKeepAwake] = useState(false);
  const [keepAwakeUntil, setKeepAwakeUntil] = useState<number | null>(null);
  const [keepAwakeStage, setKeepAwakeStage] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [notchEyesEnabled, setNotchEyesEnabled] = useState(
    () => localStorage.getItem("kiro-notch-eyes") !== "false"
  );
  const [notchEyeColor, setNotchEyeColor] = useState(
    () => normalizeNotchEyeColor(localStorage.getItem(NOTCH_EYE_COLOR_KEY))
  );
  const [mascotEyesPeek, setMascotEyesPeek] = useState<{ id: number; variant: MascotEyeVariant; forced?: boolean } | null>(null);
  const ccStyle = (kind: CcKind, id: string) => {
    const index = ccResolved[kind].indexOf(id);
    if (index < 0) return { display: 'none' as const };
    return { order: index };
  };
  // The AI button sits at the far left of the action row (order -1) with its
  // own brand accent, so it reads as the assistant instead of another toggle.
  const aiAccent = AI_PROVIDER_ACCENTS[aiProvider] ?? AI_PROVIDER_ACCENTS.claude;
  const aiLabel = aiProviderName(aiProvider);
  const rememberedModeRef = useRef<"command-center" | "calendar" | "shelf" | null>(null);
  // True while the shelf was the panel the user last saw (e.g. right after a
  // drop). Used to reopen it on the next hover instead of the quick settings.
  const wasShelfRef = useRef(false);
  const [settingsVisualizerEnabled, setSettingsVisualizerEnabled] = useState(() => localStorage.getItem("kiro-visualizer-enabled") !== "false");
  const [settingsAlbumArtEnabled, setSettingsAlbumArtEnabled] = useState(() => localStorage.getItem("kiro-media-album-art-enabled") !== "false");
  const [settingsAmbienceEnabled, setSettingsAmbienceEnabled] = useState(() => localStorage.getItem("kiro-media-ambience-enabled") !== "false");
  const [settingsCompactGlowEnabled, setSettingsCompactGlowEnabled] = useState(() => localStorage.getItem("kiro-media-compact-glow-enabled") !== "false");
  const [settingsArtworkTheme, setSettingsArtworkTheme] = useState(() => localStorage.getItem("kiro-media-artwork-theme") === "true");
  const [mediaLayout, setMediaLayout] = useState<'classic' | 'compact'>(() => (localStorage.getItem("kiro-media-layout") as 'classic' | 'compact') || 'classic');
  const [compactVolumeExpanded, setCompactVolumeExpanded] = useState(false);
  const [mediaSkin, setMediaSkin] = useState<MediaSkin>(
    () => (localStorage.getItem("kiro-media-skin") as MediaSkin) || "cover"
  );
  const [lyricsOpen, setLyricsOpen] = useState(
    () => localStorage.getItem("kiro-media-lyrics") === "true"
  );
  const [musicPinned, setMusicPinned] = useState(false);
  const [notchNotifsEnabled, setNotchNotifsEnabled] = useState(
    () => localStorage.getItem("kiro-notch-notifications") !== "false"
  );
  const [notchNotifPrivate, setNotchNotifPrivate] = useState(
    () => localStorage.getItem("kiro-notch-notifications-private") === "true"
  );
  const [activeNotif, setActiveNotif] = useState<{
    id: number;
    app: string;
    title: string;
    body: string;
  } | null>(null);
  const notifTimerRef = useRef<any>(null);

  const cycleMediaSkin = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setMediaSkin((cur) => {
      const next = nextMediaSkin(cur);
      localStorage.setItem("kiro-media-skin", next);
      invoke("save_setting", { key: "kiro-media-skin", value: next }).catch(() => {});
      return next;
    });
  }, []);

  const toggleLyricsOpen = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setLyricsOpen((cur) => {
      const next = !cur;
      localStorage.setItem("kiro-media-lyrics", String(next));
      invoke("save_setting", { key: "kiro-media-lyrics", value: String(next) }).catch(() => {});
      return next;
    });
  }, []);

  const toggleMusicPinned = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setMusicPinned((cur) => !cur);
  }, []);

  // Album-art color grading: extract the palette once per artwork URL and cache
  // it (Rust re-emits the same data URL for the same track, see services.rs).
  useEffect(() => {
    if (!settingsArtworkTheme || !albumArtUrl) {
      setMusicTheme(FALLBACK_THEME);
      return;
    }
    const cached = musicThemeCache.current.get(albumArtUrl);
    if (cached) {
      setMusicTheme(cached);
      return;
    }
    let cancelled = false;
    artTheme(albumArtUrl).then((theme) => {
      const cache = musicThemeCache.current;
      if (cache.size >= 10) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(albumArtUrl, theme);
      if (!cancelled) setMusicTheme(theme);
    });
    return () => {
      cancelled = true;
    };
  }, [albumArtUrl, settingsArtworkTheme]);

  // Weather hook
  const { temperature, weatherCondition, weatherIcon: WeatherIcon, cityName, tempUnit } = useWeather(settingsWeatherEnabled);

  // Air quality is only polled while its widget is actually placed on a side.
  const airQuality = useAirQuality(
    statusWidgets.left.includes("aqi") || statusWidgets.right.includes("aqi"),
  );
  const prayer = usePrayerTimes(
    statusWidgets.left.includes("prayer") || statusWidgets.right.includes("prayer"),
  );

  const refreshNotchMode = () => {
    invoke<string>('get_notch_mode_for_window').then(setNotchMode).catch(() => {});
  };

  const refreshDockMode = () => {
    invoke<string>('get_dock_mode_for_window').then(setDockMode).catch(() => {});
  };

  useEffect(() => {
    const unlisten = listen("monitors-changed", () => { refreshNotchMode(); refreshDockMode(); });
    return () => { unlisten.then(f => f()); };
  }, []);

  useEffect(() => {
    if (!windowLabel) return;

    invoke("load_settings").then((settings: any) => {
      hydrateStorageFromSettings(settings);
      // Retired Gemini ids must be rewritten before any request uses them.
      migrateAiModels();
      const getVal = (key: string, fallback: string | null = null) => {
        const val = settings[key];
        if (val !== undefined && val !== null) return String(val);
        const local = localStorage.getItem(key);
        if (local !== null) return local;
        return fallback;
      };
      // Bool toggles the Settings window owns. `settings.json` is the source of
      // truth: if it has no record of a toggle, the user never flipped it, so the
      // default applies and a leftover localStorage copy must not win. That stale
      // copy is what silently switched weather off here (a restored settings.json
      // had no key, localStorage still said "false"), and the same trap could hide
      // any other panel. Reading through this also cleans the stale key so every
      // window agrees again.
      const hasStored = (key: string) =>
        settings[key] !== undefined && settings[key] !== null;
      const readBoolSetting = (key: string, fallback: boolean) => {
        if (hasStored(key)) {
          const raw = settings[key];
          if (typeof raw === "boolean") return raw;
          const s = String(raw).trim().toLowerCase();
          if (s === "true") return true;
          if (s === "false") return false;
          return fallback;
        }
        try {
          localStorage.removeItem(key);
        } catch {
          /* storage disabled */
        }
        return fallback;
      };

      setSettingsWeatherEnabled(readBoolSetting("kiro-weather-enabled", true));
      setSettingsCalendarEnabled(readBoolSetting("kiro-calendar-enabled", true));
      setSettingsTimerEnabled(
        hasStored("kiro-timer-enabled")
          ? readBoolSetting("kiro-timer-enabled", true)
          : readBoolSetting("kiro-calendar-enabled", true),
      );
      setSettingsTimerSoundEnabled(readBoolSetting("kiro-timer-sound-enabled", true));
      setSettingsStopwatchEnabled(
        hasStored("kiro-stopwatch-enabled")
          ? readBoolSetting("kiro-stopwatch-enabled", true)
          : readBoolSetting("kiro-calendar-enabled", true),
      );
      setSettingsDualClockEnabled(readBoolSetting("kiro-dual-clock-enabled", false));
      setClockSeconds(readBoolSetting("kiro-clock-seconds", false));
      setLowFx(readBoolSetting("kiro-low-fx", false));
      setDualClockZone(getVal("kiro-dual-clock-zone") || DEFAULT_DUAL_CLOCK_ZONE);
      setDualClockLabel(getVal("kiro-dual-clock-label") || DEFAULT_DUAL_CLOCK_ZONE);
      setSettingsMusicModeEnabled(readBoolSetting("kiro-music-mode-enabled", true));
      setSettingsMusicCompactNotch(readBoolSetting("kiro-music-compact-notch", true));
      const viz = getVal("kiro-media-visualizer-enabled") ?? getVal("kiro-visualizer-enabled", "true");
      setSettingsVisualizerEnabled(viz !== "false");
      setSettingsAlbumArtEnabled(getVal("kiro-media-album-art-enabled", "true") !== "false");
      setSettingsAmbienceEnabled(readBoolSetting("kiro-media-ambience-enabled", true));
      setSettingsCompactGlowEnabled(readBoolSetting("kiro-media-compact-glow-enabled", true));
      setSettingsArtworkTheme(readBoolSetting("kiro-media-artwork-theme", false));
      const skinVal = getVal("kiro-media-skin", "cover");
      if (skinVal === "vinyl" || skinVal === "cassette" || skinVal === "cover") {
        setMediaSkin(skinVal);
      }
      setLyricsOpen(readBoolSetting("kiro-media-lyrics", false));
      setNotchNotifsEnabled(readBoolSetting("kiro-notch-notifications", true));
      setNotchNotifPrivate(readBoolSetting("kiro-notch-notifications-private", false));
      setNotchEyesEnabled(readBoolSetting("kiro-notch-eyes", true));
      setNotchEyeColor(normalizeNotchEyeColor(getVal(NOTCH_EYE_COLOR_KEY)));
      setSettingsCornersEnabled(readBoolSetting("kiro-corners-enabled", false));
      setNotchBottomRight(getVal("kiro-notch-position", "top") === "bottom-right");
      setAiProvider(getVal("kiro-ai-provider", "claude") || "claude");
      // Panel visibility has to come from the stored settings too, otherwise a
      // stale localStorage value can hide the quick-settings panel forever.
      setPanelControlCenter(readBoolSetting("kiro-panel-control-center-enabled", true));
      setPanelShelf(readBoolSetting("kiro-panel-shelf-enabled", true));
      setPanelOrder(parsePanelOrder(getVal("kiro-panel-order")));
      setTimeFormat24h(readBoolSetting("kiro-time-format-24h", true));
      setSettingsLegacyMode(getVal("kiro-legacy-mode") === "true");
      const scrollVolume = getVal("kiro-notch-scroll-volume") === "true";
      localStorage.setItem("kiro-notch-scroll-volume", String(scrollVolume));
      setSettingsScrollVolume(scrollVolume);

      const thresholdStr = getVal("kiro-low-battery-threshold", "20");
      if (thresholdStr) setLowBatteryThreshold(parseInt(thresholdStr as string));

      refreshNotchMode();
      refreshDockMode();

      if (windowLabel === 'main') {
        const firstRun = localStorage.getItem("kiro-first-run") === null;
        if (firstRun) {
          import("@tauri-apps/plugin-autostart").then(({ enable, isEnabled }) => {
            isEnabled().then(enabled => {
              if (!enabled) enable().catch(() => { });
            });
          });
          localStorage.setItem("kiro-first-run", "done");
        }
        const rawDockMode = getVal("kiro-dock-mode", "smart") as string;
        const dockMode = rawDockMode === "auto-hide" ? "smart" : rawDockMode;
        const syncWindows = async () => {
          const dockEnabled = getVal("kiro-dock-enabled", "true") === "true";
          const resolvedNotchMode = await invoke<string>('get_notch_mode_for_window').catch(() => "fixed");
          await Promise.all([
            dockEnabled ? invoke("init_dock", { mode: dockMode }) : Promise.resolve(),
            invoke("change_notch_mode", { mode: resolvedNotchMode }),
          ]);
          await invoke("sync_appbar");
        };

        const runDockInit = () => {
          // 1. Snappy initial sync
          setTimeout(syncWindows, 350);
          // 2. Layout corrections (single follow-up after startup settles)
          setTimeout(() => invoke("sync_appbar"), 1200);
          setTimeout(() => invoke("sync_appbar"), 3500);
        };

        const runDockInitAfterSplash = () => {
          let dockStarted = false;
          const unlistenDock = listen("splash-done", () => {
            if (dockStarted) return;
            dockStarted = true;
            runDockInit();
            unlistenDock.then(fn => fn());
          });
          setTimeout(() => {
            if (dockStarted) return;
            dockStarted = true;
            runDockInit();
            unlistenDock.then(fn => fn());
          }, 6000);
        };

        runDockInitAfterSplash();
      }

      const scaleVal = getVal("kiro-scale");
      // An empty or corrupt value must not become NaN: `zoom: NaN` is invalid
      // CSS and blanks the whole notch surface.
      if (scaleVal !== null) {
        const parsedScale = parseFloat(scaleVal);
        if (Number.isFinite(parsedScale)) setScale(parsedScale);
      }

      const widgetsVal = getVal("kiro-status-widgets");
      const parsedWidgets = parseWidgetConfig(widgetsVal);
      if (parsedWidgets) {
        setStatusWidgets(parsedWidgets);
        // A stored layout can name a widget this build does not know (downgrade,
        // hand-edited file) or repeat one. Every reader sanitizes, but leaving
        // the bad value in settings.json means it keeps coming back, so rewrite
        // the cleaned layout once on load.
        if (widgetsVal) {
          try {
            const raw = JSON.parse(widgetsVal) as { left?: unknown[]; right?: unknown[] };
            const rawCount = (raw?.left?.length ?? 0) + (raw?.right?.length ?? 0);
            const cleanCount = parsedWidgets.left.length + parsedWidgets.right.length;
            // Only heal when something actually survived or nothing was stored.
            // If every entry was unknown (e.g. a newer build's widget on an older
            // one) keep the file intact rather than erasing the user's layout.
            if (cleanCount > 0 || rawCount === 0) {
              if (JSON.stringify(raw) !== JSON.stringify(parsedWidgets)) {
                invoke("save_setting", {
                  key: "kiro-status-widgets",
                  value: JSON.stringify(parsedWidgets),
                }).catch(() => {});
              }
            }
          } catch {
            /* unparsable values never reach here: parseWidgetConfig returns null */
          }
        }
      }
    }).catch(console.error);
  }, [windowLabel]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Disable context menu globally
    const preventContext = (e: MouseEvent) => e.preventDefault();
    document.addEventListener('contextmenu', preventContext);

    const unlistenVisibility = listen<boolean>("visibility-change", (event) => {
      setIsVisible(event.payload);
    });

    // Only this notch's events, the other monitor's notch shouldn't react.
    const thisWindow = getCurrentWebviewWindow();

    const unlistenNotchOverlap = thisWindow.listen<boolean>("notch-overlap", (event) => {
      setIsOverlapped(event.payload);
    });

    const unlistenNotchEdgeHover = thisWindow.listen<boolean>("notch-edge-hover", (event) => {
      setIsEdgeHovered(event.payload);
    });

    const unlistenNotchCursorCheck = thisWindow.listen<{ x: number; y: number }>("notch-cursor-check", (event) => {
      if (!kiroRef.current || isHiddenRef.current) return;
      const { x, y } = event.payload;
      const r = kiroRef.current.getBoundingClientRect();
      if (x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2) {
        if (!pointerOnSnowmanRef.current({ clientX: x, clientY: y })) {
          setIsNotchHovered(true);
          if (!isHoveredRef.current) {
            openNotchOnHoverRef.current({ clientX: x, clientY: y });
          }
        }
      }
    });

    const unlistenNotchCursorLeave = thisWindow.listen("notch-cursor-leave", () => {
      setIsNotchHovered(false);
      if (isHoveredRef.current) {
        closeNotchOnLeaveRef.current();
      }
    });

    const unlistenNotchFullscreen = thisWindow.listen<boolean>("notch-fullscreen", (event) => {
      setIsFullscreen(event.payload);
      if (event.payload) {
        setIsEdgeHovered(false);
        setIsNotchHovered(false);
        setIsHovered(false);
      }
    });

    const unlistenSettingsReset = listen("settings-reset", () => {
      localStorage.clear();
      window.location.reload();
    });

    return () => {
      unlistenVisibility.then(f => f());
      unlistenNotchOverlap.then(f => f());
      unlistenNotchEdgeHover.then(f => f());
      unlistenNotchCursorCheck.then(f => f());
      unlistenNotchCursorLeave.then(f => f());
      unlistenNotchFullscreen.then(f => f());
      unlistenSettingsReset.then(f => f());
      document.removeEventListener('contextmenu', preventContext);
    };
  }, [windowLabel]);

  // Settings sync — consolidated dispatch for all settings events
  useSettingsSync(
    {
      "kiro-weather-enabled": setSettingsWeatherEnabled,
      "kiro-calendar-enabled": setSettingsCalendarEnabled,
      "kiro-timer-enabled": setSettingsTimerEnabled,
      "kiro-timer-sound-enabled": setSettingsTimerSoundEnabled,
      "kiro-notch-timer-progress": setSettingsTimerProgressEnabled,
      "kiro-stopwatch-enabled": setSettingsStopwatchEnabled,
      "kiro-clock-seconds": (value) => {
        const on = value === true || value === "true";
        setClockSeconds(on);
        // Turning the seconds off in Settings also drops the panel they brought
        // up, so the notch does not keep a stopwatch the user just switched off.
        if (!on) rememberClockPanel(false);
      },
      "kiro-low-fx": (value) => setLowFx(value === true || value === "true"),
      "kiro-dual-clock-enabled": setSettingsDualClockEnabled,
      "kiro-dual-clock-zone": (value) => setDualClockZone(String(value)),
      "kiro-dual-clock-label": (value) => setDualClockLabel(String(value)),
      "kiro-music-mode-enabled": setSettingsMusicModeEnabled,
      "kiro-music-compact-notch": setSettingsMusicCompactNotch,
      "kiro-notch-scroll-volume": setSettingsScrollVolume,
      "kiro-shelf-persist": setSettingsShelfPersist,
      "kiro-notch-remember-mode": setSettingsRememberMode,
      "kiro-panel-control-center-enabled": (v) => setPanelControlCenter(v !== false && v !== "false"),
      "kiro-panel-shelf-enabled": (v) => setPanelShelf(v !== false && v !== "false"),
      "kiro-panel-order": (v) => setPanelOrder(parsePanelOrder(v === null ? null : String(v))),
      "kiro-cc-layout": (v) => setCcLayout(parseCcLayout(v === null ? null : String(v))),
      "kiro-media-visualizer-enabled": setSettingsVisualizerEnabled,
      "kiro-visualizer-enabled": setSettingsVisualizerEnabled,
      "kiro-media-album-art-enabled": setSettingsAlbumArtEnabled,
      "kiro-media-ambience-enabled": setSettingsAmbienceEnabled,
      "kiro-media-compact-glow-enabled": setSettingsCompactGlowEnabled,
      "kiro-media-artwork-theme": setSettingsArtworkTheme,
      "kiro-media-layout": setMediaLayout,
      "kiro-media-skin": (v) => {
        if (v === "cover" || v === "vinyl" || v === "cassette") setMediaSkin(v);
      },
      "kiro-media-lyrics": (v) => setLyricsOpen(v === true || v === "true"),
      "kiro-notch-notifications": (v) => setNotchNotifsEnabled(v !== false && v !== "false"),
      "kiro-notch-notifications-private": (v) => setNotchNotifPrivate(v === true || v === "true"),
      "kiro-notch-eyes": (v) => setNotchEyesEnabled(v !== false && v !== "false"),
      [NOTCH_EYE_COLOR_KEY]: (v) => setNotchEyeColor(normalizeNotchEyeColor(v == null ? null : String(v))),
      "kiro-corners-enabled": setSettingsCornersEnabled,
      "kiro-scale": (v) => {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0) setScale(n);
      },
      "kiro-low-battery-threshold": setLowBatteryThreshold,
      "kiro-dock-enabled": setDockEnabled,
      "kiro-dock-mode": refreshDockMode,
      "kiro-dock-mode-by-monitor": refreshDockMode,
      "kiro-dock-monitor-mode": refreshDockMode,
      "kiro-dock-monitor-id": refreshDockMode,
      "kiro-notch-mode": refreshNotchMode,
      "kiro-notch-mode-by-monitor": refreshNotchMode,
      "kiro-notch-monitor-mode": refreshNotchMode,
      "kiro-notch-monitor-id": refreshNotchMode,
      "kiro-status-widgets": (value) => {
        const parsed = parseWidgetConfig(value == null ? null : String(value));
        if (parsed) setStatusWidgets(parsed);
      },
      "kiro-show-update-indicator": (value) => setShowUpdateIndicator(String(value) === "true"),
      "kiro-time-format-24h": setTimeFormat24h,
      "kiro-legacy-mode": setSettingsLegacyMode,
      "kiro-notch-position": (v) => {
        const next = v === "bottom-right";
        setNotchRepositioning(true);
        // Move/resize the native window before flipping React's layout, so the
        // notch never flashes in the wrong corner of the old window rect.
        invoke("sync_appbar")
          .catch(() => {})
          .finally(() => {
            setNotchBottomRight(next);
            requestAnimationFrame(() => setNotchRepositioning(false));
          });
      },
      "kiro-ai-provider": (v) => setAiProvider(v || "claude"),
    },
    [windowLabel]
  );

  // Side effects: dock-enabled (skip first render — startup code handles initial state)
  useEffect(() => {
    if (windowLabel !== 'main') return;
    if (dockEnabledInitial.current) { dockEnabledInitial.current = false; return; }
    if (dockEnabled) {
      invoke("init_dock", { mode: localStorage.getItem("kiro-dock-mode") || "smart" });
    } else {
      invoke("toggle_dock", { enable: false });
    }
    setTimeout(() => invoke("sync_appbar"), 200);
  }, [dockEnabled, windowLabel]);

  // Side effects: dock-mode (skip first render)
  useEffect(() => {
    if (windowLabel !== 'main') return;
    if (dockModeInitial.current) { dockModeInitial.current = false; return; }
    invoke("change_dock_mode", { mode: dockMode });
    setTimeout(() => invoke("sync_appbar"), 200);
  }, [dockMode, windowLabel]);

  // Side effects: notch-mode (skip first render)
  useEffect(() => {
    if (windowLabel !== 'main') return;
    if (notchModeInitial.current) { notchModeInitial.current = false; return; }
    invoke("change_notch_mode", { mode: notchMode });
  }, [notchMode, windowLabel]);

  const [tourStep, setTourStep] = useState(0);
  const tourAutoStartedRef = useRef(false);

  const startTour = useCallback(() => {
    setTourStep(0);
    setKiroMode('tour');
  }, []);

  const closeTour = useCallback(() => {
    setKiroMode('status');
    localStorage.setItem("kiro-tour-seen", "1");
    invoke("save_setting", { key: "kiro-tour-seen", value: "1" }).catch(console.error);
  }, []);

  useEffect(() => {
    if (windowLabel !== 'main' || settingsLegacyMode || !isReady || !isExpanded || tourAutoStartedRef.current) return;
    tourAutoStartedRef.current = true;
    if (localStorage.getItem("kiro-tour-seen") === "1") return;
    const timer = setTimeout(startTour, 1500);
    return () => clearTimeout(timer);
  }, [windowLabel, settingsLegacyMode, isReady, isExpanded, startTour]);

  useEffect(() => {
    if (windowLabel !== 'main') return;
    const unlisten = listen("start-tour", startTour);
    return () => { unlisten.then(f => f()); };
  }, [windowLabel, startTour]);

  // "What's new" after an update: only for someone who was already using Kiro,
  // once per version, and only until the card is dismissed. A fresh install has
  // nothing to be updated from, so it seeds the marker silently instead of
  // greeting a first-time user with a changelog.
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [whatsNewVersion, setWhatsNewVersion] = useState("");
  const whatsNewCheckedRef = useRef(false);

  const markWhatsNewSeen = useCallback((version: string) => {
    if (!version) return;
    localStorage.setItem("kiro-whats-new-version", version);
    invoke("save_setting", { key: "kiro-whats-new-version", value: version }).catch(() => {});
  }, []);

  useEffect(() => {
    if (windowLabel !== 'main' || !isReady || whatsNewCheckedRef.current) return;
    whatsNewCheckedRef.current = true;
    let cancelled = false;
    (async () => {
      const current = await getVersion().catch(() => "");
      if (cancelled || !current) return;
      setWhatsNewVersion(current);
      const seen = localStorage.getItem("kiro-whats-new-version");
      if (seen === current) return;
      if (freshInstallRef.current) {
        // First launch ever: record the version and never show anything.
        markWhatsNewSeen(current);
        return;
      }
      // Already on the app from an older version. Mark it seen immediately, so
      // the card cannot reappear after a restart even if it was never closed.
      markWhatsNewSeen(current);
      setWhatsNewOpen(true);
    })();
    return () => { cancelled = true; };
  }, [windowLabel, isReady, markWhatsNewSeen]);

  // An optional taste of a paid theme and its pet at launch (Settings >
  // Appearance, off by default). Only the main window starts it; `save_setting`
  // carries it to the dock and the notch, and it expires by itself (see
  // `startLaunchPreview`).
  useEffect(() => {
    if (windowLabel !== "main" || !isReady) return;
    const id = window.setTimeout(() => startLaunchPreview(), 3200);
    return () => window.clearTimeout(id);
  }, [windowLabel, isReady]);

  const closeWhatsNew = useCallback(() => {    setWhatsNewOpen(false);
    // Land on the quick settings the notch would have shown anyway, so closing
    // the card does not drop the user on an empty strip.
    setKiroMode((prev) => {
      if (prev !== 'whats-new') return prev;
      return availableNotchModes().includes('command-center') ? 'command-center' : 'status';
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const breathActive = wellbeingOpen && wellbeingTab === "breath";

  useEffect(() => {
    setWidgetTip(null);
  }, [ccPage, kiroMode]);

  const phoneDropHeld =
    kiroMode === 'command-center' &&
    ccPage === CC_PAGE_PDROP &&
    (phoneDropPinned || phoneDropPickerOpen || phoneDropInputFocused);
  const jarvisHeld =
    kiroMode === 'command-center' && ccPage === CC_PAGE_JARVIS && (jarvisPinned || jarvisBusy || jarvisInputFocused);
  const shelfHeld =
    kiroMode === 'command-center' &&
    ccPage === CC_PAGE_SHELF &&
    (shelfPinned || shelfPickerOpen || shelfActivityHeld);
  const panelHeld = phoneDropHeld || jarvisHeld || shelfHeld;

  const ccInputFocused =
    kiroMode === 'command-center' &&
    ((ccPage === CC_PAGE_JARVIS && jarvisInputFocused) ||
      (ccPage === CC_PAGE_PDROP && phoneDropInputFocused));

  useEffect(() => {
    if (!ccInputFocused) return;
    invoke("set_window_keyboard_focus", { enabled: true }).catch(() => {});
    return () => {
      invoke("set_window_keyboard_focus", { enabled: false, restorePrevious: false }).catch(() => {});
    };
  }, [ccInputFocused]);

  useEffect(() => {
    if (ccView !== 'main' && (!isHovered || kiroMode !== 'command-center')) setCcView('main');
    if (ccPage !== CC_PAGE_MAIN && !panelHeld && (!isHovered || kiroMode !== 'command-center')) setCcPage(CC_PAGE_MAIN);
    if (ccPage !== CC_PAGE_JARVIS && (jarvisPinned || jarvisInputFocused)) {
      setJarvisPinned(false);
      setJarvisInputFocused(false);
    }
    if (ccPage !== CC_PAGE_PDROP && phoneDropInputFocused) {
      setPhoneDropInputFocused(false);
    }
    if (ccPage !== CC_PAGE_SHELF && shelfPinned) {
      setShelfPinned(false);
    }
    if (wellbeingOpen && ((!isHovered && !(wellbeingTab === "breath" && breathPinned)) || kiroMode !== 'command-center')) {
      setWellbeingOpen(false);
      setBreathPinned(false);
    }
  }, [ccView, ccPage, panelHeld, jarvisPinned, jarvisInputFocused, phoneDropInputFocused, shelfPinned, wellbeingOpen, wellbeingTab, breathPinned, isHovered, kiroMode]);

  // Lightweight 60s hydration reminder check (runs only on primary notch window).
  useEffect(() => {
    if (windowLabel !== "main") return;
    const id = window.setInterval(() => {
      try {
        const mins = parseInt(localStorage.getItem("kiro-water-reminder-min") ?? "0", 10);
        if (!Number.isFinite(mins) || mins <= 0) return;
        if (dndActive) return;
        const lastAt = parseInt(localStorage.getItem("kiro-water-last-at") ?? "0", 10);
        if (!Number.isFinite(lastAt) || lastAt <= 0) {
          localStorage.setItem("kiro-water-last-at", String(Date.now()));
          return;
        }
        if (Date.now() - lastAt >= mins * 60_000) {
          localStorage.setItem("kiro-water-last-at", String(Date.now()));
          setWaterReminder(true);
          if (settingsTimerSoundEnabled) playTimerChime();
          if (notchMode === "peek") triggerEventPeek(8000);
        }
      } catch {
        /* ignore */
      }
    }, 60_000);
    return () => window.clearInterval(id);
  }, [windowLabel, dndActive, settingsTimerSoundEnabled, notchMode, triggerEventPeek]);

  useEffect(() => {
    if (!waterReminder || isHovered) return;
    const tId = window.setTimeout(() => setWaterReminder(false), 12_000);
    return () => window.clearTimeout(tId);
  }, [waterReminder, isHovered]);
  const caldav = useCaldav();

  // Window height is now kept constant to prevent rendering layout lag and sharp corners

  // Music shifts position based on playing state:
  // Playing: command-center → music → status → calendar (active, near command-center)
  // Paused:  command-center → status → music → calendar (secondary, after status)
  const availableNotchModes = () => {
    const musicBeforeStatus = isPlaying && mediaInfo.has_media && settingsMusicModeEnabled;
    const modes: ('command-center' | 'status' | 'music' | 'calendar' | 'shelf')[] = panelOrder
      ? [...panelOrder]
      : musicBeforeStatus
        ? ['command-center', 'music', 'status', 'calendar', 'shelf']
        : ['command-center', 'status', 'music', 'calendar', 'shelf'];
    return modes.filter(m => {
      if (m === 'music' && (!settingsMusicModeEnabled || !mediaInfo.has_media)) return false;
      if (m === 'shelf' && (!isNotchWindow || settingsLegacyMode || !panelShelf)) return false;
      if (m === 'command-center' && !panelControlCenter) return false;
      return true;
    });
  };

  // Horizontal swipe / trackpad scroll moves through the notch panels. The
  // control center contributes two stops (its two pages), so swiping from page
  // 1 lands on page 2 and swiping on from there reaches the next panel (music,
  // calendar, ...). The compact "status" pill and the drop "shelf" are not
  // swipe stops: status collapses the notch mid-gesture (which drops hover and
  // reset the cycle before the calendar could be reached), and the shelf only
  // makes sense while it holds dropped files. Vertical wheel is left alone:
  // over the hover widgets it used to jump panels on every scroll.
  const notchSwipeStops = () => {
    const stops: { mode: typeof kiroMode; page?: number }[] = [];
    for (const m of availableNotchModes()) {
      if (m === 'status' || m === 'shelf') continue;
      if (m === 'command-center') stops.push({ mode: m, page: 0 }, { mode: m, page: 1 }, { mode: m, page: 2 }, { mode: m, page: 3 }, { mode: m, page: 4 });
      else stops.push({ mode: m });
    }
    return stops;
  };

  const shiftNotchStop = (dir: 1 | -1): boolean => {
    if (!isHovered || isTimerFinished) return false;
    if (kiroMode === 'tour' || kiroMode === 'whats-new' || kiroMode === 'agent' || kiroMode === 'shelf') return false;
    if (aiOpen || wellbeingOpen || pomoAlert || waterReminder || showConnections) return false;
    const stops = notchSwipeStops();
    if (stops.length < 2) return false;
    const current = stops.findIndex(
      (s) => s.mode === kiroMode && (s.mode !== 'command-center' || (s.page ?? 0) === ccPage),
    );
    if (current < 0) return false;
    const next = stops[(current + dir + stops.length) % stops.length];
    rememberClockPanel(false);
    manualMusicRef.current = next.mode === 'music';
    if (next.mode !== 'music') setMusicPinned(false);
    if (next.mode === 'command-center') {
      setCcPage(next.page ?? CC_PAGE_MAIN);
      setPhoneDropPinned(false);
      setShelfPinned((next.page ?? CC_PAGE_MAIN) === CC_PAGE_SHELF);
      setCcView('main');
    } else {
      setPhoneDropPinned(false);
      setShelfPinned(false);
    }
    setKiroMode(next.mode);
    return true;
  };

  const goCcPage = (dir: 1 | -1) => {
    setCcView('main');
    setPhoneDropPinned(false);
    setCcPage((p) => {
      const next = (p + dir + CC_PAGE_COUNT) % CC_PAGE_COUNT;
      setShelfPinned(next === CC_PAGE_SHELF);
      return next;
    });
  };

  const swipeStartRef = useRef<{ x: number; y: number; t: number; pointerId: number } | null>(null);
  const swipeSuppressClickUntilRef = useRef(0);
  const lastHorizontalWheelRef = useRef(0);
  const handleKiroPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!isHovered) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [role="slider"], [data-no-swipe]')) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY, t: Date.now(), pointerId: e.pointerId };
  };
  const handleKiroPointerUp = (e: React.PointerEvent) => {
    const start = swipeStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    swipeStartRef.current = null;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Date.now() - start.t > 900) return;
    if (Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    if (shiftNotchStop(dx < 0 ? 1 : -1)) {
      // The pointerup that ended the swipe is followed by a click; it must not
      // also activate whatever tile or button sat under the finger.
      swipeSuppressClickUntilRef.current = Date.now() + 300;
    }
  };
  const handleKiroPointerCancel = () => {
    swipeStartRef.current = null;
  };
  const handleKiroClickCapture = (e: React.MouseEvent) => {
    if (Date.now() < swipeSuppressClickUntilRef.current) {
      e.stopPropagation();
      e.preventDefault();
      swipeSuppressClickUntilRef.current = 0;
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!isHovered) return;
    const absX = Math.abs(e.deltaX);
    const absY = Math.abs(e.deltaY);
    if (absX < 24 || absX <= absY * 1.2) return;
    const now = performance.now();
    if (now - lastHorizontalWheelRef.current < 420) return;
    if (shiftNotchStop(e.deltaX > 0 ? 1 : -1)) {
      lastHorizontalWheelRef.current = now;
    }
  };



  // Timer state
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [timerTotalSeconds, setTimerTotalSeconds] = useState(0);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [isCompactTimerVisible, setIsCompactTimerVisible] = useState(false);
  const [isTimerFinished, setIsTimerFinished] = useState(false);
  const timerIntervalRef = useRef<any>(null);

  const formatTimerTime = (totalSeconds: number) => {
    const mins = Math.floor(Math.abs(totalSeconds) / 60);
    const secs = Math.abs(totalSeconds) % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const startTimerSeconds = (seconds: number) => {
    // Unlock audio on this click so the chime can play later.
    getTimerChimeCtx();
    setTimerTotalSeconds(seconds);
    setTimerSeconds(seconds);
    setIsTimerRunning(true);
    setIsTimerFinished(false);
  };

  const toggleTimer = () => {
    if (!isTimerRunning) {
      getTimerChimeCtx();
      if (timerTotalSeconds === 0 && timerSeconds > 0) {
        setTimerTotalSeconds(timerSeconds);
      }
    }
    setIsTimerRunning(!isTimerRunning);
  };
  const resetTimer = () => {
    setIsTimerRunning(false);
    setTimerSeconds(0);
    setTimerTotalSeconds(0);
    setIsTimerFinished(false);
  };

  const timerProgressRatio = timerTotalSeconds > 0
    ? Math.min(1, Math.max(0, (timerTotalSeconds - timerSeconds) / timerTotalSeconds))
    : (isTimerFinished ? 1 : 0);
  const timerProgressPercent = Math.round(timerProgressRatio * 1000) / 10;
  const showTimerProgressBar = settingsTimerProgressEnabled && settingsTimerEnabled && (
    (timerTotalSeconds > 0 && (isTimerRunning || timerSeconds > 0)) || isTimerFinished
  );

  const stopwatch = useStopwatch();

  const pomo = usePomodoro({
    dndActive,
    setDnd: applyDnd,
    onPhaseComplete: useCallback((finishedPhase: PomodoroPhase, nextPhase: PomodoroPhase, nextDurationSec: number) => {
      if (settingsTimerSoundEnabled) playTimerChime();
      setPomoAlert({ finishedPhase, nextPhase, nextMin: Math.max(1, Math.round(nextDurationSec / 60)) });
      if (notchMode === 'peek') triggerEventPeek(8000);
      if (localStorage.getItem("kiro-pet-enabled") !== "false") {
        if (finishedPhase === "focus") {
          emit("kiro-pet-sleep-now", false).catch(() => {});
          emit(PET_PLAY_EVENT).catch(() => {});
        } else {
          emit("kiro-pet-notify").catch(() => {});
        }
      }
    }, [settingsTimerSoundEnabled, notchMode, triggerEventPeek]),
  });

  const petSleepingForPomoRef = useRef(false);
  useEffect(() => {
    const shouldCalmPet = pomo.running && pomo.phase === "focus" && localStorage.getItem("kiro-pet-enabled") !== "false";
    if (shouldCalmPet && !petSleepingForPomoRef.current) {
      petSleepingForPomoRef.current = true;
      emit("kiro-pet-sleep-now", true).catch(() => {});
    } else if (!shouldCalmPet && petSleepingForPomoRef.current) {
      petSleepingForPomoRef.current = false;
      emit("kiro-pet-sleep-now", false).catch(() => {});
    }
  }, [pomo.running, pomo.phase]);

  useEffect(() => {
    if (!pomoAlert || isHovered) return;
    const id = window.setTimeout(() => setPomoAlert(null), 7500);
    return () => window.clearTimeout(id);
  }, [pomoAlert, isHovered]);

  const pomoProgressRatio = pomo.totalSec > 0
    ? Math.min(1, Math.max(0, (pomo.totalSec - pomo.remainingSec) / pomo.totalSec))
    : 0;
  const pomoProgressPercent = Math.round(pomoProgressRatio * 1000) / 10;
  const isPomoNotchBadge = pomo.hasStarted && !isCompactTimerVisible && !isTimerFinished;

  useEffect(() => {
    if (!settingsTimerEnabled) resetTimer();
  }, [settingsTimerEnabled]);

  useEffect(() => {
    if (!settingsStopwatchEnabled) stopwatch.reset();
  }, [settingsStopwatchEnabled]);

  useEffect(() => {
    if (isTimerRunning && timerSeconds > 0) {
      timerIntervalRef.current = setInterval(() => {
        setTimerSeconds(s => s - 1);
      }, 1000);
    } else if (isTimerRunning && timerSeconds === 0) {
      setIsTimerRunning(false);
      setIsTimerFinished(true);
    }
    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [isTimerRunning, timerSeconds === 0]);

  // On finish: chime, and peek the notch.
  const prevTimerFinishedRef = useRef(false);
  useEffect(() => {
    if (isTimerFinished && !prevTimerFinishedRef.current) {
      if (settingsTimerSoundEnabled) playTimerChime();
      if (notchMode === 'peek') triggerEventPeek(6000);
    }
    prevTimerFinishedRef.current = isTimerFinished;
  }, [isTimerFinished, settingsTimerSoundEnabled, notchMode, triggerEventPeek]);

  useEffect(() => {
    if (!isTimerFinished) return;
    const dismiss = setTimeout(resetTimer, 6000);
    return () => clearTimeout(dismiss);
  }, [isTimerFinished]);

  const lastTrackRef = useRef<string | null>(null);
  const lastPlayingRef = useRef<boolean>(false);
  const manualMusicRef = useRef<boolean>(false);

  // Auto-switch to music mode only when a *new* track starts while playing,
  // or when playback transitions from paused to playing.
  useEffect(() => {
    const isNewTrackWhilePlaying = mediaInfo.title !== lastTrackRef.current && isPlaying;
    const justStartedPlaying = isPlaying && !lastPlayingRef.current;

    // Peek notch on media events (play start or track change)
    if (notchMode === 'peek' && (isNewTrackWhilePlaying || justStartedPlaying)) {
      triggerEventPeek(3000);
    }

    if (settingsMusicModeEnabled && settingsMusicCompactNotch && mediaInfo.has_media && isPlaying
        && kiroMode === 'status' && !isHovered && (isNewTrackWhilePlaying || justStartedPlaying)) {
      manualMusicRef.current = false;
      setKiroMode('music');
    }

    lastTrackRef.current = mediaInfo.title;
    lastPlayingRef.current = isPlaying;
  }, [mediaInfo.has_media, isPlaying, mediaInfo.title, settingsMusicModeEnabled, settingsMusicCompactNotch, isHovered, kiroMode, notchMode, triggerEventPeek]);

  // Auto-switch back from music if music stops for 5 seconds
  // Skip if user manually scrolled to music mode
  useEffect(() => {
    let timer: any;
    if (!isPlaying && kiroMode === 'music' && !manualMusicRef.current && !musicPinned) {
      timer = setTimeout(() => {
        setKiroMode('status');
      }, 5000);
    }
    return () => clearTimeout(timer);
  }, [isPlaying, kiroMode, musicPinned]);

  useEffect(() => {
    if (!settingsMusicModeEnabled && kiroMode === 'music') {
      setKiroMode('status');
    }
  }, [settingsMusicModeEnabled, kiroMode]);

  useEffect(() => {
    if (!settingsMusicCompactNotch && kiroMode === 'music' && !isHovered) {
      setKiroMode('status');
    }
  }, [settingsMusicCompactNotch, kiroMode, isHovered]);

  useEffect(() => {
    if (settingsMusicModeEnabled && settingsMusicCompactNotch && mediaInfo.has_media && isPlaying && kiroMode === 'status' && !isHovered) {
      setKiroMode('music');
    }
  }, [settingsMusicModeEnabled, settingsMusicCompactNotch, mediaInfo.has_media, isPlaying, kiroMode, isHovered]);

  // Update time
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      if (settingsDualClockEnabled) {
        setTime(
          now.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            hour12: !timeFormat24h,
          })
        );
        setDualTime(formatZoneTime(now, dualClockZone, !timeFormat24h));
        setDualDayShift(zoneDayShift(now, dualClockZone));
      }
    };

    updateTime();
    // The clock shows hours and minutes, so there is nothing to repaint until
    // the minute changes. A self-arming timeout that fires exactly on the next
    // minute boundary keeps the idle renderer asleep instead of waking it 60
    // times a minute. A reveal after the window was hidden (game boost) would
    // otherwise show a stale minute, so visibility also refreshes it.
    let clockTimer: number | undefined;
    const scheduleClock = () => {
      clockTimer = window.setTimeout(() => {
        updateTime();
        scheduleClock();
      }, 60_000 - (Date.now() % 60_000) + 50);
    };
    scheduleClock();
    const onVisibility = () => {
      if (!document.hidden) updateTime();
    };
    document.addEventListener("visibilitychange", onVisibility);

    // Toggle compact timer view every 5 seconds if running
    let timerToggleInterval: any;
    if ((isTimerRunning || stopwatch.running) && kiroMode !== 'calendar') {
      timerToggleInterval = setVisibleInterval(() => {
        setIsCompactTimerVisible(prev => !prev);
      }, 5000);
    } else {
      setIsCompactTimerVisible(false);
    }

    return () => {
      if (clockTimer) clearTimeout(clockTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      if (timerToggleInterval) clearInterval(timerToggleInterval);
    };
  }, [isTimerRunning, stopwatch.running, kiroMode, timeFormat24h, settingsDualClockEnabled, dualClockZone]);

  // Battery API
  useEffect(() => {
    let battery: any = null;
    let disposed = false;
    // The cleanup has to run against the same handler references that were
    // added, so keep them here instead of returning them from an async
    // function that the effect never sees.
    let detach: (() => void) | null = null;

    const initBattery = async () => {
      try {
        battery = await (navigator as any).getBattery();
        // The component can unmount while getBattery() is still pending; in
        // that case the listeners must never be attached.
        if (disposed) return;

        const updateBattery = () => {
          setBatteryLevel(Math.round(battery.level * 100));
          setIsCharging(battery.charging);
          const seconds = battery.charging ? battery.chargingTime : battery.dischargingTime;
          setBatterySecondsLeft(Number.isFinite(seconds) ? seconds : null);
        };

        updateBattery();

        battery.addEventListener("levelchange", updateBattery);
        battery.addEventListener("chargingchange", updateBattery);
        battery.addEventListener("chargingtimechange", updateBattery);
        battery.addEventListener("dischargingtimechange", updateBattery);

        detach = () => {
          battery.removeEventListener("levelchange", updateBattery);
          battery.removeEventListener("chargingchange", updateBattery);
          battery.removeEventListener("chargingtimechange", updateBattery);
          battery.removeEventListener("dischargingtimechange", updateBattery);
        };
      } catch {
        // Battery API not supported
      }
    };

    initBattery();

    return () => {
      disposed = true;
      detach?.();
    };
  }, []);

  // Listen for Volume Changes
  useEffect(() => {
    const unlisten = listen<{ volume: number; is_muted: boolean }>("volume-change", (event) => {
      setVolume(event.payload.volume);
      setIsMuted(event.payload.is_muted);
    });
    return () => { unlisten.then(fn => fn()); };
  }, []);

  // Wi-Fi has three states (off, on, connected) and the radio state can't tell them apart.
  // Returns false so startup can retry.
  const refreshWifiStatus = useCallback(async (): Promise<boolean> => {
    invoke<{ present: boolean; connected: boolean; name: string }>("get_lan_status").then(setLanStatus).catch(() => {});
    try {
      setWifiStatus(await invoke<WifiStatus>("get_wifi_status"));
      return true;
    } catch {
      return false;
    }
  }, []);

  // Seed the Wi-Fi pill. The first call can fail while the WLAN service is starting, so retry.
  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const initializeWifiStatus = async (attempt: number) => {
      const loaded = await refreshWifiStatus();
      if (!loaded && !cancelled && attempt < 3) {
        retryTimer = setTimeout(() => void initializeWifiStatus(attempt + 1), (attempt + 1) * 1000);
      }
    };
    void initializeWifiStatus(0);
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [refreshWifiStatus]);

  // Keep Wi-Fi fresh while the command center is open (keyboard toggle, Windows quick settings).
  useEffect(() => {
    if (kiroMode !== 'command-center') return;
    void refreshWifiStatus();
    const interval = setVisibleInterval(() => void refreshWifiStatus(), 5000);
    return () => clearInterval(interval);
  }, [kiroMode, refreshWifiStatus]);

  // Load bluetooth/volume/brightness state on mount
  useEffect(() => {
    invoke<boolean>("get_bluetooth_state").then(setBluetoothEnabled).catch(() => { });
    invoke<boolean>("get_battery_saver_state").then(setBatterySaverEnabled).catch(() => { });
    invoke<boolean>("has_battery").then((present) => {
      setHasBattery(present);
      localStorage.setItem("kiro-has-battery", String(present));
    }).catch(() => { });
    invoke<{ volume: number; is_muted: boolean }>("get_volume_state")
      .then((state) => { setVolume(state.volume); setIsMuted(state.is_muted); })
      .catch(() => { });
    invoke<number>("get_brightness").then(setCurrentBrightness).catch(() => { });

    const interval = setVisibleInterval(() => {
      if (localStorage.getItem("kiro-has-battery") !== "false") {
        invoke<boolean>("get_battery_saver_state").then(setBatterySaverEnabled).catch(() => { });
      }
    }, 15000);
    return () => clearInterval(interval);
  }, []);

  // Re-read the live values whenever the panel opens. The mount-time fetch can
  // race the backend's own first poll and leave the slider showing its default
  // (50%) until something actually changes the level, and an external change
  // (monitor buttons) never emits an event. Reading the cached values on open
  // keeps the panel honest without polling.
  useEffect(() => {
    if (!isExpanded) return;
    invoke<number>("get_brightness").then(setCurrentBrightness).catch(() => { });
    invoke<{ volume: number; is_muted: boolean }>("get_volume_state")
      .then((state) => { setVolume(state.volume); setIsMuted(state.is_muted); })
      .catch(() => { });
  }, [isExpanded]);

  useEffect(() => {
    interface SystemMetrics {
      cpu: number;
      ram: number;
      disk_free_gb: number;
      net_up: number;
      net_down: number;
      uptime_secs: number;
    }

    // The CPU/RAM/disk/network widgets only exist while the notch is open, so
    // an idle notch does not need a metrics IPC every three seconds. Poll only
    // while hovered and take one fresh sample on open so the first frame is
    // never stale.
    if (!isHovered) return;

    const fetchMetrics = () => {
      invoke<SystemMetrics>("get_system_metrics").then((m) => {
        setCpuUsage(m.cpu);
        setRamUsage(m.ram);
        setDiskSpace(m.disk_free_gb);
        setNetUpSpeed(m.net_up);
        setNetDownSpeed(m.net_down);
        setUptimeSecs(m.uptime_secs);
      }).catch((e) => console.warn("metrics:", e));
    };
    fetchMetrics();
    const interval = setVisibleInterval(fetchMetrics, 3000);
    return () => clearInterval(interval);
  }, [isHovered]);

  // Listen for brightness changes
  useEffect(() => {
    const unlisten = listen<{ brightness: number }>("brightness-change", (event) => {
      setCurrentBrightness(event.payload.brightness);
    });
    return () => { unlisten.then(fn => fn()); };
  }, []);

  const [mediaSessions, setMediaSessions] = useState<MediaSession[]>([]);
  useEffect(() => {
    const unlisten = listen<typeof mediaSessions>("media-sessions", (event) => setMediaSessions(event.payload ?? []));
    return () => { unlisten.then(fn => fn()); };
  }, []);

  useEffect(() => {
    let clear: ReturnType<typeof setTimeout> | undefined;
    const unlisten = listen<AgentActivity | null>("agent-activity", (event) => {
      clearTimeout(clear);
      const next = event.payload;
      const key = next ? `${next.state}:${next.ask?.id ?? ""}` : "";
      if (windowLabelRef.current === 'main' && next && key !== lastAgentKey.current && (next.state === 'needs_input' || next.state === 'done' || next.state === 'error')) {
        playAgentSound(next.state);
      }
      lastAgentKey.current = key;
      setAgentActivity((prev) => (next && prev?.ask && !next.ask && next.cancelled !== prev.ask.id && (next.state === 'working' || next.state === 'tool') ? prev : next));
      if (next && next.state === "done") clear = setTimeout(() => setAgentActivity(null), 8000);
    });
    return () => {
      clearTimeout(clear);
      unlisten.then((fn) => fn());
    };
  }, []);

  // Native Windows Media Controls - Listen for updates from background worker
  useEffect(() => {
    let alive = true;
    let gotLive = false;
    const applyMedia = (info: MediaInfo | null | undefined) => {
      if (!alive || !info) return;
      const prev = mediaInfoRef.current;
      const prevArt = prev.artwork?.[0];
      const nextArt = info.artwork?.[0];
      const artChanged = prevArt !== nextArt;

      if (
        prev.title === info.title &&
        prev.artist === info.artist &&
        prev.is_playing === info.is_playing &&
        prev.has_media === info.has_media &&
        !artChanged &&
        prev.position_ms === info.position_ms &&
        prev.duration_ms === info.duration_ms
      ) {
        return;
      }

      const sameTrack = prev.title === info.title && prev.artist === info.artist;
      const nextInfo =
        info.artwork && info.artwork.length > 0
          ? info
          : { ...info, artwork: sameTrack ? prev.artwork : [] };
      mediaInfoRef.current = nextInfo;
      setMediaInfo(nextInfo);
      setIsPlaying(info.is_playing);

      if (info.artwork && info.artwork.length > 0) {
        const newArt = info.artwork[0];
        if (prevArt !== newArt) {
          setAlbumArtUrl(newArt);
          setAlbumArtKey(k => k + 1);
        }
      } else if (prev.title !== info.title || prev.artist !== info.artist) {
        setAlbumArtUrl(null);
      }
    };
    const unlisten = listen<MediaInfo>("media-update", (event) => {
      gotLive = true;
      applyMedia(event.payload);
    });
    invoke<MediaInfo | null>("get_media_info")
      .then((m) => { if (!gotLive) applyMedia(m); })
      .catch(() => { });

    return () => {
      alive = false;
      unlisten.then(fn => fn());
    };
  }, []);

  // Media controls via Tauri commands
  /* Unused saveAndBroadcast removed to fix TS build error */
  const togglePlayPause = useCallback(async () => {
    const before = mediaInfoRef.current.is_playing;
    try {
      await invoke("media_play_pause");
      if (mediaInfoRef.current.is_playing === before) {
        setIsPlaying(!before);
      }
    } catch (e) {
      console.error("Failed to toggle play/pause:", e);
    }
  }, []);


  const skipNext = useCallback(async () => {
    try {
      await invoke("media_next");
    } catch (e) {
      console.error("Failed to skip next:", e);
    }
  }, []);

  const skipPrevious = useCallback(async () => {
    try {
      await invoke("media_previous");
    } catch (e) {
      console.error("Failed to skip previous:", e);
    }
  }, []);

  // Slide-push animation for prev/next buttons
  const prevFront = useAnimation();
  const prevBack = useAnimation();
  const nextFront = useAnimation();
  const nextBack = useAnimation();

  const animatePrev = useCallback(async () => {
    prevFront.set({ x: 0 });
    prevBack.set({ x: 30 });
    prevFront.start({ x: -30, transition: { duration: 0.18, ease: [0.4, 0, 0.2, 1] } });
    await prevBack.start({ x: 0, transition: { duration: 0.18, ease: [0.4, 0, 0.2, 1] } });
    skipPrevious();
  }, [skipPrevious, prevFront, prevBack]);

  const animateNext = useCallback(async () => {
    nextFront.set({ x: 0 });
    nextBack.set({ x: -30 });
    nextFront.start({ x: 30, transition: { duration: 0.18, ease: [0.4, 0, 0.2, 1] } });
    await nextBack.start({ x: 0, transition: { duration: 0.18, ease: [0.4, 0, 0.2, 1] } });
    skipNext();
  }, [skipNext, nextFront, nextBack]);

  const sendVolume = useTrailingThrottle((newVol: number) => {
    invoke("set_volume", { volume: newVol }).catch(() => {});
  }, 50);

  const handleVolumeChange = useCallback((newVol: number) => {
    setVolume(newVol);
    // set_volume unmutes for any non-zero level.
    setIsMuted(newVol === 0);
    sendVolume(newVol);
  }, [sendVolume]);


  // Open WiFi settings
  const openWifiSettings = useCallback(async () => {
    try {
      await invoke("open_wifi_settings");
    } catch (e) {
      console.error("Failed to open WiFi settings:", e);
    }
  }, []);

  // WiFi toggle
  const toggleWifi = useCallback(async () => {
    const previous = wifiStatus;
    const newState = !(previous?.enabled ?? false);
    setWifiStatus({ enabled: newState, connected: newState ? (previous?.connected ?? false) : false });
    try {
      await invoke("set_wifi_state", { enabled: newState });
      // The radio and association take a moment to settle.
      setTimeout(() => void refreshWifiStatus(), 800);
    } catch (e) {
      setWifiStatus(previous);
      console.error("Failed to toggle WiFi:", e);
    }
  }, [wifiStatus, refreshWifiStatus]);

  // Bluetooth toggle
  const toggleBluetooth = useCallback(async () => {
    const newState = !bluetoothEnabled;
    setBluetoothEnabled(newState);
    try {
      await invoke("set_bluetooth_state", { enabled: newState });
    } catch (e) {
      setBluetoothEnabled(!newState);
      console.error("Failed to toggle Bluetooth:", e);
    }
  }, [bluetoothEnabled]);

  // Battery Saver - toggles Windows' power saving directly instead of opening
  // the Settings page (the old button just deep-linked to ms-settings).
  const toggleBatterySaver = useCallback(async () => {
    const next = !batterySaverEnabled;
    setBatterySaverEnabled(next); // optimistic, the command takes a moment
    try {
      const actual = await invoke<boolean>("set_battery_saver", { enabled: next });
      setBatterySaverEnabled(!!actual);
    } catch (e) {
      setBatterySaverEnabled(!next);
      console.error("Failed to toggle Battery Saver:", e);
    }
  }, [batterySaverEnabled]);


  // Brightness change with throttling
  const sendBrightness = useTrailingThrottle((newVal: number) => {
    invoke("set_brightness", { brightness: newVal }).catch(() => {});
  }, 50);

  const handleBrightnessChange = useCallback((newVal: number) => {
    setCurrentBrightness(newVal);
    sendBrightness(newVal);
  }, [sendBrightness]);

  const openSettingsWindow = useCallback(async () => {
    try {
      await invoke("open_settings_window");
    } catch (e) {
      console.error("Failed to open settings window:", e);
    }
  }, []);

  const openStoreWindow = useCallback(async () => {
    let off: (() => void) | null = null;
    let timer: number | undefined;
    try {
      let sent = false;
      off = await listen("settings-ready", () => {
        if (sent) return;
        sent = true;
        void emit("settings-navigate", "store");
        off?.();
        off = null;
      });
      await invoke("open_settings_window");
      void emit("settings-navigate", "store");
      timer = window.setTimeout(() => {
        off?.();
        off = null;
      }, 4000);
    } catch (e) {
      if (timer) window.clearTimeout(timer);
      off?.();
      console.error("Failed to open store window:", e);
    }
  }, []);

  const handleWifiRightClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (settingsLegacyMode) openWifiSettings();
    else setCcView('wifi');
  }, [openWifiSettings, settingsLegacyMode]);

  const toggleDockModeSetting = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextMode = dockMode === "fixed" ? "smart" : dockMode === "smart" ? "peek" : "fixed";
    setDockMode(nextMode);
    localStorage.setItem("kiro-dock-mode", nextMode);
    invoke("save_setting", { key: "kiro-dock-mode", value: nextMode }).catch(console.error);
    try {
      await invoke("change_dock_mode", { mode: nextMode });
    } catch (err) {
      console.error("Failed to change dock mode:", err);
    }
  }, [dockMode]);

  const toggleNotchModeSetting = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextMode = notchMode === "fixed" ? "smart" : notchMode === "smart" ? "peek" : "fixed";
    setNotchMode(nextMode);
    // Persist the global mode like the dock tile does. The per-monitor setter
    // alone was ignored on single-monitor setups (resolve_mode_for_label reads
    // only the global key there), so the settings-changed refresh reverted the
    // tile to the old mode right after the click.
    localStorage.setItem("kiro-notch-mode", nextMode);
    try {
      await invoke("save_setting", { key: "kiro-notch-mode", value: nextMode });
      await invoke("set_notch_mode_for_window", { mode: nextMode });
      await invoke("change_notch_mode", { mode: nextMode });
    } catch (err) {
      console.error("Failed to change notch mode:", err);
    }
  }, [notchMode]);

  const handleBluetoothRightClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (settingsLegacyMode) invoke("open_bluetooth_settings");
    else setCcView('bluetooth');
  }, [settingsLegacyMode]);



  const toggleCalendarMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    // Clicking the clock while the assistant is open would replace the whole
    // conversation with the calendar; the panel has its own close button.
    if (aiOpen) return;
    if (isTimerFinished) {
      resetTimer();
      return;
    }
    // The date opens the calendar for browsing, not the stopwatch panel.
    rememberClockPanel(false);
    setClockColumnPeek(false);
    clearClockReturn();

    setKiroMode(prev => {
      if (prev === 'calendar') {
        // Return to music mode if media is present and playing and music mode is enabled, otherwise status
        return (settingsMusicModeEnabled && mediaInfo.has_media && isPlaying) ? 'music' : 'status';
      }
      return 'calendar';
    });
  };

  const toggleClockSeconds = (e: React.MouseEvent) => {
    // While a countdown owns the clock, a click keeps its old meaning: open the
    // panel so the timer can be managed.
    if (isCompactTimerVisible || isTimerFinished) {
      toggleControlCenter(e);
      return;
    }
    e.stopPropagation();
    const next = !clockSeconds;
    setClockSeconds(next);
    localStorage.setItem("kiro-clock-seconds", String(next));
    invoke("save_setting", { key: "kiro-clock-seconds", value: String(next) }).catch(() => {});
    if (next) {
      // A click asks for a precise time, so bring the clock column along: that
      // is where the stopwatch lives, and both readouts then appear together.
      // The assistant panel keeps the notch; it must not be replaced underneath.
      rememberClockPanel(true);
      if (aiOpen) return;
      setClockColumnPeek(true);
      requestClockTab(settingsStopwatchEnabled || !settingsTimerEnabled ? "stopwatch" : "timer");
      if (kiroMode !== "calendar") {
        rememberClockReturn(kiroMode);
        setKiroMode("calendar");
      }
      return;
    }
    // Turning the seconds off should also take away the panel they brought in,
    // but only if this click is what opened it.
    // Read the origin before closing the panel: closing it drops the memory.
    const back = clockColumnPeek ? readClockReturn() : null;
    rememberClockPanel(false);
    if (clockColumnPeek) {
      setClockColumnPeek(false);
      clearClockReturn();
      if (kiroMode === "calendar" && back) setKiroMode(back);
    }
  };

  const toggleControlCenter = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (isTimerFinished) {
      resetTimer();
      return;
    }
    if (kiroMode === 'tour' || kiroMode === 'whats-new') return;
    const modes = availableNotchModes();
    if (!modes.includes('command-center')) {
      cycleNotchMode(e);
      return;
    }
    // Click opens the control center, clicking the clock again closes it and
    // falls back to whatever the notch was showing before.
    rememberClockPanel(false);
    if (kiroMode === 'command-center') {
      const home = settingsMusicModeEnabled && mediaInfo.has_media && isPlaying ? 'music' : 'status';
      setKiroMode(modes.includes(home) ? home : modes[0]);
    } else {
      setKiroMode('command-center');
    }
  };

  // Status widgets (weather, battery, CPU, ...) are a shortcut to the status
  // panel; the panel order setting only controls scroll order.
  const openStatusPanel = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isTimerFinished) {
      resetTimer();
      return;
    }
    if (kiroMode === 'tour' || kiroMode === 'whats-new') return;
    if (availableNotchModes().includes('status')) {
      rememberClockPanel(false);
      setKiroMode('status');
    }
  };

  const cycleNotchMode = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (isTimerFinished) {
      resetTimer();
      return;
    }
    if (kiroMode === 'tour' || kiroMode === 'whats-new') return;
    // Switching the panel ends the clock panel request: it was asked for as the
    // stopwatch, not as a new default view.
    rememberClockPanel(false);
    // Clicking the clock opens the quick-settings panel (Wi-Fi, Bluetooth,
    // volume, brightness). Scrolling still cycles through every panel.
    const allModes = availableNotchModes();
    if (kiroMode === 'agent') { if (allModes[0]) setKiroMode(allModes[0]); return; }
    if (allModes.includes('command-center')) {
      setMusicPinned(false);
      setKiroMode('command-center');
      return;
    }
    const modes = allModes;
    const index = modes.indexOf(kiroMode);
    if (index === -1 || modes.length < 2) return;
    const next = modes[(index + 1) % modes.length];
    manualMusicRef.current = next === 'music';
    if (next !== 'music') setMusicPinned(false);
    setKiroMode(next);
  };

  const conditionLabel = (condition: string) => {
    const key = `weather.condition.${condition.toLowerCase().replace(/ /g, "")}`;
    const label = t(key);
    return label === key ? condition : label;
  };

  const handleVolumeWheel = (e: React.WheelEvent) => {
    if (!settingsScrollVolume) return;
    e.stopPropagation();
    const change = e.deltaY < 0 ? 0.02 : -0.02;
    handleVolumeChange(Math.min(1, Math.max(0, Math.round((displayVolume + change) * 100) / 100)));
  };

  const handleBrightnessWheel = (e: React.WheelEvent) => {
    if (!settingsScrollVolume) return;
    e.stopPropagation();
    handleBrightnessChange(Math.min(100, Math.max(0, Math.round(currentBrightness + (e.deltaY < 0 ? 2 : -2)))));
  };

  const tip = (text: string | undefined) =>
    settingsLegacyMode
      ? { "data-tooltip": text }
      : { onMouseEnter: () => setWidgetTip(text ?? null), onMouseLeave: () => setWidgetTip(null) };

  // Render a status widget by ID
  const renderStatusWidget = (id: string) => {
    switch (id) {
      case "weather":
        if (!settingsWeatherEnabled || temperature === null) return null;
        return (
          <div className="passive-feature" key="weather" {...tip(cityName ? `${conditionLabel(weatherCondition)} — ${cityName}` : conditionLabel(weatherCondition))}>
            <WeatherIcon size={12} strokeWidth={2.2} />
            <span className="label">{temperature}°{tempUnit === "fahrenheit" ? "F" : "C"}</span>
          </div>
        );
      case "aqi": {
        // A pure read-out: the dot is the level colour and the number is the
        // European AQI, so the chip stays as short as the CPU one.
        if (!airQuality.level || airQuality.aqi === null) return null;
        const level = airQuality.level;
        const levelLabel = t(`aqi.level.${level}`);
        const pm = airQuality.pm25 !== null ? ` · PM2.5 ${Math.round(airQuality.pm25)}` : "";
        return (
          <div
            className="passive-feature"
            key="aqi"
            {...tip(`${t("widgets.aqi.tip")} — ${airQuality.aqi} · ${levelLabel}${pm}`)}
          >
            <span
              className="aqi-dot"
              style={{ background: AQI_COLORS[level], color: AQI_COLORS[level] }}
            />
            <span className="label">{airQuality.aqi}</span>
          </div>
        );
      }
      case "battery":
        if (!hasBattery) return null;
        return (
          <div
            className={`passive-feature${batterySaverEnabled ? " saver-on" : ""}`}
            key="battery"
            role="button"
            style={{ cursor: "pointer" }}
            onClick={(e) => { e.stopPropagation(); void toggleBatterySaver(); }}
            {...tip(batteryTooltip(isCharging, batteryLevel, batterySecondsLeft))}
          >
            <BatteryIcon charging={isCharging} level={batteryLevel} threshold={lowBatteryThreshold} />
            <span className="label">{batteryLevel}%</span>
          </div>
        );
      case "cpu":
        return (
          <div className="passive-feature" key="cpu" {...tip(t("widgets.cpu.tip"))}>
            <Cpu size={12} strokeWidth={2} />
            <span className="label">{cpuUsage}%</span>
          </div>
        );
      case "ram":
        return (
          <div className="passive-feature" key="ram" {...tip(t("widgets.ram.tip"))}>
            <MemoryStick size={12} strokeWidth={2} />
            <span className="label">{Math.round(ramUsage)}%</span>
          </div>
        );
      case "disk":
        return (
          <div className="passive-feature" key="disk" {...tip(t("widgets.disk.tip"))}>
            <HardDrive size={12} strokeWidth={2} />
            <span className="label">{diskSpace}GB</span>
          </div>
        );
      case "net":
        return (
          <div className="passive-feature" key="net" {...tip(t("widgets.net.tip"))}>
            <ArrowUpDown size={12} strokeWidth={2} />
            <span className="label">↑{formatBytes(netUpSpeed)} ↓{formatBytes(netDownSpeed)}</span>
          </div>
        );
      case "prayer": {
        if (!prayer.next || !prayer.times) return null;
        const fmt = (d: Date) =>
          d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
        const all = PRAYER_KEYS.map((k) => `${t(`prayer.${k}`)} ${fmt(prayer.times![k])}`).join(" · ");
        return (
          <div className="passive-feature" key="prayer" {...tip(all)}>
            <Landmark size={12} strokeWidth={2} />
            <span className="label">{t(`prayer.${prayer.next.key}`)} {fmt(prayer.next.at)}</span>
          </div>
        );
      }
      case "uptime":
        return (
          <div className="passive-feature" key="uptime" {...tip(t("widgets.uptime.tip"))}>
            <Timer size={12} strokeWidth={2} />
            <span className="label">{formatUptime(uptimeSecs)}</span>
          </div>
        );
      default:
        return null;
    }
  };

  /**
   * Uptime reads best as the two units that matter: "3d 4h" once it is old
   * enough for days to exist, "4h 20m" before that, and "20m" for the first
   * hour. Never "0d" or a bare "0h" next to something larger. The unit letters
   * come from the locale, so Turkish shows "3g 4s" / "4s 20dk".
   */
  const formatUptime = (totalSecs: number) => {
    if (!Number.isFinite(totalSecs) || totalSecs < 0) return "—";
    const mins = Math.floor(totalSecs / 60);
    const hours = Math.floor(mins / 60);
    const days = Math.floor(hours / 24);
    if (days > 0) return t("widgets.uptime.days", { d: days, h: hours % 24 });
    if (hours > 0) return t("widgets.uptime.hours", { h: hours, m: mins % 60 });
    return t("widgets.uptime.minutes", { m: mins });
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}K`;
    return `${(bytes / (1024 * 1024)).toFixed(1)}M`;
  };

  const collapseAfterShelfDrag = () => {
    setIsHovered(false);
    setIsNotchHovered(false);
    setKiroMode(mediaInfo.has_media && isPlaying && settingsMusicCompactNotch ? 'music' : 'status');
  };
  /**
   * A built snowman stands on top of the snow, which on the notch means just
   * above the pill — outside its box but still inside it in the DOM. Hovering
   * it therefore used to count as hovering the notch, which expanded the pill,
   * which moved the ridge and dragged the snowman out from under the pointer.
   * Clicks landed on the notch instead of the snowman.
   *
   * So a pointer that is over the snowman is not treated as "on the notch".
   */
  const pointerOnSnowman = (event: { clientX: number; clientY: number }) => {
    const els = kiroRef.current?.querySelectorAll<HTMLElement>(
      '.season-snowman[data-live="1"], .season-crab[data-live="1"]'
    );
    if (!els || els.length === 0) return false;
    const pad = 4;
    for (const el of Array.from(els)) {
      const r = el.getBoundingClientRect();
      if (
        event.clientX >= r.left - pad &&
        event.clientX <= r.right + pad &&
        event.clientY >= r.top - pad &&
        event.clientY <= r.bottom + pad
      ) {
        return true;
      }
    }
    return false;
  };

  const shelfDrag = useRef({ active: false, until: 0 });
  const shelfCollapseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Keep the shelf open while the user is actively working on it (an open
  // converter, the compress options, a running conversion). Unsaved results do
  // NOT hold it open for ever: a permanently expanded notch sits on top of the
  // dock and swallows its clicks, which reads as "the dock stopped responding".
  // The unsaved files are still on the shelf, so hovering the notch shows the
  // save bar again.
  const shelfHardHold = () =>
    shelf.converting || !!shelf.convertSession || shelf.compressOpen;
  // Absolute cap: an expanded notch that the pointer has left must never stay
  // open indefinitely, whatever state the panels are in.
  const expandedSinceRef = useRef(0);
  const SHELF_OPEN_CAP_MS = 180_000;
  const shelfHoldsOpen = () => {
    if (!shelfHardHold()) return shelfDrag.current.active || Date.now() < shelfDrag.current.until;
    // Hard hold, but bounded: after the cap the notch folds away and the next
    // hover brings the same panel back.
    const now = Date.now();
    if (!expandedSinceRef.current) expandedSinceRef.current = now;
    if (now - expandedSinceRef.current > SHELF_OPEN_CAP_MS) {
      expandedSinceRef.current = 0;
      return false;
    }
    return true;
  };
  const deferShelfCollapse = () => {
    clearTimeout(shelfCollapseTimer.current);
    const deadline = shelfDrag.current.until;
    const tryCollapse = async () => {
      if (shelfDrag.current.active) return;
      const now = Date.now();
      if (now < deadline) {
        shelfCollapseTimer.current = setTimeout(tryCollapse, deadline - now);
        return;
      }
      if (shelfHardHold()) {
        if (!expandedSinceRef.current) expandedSinceRef.current = now;
        if (now - expandedSinceRef.current < SHELF_OPEN_CAP_MS) {
          // Still working: check again shortly instead of leaving the notch
          // expanded for ever.
          shelfCollapseTimer.current = setTimeout(tryCollapse, 5000);
          return;
        }
        expandedSinceRef.current = 0;
      }
      const over = await invoke<boolean>('pointer_over_notch').catch(() => false);
      if (!over) collapseAfterShelfDrag();
    };
    shelfCollapseTimer.current = setTimeout(tryCollapse, 0);
  };
  const shelf = useShelf(windowLabel, isNotchWindow && !settingsLegacyMode && panelShelf, settingsShelfPersist, {
    onDragEnter: () => {
      setIsHovered(true);
      setIsNotchHovered(true);
      if (panelControlCenter) {
        setKiroMode('command-center');
        setCcView('main');
        setShelfPinned(true);
        setCcPage(CC_PAGE_SHELF);
      } else {
        setKiroMode('shelf');
      }
    },
    onDragLeave: collapseAfterShelfDrag,
    onDrop: () => {
      if (panelControlCenter) {
        setKiroMode('command-center');
        setCcView('main');
        setShelfPinned(true);
        setCcPage(CC_PAGE_SHELF);
      } else {
        setKiroMode('shelf');
      }
    },
  });

  // Keep shelfHeld reactive without touching `shelf` before its declaration.
  useEffect(() => {
    setShelfActivityHeld(
      shelf.dropActive ||
        shelf.converting ||
        !!shelf.convertSession ||
        shelf.compressOpen ||
        shelfDrag.current.active
    );
  }, [shelf.dropActive, shelf.converting, shelf.convertSession, shelf.compressOpen]);

  // Sync Kiro Atmosfer auto-play with Pomodoro focus (Lifetime only).
  useEffect(() => {
    if (localStorage.getItem(ATMOSFER_AUTO_POMO_KEY) !== "true") return;
    if (!entitlementHasLifetime(getEntitlements())) return;
    if (pomo.running && pomo.phase === "focus") {
      soundscapeEngine.start();
    } else {
      soundscapeEngine.stopAll();
    }
  }, [pomo.running, pomo.phase]);

  // Hovering away used to always reopen the quick settings panel, so an item
  // dropped on the shelf looked like it had vanished: the shelf was still one
  // wheel notch away, but nothing pointed at it. Reopen the shelf instead when
  // that was the last panel on screen and it still holds something.
  useEffect(() => {
    if (kiroMode === 'shelf' && shelf.items.length === 0 && !shelf.convertSession) wasShelfRef.current = false;
  }, [kiroMode, shelf.items.length, shelf.convertSession]);

  useEffect(() => {
    if ((kiroMode === 'command-center' && !panelControlCenter) || (kiroMode === 'shelf' && !panelShelf)) {
      setKiroMode('status');
    }
  }, [kiroMode, panelControlCenter, panelShelf]);

  useEffect(() => {
    if (kiroMode === 'agent' && !agentActivity) setKiroMode('status');
  }, [kiroMode, agentActivity]);

  useEffect(() => {
    if (!isNotchWindow) return;
    let alive = true;
    const unlisten = listen<{ id: number; app: string; title: string; body: string }>(
      "notch-notification",
      (event) => {
        if (!alive || !notchNotifsEnabled) return;
        setActiveNotif(event.payload);
        if (notchMode === "peek") triggerEventPeek(4800);
        if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
        notifTimerRef.current = setTimeout(() => {
          setActiveNotif(null);
        }, 4500);
      }
    );
    return () => {
      alive = false;
      unlisten.then((fn) => fn());
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    };
  }, [isNotchWindow, notchNotifsEnabled, notchMode, triggerEventPeek]);

  // Music mode shows any time we have media info (playing or paused) and music mode setting is enabled
  const isMusicMode = mediaInfo.has_media && kiroMode === 'music' && settingsMusicModeEnabled;

  // Second clock beside the time
  const showDualClock = settingsDualClockEnabled && !settingsLegacyMode && dualTime !== "";
  const dualClockSize = useMemo(
    () => (showDualClock ? measureDualClock(time, dualClockLabel, dualTime, dualDayShift) : null),
    [showDualClock, time, dualClockLabel, dualTime, dualDayShift]
  );
  const dualClockExtra = dualClockSize?.extra ?? 0;
  const dualClockTooltip = useMemo(
    () => (showDualClock ? [dualClockLabel, zoneOffsetLabel(dualClockZone), zoneDifferenceLabel(dualClockZone)].filter(Boolean).join(" · ") : ""),
    // dualTime changes every minute, which picks up DST changes in either zone.
    [showDualClock, dualClockLabel, dualClockZone, dualTime]
  );

  // Calculate width dynamically based on enabled features
  const agentNeedsYou = !!agentActivity && isNotchWindow;
  const agentWings = !!agentActivity && isNotchWindow && !isHovered && (kiroMode === 'status' || isMusicMode);

  // The AI and Pomodoro/Breath hub only own the notch while they are actually on screen.
  const aiVisible = aiOpen && isExpanded && isHovered && !isHidden && kiroMode === 'command-center';
  const wellbeingVisible = wellbeingOpen && isExpanded && (isHovered || (wellbeingTab === "breath" && breathPinned)) && !isHidden && kiroMode === 'command-center';
  const pomoAlertVisible = !!pomoAlert && isExpanded && !isHidden && !aiVisible && !wellbeingVisible && kiroMode !== 'tour' && kiroMode !== 'whats-new' && kiroMode !== 'shelf' && kiroMode !== 'calendar';
  const waterReminderVisible = waterReminder && !pomoAlertVisible && isExpanded && !isHidden && !aiVisible && !wellbeingVisible && kiroMode !== 'tour' && kiroMode !== 'whats-new' && kiroMode !== 'shelf' && kiroMode !== 'calendar';

  // Sync desktop widgets state & Keep Awake state from backend.
  useEffect(() => {
    let alive = true;
    let gotLive = false;
    invoke<DesktopWidgetsState>("desktop_widgets_list")
      .then((s) => { if (alive && !gotLive && s) setDesktopWidgets(s); })
      .catch(() => {});
    invoke<boolean>("get_keep_awake")
      .then((on) => {
        if (!alive) return;
        setKeepAwake(!!on);
        setKeepAwakeStage(on ? 1 : 0);
      })
      .catch(() => {});
    const unlisten = listen<DesktopWidgetsState>("desktop-widgets-changed", (e) => {
      if (!alive) return;
      gotLive = true;
      if (e.payload) setDesktopWidgets(e.payload);
    });
    return () => {
      alive = false;
      unlisten.then((f) => f());
    };
  }, []);

  // Auto-clear power confirmation when leaving page 2 or after 4s.
  useEffect(() => {
    if (!powerConfirm) return;
    if (!isHovered || kiroMode !== "command-center" || ccPage !== CC_PAGE_SYSTEM) {
      setPowerConfirm(null);
      return;
    }
    const id = window.setTimeout(() => setPowerConfirm(null), 4000);
    return () => window.clearTimeout(id);
  }, [powerConfirm, isHovered, kiroMode, ccPage]);

  // Keep Awake (Caffeine) optional auto-off timer.
  useEffect(() => {
    if (!keepAwake || !keepAwakeUntil) return;
    const ms = keepAwakeUntil - Date.now();
    if (ms <= 0) {
      setKeepAwake(false);
      setKeepAwakeUntil(null);
      setKeepAwakeStage(0);
      invoke("set_keep_awake", { enabled: false }).catch(() => {});
      return;
    }
    const id = window.setTimeout(() => {
      setKeepAwake(false);
      setKeepAwakeUntil(null);
      setKeepAwakeStage(0);
      invoke("set_keep_awake", { enabled: false }).catch(() => {});
    }, ms);
    return () => window.clearTimeout(id);
  }, [keepAwake, keepAwakeUntil]);

  const toggleKeepAwake = useCallback(() => {
    const next = !keepAwake;
    setKeepAwake(next);
    setKeepAwakeUntil(null);
    setKeepAwakeStage(next ? 1 : 0);
    invoke("set_keep_awake", { enabled: next }).catch(() => {});
  }, [keepAwake]);

  const cycleKeepAwakeTimer = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const nextStage = ((keepAwakeStage + 1) % 5) as 0 | 1 | 2 | 3 | 4;
    setKeepAwakeStage(nextStage);
    if (nextStage === 0) {
      setKeepAwake(false);
      setKeepAwakeUntil(null);
      invoke("set_keep_awake", { enabled: false }).catch(() => {});
      return;
    }
    const mins = nextStage === 1 ? 0 : nextStage === 2 ? 30 : nextStage === 3 ? 60 : 120;
    setKeepAwake(true);
    setKeepAwakeUntil(mins > 0 ? Date.now() + mins * 60_000 : null);
    invoke("set_keep_awake", { enabled: true }).catch(() => {});
  }, [keepAwakeStage]);

  const keepAwakeBadgeLabel = keepAwakeStage === 2 ? "30d" : keepAwakeStage === 3 ? "1s" : keepAwakeStage === 4 ? "2s" : keepAwake ? "∞" : "";

  const canShowMascotEyes =
    isNotchWindow &&
    notchEyesEnabled &&
    !isFullscreen &&
    !isHovered &&
    !isHidden &&
    !startupGreeting &&
    !activeNotif &&
    !showPowerPulse &&
    !showLowBatteryPulse &&
    !showUpdatePulse &&
    !pomoAlertVisible &&
    !waterReminderVisible &&
    !isCompactTimerVisible &&
    !isTimerFinished &&
    !(isMusicMode && isPlaying);

  const canShowMascotEyesRef = useRef(canShowMascotEyes);
  canShowMascotEyesRef.current = canShowMascotEyes;
  const isFullscreenRef = useRef(isFullscreen);
  isFullscreenRef.current = isFullscreen;
  const isNotchWindowRefEyes = useRef(isNotchWindow);
  isNotchWindowRefEyes.current = isNotchWindow;
  const triggerEventPeekRef = useRef(triggerEventPeek);
  triggerEventPeekRef.current = triggerEventPeek;
  const mascotEyeSeqRef = useRef(0);
  const mascotHideTimerRef = useRef<number | undefined>(undefined);

  // Immediately clear mascot eyes if user hovers, enters fullscreen, or a priority alert takes over.
  // Forced Settings previews survive isHidden/isMusicMode so users always see them.
  useEffect(() => {
    if (!mascotEyesPeek) return;
    if (mascotEyesPeek.forced) {
      if (isHovered || isFullscreen) setMascotEyesPeek(null);
      return;
    }
    if (!canShowMascotEyes) {
      setMascotEyesPeek(null);
    }
  }, [canShowMascotEyes, mascotEyesPeek, isHovered, isFullscreen]);

  // Always listen for Settings eye preview regardless of toggle/lowFx timing races.
  useEffect(() => {
    if (!isNotchWindow) return;
    let alive = true;
    const previewPromise = listen("kiro-preview-notch-eyes", () => {
      if (!alive || !isNotchWindowRefEyes.current || isFullscreenRef.current) return;
      const idx = mascotEyeSeqRef.current % MASCOT_EYE_VARIANTS.length;
      const variant = MASCOT_EYE_VARIANTS[idx];
      mascotEyeSeqRef.current += 1;
      triggerEventPeekRef.current(4200);
      setMascotEyesPeek({ id: Date.now(), variant, forced: true });
      window.clearTimeout(mascotHideTimerRef.current);
      mascotHideTimerRef.current = window.setTimeout(() => {
        if (alive) setMascotEyesPeek(null);
      }, 3600);
    });
    return () => {
      alive = false;
      window.clearTimeout(mascotHideTimerRef.current);
      previewPromise.then((f) => f());
    };
  }, [isNotchWindow]);

  // Periodically peek Kiro's animated mascot eyes inside the collapsed notch pill.
  useEffect(() => {
    if (!isNotchWindow || !notchEyesEnabled || !isExpanded || startupGreeting) return;
    let nextTimer: number | undefined;
    let alive = true;

    const triggerPeek = () => {
      if (!alive) return;
      if (canShowMascotEyesRef.current) {
        const idx = mascotEyeSeqRef.current % MASCOT_EYE_VARIANTS.length;
        const variant = MASCOT_EYE_VARIANTS[idx];
        mascotEyeSeqRef.current += 1;
        setMascotEyesPeek({ id: Date.now(), variant });
        window.clearTimeout(mascotHideTimerRef.current);
        mascotHideTimerRef.current = window.setTimeout(() => {
          if (alive) setMascotEyesPeek(null);
        }, 3600);
        // Next peek randomly between 55 and 95 seconds.
        const delay = 55_000 + Math.floor(Math.random() * 40_000);
        nextTimer = window.setTimeout(triggerPeek, delay);
      } else {
        // Temporarily blocked (hover/music/hidden) — retry soon instead of waiting minutes.
        nextTimer = window.setTimeout(triggerPeek, 15_000);
      }
    };

    // First peek after startup greeting settles so it never collides with the greeting.
    nextTimer = window.setTimeout(triggerPeek, 6_500);

    return () => {
      alive = false;
      window.clearTimeout(nextTimer);
    };
  }, [isNotchWindow, notchEyesEnabled, isExpanded, startupGreeting]);

  const toggleDesktopWidget = useCallback((id: DesktopWidgetId) => {
    invoke<DesktopWidgetsState>("desktop_widget_toggle", { id })
      .then((s) => { if (s) setDesktopWidgets(s); })
      .catch(() => {});
  }, []);

  const resetDesktopWidgetPos = useCallback((id: DesktopWidgetId) => {
    invoke<DesktopWidgetsState>("desktop_widget_reset_pos", { id })
      .then((s) => { if (s) setDesktopWidgets(s); })
      .catch(() => {});
  }, []);

  const closeAllDesktopWidgets = useCallback(() => {
    invoke<DesktopWidgetsState>("desktop_widgets_close_all")
      .then((s) => { if (s) setDesktopWidgets(s); })
      .catch(() => {});
  }, []);

  const renderDesktopWidgetIcon = (id: DesktopWidgetId) => {
    switch (id) {
      case "clock": return <Clock size={14} strokeWidth={1.85} />;
      case "weather": return <CloudSun size={14} strokeWidth={1.85} />;
      case "system": return <Cpu size={14} strokeWidth={1.85} />;
      case "media": return <Music size={14} strokeWidth={1.85} />;
      case "note": return <StickyNote size={14} strokeWidth={1.85} />;
      case "water": return <Droplet size={14} strokeWidth={1.85} />;
      case "calendar": return <CalendarDays size={14} strokeWidth={1.85} />;
      case "pomodoro": return <Timer size={14} strokeWidth={1.85} />;
      case "prayer": return <Landmark size={14} strokeWidth={1.85} />;
      case "mixer": return <SlidersHorizontal size={14} strokeWidth={1.85} />;
    }
  };

  const getDynamicWidth = () => {
    if (aiVisible) return 470;
    if (wellbeingVisible) return 420;
    if (pomoAlertVisible || waterReminderVisible) return 396;
    if (kiroMode === 'tour') return 380;
    if (kiroMode === 'whats-new') return 420;
    if (kiroMode === 'agent') return 340;
    if (kiroMode === 'shelf') {
      // Keep exact same dimensions as command-center so switching never jumps.
      const totalWidgets = statusWidgets.left.length + statusWidgets.right.length;
      return Math.max(390, Math.min(200 + totalWidgets * 65, 480)) + dualClockExtra;
    }
    if (isCalendarMode) return Math.max(calendarColumn && showClockColumn ? 480 : calendarColumn ? 310 : 270, 140 + dualClockExtra);
    if (kiroMode === 'command-center' && (isHovered || panelHeld)) {
      const totalWidgets = statusWidgets.left.length + statusWidgets.right.length;
      return Math.max(390, Math.min(200 + totalWidgets * 65, 480)) + dualClockExtra;
    }
    if (kiroMode === 'status' && isHovered) {
      const totalWidgets = statusWidgets.left.length + statusWidgets.right.length;
      return Math.min(200 + totalWidgets * 65, 460) + dualClockExtra;
    }
    if (isMusicMode && isHovered) return mediaLayout === 'compact' ? (lyricsOpen ? 364 : 300) : (lyricsOpen ? 372 : 340);
    if (activeNotif && !isHovered) return 356;
    if ((showPowerPulse || showLowBatteryPulse || showUpdatePulse) && !isHovered) return 200;

    let w = 140 + dualClockExtra + (agentWings ? (isMusicMode ? 24 : 34) : 0);
    // "17:19:42" needs a little more room than "17:19" in the collapsed pill.
    if (clockSeconds) w += 34;
    if (isPomoNotchBadge) w += 68;
    if (isMusicMode) {
      if (settingsVisualizerEnabled && isPlaying) w += 30;
      if (settingsAlbumArtEnabled) w += 30;

      if (isHovered) {
        w += 60;
      }
    }

    return w;
  };

  const getDynamicHeight = () => {
    if (!isExpanded || isHidden) {
      return isImpacted ? 28.9 : 44.2;
    }
    // The answer needs more room than the empty prompt: a 250 px panel cut the
    // reply after a few lines, which read as a truncated conversation. The
    // notch window is 420 px tall, so 320 still fits.
    if (aiVisible) return aiAnswer || aiError ? 320 : 250;
    if (wellbeingVisible) {
      if (wellbeingTab === "breath") return 316;
      if (wellbeingTab === "water") return 284;
      if (wellbeingTab === "soundscape") return 296;
      return 304;
    }
    if (pomoAlertVisible || waterReminderVisible) return 86;
    if (kiroMode === 'tour') return 210;
    if (kiroMode === 'whats-new') return 296;
    if (kiroMode === 'agent') return agentActivity?.ask ? 184 : agentActivity?.detail ? 160 : 130;
    if (kiroMode === 'shelf') {
      const tileRows = Math.ceil(ccResolved.tiles.length / 2);
      const tilesH = tileRows ? tileRows * 42 + (tileRows - 1) * 10 + 14 : 0;
      const buttonsH = ccResolved.buttons.length ? 44 : 0;
      const slidersH = ccResolved.sliders.length ? ccResolved.sliders.length * 22 + (ccResolved.sliders.length - 1) * 12 + 14 : 0;
      return Math.max(220, 46 + tilesH + buttonsH + slidersH);
    }
    if (kiroMode === 'calendar') return calendarColumn ? (caldav.connected ? 372 : 330) : 262;
    if (kiroMode === 'command-center') {
      if (!isHovered && !panelHeld) return 36;
      const tileRows = Math.ceil(ccResolved.tiles.length / 2);
      const tilesH = tileRows ? tileRows * 42 + (tileRows - 1) * 10 + 14 : 0;
      const buttonsH = ccResolved.buttons.length ? 44 : 0;
      const slidersH = ccResolved.sliders.length ? ccResolved.sliders.length * 22 + (ccResolved.sliders.length - 1) * 12 + 14 : 0;
      return Math.max(220, 46 + tilesH + buttonsH + slidersH);
    }
    if (kiroMode === 'status') return 36;
    if (isMusicMode && isHovered) {
      const hasProgressBar = (mediaInfo.duration_ms ?? 0) > 0;
      let h = mediaLayout === 'compact' ? (hasProgressBar ? 132 : 116) : 120;
      if (mediaLayout === 'compact') {
        if (compactVolumeExpanded) h += 36;
      }
      if (lyricsOpen) h += 104;
      return h;
    }
    return 36;
  };

  const isCalendarMode = kiroMode === 'calendar';
  // Calendar, command center and shelf are big, dense panels; glass styles thicken the fill for them
  const isPanelOpen = (isHovered || panelHeld) && (isCalendarMode || kiroMode === 'command-center' || kiroMode === 'shelf' || kiroMode === 'whats-new' || kiroMode === 'tour' || kiroMode === 'agent');

  // Album tints the whole notch, collapsed pill included. The expanded state
  // reads --kiro-bg-expanded and the muted/border vars live on :root, so all
  // of them have to be overridden or the panel loses the tint when hovered.
  const withAlpha = (color: string, alpha: number | string) => {
    const m = /^rgb\((.+)\)$/.exec(color.trim());
    return m ? `rgb(${m[1]} / ${alpha})` : color;
  };
  const musicTint =
    isMusicMode && settingsArtworkTheme && musicTheme.background
      ? ({
          "--kiro-bg": withAlpha(musicTheme.background, "var(--kiro-opacity, 0.8)"),
          "--kiro-bg-expanded": withAlpha(musicTheme.background, "var(--kiro-opacity-expanded, 0.92)"),
          "--kiro-text": musicTheme.text,
          "--kiro-text-muted": withAlpha(musicTheme.text, 0.65),
          "--kiro-border": withAlpha(musicTheme.text, 0.12),
          "--music-accent": musicTheme.accent,
        } as React.CSSProperties)
      : undefined;

  // Close compact media player expansions when notch is unhovered or mode changes
  useEffect(() => {
    if (mediaLayout === 'compact') {
      setCompactVolumeExpanded(false);
    }
  }, [isHovered, mediaLayout, kiroMode]);

  // While the AI panel is open, leaving the notch on purpose keeps it hovered
  // so the user can type. Once the panel closes because focus/pointer left
  // (outside click, clicking another window), that held-open state was never
  // released: the command center stayed stuck on screen with the pointer
  // elsewhere, swallowing clicks meant for the window underneath. onMouseLeave
  // is the reliable local signal that the pointer is really off the notch, so
  // collapse when it is false.
  const isNotchHoveredRef = useRef(false);
  isNotchHoveredRef.current = isNotchHovered;
  const aiWasOpenRef = useRef(false);
  useEffect(() => {
    if (aiOpen) {
      aiWasOpenRef.current = true;
      return;
    }
    if (!aiWasOpenRef.current) return;
    aiWasOpenRef.current = false;
    if (isNotchHoveredRef.current) return;
    setIsHovered(false);
    if (kiroMode === 'command-center' || kiroMode === 'calendar' || kiroMode === 'shelf') {
      rememberedModeRef.current = kiroMode;
    }
    setKiroMode(mediaInfo.has_media && isPlaying && settingsMusicCompactNotch ? 'music' : 'status');
  }, [aiOpen, kiroMode, mediaInfo.has_media, isPlaying, settingsMusicCompactNotch]);

  useEffect(() => {
    if (!musicPinned || isMusicMode) return;
    setMusicPinned(false);
    if (isNotchHoveredRef.current) return;
    setIsHovered(false);
    setKiroMode(mediaInfo.has_media && isPlaying && settingsMusicCompactNotch ? 'music' : 'status');
  }, [musicPinned, isMusicMode, mediaInfo.has_media, isPlaying, settingsMusicCompactNotch]);

  const openNotchOnHover = (e?: { clientX: number; clientY: number }) => {
    // Reaching for the snowman must not open the notch: that moved the
    // snowman and made it impossible to click.
    if (e && pointerOnSnowman(e)) return;
    clearTimeout(shelfCollapseTimer.current);
    expandedSinceRef.current = 0;
    setIsHovered(true);
    if (aiOpen || (breathActive && breathPinned) || (isMusicMode && musicPinned) || panelHeld || pomoAlert) return;
    // An update card that has not been dismissed yet owns the first
    // reveal: it is the reason the user is looking at the notch.
    if (whatsNewOpen && kiroMode !== 'whats-new') {
      setKiroMode('whats-new');
      return;
    }
    if (kiroMode !== 'tour' && kiroMode !== 'shelf') {
      const modes = availableNotchModes();
      const remembered = settingsRememberMode ? rememberedModeRef.current : null;
      if (wasShelfRef.current && shelf.items.length > 0 && modes.includes('shelf')) {
        // The shelf still holds something and was the last thing on
        // screen: show it again instead of the quick settings.
        setKiroMode('shelf');
      } else if (agentNeedsYou) setKiroMode('agent');
      // The clock panel was asked for on purpose (a click on the clock,
      // or a countdown the user started). Coming back to the notch has to
      // show the stopwatch again instead of the quick settings.
      else if (clockPanelOpen) {
        setClockColumnPeek(true);
        setKiroMode('calendar');
      }
      // Opening the notch shows the quick settings panel (Wi-Fi,
      // Bluetooth, volume, brightness). A playing track wins, and
      // scrolling still reaches every other panel.
      else if (mediaInfo.has_media && isPlaying && settingsMusicModeEnabled && modes.includes('music')) setKiroMode('music');
      else if (modes.includes('command-center')) setKiroMode('command-center');
      else if (remembered && modes.includes(remembered)) setKiroMode(remembered);
      else setKiroMode('status');
    }
  };

  const closeNotchOnLeave = (e?: { clientX: number; clientY: number }) => {
    // Leaving the pill *towards the snowman* is not leaving the notch:
    // collapsing here yanked the snowman away right as it was clicked.
    if (e && pointerOnSnowman(e)) return;
    // Keep the notch open while the AI conversation is on screen so the
    // user can type and read without the panel collapsing under them.
    if (aiOpen || (breathActive && breathPinned) || (isMusicMode && musicPinned) || panelHeld) return;
    if (pomoAlert) {
      setIsHovered(false);
      return;
    }
    // "Fixed" is a notch that does not hide itself. A stopwatch or timer
    // the user is actually running is part of that promise: it stays on
    // screen when the pointer leaves instead of collapsing mid-count.
    // Merely having peeked at the seconds does not, or the panel would
    // stick to the screen with no way back.
    const clockRunning =
      clockPanelOpen &&
      (stopwatch.running || stopwatch.base > 0 || isTimerRunning || isTimerFinished);
    if (notchMode === 'fixed' && clockRunning) return;
    wasShelfRef.current = kiroMode === 'shelf';
    if (kiroMode === 'shelf' && shelfHoldsOpen()) {
      deferShelfCollapse();
      return;
    }
    setIsHovered(false);
    if (kiroMode === 'command-center' || kiroMode === 'calendar' || kiroMode === 'shelf') rememberedModeRef.current = kiroMode;
    const targetMode = mediaInfo.has_media && isPlaying && settingsMusicCompactNotch ? 'music' : 'status';
    if (kiroMode === 'music') {
      setKiroMode(targetMode);
    } else if (kiroMode === 'command-center' || kiroMode === 'calendar' || kiroMode === 'status' || kiroMode === 'shelf' || kiroMode === 'agent' || kiroMode === 'whats-new') {
      setKiroMode(targetMode);
    }
  };

  pointerOnSnowmanRef.current = pointerOnSnowman;
  openNotchOnHoverRef.current = openNotchOnHover;
  closeNotchOnLeaveRef.current = closeNotchOnLeave;

  const targetNotchW = !isReady ? 34 : (isExpanded ? getDynamicWidth() : (isImpacted ? 39.1 : 30.6));
  const targetNotchH = !isReady ? 34 : getDynamicHeight();
  const roundedTargetNotchW = Math.round(targetNotchW);
  const roundedTargetNotchH = Math.round(targetNotchH);
  const notchTargetBox = useMemo(
    () => ({ w: roundedTargetNotchW, h: roundedTargetNotchH }),
    [roundedTargetNotchW, roundedTargetNotchH]
  );

  const notchTargetCorners = useMemo(() => {
    const topR = isImpacted && !notchBottomRight ? 0 : 18;
    const botR = isCalendarMode ? 28 : 18;
    return { tl: topR, tr: topR, br: botR, bl: botR };
  }, [isImpacted, notchBottomRight, isCalendarMode]);

  const prewarmNotchBoxes = useMemo(() => {
    const topR = isImpacted && !notchBottomRight ? 0 : 18;
    const defaultCorners = { tl: topR, tr: topR, br: 18, bl: 18 };
    const calCorners = { tl: topR, tr: topR, br: 28, bl: 28 };
    const boxes: Array<{ w: number; h: number; corners: { tl: number; tr: number; br: number; bl: number } }> = [];
    const seen = new Set<string>();
    const addBox = (w: number, h: number, corners: { tl: number; tr: number; br: number; bl: number }) => {
      const rw = Math.round(w);
      const rh = Math.round(h);
      if (rw < 36 || rh < 20) return;
      const key = `${rw}x${rh}@${corners.tl},${corners.tr},${corners.br},${corners.bl}`;
      if (seen.has(key)) return;
      seen.add(key);
      boxes.push({ w: rw, h: rh, corners });
    };

    const totalWidgets = statusWidgets.left.length + statusWidgets.right.length;
    const ccW = Math.max(390, Math.min(200 + totalWidgets * 65, 480)) + dualClockExtra;
    const tileRows = Math.ceil(ccResolved.tiles.length / 2);
    const tilesH = tileRows ? tileRows * 42 + (tileRows - 1) * 10 + 14 : 0;
    const buttonsH = ccResolved.buttons.length ? 44 : 0;
    const slidersH = ccResolved.sliders.length ? ccResolved.sliders.length * 22 + (ccResolved.sliders.length - 1) * 12 + 14 : 0;
    const ccH = Math.max(220, 46 + tilesH + buttonsH + slidersH);

    let pillW = 140 + dualClockExtra;
    if (clockSeconds) pillW += 34;
    if (isPomoNotchBadge) pillW += 68;
    addBox(pillW, 36, defaultCorners);

    let activePillW = 140 + dualClockExtra + (agentWings ? (isMusicMode ? 24 : 34) : 0);
    if (clockSeconds) activePillW += 34;
    if (isPomoNotchBadge) activePillW += 68;
    if (isMusicMode) {
      if (settingsVisualizerEnabled && isPlaying) activePillW += 30;
      if (settingsAlbumArtEnabled) activePillW += 30;
    }
    addBox(activePillW, 36, defaultCorners);

    if (whatsNewOpen) {
      addBox(420, 296, defaultCorners);
    }

    if (panelControlCenter) {
      addBox(ccW, ccH, defaultCorners);
    }

    if (settingsMusicModeEnabled) {
      const hasProgressBar = (mediaInfo.duration_ms ?? 0) > 0;
      const mW = mediaLayout === 'compact' ? (lyricsOpen ? 364 : 300) : (lyricsOpen ? 372 : 340);
      let mH = mediaLayout === 'compact' ? (hasProgressBar ? 132 : 116) : 120;
      if (mediaLayout === 'compact' && compactVolumeExpanded) mH += 36;
      if (lyricsOpen) mH += 104;
      addBox(mW, mH, defaultCorners);
    }

    if (settingsCalendarEnabled || showClockColumn) {
      const calW = Math.max(calendarColumn && showClockColumn ? 480 : calendarColumn ? 310 : 270, 140 + dualClockExtra);
      const calH = calendarColumn ? (caldav.connected ? 372 : 330) : 262;
      addBox(calW, calH, calCorners);
    }

    addBox(Math.min(200 + totalWidgets * 65, 460) + dualClockExtra, 36, defaultCorners);

    return boxes;
  }, [
    isImpacted,
    notchBottomRight,
    statusWidgets.left.length,
    statusWidgets.right.length,
    dualClockExtra,
    ccResolved.tiles.length,
    ccResolved.buttons.length,
    ccResolved.sliders.length,
    clockSeconds,
    isPomoNotchBadge,
    panelControlCenter,
    settingsMusicModeEnabled,
    mediaInfo.duration_ms,
    mediaLayout,
    lyricsOpen,
    compactVolumeExpanded,
    settingsCalendarEnabled,
    showClockColumn,
    calendarColumn,
    caldav.connected,
    agentWings,
    isMusicMode,
    settingsVisualizerEnabled,
    isPlaying,
    settingsAlbumArtEnabled,
    whatsNewOpen,
  ]);

  return (
    <div className={`screen${notchBottomRight ? ' notch-bottom-right' : ''}`} style={{ overflow: 'hidden' }}>
      {/* Screen Corners (Top) */}
      <AnimatePresence>
        {isVisible && settingsCornersEnabled && !notchBottomRight && windowFullWidth && !isFullscreen && (
          <>
            <motion.div
              className="screen-corner top-left"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0, filter: "blur(10px)" }}
            />
            <motion.div
              className="screen-corner top-right"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0, filter: "blur(10px)" }}
            />
          </>
        )}
      </AnimatePresence>

      <div style={{ zoom: scale, width: '100%', display: 'flex', justifyContent: notchBottomRight ? 'flex-end' : 'center', alignItems: notchBottomRight ? 'flex-end' : 'flex-start', height: '100%', paddingRight: notchBottomRight ? '12px' : 0, paddingBottom: notchBottomRight ? '10px' : 0, boxSizing: 'border-box' }}>
        <motion.div
          ref={kiroRef}
          className={`kiro ${isHovered ? 'expanded' : ''} ${isImpacted && !notchBottomRight ? 'is-impacted' : ''} ${isPanelOpen ? 'panel-open' : ''} ${aiVisible ? 'ai-open' : ''} ${pomoAlertVisible || waterReminderVisible ? 'transition-open' : ''}`}
          onMouseEnter={() => setIsNotchHovered(true)}
          onMouseLeave={() => setIsNotchHovered(false)}
          onPointerMove={(e) => {
            if (!isHovered && !isHidden && !pointerOnSnowman(e)) {
              setIsNotchHovered(true);
              openNotchOnHover(e);
            }
          }}
        onWheel={handleWheel}
        onPointerDown={handleKiroPointerDown}
        onPointerUp={handleKiroPointerUp}
        onPointerCancel={handleKiroPointerCancel}
        onClickCapture={handleKiroClickCapture}
        initial={{ y: 250, width: 30.6, height: 44.2, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomLeftRadius: 18, borderBottomRightRadius: 18, scaleX: 1, scaleY: 1, opacity: 0 }}
        animate={{
          y: !isReady ? 250 : (isHidden ? (notchBottomRight ? 100 : -100) : 0),
          // The width must not depend on `isHidden`. Smart mode hides the notch
          // when a window overlaps it, and the backend decides that from this
          // very rect: a pill that shrank while hidden stopped overlapping the
          // window, was shown again, grew back, overlapped again — an endless
          // show/hide loop that read as the notch flickering. Keeping its
          // resting size makes the overlap verdict stable in both states.
          width: targetNotchW,
          height: targetNotchH,
          opacity: isReady && !notchRepositioning && !isFullscreen ? 1 : 0,
          scaleX: 1,
          scaleY: 1,
          borderTopLeftRadius: isImpacted && !notchBottomRight ? 0 : 18,
          borderTopRightRadius: isImpacted && !notchBottomRight ? 0 : 18,
          borderBottomLeftRadius: isCalendarMode ? 28 : 18,
          borderBottomRightRadius: isCalendarMode ? 28 : 18,
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (isMusicMode && musicPinned) return;
          // Clicking the bar opens the quick settings panel (Wi-Fi,
          // Bluetooth, volume, brightness). Controls inside stop the event
          // themselves so they keep working. Moving away closes it again.
          if (availableNotchModes().includes('command-center')) {
            setKiroMode('command-center');
          }
        }}
        onHoverStart={(e) => {
          if (pointerOnSnowman(e)) return;
          setIsNotchHovered(true);
          openNotchOnHover(e);
        }}
        onHoverEnd={(e) => {
          if (e && pointerOnSnowman(e)) return;
          closeNotchOnLeave(e);
        }}
        style={{ originY: 0, ...musicTint }}
        transition={{
          width: SHELL_SPRING,
          height: SHELL_SPRING,
          y: { type: "spring", stiffness: 550, damping: 45, mass: 0.8, restDelta: 0.001 },
          opacity: { duration: 0.2 },
          borderTopLeftRadius: SHELL_SPRING,
          borderTopRightRadius: SHELL_SPRING,
          borderBottomLeftRadius: SHELL_SPRING,
          borderBottomRightRadius: SHELL_SPRING,
          default: { type: "spring", stiffness: 500, damping: 30, mass: 1 }
        }}
      >
        {widgetTip && isHovered && <div className="widget-tip">{widgetTip}</div>}
        <SurfaceShape
          edge={notchBottomRight ? "bottom" : "top"}
          flare={notchBottomRight ? 0 : (isImpacted ? 13 : 0)}
          radius={isCalendarMode ? 28 : 18}
          edgeRadius={18}
        />
        <Suspense fallback={null}>
        <SeasonLayer
          density={14}
          pile={13}
          paused={isHidden || lowFx}
          radius={isCalendarMode ? 28 : 18}
          edge={notchBottomRight ? "top" : "bottom"}
          targetBox={notchTargetBox}
          targetCorners={notchTargetCorners}
          prewarmBoxes={prewarmNotchBoxes}
        />
        </Suspense>



        <AnimatePresence>
          {isMusicMode && settingsAmbienceEnabled && !settingsArtworkTheme && albumArtUrl && isHovered && !isCalendarMode && !lowFx && (
            <motion.div
              className="notch-ambient-glow"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            >
              <AnimatePresence mode="wait">
                <motion.img
                  key={albumArtUrl}
                  src={albumArtUrl}
                  alt=""
                  draggable={false}
                  initial={{ opacity: 0, scale: 1.1 }}
                  animate={{ opacity: 1, scale: 1.8 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.3 }}
                />
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence mode="wait">
          {isExpanded && (
            <motion.div
              key="kiro-content"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.1 }}
              style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', position: 'relative', borderRadius: 'inherit' }}
            >
              {/* Faster Waiting Transition Area */}
              <AnimatePresence mode="wait">
                {waterReminderVisible ? (
                  <motion.div
                    key="water-reminder-view"
                    className="pomo-transition-card is-water"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="pomo-transition-top">
                      <span className="pomo-transition-badge">
                        <span className="pomo-notch-dot pulsing is-water" />
                        <span>{t("cc.water.remindTitle")}</span>
                      </span>
                      <button
                        type="button"
                        className="pomo-transition-dismiss"
                        onClick={() => setWaterReminder(false)}
                        aria-label={t("ai.close")}
                      >
                        ×
                      </button>
                    </div>
                    <div className="pomo-transition-bottom">
                      <span className="pomo-transition-tip">{t("cc.water.remindTip")}</span>
                      <div className="pomo-transition-actions">
                        <button
                          type="button"
                          className="pomo-transition-btn"
                          onClick={() => setWaterReminder(false)}
                        >
                          {t("cc.water.remindLater")}
                        </button>
                        <button
                          type="button"
                          className="pomo-transition-btn primary is-water"
                          onClick={() => {
                            bumpWaterIntake();
                            setWaterReminder(false);
                          }}
                        >
                          {t("cc.water.remindDone")}
                        </button>
                      </div>
                    </div>
                  </motion.div>
                ) : pomoAlertVisible && pomoAlert ? (
                  <motion.div
                    key="pomo-alert-view"
                    className={`pomo-transition-card is-${pomoAlert.finishedPhase}`}
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="pomo-transition-top">
                      <span className="pomo-transition-badge">
                        <span className={`pomo-notch-dot pulsing is-${pomoAlert.nextPhase}`} />
                        <span>
                          {pomoAlert.finishedPhase === "focus"
                            ? pomoAlert.nextPhase === "longBreak"
                              ? t("cc.pomo.alert.longBreakDone", { min: pomoAlert.nextMin })
                              : t("cc.pomo.alert.focusDone", { min: pomoAlert.nextMin })
                            : t("cc.pomo.alert.breakDone", { min: pomoAlert.nextMin })}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="pomo-transition-dismiss"
                        onClick={() => setPomoAlert(null)}
                        aria-label={t("ai.close")}
                      >
                        ×
                      </button>
                    </div>
                    <div className="pomo-transition-bottom">
                      <span className="pomo-transition-tip">
                        {pomoAlert.finishedPhase === "focus"
                          ? t("cc.pomo.alert.focusDoneTip")
                          : t("cc.pomo.alert.breakDoneTip")}
                      </span>
                      <div className="pomo-transition-actions">
                        <button
                          type="button"
                          className="pomo-transition-btn"
                          onClick={() => {
                            pomo.extendPhase(pomoAlert.finishedPhase, 5);
                            setPomoAlert(null);
                          }}
                        >
                          {t("cc.pomo.alert.plus5")}
                        </button>
                        <button
                          type="button"
                          className={`pomo-transition-btn primary is-${pomoAlert.finishedPhase}`}
                          onClick={() => {
                            if (pomoAlert.finishedPhase === "focus") {
                              pomo.skipPhase();
                            } else if (!pomo.running) {
                              pomo.startOrPause();
                            }
                            setPomoAlert(null);
                          }}
                        >
                          {pomoAlert.finishedPhase === "focus"
                            ? t("cc.pomo.alert.skipBreak")
                            : t("cc.pomo.alert.startFocus")}
                        </button>
                      </div>
                    </div>
                  </motion.div>
                ) : isHovered && isMusicMode && !isCalendarMode ? (
                  <motion.div
                    key="expanded-music"
                    className="expanded-music-container"
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.1 } }}
                    transition={{ type: "spring", stiffness: 500, damping: 30 }}
                  >
                    {mediaLayout === 'compact' ? (
                      <CompactMediaPlayer
                        mediaInfo={mediaInfo}
                        albumArtUrl={albumArtUrl}
                        albumArtKey={albumArtKey}
                        isPlaying={isPlaying}
                        volume={displayVolume}
                        volumeExpanded={compactVolumeExpanded}
                        onVolumeExpandedChange={setCompactVolumeExpanded}
                        onTogglePlayPause={togglePlayPause}
                        onVolumeChange={handleVolumeChange}
                        prevFront={prevFront}
                        prevBack={prevBack}
                        nextFront={nextFront}
                        nextBack={nextBack}
                        onAnimatePrev={animatePrev}
                        onAnimateNext={animateNext}
                        sessions={mediaSessions}
                        onNextPanel={cycleNotchMode}
                        mediaSkin={mediaSkin}
                        onCycleSkin={cycleMediaSkin}
                        lyricsOpen={lyricsOpen}
                        onToggleLyrics={toggleLyricsOpen}
                        musicPinned={musicPinned}
                        onTogglePin={toggleMusicPinned}
                        onLayoutChange={(layout) => {
                          setMediaLayout(layout);
                          localStorage.setItem("kiro-media-layout", layout);
                          invoke("save_setting", { key: "kiro-media-layout", value: layout }).catch(() => {});
                        }}
                      />
                    ) : (
                    <div className="classic-music-wrap">
                    <div className="compact-premium-layout">
                      <div className="album-art-section">
                        <motion.div
                          className="premium-album-art"
                          whileHover={{ scale: 1.05 }}
                          whileTap={{ scale: 0.95 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setMediaLayout('compact');
                            localStorage.setItem("kiro-media-layout", "compact");
                            invoke("save_setting", { key: "kiro-media-layout", value: "compact" }).catch(() => {});
                          }}
                          style={{ cursor: 'pointer' }}
                        >
                          <MediaArtworkSkin
                            skin={mediaSkin}
                            albumArtUrl={albumArtUrl}
                            albumArtKey={albumArtKey}
                            isPlaying={isPlaying}
                            size="classic"
                            alt={t("media.art")}
                          />
                        </motion.div>
                      </div>

                      <div className="metadata-controls-section-middle">
                        <div className="track-header-row">
                          <div className="track-info-middle">
                            <TitleMarquee title={mediaInfo.title} />
                            <TitleMarquee title={mediaInfo.artist} className="premium-artist" />
                          </div>
                          <div className="header-visualizer-wrap">
                            <button
                              className={`music-calendar-btn${mediaSkin !== 'cover' ? ' is-on' : ''}`}
                              onClick={cycleMediaSkin}
                              title={t("music.cycleSkin")}
                              aria-label={t("music.cycleSkin")}
                            >
                              <Disc3 size={14} strokeWidth={1.85} />
                            </button>
                            <button
                              className={`music-calendar-btn${lyricsOpen ? ' is-on' : ''}`}
                              onClick={toggleLyricsOpen}
                              title={t("music.lyricsToggle")}
                              aria-label={t("music.lyricsToggle")}
                            >
                              <AlignLeft size={14} strokeWidth={1.85} />
                            </button>
                            <button
                              className={`music-calendar-btn music-pin-btn${musicPinned ? ' is-on' : ''}`}
                              onClick={toggleMusicPinned}
                              title={musicPinned ? t("music.unpin") : t("music.pin")}
                              aria-label={musicPinned ? t("music.unpin") : t("music.pin")}
                              aria-pressed={musicPinned}
                            >
                              <Pin size={12} strokeWidth={2} />
                            </button>
                            <MediaSourceButton sessions={mediaSessions} />
                            <button className="music-calendar-btn" onClick={cycleNotchMode} title={t("music.nextPanel")} aria-label={t("music.nextPanel")}>
                              <ChevronRight size={16} strokeWidth={1.75} />
                            </button>
                            <div className="header-visualizer">
                              <Visualizer isPlaying={isPlaying} bars={5} height={18} />
                            </div>
                          </div>
                        </div>

                        <div className="controls-row-sleek">
                          <motion.button
                            className="sleek-btn previous-btn"
                            onClick={(e) => { e.stopPropagation(); animatePrev(); }}
                            whileHover={{ scale: 1.2 }}
                            whileTap={{ scale: 0.9 }}
                            transition={{ type: "spring", stiffness: 400, damping: 25 }}
                          >
                            <div style={{ position: 'relative', width: 32, height: 16, overflow: 'hidden' }}>
                              <motion.div animate={prevBack} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <SkipBackIcon size={32} />
                              </motion.div>
                              <motion.div animate={prevFront} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <SkipBackIcon size={32} />
                              </motion.div>
                            </div>
                          </motion.button>

                          <motion.button
                            className="sleek-btn play-pause-btn-floating"
                            onClick={(e) => { e.stopPropagation(); togglePlayPause(); }}
                            whileHover={{ scale: 1.2 }}
                            whileTap={{ scale: 0.95 }}
                            transition={{ type: "spring", stiffness: 400, damping: 25 }}
                          >
                            <AnimatePresence mode="wait" initial={false}>
                              <motion.div
                                key={isPlaying ? "pause" : "play"}
                                initial={{ opacity: 0, scale: 0.8 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.8 }}
                                transition={{ duration: 0.15 }}
                                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                {isPlaying ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
                              </motion.div>
                            </AnimatePresence>
                          </motion.button>

                          <motion.button
                            className="sleek-btn next-btn"
                            onClick={(e) => { e.stopPropagation(); animateNext(); }}
                            whileHover={{ scale: 1.2 }}
                            whileTap={{ scale: 0.9 }}
                            transition={{ type: "spring", stiffness: 400, damping: 25 }}
                          >
                            <div style={{ position: 'relative', width: 32, height: 16, overflow: 'hidden' }}>
                              <motion.div animate={nextBack} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <SkipForwardIcon size={32} />
                              </motion.div>
                              <motion.div animate={nextFront} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <SkipForwardIcon size={32} />
                              </motion.div>
                            </div>
                          </motion.button>
                        </div>

                        <div className="volume-slider-container" onWheel={handleVolumeWheel}>
                          <VolumeLowIcon size={14} style={{ opacity: 0.65 }} />
                          <div className="slider-track-premium">
                            <input
                              type="range"
                              min="0"
                              max="1"
                              step="0.01"
                              value={displayVolume}
                              onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              className="premium-slider"
                            />
                            <div className="slider-progress-fill" style={{ width: `${displayVolume * 100}%` }} />
                          </div>
                          <VolumeHighIcon size={16} style={{ opacity: 0.65 }} />
                        </div>
                      </div>

                    </div>
                    {lyricsOpen && (
                      <SyncedLyrics
                        title={mediaInfo.title}
                        artist={mediaInfo.artist}
                        positionMs={mediaInfo.position_ms}
                        positionUpdatedAt={mediaInfo.position_updated_at}
                        durationMs={mediaInfo.duration_ms}
                        isPlaying={isPlaying}
                      />
                    )}
                    </div>
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="standard-view-group"
                    initial={{ opacity: 0, y: -5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 5, transition: { duration: 0.1 } }}
                    transition={{ duration: 0.2 }}
                    style={{ width: '100%' }}
                  >
                    <div className="main-row">
                      <AnimatePresence mode="wait">
                        {startupGreeting && !isHovered ? (
                          <motion.div
                            key="startup-greeting"
                            className={`startup-greeting-row is-${startupGreeting.period}`}
                            initial={{ opacity: 0, y: -6, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 4, scale: 0.98 }}
                            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                          >
                            <motion.span
                              className="startup-greeting-icon"
                              initial={{ rotate: -18, scale: 0.6, opacity: 0 }}
                              animate={{ rotate: 0, scale: 1, opacity: 1 }}
                              transition={{ delay: 0.12, type: "spring", stiffness: 280, damping: 18 }}
                            >
                              {startupGreeting.period === "morning" ? (
                                <Sunrise size={14} strokeWidth={2} />
                              ) : startupGreeting.period === "noon" ? (
                                <Sun size={14} strokeWidth={2} />
                              ) : startupGreeting.period === "evening" ? (
                                <Sunset size={14} strokeWidth={2} />
                              ) : (
                                <MoonStar size={14} strokeWidth={2} />
                              )}
                            </motion.span>
                            <span className="startup-greeting-text">{startupGreeting.text}</span>
                          </motion.div>
                        ) : activeNotif && !isHovered ? (
                          <motion.div
                            key={`notif-${activeNotif.id}`}
                            className="notif-pill-row"
                            initial={{ opacity: 0, y: -6, filter: "blur(4px)" }}
                            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                            exit={{ opacity: 0, y: 6, filter: "blur(4px)" }}
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveNotif(null);
                              invoke("open_notification_center").catch(() => {});
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setActiveNotif(null);
                            }}
                          >
                            <span className="notif-pill-badge">
                              <Bell size={11} />
                              <span>{activeNotif.app}</span>
                            </span>
                            <span className="notif-pill-text">
                              {notchNotifPrivate
                                ? t("notch.notif.hidden")
                                : [activeNotif.title, activeNotif.body].filter(Boolean).join(" · ")}
                            </span>
                          </motion.div>
                        ) : (showPowerPulse || showLowBatteryPulse || showUpdatePulse) && !isHovered ? (
                          showUpdatePulse ? (
                            <motion.div
                              key="update-pulse-view"
                              initial={{ opacity: 0, scale: 0.95, filter: "blur(4px)" }}
                              animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
                              exit={{ opacity: 0, scale: 1.05, filter: "blur(4px)" }}
                              className="power-pulse-content"
                            >
                              <GreenDownArrowIcon />
                              <span className="label" style={{ color: "#32D74B" }}>
                                {t("battery.updateAvailable")}
                              </span>
                            </motion.div>
                          ) : (
                            <motion.div
                              key="pulse-view"
                              initial={{ opacity: 0, scale: 0.95, filter: "blur(4px)" }}
                              animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
                              exit={{ opacity: 0, scale: 1.05, filter: "blur(4px)" }}
                              className="power-pulse-content"
                            >
                              {updateAvailable && <GreenDownArrowIcon />}
                              <BatteryIcon charging={isCharging} level={batteryLevel} threshold={lowBatteryThreshold} />
                              <span className="label" style={{ color: showLowBatteryPulse ? "#FF453A" : "inherit" }}>
                                {showLowBatteryPulse ? t("battery.low") : (isCharging ? t("battery.charging") : t("battery.onBatteryTitle"))} • {batteryLevel}%
                              </span>
                            </motion.div>
                          )
                        ) : mascotEyesPeek && !isHovered ? (
                          <motion.div
                            key={`mascot-eyes-${mascotEyesPeek.id}`}
                            className="mascot-eyes-pill-row"
                            initial={{ opacity: 0, scale: 0.72 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.72 }}
                            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                          >
                            <NotchMascotEyes variant={mascotEyesPeek.variant} color={notchEyeColor} />
                          </motion.div>
                        ) : (
                          <motion.div
                            key="standard-view"
                            className="main-row-inner"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                          >
                            {/* Left: update activity (takes priority), visualizer (music), or weather (command-center, calendar) */}
                            <div className="side-content left">
                              {agentWings && agentActivity ? (
                                <AgentLeft activity={agentActivity} dot={isMusicMode} />
                              ) : updateAvailable && showUpdateIndicator ? (
                                <AnimatePresence>
                                  <motion.div
                                    key="update-activity"
                                    initial={{ scale: 0.8, opacity: 0 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    exit={{ scale: 0.8, opacity: 0 }}
                                  >
                                    <UpdateActivity />
                                  </motion.div>
                                </AnimatePresence>
                              ) : isMusicMode && settingsVisualizerEnabled ? (
                                <AnimatePresence>
                                  {settingsVisualizerEnabled && (
                                    <motion.div
                                      key="visualizer"
                                      initial={{ scale: 0.8, opacity: 0 }}
                                      animate={{ scale: 1, opacity: 1 }}
                                      exit={{ scale: 0.8, opacity: 0 }}
                                    >
                                      <Visualizer isPlaying={isPlaying} />
                                    </motion.div>
                                  )}
                                </AnimatePresence>
                              ) : (!isMusicMode && isHovered && statusWidgets.left.length > 0) ? (
                                <motion.div
                                  key="left-widgets"
                                  className="passive-features-group"
                                  onClick={openStatusPanel}
                                  {...(settingsLegacyMode ? { "data-tooltip": t("notch.widgetsTooltip") } : {})}
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                  transition={{ duration: 0.2 }}
                                >
                                  {statusWidgets.left.map(renderStatusWidget)}
                                </motion.div>
                              ) : null}
                            </div>

                            {/* Center - Time (always visible) */}
                            <div className="time-center">
                              {dndActive && (
                                <span className="focus-moon" title={t("cc.dnd")} aria-label={t("cc.dnd")}>
                                  <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path
                                      d="M20.4 14.6A8.6 8.6 0 0 1 9.4 3.6a8.7 8.7 0 1 0 11 11Z"
                                      fill="currentColor"
                                    />
                                  </svg>
                                  <span className="focus-moon-halo" aria-hidden="true" />
                                </span>
                              )}
                              {keepAwake && (
                                <span className="awake-badge" title={t("cc.caffeine.onLong")} aria-label={t("cc.caffeine.onLong")}>
                                  <Coffee size={11.5} strokeWidth={2.3} />
                                  <span className="awake-badge-halo" aria-hidden="true" />
                                </span>
                              )}
                              <div
                                className="time-flip-container"
                                onClick={toggleClockSeconds}
                                onContextMenu={toggleControlCenter}
                                data-tooltip={t("notch.clockTooltip")}
                                style={dualClockSize ? { minWidth: dualClockSize.main } : undefined}
                              >
                                <AnimatePresence initial={false}>
                                  {isCompactTimerVisible || isTimerFinished ? (
                                    <motion.span
                                      key="timer"
                                      className={`time compact-timer ${isTimerFinished ? 'timer-finished' : ''}`}
                                      initial={{ rotateX: -90, opacity: 0 }}
                                      animate={{ rotateX: 0, opacity: 1 }}
                                      exit={{ rotateX: 90, opacity: 0 }}
                                      transition={{ type: "spring", stiffness: 600, damping: 30 }}
                                    >
                                      {isTimerRunning || isTimerFinished
                                        ? formatTimerTime(timerSeconds)
                                        : <StopwatchReadout base={stopwatch.base} startedAt={stopwatch.startedAt} precise={false} />}
                                    </motion.span>
                                  ) : (
                                    <motion.span
                                      key="clock"
                                      className="time"
                                      initial={{ rotateX: -90, opacity: 0 }}
                                      animate={{ rotateX: 0, opacity: 1 }}
                                      exit={{ rotateX: 90, opacity: 0 }}
                                      transition={{ type: "spring", stiffness: 600, damping: 30 }}
                                    >
                                      <TimeDisplay hour12={!timeFormat24h} seconds={clockSeconds} />
                                    </motion.span>
                                  )}
                                </AnimatePresence>
                              </div>
                              {isPomoNotchBadge && (
                                <button
                                  type="button"
                                  className={`pomo-side-chip is-${pomo.phase}${pomo.running ? '' : ' is-paused'}`}
                                  data-tooltip={t("cc.wellbeing.tabPomodoro")}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setAiOpen(false);
                                    setCcView('main');
                                    selectWellbeingTab("pomodoro");
                                    setWellbeingOpen(true);
                                    setKiroMode('command-center');
                                  }}
                                >
                                  <span className={`pomo-notch-dot is-${pomo.phase}${pomo.running ? ' pulsing' : ''}`} />
                                  <span>{formatTimerTime(pomo.remainingSec)}</span>
                                </button>
                              )}
                              {isHovered && !isCompactTimerVisible && !isTimerFinished &&
                                (notchBottomRight || (!isMusicMode && !isCalendarMode)) && (
                                <div
                                  className="time-date"
                                  onClick={toggleCalendarMode}
                                  data-tooltip={t("notch.dateTooltip")}
                                >
                                  {todayDate.toLocaleDateString(dateLocale(), { day: "numeric", month: "short" })}
                                </div>
                              )}
                              {showDualClock && (
                                <div className="time-secondary" onClick={toggleCalendarMode} data-tooltip={dualClockTooltip}>
                                  <span className="time-secondary-label">{dualClockLabel}</span>
                                  <span className="time-secondary-value">{dualTime}</span>
                                  {dualDayShift !== 0 && <span className="time-secondary-shift">{dayShiftLabel(dualDayShift)}</span>}
                                </div>
                              )}
                            </div>

                            {/* Right: album art (music) or battery (command-center, calendar) */}
                            <div className="side-content right">
                              {isMusicMode && settingsAlbumArtEnabled ? (
                                <AnimatePresence mode="wait">
                                  <motion.div
                                    key="album-art"
                                    className="album-art-glow-wrapper"
                                    initial={{ opacity: 0, scale: 0.8 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    exit={{ opacity: 0, y: -20, scale: 0.8, filter: "blur(8px)" }}
                                    transition={{ duration: 0.12 }}
                                  >
                                    {albumArtUrl && settingsCompactGlowEnabled && (
                                      <img
                                        src={albumArtUrl}
                                        alt=""
                                        className="album-art-glow-bg"
                                        draggable={false}
                                      />
                                    )}
                                    <button
                                      className={`album-art${isHovered ? ' album-art-large' : ''}${!isPlaying ? ' paused' : ''}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        togglePlayPause();
                                      }}
                                      onDoubleClick={(e) => {
                                        e.stopPropagation();
                                        skipNext();
                                      }}
                                      onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        skipPrevious();
                                      }}
                                    >
                                      <div className="album-art-inner">
                                        <AnimatePresence mode="wait" initial={false}>
                                          {albumArtUrl ? (
                                            <motion.img
                                              key={`compact-art-${albumArtKey}`}
                                              src={albumArtUrl}
                                              alt={t("media.art")}
                                              draggable={false}
                                              initial={{ rotateY: 90, opacity: 0 }}
                                              animate={{ rotateY: 0, opacity: 1 }}
                                              exit={{ rotateY: -90, opacity: 0 }}
                                              transition={{ duration: 0.25, ease: "easeInOut" }}
                                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                            />
                                          ) : (
                                            <motion.div
                                              key="compact-placeholder"
                                              className="album-art-placeholder"
                                              initial={{ rotateY: 90, opacity: 0 }}
                                              animate={{ rotateY: 0, opacity: 1 }}
                                              exit={{ rotateY: -90, opacity: 0 }}
                                              transition={{ duration: 0.25, ease: "easeInOut" }}
                                            >
                                              <MusicNoteIcon className="music-placeholder-svg-small" />
                                          </motion.div>
                                        )}
                                      </AnimatePresence>
                                      <div className="album-art-overlay">
                                        <div className="control-icon-small">
                                          {isPlaying ? <PauseIcon /> : <PlayIcon />}
                                        </div>
                                      </div>
                                    </div>
                                  </button>
                                  </motion.div>
                                </AnimatePresence>
                              ) : (!isMusicMode && isHovered && statusWidgets.right.length > 0) ? (
                                <motion.div
                                  key="right-widgets"
                                  className="passive-features-group"
                                  onClick={openStatusPanel}
                                  {...(settingsLegacyMode ? { "data-tooltip": t("notch.widgetsTooltip") } : {})}
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                  transition={{ duration: 0.2 }}
                                >
                                  {statusWidgets.right.map(renderStatusWidget)}
                                </motion.div>
                              ) : null}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Command Center Panel */}
              <AnimatePresence>
                {kiroMode === 'command-center' && !pomoAlertVisible && !waterReminderVisible && (
                  <motion.div
                    className={`command-center-content-minimal${!showConnections && !aiVisible && !wellbeingVisible ? ' has-pager' : ''}`}
                    onClick={e => e.stopPropagation()}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                  >
                    {aiVisible && (
                      <div className="ai-panel" onClick={(e) => e.stopPropagation()}>
                        <div className="ai-head">
                          <span className={`ai-title ai-brand-${aiProvider}`}>
                            <AiProviderIcon provider={aiProvider} />
                            <span>{aiLabel}</span>
                          </span>
                          <div className="ai-head-actions">
                            <div className="ai-provider-switch">
                              {AI_PROVIDERS.map((id) => (
                                <button
                                  key={id}
                                  type="button"
                                  data-provider={id}
                                  className={`ai-provider-chip${aiProvider === id ? " active" : ""}`}
                                  title={aiProviderName(id)}
                                  aria-label={aiProviderName(id)}
                                  onClick={(e) => { e.stopPropagation(); chooseAiProvider(id); }}
                                >
                                  <AiProviderIcon provider={id} />
                                </button>
                              ))}
                            </div>
                            <button
                              type="button"
                              className={`ai-key-btn${!aiHasKey(aiProvider) && aiProvider !== "claude" ? " missing" : ""}${aiSetup ? " active" : ""}`}
                              title={t("ai.setup.open")}
                              aria-label={t("ai.setup.open")}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (aiSetup) closeAiSetup();
                                else openAiSetup(aiProvider);
                              }}
                            >
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M15 7a4 4 0 1 0 2.5 7.1L21 17.6V20h-2.4l-1-1H15v-2.4l-1.3-1.3A4 4 0 0 1 15 7Z" />
                                <circle cx="15.5" cy="9.5" r="0.8" fill="currentColor" stroke="none" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              className="ai-key-btn"
                              title="J.A.R.V.I.S."
                              aria-label="J.A.R.V.I.S."
                              onClick={(e) => {
                                e.stopPropagation();
                                closeAi();
                                setPhoneDropPinned(false);
                                setShelfPinned(false);
                                setCcView('main');
                                setJarvisPinned(true);
                                setCcPage(CC_PAGE_JARVIS);
                              }}
                            >
                              <Sparkles size={12.5} strokeWidth={2} />
                            </button>
                            <button
                              type="button"
                              className="ai-close"
                              aria-label={t("ai.close")}
                              onClick={closeAi}
                            >
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                            </button>
                          </div>
                        </div>
                        {!aiSetup && (
                          <div className="ai-tool-row">
                            <button
                              type="button"
                              className="ai-model-pill"
                              data-tick={aiModelTick}
                              title={currentLanguage() === "tr" ? "Modeli değiştir" : "Switch model"}
                              onClick={(e) => {
                                e.stopPropagation();
                                const presets = AI_MODEL_PRESETS[aiProvider] ?? [];
                                if (!presets.length) return;
                                const key = AI_MODEL_SETTINGS[aiProvider];
                                const cur = localStorage.getItem(key) || AI_DEFAULT_MODELS[aiProvider] || presets[0];
                                const next = presets[(presets.indexOf(cur) + 1) % presets.length];
                                localStorage.setItem(key, next);
                                invoke("save_setting", { key, value: next }).catch(() => {});
                                setAiModelTick((v) => v + 1);
                              }}
                            >
                              {localStorage.getItem(AI_MODEL_SETTINGS[aiProvider]) || AI_DEFAULT_MODELS[aiProvider]}
                            </button>
                            <div className="ai-tool-btns">
                              {aiAnswer && (
                                <button
                                  type="button"
                                  className="ai-mini-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void navigator.clipboard.writeText(aiAnswer).then(() => {
                                      setAiCopied(true);
                                      window.setTimeout(() => setAiCopied(false), 1200);
                                    }).catch(() => {});
                                  }}
                                >
                                  {aiCopied ? "✓" : currentLanguage() === "tr" ? "Kopyala" : "Copy"}
                                </button>
                              )}
                              {(aiAnswer || aiHistoryRef.current.length > 0) && (
                                <button
                                  type="button"
                                  className="ai-mini-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    aiHistoryRef.current = [];
                                    setAiAnswer("");
                                    setAiError(null);
                                  }}
                                >
                                  {currentLanguage() === "tr" ? "Yeni" : "New"}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                        {aiSetup ? (
                          <form
                            className="ai-setup"
                            onSubmit={(e) => { e.preventDefault(); void saveAiSetup(); }}
                          >
                            <div className="ai-setup-top">
                              <span className="ai-setup-title">
                                {t("ai.setup.title", { provider: aiLabel })}
                              </span>
                              <button type="button" className="ai-link" onClick={openAiConsole}>
                                {t("ai.setup.getKey")}
                              </button>
                            </div>
                            <div className="ai-setup-field">
                              <label className="ai-setup-label" htmlFor="ai-key-input">
                                {t("ai.setup.key")}
                              </label>
                              <div className="ai-key-wrap">
                                <input
                                  id="ai-key-input"
                                  className="ai-input"
                                  type={aiKeyVisible ? "text" : "password"}
                                  value={aiKeyDraft}
                                  placeholder={AI_KEY_PLACEHOLDERS[aiProvider] ?? t("ai.setup.keyPlaceholder")}
                                  autoComplete="off"
                                  spellCheck={false}
                                  autoFocus
                                  onChange={(e) => setAiKeyDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    e.stopPropagation();
                                    if (e.key === "Escape") closeAi();
                                  }}
                                />
                                <button
                                  type="button"
                                  className="ai-eye"
                                  aria-label={aiKeyVisible ? t("ai.setup.hideKey") : t("ai.setup.showKey")}
                                  onClick={() => setAiKeyVisible((value) => !value)}
                                >
                                  {aiKeyVisible ? (
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                                      <path d="M9.9 5.2A10.5 10.5 0 0 1 12 5c5 0 9 4.5 9 7a9.6 9.6 0 0 1-2.2 3.2M6.2 6.2A10.4 10.4 0 0 0 3 12c0 2.5 4 7 9 7a10.6 10.6 0 0 0 4.1-.8" />
                                    </svg>
                                  ) : (
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M3 12c0-2.5 4-7 9-7s9 4.5 9 7-4 7-9 7-9-4.5-9-7Z" />
                                      <circle cx="12" cy="12" r="2.6" />
                                    </svg>
                                  )}
                                </button>
                              </div>
                            </div>
                            <div className="ai-setup-field">
                              <label className="ai-setup-label" htmlFor="ai-model-select">
                                {t("ai.setup.model")}
                              </label>
                              <select
                                id="ai-model-select"
                                className="ai-select"
                                value={aiModelDraft}
                                onChange={(e) => setAiModelDraft(e.target.value)}
                              >
                                {(AI_MODEL_PRESETS[aiProvider] ?? []).map((model) => (
                                  <option key={model} value={model}>{model}</option>
                                ))}
                                {aiModelDraft && !(AI_MODEL_PRESETS[aiProvider] ?? []).includes(aiModelDraft) && (
                                  <option value={aiModelDraft}>{aiModelDraft}</option>
                                )}
                              </select>
                            </div>
                            <div className="ai-setup-actions">
                              <span className="ai-setup-note">{t("ai.setup.note")}</span>
                              <button
                                type="button"
                                className="ai-secondary"
                                onClick={closeAiSetup}
                              >
                                {t("ai.setup.back")}
                              </button>
                              <button
                                type="submit"
                                className="ai-primary"
                                disabled={aiSaving || (!aiKeyDraft.trim() && aiProvider !== "claude")}
                              >
                                {aiSaving ? t("ai.setup.saving") : t("ai.setup.save")}
                              </button>
                            </div>
                            {aiError && <div className="ai-error">{aiError}</div>}
                          </form>
                        ) : (
                          <>
                            <div className="ai-body" ref={aiBodyRef}>
                              {aiBusy && !aiAnswer ? (
                                <div className="ai-thinking">
                                  <span className="ai-thinking-dot" />
                                  <span>
                                    {t("ai.thinking")}
                                    {aiElapsed >= 3 && (
                                      <span className="ai-thinking-time"> · {aiElapsed}s</span>
                                    )}
                                  </span>
                                  <button type="button" className="ai-stop" onClick={cancelAi}>
                                    {t("ai.stop")}
                                  </button>
                                </div>
                              ) : aiError ? (
                                <div className="ai-error">{aiError}</div>
                              ) : aiAnswer ? (
                                <>
                                  <div className="ai-answer">
                                    <Suspense fallback={null}>
                                      <AiMarkdown text={aiAnswer} />
                                    </Suspense>
                                  </div>
                                  {aiBusy && (
                                    <div className="ai-stream-status">
                                      <span className="ai-thinking-dot" />
                                      <span>{t("ai.writing")}</span>
                                      <button type="button" className="ai-stop" onClick={cancelAi}>
                                        {t("ai.stop")}
                                      </button>
                                    </div>
                                  )}
                                </>
                              ) : (
                                <>
                                  {aiNotice && <div className="ai-notice">{aiNotice}</div>}
                                  <div className="ai-hint">{t("ai.hint")}</div>
                                </>
                              )}
                            </div>
                            {aiImages.length > 0 && (
                              <div className="ai-attachments">
                                {aiImages.map((image) => (
                                  <div className="ai-attachment" key={image.id}>
                                    <img src={image.dataUrl} alt={image.name} />
                                    <button
                                      type="button"
                                      className="ai-attachment-remove"
                                      aria-label={t("ai.attach.remove")}
                                      title={t("ai.attach.remove")}
                                      onClick={() => removeAiImage(image.id)}
                                    >
                                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                            <form
                              className="ai-input-row"
                              onSubmit={(e) => { e.preventDefault(); void askAi(); }}
                            >
                              <input
                                ref={aiFileRef}
                                className="ai-file"
                                type="file"
                                accept="image/*"
                                multiple
                                tabIndex={-1}
                                aria-hidden="true"
                                onChange={(e) => void addAiImages(imageFilesFrom(e.target.files))}
                              />
                              <button
                                type="button"
                                className={`ai-attach${aiImages.length ? " active" : ""}`}
                                title={t("ai.attach")}
                                aria-label={t("ai.attach")}
                                onClick={() => aiFileRef.current?.click()}
                                disabled={aiBusy || aiImageBusy || aiImages.length >= AI_MAX_IMAGES}
                              >
                                {aiImageBusy ? (
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="ai-attach-spin">
                                    <path d="M21 12a9 9 0 1 1-6.2-8.5" />
                                  </svg>
                                ) : (
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M20.5 11.5 12 20a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.6 17.7a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />
                                  </svg>
                                )}
                              </button>
                              <input
                                ref={aiInputRef}
                                className="ai-input"
                                value={aiPrompt}
                                placeholder={t("ai.placeholder")}
                                onChange={(e) => setAiPrompt(e.target.value)}
                                onPaste={(e) => {
                                  const files = imageFilesFromDataTransfer(e.clipboardData);
                                  if (files.length) {
                                    e.preventDefault();
                                    void addAiImages(files);
                                  }
                                }}
                                onKeyDown={(e) => {
                                  e.stopPropagation();
                                  if (e.key === "Escape") closeAi();
                                }}
                                disabled={aiBusy}
                              />
                              <button
                                type="submit"
                                className="ai-send"
                                disabled={aiBusy || aiImageBusy || (!aiPrompt.trim() && !aiImages.length)}
                                aria-label={t("ai.send")}
                              >
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
                              </button>
                            </form>
                          </>
                        )}
                      </div>
                    )}

                    {wellbeingVisible && !aiVisible && (
                      <WellbeingHubPanel
                        tab={wellbeingTab}
                        onTabChange={selectWellbeingTab}
                        pomo={pomo}
                        onClose={() => {
                          setWellbeingOpen(false);
                          setBreathPinned(false);
                        }}
                        formatTime={formatTimerTime}
                        breathContent={
                          <Suspense fallback={null}>
                            <BreathPanel
                              pinned={breathPinned}
                              onTogglePin={() => setBreathPinned((v) => !v)}
                              onClose={() => {
                                setWellbeingOpen(false);
                                setBreathPinned(false);
                              }}
                            />
                          </Suspense>
                        }
                        soundscapeContent={
                          <Suspense fallback={null}>
                            <SoundscapePanel onOpenStore={() => void openStoreWindow()} />
                          </Suspense>
                        }
                      />
                    )}

                    {showConnections && !aiVisible && !wellbeingVisible && (
                      <Suspense fallback={null}>
                        <ConnectionsView
                          kind={ccView}
                          onBack={() => setCcView('main')}
                          onOpenWindowsSettings={() => { invoke(ccView === 'wifi' ? 'open_wifi_settings' : ccView === 'audio' ? 'open_sound_settings' : 'open_bluetooth_settings'); }}
                        />
                      </Suspense>
                    )}

                    <div style={{ display: showConnections || aiVisible || wellbeingVisible ? 'none' : 'contents' }}>
                    {ccPage === CC_PAGE_MAIN ? (
                    <div className="cc-page cc-page-main">
                    {/* Pills Grid */}
                    <div className="cc-pills-grid" style={ccResolved.tiles.length ? undefined : { display: 'none' }}>
                      {/* Wi-Fi Pill */}
                      <div
                        className={`cc-pill-tile ${showLan || wifiEnabled ? 'active' : ''}`}
                        style={ccStyle("tiles", "network")}
                        onClick={(e) => { e.stopPropagation(); if (showLan) invoke('open_ethernet_settings'); else toggleWifi(); }}
                        onContextMenu={handleWifiRightClick}
                      >
                        <div className="cc-pill-icon-wrapper">
                          {showLan ? <EthernetIcon /> : <WifiIcon enabled={wifiEnabled} connected={wifiConnected} />}
                        </div>
                        <div className="cc-pill-info">
                          <span className="cc-pill-title">{showLan ? t('cc.ethernet') : t('cc.wifi')}</span>
                          <span className="cc-pill-status">{showLan ? t('connections.connected') : wifiStatus === null ? '…' : !wifiEnabled ? t('common.off') : wifiConnected ? t('connections.connected') : t('cc.notConnected')}</span>
                        </div>
                        {!settingsLegacyMode && !showLan && (
                          <span className="cc-pill-more" title={t("cc.networks")} onClick={(e) => { e.stopPropagation(); setCcView('wifi'); }}>›</span>
                        )}
                      </div>

                      {/* Dock Mode Pill */}
                      <div
                        className={`cc-pill-tile ${dockMode === 'fixed' ? 'active' : ''}`}
                        style={ccStyle("tiles", "dock-mode")}
                        onClick={toggleDockModeSetting}
                      >
                        <div className="cc-pill-icon-wrapper">
                          <DockIcon />
                        </div>
                        <div className="cc-pill-info">
                          <span className="cc-pill-title">{t("cc.dockMode")}</span>
                          <span className="cc-pill-status">{dockMode === 'fixed' ? t('common.fixed') : dockMode === 'smart' ? t('common.smart') : t('common.peek')}</span>
                        </div>
                      </div>

                      {/* Bluetooth Pill */}
                      <div
                        className={`cc-pill-tile ${bluetoothEnabled ? 'active' : ''}`}
                        style={ccStyle("tiles", "bluetooth")}
                        onClick={(e) => { e.stopPropagation(); toggleBluetooth(); }}
                        onContextMenu={handleBluetoothRightClick}
                      >
                        <div className="cc-pill-icon-wrapper">
                          <BluetoothIcon />
                        </div>
                        <div className="cc-pill-info">
                          <span className="cc-pill-title">{t("cc.bluetooth")}</span>
                          <span className="cc-pill-status">{bluetoothEnabled ? t('common.on') : t('common.off')}</span>
                        </div>
                        {!settingsLegacyMode && (
                          <span className="cc-pill-more" title={t("cc.devices")} onClick={(e) => { e.stopPropagation(); setCcView('bluetooth'); }}>›</span>
                        )}
                      </div>

                      {/* Notch Mode Pill */}
                      <div
                        className={`cc-pill-tile ${notchMode === 'fixed' ? 'active' : ''}`}
                        style={ccStyle("tiles", "notch-mode")}
                        onClick={toggleNotchModeSetting}
                      >
                        <div className="cc-pill-icon-wrapper">
                          <NotchIcon />
                        </div>
                        <div className="cc-pill-info">
                          <span className="cc-pill-title">{t("cc.notchMode")}</span>
                          <span className="cc-pill-status">{notchMode === 'fixed' ? t('common.fixed') : notchMode === 'smart' ? t('common.smart') : t('common.peek')}</span>
                        </div>
                      </div>
                    </div>

                    {/* Circular Actions Row */}
                    <div className="cc-circular-actions-row">
                      <button
                        className={`cc-circular-btn ai-btn${aiOpen ? ' active' : ''}`}
                        style={{ order: -1, "--kiro-ai-accent": aiAccent } as React.CSSProperties}
                        {...tip(t("ai.open"))}
                        onClick={(e) => {
                          e.stopPropagation();
                          setWellbeingOpen(false);
                          setBreathPinned(false);
                          setAiOpen(true);
                          setAiError(null);
                          // Prime DNS + TLS now: the user is about to type, and
                          // the first question should not wait for a handshake.
                          invoke("ai_warm").catch(() => {});
                          if (aiProvider !== "claude" && !aiHasKey(aiProvider)) openAiSetup(aiProvider);
                        }}
                      >
                        <AiProviderIcon provider={aiProvider} />
                      </button>
                      <button
                        className={`cc-circular-btn ${pomo.hasStarted ? `pomo-btn-active is-${pomo.phase}` : ''} ${wellbeingOpen ? 'active' : ''}`}
                        {...tip(t("cc.wellbeingTip"))}
                        onClick={(e) => {
                          e.stopPropagation();
                          setAiOpen(false);
                          setCcView('main');
                          setWellbeingOpen((v) => {
                            if (v) setBreathPinned(false);
                            return !v;
                          });
                        }}
                      >
                        <WellbeingHubIcon
                          active={pomo.hasStarted}
                          running={pomo.running}
                          phase={pomo.phase}
                          progress={pomoProgressRatio}
                        />
                      </button>
                      <button
                        className={`cc-circular-btn ${dndActive ? 'active' : ''}`}
                        style={ccStyle("buttons", "dnd")}
                        {...tip(t("cc.dnd"))}
                        onClick={(e) => {
                          e.stopPropagation();
                          pomo.notifyManualDndToggle();
                          void toggleDnd();
                        }}
                      >
                        <MoonIcon />
                      </button>
                      <button
                        className={`cc-circular-btn ${batterySaverEnabled ? 'active' : ''}`}
                        style={ccStyle("buttons", "battery-saver")}
                        {...tip(t("cc.batterySaver"))}
                        onClick={(e) => { e.stopPropagation(); void toggleBatterySaver(); }}
                      >
                        <BatterySaverIcon />
                      </button>
                      <button
                        className={`cc-circular-btn pdrop-shortcut-btn${phoneDropActive ? ' active' : ''}`}
                        {...tip(t("drop.openTip"))}
                        onClick={(e) => {
                          e.stopPropagation();
                          setAiOpen(false);
                          setWellbeingOpen(false);
                          setBreathPinned(false);
                          setWidgetTip(null);
                          setCcView('main');
                          setPhoneDropPinned(true);
                          setCcPage(CC_PAGE_PDROP);
                        }}
                      >
                        <QrCode size={15} strokeWidth={2} />
                        {phoneDropActive && <span className="pdrop-live-dot" aria-hidden="true" />}
                      </button>
                      <button
                        className="cc-circular-btn"
                        style={ccStyle("buttons", "tray")}
                        {...tip(t("cc.tray"))}
                        onClick={(e) => { e.stopPropagation(); invoke("open_tray_window"); }}
                      >
                        <TrayIcon />
                      </button>
                      <button
                        className="cc-circular-btn"
                        style={ccStyle("buttons", "notifications")}
                        {...tip(t("cc.notifications"))}
                        onClick={(e) => { e.stopPropagation(); invoke("open_notification_center"); }}
                      >
                        <BellIcon />
                      </button>
                      <button
                        className="cc-circular-btn"
                        style={ccStyle("buttons", "settings")}
                        {...tip(t("cc.settings"))}
                        onClick={(e) => { e.stopPropagation(); openSettingsWindow(); }}
                      >
                        <SettingsIcon />
                      </button>
                    </div>

                    {/* Classic Sliders Area */}
                    <div className="cc-classic-sliders-area" style={ccResolved.sliders.length ? undefined : { display: 'none' }}>
                      {/* Volume Slider */}
                      <div className="cc-classic-slider-row" style={ccStyle("sliders", "volume")} onWheel={handleVolumeWheel}>
                        <div
                          className={`cc-classic-slider-label${settingsLegacyMode ? '' : ' clickable'}`}
                          title={settingsLegacyMode ? undefined : t('cc.outputDevice')}
                          onClick={settingsLegacyMode ? undefined : (e) => { e.stopPropagation(); setCcView('audio'); }}
                        >
                          <VolumeLowIcon style={{ opacity: 0.5 }} />
                          <span>{t("cc.volume")}</span>
                          {!settingsLegacyMode && <span className="cc-label-more">›</span>}
                        </div>
                        <div className="cc-classic-slider-track">
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            value={displayVolume}
                            onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            className="cc-classic-input"
                          />
                          <div className="cc-classic-fill" style={{ width: `${displayVolume * 100}%` }} />
                        </div>
                        <span className="cc-classic-percentage">{Math.round(displayVolume * 100)}%</span>
                      </div>

                      {/* Brightness Slider */}
                      <div className="cc-classic-slider-row" style={ccStyle("sliders", "brightness")} onWheel={handleBrightnessWheel}>
                        <div className="cc-classic-slider-label">
                          <BrightnessLowIcon />
                          <span>{t("cc.brightness")}</span>
                        </div>
                        <div className="cc-classic-slider-track">
                          <input
                            type="range"
                            min="0"
                            max="100"
                            step="1"
                            value={currentBrightness}
                            onChange={(e) => handleBrightnessChange(parseInt(e.target.value))}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            className="cc-classic-input"
                          />
                          <div className="cc-classic-fill" style={{ width: `${currentBrightness}%` }} />
                        </div>
                        <span className="cc-classic-percentage">{currentBrightness}%</span>
                      </div>
                    </div>
                    </div>
                    ) : ccPage === CC_PAGE_JARVIS ? (
                    <div className="cc-page cc-page-jarvis">
                      <Suspense
                        fallback={
                          <div className="jarvis-loading">{t("jarvis.status.connecting")}</div>
                        }
                      >
                        <NotchJarvis
                          pinned={jarvisPinned}
                          onTogglePin={() => setJarvisPinned((v) => !v)}
                          onClose={() => {
                            setJarvisPinned(false);
                            setJarvisBusy(false);
                            setJarvisInputFocused(false);
                            setCcPage(CC_PAGE_MAIN);
                          }}
                          onOpenStore={() => {
                            setJarvisPinned(false);
                            setJarvisInputFocused(false);
                            void openStoreWindow();
                          }}
                          onBusyChange={setJarvisBusy}
                          onInputFocusChange={setJarvisInputFocused}
                          actionHooks={{
                            onStartTimer: (sec) => {
                              startTimerSeconds(sec);
                            },
                            onOpenPomodoro: () => {
                              setJarvisPinned(false);
                              setJarvisInputFocused(false);
                              setWellbeingTab("pomodoro");
                              setWellbeingOpen(true);
                            },
                            onToggleWidget: (id) => {
                              toggleDesktopWidget(id);
                            },
                            onDndChange: (en) => setDndActive(en),
                            onVolumeChange: (val) => setVolume(val),
                            onBrightnessChange: (val) => setCurrentBrightness(val),
                            onSetTheme: (theme) => {
                              if (!entitlementHasTheme(getEntitlements(), theme)) return false;
                              setSeasonTheme(theme);
                              invoke("save_setting", { key: SEASON_SETTING, value: theme }).catch(() => {});
                              return true;
                            },
                            onSetStyle: (style) => {
                              if (style === "noir" && !entitlementHasLifetime(getEntitlements())) return false;
                              localStorage.setItem("kiro-theme-style", style);
                              invoke("save_setting", { key: "kiro-theme-style", value: style }).catch(() => {});
                              const op = STYLE_OPACITY[style];
                              if (op !== undefined) {
                                localStorage.setItem("kiro-theme-opacity", String(op));
                                invoke("save_setting", { key: "kiro-theme-opacity", value: String(op) }).catch(() => {});
                              }
                              return true;
                            },
                            onSoundscape: (channel, enabled) => {
                              if (!enabled || channel === "all") {
                                if (!enabled) soundscapeEngine.stopAll();
                                else if (entitlementHasLifetime(getEntitlements())) soundscapeEngine.start();
                                else soundscapeEngine.startPreview(15_000);
                                return;
                              }
                              soundscapeEngine.toggleChannel(channel, true);
                              if (!entitlementHasLifetime(getEntitlements())) {
                                soundscapeEngine.startPreview(15_000);
                              }
                            },
                            onOpenDrop: () => {
                              setJarvisPinned(false);
                              setJarvisInputFocused(false);
                              setCcView('main');
                              setShelfPinned(true);
                              setCcPage(CC_PAGE_SHELF);
                            },
                            onOpenPhoneDrop: () => {
                              setJarvisPinned(false);
                              setJarvisInputFocused(false);
                              setCcView('main');
                              setShelfPinned(false);
                              setPhoneDropPinned(true);
                              setCcPage(CC_PAGE_PDROP);
                            },
                          }}
                          contextSnapshot={{
                            battery: batteryLevel,
                            volume: Math.round(displayVolume * 100),
                            brightness: currentBrightness,
                            wifi: wifiEnabled,
                            bluetooth: bluetoothEnabled,
                            dnd: dndActive,
                            mediaTitle: mediaInfo.title,
                            mediaArtist: mediaInfo.artist,
                            mediaPlaying: isPlaying,
                          }}
                        />
                      </Suspense>
                    </div>
                    ) : ccPage === CC_PAGE_SHELF ? (
                    <div className="cc-page cc-page-shelf">
                      <NotchShelf
                        panelRef={shelf.panelRef}
                        items={shelf.items}
                        dropActive={shelf.dropActive}
                        dropConvertible={shelf.dropConvertible}
                        dropZone={shelf.dropZone}
                        convertSession={shelf.convertSession}
                        converting={shelf.converting}
                        convertError={shelf.convertError}
                        compressOpen={shelf.compressOpen}
                        onCompressOpenChange={shelf.setCompressOpen}
                        onConvert={shelf.runConvert}
                        onCancelConvert={shelf.cancelConvert}
                        onOpenConvertForItem={shelf.openConvertForItem}
                        onPickImages={(paths) => shelf.openConvertSession(paths)}
                        onPickerOpenChange={setShelfPickerOpen}
                        onSaveItem={shelf.saveItem}
                        onReorder={shelf.reorder}
                        onRemove={shelf.remove}
                        onClear={shelf.clear}
                        pinned={shelfPinned}
                        onTogglePin={() => setShelfPinned((v) => !v)}
                        onClose={() => {
                          setShelfPinned(false);
                          setShelfPickerOpen(false);
                          setCcPage(CC_PAGE_MAIN);
                        }}
                        onDragOutStart={() => {
                          clearTimeout(shelfCollapseTimer.current);
                          shelfDrag.current.active = true;
                        }}
                        onDragOutEnd={() => {
                          shelfDrag.current = { active: false, until: Date.now() + 2500 };
                          deferShelfCollapse();
                        }}
                        onSendToPhone={(paths) => {
                          void invoke("phone_drop_lan_add_files", { paths })
                            .then(() => {
                              setShelfPinned(false);
                              setPhoneDropActive(true);
                              setPhoneDropPinned(true);
                              setCcView('main');
                              setCcPage(CC_PAGE_PDROP);
                              setKiroMode('command-center');
                              setIsHovered(true);
                            })
                            .catch(() => {});
                        }}
                      />
                    </div>
                    ) : ccPage === CC_PAGE_PDROP ? (
                    <div className="cc-page cc-page-pdrop">
                      <Suspense fallback={null}>
                        <NotchPhoneDrop
                          pinned={phoneDropPinned}
                          onTogglePin={() => setPhoneDropPinned((v) => !v)}
                          onClose={() => {
                            setPhoneDropPinned(false);
                            setPhoneDropPickerOpen(false);
                            setPhoneDropInputFocused(false);
                            setCcPage(CC_PAGE_MAIN);
                          }}
                          onOpenStore={() => {
                            setPhoneDropPinned(false);
                            setPhoneDropInputFocused(false);
                            void openStoreWindow();
                          }}
                          onPickerOpenChange={setPhoneDropPickerOpen}
                          onInputFocusChange={setPhoneDropInputFocused}
                          onActiveChange={setPhoneDropActive}
                        />
                      </Suspense>
                    </div>
                    ) : (
                    <div className="cc-page cc-page-system">
                      <div className="cc-widget-header">
                        <div className="cc-widget-header-left">
                          <span className="cc-widget-title">{powerHint ?? t("cc.widgets.title")}</span>
                          {!powerHint && desktopWidgets.enabled.length > 0 && (
                            <span className="cc-widget-badge">
                              {t("cc.widgets.activeCount", { n: desktopWidgets.enabled.length })}
                            </span>
                          )}
                        </div>
                        <div className="cc-widget-header-right">
                          <button
                            type="button"
                            className={`cc-mixer-header-pill${desktopWidgets.enabled.includes("mixer") ? " is-active" : ""}`}
                            title={
                              desktopWidgets.enabled.includes("mixer")
                                ? `${t("cc.widgets.onScreen")} · ${t("cc.widgets.resetHint")}`
                                : t("widget.mixer.tip")
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleDesktopWidget("mixer");
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (desktopWidgets.enabled.includes("mixer")) {
                                resetDesktopWidgetPos("mixer");
                              }
                            }}
                          >
                            {desktopWidgets.enabled.includes("mixer") && (
                              <span className="cc-mixer-header-dot" aria-hidden="true" />
                            )}
                            <SlidersHorizontal size={10.5} strokeWidth={2.2} />
                            <span>{t("widget.mixer")}</span>
                          </button>
                          {!powerHint && desktopWidgets.enabled.length > 0 && (
                            <button
                              type="button"
                              className="cc-widget-clear-btn"
                              onClick={(e) => { e.stopPropagation(); closeAllDesktopWidgets(); }}
                            >
                              {t("cc.widgets.closeAll")}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="cc-widget-grid">
                        {DESKTOP_WIDGETS.filter((w) => !w.headerOnly).map((w) => {
                          const active = desktopWidgets.enabled.includes(w.id);
                          return (
                            <button
                              key={w.id}
                              type="button"
                              className={`cc-widget-tile${active ? " is-active" : ""}`}
                              title={active ? `${t("cc.widgets.onScreen")} · ${t("cc.widgets.resetHint")}` : t(w.titleKey)}
                              onClick={(e) => { e.stopPropagation(); toggleDesktopWidget(w.id); }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (active) resetDesktopWidgetPos(w.id);
                              }}
                            >
                              {active && <span className="cc-widget-tile-dot" aria-hidden="true" />}
                              {renderDesktopWidgetIcon(w.id)}
                              <span className="cc-widget-tile-label">{t(w.titleKey)}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="cc-power-strip" onMouseLeave={() => setPowerHint(null)}>
                        {powerConfirm ? (
                          <div className="cc-power-confirm">
                            <span className="cc-power-confirm-text">
                              {powerConfirm === "sleep"
                                ? t("cc.power.confirmSleep")
                                : powerConfirm === "restart"
                                  ? t("cc.power.confirmRestart")
                                  : t("cc.power.confirmShutdown")}
                            </span>
                            <div className="cc-power-confirm-actions">
                              <button
                                type="button"
                                className="cc-pwr-confirm-btn"
                                onClick={(e) => { e.stopPropagation(); setPowerConfirm(null); }}
                              >
                                {t("cc.power.confirmCancel")}
                              </button>
                              <button
                                type="button"
                                className={`cc-pwr-confirm-btn is-yes${powerConfirm === "sleep" ? " is-sleep" : ""}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const action = powerConfirm;
                                  setPowerConfirm(null);
                                  invoke("system_power_action", { action }).catch(() => {});
                                }}
                              >
                                {t("cc.power.confirmYes")}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="cc-power-group">
                              <button
                                type="button"
                                className="cc-pwr-btn"
                                aria-label={t("cc.power.lock")}
                                title={t("cc.power.lock")}
                                onMouseEnter={() => setPowerHint(t("cc.power.lock"))}
                                onClick={(e) => { e.stopPropagation(); invoke("system_power_action", { action: "lock" }).catch(() => {}); }}
                              >
                                <Lock size={13} strokeWidth={2} />
                              </button>
                              <button
                                type="button"
                                className="cc-pwr-btn"
                                aria-label={t("cc.power.sleep")}
                                title={t("cc.power.sleep")}
                                onMouseEnter={() => setPowerHint(t("cc.power.sleep"))}
                                onClick={(e) => { e.stopPropagation(); setPowerConfirm("sleep"); }}
                              >
                                <Moon size={13} strokeWidth={2} />
                              </button>
                              <button
                                type="button"
                                className="cc-pwr-btn"
                                aria-label={t("cc.power.pcRestart")}
                                title={t("cc.power.pcRestart")}
                                onMouseEnter={() => setPowerHint(t("cc.power.pcRestart"))}
                                onClick={(e) => { e.stopPropagation(); setPowerConfirm("restart"); }}
                              >
                                <RotateCw size={13} strokeWidth={2} />
                              </button>
                              <button
                                type="button"
                                className="cc-pwr-btn is-danger"
                                aria-label={t("cc.power.pcShutdown")}
                                title={t("cc.power.pcShutdown")}
                                onMouseEnter={() => setPowerHint(t("cc.power.pcShutdown"))}
                                onClick={(e) => { e.stopPropagation(); setPowerConfirm("shutdown"); }}
                              >
                                <Power size={13} strokeWidth={2} />
                              </button>
                            </div>

                            <span className="cc-power-sep" aria-hidden="true" />

                            <button
                              type="button"
                              className={`cc-pwr-btn${keepAwake ? " is-awake" : ""}`}
                              aria-label={t("cc.caffeine.title")}
                              title={t("cc.caffeine.tip")}
                              onMouseEnter={() => setPowerHint(keepAwake ? t("cc.caffeine.onLong") : t("cc.caffeine.tip"))}
                              onClick={(e) => { e.stopPropagation(); toggleKeepAwake(); }}
                              onContextMenu={cycleKeepAwakeTimer}
                            >
                              <Coffee size={13} strokeWidth={2} />
                              {keepAwake && <span className="cc-pwr-label">{keepAwakeBadgeLabel}</span>}
                            </button>

                            <span className="cc-power-sep" aria-hidden="true" />

                            <div className="cc-power-group">
                              <button
                                type="button"
                                className="cc-pwr-btn"
                                aria-label={t("cc.power.kiroRestart")}
                                title={t("cc.power.kiroRestart")}
                                onMouseEnter={() => setPowerHint(t("cc.power.kiroRestart"))}
                                onClick={(e) => { e.stopPropagation(); invoke("restart_kiro"); }}
                              >
                                <RefreshCw size={12.5} strokeWidth={2} />
                                <span className="cc-pwr-label">Kiro</span>
                              </button>
                              <button
                                type="button"
                                className="cc-pwr-btn is-danger"
                                aria-label={t("cc.power.kiroQuit")}
                                title={t("cc.power.kiroQuit")}
                                onMouseEnter={() => setPowerHint(t("cc.power.kiroQuit"))}
                                onClick={(e) => { e.stopPropagation(); invoke("quit_kiro"); }}
                              >
                                <LogOut size={13} strokeWidth={2} />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                    )}
                    </div>
                    {!showConnections && !aiVisible && !wellbeingVisible && (
                      <>
                        <button
                          type="button"
                          className="cc-pager-arrow is-left"
                          aria-label={t("cc.prevPage")}
                          title={t("cc.prevPage")}
                          onClick={(e) => { e.stopPropagation(); goCcPage(-1); }}
                        >
                          <ChevronLeft size={14} strokeWidth={2.2} />
                        </button>
                        <button
                          type="button"
                          className="cc-pager-arrow is-right"
                          aria-label={t("cc.nextPage")}
                          title={t("cc.nextPage")}
                          onClick={(e) => { e.stopPropagation(); goCcPage(1); }}
                        >
                          <ChevronRight size={14} strokeWidth={2.2} />
                        </button>
                        <div className="cc-pager-dots" role="tablist" aria-label={t("cc.pages")}>
                          {Array.from({ length: CC_PAGE_COUNT }, (_, index) => (
                            <button
                              key={index}
                              type="button"
                              role="tab"
                              aria-selected={ccPage === index}
                              aria-label={t("cc.pageLabel", { n: index + 1 })}
                              className={`cc-pager-dot${ccPage === index ? ' active' : ''}`}
                              onClick={(e) => { e.stopPropagation(); setCcView('main'); setPhoneDropPinned(false); setShelfPinned(index === CC_PAGE_SHELF); setCcPage(index); }}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence>
                {kiroMode === 'shelf' && (
                  <motion.div
                    key="shelf"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                  >
                    <NotchShelf
                      panelRef={shelf.panelRef}
                      items={shelf.items}
                      dropActive={shelf.dropActive}
                      dropConvertible={shelf.dropConvertible}
                      dropZone={shelf.dropZone}
                      convertSession={shelf.convertSession}
                      converting={shelf.converting}
                      convertError={shelf.convertError}
                      compressOpen={shelf.compressOpen}
                      onCompressOpenChange={shelf.setCompressOpen}
                      onConvert={shelf.runConvert}
                      onCancelConvert={shelf.cancelConvert}
                      onOpenConvertForItem={shelf.openConvertForItem}
                      onSaveItem={shelf.saveItem}
                      onReorder={shelf.reorder}
                      onRemove={shelf.remove}
                      onClear={shelf.clear}
                      onDragOutStart={() => {
                        clearTimeout(shelfCollapseTimer.current);
                        shelfDrag.current.active = true;
                      }}
                      onDragOutEnd={() => {
                        shelfDrag.current = { active: false, until: Date.now() + 2500 };
                        deferShelfCollapse();
                      }}
                      onSendToPhone={(paths) => {
                        void invoke("phone_drop_lan_add_files", { paths })
                          .then(() => {
                            setPhoneDropActive(true);
                            setPhoneDropPinned(true);
                            setCcView('main');
                            setCcPage(CC_PAGE_PDROP);
                            setKiroMode('command-center');
                            setIsHovered(true);
                          })
                          .catch(() => {});
                      }}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence>
                {kiroMode === 'tour' && (
                  <motion.div
                    key="tour"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                  >
                    <Suspense fallback={null}>
                      <NotchTour
                        step={tourStep}
                        onStep={setTourStep}
                        onClose={closeTour}
                        onAction={(id) => {
                          closeTour();
                          if (id === 'control-center') setKiroMode('command-center');
                          else openSettingsWindow();
                        }}
                      />
                    </Suspense>
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence>
                {kiroMode === 'whats-new' && (
                  <motion.div
                    key="whats-new"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                  >
                    <Suspense fallback={null}>
                      <NotchWhatsNew
                        version={whatsNewVersion}
                        onClose={closeWhatsNew}
                        onOpenStore={() => {
                          closeWhatsNew();
                          void openStoreWindow();
                        }}
                      />
                    </Suspense>
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence>
                {kiroMode === 'agent' && agentActivity && (
                  <motion.div
                    key="agent-panel"
                    className="agent-panel"
                    onClick={e => e.stopPropagation()}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    transition={{ duration: 0.18, delay: 0.22 }}
                  >
                    <AgentPanel
                      activity={agentActivity}
                      onOpen={() => { if (agentActivity.window) invoke('focus_agent_window', { window: agentActivity.window }).catch(() => { }); }}
                      onDismiss={() => { setAgentActivity(null); setKiroMode('status'); }}
                      onAnswer={(allow) => {
                        if (agentActivity.ask) invoke('agent_answer', { id: agentActivity.ask.id, allow }).catch(() => { });
                        setAgentActivity({ ...agentActivity, state: 'working', ask: undefined });
                        setKiroMode('status');
                      }}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Calendar & Timer Split View */}
              <AnimatePresence>
                {isCalendarMode && (
                  <motion.div
                    className="calendar-timer-content split-view"
                    onClick={e => e.stopPropagation()} /* Block mode switches when clicking inside */
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                  >
                    {calendarColumn && (
                      <div className="calendar-column">
                        <NotchCalendar caldav={caldav} hour12={!timeFormat24h} />
                      </div>
                    )}

                    {showClockColumn && (
                      <NotchClock
                        timerEnabled={settingsTimerEnabled}
                        stopwatchEnabled={settingsStopwatchEnabled}
                        solo={!calendarColumn}
                        timerSeconds={timerSeconds}
                        isTimerRunning={isTimerRunning}
                        formatTimerTime={formatTimerTime}
                        onStartTimer={startTimerSeconds}
                        onToggleTimer={toggleTimer}
                        onResetTimer={resetTimer}
                        stopwatch={stopwatch}
                      />
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

            </motion.div>
          )}
        </AnimatePresence>

        {showTimerProgressBar && (
          <NotchProgressBorder
            progress={timerProgressPercent}
            topRadius={isImpacted && !notchBottomRight ? 0 : 18}
            flare={notchBottomRight ? 0 : (isImpacted ? 13 : 0)}
            bottomRadius={isCalendarMode ? 28 : 18}
            closed={notchBottomRight}
            paused={!isTimerRunning}
            finished={isTimerFinished}
            title={`${formatTimerTime(timerSeconds)} (${Math.round(timerProgressRatio * 100)}%)`}
          />
        )}

        {!showTimerProgressBar && settingsTimerProgressEnabled && pomo.hasStarted && (
          <NotchProgressBorder
            progress={pomoProgressPercent}
            topRadius={isImpacted && !notchBottomRight ? 0 : 18}
            flare={notchBottomRight ? 0 : (isImpacted ? 13 : 0)}
            bottomRadius={isCalendarMode ? 28 : 18}
            closed={notchBottomRight}
            paused={!pomo.running}
            finished={false}
            variant={pomo.phase === 'focus' ? 'pomo-focus' : 'pomo-break'}
            title={`${pomo.phase === 'focus' ? t("cc.pomo.phaseFocus") : t("cc.pomo.phaseBreak")} · ${formatTimerTime(pomo.remainingSec)}`}
          />
        )}

      </motion.div>
    </div>

    </div>
  );
}

function BluetoothIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 6.5l11 11L12 23V1l5.5 5.5-11 11" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.9 }}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function BrightnessLowIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.5 }}>
      <circle cx="12" cy="12" r="5" fill="currentColor" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

// Real brand marks, so the AI button and panel show the actual assistant
// instead of a generic glyph: Claude's starburst, OpenAI's knot and Gemini's
// four-point sparkle.
function ClaudeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z" />
    </svg>
  );
}

function OpenAiIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden="true">
      <path d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z" />
    </svg>
  );
}

function GeminiIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id="kiro-gemini-gradient" x1="2" y1="22" x2="22" y2="2" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4285F4" />
          <stop offset="0.5" stopColor="#9B72CB" />
          <stop offset="1" stopColor="#D96570" />
        </linearGradient>
      </defs>
      <path
        fill="url(#kiro-gemini-gradient)"
        d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z"
      />
    </svg>
  );
}

function OpenRouterIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.778 1.844v1.919q-.569-.026-1.138-.032-.708-.008-1.415.037c-1.93.126-4.023.728-6.149 2.237-2.911 2.066-2.731 1.95-4.14 2.75-.396.223-1.342.574-2.185.798-.841.225-1.753.333-1.751.333v4.229s.768.108 1.61.333c.842.224 1.789.575 2.185.799 1.41.798 1.228.683 4.14 2.75 2.126 1.509 4.22 2.11 6.148 2.236.88.058 1.716.041 2.555.005v1.918l7.222-4.168-7.222-4.17v2.176c-.86.038-1.611.065-2.278.021-1.364-.09-2.417-.357-3.979-1.465-2.244-1.593-2.866-2.027-3.68-2.508.889-.518 1.449-.906 3.822-2.59 1.56-1.109 2.614-1.377 3.978-1.466.667-.044 1.418-.017 2.278.02v2.176L24 6.014Z" />
    </svg>
  );
}

function GroqIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 33 33" fill="currentColor" aria-hidden="true">
      <path d="m18.445 4.406-9.468 13.74 7.341.665-1.69 9.578 9.469-13.74-7.342-.664 1.69-9.579Z" />
    </svg>
  );
}

function DeepSeekIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M23.748 4.651c-.254-.124-.364.113-.512.233-.051.04-.094.09-.137.137-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.155-.708-.311-.955-.65-.172-.24-.219-.509-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.094.172.187.129.323-.082.28-.18.553-.266.833-.055.179-.137.218-.328.14a5.5 5.5 0 0 1-1.737-1.179c-.857-.828-1.631-1.743-2.597-2.46a12 12 0 0 0-.689-.47c-.985-.957.13-1.743.387-1.836.27-.098.094-.433-.778-.428-.872.003-1.67.295-2.687.685a3 3 0 0 1-.465.136 9.6 9.6 0 0 0-2.883-.101c-1.885.21-3.39 1.1-4.497 2.622C.082 8.776-.231 10.854.152 13.02c.403 2.284 1.568 4.175 3.36 5.653 1.857 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.132-.284 4.994-1.86.47.234.962.328 1.78.398.629.058 1.235-.031 1.705-.129.735-.155.684-.836.418-.961-2.155-1.004-1.682-.595-2.112-.926 1.095-1.295 2.768-3.598 3.284-6.733.05-.346.115-.834.108-1.114-.004-.171.035-.238.23-.257a4.2 4.2 0 0 0 1.545-.475c1.397-.763 1.96-2.016 2.093-3.517.02-.23-.004-.467-.247-.588M11.58 18.168c-2.088-1.642-3.101-2.183-3.52-2.16-.39.024-.32.472-.234.763.09.288.207.487.371.74.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.168-1.361-.801-2.5-1.86-3.301-3.306-.775-1.393-1.225-2.888-1.299-4.482-.02-.385.094-.522.477-.592a4.7 4.7 0 0 1 1.53-.038c2.131.311 3.946 1.264 5.467 2.774.868.86 1.525 1.887 2.202 2.89.72 1.066 1.494 2.082 2.48 2.915.348.291.626.513.892.677-.802.09-2.14.109-3.055-.615zm1.001-6.44a.306.306 0 0 1 .415-.287.3.3 0 0 1 .113.074.3.3 0 0 1 .086.214c0 .17-.136.307-.308.307a.303.303 0 0 1-.306-.307m3.11 1.596c-.2.081-.4.151-.591.16a1.25 1.25 0 0 1-.798-.254c-.274-.23-.47-.358-.551-.758a1.7 1.7 0 0 1 .015-.588c.07-.327-.007-.537-.238-.727-.188-.156-.426-.199-.689-.199a.6.6 0 0 1-.254-.078.253.253 0 0 1-.114-.358 1 1 0 0 1 .192-.21c.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.392.451.462.576.685.915.176.264.336.536.446.848.066.194-.02.353-.25.45" />
    </svg>
  );
}

function MistralIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.143 3.429v3.428h-3.429v3.429h-3.428V6.857H6.857V3.43H3.43v13.714H0v3.428h10.286v-3.428H6.857v-3.429h3.429v3.429h3.429v-3.429h3.428v3.429h-3.428v3.428H24v-3.428h-3.43V3.429z" />
    </svg>
  );
}

function FreebuffIcon() {
  // Freebuff's brand mark: two nested "Γ" bars forming an F, taken from the
  // wordmark on freebuff.com.
  return (
    <svg width="18" height="18" viewBox="0 0 78 104" fill="currentColor" aria-hidden="true">
      <path d="M0 31.07C0 25.57 0 22.4 .71 19.73C1.61 16.33 3.59 14.35 6.98 13.45C9.66 12.74 12.83 12.74 18.33 12.74L67.53 12.74C70.43 12.74 72.1 12.74 73.5 13.12C75.29 13.59 76.33 14.63 76.8 16.42C77.18 17.82 77.18 19.49 77.18 22.39C77.18 25.28 77.18 26.95 76.8 28.36C76.33 30.15 75.29 31.19 73.5 31.66C72.1 32.04 70.43 32.04 67.53 32.04L22.67 32.04C20.81 32.04 19.3 33.55 19.3 35.41L19.3 80.28C19.3 83.18 19.3 84.85 18.92 86.25C18.45 88.04 17.4 89.08 15.62 89.55C14.21 89.93 12.54 89.93 9.65 89.93C6.75 89.93 5.08 89.93 3.68 89.55C1.89 89.08 .85 88.04 .38 86.25C0 84.85 0 83.18 0 80.28Z" />
      <path d="M25.08 50.37C25.08 46.61 25.08 44.44 25.58 42.6C26.18 40.29 27.54 38.93 29.86 38.32C31.69 37.83 33.86 37.83 37.63 37.83L54.03 37.83C56.92 37.83 58.59 37.83 60 38.2C61.78 38.68 62.82 39.72 63.3 41.5C63.67 42.91 63.67 44.58 63.67 47.48C63.67 50.37 63.67 52.04 63.3 53.45C62.82 55.23 61.78 56.28 60 56.75C58.59 57.12 56.92 57.12 54.03 57.12L47.76 57.12C45.89 57.12 44.38 58.64 44.38 60.5L44.38 80.28C44.38 83.18 44.38 84.85 44 86.25C43.53 88.04 42.49 89.08 40.7 89.55C39.29 89.93 37.63 89.93 34.73 89.93C31.84 89.93 30.17 89.93 28.76 89.55C26.97 89.08 25.93 88.04 25.46 86.25C25.08 84.85 25.08 83.18 25.08 80.28Z" />
    </svg>
  );
}

function XaiIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function PerplexityIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2v20M4.5 6.5l7.5 5 7.5-5M4.5 17.5l7.5-5 7.5 5" />
      <rect x="6" y="7" width="12" height="10" rx="1.5" />
    </svg>
  );
}

function AiProviderIcon({ provider }: { provider: string }) {
  if (provider === "openai") return <OpenAiIcon />;
  if (provider === "gemini") return <GeminiIcon />;
  if (provider === "openrouter") return <OpenRouterIcon />;
  if (provider === "groq") return <GroqIcon />;
  if (provider === "deepseek") return <DeepSeekIcon />;
  if (provider === "mistral") return <MistralIcon />;
  if (provider === "xai") return <XaiIcon />;
  if (provider === "perplexity") return <PerplexityIcon />;
  if (provider === "freebuff") return <FreebuffIcon />;
  return <ClaudeIcon />;
}

function DockIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="14" width="20" height="8" rx="2" />
      <line x1="6" y1="18" x2="6.01" y2="18" strokeWidth="3.5" strokeLinecap="round" />
      <line x1="10" y1="18" x2="10.01" y2="18" strokeWidth="3.5" strokeLinecap="round" />
      <line x1="14" y1="18" x2="14.01" y2="18" strokeWidth="3.5" strokeLinecap="round" />
      <line x1="18" y1="18" x2="18.01" y2="18" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

function NotchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 3h16a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M9 9v4a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V9" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9z" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function BatterySaverIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="7" width="16" height="10" rx="2" />
      <path d="M22 11v2" />
      <path d="M6 12h4l2-3v6l-2-3H6" />
    </svg>
  );
}

export default App;

