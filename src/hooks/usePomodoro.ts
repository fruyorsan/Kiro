import { useCallback, useEffect, useRef, useState } from "react";

export type PomodoroPreset = "classic" | "deep" | "quick" | "custom";
export type PomodoroPhase = "focus" | "break";

export const POMODORO_PRESETS: Record<Exclude<PomodoroPreset, "custom">, { focusMin: number; breakMin: number }> = {
  classic: { focusMin: 25, breakMin: 5 },
  deep: { focusMin: 50, breakMin: 10 },
  quick: { focusMin: 15, breakMin: 3 },
};

const STORAGE_PRESET = "kiro-pomo-preset";
const STORAGE_CUSTOM_FOCUS = "kiro-pomo-custom-focus";
const STORAGE_CUSTOM_BREAK = "kiro-pomo-custom-break";
const STORAGE_AUTO_DND = "kiro-pomo-auto-dnd";

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function readStoredPreset(): PomodoroPreset {
  try {
    const raw = localStorage.getItem(STORAGE_PRESET);
    if (raw === "classic" || raw === "deep" || raw === "quick" || raw === "custom") return raw;
  } catch {
    /* ignore */
  }
  return "classic";
}

function readStoredMinutes(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = Number(localStorage.getItem(key));
    if (Number.isFinite(raw) && raw >= min) return clampInt(raw, min, max);
  } catch {
    /* ignore */
  }
  return fallback;
}

function readStoredAutoDnd(): boolean {
  try {
    return localStorage.getItem(STORAGE_AUTO_DND) !== "false";
  } catch {
    return true;
  }
}

export function getDurationsSec(
  preset: PomodoroPreset,
  customFocusMin: number,
  customBreakMin: number
): { focusSec: number; breakSec: number } {
  if (preset === "custom") {
    return {
      focusSec: clampInt(customFocusMin, 1, 120) * 60,
      breakSec: clampInt(customBreakMin, 1, 60) * 60,
    };
  }
  const p = POMODORO_PRESETS[preset];
  return { focusSec: p.focusMin * 60, breakSec: p.breakMin * 60 };
}

export interface UsePomodoroOptions {
  dndActive: boolean;
  setDnd: (enabled: boolean) => Promise<void>;
  onPhaseComplete?: (finishedPhase: PomodoroPhase, nextDurationSec: number) => void;
}

export interface PomodoroState {
  preset: PomodoroPreset;
  phase: PomodoroPhase;
  running: boolean;
  remainingSec: number;
  totalSec: number;
  customFocusMin: number;
  customBreakMin: number;
  autoDnd: boolean;
  hasStarted: boolean;
  completedSessions: number;
  startOrPause: () => void;
  reset: () => void;
  skipPhase: () => void;
  extendPhase: (targetPhase: PomodoroPhase, minutes: number) => void;
  selectPreset: (preset: PomodoroPreset) => void;
  setCustomFocusMin: (minutes: number) => void;
  setCustomBreakMin: (minutes: number) => void;
  setAutoDnd: (enabled: boolean) => void;
  notifyManualDndToggle: () => void;
}

