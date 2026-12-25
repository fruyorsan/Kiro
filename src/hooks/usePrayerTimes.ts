import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { resolveLocation } from "./useWeather";
import { setVisibleInterval } from "./visibleInterval";
import { subscribeSettings } from "./useSettingsSync";
import { computePrayerTimes, nextPrayer, type PrayerKey } from "../prayerTimes";

export interface PrayerState {
  next: { key: PrayerKey; at: Date } | null;
  times: Record<PrayerKey, Date> | null;
}

/** Only resolves a location and ticks while the widget is actually placed. */
export function usePrayerTimes(enabled: boolean): PrayerState {
  const [loc, setLoc] = useState<{ lat: number; lon: number } | null>(null);
  const [state, setState] = useState<PrayerState>({ next: null, times: null });

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let seq = 0;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    const refreshLoc = () => {
      const mySeq = ++seq;
      resolveLocation()
        .then((l) => {
          if (alive && mySeq === seq && l) setLoc({ lat: l.lat, lon: l.lon });
        })
        .catch(() => {});
    };
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(refreshLoc, 100);
    };
    refreshLoc();
    const unlistenRefresh = listen("weather-refresh", scheduleRefresh);
    const offSettings = subscribeSettings((key) => {
      if (key === "kiro-weather-lat" || key === "kiro-weather-lon") {
        scheduleRefresh();
      }
    });
    return () => {
      alive = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      unlistenRefresh.then((fn) => fn());
      offSettings();
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !loc) return;
    const tick = () => {
      const now = new Date();
      setState({
        next: nextPrayer(now, loc.lat, loc.lon),
        times: computePrayerTimes(now, loc.lat, loc.lon),
      });
    };
    tick();
    const id = setVisibleInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [enabled, loc]);

  return state;
}
