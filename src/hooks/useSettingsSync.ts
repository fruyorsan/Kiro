import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";

function convertSettingValue(value: any): any {
  if (value === "true") return true;
  if (value === "false") return false;
  // An empty field (a cleared API key, a model box the user emptied) must stay
  // an empty string. Number("") is 0, which used to turn it into a numeric 0
  // and break every text setting that was allowed to be blank.
  if (typeof value === "string" && value.trim() !== "" && !isNaN(Number(value))) {
    return Number(value);
  }
  return value;
}

/** Same serialization the settings snapshot uses, so an object value does not
 * become "[object Object]" in this window's localStorage copy. */
function storageText(value: any): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

// ---------------------------------------------------------------------------
// Per-window shared settings event bus + coalesced load_settings cache.
// Instead of registering ~23 duplicate Tauri IPC listeners and firing 4-5
// concurrent `load_settings` calls per WebView window, every hook/module
// shares 1 `settings-changed` listener + 1 `settings-external-changed` listener.
// ---------------------------------------------------------------------------

type RawSettingsListener = (key: string, value: any, source: "changed" | "external") => void;

const busListeners = new Set<RawSettingsListener>();
let busInitialized = false;

function ensureSettingsBus(): void {
  if (busInitialized) return;
  busInitialized = true;

  const dispatch = (source: "changed" | "external") => (event: { payload: { key: string; value: any } }) => {
    const { key, value } = event.payload;
    try {
      if (value !== null && value !== undefined) {
        localStorage.setItem(key, storageText(value));
      } else if (value === null) {
        localStorage.removeItem(key);
      }
    } catch {
      // storage full or unavailable
    }
    if (cachedSettingsMap) {
      if (value === null || value === undefined) {
        delete cachedSettingsMap[key];
      } else {
        cachedSettingsMap[key] = value;
      }
    }
    for (const listener of busListeners) {
      try {
        listener(key, value, source);
      } catch {
        // isolate subscriber errors
      }
    }
  };

  listen<{ key: string; value: any }>("settings-changed", dispatch("changed")).catch(() => {});
  listen<{ key: string; value: any }>("settings-external-changed", dispatch("external")).catch(() => {});
}

export function subscribeSettings(listener: RawSettingsListener): () => void {
  ensureSettingsBus();
  busListeners.add(listener);
  return () => {
    busListeners.delete(listener);
  };
}

let cachedSettingsMap: Record<string, any> | null = null;
let cachedSettingsAt = 0;
let inflightSettings: Promise<Record<string, any>> | null = null;
const SETTINGS_CACHE_TTL_MS = 2_000;

export function loadSettingsCached(force = false): Promise<Record<string, any>> {
  ensureSettingsBus();
  const now = Date.now();
  if (!force && cachedSettingsMap && now - cachedSettingsAt < SETTINGS_CACHE_TTL_MS) {
    return Promise.resolve(cachedSettingsMap);
  }
  if (!force && inflightSettings) {
    return inflightSettings;
  }
  const p = invoke<Record<string, any>>("load_settings")
    .then((map) => {
      const safe = map && typeof map === "object" ? map : {};
      cachedSettingsMap = safe;
      cachedSettingsAt = Date.now();
      return safe;
    })
    .finally(() => {
      if (inflightSettings === p) inflightSettings = null;
    });
  inflightSettings = p;
  return p;
}

/**
 * Centralized settings sync hook backed by the shared per-window settings bus.
 */
export function useSettingsSync(
  handlers: Record<string, (value: any) => void>,
  deps?: React.DependencyList
) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    return subscribeSettings((key, value) => {
      const handler = handlersRef.current[key];
      if (handler && value !== undefined) {
        handler(value === null ? null : convertSettingValue(value));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps ?? []);
}
