import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { DesktopWidgetId } from "./desktopWidgets";

export interface JarvisAction {
  type: string;
  value?: number;
  muted?: boolean;
  cmd?: "play_pause" | "next" | "previous";
  query?: string;
  folder?: string;
  url?: string;
  enabled?: boolean;
  seconds?: number;
  id?: DesktopWidgetId;
  action?: "lock" | "sleep" | "restart" | "shutdown";
  text?: string;
  theme?: string;
  style?: string;
  channel?: "rain" | "brown" | "fire" | "ocean" | "all";
}

export interface JarvisActionHooks {
  onStartTimer?: (seconds: number) => void;
  onOpenPomodoro?: () => void;
  onToggleWidget?: (id: DesktopWidgetId) => void;
  onDndChange?: (enabled: boolean) => void;
  onVolumeChange?: (value01: number) => void;
  onBrightnessChange?: (valuePct: number) => void;
  onSetTheme?: (theme: string) => boolean | void;
  onSetStyle?: (style: string) => boolean | void;
  onSoundscape?: (channel: "rain" | "brown" | "fire" | "ocean" | "all", enabled: boolean) => void;
  onOpenDrop?: () => void;
  onOpenPhoneDrop?: () => void;
}

export interface JarvisActionResult {
  executedChips: string[];
  pendingPower?: "restart" | "shutdown";
}

function normalizeTr(s: string): string {
  return s
    .trim()
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLowerCase()
    .replace(/\u0307/g, "")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c");
}

interface InstalledAppEntry {
  name: string;
  path: string;
  args?: string;
}

