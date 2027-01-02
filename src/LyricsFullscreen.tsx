import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  AlignCenter,
  AlignLeft,
  Maximize2,
  Minimize2,
  Music,
  Palette,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from "lucide-react";
import { hexToHsl, initTheme } from "./theme";
import { effectForDate } from "./season";
import { useT } from "./i18n";
import type { LyricLine, LyricsResult } from "./components/SyncedLyrics";
import "./LyricsFullscreen.css";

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

type LyricsMode = "edit" | "kinetic" | "flow";
type BgColorMode = "auto" | "song" | "theme";

type ColorTriplet = [string, string, string];

// Compensate for SMTC + render pipeline latency so active phrase hits on the beat.
const BASE_LOOKAHEAD_MS = 480;
const SEEK_RESYNC_THRESHOLD_MS = 450;

function findActiveIdx(lines: LyricLine[], posMs: number, lookaheadMs: number): number {
  let idx = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time_ms <= posMs + lookaheadMs) {
      idx = i;
    } else {
      break;
    }
  }
  return idx;
}

function fmtTime(ms?: number): string {
  if (!ms || ms < 0 || !Number.isFinite(ms)) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

const THEME_GLOW_PALETTES: Record<string, ColorTriplet> = {
  maple: ["hsl(24, 92%, 52%)", "hsl(8, 86%, 48%)", "hsl(38, 92%, 54%)"],
  leaves: ["hsl(26, 88%, 50%)", "hsl(10, 80%, 46%)", "hsl(40, 88%, 52%)"],
  sakura: ["hsl(338, 86%, 64%)", "hsl(312, 74%, 58%)", "hsl(352, 88%, 68%)"],
  blossom: ["hsl(340, 82%, 64%)", "hsl(316, 70%, 58%)", "hsl(20, 86%, 64%)"],
  blush: ["hsl(336, 88%, 66%)", "hsl(352, 84%, 64%)", "hsl(308, 68%, 58%)"],
  christmas: ["hsl(355, 86%, 50%)", "hsl(148, 72%, 40%)", "hsl(40, 92%, 54%)"],
  arcane: ["hsl(258, 84%, 58%)", "hsl(220, 82%, 56%)", "hsl(42, 90%, 54%)"],
  snow: ["hsl(204, 92%, 60%)", "hsl(222, 84%, 62%)", "hsl(190, 86%, 58%)"],
  rain: ["hsl(206, 78%, 48%)", "hsl(194, 72%, 44%)", "hsl(220, 68%, 46%)"],
  aurora: ["hsl(162, 86%, 48%)", "hsl(198, 90%, 54%)", "hsl(276, 82%, 60%)"],
  celestial: ["hsl(238, 80%, 58%)", "hsl(268, 74%, 56%)", "hsl(42, 88%, 54%)"],
  reef: ["hsl(172, 72%, 44%)", "hsl(350, 90%, 66%)", "hsl(24, 94%, 58%)"],
  carbon: ["hsl(220, 16%, 32%)", "hsl(215, 22%, 48%)", "hsl(222, 18%, 22%)"],
  eclipse: ["hsl(224, 52%, 42%)", "hsl(240, 44%, 32%)", "hsl(210, 64%, 56%)"],
  marble: ["hsl(218, 22%, 62%)", "hsl(260, 16%, 54%)", "hsl(36, 40%, 60%)"],
  venom: ["hsl(126, 86%, 46%)", "hsl(152, 82%, 40%)", "hsl(268, 72%, 48%)"],
  bordeaux: ["hsl(350, 86%, 46%)", "hsl(12, 78%, 42%)", "hsl(324, 72%, 44%)"],
  tentacle: ["hsl(276, 84%, 54%)", "hsl(246, 78%, 50%)", "hsl(308, 78%, 52%)"],
  wave: ["hsl(198, 90%, 52%)", "hsl(218, 84%, 48%)", "hsl(176, 78%, 46%)"],
  minecraft: ["hsl(34, 92%, 54%)", "hsl(118, 68%, 44%)", "hsl(20, 88%, 50%)"],
  rdr: ["hsl(18, 88%, 48%)", "hsl(36, 86%, 50%)", "hsl(4, 78%, 44%)"],
  lotus: ["hsl(158, 78%, 44%)", "hsl(332, 78%, 62%)", "hsl(186, 72%, 48%)"],
  maestro: ["hsl(198, 92%, 56%)", "hsl(38, 92%, 54%)", "hsl(224, 82%, 56%)"],
  gilded: ["hsl(42, 92%, 54%)", "hsl(28, 88%, 50%)", "hsl(50, 88%, 52%)"],
  helios: ["hsl(32, 94%, 56%)", "hsl(16, 90%, 52%)", "hsl(48, 92%, 56%)"],
  onyx: ["hsl(222, 68%, 54%)", "hsl(40, 82%, 50%)", "hsl(264, 58%, 50%)"],
  mosaic: ["hsl(212, 88%, 58%)", "hsl(338, 82%, 60%)", "hsl(168, 78%, 50%)"],
};

function rgbToHsl01(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }
  return [h, s, l];
}

