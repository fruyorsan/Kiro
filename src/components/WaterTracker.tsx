import { useCallback, useEffect, useState } from "react";
import { Droplet, Minus, Plus } from "lucide-react";
import { useT } from "../i18n";

const GOAL_KEY = "kiro-water-goal";
const dayKey = () => {
  const d = new Date();
  return `kiro-water-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

function readInt(key: string, fallback: number): number {
  try {
    const n = parseInt(localStorage.getItem(key) ?? "", 10);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  } catch {
    return fallback;
  }
}

/** Daily water intake: glasses drunk today against a goal. Stored per calendar day. */
export function WaterTracker() {
  const t = useT();
  const [key, setKey] = useState(dayKey);
  const [count, setCount] = useState(() => readInt(dayKey(), 0));
  const [goal, setGoal] = useState(() => Math.max(1, readInt(GOAL_KEY, 8)));

  // A panel left open overnight rolls over to the new day.
  useEffect(() => {
    const id = window.setInterval(() => {
      const k = dayKey();
      if (k !== key) {
        setKey(k);
        setCount(readInt(k, 0));
      }
    }, 60_000);
    return () => window.clearInterval(id);
  }, [key]);

  const setGlasses = useCallback(
    (n: number) => {
      const next = Math.max(0, Math.min(40, n));
      setCount(next);
      try {
        localStorage.setItem(key, String(next));
      } catch {
        /* ignore */
      }
    },
    [key]
  );
  const changeGoal = (n: number) => {
    const next = Math.max(1, Math.min(20, n));
    setGoal(next);
    try {
      localStorage.setItem(GOAL_KEY, String(next));
    } catch {
      /* ignore */
    }
  };

  const pct = Math.min(100, (count / goal) * 100);
  const done = count >= goal;

  return (
    <div className="cc-pomo-card cc-water-card">
      <div className="cc-water-row">
        <Droplet size={16} className={`cc-water-drop${done ? " done" : ""}`} />
        <span className="cc-pomo-clock">
          {count}/{goal}
        </span>
        <div className="cc-pomo-controls">
          <button type="button" className="cc-pomo-icon-btn" onClick={() => setGlasses(count - 1)} disabled={count === 0} aria-label="-1">
            <Minus size={13} />
          </button>
          <button type="button" className="cc-pomo-primary-btn" onClick={() => setGlasses(count + 1)}>
            <Plus size={12} />
            <span>{t("cc.water.add")}</span>
          </button>
        </div>
      </div>
      <div className="cc-pomo-bar-track">
        <div className="cc-pomo-bar-fill is-focus" style={{ width: `${pct}%` }} />
      </div>
      <div className="cc-pomo-stepper cc-water-goal">
        <span className="cc-pomo-stepper-label">{done ? t("cc.water.done") : t("cc.water.goal")}</span>
        <button type="button" className="cc-pomo-step-btn" onClick={() => changeGoal(goal - 1)} aria-label="-1">
          <Minus size={11} />
        </button>
        <span className="cc-pomo-step-val">{goal}</span>
        <button type="button" className="cc-pomo-step-btn" onClick={() => changeGoal(goal + 1)} aria-label="+1">
          <Plus size={11} />
        </button>
      </div>
    </div>
  );
}