export async function executeJarvisActions(
  actions: JarvisAction[],
  hooks: JarvisActionHooks,
  isTr: boolean,
): Promise<JarvisActionResult> {
  const executedChips: string[] = [];
  let pendingPower: "restart" | "shutdown" | undefined;

  for (const act of actions) {
    if (!act || typeof act.type !== "string") continue;
    try {
      switch (act.type) {
        case "set_volume": {
          const pct = Math.max(0, Math.min(100, Math.round(Number(act.value ?? 50))));
          await invoke("set_volume", { volume: pct / 100 });
          hooks.onVolumeChange?.(pct / 100);
          executedChips.push(isTr ? `Ses %${pct}` : `Vol ${pct}%`);
          break;
        }
        case "mute": {
          const muted = Boolean(act.muted);
          await invoke("set_volume", { volume: muted ? 0 : 0.45 });
          hooks.onVolumeChange?.(muted ? 0 : 0.45);
          executedChips.push(muted ? (isTr ? "Sessiz" : "Muted") : (isTr ? "Ses Açık" : "Unmuted"));
          break;
        }
        case "set_brightness": {
          const pct = Math.max(0, Math.min(100, Math.round(Number(act.value ?? 60))));
          await invoke("set_brightness", { brightness: pct });
          hooks.onBrightnessChange?.(pct);
          executedChips.push(isTr ? `Parlaklık %${pct}` : `Bright ${pct}%`);
          break;
        }
        case "media": {
          if (act.cmd === "next") {
            await invoke("media_next");
            executedChips.push(isTr ? "Sonraki parça" : "Next track");
          } else if (act.cmd === "previous") {
            await invoke("media_previous");
            executedChips.push(isTr ? "Önceki parça" : "Previous track");
          } else {
            await invoke("media_play_pause");
            executedChips.push(isTr ? "Oynat/Duraklat" : "Play/Pause");
          }
          break;
        }
        case "open_app": {
          const query = String(act.query ?? "").trim();
          if (!query) break;
          let launched = false;
          try {
            const label = await invoke<string>("jarvis_launch_target", { query });
            executedChips.push(label || query);
            launched = true;
          } catch {
            /* fall back to installed Start Menu apps */
          }
          if (!launched) {
            const apps = await invoke<InstalledAppEntry[]>("get_installed_apps").catch(() => []);
            const q = normalizeTr(query);
            const hit =
              apps.find((a) => normalizeTr(a.name) === q) ??
              apps.find((a) => normalizeTr(a.name).startsWith(q)) ??
              apps.find((a) => normalizeTr(a.name).includes(q));
            if (hit) {
              await invoke("open_app", { appName: hit.path, args: hit.args ?? null });
              executedChips.push(hit.name);
            } else {
              executedChips.push(isTr ? `Bulunamadı: ${query}` : `Not found: ${query}`);
            }
          }
          break;
        }
        case "show_desktop": {
          await invoke("show_desktop");
          executedChips.push(isTr ? "Masaüstü" : "Desktop");
          break;
        }
        case "close_app": {
          const query = String(act.query ?? "").trim();
          if (!query) break;
          try {
            const label = await invoke<string>("jarvis_close_app", { query });
            executedChips.push(isTr ? `Kapatıldı: ${label}` : `Closed: ${label}`);
          } catch {
            executedChips.push(isTr ? `Kapatılamadı: ${query}` : `Could not close: ${query}`);
          }
          break;
        }
        case "open_folder": {
          const folder = String(act.folder ?? "").trim();
          if (!folder) break;
          try {
            const label = await invoke<string>("jarvis_open_folder", { folder });
            executedChips.push(label || folder);
          } catch {
            executedChips.push(isTr ? `Bulunamadı: ${folder}` : `Not found: ${folder}`);
          }
          break;
        }
        case "create_note": {
          const text = String(act.text ?? "").trim();
          if (!text) break;
          try {
            await invoke<string>("jarvis_create_note", { text });
            executedChips.push(isTr ? "Not kaydedildi" : "Note saved");
          } catch {
            executedChips.push(isTr ? "Not kaydedilemedi" : "Note failed");
          }
          break;
        }
        case "open_url": {
          const url = String(act.url ?? "").trim();
          if (/^https?:\/\//i.test(url)) {
            await openUrl(url);
            executedChips.push(isTr ? "Tarayıcı açıldı" : "Opened URL");
          }
          break;
        }
        case "wifi": {
          const en = Boolean(act.enabled);
          await invoke("set_wifi_state", { enabled: en });
          executedChips.push(`Wi-Fi ${en ? (isTr ? "açık" : "on") : (isTr ? "kapalı" : "off")}`);
          break;
        }
        case "bluetooth": {
          const en = Boolean(act.enabled);
          await invoke("set_bluetooth_state", { enabled: en });
          executedChips.push(`Bluetooth ${en ? (isTr ? "açık" : "on") : (isTr ? "kapalı" : "off")}`);
          break;
        }
        case "dnd": {
          const en = Boolean(act.enabled);
          await invoke("set_dnd_enabled", { enabled: en });
          hooks.onDndChange?.(en);
          executedChips.push(en ? (isTr ? "DND açık" : "DND on") : (isTr ? "DND kapalı" : "DND off"));
          break;
        }
        case "battery_saver": {
          const en = Boolean(act.enabled);
          await invoke("set_battery_saver", { enabled: en });
          executedChips.push(isTr ? (en ? "Tasarruf açık" : "Tasarruf kapalı") : (en ? "Saver on" : "Saver off"));
          break;
        }
        case "keep_awake": {
          const en = Boolean(act.enabled);
          await invoke("set_keep_awake", { enabled: en, durationMins: null });
          executedChips.push(isTr ? (en ? "Uyanık kal açık" : "Uyanık kal kapalı") : (en ? "Awake on" : "Awake off"));
          break;
        }
        case "timer": {
          const sec = Math.max(5, Math.min(86400, Math.round(Number(act.seconds ?? 300))));
          hooks.onStartTimer?.(sec);
          const label =
            sec % 3600 === 0
              ? `${sec / 3600}${isTr ? "sa" : "h"}`
              : sec % 60 === 0
                ? `${sec / 60}${isTr ? "dk" : "m"}`
                : `${sec}${isTr ? "sn" : "s"}`;
          executedChips.push(isTr ? `Sayaç ${label}` : `Timer ${label}`);
          break;
        }
        case "pomodoro": {
          hooks.onOpenPomodoro?.();
          executedChips.push("Pomodoro");
          break;
        }
        case "widget": {
          if (act.id) {
            hooks.onToggleWidget?.(act.id);
            executedChips.push(isTr ? `Widget: ${act.id}` : `Widget: ${act.id}`);
          }
          break;
        }
        case "power": {
          if (act.action === "lock" || act.action === "sleep") {
            await invoke("system_power_action", { action: act.action });
            executedChips.push(act.action === "lock" ? (isTr ? "Kilitlendi" : "Locked") : (isTr ? "Uyku" : "Sleep"));
          } else if (act.action === "restart" || act.action === "shutdown") {
            // Never auto-execute destructive power actions without explicit user click.
            pendingPower = act.action;
          }
          break;
        }
        case "open_settings": {
          await invoke("open_settings_window");
          executedChips.push(isTr ? "Ayarlar" : "Settings");
          break;
        }
        case "open_notepad": {
          await invoke("open_notepad_window");
          executedChips.push(isTr ? "Not Defteri" : "Notepad");
          break;
        }
        case "open_calendar": {
          await invoke("open_calendar_window");
          executedChips.push(isTr ? "Takvim" : "Calendar");
          break;
        }
        case "open_lyrics": {
          await invoke("open_lyrics_window");
          executedChips.push(isTr ? "Tam ekran sözler" : "Fullscreen lyrics");
          break;
        }
        case "toggle_dock": {
          const enabled = localStorage.getItem("kiro-dock-enabled") !== "false";
          const next = !enabled;
          localStorage.setItem("kiro-dock-enabled", String(next));
          await invoke("save_setting", { key: "kiro-dock-enabled", value: String(next) });
          await invoke("toggle_dock", { enable: next });
          executedChips.push(next ? (isTr ? "Dock açık" : "Dock on") : (isTr ? "Dock gizli" : "Dock hidden"));
          break;
        }
        case "copy_clipboard": {
          if (act.text) {
            await navigator.clipboard.writeText(String(act.text));
            executedChips.push(isTr ? "Kopyalandı" : "Copied");
          }
          break;
        }
        case "set_theme": {
          const theme = String(act.theme ?? "").trim();
          if (theme) {
            const ok = hooks.onSetTheme?.(theme);
            if (ok === false) {
              executedChips.push(isTr ? `Kilitli: ${theme}` : `Locked: ${theme}`);
            } else {
              executedChips.push(isTr ? `Tema: ${theme}` : `Theme: ${theme}`);
            }
          }
          break;
        }
        case "set_style": {
          const style = String(act.style ?? "").trim();
          if (style) {
            const ok = hooks.onSetStyle?.(style);
            if (ok === false) {
              executedChips.push(isTr ? `VIP kilitli: ${style}` : `VIP locked: ${style}`);
            } else {
              executedChips.push(isTr ? `Stil: ${style}` : `Style: ${style}`);
            }
          }
          break;
        }
        case "soundscape": {
          const ch = (act.channel ?? "rain") as "rain" | "brown" | "fire" | "ocean" | "all";
          const en = Boolean(act.enabled ?? true);
          hooks.onSoundscape?.(ch, en);
          executedChips.push(en ? (isTr ? `Atmosfer: ${ch}` : `Atmosphere: ${ch}`) : (isTr ? "Atmosfer kapalı" : "Atmosphere off"));
          break;
        }
        case "open_drop": {
          hooks.onOpenDrop?.();
          executedChips.push(isTr ? "PDF & Raf" : "PDF & Shelf");
          break;
        }
        case "open_phone_drop": {
          hooks.onOpenPhoneDrop?.();
          executedChips.push("Kiro Drop");
          break;
        }
      }
    } catch {
      /* fail softly per action so remaining actions still execute */
    }
  }

  return { executedChips, pendingPower };
}
