import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { renderThemePetSvg } from "./components/petArt";
import { usePetPreview, useSeason } from "./season";
import { DEV_UNLOCK, entitlementHasTheme, useEntitlements } from "./store/entitlements";
import { isPremiumTheme } from "./store/catalog";
import { getLoadedPack, useInstalledPacks } from "./packs/packStore";

type FollowMood = "sprint" | "chase" | "curious" | "sniff" | "look" | "startle" | "idle";

/**
 * The little assistant that explores beside the cursor after a pet is
 * rapidly clicked. It runs in its own transparent, click-through window
 * (`show_pet_follow` in the Tauri backend), because the dock window stops
 * receiving mouse events once it turns click-through and could never follow
 * the pointer off the taskbar.
 */
export function Pet() {
  const entitlements = useEntitlements();
  useInstalledPacks();
  const season = useSeason();
  const petPreview = usePetPreview();
  const activeSeason = petPreview ?? season;
  const [facing, setFacing] = useState<number>(1);
  // The window is created at startup and stays hidden until a pet is sent out.
  // Nothing here is worth painting while it is hidden, so the sprite only
  // mounts while the follower is actually on screen.
  const [following, setFollowing] = useState<boolean>(false);
  const [mood, setMood] = useState<FollowMood>("chase");
  const themeOwnsPet = isPremiumTheme(activeSeason) && entitlementHasTheme(entitlements, activeSeason);
  const unlocked = DEV_UNLOCK || petPreview !== null || entitlements.pets || themeOwnsPet;

  useEffect(() => {
    let alive = true;
    let unlistenFacing: (() => void) | undefined;
    let unlistenState: (() => void) | undefined;
    let unlistenMood: (() => void) | undefined;

    listen<number>("kiro-pet-follow-facing", (e) => {
      if (!alive) return;
      setFacing(e.payload < 0 ? -1 : 1);
    }).then((fn) => {
      if (!alive) fn();
      else unlistenFacing = fn;
    }).catch(() => {});

    listen<boolean>("kiro-pet-follow-state", (e) => {
      if (!alive) return;
      const next = !!e.payload;
      setFollowing(next);
      if (next) setMood("chase");
    }).then((fn) => {
      if (!alive) fn();
      else unlistenState = fn;
    }).catch(() => {});

    listen<string>("kiro-pet-follow-mood", (e) => {
      if (!alive) return;
      const m = e.payload as FollowMood;
      if (m) setMood(m);
    }).then((fn) => {
      if (!alive) fn();
      else unlistenMood = fn;
    }).catch(() => {});

    return () => {
      alive = false;
      unlistenFacing?.();
      unlistenState?.();
      unlistenMood?.();
    };
  }, []);

  // Gently bounce so the pet feels alive while it explores.
  useEffect(() => {
    document.body.classList.add("pet-following");
    return () => document.body.classList.remove("pet-following");
  }, []);

  const allowFlip = getLoadedPack(activeSeason)?.behavior?.petFlip !== false;
  const petSvg = renderThemePetSvg(activeSeason, "follow");

  // No pet pack -> nothing to follow. Kept after hooks so hook counts stay constant.
  if (!unlocked || !petSvg) return null;

  const flipDir = allowFlip ? facing : 1;

  return (
    <div className={`pet-body ${following ? "is-following" : "is-resting"} mood-${mood}`}>
      {following && mood === "sprint" && (
        <div className="pet-trail" style={{ transform: `scaleX(${flipDir})` }} aria-hidden="true">
          <span className="pet-trail-dot d1" />
          <span className="pet-trail-dot d2" />
        </div>
      )}
      <div className="pet-sprite">
        <div className="pet-flip" style={{ transform: `scaleX(${flipDir})` }}>
          {petSvg}
        </div>
      </div>
      <div className="pet-ground" />
    </div>
  );
}
