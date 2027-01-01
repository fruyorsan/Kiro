import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  Camera,
  Check,
  ChevronDown,
  Compass,
  Copy,
  Crop,
  Home,
  MessageSquare,
  Pause,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { renderThemePetSvg } from "./components/petArt";
import { usePetPreview, useSeason } from "./season";
import { DEV_UNLOCK, entitlementHasTheme, useEntitlements } from "./store/entitlements";
import { isPremiumTheme } from "./store/catalog";
import { getLoadedPack, useInstalledPacks } from "./packs/packStore";
import { AiMarkdown } from "./aiMarkdown";

type FollowMood =
  | "sprint"
  | "chase"
  | "curious"
  | "sniff"
  | "look"
  | "startle"
  | "thinking"
  | "happy"
  | "idle";

type PetUiMode = "follow" | "pill" | "menu" | "ask" | "snip";

interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
  hasImage?: boolean;
  hasSelection?: boolean;
}

interface SnipData {
  preview: string;
  mon_x: number;
  mon_y: number;
  mon_w: number;
  mon_h: number;
}

interface SelectionPayload {
  text: string;
  x: number;
  y: number;
}

const PROVIDER_LIST: Array<{ id: string; label: string }> = [
  { id: "gemini", label: "Gemini" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "openai", label: "ChatGPT" },
  { id: "claude", label: "Claude" },
  { id: "deepseek", label: "DeepSeek" },
  { id: "groq", label: "Groq" },
  { id: "mistral", label: "Mistral" },
  { id: "xai", label: "Grok (xAI)" },
  { id: "perplexity", label: "Perplexity" },
  { id: "freebuff", label: "Freebuff" },
];

const PROVIDER_LABELS: Record<string, string> = Object.fromEntries(
  PROVIDER_LIST.map((p) => [p.id, p.label])
);

function getLang(): "tr" | "en" {
  try {
    const raw = (localStorage.getItem("kiro-language") || navigator.language || "en").toLowerCase();
    return raw.startsWith("tr") ? "tr" : "en";
  } catch {
    return "en";
  }
}

function getCopy(lang: "tr" | "en") {
  const tr = lang === "tr";
  return {
    tr,
    placeholder: tr ? "Bir şey sor..." : "Ask anything...",
    shotPlaceholder: tr ? "Bu görsel hakkında sor..." : "Ask about this screenshot...",
    selPlaceholder: tr ? "Seçili metin hakkında sor..." : "Ask about this selection...",
    thinking: tr ? "Düşünüyorum..." : "Thinking...",
    shotCapturing: tr ? "Ekran taranıyor..." : "Capturing screen...",
    shotReady: tr ? "Ekran görüntüsü" : "Screenshot",
    shotError: tr ? "Ekran görüntüsü alınamadı" : "Could not capture screen",
    defaultShotPrompt: tr
      ? "Bu ekran görüntüsünü incele ve kısaca yardımcı ol."
      : "Examine this screenshot and help concisely.",
    hint: tr
      ? "Çift tık: sor · Sağ tık: menü · Metin seç: hızlı aksiyon"
      : "Double-click: ask · Right-click: menu · Select text: quick actions",
    // Pill actions
    actAsk: tr ? "Sor" : "Ask",
    actExplain: tr ? "Açıkla" : "Explain",
    actTranslate: tr ? "Çevir" : "Translate",
    actSummarize: tr ? "Özetle" : "Summarize",
    // Menu
    menuTitle: tr ? "Pet AI" : "Pet AI",
    menuSnip: tr ? "Alan Seç & Sor" : "Snip Region & Ask",
    menuSnipSub: tr ? "Ekrandan bölge kırp" : "Crop a screen area",
    menuFullShot: tr ? "Ekranı Tara & Sor" : "Scan Screen & Ask",
    menuFullShotSub: tr ? "Tüm ekranı analiz et" : "Analyze full monitor",
    menuChat: tr ? "Hızlı Sor" : "Quick Ask",
    menuChatSub: tr ? "Yazarak sohbet et" : "Ask anything by text",
    menuRoam: tr ? "Bilgisayarda Gezdir" : "Roam Desktop",
    menuRoamSub: tr ? "Pencere & ekranda gezsin" : "Walk across windows & screen",
    menuRoamStop: tr ? "Gezdirmeyi Durdur" : "Stop Roaming",
    menuRoamStopSub: tr ? "İmleç takibine dön" : "Return to cursor follow",
    menuHome: tr ? "Yuvaya Gönder" : "Send Home",
    greetLine: tr ? "Sağ tıkla: sor · gezdir! ✨" : "Right-click: ask · roam! ✨",
    roamGreetLine: tr ? "Geziyorum! Tıkla: durdur" : "Roaming! Click to stop",
    roamStoppedLine: tr ? "Takibe döndüm! ✨" : "Back to following! ✨",
    roamStopPill: tr ? "Durdur" : "Stop",
    // Snip overlay
    snipHint: tr
      ? "Sormak istediğin alanı sürükleyip seç · Esc / Sağ tık iptal"
      : "Drag to select a region · Esc / Right-click to cancel",
    // Header / chat
    newChat: tr ? "Yeni sohbet" : "New chat",
    close: tr ? "Kapat" : "Close",
    copy: tr ? "Kopyala" : "Copy",
    copied: tr ? "Kopyalandı" : "Copied",
    retry: tr ? "Tekrar" : "Retry",
    stop: tr ? "Durdur" : "Stop",
    remove: tr ? "Kaldır" : "Remove",
    explainPrompt: (txt: string) =>
      tr
        ? `Şu metni açık, net ve kısa bir şekilde açıkla:\n\n"""${txt}"""`
        : `Explain this text clearly and concisely:\n\n"""${txt}"""`,
    translatePrompt: (txt: string) =>
      tr
        ? `Şu metni doğal şekilde Türkçeye çevir (zaten Türkçeyse İngilizceye çevir):\n\n"""${txt}"""`
        : `Translate this text naturally to English (if already English, translate to Turkish):\n\n"""${txt}"""`,
    summarizePrompt: (txt: string) =>
      tr
        ? `Şu metni birkaç madde halinde kısaca özetle:\n\n"""${txt}"""`
        : `Summarize this text briefly in a few bullet points:\n\n"""${txt}"""`,
  };
}

