import { useCallback, useMemo, useRef, useState } from "react";

export interface Stopwatch {
  base: number;
  startedAt: number | null;
  running: boolean;
  laps: number[];
  toggle: () => void;
  reset: () => void;
  lap: () => void;
}

export function useStopwatch(): Stopwatch {
  const [base, setBase] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [laps, setLaps] = useState<number[]>([]);
  const baseRef = useRef(base);
  const startedRef = useRef(startedAt);
  baseRef.current = base;
  startedRef.current = startedAt;

  const toggle = useCallback(() => {
    if (startedRef.current === null) {
      setStartedAt(Date.now());
    } else {
      setBase(baseRef.current + (Date.now() - startedRef.current));
      setStartedAt(null);
    }
  }, []);

  const reset = useCallback(() => {
    setBase(0);
    setStartedAt(null);
    setLaps([]);
  }, []);

  const lap = useCallback(() => {
    const s = startedRef.current;
    const b = baseRef.current;
    if (s === null && b === 0) return;
    setLaps((prev) => [...prev, b + (s === null ? 0 : Date.now() - s)]);
  }, []);

  return useMemo(
    () => ({
      base,
      startedAt,
      running: startedAt !== null,
      laps,
      toggle,
      reset,
      lap,
    }),
    [base, startedAt, laps, toggle, reset, lap]
  );
}
