import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { renderThemePetSvg } from "./components/petArt";
import { SEASON_EFFECTS, SEASON_SETTING, type SeasonEffect } from "./season";
import { useEntitlements } from "./store/entitlements";

function readSeason(): SeasonEffect {
  try {
    // The follower shows whichever pet the theme on screen uses, so read the
    // same setting the dock/notch paints from instead of a key nothing writes.
    const stored =
      localStorage.getItem(SEASON_SETTING) ?? localStorage.getItem("kiro-season-theme");
    if (stored && (SEASON_EFFECTS as string[]).includes(stored)) return stored as SeasonEffect;
  } catch {
    /* storage is best effort */
  }
  return "blossom";
}

function readLanguage(): string {
  try {
    return localStorage.getItem("kiro-language") || "system";
  } catch {
    return "system";
  }
}

/**
 * The little assistant that rides beside the cursor after a pet is
 * double-clicked. It runs in its own transparent, click-through window
 * (`show_pet_follow` in the Tauri backend), because the dock window stops
 * receiving mouse events once it turns click-through and could never follow
 * the pointer off the taskbar.
 */
export function Pet() {
  const entitlements = useEntitlements();
  const [season, setSeason] = useState<SeasonEffect>(() => readSeason());
  const [facing, setFacing] = useState<number>(1);
  const [isTurkish] = useState<boolean>(() => readLanguage() === "tr");
  // The window is created at startup and stays hidden until a pet is sent out.
  // Nothing here is worth painting while it is hidden, so the sprite only
  // mounts while the follower is actually on screen: an always-running hop in
  // an invisible window used to keep a whole renderer busy all day.
  const [following, setFollowing] = useState<boolean>(false);
  const unlocked = entitlements.pets;

  // The window is created once at startup and only shown on demand, so the
  // theme can have changed since it was loaded. Re-read the value the dock
  // writes before each showing instead of trusting the first read.
  useEffect(() => {
    const sync = () => setSeason((current) => {
      const next = readSeason();
      return next === current ? current : next;
    });
    // Theme changes only matter while a pet is out, so the poll is slow and
    // stops entirely when the window is hidden.
    const timer = window.setInterval(() => {
      if (!document.hidden) sync();
    }, 1_000);
    const onVisible = () => sync();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    let alive = true;
    let unlistenFacing: (() => void) | undefined;
    let unlistenState: (() => void) | undefined;

    listen<number>("kiro-pet-follow-facing", (e) => {
      if (!alive) return;
      setFacing(e.payload < 0 ? -1 : 1);
    }).then((fn) => {
      if (!alive) fn();
      else unlistenFacing = fn;
    }).catch(() => {});

    listen<boolean>("kiro-pet-follow-state", (e) => {
      if (!alive) return;
      setFollowing(!!e.payload);
      sync();
    }).then((fn) => {
      if (!alive) fn();
      else unlistenState = fn;
    }).catch(() => {});

    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      unlistenFacing?.();
      unlistenState?.();
    };
  }, []);

  // Gently bounce so the pet feels alive while it follows.
  useEffect(() => {
    document.body.classList.add("pet-following");
    return () => document.body.classList.remove("pet-following");
  }, []);

  // No pet pack → nothing to follow. This window is only ever shown after a
  // gated pet is double-clicked, but defence-in-depth keeps a stale key from
  // unlocking it. The check has to sit *after* every hook: returning early
  // above them changed the hook count when a key finished loading and crashed
  // the window for the people who had bought the pack.
  if (!unlocked) return null;

  return (
    <div className={`pet-body ${following ? "is-following" : "is-resting"}`}>
      <div className="pet-sprite">
        <div className="pet-flip" style={{ transform: `scaleX(${facing})` }}>
          {renderThemePetSvg(season)}
        </div>
        <span className="pet-tag">{isTurkish ? "takip" : "follow"}</span>
      </div>
      <div className="pet-ground" />
    </div>
  );
}
