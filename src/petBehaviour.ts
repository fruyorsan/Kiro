import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { SeasonEffect } from "./season";

/**
 * What the theme pet knows about the machine and the user.
 *
 * The pet is decoration, so everything here is best-effort: a failed call falls
 * back to "nothing is wrong", which leaves a calm pet rather than a frozen one.
 */
export interface PetAmbient {
  cpu: number;
  ram: number;
  battery: number | null;
  charging: boolean;
  idleSecs: number;
  /** A game owns the foreground: the pet should get out of the way. */
  game: boolean;
  fullscreen: boolean;
}

const CALM: PetAmbient = {
  cpu: 0,
  ram: 0,
  battery: null,
  charging: false,
  idleSecs: 0,
  game: false,
  fullscreen: false,
};

/** How often the pet sniffs the machine. Cheap enough to stay invisible. */
const POLL_MS = 15_000;

export function usePetAmbient(enabled: boolean): PetAmbient {
  const [ambient, setAmbient] = useState<PetAmbient>(CALM);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    if (!enabled) return;
    let timer = 0;

    const read = () => {
      invoke<PetAmbient>("get_pet_ambient")
        .then((next) => {
          if (!alive.current || !next) return;
          setAmbient({
            cpu: Number(next.cpu) || 0,
            ram: Number(next.ram) || 0,
            battery:
              typeof next.battery === "number" ? next.battery : null,
            charging: !!next.charging,
            idleSecs: Number(next.idleSecs) || 0,
            game: !!next.game,
            fullscreen: !!next.fullscreen,
          });
        })
        .catch(() => {
          /* no host: leave the calm defaults in place */
        });
    };

    // One reading right away, so a hot machine shows up on the first minute
    // instead of after a quarter of an hour.
    read();
    timer = window.setInterval(read, POLL_MS);
    return () => {
      alive.current = false;
      window.clearInterval(timer);
    };
  }, [enabled]);

  return ambient;
}

/* ── happiness ───────────────────────────────────────────────────────────── */

export const HAPPINESS_SETTING = "kiro-pet-happiness";
const HAPPINESS_AT_SETTING = "kiro-pet-happiness-at";

/**
 * The pet's mood, 0-100. It is deliberately forgiving: petting is the only way
 * up, and time the only way down, with a floor so a week away never comes back
 * to a miserable animal. There is no feeding timer and nothing dies - this is a
 * friend, not a chore.
 */
function decayedHappiness(value: number, since: number, now: number): number {
  if (!since) return value;
  const hours = Math.max(0, now - since) / 3_600_000;
  // About half a point an hour: a day away costs a little, a week costs a lot
  // but never below the content floor.
  return Math.max(45, Math.min(100, value - hours * 0.6));
}

export function readHappiness(now = Date.now()): number {
  try {
    const value = Number(localStorage.getItem(HAPPINESS_SETTING));
    const since = Number(localStorage.getItem(HAPPINESS_AT_SETTING));
    if (!Number.isFinite(value)) return 70;
    return Math.round(decayedHappiness(value || 70, since || 0, now));
  } catch {
    return 70;
  }
}

/** Petting and treats. Returns the stored value. */
export function addHappiness(delta: number, now = Date.now()): number {
  const next = Math.max(0, Math.min(100, readHappiness(now) + delta));
  try {
    localStorage.setItem(HAPPINESS_SETTING, String(next));
    localStorage.setItem(HAPPINESS_AT_SETTING, String(now));
  } catch {
    /* storage is best effort */
  }
  return next;
}

/** 0..1, used to decide how often the pet shows it is pleased. */
export function happinessLevel(value: number): number {
  return Math.max(0, Math.min(1, value / 100));
}

/* ── clock and clothes ───────────────────────────────────────────────────── */

/** Late enough that a companion on your desk should be asleep too. */
export function isNight(date = new Date()): boolean {
  const h = date.getHours();
  return h >= 22 || h < 6;
}

/** The stretch where pets yawn and stretch rather than sprint. */
export function isMorning(date = new Date()): boolean {
  const h = date.getHours();
  return h >= 6 && h < 10;
}

export type PetDress = "scarf" | "glasses" | "none" | "crown" | "halo";

/**
 * Clothes that match the season on screen. The user's explicit accessory
 * always wins (handled by the caller); this is only the default so a winter
 * theme looks like winter without anyone opening settings.
 */
export function seasonalAccessory(season: SeasonEffect | null): PetDress {
  switch (season) {
    case "snow":
    case "rain":
    case "eclipse":
      return "scarf";
    case "helios":
    case "wave":
    case "blossom":
    case "rdr":
      return "glasses";
    case "minecraft":
      return "scarf";
    default:
      return "none";
  }
}
