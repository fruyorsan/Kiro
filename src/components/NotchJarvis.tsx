import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Check,
  Copy,
  Crown,
  Loader2,
  Mic,
  MicOff,
  Pin,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { currentLanguage, useT } from "../i18n";
import {
  executeJarvisActions,
  type JarvisAction,
  type JarvisActionHooks,
} from "../jarvisActions";

interface JarvisQuota {
  tier: string;
  unlimited?: boolean;
  usedSec?: number;
  limitSec?: number | null;
  remainingSec?: number | null;
  resetAt?: string | null;
}

interface JarvisSessionInfo extends JarvisQuota {
  expired: boolean;
}

interface JarvisHistoryItem {
  role: "user" | "assistant";
  content: string;
}

interface JarvisContextSnapshot {
  time: string;
  cpu?: number;
  ram?: number;
  battery?: number;
  volume?: number;
  brightness?: number;
  wifi?: boolean;
  bluetooth?: boolean;
  dnd?: boolean;
  mediaTitle?: string;
  mediaArtist?: string;
  mediaPlaying?: boolean;
}

type JarvisPhase =
  | "idle"
  | "connecting"
  | "preparing"
  | "listening"
  | "transcribing"
  | "thinking"
  | "speaking";

const JARVIS_CANONICAL_VOICE = "jarvis";

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

function splitFirstSentenceForTts(text: string): [string, string] {
  const trimmed = text.trim();
  if (trimmed.length <= 68) return [trimmed, ""];
  const head = trimmed.slice(0, 125);
  const re = /[.!?…]+(?:\s+|$)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(head)) !== null) {
    const cut = match.index + match[0].length;
    const first = trimmed.slice(0, cut).trim();
    const rest = trimmed.slice(cut).trim();
    if (first.length >= 14 && rest.length >= 10) {
      return [first, rest];
    }
  }
  return [trimmed, ""];
}

export interface NotchJarvisProps {
  pinned: boolean;
  onTogglePin: () => void;
  onClose: () => void;
  onOpenStore: () => void;
  onBusyChange?: (busy: boolean) => void;
  onInputFocusChange?: (focused: boolean) => void;
  actionHooks?: JarvisActionHooks;
  contextSnapshot?: Partial<JarvisContextSnapshot>;
}

function fmtRemaining(sec: number | null | undefined, isTr: boolean): string {
  if (sec === null || sec === undefined) return "";
  const clamped = Math.max(0, Math.min(3600, Math.round(sec)));
  const mins = Math.ceil(clamped / 60);
  if (mins >= 60) return isTr ? "1 sa" : "1h";
  if (mins <= 1) return isTr ? "<1 dk" : "<1m";
  return isTr ? `${mins} dk` : `${mins}m`;
}

function fmtResetClock(iso: string | null | undefined): string {
  if (!iso) return "00:00";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "00:00";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "00:00";
  }
}

const TR_HINT_WORDS = new Set([
  "efendim", "aciyorum", "açıyorum", "baslatiliyor", "başlatılıyor", "kapattim",
  "kapattım", "ayarladim", "ayarladım", "yuzde", "yüzde", "sistem", "muzik", "müzik",
  "sarki", "şarkı", "sayac", "sayaç", "parlaklik", "parlaklık", "masaustu", "masaüstü",
  "merhaba", "nasil", "nasıl", "lutfen", "lütfen", "tamam", "evet", "hayir", "hayır",
  "tesekkur", "teşekkür", "kamera", "hesap", "ekran", "goster", "göster", "durdur",
  "sonraki", "onceki", "önceki", "sesi", "ac", "aç", "kapat", "gir", "uygulamasina",
  "uygulamasına", "atmosfer", "yagmur", "yağmur", "somine", "şömine", "okyanus",
]);

const EN_HINT_WORDS = new Set([
  "sir", "opening", "launching", "volume", "brightness", "system", "status", "track",
  "timer", "desktop", "camera", "hello", "please", "thank", "thanks", "what", "how",
  "the", "your", "all", "online", "open", "launch", "start", "close", "stop", "pause",
  "play", "next", "previous", "show", "set", "percent", "music", "song", "battery",
  "nominal", "systems", "ready", "currently", "weather", "settings", "is", "are",
]);

