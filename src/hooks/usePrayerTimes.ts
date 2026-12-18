import { useEffect, useState } from "react";
import { resolveLocation } from "./useWeather";
import { setVisibleInterval } from "./visibleInterval";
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
    resolveLocation()
      .then((l) => {
        if (alive && l) setLoc({ lat: l.lat, lon: l.lon });
      })
      .catch(() => {});
    return () => {
      alive = false;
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
