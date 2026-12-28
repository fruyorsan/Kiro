import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Check,
  Crown,
  Loader2,
  Mic,
  MicOff,
  Pin,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useT } from "../i18n";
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

type JarvisPhase = "idle" | "connecting" | "preparing" | "listening" | "transcribing" | "thinking" | "speaking";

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
  "uygulamasına",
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
  const isTr = (localStorage.getItem("kiro-lang") || navigator.language || "tr")
    .toLowerCase()
    .startsWith("tr");
  const langCode = isTr ? "tr" : "en";

  const [phase, setPhase] = useState<JarvisPhase>("connecting");
  const [quota, setQuota] = useState<JarvisQuota | null>(null);
  const [expired, setExpired] = useState(false);
  const [muted, setMuted] = useState(() => localStorage.getItem("kiro-jarvis-muted") === "true");
  const [input, setInput] = useState("");
  const [lastUserText, setLastUserText] = useState("");
  const [replyText, setReplyText] = useState("");
  const [chips, setChips] = useState<string[]>([]);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [pendingPower, setPendingPower] = useState<"restart" | "shutdown" | null>(null);

  const historyRef = useRef<JarvisHistoryItem[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSrcRef = useRef<AudioBufferSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const aliveRef = useRef(true);
  const stoppingMicRef = useRef(false);
  const hooksRef = useRef(actionHooks);
  const ctxRef = useRef(contextSnapshot);
  hooksRef.current = actionHooks;
  ctxRef.current = contextSnapshot;

  const stopAudioPlayback = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioSrcRef.current) {
      try {
        audioSrcRef.current.stop();
        audioSrcRef.current.disconnect();
      } catch {
        /* ignore */
      }
      audioSrcRef.current = null;
    }
    setLevel(0);
  }, []);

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

  const playCloudTts = useCallback(
    async (text: string, overrideLang?: "tr" | "en") => {
      if (muted || !text.trim()) {
        if (aliveRef.current) setPhase("idle");
        return;
      }
      try {
        const ttsLang = overrideLang ?? detectMessageLang(text, langCode);
        const res = await invoke<{ mime: string; dataB64: string }>("jarvis_tts", {
          text,
          lang: ttsLang,
        });
        if (!aliveRef.current || !res?.dataB64 || !res?.mime) {
          if (aliveRef.current) setPhase("idle");
          return;
        }
        stopAudioPlayback();
        const bin = atob(res.dataB64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const ctx = ensureAudioCtx();
        if (!ctx) {
          if (aliveRef.current) setPhase("idle");
          return;
        }
        if (ctx.state === "suspended") {
          await ctx.resume().catch(() => {});
        }
        const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
        if (!aliveRef.current) return;
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -18;
        compressor.knee.value = 24;
        compressor.ratio.value = 3;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.15;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        const data = new Uint8Array(analyser.frequencyBinCount);
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(compressor);
        compressor.connect(analyser);
        analyser.connect(ctx.destination);
        audioSrcRef.current = src;
        setPhase("speaking");
        const tick = () => {
          if (!aliveRef.current || !audioSrcRef.current) return;
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          setLevel(Math.min(1, sum / (data.length * 145)));
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
        src.onended = () => {
          stopAudioPlayback();
          if (aliveRef.current) setPhase("idle");
        };
        src.start(0);
      } catch {
        stopAudioPlayback();
        if (aliveRef.current) setPhase("idle");
      }
    },
    [ensureAudioCtx, langCode, muted, stopAudioPlayback],
  );

  const collectContext = useCallback(async (): Promise<JarvisContextSnapshot> => {
    const snap: JarvisContextSnapshot = {
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      ...ctxRef.current,
    };
    try {
      const [cpu, ram] = await Promise.all([
        invoke<number>("get_cpu_usage").catch(() => undefined),
        invoke<number>("get_ram_usage").catch(() => undefined),
      ]);
      if (typeof cpu === "number" && Number.isFinite(cpu)) snap.cpu = Math.round(cpu);
      if (typeof ram === "number" && Number.isFinite(ram)) snap.ram = Math.round(ram);
    } catch {
      /* ignore */
    }
    return snap;
  }, []);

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
      setLastUserText(message);
      setInput("");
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
        setReplyText(res.reply);
        historyRef.current = [
          ...historyRef.current.slice(-6),
          { role: "user", content: message },
          { role: "assistant", content: res.reply },
        ];
        if (Array.isArray(res.actions) && res.actions.length > 0) {
          const outcome = await executeJarvisActions(res.actions, hooksRef.current, turnLang === "tr");
          if (!aliveRef.current) return;
          setChips(outcome.executedChips);
          if (outcome.pendingPower) setPendingPower(outcome.pendingPower);
        }
        if (!muted && res.speak) {
          void playCloudTts(res.speak, turnLang);
        } else {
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
    [collectContext, expired, isTr, langCode, muted, playCloudTts, stopAudioPlayback, t],
  );

  const stopMicAndTranscribe = useCallback(async () => {
    if (stoppingMicRef.current) return;
    stoppingMicRef.current = true;
    setLevel(0);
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
  }, [langCode, submitMessage, t]);

  const toggleMic = useCallback(async () => {
    if (expired) return;
    if (phase === "listening") {
      await stopMicAndTranscribe();
      return;
    }
    if (phase === "thinking" || phase === "transcribing" || phase === "connecting" || phase === "preparing") return;
    stopAudioPlayback();
    setErrorText(null);
    setPendingPower(null);
    try {
      const sttReady = await invoke<boolean>("jarvis_stt_status").catch(() => true);
      if (!sttReady) {
        if (!aliveRef.current) return;
        setPhase("preparing");
        setReplyText(t("jarvis.preparingHint"));
        await invoke("jarvis_prepare_stt");
        if (!aliveRef.current) return;
        setReplyText("");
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
  }, [expired, phase, stopAudioPlayback, stopMicAndTranscribe, t]);

  // Initialize session once when Jarvis mounts (zero network calls while closed!)
  useEffect(() => {
    aliveRef.current = true;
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

    let unLevel: (() => void) | undefined;
    let unAuto: (() => void) | undefined;
    let unExp: (() => void) | undefined;
    listen<number>("jarvis-mic-level", (ev) => {
      if (aliveRef.current) setLevel(ev.payload);
    }).then((fn) => { unLevel = fn; }).catch(() => {});
    listen("jarvis-mic-autostop", () => {
      if (aliveRef.current) void stopMicAndTranscribe();
    }).then((fn) => { unAuto = fn; }).catch(() => {});
    listen("jarvis-trial-expired", () => {
      if (aliveRef.current) {
        setExpired(true);
        setPhase("idle");
      }
    }).then((fn) => { unExp = fn; }).catch(() => {});

    return () => {
      aliveRef.current = false;
      unLevel?.();
      unAuto?.();
      unExp?.();
      stopAudioPlayback();
      onBusyChange?.(false);
      onInputFocusChange?.(false);
      if (audioCtxRef.current) {
        try { void audioCtxRef.current.close(); } catch { /* ignore */ }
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
  const orbScale = 1 + Math.min(0.18, level * 0.22);

  const quickPrompts = isTr
    ? ["Sistem durumu", "Müziği durdur", "5 dk sayaç"]
    : ["System status", "Pause music", "5m timer"];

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
        </div>
        <div className="jarvis-hud-actions">
          {!isLifetime && quota?.remainingSec != null ? (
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
            {muted ? <VolumeX size={13} strokeWidth={2} /> : <Volume2 size={13} strokeWidth={2} />}
          </button>
          <button
            type="button"
            className={`jarvis-icon-btn${pinned ? " is-active" : ""}`}
            aria-label={t("drop.pin")}
            title={t("drop.pin")}
            onClick={onTogglePin}
          >
            <Pin size={12.5} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="jarvis-icon-btn"
            aria-label={t("ai.close")}
            title={t("ai.close")}
            onClick={onClose}
          >
            <X size={13} strokeWidth={2.2} />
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
              <span
                className="jarvis-orb-core"
                style={{ transform: `scale(${orbScale.toFixed(3)})` }}
              >
                {phase === "thinking" || phase === "transcribing" || phase === "connecting" || phase === "preparing" ? (
                  <Loader2 size={18} className="jarvis-spin" />
                ) : phase === "listening" ? (
                  <MicOff size={18} strokeWidth={2.2} />
                ) : (
                  <Mic size={18} strokeWidth={2.2} />
                )}
              </span>
            </button>

            <div className="jarvis-readout">
              {lastUserText && (
                <div className="jarvis-user-line">“{lastUserText}”</div>
              )}
              <div className={`jarvis-reply-line${errorText ? " is-error" : ""}`}>
                {errorText || replyText || t("jarvis.hint")}
              </div>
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
          </div>

          {/* Quick prompts row */}
          {!lastUserText && !replyText && (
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
