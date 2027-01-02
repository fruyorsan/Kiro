import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Check,
  ClipboardCopy,
  Copy,
  Crown,
  FileUp,
  FolderOpen,
  Globe,
  Lock,
  Pin,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import { useT } from "../i18n";
import { useEntitlements } from "../store/entitlements";

export interface DropSharedFile {
  id: string;
  name: string;
  path: string;
  size: number;
}

export interface DropReceivedItem {
  id: string;
  kind: "file" | "text";
  name: string;
  path?: string | null;
  text?: string | null;
  size: number;
  from: "phone" | "pc";
  mode: "lan" | "cloud";
  timestampMs: number;
}

export interface PendingApprovalInfo {
  mode: "lan" | "cloud";
  device: string;
  peer: string;
  code: string;
  requestedAtMs: number;
}

export interface LanSessionInfo {
  active: boolean;
  url: string;
  lanIp: string;
  port: number;
  qrSvg: string;
  qrConsumed?: boolean;
  phoneConnected?: boolean;
  pairedDevice?: string | null;
  remoteApproved?: boolean;
  pendingApproval?: PendingApprovalInfo | null;
  sharedFiles: DropSharedFile[];
  recent: DropReceivedItem[];
}

export interface CloudSessionInfo {
  active: boolean;
  roomId: string;
  shareUrl: string;
  qrSvg: string;
  expiresAt: number;
  liveClipboard: boolean;
  pairedDevice?: string | null;
  remoteApproved?: boolean;
  pendingApproval?: PendingApprovalInfo | null;
  recent: DropReceivedItem[];
}

interface Props {
  pinned: boolean;
  onTogglePin: () => void;
  onClose: () => void;
  onOpenStore: () => void;
  onPickerOpenChange?: (open: boolean) => void;
  onInputFocusChange?: (focused: boolean) => void;
  onActiveChange?: (active: boolean) => void;
}