function buildContextualPrompt(
  history: ChatMessage[],
  userText: string,
  selection: string | null
): string {
  const recent = history.slice(-6); // last 3 turns
  const parts: string[] = [];
  if (recent.length > 0) {
    parts.push("Previous conversation:");
    for (const m of recent) {
      parts.push(`${m.role === "user" ? "User" : "Assistant"}: ${m.text.slice(0, 800)}`);
    }
    parts.push("");
  }
  if (selection) {
    parts.push(`Selected text context:\n"""${selection}"""\n`);
  }
  parts.push(userText);
  return parts.join("\n");
}

/**
 * Floating cursor pet AI companion (`pet.html`).
 *
 * Modes:
 * - follow: animates beside the cursor; double-click opens chat, right-click opens menu
 * - pill: appears automatically when user selects text anywhere on screen
 * - menu: right-click quick actions (region snip, full screenshot, chat, send home)
 * - snip: full-monitor region capture overlay
 * - ask: multi-turn AI chat with markdown, provider switcher, context chips & quick snaps
 */
export function Pet() {
  const entitlements = useEntitlements();
  useInstalledPacks();
  const season = useSeason();
  const petPreview = usePetPreview();
  const activeSeason = petPreview ?? season;

  const [lang, setLang] = useState<"tr" | "en">(getLang);
  const t = getCopy(lang);

  const [following, setFollowing] = useState(false);
  const [roaming, setRoaming] = useState(false);
  const [roamHover, setRoamHover] = useState(false);
  const [tilt, setTilt] = useState(0);
  const [bubbleMode, setBubbleMode] = useState<"greet" | "roam" | "stopped">("greet");
  const [bubbleSeq, setBubbleSeq] = useState(0);
  const [facing, setFacing] = useState<number>(1);
  const [mood, setMood] = useState<FollowMood>("chase");
  const [uiMode, setUiMode] = useState<PetUiMode>("follow");
  const [provider, setProvider] = useState<string>("openrouter");
  const [providerOpen, setProviderOpen] = useState(false);
  const [showHint, setShowHint] = useState(true);

  // Context attachments
  const [selectedText, setSelectedText] = useState<string | null>(null);
  const [selAnchor, setSelAnchor] = useState<{ x: number; y: number } | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [shotBusy, setShotBusy] = useState(false);

  // Region snip state
  const [snipData, setSnipData] = useState<SnipData | null>(null);
  const [snipStart, setSnipStart] = useState<{ x: number; y: number } | null>(null);
  const [snipCur, setSnipCur] = useState<{ x: number; y: number } | null>(null);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [streamAnswer, setStreamAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [lastPrompt, setLastPrompt] = useState<{ prompt: string; image: string | null; sel: string | null } | null>(null);

  const modeRef = useRef<PetUiMode>("follow");
  modeRef.current = uiMode;
  const startingSnipRef = useRef(false);
  const snipStartRef = useRef<{ x: number; y: number } | null>(null);
  const finishingSnipRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const requestRef = useRef(0);
  const streamRef = useRef<string | null>(null);
  const msgIdRef = useRef(1);
  const askExpandedRef = useRef(false);

  // Auto-hide the micro-hint bubble after 5.6 seconds whenever it changes.
  useEffect(() => {
    if (!following) {
      setShowHint(true);
      setBubbleMode("greet");
      return;
    }
    setShowHint(true);
    const id = window.setTimeout(() => setShowHint(false), 5600);
    return () => window.clearTimeout(id);
  }, [following, bubbleSeq]);

  // Sync provider & language live from backend settings.
  const syncSettings = useCallback(() => {
    invoke<Record<string, unknown>>("load_settings")
      .then((s) => {
        if (s && typeof s["kiro-ai-provider"] === "string") {
          setProvider(s["kiro-ai-provider"]);
        }
        if (s && typeof s["kiro-language"] === "string") {
          setLang(s["kiro-language"].toLowerCase().startsWith("tr") ? "tr" : "en");
        }
      })
      .catch(() => {
        try {
          const p = localStorage.getItem("kiro-ai-provider");
          if (p) setProvider(p);
        } catch {
          /* ignore */
        }
      });
  }, []);

  useEffect(() => {
    syncSettings();
    let alive = true;
    let off: (() => void) | undefined;
    listen("settings-changed", () => {
      if (alive) syncSettings();
    })
      .then((fn) => {
        if (alive) off = fn;
        else fn();
      })
      .catch(() => {});
    return () => {
      alive = false;
      off?.();
    };
  }, [syncSettings]);

  const syncWindowSize = useCallback(
    (mode: PetUiMode, expanded: boolean, anchor?: { x: number; y: number } | null) => {
      const backendMode =
        mode === "ask"
          ? expanded
            ? "ask-expanded"
            : "ask-compact"
          : mode === "snip"
          ? "snip"
          : mode;
      if (backendMode === "snip") return;
      invoke("set_pet_ui_mode", {
        mode: backendMode,
        anchorX: anchor?.x ?? null,
        anchorY: anchor?.y ?? null,
      }).catch(() => {});
    },
    []
  );

  const stopStream = useCallback(() => {
    requestRef.current += 1;
    streamRef.current = null;
    setBusy(false);
    setElapsed(0);
  }, []);

  const backToFollow = useCallback(
    (tellBackend = true) => {
      modeRef.current = "follow";
      stopStream();
      setProviderOpen(false);
      setUiMode("follow");
      setSnipData(null);
      setSnipStart(null);
      setSnipCur(null);
      setShotBusy(false);
      setError("");
      setStreamAnswer("");
      askExpandedRef.current = false;
      if (tellBackend) {
        invoke("set_pet_ui_mode", { mode: "follow", anchorX: null, anchorY: null }).catch(() => {});
      }
    },
    [stopStream]
  );

  const openAskBox = useCallback(
    (opts?: { expanded?: boolean; anchor?: { x: number; y: number } | null; keepSel?: boolean; keepShot?: boolean; keepError?: boolean }) => {
      const expanded = opts?.expanded ?? (messages.length > 0 || busy);
      askExpandedRef.current = expanded;
      setUiMode("ask");
      setProviderOpen(false);
      if (!opts?.keepError) setError("");
      if (!opts?.keepSel) setSelectedText(null);
      if (!opts?.keepShot) setShot(null);
      invoke("ai_warm").catch(() => {});
      syncWindowSize("ask", expanded, opts?.anchor ?? selAnchor);
      window.setTimeout(() => inputRef.current?.focus(), 100);
    },
    [messages.length, busy, selAnchor, syncWindowSize]
  );

  // Expand ask window automatically once content arrives.
  useEffect(() => {
    if (uiMode !== "ask") return;
    const shouldExpand = messages.length > 0 || !!streamAnswer || busy || !!error;
    if (shouldExpand && !askExpandedRef.current) {
      askExpandedRef.current = true;
      syncWindowSize("ask", true, null);
    }
  }, [uiMode, messages.length, streamAnswer, busy, error, syncWindowSize]);

  // Auto-scroll conversation thread to bottom while streaming.
  useEffect(() => {
    if (threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [messages.length, streamAnswer, busy]);

  // Elapsed timer while AI responds.
  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    const id = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [busy]);

  // Keep body classes synchronized.
  useEffect(() => {
    document.body.classList.add("pet-following");
    document.body.classList.toggle("pet-asking", uiMode !== "follow");
    return () => {
      document.body.classList.remove("pet-following", "pet-asking");
    };
  }, [uiMode]);

  // Backend event listeners.
  useEffect(() => {
    let alive = true;
    const offs: Array<() => void> = [];
    const bind = <T,>(event: string, fn: (payload: T) => void) => {
      listen<T>(event, (e) => {
        if (alive) fn(e.payload);
      })
        .then((off) => {
          if (alive) offs.push(off);
          else off();
        })
        .catch(() => {});
    };

    bind<number>("kiro-pet-follow-facing", (f) => setFacing(f < 0 ? -1 : 1));
    bind<number>("kiro-pet-follow-tilt", (deg) => {
      if (typeof deg === "number" && Number.isFinite(deg)) {
        setTilt(Math.max(-14, Math.min(14, deg)));
      }
    });
    bind<string>("kiro-pet-follow-mood", (m) => {
      if (m) setMood(m as FollowMood);
    });
    bind<boolean>("kiro-pet-follow-state", (next) => {
      setFollowing(!!next);
      if (next) {
        setMood("chase");
      } else {
        setRoaming(false);
        setRoamHover(false);
        setBubbleMode("greet");
        backToFollow(false);
        setMessages([]);
        setSelectedText(null);
        setShot(null);
        setDraft("");
      }
    });
    bind<boolean>("kiro-pet-roam-state", (next) => {
      const on = !!next;
      setRoaming(on);
      if (!on) setRoamHover(false);
      setBubbleMode(on ? "roam" : "stopped");
      setBubbleSeq((s) => s + 1);
    });
    bind<boolean>("kiro-pet-roam-hover", (h) => {
      setRoamHover(!!h);
    });
    bind<SelectionPayload>("kiro-pet-selection", (payload) => {
      if (!payload || !payload.text) return;
      setSelectedText(payload.text);
      setSelAnchor({ x: payload.x, y: payload.y });
      setProviderOpen(false);
      setUiMode("pill");
      setMood("curious");
    });
    bind<{ x: number; y: number }>("kiro-pet-open-menu", () => {
      setProviderOpen(false);
      setUiMode("menu");
      setMood("curious");
    });
    bind<{ id: string; delta: string }>("ai-stream", (payload) => {
      if (!payload || !streamRef.current || payload.id !== streamRef.current) return;
      if (payload.delta) setStreamAnswer((prev) => prev + payload.delta);
    });

    return () => {
      alive = false;
      for (const off of offs) off();
    };
  }, [backToFollow]);

  // Dismiss pill/menu when Esc is pressed or window loses focus (with brief grace).
  useEffect(() => {
    if (uiMode === "follow") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (uiMode === "snip") {
        invoke("cancel_pet_snip").catch(() => {});
        backToFollow(false);
      } else if (uiMode === "ask" && busy) {
        stopStream();
        setStreamAnswer("");
      } else {
        backToFollow(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [uiMode, busy, backToFollow, stopStream]);

  // Soft blur dismiss for pill and right-click menu.
  useEffect(() => {
    if (uiMode !== "pill" && uiMode !== "menu") return;
    let mountedAt = Date.now();
    const onBlur = () => {
      if (Date.now() - mountedAt < 250) return;
      if (startingSnipRef.current) return;
      if (modeRef.current === "pill" || modeRef.current === "menu") {
        backToFollow(true);
      }
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [uiMode, backToFollow]);

  const sendPrompt = useCallback(
    async (rawPrompt?: string, overrideShot?: string | null, overrideSel?: string | null, isRetry = false) => {
      if (busy) return;
      const useShot = overrideShot !== undefined ? overrideShot : shot;
      const useSel = overrideSel !== undefined ? overrideSel : selectedText;
      const typed = (rawPrompt ?? draft).trim();
      if (!typed && !useShot && !useSel) return;

      const userDisplay = typed || (useShot ? t.defaultShotPrompt : useSel?.slice(0, 120) || "");
      const finalPrompt = buildContextualPrompt(
        messages,
        typed || t.defaultShotPrompt,
        isRetry || rawPrompt === undefined ? useSel : null
      );

      if (!isRetry) {
        setMessages((prev) => [
          ...prev,
          {
            id: msgIdRef.current++,
            role: "user",
            text: userDisplay,
            hasImage: !!useShot,
            hasSelection: !!useSel && rawPrompt === undefined,
          },
        ]);
      }
      setDraft("");
      setError("");
      setStreamAnswer("");
      setBusy(true);
      setElapsed(0);
      setMood("thinking");
      setLastPrompt({ prompt: typed || t.defaultShotPrompt, image: useShot ?? null, sel: useSel ?? null });
      if (!askExpandedRef.current) {
        askExpandedRef.current = true;
        syncWindowSize("ask", true, null);
      }

      const request = ++requestRef.current;
      const streamId =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${request}`;
      streamRef.current = streamId;

      try {
        const reply = await invoke<string>("ai_ask", {
          prompt: finalPrompt,
          images: useShot ? [useShot] : [],
          streamId,
        });
        if (request !== requestRef.current) return;
        setMessages((prev) => [
          ...prev,
          { id: msgIdRef.current++, role: "assistant", text: reply },
        ]);
        setStreamAnswer("");
        setShot(null);
        setSelectedText(null);
        setMood("happy");
      } catch (err) {
        if (request !== requestRef.current) return;
        setError(typeof err === "string" ? err : String(err));
        setMood("startle");
      } finally {
        if (request === requestRef.current) {
          setBusy(false);
          streamRef.current = null;
        }
      }
    },
    [busy, shot, selectedText, draft, messages, t.defaultShotPrompt, syncWindowSize]
  );

  const captureFullScreen = useCallback(async () => {
    modeRef.current = "ask";
    setUiMode("ask");
    askExpandedRef.current = messages.length > 0;
    syncWindowSize("ask", askExpandedRef.current, null);
    setShotBusy(true);
    setError("");
    try {
      const data = await invoke<string>("capture_screen_for_ai", { maxWidth: 1400 });
      if (modeRef.current !== "ask") return;
      if (data && data.startsWith("data:image/")) {
        setShot(data);
      } else {
        setError(t.shotError);
      }
    } catch {
      if (modeRef.current === "ask") setError(t.shotError);
    } finally {
      if (modeRef.current === "ask") {
        setShotBusy(false);
        window.setTimeout(() => inputRef.current?.focus(), 100);
      }
    }
  }, [messages.length, syncWindowSize, t.shotError]);

  const startSnip = useCallback(async () => {
    const startedMode = modeRef.current;
    startingSnipRef.current = true;
    finishingSnipRef.current = false;
    snipStartRef.current = null;
    setProviderOpen(false);
    setSnipStart(null);
    setSnipCur(null);
    try {
      const data = await invoke<SnipData>("start_pet_snip");
      if (modeRef.current !== startedMode && modeRef.current !== "snip") {
        invoke("cancel_pet_snip").catch(() => {});
        return;
      }
      setSnipData(data);
      setUiMode("snip");
    } catch (err) {
      if (modeRef.current === "follow") return;
      const msg = typeof err === "string" && err.trim() ? err : t.shotError;
      setError(msg);
      openAskBox({ expanded: false, keepSel: true, keepShot: true, keepError: true });
    } finally {
      window.setTimeout(() => {
        startingSnipRef.current = false;
      }, 250);
    }
  }, [openAskBox, t.shotError]);

  const finishSnipSelection = useCallback(
    async (s: { x: number; y: number }, e: { x: number; y: number }) => {
      if (finishingSnipRef.current || !snipData) return;
      const vw = window.innerWidth || 1;
      const vh = window.innerHeight || 1;
      const left = Math.min(s.x, e.x);
      const top = Math.min(s.y, e.y);
      const width = Math.abs(e.x - s.x);
      const height = Math.abs(e.y - s.y);
      if (width < 16 || height < 16) {
        invoke("cancel_pet_snip").catch(() => {});
        backToFollow(false);
        return;
      }
      finishingSnipRef.current = true;
      const nx = Math.max(0, Math.min(1, left / vw));
      const ny = Math.max(0, Math.min(1, top / vh));
      const nw = Math.max(0.01, Math.min(1 - nx, width / vw));
      const nh = Math.max(0.01, Math.min(1 - ny, height / vh));
      const anchorX = snipData.mon_x + Math.round(((left + width * 0.5) / vw) * snipData.mon_w);
      const anchorY = snipData.mon_y + Math.round(((top + height) / vh) * snipData.mon_h);
      try {
        const cropped = await invoke<string>("finish_pet_snip", {
          nx,
          ny,
          nw,
          nh,
          anchorX,
          anchorY,
          maxWidth: 1400,
        });
        setSnipData(null);
        setSnipStart(null);
        if (modeRef.current !== "snip") {
          return;
        }
        setSnipCur(null);
        setShot(cropped);
        setError("");
        askExpandedRef.current = false;
        setUiMode("ask");
        invoke("ai_warm").catch(() => {});
        window.setTimeout(() => inputRef.current?.focus(), 100);
      } catch (err) {
        const msg = typeof err === "string" && err.trim() ? err : t.shotError;
        setSnipData(null);
        setSnipStart(null);
        setSnipCur(null);
        invoke("cancel_pet_snip").catch(() => {});
        setError(msg);
        openAskBox({ expanded: false, keepSel: true, keepShot: true, keepError: true });
      } finally {
        finishingSnipRef.current = false;
      }
    },
    [snipData, backToFollow, openAskBox, t.shotError]
  );

  const switchProvider = useCallback((id: string) => {
    setProvider(id);
    setProviderOpen(false);
    try {
      localStorage.setItem("kiro-ai-provider", id);
    } catch {
      /* ignore */
    }
    invoke("save_setting", { key: "kiro-ai-provider", value: id }).catch(() => {});
  }, []);

  const handleCopy = (id: number, txt: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1400);
  };

  const handleHeaderDrag = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    getCurrentWebviewWindow().startDragging().catch(() => {});
  };

  const allowFlip = getLoadedPack(activeSeason)?.behavior?.petFlip !== false;
  const petSvg = renderThemePetSvg(activeSeason, "follow");
  const themeOwnsPet = isPremiumTheme(activeSeason) && entitlementHasTheme(entitlements, activeSeason);
  const unlocked = DEV_UNLOCK || petPreview !== null || entitlements.pets || themeOwnsPet;

  if (!unlocked || !petSvg) return null;

  const flipDir = allowFlip ? facing : 1;
  const providerLabel = PROVIDER_LABELS[provider] ?? "AI";

  // ── Mode 4: Fullscreen region snip overlay ─────────────────────────────
  if (uiMode === "snip" && snipData) {
    const hasRect = !!(snipStart && snipCur);
    const rx = hasRect ? Math.min(snipStart.x, snipCur.x) : 0;
    const ry = hasRect ? Math.min(snipStart.y, snipCur.y) : 0;
    const rw = hasRect ? Math.abs(snipCur.x - snipStart.x) : 0;
    const rh = hasRect ? Math.abs(snipCur.y - snipStart.y) : 0;

    return (
      <div
        className="pet-snip-overlay"
        onContextMenu={(e) => {
          e.preventDefault();
          invoke("cancel_pet_snip").catch(() => {});
          backToFollow(false);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const pt = { x: e.clientX, y: e.clientY };
          snipStartRef.current = pt;
          setSnipStart(pt);
          setSnipCur(pt);
        }}
        onPointerMove={(e) => {
          if (!snipStartRef.current) return;
          setSnipCur({ x: e.clientX, y: e.clientY });
        }}
        onPointerUp={(e) => {
          const start = snipStartRef.current;
          if (!start) return;
          snipStartRef.current = null;
          const end = { x: e.clientX, y: e.clientY };
          void finishSnipSelection(start, end);
        }}
        onPointerCancel={() => {
          snipStartRef.current = null;
          setSnipStart(null);
          setSnipCur(null);
        }}
      >
        <img className="pet-snip-bg" src={snipData.preview} alt="" draggable={false} />
        <div className="pet-snip-hint">{t.snipHint}</div>
        {hasRect && rw > 2 && rh > 2 && (
          <div
            className="pet-snip-rect"
            style={{ left: rx, top: ry, width: rw, height: rh }}
          >
            <span className="pet-snip-dim">
              {Math.round(rw)} × {Math.round(rh)}
            </span>
          </div>
        )}
      </div>
    );
  }

  // ── Mode 2: Text Selection Action Pill ─────────────────────────────────
  if (uiMode === "pill" && selectedText) {
    const preview = selectedText.replace(/\s+/g, " ").slice(0, 56);
    const isLong = selectedText.length > 120;
    return (
      <div className="pet-pill-wrap">
        <div className="pet-pill">
          <div className="pet-pill-top">
            <span className="pet-pill-avatar">{petSvg}</span>
            <span className="pet-pill-quote" title={selectedText}>
              “{preview}{selectedText.length > 56 ? "…" : ""}”
            </span>
            <button
              type="button"
              className="pet-pill-close"
              onClick={() => backToFollow(true)}
              aria-label={t.close}
            >
              <X size={12} />
            </button>
          </div>
          <div className="pet-pill-actions">
            <button
              type="button"
              className="pet-pill-btn primary"
              onClick={() => openAskBox({ expanded: false, keepSel: true })}
            >
              <MessageSquare size={11} />
              <span>{t.actAsk}</span>
            </button>
            <button
              type="button"
              className="pet-pill-btn"
              onClick={() => {
                const txt = selectedText;
                openAskBox({ expanded: true, keepSel: true });
                void sendPrompt(t.explainPrompt(txt), null, txt);
              }}
            >
              <Sparkles size={11} />
              <span>{t.actExplain}</span>
            </button>
            <button
              type="button"
              className="pet-pill-btn"
              onClick={() => {
                const txt = selectedText;
                openAskBox({ expanded: true, keepSel: true });
                void sendPrompt(t.translatePrompt(txt), null, txt);
              }}
            >
              <span>{t.actTranslate}</span>
            </button>
            {isLong && (
              <button
                type="button"
                className="pet-pill-btn"
                onClick={() => {
                  const txt = selectedText;
                  openAskBox({ expanded: true, keepSel: true });
                  void sendPrompt(t.summarizePrompt(txt), null, txt);
                }}
              >
                <span>{t.actSummarize}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── Mode 3: Right-click Quick Menu ─────────────────────────────────────
  if (uiMode === "menu") {
    return (
      <div className="pet-menu-wrap" onContextMenu={(e) => e.preventDefault()}>
        <div className="pet-menu">
          <div className="pet-menu-head">
            <span className="pet-menu-avatar">{petSvg}</span>
            <span className="pet-menu-title">{t.menuTitle}</span>
            <span className="pet-menu-badge">
              <span className="pet-ask-dot" />
              {providerLabel}
            </span>
            <button
              type="button"
              className="pet-menu-close"
              onClick={() => backToFollow(true)}
              aria-label={t.close}
            >
              <X size={11} />
            </button>
          </div>

          <button type="button" className="pet-menu-item accent" onClick={() => void startSnip()}>
            <span className="pet-menu-ico is-snip">
              <Crop size={14} />
            </span>
            <span className="pet-menu-text">
              <span className="pet-menu-label">{t.menuSnip}</span>
              <span className="pet-menu-sub">{t.menuSnipSub}</span>
            </span>
          </button>

          <button type="button" className="pet-menu-item" onClick={() => void captureFullScreen()}>
            <span className="pet-menu-ico is-shot">
              <Camera size={14} />
            </span>
            <span className="pet-menu-text">
              <span className="pet-menu-label">{t.menuFullShot}</span>
              <span className="pet-menu-sub">{t.menuFullShotSub}</span>
            </span>
          </button>

          <button type="button" className="pet-menu-item" onClick={() => openAskBox({ expanded: false })}>
            <span className="pet-menu-ico is-chat">
              <MessageSquare size={14} />
            </span>
            <span className="pet-menu-text">
              <span className="pet-menu-label">{t.menuChat}</span>
              <span className="pet-menu-sub">{t.menuChatSub}</span>
            </span>
          </button>

          <button
            type="button"
            className={`pet-menu-item${roaming ? " is-active" : ""}`}
            onClick={() => {
              const next = !roaming;
              setRoaming(next);
              setRoamHover(false);
              backToFollow(true);
              invoke("set_pet_roam", { enabled: next }).catch(() => {});
            }}
          >
            <span className="pet-menu-ico is-roam">
              {roaming ? <Pause size={14} /> : <Compass size={14} />}
            </span>
            <span className="pet-menu-text">
              <span className="pet-menu-label">{roaming ? t.menuRoamStop : t.menuRoam}</span>
              <span className="pet-menu-sub">{roaming ? t.menuRoamStopSub : t.menuRoamSub}</span>
            </span>
          </button>

          <div className="pet-menu-sep" />

          <button
            type="button"
            className="pet-menu-item muted"
            onClick={() => {
              modeRef.current = "follow";
              backToFollow(false);
              setFollowing(false);
              invoke("stop_pet_follow").catch(() => {});
            }}
          >
            <Home size={13} />
            <span>{t.menuHome}</span>
          </button>
        </div>
      </div>
    );
  }

  // ── Mode 5: Pet AI Ask Box (Compact / Expanded) ────────────────────────
  if (uiMode === "ask") {
    const hasHistory = messages.length > 0 || !!streamAnswer || busy || !!error;
    return (
      <div className={`pet-ask${hasHistory ? " is-expanded" : ""}${busy ? " is-busy" : ""}`}>
        <div className="pet-ask-head" onMouseDown={handleHeaderDrag}>
          <span className="pet-ask-avatar">{petSvg}</span>
          <div className="pet-ask-provider-wrap">
            <button
              type="button"
              className="pet-ask-provider-btn"
              onClick={() => setProviderOpen((v) => !v)}
            >
              <span className="pet-ask-dot" />
              <span>{providerLabel}</span>
              <ChevronDown size={11} />
            </button>
            {providerOpen && (
              <div className="pet-ask-provider-menu">
                {PROVIDER_LIST.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`pet-ask-provider-opt${provider === p.id ? " active" : ""}`}
                    onClick={() => switchProvider(p.id)}
                  >
                    <span>{p.label}</span>
                    {provider === p.id && <Check size={11} />}
                  </button>
                ))}
              </div>
            )}
          </div>
          {busy && <span className="pet-ask-elapsed">{elapsed}s</span>}
          <div className="pet-ask-head-actions">
            {messages.length > 0 && (
              <button
                type="button"
                className="pet-ask-icon-btn"
                title={t.newChat}
                onClick={() => {
                  stopStream();
                  setMessages([]);
                  setStreamAnswer("");
                  setError("");
                  setSelectedText(null);
                  setShot(null);
                  askExpandedRef.current = false;
                  syncWindowSize("ask", false, null);
                }}
              >
                <RotateCcw size={12} />
              </button>
            )}
            <button
              type="button"
              className="pet-ask-icon-btn"
              title={t.close}
              onClick={() => backToFollow(true)}
            >
              <X size={13} />
            </button>
          </div>
        </div>

        {(shot || shotBusy || selectedText) && (
          <div className="pet-ask-context">
            {shotBusy && <span className="pet-ask-chip">{t.shotCapturing}</span>}
            {shot && (
              <div className="pet-ask-shot">
                <img className="pet-ask-thumb" src={shot} alt="screenshot" />
                <span className="pet-ask-shot-note">{t.shotReady}</span>
                <button
                  type="button"
                  className="pet-ask-chip-x"
                  onClick={() => setShot(null)}
                  disabled={busy}
                  aria-label={t.remove}
                >
                  <X size={11} />
                </button>
              </div>
            )}
            {selectedText && (
              <div className="pet-ask-sel-chip">
                <span className="pet-ask-sel-text" title={selectedText}>
                  “{selectedText.replace(/\s+/g, " ").slice(0, 72)}
                  {selectedText.length > 72 ? "…" : ""}”
                </span>
                <button
                  type="button"
                  className="pet-ask-chip-x"
                  onClick={() => setSelectedText(null)}
                  disabled={busy}
                  aria-label={t.remove}
                >
                  <X size={11} />
                </button>
              </div>
            )}
          </div>
        )}

        {hasHistory && (
          <div className="pet-ask-thread" ref={threadRef}>
            {messages.map((m) => (
              <div key={m.id} className={`pet-msg is-${m.role}`}>
                {m.role === "assistant" ? (
                  <>
                    <div className="pet-msg-md">
                      <AiMarkdown text={m.text} />
                    </div>
                    <div className="pet-msg-tools">
                      <button
                        type="button"
                        className="pet-msg-tool-btn"
                        onClick={() => handleCopy(m.id, m.text)}
                      >
                        {copiedId === m.id ? <Check size={10} /> : <Copy size={10} />}
                        <span>{copiedId === m.id ? t.copied : t.copy}</span>
                      </button>
                      {lastPrompt && (
                        <button
                          type="button"
                          className="pet-msg-tool-btn"
                          onClick={() => void sendPrompt(lastPrompt.prompt, lastPrompt.image, lastPrompt.sel, true)}
                          disabled={busy}
                        >
                          <RotateCcw size={10} />
                          <span>{t.retry}</span>
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <span>{m.text}</span>
                )}
              </div>
            ))}
            {busy && (
              <div className="pet-msg is-assistant is-streaming">
                {streamAnswer ? (
                  <div className="pet-msg-md">
                    <AiMarkdown text={streamAnswer} />
                  </div>
                ) : (
                  <span className="pet-thinking">{t.thinking}</span>
                )}
              </div>
            )}
            {error && <div className="pet-msg is-error">{error}</div>}
          </div>
        )}

        <div className="pet-ask-composer">
          <button
            type="button"
            className="pet-ask-snap-btn"
            title={t.menuSnip}
            onClick={() => void startSnip()}
            disabled={busy}
          >
            <Crop size={13} />
          </button>
          <button
            type="button"
            className="pet-ask-snap-btn"
            title={t.menuFullShot}
            onClick={() => void captureFullScreen()}
            disabled={busy}
          >
            <Camera size={13} />
          </button>
          <textarea
            ref={inputRef}
            className="pet-ask-input"
            value={draft}
            rows={1}
            placeholder={shot ? t.shotPlaceholder : selectedText ? t.selPlaceholder : t.placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendPrompt();
              }
            }}
          />
          {busy ? (
            <button
              type="button"
              className="pet-ask-send is-stop"
              onClick={() => {
                stopStream();
                setStreamAnswer("");
              }}
              aria-label={t.stop}
            >
              <Square size={11} />
            </button>
          ) : (
            <button
              type="button"
              className="pet-ask-send"
              onClick={() => void sendPrompt()}
              disabled={!draft.trim() && !shot && !selectedText}
              aria-label={t.actAsk}
            >
              <Send size={13} />
            </button>
          )}
        </div>
      </div>
    );
  }

  // ── Mode 1: Cursor-Following / Roaming Pet ──────────────────────────────
  const bubbleText =
    bubbleMode === "roam"
      ? t.roamGreetLine
      : bubbleMode === "stopped"
      ? t.roamStoppedLine
      : t.greetLine;

  const handlePetRoamClick = (e: React.MouseEvent) => {
    if (!roaming || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setRoaming(false);
    setRoamHover(false);
    invoke("set_pet_roam", { enabled: false }).catch(() => {});
  };

  return (
    <div
      className={`pet-body ${following ? "is-following" : "is-resting"}${roaming ? " is-roaming" : ""}${roamHover ? " is-roam-hover" : ""} mood-${mood}`}
    >
      {following && roamHover && roaming ? (
        <div className="pet-bubble is-stop-pill" aria-hidden="true">
          <Pause size={10} />
        </div>
      ) : (
        following &&
        showHint && (
          <div key={bubbleSeq} className="pet-bubble" aria-hidden="true">
            {bubbleText}
          </div>
        )
      )}
      {following && mood === "sprint" && (
        <div className="pet-trail" style={{ transform: `scaleX(${flipDir})` }} aria-hidden="true">
          <span className="pet-trail-dot d1" />
          <span className="pet-trail-dot d2" />
        </div>
      )}
      <div
        className="pet-sprite"
        onClick={handlePetRoamClick}
        onContextMenu={(e) => {
          if (roaming) e.preventDefault();
        }}
      >
        <div
          className="pet-flip"
          style={{ transform: `rotate(${tilt}deg) scaleX(${flipDir})` }}
        >
          {petSvg}
        </div>
      </div>
      <div className="pet-ground" />
    </div>
  );
}