function detectMessageLang(text: string, fallback: "tr" | "en"): "tr" | "en" {
  const trChars = (text.match(/[çÇğĞıİöÖşŞüÜ]/g) || []).length;
  let trScore = trChars * 3;
  let enScore = 0;
  const tokens = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (const tok of tokens) {
    if (TR_HINT_WORDS.has(tok)) trScore += 2;
    if (EN_HINT_WORDS.has(tok)) enScore += 2;
  }
  if (trScore > enScore) return "tr";
  if (enScore > trScore) return "en";
  return fallback;
}

export function NotchJarvis({
  pinned,
  onTogglePin,
  onClose,
  onOpenStore,
  onBusyChange,
  onInputFocusChange,
  actionHooks = {},
  contextSnapshot,
}: NotchJarvisProps) {
  const t = useT();
  const isTr = currentLanguage().startsWith("tr");
  const langCode = isTr ? "tr" : "en";

  const [phase, setPhase] = useState<JarvisPhase>("connecting");
  const [quota, setQuota] = useState<JarvisQuota | null>(null);
  const [expired, setExpired] = useState(false);
  const [muted, setMuted] = useState(() => localStorage.getItem("kiro-jarvis-muted") === "true");
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<JarvisHistoryItem[]>([]);
  const [chips, setChips] = useState<string[]>([]);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [copiedReply, setCopiedReply] = useState(false);
  const [pendingPower, setPendingPower] = useState<"restart" | "shutdown" | null>(null);

  const historyRef = useRef<JarvisHistoryItem[]>([]);
  const lastSpeakRef = useRef<{ text: string; lang: "tr" | "en" } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const orbCoreRef = useRef<HTMLSpanElement | null>(null);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSrcRef = useRef<AudioBufferSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const ttsSeqRef = useRef(0);
  const aliveRef = useRef(true);
  const stoppingMicRef = useRef(false);
  const phaseRef = useRef<JarvisPhase>(phase);
  const hooksRef = useRef(actionHooks);
  const ctxRef = useRef(contextSnapshot);
  const metricsCacheRef = useRef<{ cpu?: number; ram?: number; at: number }>({ at: 0 });
  const metricsInFlightRef = useRef<Promise<void> | null>(null);
  phaseRef.current = phase;
  hooksRef.current = actionHooks;
  ctxRef.current = contextSnapshot;

  const setOrbScaleDirect = useCallback((lvl: number) => {
    const el = orbCoreRef.current;
    if (!el) return;
    const s = (1 + Math.min(0.18, Math.max(0, lvl) * 0.22)).toFixed(3);
    el.style.transform = `scale3d(${s}, ${s}, 1)`;
  }, []);

  const stopCurrentSource = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioSrcRef.current) {
      try {
        audioSrcRef.current.onended = null;
        audioSrcRef.current.stop();
        audioSrcRef.current.disconnect();
      } catch {
        /* ignore */
      }
      audioSrcRef.current = null;
    }
    setOrbScaleDirect(0);
  }, [setOrbScaleDirect]);

  const stopAudioPlayback = useCallback(() => {
    ttsSeqRef.current += 1;
    stopCurrentSource();
  }, [stopCurrentSource]);

  const ensureAudioCtx = useCallback((): AudioContext | null => {
    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new AudioContext();
      }
      if (audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    const busy =
      phase === "preparing" ||
      phase === "listening" ||
      phase === "transcribing" ||
      phase === "thinking" ||
      phase === "speaking";
    onBusyChange?.(busy);
  }, [phase, onBusyChange]);

  useEffect(() => {
    const el = feedRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, errorText, chips, pendingPower]);

  const playDecodedAudio = useCallback(
    async (
      res: { mime: string; dataB64: string } | null | undefined,
      seq: number,
      onComplete?: () => void,
    ): Promise<boolean> => {
      if (!aliveRef.current || seq !== ttsSeqRef.current || !res?.dataB64 || !res?.mime) {
        return false;
      }
      stopCurrentSource();
      const arrayBuf = base64ToArrayBuffer(res.dataB64);
      const ctx = ensureAudioCtx();
      if (!ctx) return false;
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }
      const decoded = await ctx.decodeAudioData(arrayBuf);
      if (!aliveRef.current || seq !== ttsSeqRef.current) return false;

      // 2008-2013 Iron Man J.A.R.V.I.S. studio vocal EQ (zero idle cost,
      // no pumping compressor): tight low-end, warm baritone chest, crisp HUD clarity.
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 95;
      hp.Q.value = 0.7;

      const warmth = ctx.createBiquadFilter();
      warmth.type = "peaking";
      warmth.frequency.value = 185;
      warmth.Q.value = 1.1;
      warmth.gain.value = 2.4;

      const presence = ctx.createBiquadFilter();
      presence.type = "peaking";
      presence.frequency.value = 3200;
      presence.Q.value = 1.4;
      presence.gain.value = 2.6;

      const air = ctx.createBiquadFilter();
      air.type = "highshelf";
      air.frequency.value = 6800;
      air.gain.value = 1.2;

      const gainNode = ctx.createGain();
      gainNode.gain.value = 0.96;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      const data = new Uint8Array(analyser.frequencyBinCount);

      const src = ctx.createBufferSource();
      src.buffer = decoded;
      src.connect(hp);
      hp.connect(warmth);
      warmth.connect(presence);
      presence.connect(air);
      air.connect(gainNode);
      gainNode.connect(ctx.destination);
      // Side-branch analyser so audio output stays untouched
      gainNode.connect(analyser);

      audioSrcRef.current = src;
      setPhase("speaking");
      let lastFrameMs = 0;
      const tick = (nowMs: number) => {
        if (!aliveRef.current || !audioSrcRef.current) return;
        if (nowMs - lastFrameMs >= 32) {
          lastFrameMs = nowMs;
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          setOrbScaleDirect(Math.min(1, sum / (data.length * 145)));
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
      src.onended = () => {
        stopCurrentSource();
        try {
          hp.disconnect();
          warmth.disconnect();
          presence.disconnect();
          air.disconnect();
          gainNode.disconnect();
          analyser.disconnect();
        } catch {
          /* ignore */
        }
        if (aliveRef.current && seq === ttsSeqRef.current) {
          if (onComplete) onComplete();
          else setPhase("idle");
        }
      };
      src.start(0);
      return true;
    },
    [ensureAudioCtx, setOrbScaleDirect, stopCurrentSource],
  );

  const playCloudTts = useCallback(
    async (text: string, overrideLang?: "tr" | "en", forcePlay = false) => {
      if ((!forcePlay && muted) || !text.trim()) {
        if (aliveRef.current) setPhase("idle");
        return;
      }
      const seq = ++ttsSeqRef.current;
      try {
        const ttsLang = overrideLang ?? detectMessageLang(text, langCode);
        const [firstPart, restPart] = splitFirstSentenceForTts(text);
        // Send ONLY the first sentence immediately so it never queues behind part 2
        // on the single warm Edge TTS WebSocket; kick off part 2 once part 1 starts playing.
        const firstRes = await invoke<{ mime: string; dataB64: string }>("jarvis_tts", {
          text: firstPart,
          lang: ttsLang,
          voice: JARVIS_CANONICAL_VOICE,
        });
        const restReq = restPart
          ? invoke<{ mime: string; dataB64: string }>("jarvis_tts", {
              text: restPart,
              lang: ttsLang,
              voice: JARVIS_CANONICAL_VOICE,
            }).catch(() => null)
          : null;

        const played = await playDecodedAudio(
          firstRes,
          seq,
          restReq
            ? () => {
                void restReq.then(async (restRes) => {
                  if (!aliveRef.current || seq !== ttsSeqRef.current) return;
                  try {
                    const ok = await playDecodedAudio(restRes, seq);
                    if (!ok && aliveRef.current && seq === ttsSeqRef.current) setPhase("idle");
                  } catch {
                    stopCurrentSource();
                    if (aliveRef.current && seq === ttsSeqRef.current) setPhase("idle");
                  }
                });
              }
            : undefined,
        );
        if (!played && aliveRef.current && seq === ttsSeqRef.current) {
          setPhase("idle");
        }
      } catch (err) {
        console.warn("[jarvis] tts playback failed:", err);
        stopCurrentSource();
        if (aliveRef.current && seq === ttsSeqRef.current) setPhase("idle");
      }
    },
    [langCode, muted, playDecodedAudio, stopCurrentSource],
  );

  const refreshMetrics = useCallback((): Promise<void> => {
    if (metricsInFlightRef.current) return metricsInFlightRef.current;
    const p = Promise.all([
      invoke<number>("get_cpu_usage").catch(() => undefined),
      invoke<number>("get_ram_usage").catch(() => undefined),
    ])
      .then(([cpu, ram]) => {
        const next = { ...metricsCacheRef.current, at: Date.now() };
        if (typeof cpu === "number" && Number.isFinite(cpu)) next.cpu = Math.round(cpu);
        if (typeof ram === "number" && Number.isFinite(ram)) next.ram = Math.round(ram);
        metricsCacheRef.current = next;
      })
      .catch(() => {})
      .finally(() => {
        metricsInFlightRef.current = null;
      });
    metricsInFlightRef.current = p;
    return p;
  }, []);

  const collectContext = useCallback(async (): Promise<JarvisContextSnapshot> => {
    const snap: JarvisContextSnapshot = {
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      ...ctxRef.current,
    };
    const age = Date.now() - metricsCacheRef.current.at;
    if (metricsCacheRef.current.at > 0 && age < 15_000) {
      if (metricsCacheRef.current.cpu !== undefined) snap.cpu = metricsCacheRef.current.cpu;
      if (metricsCacheRef.current.ram !== undefined) snap.ram = metricsCacheRef.current.ram;
      if (age > 4_000) void refreshMetrics();
      return snap;
    }
    await Promise.race([
      refreshMetrics(),
      new Promise<void>((resolve) => window.setTimeout(resolve, 120)),
    ]);
    if (metricsCacheRef.current.cpu !== undefined) snap.cpu = metricsCacheRef.current.cpu;
    if (metricsCacheRef.current.ram !== undefined) snap.ram = metricsCacheRef.current.ram;
    return snap;
  }, [refreshMetrics]);

  const submitMessage = useCallback(
    async (raw: string, overrideLang?: "tr" | "en") => {
      const message = raw.trim();
      if (!message || expired) return;
      const turnLang = overrideLang ?? detectMessageLang(message, langCode);
      stopAudioPlayback();
      ensureAudioCtx();
      setErrorText(null);
      setPendingPower(null);
      setChips([]);
      setInput("");
      setTurns((prev) => [...prev.slice(-5), { role: "user", content: message }]);
      setPhase("thinking");

      try {
        const context = await collectContext();
        const res = await invoke<{
          reply: string;
          speak: string;
          actions: JarvisAction[];
          source: string;
          aiBusy: boolean;
          quota?: JarvisQuota | null;
        }>("jarvis_send_turn", {
          message,
          lang: turnLang,
          history: historyRef.current.slice(-8),
          context,
        });
        if (!aliveRef.current) return;
        if (res.quota) {
          setQuota(res.quota);
          if (!res.quota.unlimited && (res.quota.remainingSec ?? 1) <= 0) {
            setExpired(true);
          }
        }
        const assistantItem: JarvisHistoryItem = { role: "assistant", content: res.reply };
        setTurns((prev) => [...prev.slice(-5), assistantItem]);
        historyRef.current = [
          ...historyRef.current.slice(-6),
          { role: "user", content: message },
          assistantItem,
        ];
        lastSpeakRef.current = { text: res.speak || res.reply, lang: turnLang };
        if (!muted && res.speak) {
          void playCloudTts(res.speak, turnLang);
        }
        if (Array.isArray(res.actions) && res.actions.length > 0) {
          const outcome = await executeJarvisActions(res.actions, hooksRef.current, turnLang === "tr");
          if (!aliveRef.current) return;
          setChips(outcome.executedChips);
          if (outcome.pendingPower) setPendingPower(outcome.pendingPower);
        }
        if (muted || !res.speak) {
          setPhase("idle");
        }
      } catch (err) {
        if (!aliveRef.current) return;
        const msg = String(err ?? "");
        if (msg.includes("trial_expired")) {
          setExpired(true);
          setPhase("idle");
        } else if (msg.includes("network_error")) {
          setErrorText(t("jarvis.err.network"));
          setPhase("idle");
        } else {
          setErrorText(t("jarvis.err.generic"));
          setPhase("idle");
        }
      }
    },
    [collectContext, ensureAudioCtx, expired, langCode, muted, playCloudTts, stopAudioPlayback, t],
  );

  const stopMicAndTranscribe = useCallback(async () => {
    if (stoppingMicRef.current) return;
    stoppingMicRef.current = true;
    setOrbScaleDirect(0);
    setPhase("transcribing");
    setErrorText(null);
    try {
      const res = await invoke<{
        text: string;
        language: string;
        quota?: JarvisQuota | null;
      }>("jarvis_mic_stop_and_transcribe", { lang: langCode });
      if (!aliveRef.current) return;
      if (res.quota) setQuota(res.quota);
      const heard = (res.text || "").trim();
      if (!heard) {
        setErrorText(t("jarvis.err.noSpeech"));
        setPhase("idle");
        return;
      }
      const heardLang = res.language?.toLowerCase().startsWith("en")
        ? "en"
        : res.language?.toLowerCase().startsWith("tr")
          ? "tr"
          : undefined;
      await submitMessage(heard, heardLang);
    } catch (err) {
      if (!aliveRef.current) return;
      const msg = String(err ?? "");
      if (msg.includes("trial_expired")) {
        setExpired(true);
      } else if (msg.includes("audio_too_short")) {
        setErrorText(t("jarvis.err.noSpeech"));
      } else if (msg.includes("stt_busy")) {
        setErrorText(t("jarvis.err.sttBusy"));
      } else {
        setErrorText(t("jarvis.err.micFailed"));
      }
      setPhase("idle");
    } finally {
      stoppingMicRef.current = false;
    }
  }, [langCode, setOrbScaleDirect, submitMessage, t]);

  const toggleMic = useCallback(async () => {
    if (expired) return;
    const curPhase = phaseRef.current;
    if (curPhase === "listening") {
      await stopMicAndTranscribe();
      return;
    }
    if (
      curPhase === "thinking" ||
      curPhase === "transcribing" ||
      curPhase === "connecting" ||
      curPhase === "preparing"
    ) {
      return;
    }
    stopAudioPlayback();
    setErrorText(null);
    setPendingPower(null);
    try {
      const sttReady = await invoke<boolean>("jarvis_stt_status").catch(() => true);
      if (!sttReady) {
        if (!aliveRef.current) return;
        setPhase("preparing");
        setTurns((prev) => [...prev.slice(-5), { role: "assistant", content: t("jarvis.preparingHint") }]);
        await invoke("jarvis_prepare_stt");
        if (!aliveRef.current) return;
      }
      stoppingMicRef.current = false;
      await invoke("jarvis_mic_start");
      if (aliveRef.current) setPhase("listening");
    } catch (err) {
      if (!aliveRef.current) return;
      const msg = String(err ?? "");
      setErrorText(msg.includes("mic_missing") ? t("jarvis.err.noMic") : t("jarvis.err.micFailed"));
      setPhase("idle");
    }
  }, [expired, stopAudioPlayback, stopMicAndTranscribe, t]);

  // Push-to-talk / toggle with Space when input isn't focused
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      ensureAudioCtx();
      void toggleMic();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ensureAudioCtx, toggleMic]);

  // Initialize session once when Jarvis mounts (zero network calls while closed!)
  useEffect(() => {
    aliveRef.current = true;
    void refreshMetrics();
    invoke<JarvisSessionInfo>("jarvis_init_session", { lang: langCode })
      .then((info) => {
        if (!aliveRef.current) return;
        setQuota(info);
        setExpired(Boolean(info.expired));
        setPhase("idle");
      })
      .catch(() => {
        if (!aliveRef.current) return;
        setErrorText(t("jarvis.err.network"));
        setPhase("idle");
      });

    let disposed = false;
    let unLevel: (() => void) | undefined;
    let unAuto: (() => void) | undefined;
    let unExp: (() => void) | undefined;
    listen<number>("jarvis-mic-level", (ev) => {
      if (aliveRef.current) setOrbScaleDirect(ev.payload);
    })
      .then((fn) => {
        if (disposed) fn();
        else unLevel = fn;
      })
      .catch(() => {});
    listen("jarvis-mic-autostop", () => {
      if (aliveRef.current) void stopMicAndTranscribe();
    })
      .then((fn) => {
        if (disposed) fn();
        else unAuto = fn;
      })
      .catch(() => {});
    listen("jarvis-trial-expired", () => {
      if (aliveRef.current) {
        setExpired(true);
        setPhase("idle");
      }
    })
      .then((fn) => {
        if (disposed) fn();
        else unExp = fn;
      })
      .catch(() => {});

    return () => {
      disposed = true;
      aliveRef.current = false;
      unLevel?.();
      unAuto?.();
      unExp?.();
      stopAudioPlayback();
      onBusyChange?.(false);
      onInputFocusChange?.(false);
      if (audioCtxRef.current) {
        try {
          void audioCtxRef.current.close();
        } catch {
          /* ignore */
        }
        audioCtxRef.current = null;
      }
      void invoke("jarvis_mic_cancel").catch(() => {});
      void invoke("jarvis_reset_session").catch(() => {});
    };
    // Intentionally run once per mount/unmount lifecycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStorage.setItem("kiro-jarvis-muted", String(next));
    if (next) stopAudioPlayback();
  };

  const clearChat = () => {
    stopAudioPlayback();
    setTurns([]);
    setChips([]);
    setErrorText(null);
    setPendingPower(null);
    historyRef.current = [];
    lastSpeakRef.current = null;
    if (phase === "speaking") setPhase("idle");
  };

  const lastAssistantText = [...turns].reverse().find((x) => x.role === "assistant")?.content || "";

  const copyLastReply = async () => {
    if (!lastAssistantText) return;
    try {
      await navigator.clipboard.writeText(lastAssistantText);
      setCopiedReply(true);
      window.setTimeout(() => setCopiedReply(false), 1200);
    } catch {
      /* ignore */
    }
  };

  const replayLast = () => {
    if (!lastSpeakRef.current) return;
    ensureAudioCtx();
    void playCloudTts(lastSpeakRef.current.text, lastSpeakRef.current.lang, true);
  };

  const confirmPower = async () => {
    if (!pendingPower) return;
    const action = pendingPower;
    setPendingPower(null);
    await invoke("system_power_action", { action }).catch(() => {});
  };

  const statusLabel = (() => {
    switch (phase) {
      case "connecting": return t("jarvis.status.connecting");
      case "preparing": return t("jarvis.status.preparing");
      case "listening": return t("jarvis.status.listening");
      case "transcribing": return t("jarvis.status.transcribing");
      case "thinking": return t("jarvis.status.thinking");
      case "speaking": return t("jarvis.status.speaking");
      default: return t("jarvis.status.ready");
    }
  })();

  const isLifetime = Boolean(quota?.unlimited || quota?.tier === "lifetime");
  const isLowTrial = !isLifetime && quota?.remainingSec != null && quota.remainingSec <= 600;
  const telemetryParts: string[] = [];
  if (typeof contextSnapshot?.cpu === "number") telemetryParts.push(`CPU ${Math.round(contextSnapshot.cpu)}%`);
  if (typeof contextSnapshot?.ram === "number") telemetryParts.push(`RAM ${Math.round(contextSnapshot.ram)}%`);
  const telemetryLabel = telemetryParts.join(" · ");

  const quickPrompts = isTr
    ? [
        "Sistem durumu",
        contextSnapshot?.mediaPlaying ? "Müziği durdur" : "Sonraki şarkı",
        "5 dk sayaç",
        "Yağmur sesi",
      ]
    : [
        "System status",
        contextSnapshot?.mediaPlaying ? "Pause music" : "Next track",
        "5m timer",
        "Rain sound",
      ];

  return (
    <div
      className="jarvis-panel"
      data-no-swipe="true"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top HUD Bar */}
      <div className="jarvis-hud-bar">
        <div className="jarvis-brand">
          <span className={`jarvis-dot is-${phase}`} aria-hidden="true" />
          <span className="jarvis-title">J.A.R.V.I.S.</span>
          <span className="jarvis-beta-pill">BETA</span>
          <span className="jarvis-status-text">{statusLabel}</span>
          {telemetryLabel && (
            <span className="jarvis-telemetry-pill" aria-label={telemetryLabel}>
              {telemetryLabel}
            </span>
          )}
        </div>
        <div className="jarvis-hud-actions">
          {isLifetime ? (
            <span className="jarvis-tier-pill is-lifetime" title="Lifetime Pro">
              ∞ PRO
            </span>
          ) : quota?.remainingSec != null ? (
            <span
              className={`jarvis-tier-pill${isLowTrial ? " is-low" : ""}`}
              title={t("jarvis.trialTip")}
            >
              {fmtRemaining(quota.remainingSec, isTr)}
            </span>
          ) : null}
          <button
            type="button"
            className="jarvis-icon-btn"
            aria-label={muted ? t("jarvis.unmute") : t("jarvis.mute")}
            title={muted ? t("jarvis.unmute") : t("jarvis.mute")}
            onClick={toggleMute}
          >
            {muted ? <VolumeX size={12.5} strokeWidth={2} /> : <Volume2 size={12.5} strokeWidth={2} />}
          </button>
          <button
            type="button"
            className={`jarvis-icon-btn${pinned ? " is-active" : ""}`}
            aria-label={t("drop.pin")}
            title={t("drop.pin")}
            onClick={onTogglePin}
          >
            <Pin size={12} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="jarvis-icon-btn"
            aria-label={t("ai.close")}
            title={t("ai.close")}
            onClick={onClose}
          >
            <X size={12.5} strokeWidth={2.2} />
          </button>
        </div>
      </div>

      {/* Main Body */}
      {expired ? (
        <div className="jarvis-gate">
          <div className="jarvis-gate-icon">
            <Crown size={20} strokeWidth={2} />
          </div>
          <div className="jarvis-gate-title">{t("jarvis.expired.title")}</div>
          <div className="jarvis-gate-desc">
            {t("jarvis.expired.desc", { time: fmtResetClock(quota?.resetAt) })}
          </div>
          <button type="button" className="jarvis-upgrade-btn" onClick={onOpenStore}>
            <Sparkles size={13} strokeWidth={2.2} />
            <span>{t("jarvis.expired.cta")}</span>
          </button>
        </div>
      ) : (
        <>
          <div className="jarvis-stage">
            <button
              type="button"
              className={`jarvis-orb is-${phase}`}
              aria-label={phase === "listening" ? t("jarvis.stopMic") : t("jarvis.startMic")}
              title={isTr ? "Konuş (Space)" : "Speak (Space)"}
              onClick={() => {
                ensureAudioCtx();
                void toggleMic();
              }}
            >
              <svg className="jarvis-orb-svg" viewBox="0 0 120 120" aria-hidden="true">
                <circle className="jarvis-ring-outer" cx="60" cy="60" r="52" />
                <circle className="jarvis-ring-ticks" cx="60" cy="60" r="44" />
                <circle className="jarvis-ring-inner" cx="60" cy="60" r="32" />
              </svg>
              <span ref={orbCoreRef} className="jarvis-orb-core">
                {phase === "thinking" ||
                phase === "transcribing" ||
                phase === "connecting" ||
                phase === "preparing" ? (
                  <Loader2 size={17} className="jarvis-spin" />
                ) : phase === "listening" ? (
                  <MicOff size={17} strokeWidth={2.2} />
                ) : (
                  <Mic size={17} strokeWidth={2.2} />
                )}
              </span>
            </button>

            <div className="jarvis-readout-wrap">
              <div ref={feedRef} className="jarvis-readout">
                {turns.length === 0 && !errorText ? (
                  <div className="jarvis-reply-line is-hint">
                    <span>{t("jarvis.hint")}</span>
                    {contextSnapshot?.mediaPlaying && contextSnapshot?.mediaTitle && (
                      <span className="jarvis-media-chip">♪ {contextSnapshot.mediaTitle}</span>
                    )}
                    <span className="jarvis-kbd-hint">Space</span>
                  </div>
                ) : (
                  turns.map((turn, idx) => (
                    <div
                      key={idx}
                      className={turn.role === "user" ? "jarvis-user-line" : "jarvis-reply-line"}
                    >
                      {turn.role === "user" ? `“${turn.content}”` : turn.content}
                    </div>
                  ))
                )}
                {errorText && <div className="jarvis-reply-line is-error">{errorText}</div>}
                {chips.length > 0 && (
                  <div className="jarvis-chips">
                    {chips.map((c, idx) => (
                      <span className="jarvis-action-chip" key={`${c}-${idx}`}>
                        <Check size={10} strokeWidth={2.5} />
                        {c}
                      </span>
                    ))}
                  </div>
                )}
                {pendingPower && (
                  <div className="jarvis-confirm-bar">
                    <span>
                      {pendingPower === "restart"
                        ? t("cc.power.confirmRestart")
                        : t("cc.power.confirmShutdown")}
                    </span>
                    <button
                      type="button"
                      className="jarvis-confirm-btn"
                      onClick={() => setPendingPower(null)}
                    >
                      {t("cc.power.confirmCancel")}
                    </button>
                    <button
                      type="button"
                      className="jarvis-confirm-btn is-danger"
                      onClick={() => void confirmPower()}
                    >
                      {t("cc.power.confirmYes")}
                    </button>
                  </div>
                )}
              </div>
              {(lastSpeakRef.current || lastAssistantText || turns.length > 0) && (
                <div className="jarvis-stage-tools">
                  {lastSpeakRef.current && (
                    <button
                      type="button"
                      className="jarvis-tool-btn"
                      title={isTr ? "Son yanıtı tekrar dinle" : "Replay last response"}
                      onClick={replayLast}
                    >
                      <RotateCcw size={10.5} strokeWidth={2} />
                    </button>
                  )}
                  {lastAssistantText && (
                    <button
                      type="button"
                      className="jarvis-tool-btn"
                      title={isTr ? "Yanıtı kopyala" : "Copy reply"}
                      onClick={() => void copyLastReply()}
                    >
                      {copiedReply ? <Check size={10.5} strokeWidth={2.3} /> : <Copy size={10.5} strokeWidth={2} />}
                    </button>
                  )}
                  {turns.length > 0 && (
                    <button
                      type="button"
                      className="jarvis-tool-btn"
                      title={isTr ? "Sohbeti temizle" : "Clear chat"}
                      onClick={clearChat}
                    >
                      <Trash2 size={10.5} strokeWidth={2} />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Quick prompts row */}
          {turns.length === 0 && (
            <div className="jarvis-quick-row">
              {quickPrompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="jarvis-quick-chip"
                  onClick={() => void submitMessage(p)}
                >
                  {p}
                </button>
              ))}
            </div>
          )}

          {/* Input Bar */}
          <form
            className="jarvis-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              void submitMessage(input);
            }}
          >
            <input
              ref={inputRef}
              type="text"
              className="jarvis-input"
              value={input}
              placeholder={t("jarvis.placeholder")}
              onChange={(e) => setInput(e.target.value)}
              onFocus={() => onInputFocusChange?.(true)}
              onBlur={() => onInputFocusChange?.(false)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") onClose();
              }}
              disabled={phase === "thinking" || phase === "transcribing"}
            />
            <button
              type="submit"
              className="jarvis-send-btn"
              disabled={!input.trim() || phase === "thinking" || phase === "transcribing"}
              aria-label={t("ai.send")}
            >
              <Send size={13} strokeWidth={2.2} />
            </button>
          </form>
        </>
      )}
    </div>
  );
}

export default NotchJarvis;