function getUserThemePalette(): ColorTriplet {
  const rawSeason = (localStorage.getItem("kiro-season-theme") || "auto").trim().toLowerCase();
  const season = rawSeason === "auto" || rawSeason === "" ? effectForDate() : rawSeason;
  if (rawSeason !== "off" && rawSeason !== "none" && THEME_GLOW_PALETTES[season]) {
    return THEME_GLOW_PALETTES[season];
  }
  const style = getComputedStyle(document.documentElement);
  const cssAccent =
    style.getPropertyValue("--kiro-accent").trim() ||
    style.getPropertyValue("--kiro-highlight").trim() ||
    localStorage.getItem("kiro-theme-accent-color") ||
    "#38bdf8";
  const hexMatch = cssAccent.match(/#[0-9a-f]{3,6}/i);
  const hsl = hexToHsl(hexMatch ? hexMatch[0] : "#38bdf8");
  const baseH = hsl.s < 12 ? 212 : hsl.h;
  const baseS = Math.max(66, Math.min(90, hsl.s < 12 ? 78 : hsl.s + 16));
  return [
    `hsl(${baseH}, ${baseS}%, 54%)`,
    `hsl(${(baseH + 42) % 360}, ${Math.max(62, baseS - 6)}%, 50%)`,
    `hsl(${(baseH + 318) % 360}, ${Math.max(62, baseS - 4)}%, 52%)`,
  ];
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Downscales album art ONCE onto a tiny 48x48 offscreen canvas for the ambient
 * backdrop AND extracts 3 vivid hue-separated colors + average chroma so
 * monochrome covers gracefully fall back to the user's Kiro theme glow.
 */
function analyzeAlbumArt(
  src: string,
): Promise<{ ambientUrl: string | null; colors: ColorTriplet | null; chroma: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const size = 48;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve({ ambientUrl: null, colors: null, chroma: 0 });
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        const bins = Array.from({ length: 12 }, () => ({ w: 0, hSum: 0, sSum: 0, lSum: 0 }));
        let chromaSum = 0;
        let chromaCount = 0;
        for (let y = 0; y < size; y += 2) {
          for (let x = 0; x < size; x += 2) {
            const idx = (y * size + x) * 4;
            const [h, s, l] = rgbToHsl01(data[idx], data[idx + 1], data[idx + 2]);
            if (l < 0.08 || l > 0.94) continue;
            chromaSum += s;
            chromaCount += 1;
            const midL = 1 - Math.abs(l - 0.5) * 1.65;
            const weight = Math.max(0.01, s * Math.max(0.12, midL));
            const binIdx = Math.floor(h / 30) % 12;
            const b = bins[binIdx];
            b.w += weight;
            b.hSum += h * weight;
            b.sSum += s * weight;
            b.lSum += l * weight;
          }
        }
        const chroma = chromaCount > 0 ? chromaSum / chromaCount : 0;
        const ranked = bins
          .map((b) => ({
            w: b.w,
            h: b.w > 0 ? Math.round(b.hSum / b.w) % 360 : 0,
            s: b.w > 0 ? b.sSum / b.w : 0.6,
            l: b.w > 0 ? b.lSum / b.w : 0.48,
          }))
          .filter((b) => b.w > 0)
          .sort((a, b) => b.w - a.w);

        let colors: ColorTriplet | null = null;
        if (ranked.length > 0) {
          const picked: typeof ranked = [];
          for (const cand of ranked) {
            if (
              picked.every((p) => {
                const diff = Math.abs(p.h - cand.h);
                return Math.min(diff, 360 - diff) >= 30;
              })
            ) {
              picked.push(cand);
              if (picked.length === 3) break;
            }
          }
          const primary = picked[0];
          const c1 = `hsl(${primary.h}, ${Math.round(clampNum(primary.s * 140, 62, 92))}%, ${Math.round(clampNum(primary.l * 100, 40, 58))}%)`;
          const p2 = picked[1] ?? { h: (primary.h + 38) % 360, s: primary.s, l: primary.l };
          const c2 = `hsl(${p2.h}, ${Math.round(clampNum(p2.s * 140, 62, 92))}%, ${Math.round(clampNum(p2.l * 100, 40, 58))}%)`;
          const p3 = picked[2] ?? { h: (primary.h + 312) % 360, s: primary.s, l: primary.l };
          const c3 = `hsl(${p3.h}, ${Math.round(clampNum(p3.s * 140, 62, 92))}%, ${Math.round(clampNum(p3.l * 100, 40, 58))}%)`;
          colors = [c1, c2, c3];
        }

        const ambientUrl = canvas.toDataURL("image/jpeg", 0.72);
        canvas.width = 0;
        canvas.height = 0;
        resolve({ ambientUrl, colors, chroma });
      } catch {
        resolve({ ambientUrl: null, colors: null, chroma: 0 });
      }
    };
    img.onerror = () => resolve({ ambientUrl: null, colors: null, chroma: 0 });
    img.src = src;
  });
}