function fmtBytes(n: number): string {
  if (!n || n < 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

function qrSvgToDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function NotchPhoneDrop({
  pinned,
  onTogglePin,
  onClose,
  onOpenStore,
  onPickerOpenChange,
  onInputFocusChange,
  onActiveChange,
}: Props) {
  const t = useT();
  const entitlements = useEntitlements();
  const [mode, setMode] = useState<"lan" | "cloud">("lan");
  const [lan, setLan] = useState<LanSessionInfo | null>(null);
  const [cloud, setCloud] = useState<CloudSessionInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedItemId, setCopiedItemId] = useState<string | null>(null);
  const [quickText, setQuickText] = useState("");
  const [hasServerLifetime, setHasServerLifetime] = useState(false);
  const [cloudGateDenied, setCloudGateDenied] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [lanUserStopped, setLanUserStopped] = useState(false);
  const [cloudUserStopped, setCloudUserStopped] = useState(false);
  const lanAttemptedRef = useRef(false);
  const cloudAttemptedRef = useRef(false);
  const lanActiveRef = useRef(false);
  const cloudActiveRef = useRef(false);
  const statusTimerRef = useRef<number | undefined>(undefined);
  const copyUrlTimerRef = useRef<number | undefined>(undefined);
  const copyItemTimerRef = useRef<number | undefined>(undefined);
  const pickerTimerRef = useRef<number | undefined>(undefined);

  const lifetimeKnown = entitlements.allAccess || hasServerLifetime;

  useEffect(() => {
    lanActiveRef.current = Boolean(lan?.active);
  }, [lan?.active]);

  useEffect(() => {
    cloudActiveRef.current = Boolean(cloud?.active);
  }, [cloud?.active]);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
      if (copyUrlTimerRef.current) window.clearTimeout(copyUrlTimerRef.current);
      if (copyItemTimerRef.current) window.clearTimeout(copyItemTimerRef.current);
      if (pickerTimerRef.current) {
        window.clearTimeout(pickerTimerRef.current);
        pickerTimerRef.current = undefined;
        onPickerOpenChange?.(false);
      }
      onInputFocusChange?.(false);
    };
  }, [onPickerOpenChange, onInputFocusChange]);

  const flashStatus = useCallback((msg: string) => {
    setStatus(msg);
    setError(null);
    if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => {
      setStatus((cur) => (cur === msg ? null : cur));
    }, 2400);
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const snap = await invoke<{ lan: LanSessionInfo | null; cloud: CloudSessionInfo | null }>(
        "phone_drop_state"
      );
      setLan(snap.lan);
      setCloud(snap.cloud);
      lanActiveRef.current = Boolean(snap.lan?.active);
      cloudActiveRef.current = Boolean(snap.cloud?.active);
      onActiveChange?.(Boolean(snap.lan?.active || snap.cloud?.active));
    } catch {
      /* ignore */
    } finally {
      setHydrated(true);
    }
  }, [onActiveChange]);

  const startLan = useCallback(async () => {
    lanAttemptedRef.current = true;
    setLanUserStopped(false);
    setBusy(true);
    setError(null);
    try {
      const info = await invoke<LanSessionInfo>("phone_drop_start_lan");
      setLan(info);
      lanActiveRef.current = true;
      onActiveChange?.(true);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, [onActiveChange]);

  const stopLan = useCallback(async () => {
    setLanUserStopped(true);
    lanAttemptedRef.current = true;
    try {
      await invoke("phone_drop_stop_lan");
      setLan(null);
      lanActiveRef.current = false;
      onActiveChange?.(cloudActiveRef.current);
    } catch {
      /* ignore */
    }
  }, [onActiveChange]);

  const startCloud = useCallback(async () => {
    cloudAttemptedRef.current = true;
    setCloudUserStopped(false);
    setBusy(true);
    setError(null);
    setCloudGateDenied(false);
    try {
      const info = await invoke<CloudSessionInfo>("phone_drop_start_cloud");
      setCloud(info);
      cloudActiveRef.current = true;
      onActiveChange?.(true);
    } catch (e) {
      const msg = String(e);
      if (msg.includes("lifetime_required")) {
        setCloudGateDenied(true);
      } else {
        setError(t("drop.error.cloud"));
      }
    } finally {
      setBusy(false);
    }
  }, [onActiveChange, t]);

  const stopCloud = useCallback(async () => {
    setCloudUserStopped(true);
    cloudAttemptedRef.current = true;
    try {
      await invoke("phone_drop_stop_cloud");
      setCloud(null);
      cloudActiveRef.current = false;
      onActiveChange?.(lanActiveRef.current);
    } catch {
      /* ignore */
    }
  }, [onActiveChange]);

  useEffect(() => {
    void refreshState();
    void invoke<boolean>("phone_drop_has_lifetime_key")
      .then((ok) => setHasServerLifetime(Boolean(ok)))
      .catch(() => {});
  }, [refreshState]);

  useEffect(() => {
    // Auto-start free LAN QR once after hydrating, unless the user explicitly stopped it.
    if (hydrated && mode === "lan" && !lan && !busy && !lanUserStopped && !lanAttemptedRef.current) {
      void startLan();
    }
  }, [hydrated, mode, lan, busy, lanUserStopped, startLan]);

  useEffect(() => {
    if (
      hydrated &&
      mode === "cloud" &&
      lifetimeKnown &&
      !cloudGateDenied &&
      !cloud &&
      !busy &&
      !cloudUserStopped &&
      !cloudAttemptedRef.current
    ) {
      void startCloud();
    }
  }, [hydrated, mode, lifetimeKnown, cloudGateDenied, cloud, busy, cloudUserStopped, startCloud]);

  useEffect(() => {
    const unlistenEvent = listen<DropReceivedItem>("phone-drop-event", (event) => {
      if (event.payload?.from === "phone" && event.payload?.name) {
        flashStatus(`↓ ${event.payload.name}`);
      }
      void refreshState();
    });
    const unlistenCloudClosed = listen("phone-drop-cloud-closed", () => {
      setCloud(null);
      cloudActiveRef.current = false;
      onActiveChange?.(lanActiveRef.current);
    });
    const unlistenLanClosed = listen("phone-drop-lan-closed", () => {
      setLan(null);
      lanActiveRef.current = false;
      onActiveChange?.(cloudActiveRef.current);
    });
    const unlistenConnected = listen<boolean>("phone-drop-connected", () => {
      setLan((cur) => (cur ? { ...cur, phoneConnected: true } : cur));
      flashStatus(t("drop.phoneConnected"));
      void refreshState();
    });
    const unlistenApproval = listen<PendingApprovalInfo>("phone-drop-approval-request", (event) => {
      if (event.payload?.mode === "cloud") {
        setMode("cloud");
      } else if (event.payload?.mode === "lan") {
        setMode("lan");
      }
      void refreshState();
    });
    return () => {
      void unlistenEvent.then((fn) => fn());
      void unlistenCloudClosed.then((fn) => fn());
      void unlistenLanClosed.then((fn) => fn());
      void unlistenConnected.then((fn) => fn());
      void unlistenApproval.then((fn) => fn());
    };
  }, [onActiveChange, refreshState, flashStatus, t]);

  const pickAndSendFiles = async () => {
    onPickerOpenChange?.(true);
    try {
      const selected = await open({ multiple: true, directory: false });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      if (paths.length === 0) return;

      if (mode === "lan") {
        const info = await invoke<LanSessionInfo>("phone_drop_lan_add_files", { paths });
        setLan(info);
        flashStatus(t("drop.sent.files", { n: paths.length }));
      } else {
        setBusy(true);
        await invoke<number>("phone_drop_cloud_send_files", { paths });
        await refreshState();
        flashStatus(t("drop.sent.cloudFiles", { n: paths.length }));
      }
    } catch (e) {
      const msg = String(e);
      if (msg.includes("file_too_large_for_cloud")) {
        setError(t("drop.error.tooLarge"));
      } else if (msg.includes("empty_file")) {
        setError(t("drop.error.send"));
      } else if (msg.includes("file_not_found")) {
        setError(t("drop.error.send"));
      } else {
        setError(t("drop.error.send"));
      }
    } finally {
      setBusy(false);
      if (pickerTimerRef.current) window.clearTimeout(pickerTimerRef.current);
      pickerTimerRef.current = window.setTimeout(() => onPickerOpenChange?.(false), 350);
    }
  };

  const sendClipboardNow = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        setError(t("drop.error.emptyClip"));
        return;
      }
      if (mode === "lan") {
        const info = await invoke<LanSessionInfo>("phone_drop_lan_send_text", { text });
        setLan(info);
      } else {
        await invoke("phone_drop_cloud_send_text", { text });
        await refreshState();
      }
      flashStatus(t("drop.sent.clip"));
    } catch {
      setError(t("drop.error.clipRead"));
    }
  };

  const sendQuickText = async (raw?: string) => {
    const text = (raw ?? quickText).trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === "lan") {
        const info = await invoke<LanSessionInfo>("phone_drop_lan_send_text", { text });
        setLan(info);
      } else {
        await invoke("phone_drop_cloud_send_text", { text });
        await refreshState();
      }
      setQuickText("");
      flashStatus(t("drop.sent.clip"));
    } catch {
      setError(t("drop.error.send"));
    } finally {
      setBusy(false);
    }
  };

  const toggleLiveClipboard = async () => {
    if (!cloud) return;
    const next = !cloud.liveClipboard;
    try {
      const res = await invoke<boolean>("phone_drop_set_live_clipboard", { enabled: next });
      setCloud((cur) => (cur ? { ...cur, liveClipboard: res } : cur));
      flashStatus(res ? t("drop.liveClip.on") : t("drop.liveClip.off"));
    } catch {
      setError(t("drop.error.cloud"));
    }
  };

  const copyShareUrl = async () => {
    const url = mode === "lan" ? lan?.url : cloud?.shareUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      if (copyUrlTimerRef.current) window.clearTimeout(copyUrlTimerRef.current);
      copyUrlTimerRef.current = window.setTimeout(() => setCopiedUrl(false), 1400);
    } catch {
      /* ignore */
    }
  };

  const openFolder = () => {
    void invoke("phone_drop_open_folder").catch(() => {});
  };

  const removeSharedFile = (id: string) => {
    void invoke("phone_drop_lan_remove_file", { id })
      .then(() => refreshState())
      .catch(() => {});
  };

  const openReceived = (item: DropReceivedItem) => {
    if (item.kind === "file" && item.path) {
      void invoke("shelf_open", { path: item.path }).catch(() => {});
    } else if (item.text) {
      void navigator.clipboard.writeText(item.text).then(() => {
        setCopiedItemId(item.id);
        if (copyItemTimerRef.current) window.clearTimeout(copyItemTimerRef.current);
        copyItemTimerRef.current = window.setTimeout(
          () => setCopiedItemId((c) => (c === item.id ? null : c)),
          1200
        );
      });
    }
  };

  const approveDevice = async (targetMode: "lan" | "cloud") => {
    setBusy(true);
    try {
      const snap = await invoke<{ lan: LanSessionInfo | null; cloud: CloudSessionInfo | null }>(
        "phone_drop_approve_device",
        { mode: targetMode }
      );
      setLan(snap.lan);
      setCloud(snap.cloud);
      flashStatus(t("drop.approval.approved"));
    } catch {
      setError(t("drop.error.send"));
    } finally {
      setBusy(false);
    }
  };

  const rejectDevice = async (targetMode: "lan" | "cloud") => {
    setBusy(true);
    try {
      const snap = await invoke<{ lan: LanSessionInfo | null; cloud: CloudSessionInfo | null }>(
        "phone_drop_reject_device",
        { mode: targetMode }
      );
      setLan(snap.lan);
      setCloud(snap.cloud);
      flashStatus(t("drop.approval.rejected"));
    } catch {
      setError(t("drop.error.send"));
    } finally {
      setBusy(false);
    }
  };

  const rotateLanQr = async () => {
    setBusy(true);
    try {
      const info = await invoke<LanSessionInfo>("phone_drop_rotate_lan_qr");
      setLan(info);
      flashStatus(t("drop.newQrDone"));
    } catch {
      setError(t("drop.error.send"));
    } finally {
      setBusy(false);
    }
  };

  const activeSession = mode === "lan" ? lan : cloud;
  const pendingApproval = activeSession?.pendingApproval ?? null;
  const recentList = (activeSession?.recent ?? []).slice(0, 4);
  const showCloudLock = mode === "cloud" && (!lifetimeKnown || cloudGateDenied);

  const ttlMinutes = cloud
    ? Math.max(1, Math.round((cloud.expiresAt - Date.now()) / 60000))
    : 30;

  return (
    <div className="pdrop-panel" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <div className="pdrop-head">
        <div className="pdrop-seg" role="tablist">
          <button
            type="button"
            className={`pdrop-seg-btn${mode === "lan" ? " active" : ""}`}
            onClick={() => {
              setMode("lan");
              setError(null);
            }}
          >
            <Wifi size={11} />
            <span>{t("drop.tab.lan")}</span>
          </button>
          <button
            type="button"
            className={`pdrop-seg-btn is-cloud${mode === "cloud" ? " active" : ""}`}
            onClick={() => {
              setMode("cloud");
              setError(null);
            }}
          >
            <Globe size={11} />
            <span>{t("drop.tab.cloud")}</span>
            {!lifetimeKnown && <Lock size={10} className="pdrop-seg-lock" />}
          </button>
        </div>

        <span className="pdrop-remote-chip">
          <Smartphone size={10} />
          <span>{t("drop.remoteChip")}</span>
        </span>

        <div className="pdrop-head-actions">
          <button
            type="button"
            className={`pdrop-icon-btn${pinned ? " active" : ""}`}
            title={pinned ? t("drop.unpin") : t("drop.pin")}
            onClick={onTogglePin}
          >
            <Pin size={12} />
          </button>
          <button
            type="button"
            className="pdrop-icon-btn"
            title={t("drop.openFolder")}
            onClick={openFolder}
          >
            <FolderOpen size={12} />
          </button>
          <button
            type="button"
            className="pdrop-icon-btn"
            title={t("drop.close")}
            onClick={onClose}
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {showCloudLock ? (
        <div className="pdrop-lock-card">
          <div className="pdrop-lock-glow" aria-hidden="true" />
          <div className="pdrop-lock-top">
            <span className="pdrop-lock-badge">
              <Crown size={11} /> Lifetime
            </span>
            <strong>{t("drop.lock.title")}</strong>
          </div>
          <div className="pdrop-lock-perks">
            <span><Sparkles size={11} /> {t("drop.lock.perk1")}</span>
            <span><ClipboardCopy size={11} /> {t("drop.lock.perk2")}</span>
            <span><ShieldCheck size={11} /> {t("drop.lock.perk3")}</span>
          </div>
          <button
            type="button"
            className="pdrop-lock-cta"
            onClick={onOpenStore}
          >
            <Crown size={12} />
            <span>{t("drop.lock.cta")}</span>
          </button>
        </div>
      ) : pendingApproval ? (
        <div className="pdrop-approval-card">
          <div className="pdrop-approval-top">
            <ShieldCheck size={15} className="pdrop-ok" />
            <div className="pdrop-approval-copy">
              <strong>{t("drop.approval.title")}</strong>
              <span>
                {t("drop.approval.desc", {
                  device: pendingApproval.device,
                  peer: pendingApproval.peer,
                })}
              </span>
            </div>
            <div className="pdrop-approval-code">{pendingApproval.code}</div>
          </div>
          <div className="pdrop-approval-actions">
            <button
              type="button"
              className="pdrop-approve-btn"
              disabled={busy}
              onClick={() => void approveDevice(pendingApproval.mode)}
            >
              <Check size={12} />
              <span>{t("drop.approval.approve")}</span>
            </button>
            <button
              type="button"
              className="pdrop-reject-btn"
              disabled={busy}
              onClick={() => void rejectDevice(pendingApproval.mode)}
            >
              <X size={12} />
              <span>{t("drop.approval.reject")}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="pdrop-body">
          <div className="pdrop-qr-col">
            <div className={`pdrop-qr-box${activeSession?.qrSvg ? " ready" : ""}`}>
              {activeSession?.qrSvg ? (
                <img
                  src={qrSvgToDataUri(activeSession.qrSvg)}
                  alt="Kiro Drop QR"
                  className="pdrop-qr-img"
                  draggable={false}
                />
              ) : busy ? (
                <div className="pdrop-qr-loading">
                  <RefreshCw size={16} className="pdrop-spin" />
                </div>
              ) : (
                <button
                  type="button"
                  className="pdrop-qr-restart"
                  title={t("drop.openTip")}
                  onClick={() => void (mode === "lan" ? startLan() : startCloud())}
                >
                  <RefreshCw size={15} />
                  <span>{mode === "lan" ? t("drop.tab.lan") : t("drop.tab.cloud")}</span>
                </button>
              )}
            </div>
            <button
              type="button"
              className="pdrop-qr-meta"
              title={t("drop.copyLink")}
              onClick={() => void copyShareUrl()}
            >
              {copiedUrl ? (
                <>
                  <Check size={10} />
                  <span>{t("drop.copied")}</span>
                </>
              ) : mode === "lan" ? (
                <>
                  <span className="pdrop-dot" />
                  <span>{lan ? `${lan.lanIp}` : t("drop.starting")}</span>
                  <Copy size={9.5} />
                </>
              ) : (
                <>
                  <ShieldCheck size={10} className="pdrop-ok" />
                  <span>{t("drop.e2eeBadge", { m: ttlMinutes })}</span>
                  <Copy size={9.5} />
                </>
              )}
            </button>
          </div>

          <div className="pdrop-ctrl-col">
            <div className="pdrop-actions">
              <button
                type="button"
                className="pdrop-act primary"
                disabled={busy}
                onClick={() => void pickAndSendFiles()}
              >
                <FileUp size={12} />
                <span>{mode === "cloud" ? t("drop.addCloudFile") : t("drop.addFile")}</span>
              </button>
              <button
                type="button"
                className="pdrop-act"
                disabled={busy}
                onClick={() => void sendClipboardNow()}
              >
                <Send size={11.5} />
                <span>{t("drop.sendClip")}</span>
              </button>
            </div>

            <form
              className="pdrop-quick-form"
              onSubmit={(e) => {
                e.preventDefault();
                void sendQuickText();
              }}
            >
              <input
                type="text"
                className="pdrop-quick-input"
                value={quickText}
                placeholder={t("drop.quickPlaceholder")}
                onChange={(e) => setQuickText(e.target.value)}
                onFocus={() => onInputFocusChange?.(true)}
                onBlur={() => onInputFocusChange?.(false)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Escape") {
                    e.currentTarget.blur();
                  }
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData("text");
                  if (pasted && !quickText && /^https?:\/\//i.test(pasted.trim())) {
                    e.preventDefault();
                    void sendQuickText(pasted.trim());
                  }
                }}
              />
              <button
                type="submit"
                className="pdrop-quick-send"
                disabled={busy || !quickText.trim()}
                title={t("drop.sendClip")}
                aria-label={t("drop.sendClip")}
              >
                <Send size={10.5} />
              </button>
            </form>

            {mode === "cloud" && cloud && (
              <div className="pdrop-cloud-strip">
                <button
                  type="button"
                  className={`pdrop-live-btn${cloud.liveClipboard ? " on" : ""}`}
                  onClick={() => void toggleLiveClipboard()}
                >
                  <ClipboardCopy size={11} />
                  <span>{t("drop.liveClip")}</span>
                  <span className="pdrop-live-pill">
                    {cloud.liveClipboard ? t("common.on") : t("common.off")}
                  </span>
                </button>
                <button
                  type="button"
                  className="pdrop-kill-btn"
                  title={t("drop.destroyRoom")}
                  onClick={() => void stopCloud()}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            )}

            {mode === "cloud" && cloud?.remoteApproved && (
              <div className="pdrop-connected-badge">
                <Check size={10} />
                <span>{t("drop.remoteReady", { device: cloud.pairedDevice || "Phone" })}</span>
              </div>
            )}

            {mode === "lan" && lan?.phoneConnected && (
              <div className="pdrop-status-row">
                <div className="pdrop-connected-badge">
                  <Check size={10} />
                  <span>{t("drop.remoteReady", { device: lan.pairedDevice || "Phone" })}</span>
                </div>
                <div className="pdrop-status-actions">
                  <button
                    type="button"
                    className="pdrop-rotate-btn"
                    disabled={busy}
                    onClick={() => void rotateLanQr()}
                  >
                    <RefreshCw size={10} />
                    <span>{t("drop.newQr")}</span>
                  </button>
                  <button
                    type="button"
                    className="pdrop-stop-link"
                    onClick={() => void stopLan()}
                  >
                    {t("drop.stop")}
                  </button>
                </div>
              </div>
            )}

            {mode === "lan" && lan && !lan.phoneConnected && (
              <div className="pdrop-hint-row">
                <Smartphone size={11} />
                <span>{lan.qrConsumed ? t("drop.qrUsed") : t("drop.lanHint")}</span>
                {lan.qrConsumed && (
                  <button
                    type="button"
                    className="pdrop-rotate-btn"
                    disabled={busy}
                    onClick={() => void rotateLanQr()}
                  >
                    {t("drop.newQr")}
                  </button>
                )}
                <button
                  type="button"
                  className="pdrop-stop-link"
                  onClick={() => void stopLan()}
                >
                  {t("drop.stop")}
                </button>
              </div>
            )}

            {(error || status) && (
              <div className={`pdrop-toast${error ? " err" : " ok"}`}>
                {error ?? status}
              </div>
            )}

            <div className="pdrop-feed" onWheel={(e) => e.stopPropagation()}>
              {mode === "lan" &&
                (lan?.sharedFiles ?? []).slice(0, 2).map((f) => (
                  <div key={f.id} className="pdrop-item is-shared">
                    <span className="pdrop-item-name" title={f.path}>
                      ↑ {f.name}
                    </span>
                    <span className="pdrop-item-size">{fmtBytes(f.size)}</span>
                    <button
                      type="button"
                      className="pdrop-item-x"
                      onClick={() => removeSharedFile(f.id)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              {recentList.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="pdrop-item"
                  onClick={() => openReceived(item)}
                  title={item.path ?? item.text ?? item.name}
                >
                  <span className="pdrop-item-name">
                    {item.from === "phone" ? "↓ " : "↑ "}
                    {copiedItemId === item.id ? t("shelf.copied") : item.name}
                  </span>
                  <span className="pdrop-item-size">
                    {item.kind === "file" ? fmtBytes(item.size) : t("drop.clipTag")}
                  </span>
                </button>
              ))}
              {recentList.length === 0 && (mode !== "lan" || (lan?.sharedFiles.length ?? 0) === 0) && (
                <div className="pdrop-empty">{t("drop.empty")}</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