export function usePomodoro({ dndActive, setDnd, onPhaseComplete }: UsePomodoroOptions): PomodoroState {
  const [preset, setPreset] = useState<PomodoroPreset>(readStoredPreset);
  const [customFocusMin, setCustomFocusMinState] = useState<number>(() =>
    readStoredMinutes(STORAGE_CUSTOM_FOCUS, 25, 1, 120)
  );
  const [customBreakMin, setCustomBreakMinState] = useState<number>(() =>
    readStoredMinutes(STORAGE_CUSTOM_BREAK, 5, 1, 60)
  );
  const [autoDnd, setAutoDndState] = useState<boolean>(readStoredAutoDnd);

  const initialDurations = getDurationsSec(preset, customFocusMin, customBreakMin);
  const [phase, setPhase] = useState<PomodoroPhase>("focus");
  const [running, setRunning] = useState(false);
  const [totalSec, setTotalSec] = useState<number>(initialDurations.focusSec);
  const [remainingSec, setRemainingSec] = useState<number>(initialDurations.focusSec);
  const [completedSessions, setCompletedSessions] = useState(0);

  const endAtRef = useRef<number | null>(null);
  const remainingSecRef = useRef<number>(remainingSec);
  remainingSecRef.current = remainingSec;
  const pomoEnabledDndRef = useRef(false);
  const dndActiveRef = useRef(dndActive);
  dndActiveRef.current = dndActive;
  const setDndRef = useRef(setDnd);
  setDndRef.current = setDnd;
  const onPhaseCompleteRef = useRef(onPhaseComplete);
  onPhaseCompleteRef.current = onPhaseComplete;
  const autoDndRef = useRef(autoDnd);
  autoDndRef.current = autoDnd;

  const enableDndIfNeeded = useCallback(() => {
    if (!autoDndRef.current) return;
    if (!dndActiveRef.current) {
      pomoEnabledDndRef.current = true;
      void setDndRef.current(true);
    }
  }, []);

  const releaseAutoDnd = useCallback(() => {
    if (pomoEnabledDndRef.current) {
      pomoEnabledDndRef.current = false;
      void setDndRef.current(false);
    }
  }, []);

  const notifyManualDndToggle = useCallback(() => {
    pomoEnabledDndRef.current = false;
  }, []);

  const setAutoDnd = useCallback((enabled: boolean) => {
    setAutoDndState(enabled);
    autoDndRef.current = enabled;
    try {
      localStorage.setItem(STORAGE_AUTO_DND, String(enabled));
    } catch {
      /* ignore */
    }
    if (!enabled) {
      releaseAutoDnd();
    } else if (running && phase === "focus") {
      enableDndIfNeeded();
    }
  }, [enableDndIfNeeded, phase, releaseAutoDnd, running]);

  const finishCurrentPhase = useCallback((finishedPhase: PomodoroPhase, autoStartBreak: boolean) => {
    const { focusSec, breakSec } = getDurationsSec(preset, customFocusMin, customBreakMin);
    if (finishedPhase === "focus") {
      onPhaseCompleteRef.current?.("focus", breakSec);
      setCompletedSessions((c) => c + 1);
      releaseAutoDnd();
      setPhase("break");
      setTotalSec(breakSec);
      setRemainingSec(breakSec);
      if (autoStartBreak) {
        endAtRef.current = Date.now() + breakSec * 1000;
        setRunning(true);
      } else {
        endAtRef.current = null;
        setRunning(false);
      }
    } else {
      onPhaseCompleteRef.current?.("break", focusSec);
      setPhase("focus");
      setTotalSec(focusSec);
      setRemainingSec(focusSec);
      endAtRef.current = null;
      setRunning(false);
    }
  }, [customBreakMin, customFocusMin, preset, releaseAutoDnd]);

  useEffect(() => {
    if (!running) return;
    if (endAtRef.current === null) {
      endAtRef.current = Date.now() + remainingSecRef.current * 1000;
    }
    const id = window.setInterval(() => {
      const endAt = endAtRef.current;
      if (endAt === null) return;
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      if (left <= 0) {
        window.clearInterval(id);
        finishCurrentPhase(phase, true);
      } else {
        setRemainingSec((prev) => (prev === left ? prev : left));
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [finishCurrentPhase, phase, running]);

  const startOrPause = useCallback(() => {
    if (running) {
      const endAt = endAtRef.current;
      if (endAt !== null) {
        setRemainingSec(Math.max(1, Math.ceil((endAt - Date.now()) / 1000)));
      }
      endAtRef.current = null;
      setRunning(false);
      return;
    }
    const { focusSec, breakSec } = getDurationsSec(preset, customFocusMin, customBreakMin);
    const activeSec = remainingSec > 0 ? remainingSec : (phase === "focus" ? focusSec : breakSec);
    if (remainingSec <= 0) {
      const resetDur = phase === "focus" ? focusSec : breakSec;
      setTotalSec(resetDur);
      setRemainingSec(resetDur);
    }
    endAtRef.current = Date.now() + activeSec * 1000;
    setRunning(true);
    if (phase === "focus") {
      enableDndIfNeeded();
    }
  }, [customBreakMin, customFocusMin, enableDndIfNeeded, phase, preset, remainingSec, running]);

  const reset = useCallback(() => {
    endAtRef.current = null;
    setRunning(false);
    releaseAutoDnd();
    const { focusSec } = getDurationsSec(preset, customFocusMin, customBreakMin);
    setPhase("focus");
    setTotalSec(focusSec);
    setRemainingSec(focusSec);
  }, [customBreakMin, customFocusMin, preset, releaseAutoDnd]);

  const skipPhase = useCallback(() => {
    const { focusSec, breakSec } = getDurationsSec(preset, customFocusMin, customBreakMin);
    if (phase === "focus") {
      releaseAutoDnd();
      setPhase("break");
      setTotalSec(breakSec);
      setRemainingSec(breakSec);
      endAtRef.current = running ? Date.now() + breakSec * 1000 : null;
    } else {
      setPhase("focus");
      setTotalSec(focusSec);
      setRemainingSec(focusSec);
      endAtRef.current = running ? Date.now() + focusSec * 1000 : null;
      if (running) {
        enableDndIfNeeded();
      }
    }
  }, [customBreakMin, customFocusMin, enableDndIfNeeded, phase, preset, releaseAutoDnd, running]);

  const extendPhase = useCallback((targetPhase: PomodoroPhase, minutes: number) => {
    const sec = clampInt(minutes, 1, 120) * 60;
    setPhase(targetPhase);
    setTotalSec(sec);
    setRemainingSec(sec);
    endAtRef.current = Date.now() + sec * 1000;
    setRunning(true);
    if (targetPhase === "focus") {
      enableDndIfNeeded();
    } else {
      releaseAutoDnd();
    }
  }, [enableDndIfNeeded, releaseAutoDnd]);

  const selectPreset = useCallback((nextPreset: PomodoroPreset) => {
    setPreset(nextPreset);
    try {
      localStorage.setItem(STORAGE_PRESET, nextPreset);
    } catch {
      /* ignore */
    }
    endAtRef.current = null;
    setRunning(false);
    releaseAutoDnd();
    const { focusSec } = getDurationsSec(nextPreset, customFocusMin, customBreakMin);
    setPhase("focus");
    setTotalSec(focusSec);
    setRemainingSec(focusSec);
  }, [customBreakMin, customFocusMin, releaseAutoDnd]);

  const setCustomFocusMin = useCallback((minutes: number) => {
    const next = clampInt(minutes, 1, 120);
    setCustomFocusMinState(next);
    try {
      localStorage.setItem(STORAGE_CUSTOM_FOCUS, String(next));
    } catch {
      /* ignore */
    }
    if (preset === "custom" && phase === "focus" && !running && remainingSec === totalSec) {
      const sec = next * 60;
      setTotalSec(sec);
      setRemainingSec(sec);
    }
  }, [phase, preset, remainingSec, running, totalSec]);

  const setCustomBreakMin = useCallback((minutes: number) => {
    const next = clampInt(minutes, 1, 60);
    setCustomBreakMinState(next);
    try {
      localStorage.setItem(STORAGE_CUSTOM_BREAK, String(next));
    } catch {
      /* ignore */
    }
    if (preset === "custom" && phase === "break" && !running && remainingSec === totalSec) {
      const sec = next * 60;
      setTotalSec(sec);
      setRemainingSec(sec);
    }
  }, [phase, preset, remainingSec, running, totalSec]);

  const hasStarted = running || remainingSec < totalSec || phase === "break";

  return {
    preset,
    phase,
    running,
    remainingSec,
    totalSec,
    customFocusMin,
    customBreakMin,
    autoDnd,
    hasStarted,
    completedSessions,
    startOrPause,
    reset,
    skipPhase,
    extendPhase,
    selectPreset,
    setCustomFocusMin,
    setCustomBreakMin,
    setAutoDnd,
    notifyManualDndToggle,
  };
}