function LyricsFullscreenApp() {
  const t = useT();
  const [media, setMedia] = useState<MediaInfo>({
    title: "",
    artist: "",
    is_playing: false,
    has_media: false,
  });
  const [artUrl, setArtUrl] = useState<string | null>(null);
  const [ambientUrl, setAmbientUrl] = useState<string | null>(null);
  const [artColors, setArtColors] = useState<ColorTriplet | null>(null);
  const [artChroma, setArtChroma] = useState(0);
  const [themeColors, setThemeColors] = useState<ColorTriplet>(() => getUserThemePalette());
  const [bgColorMode, setBgColorMode] = useState<BgColorMode>(() => {
    const saved = localStorage.getItem("kiro-lyrics-bg-mode");
    if (saved === "song" || saved === "theme" || saved === "auto") return saved;
    return "auto";
  });
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<LyricsMode>(() => {
    const saved = localStorage.getItem("kiro-lyrics-fs-mode-v2");
    if (saved === "flow" || saved === "kinetic" || saved === "edit") return saved;
    return "edit";
  });
  const [fontScale, setFontScale] = useState<number>(() => {
    const raw = parseFloat(localStorage.getItem("kiro-lyrics-fs-scale") ?? "1");
    return Number.isFinite(raw) ? Math.max(0.75, Math.min(1.45, raw)) : 1;
  });
  const [syncOffsetMs, setSyncOffsetMs] = useState<number>(() => {
    const raw = parseInt(localStorage.getItem("kiro-lyrics-fs-offset") ?? "0", 10);
    return Number.isFinite(raw) ? Math.max(-3000, Math.min(3000, raw)) : 0;
  });
  const [isFullscreen, setIsFullscreen] = useState(true);
  const [hudVisible, setHudVisible] = useState(true);
  const [displayPosMs, setDisplayPosMs] = useState(0);
  const [syncState, setSyncState] = useState({ idx: 0, anchorPosMs: 0, epoch: 0 });
  const [docHidden, setDocHidden] = useState(() => document.hidden);

  const hudTimerRef = useRef<number | undefined>(undefined);
  const lastClockRef = useRef({ pos: 0, at: Date.now(), songKey: "", playing: false });
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const trackKeyRef = useRef("");

  const effectiveLookahead = BASE_LOOKAHEAD_MS + syncOffsetMs;

  const wakeHud = useCallback(() => {
    setHudVisible(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      setHudVisible(false);
    }, 2800);
  }, []);

  useEffect(() => {
    initTheme();
    setThemeColors(getUserThemePalette());
    wakeHud();
    const onVis = () => setDocHidden(document.hidden);
    const onStorage = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === "kiro-season-theme" ||
        e.key === "kiro-theme-accent" ||
        e.key === "kiro-theme-accent-color"
      ) {
        window.setTimeout(() => setThemeColors(getUserThemePalette()), 60);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("storage", onStorage);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("storage", onStorage);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    };
  }, [wakeHud]);

  // Build lightweight ambient texture and vibrant palette once per album art change.
  useEffect(() => {
    if (!artUrl) {
      setAmbientUrl(null);
      setArtColors(null);
      setArtChroma(0);
      return;
    }
    let alive = true;
    void analyzeAlbumArt(artUrl).then((res) => {
      if (!alive) return;
      setAmbientUrl(res.ambientUrl ?? artUrl);
      setArtColors(res.colors);
      setArtChroma(res.chroma);
    });
    return () => {
      alive = false;
    };
  }, [artUrl]);

  const applyMedia = useCallback((info: MediaInfo | null) => {
    if (!info) return;
    const key = `${info.artist}|${info.title}`;
    const sameTrack = key === trackKeyRef.current;
    trackKeyRef.current = key;
    setMedia(info);
    if (info.artwork && info.artwork.length > 0) {
      setArtUrl(info.artwork[0]);
    } else if (!sameTrack || !info.has_media) {
      setArtUrl(null);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    invoke<MediaInfo | null>("get_media_info")
      .then((info) => {
        if (alive) applyMedia(info);
      })
      .catch(() => {});
    let unlisten: (() => void) | undefined;
    listen<MediaInfo>("media-update", (ev) => {
      if (alive) applyMedia(ev.payload);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [applyMedia]);

  useEffect(() => {
    const cleanTitle = (media.title || "").trim();
    if (!cleanTitle) {
      setLyrics(null);
      return;
    }
    let alive = true;
    setLoading(true);
    const durationSecs = media.duration_ms && media.duration_ms > 0 ? media.duration_ms / 1000 : undefined;
    invoke<LyricsResult>("get_synced_lyrics", {
      title: cleanTitle,
      artist: (media.artist || "").trim(),
      durationSecs,
    })
      .then((res) => {
        if (alive) setLyrics(res);
      })
      .catch(() => {
        if (alive) setLyrics({ synced: [], plain: null, source: "error" });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [media.title, media.artist, media.duration_ms]);

  const songKey = useMemo(
    () => `${(media.artist || "").trim()}|${(media.title || "").trim()}|${lyrics?.synced.length ?? 0}`,
    [media.artist, media.title, lyrics?.synced.length],
  );

  // Beat-accurate low-CPU scheduler (zero 60fps polling loops).
  useEffect(() => {
    const lines = lyrics?.synced ?? [];
    const baseAt = media.position_updated_at || Date.now();
    const basePos = media.position_ms ?? 0;
    const playing = Boolean(media.is_playing);
    const dur = media.duration_ms;

    const getPos = () => {
      const elapsed = playing ? Math.max(0, Date.now() - baseAt) : 0;
      const raw = basePos + elapsed;
      return dur && dur > 0 ? Math.min(raw, dur) : raw;
    };

    const now = Date.now();
    const currentPos = getPos();
    setDisplayPosMs(currentPos);

    if (lines.length > 0) {
      const nextIdx = findActiveIdx(lines, currentPos, effectiveLookahead);
      const prev = lastClockRef.current;
      const prevElapsed = prev.playing ? Math.max(0, now - prev.at) : 0;
      const expected = prev.pos + prevElapsed;
      const songChanged = prev.songKey !== songKey;
      const seeked = !songChanged && Math.abs(currentPos - expected) > SEEK_RESYNC_THRESHOLD_MS;
      lastClockRef.current = { pos: currentPos, at: now, songKey, playing };
      setSyncState((cur) => {
        if (songChanged || seeked) return { idx: nextIdx, anchorPosMs: currentPos, epoch: cur.epoch + 1 };
        if (nextIdx !== cur.idx) return { idx: nextIdx, anchorPosMs: currentPos, epoch: cur.epoch };
        return cur;
      });
    }

    if (!playing || docHidden) return;

    let timerId: number | undefined;
    let alive = true;
    const schedule = () => {
      if (!alive || document.hidden) return;
      const pos = getPos();
      setDisplayPosMs(pos);
      let delay = 360;
      if (lines.length > 0) {
        const idx = findActiveIdx(lines, pos, effectiveLookahead);
        lastClockRef.current = { pos, at: Date.now(), songKey, playing: true };
        setSyncState((cur) => (idx === cur.idx ? cur : { idx, anchorPosMs: pos, epoch: cur.epoch }));
        const nextLine = lines[idx + 1];
        if (nextLine) {
          const targetWake = nextLine.time_ms - effectiveLookahead;
          const delta = targetWake - pos;
          delay = Math.max(35, Math.min(360, delta + 8));
        }
      }
      timerId = window.setTimeout(schedule, delay);
    };
    timerId = window.setTimeout(schedule, 60);
    return () => {
      alive = false;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [
    lyrics,
    songKey,
    media.position_ms,
    media.position_updated_at,
    media.duration_ms,
    media.is_playing,
    docHidden,
    effectiveLookahead,
  ]);

  useEffect(() => {
    if (mode !== "flow") return;
    const el = lineRefs.current[syncState.idx];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [syncState.idx, mode, songKey]);

  const selectMode = useCallback((next: LyricsMode) => {
    setMode(next);
    localStorage.setItem("kiro-lyrics-fs-mode-v2", next);
  }, []);

  const cycleMode = useCallback(() => {
    setMode((cur) => {
      const next: LyricsMode = cur === "edit" ? "kinetic" : cur === "kinetic" ? "flow" : "edit";
      localStorage.setItem("kiro-lyrics-fs-mode-v2", next);
      return next;
    });
  }, []);

  const changeScale = useCallback((delta: number) => {
    setFontScale((cur) => {
      const next = Math.round(Math.max(0.75, Math.min(1.45, cur + delta)) * 100) / 100;
      localStorage.setItem("kiro-lyrics-fs-scale", String(next));
      return next;
    });
  }, []);

  const adjustOffset = useCallback((deltaMs: number) => {
    setSyncOffsetMs((cur) => {
      const next = deltaMs === 0 ? 0 : Math.max(-3000, Math.min(3000, cur + deltaMs));
      localStorage.setItem("kiro-lyrics-fs-offset", String(next));
      return next;
    });
  }, []);

  const cycleBgColorMode = useCallback(() => {
    setBgColorMode((cur) => {
      const next: BgColorMode = cur === "auto" ? "song" : cur === "song" ? "theme" : "auto";
      localStorage.setItem("kiro-lyrics-bg-mode", next);
      return next;
    });
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      const next = !isFullscreen;
      await invoke("set_lyrics_fullscreen", { fullscreen: next });
      setIsFullscreen(next);
    } catch {
      /* ignore */
    }
  }, [isFullscreen]);

  const closeWindow = useCallback(() => {
    getCurrentWebviewWindow().close().catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      wakeHud();
      if (e.key === "Escape") {
        e.preventDefault();
        closeWindow();
      } else if (e.key === " ") {
        e.preventDefault();
        invoke("media_play_pause").catch(() => {});
      } else if (e.key === "ArrowLeft") {
        invoke("media_previous").catch(() => {});
      } else if (e.key === "ArrowRight") {
        invoke("media_next").catch(() => {});
      } else if (e.key === "m" || e.key === "M") {
        cycleMode();
      } else if (e.key === "f" || e.key === "F") {
        void toggleFullscreen();
      } else if (e.key === "[") {
        adjustOffset(-250);
      } else if (e.key === "]") {
        adjustOffset(250);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [adjustOffset, closeWindow, cycleMode, toggleFullscreen, wakeHud]);

  const handleSeekClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!media.duration_ms || media.duration_ms <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetMs = Math.round(ratio * media.duration_ms);
    setDisplayPosMs(targetMs);
    invoke("media_seek", { positionMs: targetMs }).catch(() => {});
  };

  const lines = lyrics?.synced ?? [];
  const activeIdx = lines.length > 0 ? Math.max(0, Math.min(syncState.idx, lines.length - 1)) : 0;
  const activeLine = lines[activeIdx];
  const nextLine = lines[activeIdx + 1];
  const prevLine = activeIdx > 0 ? lines[activeIdx - 1] : undefined;

  const lineStartMs = activeLine?.time_ms ?? 0;
  const lineNextMs = nextLine?.time_ms;
  const rawDur =
    lineNextMs != null
      ? lineNextMs - lineStartMs
      : media.duration_ms && media.duration_ms > lineStartMs
        ? Math.min(media.duration_ms - lineStartMs, 8000)
        : 4000;
  const lineDurMs = Math.max(750, Math.min(rawDur, 10000));
  const lineDelayMs = Math.min(0, Math.round(lineStartMs - (syncState.anchorPosMs + effectiveLookahead)));
  const playingState = media.is_playing && !docHidden ? "running" : "paused";

  const animStyle = {
    "--lyric-dur": `${lineDurMs}ms`,
    "--lyric-delay": `${lineDelayMs}ms`,
    "--lyric-play": playingState,
  } as React.CSSProperties;

  const progressPct =
    media.duration_ms && media.duration_ms > 0
      ? Math.max(0, Math.min(100, (displayPosMs / media.duration_ms) * 100))
      : 0;

  // Song-paced word timing (character-weighted across 86% of line duration!)
  const editWordTimings = useMemo(() => {
    const words = (activeLine?.text || "♪").trim().split(/\s+/).filter(Boolean);
    const weights = words.map((w) => Math.max(2, w.length));
    const totalWeight = weights.reduce((acc, n) => acc + n, 0) || 1;
    const spanMs = lineDurMs * 0.86;
    let cum = 0;
    return words.map((word, idx) => {
      const startMs = Math.round((cum / totalWeight) * spanMs) + lineDelayMs;
      const durMs = Math.max(260, Math.round((weights[idx] / totalWeight) * spanMs));
      cum += weights[idx];
      return { word, startMs, durMs };
    });
  }, [activeLine?.text, lineDurMs, lineDelayMs]);

  const driftVariant = activeIdx % 2 === 0 ? "is-drift-a" : "is-drift-b";
  const editPosVariant = ["is-pos-topleft", "is-pos-center", "is-pos-upperleft", "is-pos-midleft"][activeIdx % 4];
  const offsetLabel = `${syncOffsetMs > 0 ? "+" : ""}${(syncOffsetMs / 1000).toFixed(2)}s`;

  const resolvedPalette: ColorTriplet = useMemo(() => {
    if (bgColorMode === "theme") return themeColors;
    if (bgColorMode === "song") return artColors ?? themeColors;
    // Auto: vivid song colors when cover is colorful, gracefully blend user's Kiro theme for B&W/muted covers.
    if (artColors && artChroma >= 0.16) {
      return [artColors[0], artColors[1], themeColors[0]];
    }
    return themeColors;
  }, [artChroma, artColors, bgColorMode, themeColors]);

  const bgModeLabel =
    bgColorMode === "song"
      ? t("lyrics.bgSong")
      : bgColorMode === "theme"
        ? t("lyrics.bgTheme")
        : t("lyrics.bgAuto");

  return (
    <div
      className={`lfs-root${hudVisible ? " hud-on" : ""}${!isFullscreen ? " is-windowed" : ""}`}
      style={
        {
          "--lfs-scale": fontScale,
          "--lfs-c1": resolvedPalette[0],
          "--lfs-c2": resolvedPalette[1],
          "--lfs-c3": resolvedPalette[2],
        } as React.CSSProperties
      }
      onMouseMove={wakeHud}
      onClick={wakeHud}
    >
      {/* Pre-downscaled 48x48 Ambient Album Art + Vibrant Blurred Color Orbs */}
      <div
        className={`lfs-backdrop${media.is_playing && !docHidden ? " is-playing" : ""}`}
        aria-hidden="true"
      >
        {ambientUrl ? (
          <>
            <img className="lfs-bg-art lfs-bg-a" src={ambientUrl} alt="" />
            <img className="lfs-bg-art lfs-bg-b" src={ambientUrl} alt="" />
          </>
        ) : (
          <div className="lfs-bg-aurora" />
        )}
        <div className="lfs-color-orb orb-1" />
        <div className="lfs-color-orb orb-2" />
        <div className="lfs-color-orb orb-3" />
        <div className="lfs-vignette" />
      </div>

      {/* Floating Top HUD */}
      <header className="lfs-hud lfs-topbar" data-tauri-drag-region>
        <div className="lfs-track-meta" data-tauri-drag-region>
          <div className="lfs-mini-art">
            {artUrl ? <img src={artUrl} alt="" /> : <Music size={18} strokeWidth={1.8} />}
          </div>
          <div className="lfs-track-text">
            <div className="lfs-track-title">{media.title || t("lyrics.noMedia")}</div>
            {media.artist && <div className="lfs-track-artist">{media.artist}</div>}
          </div>
        </div>

        <div className="lfs-controls">
          <div className="lfs-mode-seg" role="group">
            <button
              type="button"
              className={`lfs-seg-btn${mode === "edit" ? " is-active" : ""}`}
              onClick={() => selectMode("edit")}
            >
              <Sparkles size={12.5} strokeWidth={2.1} />
              <span>{t("lyrics.modeEdit")}</span>
            </button>
            <button
              type="button"
              className={`lfs-seg-btn${mode === "kinetic" ? " is-active" : ""}`}
              onClick={() => selectMode("kinetic")}
            >
              <AlignCenter size={12.5} strokeWidth={2} />
              <span>{t("lyrics.modeKinetic")}</span>
            </button>
            <button
              type="button"
              className={`lfs-seg-btn${mode === "flow" ? " is-active" : ""}`}
              onClick={() => selectMode("flow")}
            >
              <AlignLeft size={12.5} strokeWidth={2} />
              <span>{t("lyrics.modeFlow")}</span>
            </button>
          </div>

          <div className="lfs-sync-pill" role="group">
            <button
              type="button"
              className="lfs-sync-btn"
              title={t("lyrics.syncLater")}
              onClick={() => adjustOffset(-250)}
            >
              −
            </button>
            <button
              type="button"
              className="lfs-sync-val"
              title={t("lyrics.syncReset")}
              onClick={() => adjustOffset(0)}
            >
              {offsetLabel}
            </button>
            <button
              type="button"
              className="lfs-sync-btn"
              title={t("lyrics.syncEarlier")}
              onClick={() => adjustOffset(250)}
            >
              +
            </button>
          </div>

          <button
            type="button"
            className="lfs-icon-btn lfs-palette-btn"
            title={t("lyrics.bgCycleTip")}
            aria-label={t("lyrics.bgCycleTip")}
            onClick={cycleBgColorMode}
          >
            <Palette size={13.5} strokeWidth={2} />
            <span>{bgModeLabel}</span>
          </button>

          <button
            type="button"
            className="lfs-icon-btn"
            title={t("lyrics.fontSmaller")}
            aria-label={t("lyrics.fontSmaller")}
            onClick={() => changeScale(-0.1)}
          >
            A-
          </button>
          <button
            type="button"
            className="lfs-icon-btn"
            title={t("lyrics.fontLarger")}
            aria-label={t("lyrics.fontLarger")}
            onClick={() => changeScale(0.1)}
          >
            A+
          </button>
          <button
            type="button"
            className="lfs-icon-btn"
            title={t("lyrics.toggleFullscreen")}
            aria-label={t("lyrics.toggleFullscreen")}
            onClick={() => void toggleFullscreen()}
          >
            {isFullscreen ? <Minimize2 size={15} strokeWidth={2} /> : <Maximize2 size={15} strokeWidth={2} />}
          </button>
          <button
            type="button"
            className="lfs-icon-btn is-close"
            title={t("lyrics.close")}
            aria-label={t("lyrics.close")}
            onClick={closeWindow}
          >
            <X size={16} strokeWidth={2.2} />
          </button>
        </div>
      </header>

      {/* Main Animated Lyrics Stage */}
      <main className={`lfs-stage is-${mode}`}>
        {loading && !lyrics ? (
          <div className="lfs-empty-state">{t("music.lyricsLoading")}</div>
        ) : lines.length > 0 ? (
          mode === "edit" ? (
            <div className={`lfs-edit-stage ${editPosVariant}`}>
              {prevLine?.text && (
                <div className="lfs-side-line is-prev">{prevLine.text}</div>
              )}
              <div
                key={`edit-${songKey}-${activeIdx}-${syncState.epoch}`}
                className={`lfs-edit-line ${driftVariant}`}
                style={
                  {
                    "--edit-dur": `${Math.max(1400, lineDurMs)}ms`,
                    "--lyric-play": playingState,
                  } as React.CSSProperties
                }
              >
                {editWordTimings.map(({ word, startMs, durMs }, wIdx) => (
                  <span
                    key={`${wIdx}-${word}`}
                    className="lfs-edit-word"
                    style={
                      {
                        animationDelay: `${startMs}ms`,
                        animationDuration: `${Math.max(300, Math.min(durMs * 1.15, 780))}ms`,
                        animationPlayState: playingState,
                      } as React.CSSProperties
                    }
                  >
                    {word}
                  </span>
                ))}
              </div>
              {nextLine?.text && (
                <div key={`enext-${activeIdx}`} className="lfs-side-line is-next">
                  {nextLine.text}
                </div>
              )}
            </div>
          ) : mode === "flow" ? (
            <div className="lfs-flow-scroll" key={songKey}>
              <div className="lfs-flow-pad" />
              {lines.map((line, idx) => {
                const dist = Math.abs(idx - activeIdx);
                const stateClass =
                  idx === activeIdx
                    ? "is-active"
                    : idx < activeIdx
                      ? "is-past"
                      : "is-upcoming";
                const depthClass = dist === 0 ? "d0" : dist === 1 ? "d1" : dist === 2 ? "d2" : "d3";
                return (
                  <button
                    key={`${idx}-${line.time_ms}`}
                    ref={(el) => {
                      lineRefs.current[idx] = el;
                    }}
                    type="button"
                    className={`lfs-flow-line ${stateClass} ${depthClass}`}
                    title={t("lyrics.clickToSeek")}
                    onClick={() => invoke("media_seek", { positionMs: line.time_ms }).catch(() => {})}
                  >
                    <span
                      key={idx === activeIdx ? `act-${activeIdx}-${syncState.epoch}` : `ln-${idx}`}
                      className="lfs-karaoke-text"
                      style={idx === activeIdx ? animStyle : undefined}
                    >
                      {line.text || "♪"}
                    </span>
                  </button>
                );
              })}
              <div className="lfs-flow-pad" />
            </div>
          ) : (
            <div className="lfs-kinetic-stage">
              {prevLine?.text && (
                <div className="lfs-side-line is-prev">{prevLine.text}</div>
              )}
              <div
                key={`kin-${songKey}-${activeIdx}-${syncState.epoch}`}
                className="lfs-kinetic-active"
              >
                <span className="lfs-karaoke-text" style={animStyle}>
                  {activeLine?.text || "♪"}
                </span>
              </div>
              {nextLine?.text && (
                <div className="lfs-side-line is-next">{nextLine.text}</div>
              )}
            </div>
          )
        ) : lyrics?.plain ? (
          <div className="lfs-plain-scroll">
            <div className="lfs-plain-text">{lyrics.plain}</div>
          </div>
        ) : (
          <div className="lfs-fallback">
            {artUrl && <img className="lfs-fallback-art" src={artUrl} alt="" />}
            <div className="lfs-fallback-title">{media.title || t("lyrics.noMedia")}</div>
            {media.artist && <div className="lfs-fallback-artist">{media.artist}</div>}
            <div className="lfs-empty-state">{t("music.lyricsEmpty")}</div>
          </div>
        )}
      </main>

      {/* Floating Bottom Playback HUD */}
      <footer className="lfs-hud lfs-bottombar">
        <div className="lfs-progress-row">
          <span className="lfs-time">{fmtTime(displayPosMs)}</span>
          <div className="lfs-progress-track" onClick={handleSeekClick}>
            <div className="lfs-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
          <span className="lfs-time">{fmtTime(media.duration_ms)}</span>
        </div>

        <div className="lfs-playback-row">
          <button
            type="button"
            className="lfs-play-btn"
            aria-label="Previous"
            onClick={() => invoke("media_previous").catch(() => {})}
          >
            <SkipBack size={18} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="lfs-play-btn is-main"
            aria-label="Play / Pause"
            onClick={() => invoke("media_play_pause").catch(() => {})}
          >
            {media.is_playing ? <Pause size={22} strokeWidth={2.2} /> : <Play size={22} strokeWidth={2.2} />}
          </button>
          <button
            type="button"
            className="lfs-play-btn"
            aria-label="Next"
            onClick={() => invoke("media_next").catch(() => {})}
          >
            <SkipForward size={18} strokeWidth={2} />
          </button>
        </div>

        <div className="lfs-hint">{t("lyrics.hintEsc")}</div>
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LyricsFullscreenApp />
  </StrictMode>,
);
