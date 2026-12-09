import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import {
  useFrostSpread,
  usePetSettings,
  useSeason,
  usePetPreview,
  type SeasonEffect,
} from "../season";
import {
  pointerSpeed,
  stepClump,
  touchClump,
  type ClumpSpec,
} from "./clumpSim";
import { DEV_UNLOCK, entitlementHasTheme, useEntitlements } from "../store/entitlements";
import { isPremiumTheme } from "../store/catalog";
import {
  addHappiness,
  happinessLevel,
  isMorning,
  isNight,
  readHappiness,
  usePetAmbient,
  type PetDress,
} from "../petBehaviour";
import { renderThemePetSvg } from "./petArt";
import { drawFrostSpread } from "./frostSpread";
import "../season.css";

/** Themes that paint the rolling snow surface (and build snowmen). */
function isSnowSurface(season: SeasonEffect | null | undefined): boolean {
  return season === "snow";
}

type Props = {
  /** Legacy count knobs kept compatible across Dock / App / preview callers. */
  density?: number;
  pile?: number;
  scatter?: boolean;
  paused?: boolean;
  /** Host corner radius in px; perimeter vines & frost wrap this exact contour. */
  radius?: number;
  /** Surface attachment edge: `"top"` = floating/bottom bar; `"bottom"` = top-of-screen bezel notch. */
  edge?: "top" | "bottom";
  /** Dock sits flush at screen bottom: omit bottom edge strokes & bottom hanging ornaments. */
  openBottom?: boolean;
  className?: string;
  /**
   * Store preview only: paint this theme instead of the saved one, so a locked
   * theme can be shown before it is bought. `undefined` keeps the normal
   * settings-driven behaviour.
   */
  seasonOverride?: SeasonEffect | null;
  /** Store preview only: force the theme's pet on/off regardless of settings. */
  petOverride?: boolean;
  /** Store preview only: pet size multiplier. */
  petScaleOverride?: number;
  /**
   * Bump this when the host's contents changed in a way the ResizeObserver may
   * miss (dock icons added or removed while the pill animates). It forces one
   * exact re-measure so the theme never keeps the previous row's silhouette.
   */
  revision?: number;
};

type EdgeZone = "top" | "bottom" | "left" | "right" | "corner";

interface PerimSample {
  x: number;
  y: number;
  nx: number;
  ny: number;
  tx: number;
  ty: number;
  zone: EdgeZone;
}

interface CornerRadii {
  tl: number;
  tr: number;
  br: number;
  bl: number;
}

interface IcicleSpec {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  phase: number;
}

interface FallingParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  scale: number;
  swayPhase: number;
  swayAmp: number;
  variant: number;
  alpha: number;
}

interface ScatteredParticle {
  active: boolean;
  kind: "snow" | "shard" | "droplet" | "leaf" | "petal" | "dust" | "ink" | "spark" | "wine" | "ember" | "glow";
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  scale: number;
  life: number;
  maxLife: number;
  variant: number;
}

interface RippleSpec {
  active: boolean;
  x: number;
  y: number;
  age: number;
  maxAge: number;
  maxR: number;
}

/** One leaf (or petal) resting in the heap at the edge. */
interface PileLeaf {
  active: boolean;
  x: number;
  y: number;
  rot: number;
  scale: number;
  variant: number;
  /** Seconds since it landed; drives the short settle-in. */
  age: number;
}

/**
 * Easter egg: a full snowball is set down on the ridge and stacked into a
 * snowman. Three balls, a scarf, coal eyes, a carrot and a hat. It then stays
 * exactly where it was built; clicking it bursts it apart, the scarf and hat
 * drop onto the bar and are gone a moment later.
 *
 * Everything hangs off `PET_SYSTEM_ENABLED` (covers both the Snowman and the
 * Great Wave Crab pet), so this can become a paid extra later without touching
 * the simulation: replace the constant with the licence check and all pets
 * are off for everyone else.
 */
export const PET_SYSTEM_ENABLED = true;
const SNOWMAN_ENABLED = PET_SYSTEM_ENABLED;
/** Seconds spent stacking the three balls. */
const SNOWMAN_BUILD = 0.85;
/** Collected mass a ball needs before it is worth a snowman. */
const SNOWMAN_MIN_MASS = 0.95;
/** How many snowmen can stand on one surface at the same time. */
const SNOWMAN_MAX = 2;
/** Pieces a burst snowman throws: three balls, a hat and a scarf. */
const MAX_POP_PIECES = 5;
/** How long the hat and scarf sit on the bar before they disappear. */
const POP_REST_CLOTH = 1.9;
/** Snowballs are just snow: they vanish quickly and feed the bank. */
const POP_REST_BALL = 0.45;
const POP_GRAVITY = 640;

type PetMood = "roam" | "happy" | "alert" | "curled" | "tongue" | "webdrop" | "startle" | "sweat" | "tired";

interface CrabSpec {
  active: boolean;
  x: number;
  dir: 1 | -1;
  speed: number;
  walkPhase: number;
  pauseTimer: number;
  hopY: number;
  hopVy: number;
  mood: PetMood;
  moodTimer: number;
  petCooldown: number;
  roamTime: number;
  transferOutTimer: number;
  webDropY: number;
  scaleBoost: number;
  /** Asleep after a long idle stretch or on a quiet night. */
  sleeping: boolean;
  /** While > 0 the pet was just woken and stays up regardless of idleness. */
  awakeFor: number;
}

interface SnowmanSpec {
  active: boolean;
  /** 0..1 stacking progress; the three balls appear in order. */
  build: number;
  /** Eased opacity, so it fades in when it is stacked. */
  alpha: number;
  x: number;
  /** Ridge line, recomputed every frame so a resized bar keeps its footing. */
  y: number;
}

/** One piece of a snowman that has just been clicked. */
interface PopPiece {
  active: boolean;
  kind: "ball" | "hat" | "scarf";
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  size: number;
  landed: boolean;
  bounces: number;
  /** Seconds left sitting on the bar before it fades. */
  rest: number;
  alpha: number;
  /**
   * A full snowball tipped over the front edge by someone who has not unlocked
   * the snowman yet: it keeps falling past the bar instead of settling on it.
   */
  dropOff?: boolean;
}

const MAX_FALLING = 20;
const MAX_SCATTERED = 38;
const MAX_RIPPLES = 8;
const MAX_CLUMP_PARTS = 8;
/** Short pause between one ball being set down and the next being rolled. */
const CLUMP_COOLDOWN = 0.7;
const MAX_PILE = 140;
/** Half-width of one heap on the ridge, in px. */
const PILE_SPREAD = 44;
/** How high a heap may grow before leaves slide off it. */
const PILE_HEIGHT = 9.5;
const DRIFT_BIN_PX = 2;
const PERIM_PAD = 18;


function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function seededNoise(i: number, seed: number): number {
  const s = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Snow amount (in "bin units") that counts as a completely full bank. */
const DRIFT_FULL = 24;

/**
 * The silhouette of a settled bank: broad lobes, drifts and dips. This is what
 * the crest follows, so it stays wavy for ever. Deriving the height straight
 * from the accumulated amount used to flatten the whole bank into one level
 * plateau once every bin had reached its cap.
 */
function buildDriftProfile(count: number): Float32Array {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = i / Math.max(1, count - 1);
    out[i] = clamp(
      0.5 +
        0.28 * Math.sin(u * Math.PI * 2.6 + 0.4) +
        0.18 * Math.cos(u * Math.PI * 6.1 + 1.1) +
        0.09 * Math.sin(u * Math.PI * 11.3 + 2.4) +
        0.045 * Math.cos(u * Math.PI * 19.4 + 0.7),
      0.04,
      1
    );
  }
  return out;
}

/** Linear resample, so the bank survives the surface changing width. */
function resampleBins(src: Float32Array, count: number): Float32Array {
  const out = new Float32Array(count);
  if (src.length === 0) return out;
  if (src.length === count) {
    out.set(src);
    return out;
  }
  for (let i = 0; i < count; i++) {
    const u = (i / Math.max(1, count - 1)) * (src.length - 1);
    const a = Math.floor(u);
    const b = Math.min(src.length - 1, a + 1);
    const f = u - a;
    out[i] = src[a] * (1 - f) + src[b] * f;
  }
  return out;
}

/**
 * Accumulated snow lives outside React state: the shell hides and re-creates the
 * notch/dock windows, so a remount would otherwise start the bank over from a
 * fresh dusting. The map is per webview, so one key per season is enough.
 */
const driftStore = new Map<string, Float32Array>();

/** Spawns up to `count` loose particles, reusing the fixed pool. */
function spawnScattered(
  sim: { scattered: ScatteredParticle[] },
  kind: ScatteredParticle["kind"],
  x: number,
  y: number,
  vxBias: number,
  vyBias: number,
  count: number
): void {
  let spawned = 0;
  for (let i = 0; i < sim.scattered.length && spawned < count; i++) {
    const sp = sim.scattered[i];
    if (sp.active) continue;
    sp.active = true;
    sp.kind = kind;
    sp.x = x + (Math.random() - 0.5) * 8;
    sp.y = y + (Math.random() - 0.5) * 6;
    sp.vx = vxBias * 0.35 + (Math.random() - 0.5) * 78;
    sp.vy =
      kind === "shard"
        ? 25 + Math.random() * 55
        : vyBias * 0.25 - 32 - Math.random() * 48;
    sp.rot = Math.random() * 360;
    sp.vr = (Math.random() - 0.5) * 420;
    sp.scale = kind === "shard" ? 0.75 + Math.random() * 0.45 : 0.65 + Math.random() * 0.55;
    sp.life = 0;
    sp.maxLife = 0.55 + Math.random() * 0.45;
    sp.variant = spawned % 3;
    spawned++;
  }
}

/** Drops `count` leaves around `x` on the ridge, piled into a mound.
 *
 * The shape is what makes a heap look like a heap: a low mound with a peak in
 * the middle that tapers to nothing at the sides. Each new leaf is dropped on
 * top of whatever is already under it, so the heap grows by layers instead of
 * filling a band with randomly floating leaves, and it stops growing once a
 * column reaches the height the mound allows at that offset.
 */
function pileLeaf(
  pile: PileLeaf[],
  ridgeEdge: "top" | "bottom",
  w: number,
  h: number,
  x: number,
  count: number
): void {
  if (w < 20) return;
  const liftOf = (s: PileLeaf) => (ridgeEdge === "bottom" ? s.y - h : -s.y);
  // Every drop has its own shape: a heap that always peaks dead centre and is
  // always exactly PILE_SPREAD wide looks stamped. The peak leans, the width
  // breathes, and a few leaves land well outside it like real strays.
  const lean = (Math.random() - 0.5) * PILE_SPREAD * 0.3;
  const spread = PILE_SPREAD * (0.85 + Math.random() * 0.25);
  const peak = PILE_HEIGHT * (0.88 + Math.random() * 0.18);
  let placed = 0;
  for (let attempt = 0; attempt < count * 10 && placed < count; attempt++) {
    // Two uniforms summed: leaves gather towards the middle of the heap.
    const stray = Math.random() < 0.03;
    const dx = stray
      ? (Math.random() < 0.5 ? -1 : 1) * spread * (1.05 + Math.random() * 0.35)
      : lean + (Math.random() + Math.random() - 1) * spread;
    const t = Math.min(1, Math.abs(dx - lean) / spread);
    // Height this offset may reach: full at the peak, tapering to the sides with
    // a soft, slightly uneven shoulder rather than a perfect parabola.
    const shoulder = 1 - t * t * (0.68 + Math.random() * 0.26);
    const ceiling = peak * Math.max(0.12, shoulder);
    const px = clamp(x + dx, 3, w - 3);

    // Stacking on a column that already has leaves nudges the new one sideways,
    // so the heap settles as a loose carpet instead of one tall tower.
    let near = 0;
    for (let i = 0; i < pile.length; i++) {
      const s = pile[i];
      if (s.active && Math.abs(s.x - px) <= 8) near++;
    }
    const jitter = near === 0 ? (Math.random() - 0.5) * 2.2 : (Math.random() - 0.5) * 4.2;
    // The leaf rests at the clamped spot, so the column under it has to be
    // measured there and not at `px`. Near an edge the clamp collapses many
    // different `px` values onto the same x; measuring before the clamp let a
    // narrow (collapsed) bar build one tall column at its very end.
    const slotX = clamp(px + jitter, 10, w - 10);

    // A leaf lies on what is already below it, so look up the local column.
    let top = 0;
    for (let i = 0; i < pile.length; i++) {
      const s = pile[i];
      if (!s.active || Math.abs(s.x - slotX) > 7) continue;
      const l = liftOf(s);
      if (l > top) top = l;
    }
    const nextLift = top + 1.55 + Math.random() * 0.95;
    // The heap has no room left here: let this leaf slide off the side. Strays
    // used to skip this check, so on the clamped edge column they stacked
    // without any limit at all and grew a 100+ px tower of leaves.
    if (nextLift > ceiling) continue;

    let slot: PileLeaf | null = null;
    for (let i = 0; i < pile.length; i++) {
      if (!pile[i].active) {
        slot = pile[i];
        break;
      }
    }
    if (!slot) return;

    slot.active = true;
    slot.x = slotX;
    slot.y = ridgeEdge === "bottom" ? h + nextLift : -nextLift;
    // A settled leaf lies mostly flat with a slight tilt. Fully random angles
    // read as confetti, not as leaves resting on each other; a rare upright one
    // catches on the heap and reads as depth.
    const upright = Math.random() < 0.12;
    const base = Math.random() < 0.5 ? 0 : 180;
    slot.rot = upright ? base + 90 + (Math.random() - 0.5) * 40 : base + (Math.random() - 0.5) * 62;
    slot.scale = 0.72 + Math.random() * 0.46;
    slot.variant = Math.floor(Math.random() * 4);
    slot.age = 0;
    placed++;
  }
}

/** Removes the oldest-looking leaves from the heap around `x`. */
function knockLeaves(
  pile: PileLeaf[],
  ridgeEdge: "top" | "bottom",
  w: number,
  h: number,
  x: number,
  y: number,
  radius: number,
  count: number
): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  if (w < 20) return out;
  const rx = Math.max(16, radius);
  const ry = Math.max(14, radius * 0.8);
  for (let i = 0; i < pile.length && out.length < count; i++) {
    const slot = pile[i];
    if (!slot.active) continue;
    if (Math.abs(slot.x - x) > rx) continue;
    // A pile leaf sits at most a few dozen px off the ridge; measure from there
    // so the hit area is the heap itself and not the whole bar.
    const ridge = ridgeEdge === "bottom" ? h : 0;
    if (Math.abs(slot.y - ridge) > 26) continue;
    if (Math.abs(slot.y - y) > ry + 18) continue;
    slot.active = false;
    slot.age = 0;
    out.push({ x: slot.x, y: slot.y });
  }
  return out;
}

function resolveCorners(W: number, H: number, fallbackR: number, hostCorners?: CornerRadii): CornerRadii {
  const maxR = Math.min(W, H) * 0.5;
  const base = hostCorners ?? { tl: fallbackR, tr: fallbackR, br: fallbackR, bl: fallbackR };
  return {
    tl: clamp(base.tl, 0, maxR),
    tr: clamp(base.tr, 0, maxR),
    br: clamp(base.br, 0, maxR),
    bl: clamp(base.bl, 0, maxR),
  };
}

interface ContourModel {
  /** Closed rounded rectangle: the whole border is drawn around the surface. */
  closed: boolean;
  edge: "top" | "bottom";
  openBottom: boolean;
}

/**
 * Computes clockwise point, outward normal `(nx, ny)`, and tangent `(tx, ty)`
 * around a rounded rectangle `(0, 0, W, H)` supporting independent corner radii.
 * When the surface is a panel that touches the screen edge (`closed === false`),
 * the attachment edge is skipped so nothing is stroked into empty space or cut
 * off at the monitor border.
 */
function samplePerimeter(dist: number, W: number, H: number, c: CornerRadii, m: ContourModel): PerimSample {
  void m;
  // Always walk the FULL border: `contourSpan` decides which part of it is
  // visible, so distances stay consistent no matter which edge is attached.
  const topLen = Math.max(0, W - c.tl - c.tr);
  const rightLen = Math.max(0, H - c.tr - c.br);
  const botLen = Math.max(0, W - c.br - c.bl);
  const leftLen = Math.max(0, H - c.bl - c.tl);

  const arcTR = 0.5 * Math.PI * c.tr;
  const arcBR = 0.5 * Math.PI * c.br;
  const arcBL = 0.5 * Math.PI * c.bl;
  const arcTL = 0.5 * Math.PI * c.tl;

  const total = topLen + rightLen + botLen + leftLen + arcTR + arcBR + arcBL + arcTL;
  if (total <= 0) {
    return { x: 0, y: 0, nx: 0, ny: -1, tx: 1, ty: 0, zone: "top" };
  }

  let d = ((dist % total) + total) % total;

  if (d <= topLen) {
    return { x: c.tl + d, y: 0, nx: 0, ny: -1, tx: 1, ty: 0, zone: "top" };
  }
  d -= topLen;

  if (d <= arcTR && c.tr > 0) {
    const a = -Math.PI * 0.5 + (d / arcTR) * (Math.PI * 0.5);
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    return { x: W - c.tr + c.tr * nx, y: c.tr + c.tr * ny, nx, ny, tx: -ny, ty: nx, zone: "corner" };
  }
  d -= arcTR;

  if (d <= rightLen) {
    return { x: W, y: c.tr + d, nx: 1, ny: 0, tx: 0, ty: 1, zone: "right" };
  }
  d -= rightLen;

  if (d <= arcBR && c.br > 0) {
    const a = (d / arcBR) * (Math.PI * 0.5);
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    return { x: W - c.br + c.br * nx, y: H - c.br + c.br * ny, nx, ny, tx: -ny, ty: nx, zone: "corner" };
  }
  d -= arcBR;

  if (d <= botLen) {
    return { x: W - c.br - d, y: H, nx: 0, ny: 1, tx: -1, ty: 0, zone: "bottom" };
  }
  d -= botLen;

  if (d <= arcBL && c.bl > 0) {
    const a = Math.PI * 0.5 + (d / arcBL) * (Math.PI * 0.5);
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    return { x: c.bl + c.bl * nx, y: H - c.bl + c.bl * ny, nx, ny, tx: -ny, ty: nx, zone: "corner" };
  }
  d -= arcBL;

  if (d <= leftLen) {
    return { x: 0, y: H - c.bl - d, nx: -1, ny: 0, tx: 0, ty: -1, zone: "left" };
  }
  d -= leftLen;

  if (c.tl > 0) {
    const a = Math.PI + (d / Math.max(1e-4, arcTL)) * (Math.PI * 0.5);
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    return { x: c.tl + c.tl * nx, y: c.tl + c.tl * ny, nx, ny, tx: -ny, ty: nx, zone: "corner" };
  }

  return { x: 0, y: 0, nx: 0, ny: -1, tx: 1, ty: 0, zone: "top" };
}

function perimeterLength(W: number, H: number, c: CornerRadii, m: ContourModel): number {
  void m;
  // Full rounded-rectangle perimeter; see `samplePerimeter`. Each rounded corner
  // replaces two straight segments (2r) with a quarter arc (¤Çr/2).
  const rSum = c.tl + c.tr + c.br + c.bl;
  return 2 * Math.max(0, W) + 2 * Math.max(0, H) - 2 * rSum + 0.5 * Math.PI * rSum;
}

/**
 * The open "U" that hugs a panel which touches the screen edge: it starts on one
 * side of the attachment edge and ends on the other, going through both corners.
 * Returns `[startDistance, spanLength]` along the perimeter walk.
 */
function contourSpan(W: number, H: number, c: CornerRadii, m: ContourModel): [number, number] {
  const total = perimeterLength(W, H, c, m);
  if (m.closed) return [0, total];

  const topLen = Math.max(0, W - c.tl - c.tr);
  const rightLen = Math.max(0, H - c.tr - c.br);
  const botLen = Math.max(0, W - c.br - c.bl);
  const leftLen = Math.max(0, H - c.bl - c.tl);
  const arcTR = 0.5 * Math.PI * c.tr;
  const arcBR = 0.5 * Math.PI * c.br;
  const arcBL = 0.5 * Math.PI * c.bl;
  const arcTL = 0.5 * Math.PI * c.tl;

  // Dock / bottom-attached panel: start low on the left flank, end low on the right.
  // The left flank is the LAST walk segment (right before the top-left arc), so
  // "78% up the flank" must be measured from the flank start, not from `total`.
  const dockStart = total - arcTL - leftLen * 0.22;
  const dockSpan = leftLen * 0.22 + arcTL + topLen + arcTR + rightLen * 0.78;

  // Notch hanging from the top edge: the free edge is the bottom one, so start
  // high on the right flank, sweep through bottom corners, end high on the left.
  const notchStart = topLen + arcTR + rightLen * 0.12;
  const notchSpan = rightLen * 0.88 + arcBR + botLen + arcBL + leftLen * 0.88;

  return m.edge === "bottom" && !m.openBottom ? [notchStart, notchSpan] : [dockStart, dockSpan];
}

/**
 * The vine wraps the WHOLE visible border of the surface, not a decorative arc.
 * Only the straight edge glued to the monitor bezel is skipped (the notch's top
 * edge / the dock's bottom edge); the two corners that meet that bezel are still
 * covered, so the stem climbs up the flanks and turns over the corner instead of
 * stopping halfway and leaving a bare gap.
 */
function vineSpan(W: number, H: number, c: CornerRadii, m: ContourModel): [number, number] {
  const total = perimeterLength(W, H, c, m);
  if (m.closed) return [0, total];

  const topLen = Math.max(0, W - c.tl - c.tr);
  const botLen = Math.max(0, W - c.br - c.bl);
  const leftLen = Math.max(0, H - c.bl - c.tl);
  const rightLen = Math.max(0, H - c.tr - c.br);
  const arcTR = 0.5 * Math.PI * c.tr;
  const arcBR = 0.5 * Math.PI * c.br;
  const arcBL = 0.5 * Math.PI * c.bl;
  const arcTL = 0.5 * Math.PI * c.tl;

  if (m.edge === "bottom" && !m.openBottom) {
    // Notch: its top edge is against the top bezel. Walk from the top-right
    // corner, all the way around the free bottom edge, and finish on the
    // top-left corner.
    return [topLen, arcTR + rightLen + arcBR + botLen + arcBL + leftLen + arcTL];
  }

  // Dock: its bottom edge is against the bottom bezel. Walk up the left flank
  // from the screen edge, over the top, and down the right flank back to it.
  return [total - arcTL - leftLen, leftLen + arcTL + topLen + arcTR + rightLen];
}

/**
 * Natural organic vine growth for the notch: NOT a symmetrical frame. The vine
 * enters from one side, meanders along the free edge with varying density, then
 * trails off before reaching the other corner. Some patches dense with leaves,
 * others bare stem, like real ivy climbing a garden wall.
 */
function naturalVineSpan(W: number, H: number, c: CornerRadii, m: ContourModel): [number, number] {
  const total = perimeterLength(W, H, c, m);
  if (m.closed) return [0, total];

  const topLen = Math.max(0, W - c.tl - c.tr);
  const botLen = Math.max(0, W - c.br - c.bl);
  const leftLen = Math.max(0, H - c.bl - c.tl);
  const rightLen = Math.max(0, H - c.tr - c.br);
  const arcTR = 0.5 * Math.PI * c.tr;
  const arcBR = 0.5 * Math.PI * c.br;
  const arcBL = 0.5 * Math.PI * c.bl;
  const arcTL = 0.5 * Math.PI * c.tl;

  if (m.edge === "bottom" && !m.openBottom) {
    // Notch hanging from the top bezel: the free bottom edge is where the vine
    // grows. It also climbs into both bottom corners and a little way up each
    // flank, so the growth looks like ivy that came over the edge instead of a
    // garland glued to one line. Asymmetric entry/exit keeps it grown, not drawn.
    const cornerRun = clamp(H * 0.26, 22, 140);
    const startRun = Math.min(rightLen, cornerRun * (0.7 + seededNoise(1, 3) * 0.9));
    const endRun = Math.min(leftLen, cornerRun * (0.5 + seededNoise(2, 7) * 0.8));
    const start = topLen + arcTR + Math.max(0, rightLen - startRun);
    const span = startRun + arcBR + botLen + arcBL + endRun;
    return [start, Math.min(span, total)];
  }

  if (m.edge === "top" && !m.openBottom) {
    // Same panel, but docked to the bottom-right corner of the screen: now the
    // free edge is the TOP one. Mirrored walk: come up the left flank, over the
    // top edge, drop down the right flank.
    const cornerRun = clamp(H * 0.26, 22, 140);
    const startRun = Math.min(leftLen, cornerRun * (0.6 + seededNoise(3, 5) * 0.9));
    const endRun = Math.min(rightLen, cornerRun * (0.5 + seededNoise(4, 9) * 0.8));
    const start = topLen + arcTR + rightLen + arcBR + botLen + arcBL + Math.max(0, leftLen - startRun);
    const span = startRun + arcTL + topLen + arcTR + endRun;
    return [start, Math.min(span, total)];
  }

  // Dock: full wrap as before.
  return vineSpan(W, H, c, m);
}

/**
 * Generates an organic open or closed border path with smooth Catmull-Rom-like quadratic curves
 * and natural botanical clusters (varied cluster spacing + buds + leaves) rather than uniform stickers.
 */
function buildPerimeterMarkup(
  season: SeasonEffect,
  W: number,
  H: number,
  c: CornerRadii,
  m: ContourModel,
  uid: string
): string {
  if (W < 24 || H < 18) return "";
  const total = perimeterLength(W, H, c, m);
  if (total < 40) return "";

  const { closed, edge, openBottom } = m;
  // `topFlush` = the surface hangs from the top of the screen (notch). Its top
  // edge is against the monitor bezel, so nothing may stick out above it.
  const topFlush = edge === "bottom" && !closed;
  // `isNotch` = any panel glued to a screen edge but NOT the dock: the notch,
  // whichever corner it is docked to. Both variants get the same natural,
  // end-dissolving vine.
  const isNotch = !closed && !openBottom;
  const fmt = (n: number) => n.toFixed(1);

  if (season === "snow") {
    // Snow frost rim, dendritic ice crystals, and hoarfrost speckle spread are
    // rendered on the dedicated high-DPI frost canvas so they track spring
    // resizes at full frame rate without SVG filter recompilation.
    return "";
  }

  // Organic winding vine stems with uneven, natural botanical clusters (NEVER mechanical equidistant soldiers!).
  // The notch gets an asymmetric, naturally-grown stretch instead of a full frame.
  const [spanStart, spanLen] = isNotch ? naturalVineSpan(W, H, c, m) : vineSpan(W, H, c, m);

  if (season === "tentacle") {
    // Distinct, muscular, curling octopus arms emerging from corners/edges with
    // spiral tips and graduated double-row suckers — never a uniform ribbon.
    const arms: { start: number; len: number; dir: 1 | -1; baseW: number; curl: number }[] = isNotch
      ? [
          { start: spanStart + spanLen * 0.04, len: Math.min(spanLen * 0.46, 135), dir: 1, baseW: 8.2, curl: 1 },
          { start: spanStart + spanLen * 0.96, len: Math.min(spanLen * 0.42, 125), dir: -1, baseW: 7.4, curl: -1 },
        ]
      : [
          { start: spanStart + 6, len: Math.min(spanLen * 0.28, 175), dir: 1, baseW: 8.6, curl: 1 },
          { start: spanStart + spanLen * 0.48, len: Math.min(spanLen * 0.24, 155), dir: -1, baseW: 7.6, curl: -1 },
          { start: spanStart + spanLen * 0.56, len: Math.min(spanLen * 0.22, 145), dir: 1, baseW: 7.2, curl: 1 },
          { start: spanStart + spanLen - 6, len: Math.min(spanLen * 0.28, 175), dir: -1, baseW: 8.6, curl: -1 },
        ];

    const armSvgs: string[] = [];
    const suckerSvgs: string[] = [];

    for (let ai = 0; ai < arms.length; ai++) {
      const arm = arms[ai];
      const segs = Math.max(28, Math.round(arm.len / 4));
      const leftEdge: string[] = [];
      const rightEdge: string[] = [];
      const ridgePts: string[] = [];
      let tipX = 0;
      let tipY = 0;
      let tipNx = 0;
      let tipNy = 1;
      let tipTx = arm.dir;
      let tipTy = 0;

      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const d = arm.start + arm.dir * u * arm.len;
        const p = samplePerimeter(d, W, H, c, m);
        // Smooth muscular taper from thick base to fine whip tip.
        const taper = Math.pow(1 - u, 0.78);
        const swell = 1 + 0.14 * Math.sin(u * Math.PI * 3.5 + ai);
        const halfW = Math.max(0.55, arm.baseW * taper * swell);
        // Gentle organic weave along the rim, curling inward near the tip.
        const curlLift = u > 0.72 ? Math.pow((u - 0.72) / 0.28, 1.7) * 7.5 * (topFlush && p.zone === "top" ? -1 : 1) : 0;
        const wave = Math.sin(u * Math.PI * 3 + ai * 1.4) * (1.8 * (1 - u * 0.5)) + curlLift;
        const cx = p.x + p.nx * wave;
        const cy = p.y + p.ny * wave;
        leftEdge.push(`${fmt(cx + p.nx * halfW)},${fmt(cy + p.ny * halfW)}`);
        rightEdge.unshift(`${fmt(cx - p.nx * halfW)},${fmt(cy - p.ny * halfW)}`);
        ridgePts.push(`${fmt(cx + p.nx * halfW * 0.48)},${fmt(cy + p.ny * halfW * 0.48)}`);

        if (i === segs) {
          tipX = cx;
          tipY = cy;
          tipNx = p.nx;
          tipNy = p.ny;
          tipTx = p.tx * arm.dir;
          tipTy = p.ty * arm.dir;
        }

        // Graduated double-row suckers along the inner belly of the arm.
        if (i >= 2 && i <= segs - 3 && i % 2 === 0) {
          const sScale = 0.32 + 0.78 * taper;
          const rowShift = (i % 4 === 0 ? 1 : -1) * halfW * 0.22;
          const sx = cx - p.nx * (halfW * 0.54) + p.tx * rowShift;
          const sy = cy - p.ny * (halfW * 0.54) + p.ty * rowShift;
          const outAng = (Math.atan2(p.ny, p.nx) * 180) / Math.PI + 180;
          suckerSvgs.push(
            `<g transform="translate(${fmt(sx)},${fmt(sy)}) rotate(${fmt(outAng)}) scale(${fmt(sScale)})">` +
              `<ellipse cx="0" cy="0" rx="2.1" ry="1.45" fill="#181028" stroke="rgba(218,198,238,0.62)" stroke-width="0.45"/>` +
              `<ellipse cx="0" cy="0.12" rx="0.85" ry="0.56" fill="#07040d"/>` +
              `<ellipse cx="-0.55" cy="-0.4" rx="0.38" ry="0.2" fill="rgba(242,230,255,0.5)"/>` +
              `</g>`
          );
        }
      }

      // Spiral whip tip extending gracefully from the end of the arm.
      const sp1x = tipX + tipTx * 7 + tipNx * 3.5 * arm.curl;
      const sp1y = tipY + tipTy * 7 + tipNy * 3.5 * arm.curl;
      const sp2x = tipX + tipTx * 11 - tipNx * 4.5 * arm.curl;
      const sp2y = tipY + tipTy * 11 - tipNy * 4.5 * arm.curl;
      const spEndx = tipX + tipTx * 6.5 - tipNx * 2.2 * arm.curl;
      const spEndy = tipY + tipTy * 6.5 - tipNy * 2.2 * arm.curl;
      const spiralD = `M ${fmt(tipX)},${fmt(tipY)} C ${fmt(sp1x)},${fmt(sp1y)} ${fmt(sp2x)},${fmt(sp2y)} ${fmt(spEndx)},${fmt(spEndy)}`;

      const bodyD = `M ${leftEdge.join(" L ")} L ${rightEdge.join(" L ")} Z`;
      const ridgeD = `M ${ridgePts.join(" L ")}`;
      armSvgs.push(
        `<g>` +
          `<path d="${bodyD}" fill="rgba(0,0,0,0.6)" transform="translate(0,2)"/>` +
          `<path d="${bodyD}" fill="url(#tentGrad${uid})" stroke="#050308" stroke-width="0.6"/>` +
          `<path d="${ridgeD}" fill="none" stroke="rgba(186,148,224,0.56)" stroke-width="1.35" stroke-linecap="round"/>` +
          `<path d="${spiralD}" fill="none" stroke="#0c0714" stroke-width="1.9" stroke-linecap="round"/>` +
          `<path d="${spiralD}" fill="none" stroke="rgba(186,148,224,0.45)" stroke-width="0.65" stroke-linecap="round"/>` +
          `</g>`
      );
    }

    const tentDefs =
      `<defs><linearGradient id="tentGrad${uid}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${fmt(H)}">` +
      `<stop offset="0%" stop-color="#221433"/>` +
      `<stop offset="35%" stop-color="#11091b"/>` +
      `<stop offset="75%" stop-color="#07040d"/>` +
      `<stop offset="100%" stop-color="#030106"/>` +
      `</linearGradient></defs>`;

    return `<g class="season-perim-vine">${tentDefs}${armSvgs.join("")}${suckerSvgs.join("")}</g>`;
  }

  // A span that reaches the end of the walk is a closed ring: close the stem
  // path so the two ends join instead of meeting in a butt cap.
  const vineClosed = spanLen >= total - 0.5;
  const step = 2.5;
  const segCount = Math.max(48, Math.round(spanLen / step));
  const aPts: { x: number; y: number; zone: string }[] = [];
  const bPts: { x: number; y: number }[] = [];

  for (let i = 0; i <= segCount; i++) {
    const d = spanStart + (i / segCount) * spanLen;
    const p = samplePerimeter(d, W, H, c, m);
    const wA = 1.45 * Math.sin(d * 0.115) + 0.45 * Math.sin(d * 0.29) + 0.35;
    const wB = 1.25 * Math.cos(d * 0.115 + 0.9) + 0.35 * Math.cos(d * 0.23) + 0.7;
    const clampInward = (off: number) => {
      if (topFlush && p.zone === "top") return clamp(off, -0.3, 0.7);
      if (p.zone === "corner") return clamp(off, -0.35, 1.35);
      if (p.zone === "top" || p.zone === "bottom") return clamp(off, -0.45, 2.0);
      return clamp(off, -0.7, 2.5);
    };
    aPts.push({ x: p.x + p.nx * clampInward(wA), y: p.y + p.ny * clampInward(wA), zone: p.zone });
    bPts.push({ x: p.x + p.nx * clampInward(wB), y: p.y + p.ny * clampInward(wB) });
  }

  // Saturated stem colours: the previous palette read as grey-brown wire next to
  // the dark glass, so each theme now gets a richer primary plus a real highlight.
  const stemPrimary =
    season === "rain" ? "#1f6b31"
    : season === "blossom" ? "#5a3a2c"
    : season === "marble" ? "#cfd3db"
    : season === "venom" ? "#040605"
    : season === "gilded" ? "#8a5a12"
    : season === "bordeaux" ? "#2a030a"
    : season === "minecraft" ? "#2b313d"
    : season === "rdr" ? "#4f2e18"
    : "#6b3d1c";
  const stemSecondary =
    season === "rain" ? "#43a556"
    : season === "blossom" ? "#8a5c47"
    : season === "marble" ? "#f4f2eb"
    : season === "venom" ? "#151c17"
    : season === "gilded" ? "#d9a52e"
    : season === "bordeaux" ? "#7a0c20"
    : season === "minecraft" ? "#6e4c2b"
    : season === "rdr" ? "#9b6b3e"
    : "#a2682f";
  const stemHighlight =
    season === "rain" ? "#b6f5c2"
    : season === "blossom" ? "#d9b8a2"
    : season === "marble" ? "#ffffff"
    : season === "venom" ? "#dceee4"
    : season === "gilded" ? "#ffe8a3"
    : season === "bordeaux" ? "#ef5c7a"
    : season === "minecraft" ? "#ffd56b"
    : season === "rdr" ? "#f2dfc4"
    : "#f0bd7a";

  const stemClose = vineClosed ? " Z" : "";
  // Absolute fade distance: a tall panel walks a much longer contour, so a
  // percentage ramp would swallow half the vine before it reached full strength.
  const fadePx = clamp(H * 0.55, 40, 210);
  const spanRamp = (t: number) => {
    const d = t * spanLen;
    const head = clamp(d / fadePx, 0, 1);
    const tail = clamp((spanLen - d) / fadePx, 0, 1);
    const sm = (v: number) => v * v * (3 - 2 * v);
    return sm(head) * sm(tail);
  };
  const fadeAt = isNotch ? spanRamp : () => 1;

  // Runs are split at contour-zone boundaries (flank / corner / free edge) so
  // each run is a near-straight chord that a single linear gradient can fade
  // smoothly. Neighbouring runs meet at the SAME alpha, so there is no seam:
  // constant-alpha chunks used to show up as stripes across the stem.
  const runs: { from: number; to: number }[] = [];
  {
    const MAX_PTS = 26; // ~65 px
    let start = 0;
    for (let i = 1; i < aPts.length; i++) {
      if (aPts[i].zone !== aPts[start].zone || i - start >= MAX_PTS) {
        runs.push({ from: start, to: i });
        start = i;
      }
    }
    runs.push({ from: start, to: aPts.length - 1 });
  }

  const stemDefs: string[] = [];
  const stemChunks: string[] = [];
  const pathOf = (pts: { x: number; y: number }[], g: { from: number; to: number }, close: string) =>
    "M " + pts.slice(g.from, g.to + 1).map((q) => `${fmt(q.x)},${fmt(q.y)}`).join(" L ") + close;

  for (const g of runs) {
    const o0 = fadeAt(g.from / segCount);
    const o1 = fadeAt(g.to / segCount);
    if (Math.max(o0, o1) <= 0.012) continue;
    const dA = pathOf(aPts, g, g.to === aPts.length - 1 ? stemClose : "");
    const dB = pathOf(bPts, g, g.to === bPts.length - 1 ? stemClose : "");
    // The soft outer shadow is what separates the stem from the glass. Warm
    // brown suits bark and bronze; stone and ink need a cool, weaker halo or
    // they turn into a dark wooden band.
    const stemShadow =
      season === "marble" ? "rgba(96,108,124,0.28)"
      : season === "venom" ? "rgba(0,0,0,0.68)"
      : season === "gilded" ? "rgba(60,38,4,0.4)"
      : season === "bordeaux" ? "rgba(0,0,0,0.72)"
      : season === "eclipse" ? "rgba(0,0,0,0.78)"
      : season === "helios" ? "rgba(120,72,8,0.36)"
      : season === "wave" ? "rgba(8,22,44,0.46)"
      : season === "minecraft" ? "rgba(10,12,18,0.68)"
      : season === "rdr" ? "rgba(24,12,4,0.52)"
      : "rgba(16,10,5,0.26)";
    const layers =
      `<path d="${dA}" fill="none" stroke="${stemShadow}" stroke-width="${season === "venom" ? 5.6 : season === "bordeaux" || season === "eclipse" ? 5.4 : 5.0}" stroke-linejoin="round"/>` +
      `<path d="${dA}" fill="none" stroke="${stemPrimary}" stroke-width="${season === "venom" || season === "eclipse" ? 2.8 : season === "bordeaux" ? 2.6 : season === "marble" || season === "wave" ? 2.4 : 2.2}" stroke-linejoin="round"/>` +
      `<path d="${dB}" fill="none" stroke="${stemSecondary}" stroke-width="${season === "bordeaux" || season === "wave" ? 1.8 : 1.5}" stroke-linejoin="round" opacity="0.95"/>` +
      `<path d="${dB}" fill="none" stroke="${stemHighlight}" stroke-width="${season === "venom" || season === "bordeaux" || season === "eclipse" || season === "helios" ? 0.7 : 0.6}" stroke-linejoin="round" opacity="${season === "eclipse" || season === "helios" ? 0.78 : 0.68}"/>`;

    const A = aPts[g.from];
    const B = aPts[g.to];
    const chord = Math.hypot(B.x - A.x, B.y - A.y);
    if (o0 >= 0.995 && o1 >= 0.995) {
      stemChunks.push(`<g>${layers}</g>`);
    } else if (chord < 0.6) {
      const op = Math.max(o0, o1);
      stemChunks.push(`<g opacity="${op.toFixed(3)}">${layers}</g>`);
    } else {
      const k = stemDefs.length;
      const gid = `sv${uid}-${k}`;
      const mid = `sm${uid}-${k}`;
      stemDefs.push(
        `<linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="${fmt(A.x)}" y1="${fmt(A.y)}" x2="${fmt(B.x)}" y2="${fmt(B.y)}">` +
          `<stop offset="0" stop-color="#ffffff" stop-opacity="${o0.toFixed(3)}"/>` +
          `<stop offset="1" stop-color="#ffffff" stop-opacity="${o1.toFixed(3)}"/>` +
          `</linearGradient>` +
          `<mask id="${mid}" maskUnits="userSpaceOnUse" x="-48" y="-48" width="${W + 96}" height="${H + 96}">` +
          `<path d="${dA}" fill="none" stroke="url(#${gid})" stroke-width="18" stroke-linejoin="round"/>` +
          `</mask>`
      );
      stemChunks.push(`<g mask="url(#${mid})">${layers}</g>`);
    }
  }
  const stemsSvg =
    (stemDefs.length ? `<defs>${stemDefs.join("")}</defs>` : "") + stemChunks.join("");

  // Natural asymmetric botanical cluster walker (clusters of 1-3 blooms/leaves separated by organic stem gaps!).
  const ornaments: string[] = [];
  // Ornaments fade with the stem they sit on: `ornT` is the position along the
  // vine for whatever is being pushed right now.
  let ornT = 0;
  /** The blood theme's gradients only need to be emitted once per layer. */
  let bordeauxDefsPushed = false;
  const pushOrn = (html: string) => {
    const op = fadeAt(ornT);
    if (op < 0.72) return;
    ornaments.push(op >= 0.995 ? html : `<g opacity="${op.toFixed(3)}">${html}</g>`);
  };
  const leafShades =
    season === "rain"
      ? ["#2f9c43", "#3cb552", "#4ccb63", "#5fdd77", "#2a8f3d"]
      : season === "leaves"
      ? ["#ee6b26", "#ffa32b", "#d6401f", "#ffd12f", "#e85c22"]
      : season === "marble"
      ? ["#ece9e0", "#f7f5ee", "#dcd7ca", "#ffffff", "#d2ccbf"]
      : season === "venom"
      ? ["#101a10", "#17260f", "#203217", "#2a421d", "#0c150c"]
      : season === "gilded"
      ? ["#b47a16", "#d9a52e", "#f0c44e", "#ffe08a", "#8f6210"]
      : ["#4f9a46", "#68b457", "#3f8a3b"];
  // A brown outline on a green leaf muddies it into olive at 1:1. Each theme
  // gets its own edge tone instead.
  const leafEdge =
    season === "rain" ? "rgba(9,48,20,0.6)"
    : season === "blossom" ? "rgba(64,30,20,0.5)"
    : season === "marble" ? "rgba(140,144,152,0.55)"
    : season === "venom" ? "rgba(120,255,80,0.55)"
    : season === "gilded" ? "rgba(96,60,6,0.6)"
    : "rgba(72,26,8,0.55)";
  const leafVein =
    season === "rain" ? "rgba(225,255,232,0.72)"
    : season === "marble" ? "rgba(120,128,140,0.5)"
    : season === "venom" ? "rgba(140,255,110,0.78)"
    : season === "gilded" ? "rgba(255,246,205,0.8)"
    : "rgba(255,245,225,0.6)";

  // The walker walks the visible contour, not the whole rectangle.
  const isCompactSpan = spanLen < 240;
  let cursorD = spanStart + (isCompactSpan ? 6 : 8) + seededNoise(1, 5) * (isCompactSpan ? 6 : 12);
  const walkEnd = spanStart + spanLen - 6;
  let clusterIdx = 0;

  // On the notch the vine grows like ivy on a wall: dense patches separated by
  // bare stem runs, and it thins out at BOTH ends so the growth never looks cut
  // off. Position along the stretch, 0 = entry, 1 = exit.
  const growthProfile = isNotch
    ? (t: number) => {
        // Organic swells in the middle without collapsing to empty runs.
        const swell = 0.68 + 0.32 * Math.sin(t * Math.PI * 2.3 + seededNoise(5, 11) * 2.0);
        // Smooth ends: nothing strange happens at the very first or last pixel.
        // `smoothstep` keeps the ramp continuous instead of a visible step.
        const ramp = (v: number) => {
          const c2 = clamp(v, 0, 1);
          return c2 * c2 * (3 - 2 * c2);
        };
        const head = ramp(t / 0.08);
        const tail = ramp((1 - t) / 0.1);
        const base = swell * head * tail;
        return isCompactSpan ? Math.max(0.62 * head * tail, base) : base;
      }
    : null;

  while (cursorD < walkEnd) {
    if (growthProfile) {
      const t = (cursorD - spanStart) / Math.max(1e-3, spanLen);
      const density = growthProfile(t);
      // Bare run: skip forward through this patch so stems stay visible without emptying the bar.
      if (seededNoise(clusterIdx, 83) > density) {
        cursorD += (isCompactSpan ? 8 : 10) + seededNoise(clusterIdx, 89) * (isCompactSpan ? 10 : 14);
        clusterIdx++;
        continue;
      }
    }

    const clusterSize = 1 + Math.floor(seededNoise(clusterIdx, 13) * 3); // 1 to 3 items grouped organically
    for (let pick = 0; pick < clusterSize; pick++) {
      const localD = cursorD + pick * (6.5 + seededNoise(clusterIdx * 7 + pick, 17) * 5.5);
      if (localD >= walkEnd) break;
      ornT = (localD - spanStart) / Math.max(1e-3, spanLen);
      const p = samplePerimeter(localD, W, H, c, m);

      if (topFlush && p.zone === "top" && (clusterIdx + pick) % 3 !== 0) continue;

      const idxSeed = clusterIdx * 11 + pick;
      // Where the ornament sits relative to the FREE edge (the side away from the
      // bezel). The stem wraps the whole border, but the ornaments belong on the
      // free edge and its corners: lining a tall panel with flowers down both
      // flanks turns a garland into a picture frame.
      const freeZone = topFlush ? "bottom" : "top";
      const onFreeEdge = p.zone === freeZone;
      const onCorner = p.zone === "corner";
      // The stem wraps everything, and every part of it carries foliage; only the
      // free edge carries full-size blooms. A bare flank reads as a wire frame.
      const ornamentKeep = onFreeEdge ? 1 : onCorner ? 0.8 : 0.46;
      if (seededNoise(idxSeed, 71) > ornamentKeep) continue;

      const isCornerOrSide = onCorner || p.zone === "left" || p.zone === "right";
      const outAng = (Math.atan2(p.ny, p.nx) * 180) / Math.PI;
      const swingSign = seededNoise(idxSeed, 19) > 0.5 ? 1 : -1;
      const tilt = swingSign * (18 + seededNoise(idxSeed, 23) * 44);
      const zoneScale = onFreeEdge ? 1 : onCorner ? 0.82 : 0.58;
      const sizeRand = (0.68 + seededNoise(idxSeed, 29) * 0.62) * zoneScale; // Genuine size hierarchy!
      // Marble ornaments sit a little smaller than the botanical blooms so the
      // carved rope stays the star and the beads read as studs.
      const ornScale = season === "marble" ? sizeRand * 0.78 : sizeRand;
      const pushOut = topFlush && p.zone === "top" ? 0.45 : (1.2 + seededNoise(idxSeed, 31) * 2.2) * (onFreeEdge ? 1 : 0.75);
      const ox = p.x + p.nx * pushOut;
      const oy = p.y + p.ny * pushOut;
      // Flowers are a free-edge statement; deeper flanks only get foliage.
      const allowBloom = onFreeEdge || onCorner;

      if (season === "rain") {
        const fill = leafShades[idxSeed % leafShades.length];
        pushOrn(
          `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng + tilt)}) scale(${fmt(sizeRand)})">` +
            `<path d="M0,0 C1.8,-3.6 5.2,-4.4 6.8,-1.8 C8.8,-2.8 11.2,-1.1 11.8,0 C11.2,1.1 8.8,2.8 6.8,1.8 C5.2,4.4 1.8,3.6 0,0 Z" ` +
            `fill="${fill}" stroke="#123d1c" stroke-width="0.62"/>` +
            `<path d="M0.6,0 L8.5,0 M3.5,0 L5.8,-1.8 M3.5,0 L5.8,1.8" stroke="#8ce89a" stroke-opacity="0.52" stroke-width="0.52" fill="none" stroke-linecap="round"/>` +
            `</g>`
        );
        if (pick === 0 && seededNoise(idxSeed, 37) > 0.58) {
          const tx = p.x + p.nx * 2.8;
          const ty = p.y + p.ny * 2.8;
          pushOrn(
            `<path d="M0,0 Q3.2,-3.2 5.4,0.2 T8.5,2.4 Q9.8,3.5 8.4,4.8" transform="translate(${fmt(tx)},${fmt(ty)}) rotate(${fmt(outAng - swingSign * 22)})" ` +
              `fill="none" stroke="#459d52" stroke-width="0.95" stroke-linecap="round" opacity="0.84"/>`
          );
        }
        if (pick === clusterSize - 1 && seededNoise(idxSeed, 41) > 0.55) {
          const dx = ox + p.nx * 3.8 + p.tx * swingSign * 2;
          const dy = oy + p.ny * 3.8 + p.ty * swingSign * 2;
          pushOrn(
            `<g transform="translate(${fmt(dx)},${fmt(dy)})">` +
              `<circle cx="0" cy="0" r="1.8" fill="rgba(195,236,255,0.78)" stroke="rgba(255,255,255,0.82)" stroke-width="0.4"/>` +
              `<circle cx="-0.55" cy="-0.55" r="0.58" fill="#ffffff"/>` +
              `</g>`
          );
        }
      } else if (season === "leaves") {
        const fill = leafShades[idxSeed % leafShades.length];
        const highlight = idxSeed % 2 === 0 ? "#ffd97d" : "#ffb066";
        const isMaple = seededNoise(idxSeed, 43) > 0.42;
        const leafPath = isMaple
          ? "M0,0 L2.5,-2.6 L4.6,-4.4 L5.4,-1.8 L8.5,-2.8 L7.4,-0.5 L10.6,0 L7.4,0.5 L8.5,2.8 L5.4,1.8 L4.6,4.4 L2.5,2.6 Z"
          : "M0,0 C2.6,-3.4 7.4,-3.8 10.6,0 C7.4,3.8 2.6,3.4 0,0 Z";

        pushOrn(
          `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng + tilt)}) scale(${fmt(sizeRand)})">` +
            `<path d="${leafPath}" fill="${fill}" stroke="rgba(72,24,10,0.65)" stroke-width="0.55" stroke-linejoin="round"/>` +
            `<path d="M1.2,0 L8.2,0" stroke="${highlight}" stroke-opacity="0.48" stroke-width="0.55" stroke-linecap="round"/>` +
            `</g>`
        );
        if (isCornerOrSide && pick === 0 && seededNoise(idxSeed, 47) > 0.6) {
          pushOrn(
            `<circle cx="${fmt(ox + p.nx * 3.4)}" cy="${fmt(oy + p.ny * 3.4)}" r="1.45" fill="#d43f26" stroke="#ffad85" stroke-width="0.4"/>`
          );
        }
      } else if (season === "blossom") {
        // Tuck 1-2 natural sage leaves beneath buds, then render either a rich open flower or a small closed bud!
        const leafColor = leafShades[idxSeed % leafShades.length];
        if (pick === 0 || seededNoise(idxSeed, 53) > 0.48) {
          pushOrn(
            `<path d="M0,0 C2.2,-2.2 5.4,-2.0 7.4,0 C5.4,2.0 2.2,2.2 0,0 Z" ` +
              `transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng + swingSign * 42)}) scale(${fmt(sizeRand * 0.88)})" ` +
              `fill="${leafColor}" stroke="#274f24" stroke-width="0.48"/>`
          );
        }

        const isBud = pick > 0 && seededNoise(idxSeed, 59) > 0.45;
        const bx = ox + p.nx * (isCornerOrSide ? 3.2 : 2.1);
        const by = oy + p.ny * (isCornerOrSide ? 3.2 : 2.1);
        if (!allowBloom) {
          // Deep flank: foliage only, so no flower heads float beside the content.
        } else if (isBud) {
          pushOrn(
            `<ellipse cx="0" cy="0" rx="2.5" ry="1.5" transform="translate(${fmt(bx)},${fmt(by)}) rotate(${fmt(outAng + tilt)})" ` +
              `fill="#ff96bf" stroke="#b9567d" stroke-width="0.4"/>`
          );
        } else {
          const fScale = sizeRand * 0.92;
          const rot = outAng + idxSeed * 31;
          const petals = [0, 72, 144, 216, 288]
            .map(
              (deg) =>
                `<ellipse cx="3.2" cy="0" rx="2.6" ry="1.8" transform="rotate(${deg})" fill="${
                  idxSeed % 3 === 0 ? "#ffe0ec" : "#ffb5cf"
                }" stroke="rgba(255,255,255,0.58)" stroke-width="0.35"/>`
            )
            .join("");
          pushOrn(
            `<g transform="translate(${fmt(bx)},${fmt(by)}) rotate(${fmt(rot)}) scale(${fmt(fScale)})">` +
              petals +
              `<circle cx="0" cy="0" r="1.35" fill="#fff099" stroke="#e68a5c" stroke-width="0.4"/>` +
              `</g>`
          );
        }
      } else if (season === "bordeaux") {
        // Blood / noir: baroque, not cartoon. A glassy ruby drop that catches
        // one specular highlight (instead of a flat shape with a hard outline
        // all the way round) and, on the free edges, a layered gothic rosette
        // with a dark outer petal ring and a small gold-cored gem.
        const skipDrip = (openBottom && p.y >= H - 3) || (topFlush && p.zone === "top");
        if (!skipDrip) {
          if (!bordeauxDefsPushed) {
            bordeauxDefsPushed = true;
            pushOrn(
              `<defs>` +
                `<radialGradient id="bdrop${uid}" cx="34%" cy="26%" r="82%">` +
                `<stop offset="0%" stop-color="#d2385c"/>` +
                `<stop offset="38%" stop-color="#8d0f2b"/>` +
                `<stop offset="74%" stop-color="#4a0413"/>` +
                `<stop offset="100%" stop-color="#22010a"/>` +
                `</radialGradient>` +
                `<radialGradient id="bpetal${uid}" cx="42%" cy="34%" r="76%">` +
                `<stop offset="0%" stop-color="#8f1030"/>` +
                `<stop offset="62%" stop-color="#4c0415"/>` +
                `<stop offset="100%" stop-color="#1d0108"/>` +
                `</radialGradient>` +
                `</defs>`
            );
          }
          if (pick === 0 && isCornerOrSide && seededNoise(idxSeed, 85) > 0.5) {
            // Gothic rosette: two offset petal rings, thin ink seams, gold core.
            const bScale = sizeRand * 0.82;
            const petals = (r: number, rx: number, ry: number, rot: number, fill: string, stroke: string) =>
              [0, 60, 120, 180, 240, 300]
                .map(
                  (deg) =>
                    `<ellipse cx="${fmt(r)}" cy="0" rx="${fmt(rx)}" ry="${fmt(ry)}" transform="rotate(${fmt(
                      deg + rot
                    )})" fill="${fill}" stroke="${stroke}" stroke-width="0.3"/>`
                )
                .join("");
            pushOrn(
              `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng)}) scale(${fmt(bScale)})">` +
                petals(1.15, 1.45, 0.78, 30, "#2c0209", "rgba(122,14,36,0.9)") +
                petals(0.85, 1.35, 0.7, 0, `url(#bpetal${uid})`, "rgba(196,44,74,0.5)") +
                `<circle cx="0" cy="0" r="0.95" fill="#6d0a1f" stroke="rgba(232,176,122,0.62)" stroke-width="0.3"/>` +
                `<circle cx="-0.25" cy="-0.3" r="0.3" fill="rgba(255,226,206,0.78)"/>` +
                `</g>`
            );
          } else {
            // Glassy drop: narrow neck, heavy bulb, one rim light on the
            // shadow side and a tiny caustic inside.
            const dripLen = (4.4 + seededNoise(idxSeed, 87) * 7.6) * (onFreeEdge ? 1.0 : 0.7);
            const neckW = 0.52 + seededNoise(idxSeed, 89) * 0.3;
            const tipR = 1.55 + seededNoise(idxSeed, 91) * 0.95;
            pushOrn(
              `<g transform="translate(${fmt(ox)},${fmt(oy)})">` +
                `<path d="M ${fmt(-neckW * 1.25)},0 C ${fmt(-neckW * 0.4)},${fmt(dripLen * 0.44)} ${fmt(
                  -tipR * 1.0
                )},${fmt(dripLen - tipR * 0.78)} ${fmt(-tipR * 0.94)},${fmt(dripLen)} ` +
                `A ${fmt(tipR * 0.94)} ${fmt(tipR * 0.94)} 0 1 0 ${fmt(tipR * 0.94)},${fmt(dripLen)} ` +
                `C ${fmt(tipR * 1.0)},${fmt(dripLen - tipR * 0.78)} ${fmt(neckW * 0.4)},${fmt(
                  dripLen * 0.44
                )} ${fmt(neckW * 1.25)},0 Z" ` +
                `fill="url(#bdrop${uid})"/>` +
                // rim light only along the right half, so it reads as a liquid
                // volume rather than a sticker with an outline
                `<path d="M ${fmt(tipR * 0.94)},${fmt(dripLen)} A ${fmt(tipR * 0.94)} ${fmt(
                  tipR * 0.94
                )} 0 0 1 ${fmt(tipR * 0.94)},${fmt(dripLen)} " fill="none"/>` +
                `<path d="M ${fmt(neckW * 1.1)},${fmt(0.6)} C ${fmt(tipR * 0.86)},${fmt(
                  dripLen * 0.55
                )} ${fmt(tipR * 0.9)},${fmt(dripLen - tipR * 0.9)} ${fmt(tipR * 0.55)},${fmt(
                  dripLen + tipR * 0.62
                )}" fill="none" stroke="rgba(236,74,108,0.5)" stroke-width="0.38" stroke-linecap="round"/>` +
                `<ellipse cx="${fmt(-tipR * 0.3)}" cy="${fmt(dripLen + tipR * 0.02)}" rx="${fmt(
                  tipR * 0.2
                )}" ry="${fmt(tipR * 0.3)}" fill="rgba(255,224,230,0.6)"/>` +
                `</g>`
            );
          }
        }
      } else if (
        season === "marble" ||
        season === "venom" ||
        season === "gilded" ||
        season === "eclipse" ||
        season === "helios" ||
        season === "wave" ||
        season === "minecraft" ||
        season === "rdr"
      ) {
        if (season === "marble") {
          // Sculpted Carrara white marble 3-lobed ivy leaf with subtle grey &
          // muted-gold marble veining and chiselled stone edge.
          const mScale = sizeRand * 1.04;
          const fill = leafShades[idxSeed % leafShades.length];
          pushOrn(
            `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng + tilt)}) scale(${fmt(mScale)})">` +
              `<path d="M0,0 C1.4,-2.6 3.8,-4.5 5.8,-3.0 C5.3,-1.3 7.2,-1.6 9.4,0 C7.2,1.6 5.3,1.3 5.8,3.0 C3.8,4.5 1.4,2.6 0,0 Z" ` +
              `fill="${fill}" stroke="#7e8692" stroke-width="0.52"/>` +
              `<path d="M0.5,0 L7.6,0 M2.6,0 L4.7,-2.1 M2.6,0 L4.7,2.1" stroke="#8a92a0" stroke-width="0.42" fill="none" stroke-linecap="round"/>` +
              `<path d="M1.8,-0.8 Q3.8,-1.8 5.4,-0.5 M3.4,1.2 Q4.8,1.9 6.5,0.6" stroke="rgba(186,154,88,0.48)" stroke-width="0.34" fill="none" stroke-linecap="round"/>` +
              `</g>`
          );
          if (pick === 0 && seededNoise(idxSeed, 67) > 0.45) {
            pushOrn(
              `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng - tilt * 0.72)}) scale(${fmt(mScale * 0.66)})">` +
                `<path d="M0,0 C1.3,-2.3 3.4,-3.8 5.2,-2.5 C4.8,-1.1 6.4,-1.3 8.2,0 C6.4,1.3 4.8,1.1 5.2,2.5 C3.4,3.8 1.3,2.3 0,0 Z" ` +
                `fill="#f9f7f2" stroke="#8a929e" stroke-width="0.44"/>` +
                `</g>`
            );
          }
        } else if (season === "venom") {
          // Spider-Man filmindeki gibi yüzeye yapışık, sümüksü siyah simbiyot ağı:
          // Dışarı fırlayan dikenler yerine kenara sıvanıp içeriye (-p.nx) ve yanlara
          // doğru sızan, birbirine bağlanan organik siyah simbiyot ağları/damarları.
          const spanOff = swingSign * (12 + seededNoise(idxSeed, 71) * 16);
          const bp = samplePerimeter(clamp(localD + spanOff, spanStart, spanStart + spanLen), W, H, c, m);
          const inDepth = 3.2 + seededNoise(idxSeed, 73) * 6.2;
          const midX = (p.x + bp.x) * 0.5 - p.nx * inDepth;
          const midY = (p.y + bp.y) * 0.5 - p.ny * inDepth;
          const webW = 1.3 + seededNoise(idxSeed, 75) * 1.1;
          pushOrn(
            `<g>` +
              // Ana yapışık simbiyot köprüsü (içe doğru yaylanan ağ)
              `<path d="M ${fmt(p.x)},${fmt(p.y)} Q ${fmt(midX)},${fmt(midY)} ${fmt(bp.x)},${fmt(bp.y)}" ` +
              `fill="none" stroke="#030405" stroke-width="${fmt(webW + 0.8)}" stroke-linecap="round"/>` +
              `<path d="M ${fmt(p.x)},${fmt(p.y)} Q ${fmt(midX)},${fmt(midY)} ${fmt(bp.x)},${fmt(bp.y)}" ` +
              `fill="none" stroke="rgba(232,240,246,0.52)" stroke-width="0.38" stroke-linecap="round"/>` +
              `</g>`
          );
          // Yüzeye yapışan ikinci ince çapraz simbiyot lifi (webbing) + kesişim düğümü
          if (seededNoise(idxSeed, 77) > 0.35) {
            const subBp = samplePerimeter(clamp(localD - spanOff * 0.65, spanStart, spanStart + spanLen), W, H, c, m);
            const subMidX = (midX + subBp.x) * 0.5 - p.nx * 1.8;
            const subMidY = (midY + subBp.y) * 0.5 - p.ny * 1.8;
            pushOrn(
              `<path d="M ${fmt(midX)},${fmt(midY)} Q ${fmt(subMidX)},${fmt(subMidY)} ${fmt(subBp.x)},${fmt(subBp.y)}" ` +
                `fill="none" stroke="#050608" stroke-width="0.95" stroke-linecap="round"/>` +
                `<path d="M ${fmt(midX)},${fmt(midY)} Q ${fmt(subMidX)},${fmt(subMidY)} ${fmt(subBp.x)},${fmt(subBp.y)}" ` +
                `fill="none" stroke="rgba(225,235,242,0.38)" stroke-width="0.28" stroke-linecap="round"/>` +
                `<circle cx="${fmt(midX)}" cy="${fmt(midY)}" r="1.45" fill="#030406" stroke="rgba(232,240,248,0.48)" stroke-width="0.35"/>` +
                `<circle cx="${fmt(midX - 0.4)}" cy="${fmt(midY - 0.4)}" r="0.38" fill="rgba(255,255,255,0.72)"/>`
            );
          }
          // Kenara yapışık ıslak zift kabarcığı
          if (pick === 0 && seededNoise(idxSeed, 79) > 0.48) {
            pushOrn(
              `<ellipse cx="${fmt(p.x - p.nx * 0.8)}" cy="${fmt(p.y - p.ny * 0.8)}" rx="2.1" ry="1.25" transform="rotate(${fmt(outAng + 90)} ${fmt(p.x - p.nx * 0.8)} ${fmt(p.y - p.ny * 0.8)})" fill="#030406" stroke="rgba(220,234,244,0.42)" stroke-width="0.35"/>`
            );
          }
        } else if (season === "eclipse") {
          // Siyah Tutulma: Ay fazları (hilal & tam tutulma), elmas yüzük parıltısı ve ince takımyıldızı ağı.
          if (pick === 0 && seededNoise(idxSeed, 71) > 0.34) {
            const er = 2.8 + seededNoise(idxSeed, 73) * 1.6;
            const ex = ox + p.nx * 2.1;
            const ey = oy + p.ny * 2.1;
            const isCrescent = seededNoise(idxSeed, 74) > 0.52;
            if (isCrescent) {
              // Zarif gümüş hilal + ince dış hale
              pushOrn(
                `<g transform="translate(${fmt(ex)},${fmt(ey)}) rotate(${fmt(outAng + 35)})">` +
                  `<circle cx="0" cy="0" r="${fmt(er * 1.35)}" fill="none" stroke="rgba(205,222,248,0.22)" stroke-width="0.55"/>` +
                  `<path d="M0,${fmt(-er)} A${fmt(er)},${fmt(er)} 0 1,1 0,${fmt(er)} A${fmt(er * 0.72)},${fmt(er * 0.72)} 0 1,0 0,${fmt(-er)} Z" ` +
                  `fill="#e8f0fc" stroke="#040508" stroke-width="0.3"/>` +
                  `</g>`
              );
            } else {
              // Tam tutulma: çift korona + elmas yüzük parıltısı
              pushOrn(
                `<g transform="translate(${fmt(ex)},${fmt(ey)})">` +
                  `<circle cx="0" cy="0" r="${fmt(er * 1.65)}" fill="none" stroke="rgba(185,210,245,0.18)" stroke-width="0.9"/>` +
                  `<circle cx="0" cy="0" r="${fmt(er * 1.28)}" fill="none" stroke="rgba(220,235,255,0.36)" stroke-width="0.55"/>` +
                  `<circle cx="0" cy="0" r="${fmt(er)}" fill="#020305" stroke="rgba(244,248,255,0.95)" stroke-width="0.7"/>` +
                  `<path d="M${fmt(er * 0.72)},${fmt(-er * 0.72 - 1.6)} L${fmt(er * 0.72)},${fmt(-er * 0.72 + 1.6)} M${fmt(er * 0.72 - 1.6)},${fmt(-er * 0.72)} L${fmt(er * 0.72 + 1.6)},${fmt(-er * 0.72)}" stroke="#ffffff" stroke-width="0.55" stroke-linecap="round"/>` +
                  `<circle cx="${fmt(er * 0.72)}" cy="${fmt(-er * 0.72)}" r="0.7" fill="#ffffff"/>` +
                  `</g>`
              );
            }
          } else {
            const sr = 2.0 + seededNoise(idxSeed, 77) * 1.9;
            const sx = ox + p.nx * 2.3;
            const sy = oy + p.ny * 2.3;
            pushOrn(
              `<path d="M0,${fmt(-sr)} Q0,0 ${fmt(sr)},0 Q0,0 0,${fmt(sr)} Q0,0 ${fmt(-sr)},0 Q0,0 0,${fmt(-sr)} Z" ` +
                `transform="translate(${fmt(sx)},${fmt(sy)})" fill="#f0f5ff" opacity="0.94"/>`
            );
            if (seededNoise(idxSeed, 79) > 0.38) {
              const bp = samplePerimeter(
                clamp(localD + swingSign * (13 + seededNoise(idxSeed, 81) * 8), spanStart, spanStart + spanLen),
                W,
                H,
                c,
                m
              );
              const bx = bp.x + bp.nx * 1.8;
              const by = bp.y + bp.ny * 1.8;
              pushOrn(
                `<line x1="${fmt(sx)}" y1="${fmt(sy)}" x2="${fmt(bx)}" y2="${fmt(by)}" stroke="rgba(210,226,248,0.38)" stroke-width="0.42" stroke-dasharray="1.4 1.4"/>` +
                  `<circle cx="${fmt(bx)}" cy="${fmt(by)}" r="0.85" fill="#e4eeff" opacity="0.9"/>`
              );
            }
          }
        } else if (season === "helios") {
          // İmparator Tacı / Altın Defne Tacı ve Kutsal Hale (diken yok):
          // Antik Roma/Yunan defne yaprakları ve kavisli altın taç kemerleri.
          const cScale = sizeRand * 0.92;
          if (pick === 0 && seededNoise(idxSeed, 71) > 0.45) {
            // Kavisli İmparator Tacı kemeri + ortada yakut/altın mücevher
            pushOrn(
              `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng + 90)}) scale(${fmt(cScale)})">` +
                `<path d="M-5.2,0 Q-2.6,-4.2 0,-4.8 Q2.6,-4.2 5.2,0" fill="none" stroke="#f5b935" stroke-width="1.35" stroke-linecap="round"/>` +
                `<path d="M-4.6,0 Q-2.3,-3.5 0,-4.0 Q2.3,-3.5 4.6,0" fill="none" stroke="#fff4c4" stroke-width="0.45" stroke-linecap="round"/>` +
                `<circle cx="0" cy="-4.8" r="1.25" fill="#ffd966" stroke="#8a5608" stroke-width="0.38"/>` +
                `<circle cx="-0.3" cy="-5.1" r="0.35" fill="#ffffff"/>` +
                `</g>`
            );
          } else {
            // Çift yönlü zarif altın defne yaprağı (Emperor Laurel)
            const leafDir = swingSign * (32 + seededNoise(idxSeed, 73) * 18);
            pushOrn(
              `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng + leafDir)}) scale(${fmt(cScale)})">` +
                `<path d="M0,0 C1.6,-2.2 4.6,-2.3 6.8,0 C4.6,2.3 1.6,2.2 0,0 Z" fill="#e6a928" stroke="#825008" stroke-width="0.4"/>` +
                `<path d="M0.8,0 L5.4,0" stroke="#fff3c4" stroke-width="0.42" stroke-linecap="round"/>` +
                `</g>`
            );
          }
        } else if (season === "wave") {
          // Büyük Dalga (2. SS Hokusai dalgası estetiği):
          // Kıvrılan Prusya mavisi dalga tepesi + beyaz köpük kıvrımları.
          const wScale = sizeRand * 0.92;
          pushOrn(
            `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng + tilt * 0.55)}) scale(${fmt(wScale)})">` +
              `<path d="M-2.5,0 C-1.5,-3.8 3.2,-5.4 6.4,-3.2 C8.2,-1.9 7.8,0.4 5.8,0.8 C6.8,-0.8 5.2,-2.2 3.2,-1.6 C1.6,-1.1 0.8,0.2 0,0 Z" ` +
              `fill="#1c4e80" stroke="#e8f4fc" stroke-width="0.48" stroke-linejoin="round"/>` +
              `<path d="M3.8,-3.5 C5.4,-3.8 6.8,-2.8 6.6,-1.4" fill="none" stroke="#ffffff" stroke-width="0.72" stroke-linecap="round"/>` +
              `</g>`
          );
        } else if (season === "minecraft") {
          // Minecraft: Asılı sıcak fenerler + çevresinde ışık halesi ve piksel yosun/kıvılcım
          const mScale = sizeRand * 0.95;
          if (pick === 0 || seededNoise(idxSeed, 61) > 0.62) {
            const gid = `mcGlow${uid}-${idxSeed}`;
            pushOrn(
              `<g class="mc-lantern" data-x="${fmt(ox)}" data-y="${fmt(oy)}" transform="translate(${fmt(ox)},${fmt(oy)})">` +
                `<g class="mc-lantern-swing"><g transform="scale(${fmt(mScale)})">` +
                `<defs><radialGradient id="${gid}" cx="50%" cy="50%" r="50%">` +
                  `<stop offset="0%" stop-color="#ffe785" stop-opacity="0.72"/>` +
                  `<stop offset="45%" stop-color="#ff9d2e" stop-opacity="0.28"/>` +
                  `<stop offset="100%" stop-color="#ff9d2e" stop-opacity="0"/>` +
                `</radialGradient></defs>` +
                `<circle cx="0" cy="4.5" r="13.5" fill="url(#${gid})"/>` +
                `<rect x="-0.6" y="-2.2" width="1.2" height="2.4" fill="#3b4352"/>` +
                `<rect x="-2.5" y="0" width="5" height="1.4" fill="#2c323f"/>` +
                `<rect x="-3.4" y="1.4" width="6.8" height="6.8" fill="#343b4a" stroke="#181c24" stroke-width="0.45"/>` +
                `<rect x="-2.3" y="2.4" width="4.6" height="4.8" fill="#d9721e"/>` +
                `<rect x="-1.6" y="3.0" width="3.2" height="3.6" fill="#ffba3b"/>` +
                `<rect x="-0.9" y="3.7" width="1.8" height="2.2" fill="#fff8b0"/>` +
                `<rect x="-3.4" y="8.2" width="6.8" height="1.2" fill="#232833"/>` +
                `</g></g></g>`
            );
          } else {
            // Piksel yosun yaprağı & minik ışık zerreciği
            pushOrn(
              `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng + tilt * 0.4)}) scale(${fmt(mScale)})">` +
                `<rect x="0" y="-2" width="4" height="4" fill="#469e3d" stroke="#1e4d1b" stroke-width="0.45"/>` +
                `<rect x="2.4" y="-3.2" width="3.2" height="3.2" fill="#63bf54"/>` +
                `<rect x="5" y="0.6" width="1.5" height="1.5" fill="#ffe680" opacity="0.85"/>` +
                `</g>`
            );
          }
        } else if (season === "rdr") {
          // RDR Vahşi Batı: Kuru çöl otları ve krem rengi kuru çalı (tumbleweed) demetleri
          const rScale = sizeRand * 0.96;
          if (pick === 0 && seededNoise(idxSeed, 61) > 0.5) {
            pushOrn(
              `<g transform="translate(${fmt(ox)},${fmt(oy)}) scale(${fmt(rScale)})">` +
                `<circle cx="0" cy="0" r="4.6" fill="rgba(232,213,181,0.18)" stroke="#d9c098" stroke-width="0.55"/>` +
                `<path d="M-3.5,-1.2 Q0,-3.8 3.6,-1.0 M-3.8,1.2 Q0,3.8 3.4,1.2 M-1.5,-3.6 Q2.2,0 -1.2,3.6 M1.6,-3.6 Q-2.2,0 1.4,3.6" fill="none" stroke="#efe0c6" stroke-width="0.6" stroke-linecap="round"/>` +
                `</g>`
            );
          } else {
            pushOrn(
              `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng + tilt)}) scale(${fmt(rScale)})">` +
                `<path d="M0,0 Q3.5,-2.5 7.5,-1.2 M0,0 Q4.2,0.5 8.2,1.6 M0,0 Q2.8,2.6 6.2,3.5" fill="none" stroke="#e3cba6" stroke-width="0.85" stroke-linecap="round"/>` +
                `<circle cx="7.4" cy="-1.2" r="0.65" fill="#f5e6cc"/>` +
                `</g>`
            );
          }
        } else {
          // Altın Sarmaşık (Gilded): lüks kıvrımlı 3-loblu altın sarmaşık yaprakları,
          // ince damarlar, antik Yunan rozetleri ve altın inci salkımları.
          const gScale = sizeRand * 1.02;
          const gFill = leafShades[idxSeed % leafShades.length];
          if (pick === 0 && seededNoise(idxSeed, 73) > 0.56) {
            // Antik altın rozet + inci merkezi
            const petals = [0, 60, 120, 180, 240, 300]
              .map((deg) => `<ellipse cx="2.3" cy="0" rx="1.85" ry="0.95" transform="rotate(${deg})" fill="#f0c44e" stroke="#7d540c" stroke-width="0.32"/>`)
              .join("");
            pushOrn(
              `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng + tilt)}) scale(${fmt(ornScale * 0.92)})">` +
                petals +
                `<circle cx="0" cy="0" r="1.0" fill="#fff8dc" stroke="#8a5a12" stroke-width="0.3"/>` +
                `</g>`
            );
          } else {
            // Zarif oyulmuş altın sarmaşık yaprağı
            pushOrn(
              `<g transform="translate(${fmt(ox)},${fmt(oy)}) rotate(${fmt(outAng + tilt)}) scale(${fmt(gScale)})">` +
                `<path d="M0,0 C1.4,-2.5 3.6,-4.2 5.6,-2.8 C5.1,-1.2 7.0,-1.4 9.0,0 C7.0,1.4 5.1,1.2 5.6,2.8 C3.6,4.2 1.4,2.5 0,0 Z" ` +
                `fill="${gFill}" stroke="#754c08" stroke-width="0.48"/>` +
                `<path d="M0.6,0 L7.2,0 M2.5,0 L4.5,-1.9 M2.5,0 L4.5,1.9" stroke="#fff4c8" stroke-width="0.42" fill="none" stroke-linecap="round" opacity="0.82"/>` +
                `</g>`
            );
            // İkinci küçük altın yaprak veya altın üzüm tanesi
            if (seededNoise(idxSeed, 75) > 0.45) {
              pushOrn(
                `<circle cx="${fmt(ox + p.nx * 2.5 + p.tx * swingSign * 2)}" cy="${fmt(oy + p.ny * 2.5 + p.ty * swingSign * 2)}" r="1.2" fill="#ffe699" stroke="#8a5a12" stroke-width="0.35"/>`
              );
            }
          }
        }
      }
    }

    // Irregular organic breathing room between clusters (so flowers/leaves don't look stamped!).
    const baseGap = season === "blossom" ? 24 : 20;
    const randomGap = seededNoise(clusterIdx, 61) * (season === "blossom" ? 30 : 24);
    cursorD += clusterSize * 8 + baseGap + randomGap;
    clusterIdx++;
  }

  // Foliage pass: a stem carrying only bloom clusters still reads as wire.
  // Small paired leaves grow along the WHOLE vine (notch and dock alike so both
  // surfaces look equally cared for), and every season gets its own small stem
  // detail: dew for rain, berries for autumn, closed buds for blossom.
  {
    const leafStep = season === "blossom" ? 19 : 17;
    const leafCount = Math.max(3, Math.round(spanLen / leafStep));
    for (let li = 0; li < leafCount; li++) {
      const t = (li + 0.2 + seededNoise(li, 601) * 0.6) / leafCount;
      // The stem thins out at the ends, so the foliage must thin out with it:
      // a full leaf row over a dissolving stem reads as a hard cut.
      const leafDensity = growthProfile ? growthProfile(t) : 1;
      if (leafDensity < 0.24) continue;
      ornT = t;
      const p = samplePerimeter(spanStart + t * spanLen, W, H, c, m);
      if (seededNoise(li, 603) > 0.78) continue; // a few gaps keep it organic
      // Sparse ends: leaves themselves shrink and thin out, not just disappear.
      if (seededNoise(li, 627) > 0.28 + leafDensity * 0.95) continue;

      const outAng = (Math.atan2(p.ny, p.nx) * 180) / Math.PI;
      const side = seededNoise(li, 605) > 0.5 ? 1 : -1;
      const off = 1.1 + seededNoise(li, 609) * 1.7;
      const x = p.x + p.nx * off;
      const y = p.y + p.ny * off;
      const shade = leafShades[li % leafShades.length];
      const sc = (0.66 + seededNoise(li, 607) * 0.5) * (0.55 + 0.45 * leafDensity);

      if (season === "bordeaux") {
        // Zarif yakut damlacıkları ve koyu altın barok noktalar.
        if (seededNoise(li, 613) > 0.42) {
          const r = sc * 1.05 + 0.35;
          pushOrn(
            `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(r)}" fill="#4a0410" stroke="rgba(218,55,85,0.55)" stroke-width="0.36"/>` +
              `<circle cx="${fmt(x - r * 0.28)}" cy="${fmt(y - r * 0.28)}" r="${fmt(r * 0.25)}" fill="rgba(255,205,215,0.65)"/>`
          );
        }
        continue;
      }

      if (season === "eclipse") {
        if (seededNoise(li, 613) > 0.48) {
          pushOrn(
            `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(0.75 * sc + 0.3)}" fill="#e8eef7" opacity="0.72"/>`
          );
        }
        continue;
      }

      if (season === "helios") {
        if (seededNoise(li, 613) > 0.44) {
          pushOrn(
            `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(0.85 * sc + 0.35)}" fill="#ffe89c" stroke="#c98512" stroke-width="0.3"/>`
          );
        }
        continue;
      }

      if (season === "wave") {
        if (seededNoise(li, 613) > 0.45) {
          pushOrn(
            `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(0.9 * sc + 0.3)}" fill="#eef7ff" stroke="#2d6ea8" stroke-width="0.32" opacity="0.88"/>`
          );
        }
        continue;
      }

      if (season === "marble") {
        // Smaller sculpted Carrara marble ivy leaves along the vine.
        if (seededNoise(li, 613) > 0.34) {
          pushOrn(
            `<g transform="translate(${fmt(x)},${fmt(y)}) rotate(${fmt(outAng + side * (42 + seededNoise(li, 611) * 24))}) scale(${fmt(sc * 0.78)})">` +
              `<path d="M0,0 C1.2,-2.2 3.2,-3.6 4.9,-2.4 C4.5,-1.0 6.2,-1.2 7.8,0 C6.2,1.2 4.5,1.0 4.9,2.4 C3.2,3.6 1.2,2.2 0,0 Z" ` +
              `fill="${shade}" stroke="#7e8692" stroke-width="0.45"/>` +
              `<path d="M0.5,0 L6.3,0" stroke="#8a92a0" stroke-width="0.36" stroke-linecap="round"/>` +
              `</g>`
          );
        }
        continue;
      }

      if (season === "venom") {
        // Yapışık simbiyot damarları: yüzeye (-p.nx) ve yanlara doğru sıvanan ince ağ lifleri.
        if (seededNoise(li, 613) > 0.35) {
          const span = 5.5 + seededNoise(li, 617) * 6.5;
          const depth = 2.0 + seededNoise(li, 619) * 3.2;
          const ex = p.x + p.tx * side * span;
          const ey = p.y + p.ty * side * span;
          const mx = (p.x + ex) * 0.5 - p.nx * depth;
          const my = (p.y + ey) * 0.5 - p.ny * depth;
          const d = `M ${fmt(p.x)},${fmt(p.y)} Q ${fmt(mx)},${fmt(my)} ${fmt(ex)},${fmt(ey)}`;
          pushOrn(
            `<path d="${d}" fill="none" stroke="#040507" stroke-width="${fmt(1.1 * sc + 0.45)}" stroke-linecap="round"/>` +
              `<path d="${d}" fill="none" stroke="rgba(225,236,244,0.42)" stroke-width="0.3" stroke-linecap="round"/>`
          );
        }
        continue;
      }

      if (season === "gilded") {
        // Greek gold: studs and small rosettes along the stem, no leaves.
        if (seededNoise(li, 613) > 0.42) {
          pushOrn(
            `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(0.95 * sc + 0.45)}" fill="#f6d98a" stroke="#7d540c" stroke-width="0.35"/>` +
              `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(0.35 * sc + 0.2)}" fill="#fffbe6"/>`
          );
        } else if (seededNoise(li, 619) > 0.5) {
          // A little rosette of gold petals, like a coin boss.
          const petals = [0, 60, 120, 180, 240, 300]
            .map((deg) => `<ellipse cx="1.5" cy="0" rx="1.15" ry="0.62" transform="rotate(${deg})" fill="#e8b83e" stroke="#7d540c" stroke-width="0.25"/>`)
            .join("");
          pushOrn(
            `<g transform="translate(${fmt(x)},${fmt(y)}) scale(${fmt(sc * 0.95)})">` +
              petals +
              `<circle cx="0" cy="0" r="0.6" fill="#fff6cf"/>` +
              `</g>`
          );
        }
        continue;
      }

      // A leaf with a lighter midrib reads as a leaf even at 1:1 zoom.
      pushOrn(
        `<g transform="translate(${fmt(x)},${fmt(y)}) rotate(${fmt(outAng + side * (46 + seededNoise(li, 611) * 26))}) scale(${fmt(sc)})">` +
          `<path d="M0,0 C1.9,-2.1 4.9,-1.9 6.6,0 C4.9,1.9 1.9,2.1 0,0 Z" fill="${shade}" stroke="${leafEdge}" stroke-width="0.42"/>` +
          `<path d="M0.7,0 L5.6,0" stroke="${leafVein}" stroke-width="0.4" stroke-linecap="round"/>` +
          `<path d="M0.9,-0.9 L3.4,-1.5 M0.9,0.9 L3.4,1.5" stroke="${leafVein}" stroke-width="0.26" stroke-linecap="round" opacity="0.6"/>` +
          `</g>`
      );

      // A second, smaller leaf tucked behind: real sprigs are never one leaf.
      if (seededNoise(li, 613) > 0.42) {
        pushOrn(
          `<g transform="translate(${fmt(x)},${fmt(y)}) rotate(${fmt(outAng - side * (30 + seededNoise(li, 617) * 22))}) scale(${fmt(sc * 0.66)})">` +
            `<path d="M0,0 C1.7,-1.9 4.4,-1.7 6,0 C4.4,1.7 1.7,1.9 0,0 Z" fill="${leafShades[(li + 2) % leafShades.length]}" stroke="${leafEdge}" stroke-width="0.3" opacity="0.95"/>` +
            `</g>`
        );
      }

      // Season-specific detail sitting on the leaf/stem.
      if (season === "rain" && seededNoise(li, 619) > 0.5) {
        pushOrn(
          `<circle cx="${fmt(x + p.nx * 1.6)}" cy="${fmt(y + p.ny * 1.6)}" r="${fmt(0.85 + seededNoise(li, 621) * 0.5)}" fill="rgba(214,242,255,0.9)" stroke="rgba(255,255,255,0.85)" stroke-width="0.3"/>`
        );
      } else if (season === "leaves" && seededNoise(li, 623) > 0.62) {
        pushOrn(
          `<circle cx="${fmt(x + p.nx * 1.4)}" cy="${fmt(y + p.ny * 1.4)}" r="1.05" fill="#c4381f" stroke="#ffb08a" stroke-width="0.32"/>`
        );
      } else if (season === "blossom" && seededNoise(li, 625) > 0.58) {
        pushOrn(
          `<ellipse rx="1.7" ry="1.05" transform="translate(${fmt(x + p.nx * 1.8)},${fmt(y + p.ny * 1.8)}) rotate(${fmt(outAng + side * 24)})" fill="#ff9fc5" stroke="#a94f72" stroke-width="0.3"/>`
        );
      }
    }
  }

  // Rain gets a "wet glass" sheen along the free edge, under the vine: a soft
  // blue halo plus a thin bright water line that fades toward the bezel.
  let wetRim = "";
  if (season === "rain") {
    const wetId = `kiroWetRim-${uid}`;
    const wetBlur = `kiroWetBlur-${uid}`;
    // The notch sheen follows the vine span (and its fade), so the wet edge
    // never draws a green frame up both flanks either.
    const [wetStart, wetLen] = isNotch ? [spanStart, spanLen] : contourSpan(W, H, c, m);
    const wetCount = Math.max(40, Math.round(wetLen / 3));
    const wetPts: string[] = [];
    for (let i = 0; i <= wetCount; i++) {
      const p = samplePerimeter(wetStart + (i / wetCount) * wetLen, W, H, c, m);
      wetPts.push(`${fmt(p.x)},${fmt(p.y)}`);
    }
    const wetChunk = Math.max(4, Math.round(wetCount / 26));
    const wetChunks: string[] = [];
    for (let from = 0; from < wetPts.length - 1; from += wetChunk) {
      const to = Math.min(wetPts.length - 1, from + wetChunk);
      const op = isNotch ? fadeAt((from + to) / (2 * wetPts.length)) : 1;
      if (op <= 0.02) continue;
      const d = `M ${wetPts.slice(from, to + 1).join(" L ")}`;
      wetChunks.push(
        `<g opacity="${op.toFixed(3)}">` +
          `<path d="${d}" fill="none" stroke="url(#${wetId})" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round" filter="url(#${wetBlur})"/>` +
          `<path d="${d}" fill="none" stroke="url(#${wetId})" stroke-width="0.85" stroke-linejoin="round" stroke-linecap="round" opacity="0.6"/>` +
          `</g>`
      );
    }
    const wetGrad = topFlush
      ? `<linearGradient id="${wetId}" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0%" stop-color="#cdeeff" stop-opacity="0"/>` +
        `<stop offset="58%" stop-color="#bfe7ff" stop-opacity="0.2"/>` +
        `<stop offset="100%" stop-color="#eaf8ff" stop-opacity="0.55"/>` +
        `</linearGradient>`
      : `<linearGradient id="${wetId}" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0%" stop-color="#eaf8ff" stop-opacity="0.5"/>` +
        `<stop offset="42%" stop-color="#bfe7ff" stop-opacity="0.18"/>` +
        `<stop offset="100%" stop-color="#cdeeff" stop-opacity="0"/>` +
        `</linearGradient>`;
    wetRim =
      `<defs>${wetGrad}` +
      `<filter id="${wetBlur}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.9"/></filter>` +
      `</defs>` +
      wetChunks.join("");
  }

  // The stems and ornaments already carry their own opacity ramp along the vine
  // (see `fadeAt`), so no extra mask is needed here: a group-level mask would
  // slice across the flanks of a tall panel.
  return `<g class="season-perim-vine">${wetRim}${stemsSvg}${ornaments.join("")}</g>`;
}

/**
 * Icicles hanging from the ridge, generated as small CLUSTERS (2-3 neighbours a
 * few pixels apart) separated by long bare stretches. An even row of identical
 * teeth reads as a comb, which is exactly what this avoids. Lengths follow a
 * three-step hierarchy: one hero icicle per cluster, medium siblings, tiny tips.
 */
function buildIcicles(W: number, H: number, c: CornerRadii, ridgeEdge: "top" | "bottom"): IcicleSpec[] {
  if (W < 95) return [];
  const yAnchor = ridgeEdge === "bottom" ? H - 1.6 : 0.2;
  const shoulderStart = Math.max(14, Math.max(c.tl, c.tr) * 0.95);
  const usableW = W - 2 * shoulderStart;
  if (usableW < 30) return [];

  const maxLen = ridgeEdge === "bottom" ? 14 : 17;
  // A short pill needs more clusters than a wide dock ridge, otherwise only two
  // lonely groups appear and the crest looks unfinished.
  const clusterCount = clamp(Math.round(usableW / (ridgeEdge === "bottom" ? 62 : 118)), 2, 8);
  const specs: IcicleSpec[] = [];
  let id = 0;

  for (let ci = 0; ci < clusterCount; ci++) {
    // Cluster centres wander off the even grid so nothing lines up.
    const cu = (ci + 0.22 + seededNoise(ci, 307) * 0.56) / clusterCount;
    const cx = shoulderStart + cu * usableW;
    const size = 1 + Math.floor(seededNoise(ci, 311) * 3);
    const spread = 5.5 + seededNoise(ci, 313) * 6.5;

    for (let k = 0; k < size; k++) {
      const x = clamp(cx + (k - (size - 1) / 2) * spread, shoulderStart + 2, shoulderStart + usableW - 2);
      const rank = seededNoise(id, 317);
      const h =
        rank > 0.74
          ? maxLen * (0.82 + seededNoise(id, 331) * 0.22)
          : rank > 0.42
            ? maxLen * (0.4 + seededNoise(id, 337) * 0.26)
            : maxLen * (0.14 + seededNoise(id, 347) * 0.16);
      specs.push({
        id,
        x,
        y: yAnchor,
        w: 2.8 + seededNoise(id, 349) * 3.4,
        h: clamp(h, 2.6, maxLen),
        phase: seededNoise(id, 353) * Math.PI * 2,
      });
      id++;
    }
  }

  return specs.sort((a, b) => a.x - b.x);
}

/**
 * Snow drift that hugs the ridge it rests on.
 *
 * `ridgeEdge` is the edge the snow actually rests on:
 *  - `"top"`    ÔåÆ a ridge piled on the surface's top border (dock, bottom-right
 *                 notch): it grows OUTWARD, over the rim.
 *  - `"bottom"` ÔåÆ a snow bank settled on the surface's free bottom border (top
 *                 notch pill, whose top border is glued to the monitor bezel so
 *                 anything drawn above it is simply off-screen). It grows INWARD
 *                 so it never pokes through the rounded silhouette.
 *
 * Both cases follow the rounded corners of the contour instead of using a
 * straight chord, which used to leave white wedges sticking out past the corners.
 * Returns the closed fill and the open crest line (the fill's outline must never
 * be stroked, or the surface gets a bright "border" again).
 */
function buildSnowDriftPath(
  bins: Float32Array,
  profile: Float32Array,
  W: number,
  H: number,
  c: CornerRadii,
  ridgeEdge: "top" | "bottom"
): { fill: string; crest: string } {
  const n = bins.length;
  const empty = { fill: "", crest: "" };
  if (n < 4 || W < 24) return empty;

  const pts = ridgeSamples(W, H, c, ridgeEdge);
  if (pts.length < 4) return empty;

  const bottomRidge = ridgeEdge === "bottom";
  // `dir` = +1 grows outward from the border, -1 grows inward.
  const dir = bottomRidge ? -1 : 1;
  // Peak depth of a fully settled bank. The notch band grows inward, so it is
  // also capped by the surface height: a 44 px pill must not disappear under snow.
  const maxThickness = bottomRidge ? Math.min(15 * 1.45, H * 0.36) : 24;

  const thicknessAt = (x: number) => {
    const idx = clamp(Math.round((x / W) * (n - 1)), 0, n - 1);
    // Taper the very ends so the bank melts into the surface edges.
    const taper = clamp(Math.min(x, W - x) / 7, 0, 1);
    const smoothTaper = taper * taper * (3 - 2 * taper);
    // How much snow has settled here (0 = bare, 1 = full bank).
    const fill = clamp(bins[idx] / DRIFT_FULL, 0, 1);
    // Static dune silhouette, always applied: a full bank keeps its lobes and
    // dips instead of settling into a flat white bar.
    const shape = 0.42 + 0.58 * (profile[idx] ?? 0.6);
    // Starts as a light dusting and thickens as flakes land on the ridge.
    const grow = 0.35 + 0.65 * fill;
    return maxThickness * smoothTaper * shape * grow;
  };

  // On the corner arcs the outward normal points sideways, so offsetting the
  // crest along it pushed a white tongue into the empty air beside the panel
  // (the bank seemed to hang off the dock's rounded corner). Snow only piles
  // UP there: the horizontal part of the offset is nearly removed, the vertical
  // part is kept, and the thickness fades out as the normal turns sideways.
  const crest = pts.map((p) => {
    const side = Math.min(1, Math.abs(p.nx));
    const h = thicknessAt(p.x) * (1 - 0.82 * side * side);
    return { x: p.x + p.nx * h * dir * 0.14, y: p.y + p.ny * h * dir };
  });

  // Fluffy crest: quadratic segments through the midpoints of the samples.
  const f = (v: number) => v.toFixed(1);
  let crestD = `M ${f(crest[0].x)},${f(crest[0].y)}`;
  for (let i = 1; i < crest.length - 1; i++) {
    const mx = (crest[i].x + crest[i + 1].x) * 0.5;
    const my = (crest[i].y + crest[i + 1].y) * 0.5;
    crestD += ` Q ${f(crest[i].x)},${f(crest[i].y)} ${f(mx)},${f(my)}`;
  }
  const last = crest[crest.length - 1];
  crestD += ` L ${f(last.x)},${f(last.y)}`;

  // Close the fill along the border itself (reversed sample order).
  let fillD = crestD;
  for (let i = pts.length - 1; i >= 0; i--) {
    fillD += ` L ${f(pts[i].x)},${f(pts[i].y)}`;
  }
  fillD += " Z";

  return { fill: fillD, crest: crestD };
}

/**
 * Ice glints scattered in the snow bank: tiny four-point stars that twinkle on
 * their own CSS timeline. Purely decorative and static in position, so they cost
 * one painted node each and never re-render.
 */
interface SnowSparkle {
  id: number;
  x: number;
  y: number;
  r: number;
  delay: number;
  duration: number;
}

function buildSnowSparkles(W: number, H: number, ridgeEdge: "top" | "bottom"): SnowSparkle[] {
  if (W < 70) return [];
  const count = clamp(Math.round(W / 74), 2, 12);
  const out: SnowSparkle[] = [];
  for (let i = 0; i < count; i++) {
    // Deliberately uneven spacing, hugging the middle where the bank is thickest.
    const u = (i + 0.15 + seededNoise(i, 401) * 0.7) / count;
    const x = 12 + u * (W - 24);
    const inBand = clamp(Math.min(x, W - x) / 16, 0, 1);
    if (inBand < 0.35) continue;
    const inset = 2.2 + seededNoise(i, 403) * 1.9;
    out.push({
      id: i,
      x,
      y: ridgeEdge === "bottom" ? H - inset : -inset,
      r: 1.05 + seededNoise(i, 405) * 1.5,
      delay: seededNoise(i, 407) * 6.5,
      duration: 2.6 + seededNoise(i, 409) * 2.8,
    });
  }
  return out;
}

/**
 * Sample the contour along one free edge of the rounded rectangle, in
 * left-to-right order, each sample carrying its outward normal.
 */
function ridgeSamples(
  W: number,
  H: number,
  c: CornerRadii,
  edge: "top" | "bottom"
): Array<{ x: number; y: number; nx: number; ny: number }> {
  const pts: Array<{ x: number; y: number; nx: number; ny: number }> = [];
  const arcSteps = 8;
  const maxR = Math.min(W * 0.45, H * 0.95);

  if (edge === "bottom") {
    const br = clamp(c.br, 0, maxR);
    const bl = clamp(c.bl, 0, maxR);
    // Right corner arc: (W, H - br) ÔåÆ (W - br, H), walked right to left.
    for (let k = 0; k <= arcSteps; k++) {
      const a = (k / arcSteps) * (Math.PI / 2);
      pts.push({ x: W - br + br * Math.cos(a), y: H - br + br * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) });
    }
    const straight = Math.max(4, Math.round((W - br - bl) / 7));
    for (let k = 1; k < straight; k++) {
      pts.push({ x: W - br - (W - br - bl) * (k / straight), y: H, nx: 0, ny: 1 });
    }
    // Left corner arc: (bl, H) ÔåÆ (0, H - bl).
    for (let k = 0; k <= arcSteps; k++) {
      const a = Math.PI / 2 + (k / arcSteps) * (Math.PI / 2);
      pts.push({ x: bl + bl * Math.cos(a), y: H - bl + bl * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) });
    }
    return pts.reverse();
  }

  const tl = clamp(c.tl, 0, maxR);
  const tr = clamp(c.tr, 0, maxR);
  // Left corner arc: (0, tl) ÔåÆ (tl, 0), walked left to right.
  for (let k = 0; k <= arcSteps; k++) {
    const a = Math.PI + (k / arcSteps) * (Math.PI / 2);
    pts.push({ x: tl + tl * Math.cos(a), y: tl + tl * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) });
  }
  const straight = Math.max(4, Math.round((W - tl - tr) / 7));
  for (let k = 1; k < straight; k++) {
    pts.push({ x: tl + (W - tl - tr) * (k / straight), y: 0, nx: 0, ny: -1 });
  }
  // Right corner arc: (W - tr, 0) ÔåÆ (W, tr).
  for (let k = 0; k <= arcSteps; k++) {
    const a = -Math.PI / 2 + (k / arcSteps) * (Math.PI / 2);
    pts.push({ x: W - tr + tr * Math.cos(a), y: tr + tr * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) });
  }
  return pts;
}

export function SeasonLayer({
  density,
  pile,
  scatter = true,
  paused = false,
  className,
  radius = 18,
  edge = "top",
  openBottom = false,
  seasonOverride,
  petOverride,
  petScaleOverride,
  revision = 0,
}: Props) {
  const activeSeason = useSeason();
  const season = seasonOverride !== undefined ? seasonOverride : activeSeason;
  const frostSpreadEnabled = useFrostSpread();
  const petSettings = usePetSettings();
  const entitlements = useEntitlements();
  const petPreview = usePetPreview();
  // Every pet is part of the "Kiro Pets" pack (or the Lifetime bundle), except
  // the pet a premium theme comes with: buying Venom has to give you the spider
  // while Venom is painted, or the store would be selling something it never
  // delivers. A preview unlocks any pet for 30 seconds without the pack.
  const themeOwnsPet =
    isPremiumTheme(season) && entitlementHasTheme(entitlements, season);
  // A dev build holds no licence, so every pet would be invisible and could not
  // be checked on the real surface. Release builds drop this branch.
  const petUnlocked =
    DEV_UNLOCK || petPreview !== null || (petOverride ?? (entitlements.pets || themeOwnsPet));
  // The snowman is the paid pet of the free snow theme: rolling snow and
  // shaking a ball off the edge is free for everyone, but stacking the ball into
  // a snowman needs the pets pack (or the lifetime bundle). The store preview
  // counts as unlocked, which is what sells the pack.
  const snowmanUnlocked = petUnlocked;
  const petAllowedOnSurface =
    petUnlocked &&
    PET_SYSTEM_ENABLED &&
    // A preview is the shop showing what it sells, so it also runs for someone
    // who switched pets off; it still respects the surface choice and ends on
    // its own. The permanent setting is untouched.
    (petPreview !== null || petSettings.enabled) &&
    (petSettings.surface === "both" ||
      (openBottom ? petSettings.surface === "dock" : petSettings.surface === "notch"));
  const effectivePetSeason: SeasonEffect | null = season;
  const renderedPetSeason: SeasonEffect | null = petPreview ?? effectivePetSeason;
  // Only an accessory the user picked in settings is drawn. The pet is theme
  // artwork; dressing it up on its own read as a sticker pasted onto the sprite,
  // so the seasonal default stays switched off.
  const accessoryDress: PetDress = petSettings.accessory as PetDress;
  const petScaleMult =
    petScaleOverride ??
    (petSettings.scale === "small" ? 0.82 : 1);

  // ---- The pet's little brain -------------------------------------------------
  // Ambient signals are polled once every quarter minute, never per frame; the
  // animation loop only reads the resulting flags.
  const ambient = usePetAmbient(petAllowedOnSurface);
  const [happiness, setHappiness] = useState<number>(() => readHappiness());
  // The pet can leave the dock to sit on a window's title bar (a separate tiny
  // window does that). While it is out, the dock copy hides so there is only
  // ever one of it on screen. Only a ref is needed: the frame loop reads it.
  const perchedRef = useRef(false);
  const brainRef = useRef({
    cpu: 0,
    ram: 0,
    battery: null as number | null,
    charging: false,
    idleSecs: 0,
    game: false,
    night: false,
    morning: false,
    happiness: 70,
    accessory: "none" as PetDress,
    notifyAt: 0,
    notifyHandled: 0,
    lastSweatAt: 0,
    lastYawnAt: 0,
    lastHappyAt: 0,
  });

  useEffect(() => {
    const b = brainRef.current;
    b.cpu = ambient.cpu;
    b.ram = ambient.ram;
    b.battery = ambient.battery;
    b.charging = ambient.charging;
    b.idleSecs = ambient.idleSecs;
    b.game = ambient.game;
  }, [ambient]);

  useEffect(() => {
    const b = brainRef.current;
    b.night = isNight();
    b.morning = isMorning();
    b.accessory = accessoryDress;
    // Re-evaluated on a timer so the pet falls asleep / yawns when the clock
    // crosses a boundary without needing a reload. The check itself is trivial.
    const timer = window.setInterval(() => {
      b.night = isNight();
      b.morning = isMorning();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [accessoryDress, ambient]);

  useEffect(() => {
    brainRef.current.happiness = happiness;
  }, [happiness]);

  // Events from the rest of the app: a notification makes the pet jump, and the
  // perching window tells the dock copy to hide while it is out.
  useEffect(() => {
    let alive = true;
    let offPerch: (() => void) | undefined;
    let offNotify: (() => void) | undefined;
    try {
      listen<string>("kiro-pet-perch", (event) => {
        if (!alive) return;
        const state = String(event.payload ?? "");
        const out = state === "perched" || state === "fall";
        perchedRef.current = out;
      }).then((fn) => {
        if (!alive) fn();
        else offPerch = fn;
      }).catch(() => {});

      listen<unknown>("kiro-pet-notify", () => {
        if (!alive) return;
        brainRef.current.notifyAt = performance.now();
      }).then((fn) => {
        if (!alive) fn();
        else offNotify = fn;
      }).catch(() => {});
    } catch {
      /* no Tauri host (preview harness) */
    }
    return () => {
      alive = false;
      offPerch?.();
      offNotify?.();
    };
  }, []);

  // Only the dock owns the perching watcher: it is alive all day, and the notch
  // window lives at the top of the screen where windows do not have title bars.
  useEffect(() => {
    if (!openBottom) return;
    const enabled = petAllowedOnSurface && petSettings.perch && petPreview === null;
    invoke("set_pet_perch_enabled", { enabled }).catch(() => {});
    return () => {
      if (enabled) invoke("set_pet_perch_enabled", { enabled: false }).catch(() => {});
    };
  }, [openBottom, petAllowedOnSurface, petSettings.perch, petPreview]);
  const uid = useId().replace(/:/g, "");
  const snowGradId = `kiroSnowFill-${uid}`;
  const iceGradId = `kiroIceFill-${uid}`;
  const layerRef = useRef<HTMLDivElement>(null);
  const frostCanvasRef = useRef<HTMLCanvasElement>(null);
  const perimeterSvgRef = useRef<SVGSVGElement>(null);
  const snowSvgRef = useRef<SVGSVGElement>(null);
  const icicleGroupRef = useRef<SVGGElement>(null);
  const sparkleGroupRef = useRef<SVGGElement>(null);
  const driftPathRef = useRef<SVGPathElement>(null);
  const driftShadowRef = useRef<SVGPathElement>(null);
  const driftShineRef = useRef<SVGPathElement>(null);

  // `open` tracks whether the host surface is currently a full panel (expanded)
  // or the collapsed pill. The perimeter must switch contour models with it.
  const [geom, setGeom] = useState<{ w: number; h: number; open: boolean; corners?: CornerRadii }>({
    w: 0,
    h: 0,
    open: false,
  });
  const [perfLite, setPerfLite] = useState<boolean>(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("perf-lite")
  );

  const icicleRefs = useRef<(SVGGElement | null)[]>([]);
  const fallingRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const scatteredRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const rippleRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const pileRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const clumpRef = useRef<HTMLSpanElement>(null);
  const clumpPartRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const snowmanRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const petRef = useRef<HTMLSpanElement | null>(null);
  const perimeterGroupRef = useRef<SVGGElement | null>(null);
  const popRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const simRef = useRef<{
    bins: Float32Array;
    profile: Float32Array;
    storeKey: string;
    /** Theme the falling particles were seeded for; a change re-seeds them. */
    fallKey: string;
    icicles: IcicleSpec[];
    iceHealth: Float32Array;
    lanterns: { el: SVGGElement; x: number; y: number; angle: number; vel: number }[];
    falling: FallingParticle[];
    scattered: ScatteredParticle[];
    ripples: RippleSpec[];
    pile: PileLeaf[];
    clump: ClumpSpec;
    snowmen: SnowmanSpec[];
    crab: CrabSpec;
    pop: PopPiece[];
    /** Leaves are only heaped on the dock, where the ridge is open air above. */
    heapable: boolean;
    lastPointerX: number;
    lastPointerY: number;
    /** `performance.now()` of the previous pointer event, for real speed. */
    lastPointerT: number;
    hasPointer: boolean;
    dirtyDrift: boolean;
    w: number;
    h: number;
    settledH: number;
    radius: number;
    hostCorners?: CornerRadii;
    frostSpread: boolean;
    corners: CornerRadii;
    ridgeEdge: "top" | "bottom";
    season: SeasonEffect | null;
    petSeason: SeasonEffect | null;
    petAllowed: boolean;
    /** A store preview is running, so the static-surface pets may show too. */
    petPreview: boolean;
    petSurface: "both" | "dock" | "notch";
    petScale: number;
    /** Licence says the snowman can be stacked (see `snowmanUnlocked`). */
    snowmanUnlocked: boolean;
  }>({
    bins: new Float32Array(0),
    profile: new Float32Array(0),
    storeKey: "",
    fallKey: "",
    icicles: [],
    iceHealth: new Float32Array(0),
    lanterns: [],
    falling: Array.from({ length: MAX_FALLING }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rot: 0,
      vr: 0,
      scale: 1,
      swayPhase: 0,
      swayAmp: 0,
      variant: 0,
      alpha: 0,
    })),
    scattered: Array.from({ length: MAX_SCATTERED }, () => ({
      active: false,
      kind: "snow",
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rot: 0,
      vr: 0,
      scale: 1,
      life: 0,
      maxLife: 1,
      variant: 0,
    })),
    ripples: Array.from({ length: MAX_RIPPLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      age: 0,
      maxAge: 0.7,
      maxR: 12,
    })),
    pile: Array.from({ length: MAX_PILE }, () => ({
      active: false,
      x: 0,
      y: 0,
      rot: 0,
      scale: 1,
      variant: 0,
      age: 0,
    })),
    clump: {
      active: false,
      mass: 0,
      x: 0,
      tx: 0,
      y: 0,
      rot: 0,
      touchAt: 0,
      moveAt: 0,
      alpha: 0,
      cooldown: 0,
      pickup: 1 / 486,
    },
    snowmen: [
      { active: false, build: 0, alpha: 0, x: 0, y: 0 },
      { active: false, build: 0, alpha: 0, x: 0, y: 0 },
    ],
    crab: {
      active: false,
      x: 80,
      dir: 1,
      speed: 24,
      walkPhase: 0,
      pauseTimer: 0,
      hopY: 0,
      hopVy: 0,
      mood: "roam",
      moodTimer: 0,
      petCooldown: 0,
      roamTime: 0,
      transferOutTimer: 0,
      webDropY: 0,
      scaleBoost: 0,
      sleeping: false,
      awakeFor: 0,
    },
    pop: Array.from({ length: MAX_POP_PIECES }, () => ({
      active: false,
      kind: "ball" as const,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rot: 0,
      vr: 0,
      size: 10,
      landed: false,
      bounces: 0,
      rest: 0,
      alpha: 0,
    })),
    heapable: false,
    lastPointerX: 0,
    lastPointerY: 0,
    lastPointerT: 0,
    hasPointer: false,
    dirtyDrift: true,
    w: 0,
    h: 0,
    settledH: 0,
    radius,
    hostCorners: undefined,
    frostSpread: true,
    corners: { tl: radius, tr: radius, br: radius, bl: radius },
    ridgeEdge: edge === "bottom" && !openBottom ? "bottom" : "top",
    season: null,
    petSeason: null,
    petAllowed: true,
    petPreview: false,
    petSurface: "both",
    petScale: 1,
    snowmanUnlocked: false,
  });

  useEffect(() => {
    const sim = simRef.current;
    // Follow the previewed pet while a store preview runs, otherwise the theme.
    sim.petSeason = renderedPetSeason;
    sim.petAllowed = petAllowedOnSurface;
    sim.petPreview = petPreview !== null;
    sim.petSurface = petSettings.surface;
    sim.petScale = petScaleMult;
    sim.snowmanUnlocked = snowmanUnlocked;
    if (!petAllowedOnSurface) {
      sim.crab.active = false;
      sim.crab.transferOutTimer = 0;
    }
  }, [renderedPetSeason, petAllowedOnSurface, petSettings.surface, petScaleMult, snowmanUnlocked, petPreview]);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setPerfLite(root.classList.contains("perf-lite"));
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  const readHostCorners = (el: HTMLElement): CornerRadii | undefined => {
    const host = el.parentElement;
    if (!host) return undefined;
    const cs = getComputedStyle(host);
    const tl = parseFloat(cs.borderTopLeftRadius) || 0;
    const tr = parseFloat(cs.borderTopRightRadius) || 0;
    const br = parseFloat(cs.borderBottomRightRadius) || 0;
    const bl = parseFloat(cs.borderBottomLeftRadius) || 0;
    return tl > 0 || tr > 0 || br > 0 || bl > 0 ? { tl, tr, br, bl } : undefined;
  };

  const syncSnowBinsForWidth = (
    sim: typeof simRef.current,
    w: number,
    seasonVal: SeasonEffect | null,
    pileVal: number
  ) => {
    const binCount = clamp(Math.round(w / DRIFT_BIN_PX), 20, 320);
    const storeKey = seasonVal ?? "";
    if (sim.bins.length !== binCount || sim.storeKey !== storeKey) {
      const saved = isSnowSurface(seasonVal) ? driftStore.get(storeKey) : undefined;
      const next = new Float32Array(binCount);
      if (isSnowSurface(seasonVal)) {
        sim.profile = buildDriftProfile(binCount);
        if (saved && saved.length > 0) {
          next.set(resampleBins(saved, binCount));
        } else {
          const startDepth = clamp((pileVal ?? 14) / 14, 0.7, 1.3);
          for (let i = 0; i < binCount; i++) {
            next[i] = DRIFT_FULL * (0.16 + 0.1 * seededNoise(i, 311)) * startDepth;
          }
        }
      } else {
        sim.profile = new Float32Array(0);
      }
      sim.bins = next;
      sim.storeKey = storeKey;
      if (isSnowSurface(seasonVal)) driftStore.set(storeKey, sim.bins);
    }
  };

  // Repaint the ornaments for a box measured right now, synchronously, without
  // waiting for React. Used when the notch jumps to a new size or edge: the
  // first paint must never use the previous surface's geometry, otherwise the
  // rim is drawn across the panel (or detached) for a frame or two.
  const paintLive = (w: number, h: number, hostCorners?: CornerRadii) => {
    const sim = simRef.current;
    sim.w = w;
    sim.h = h;
    sim.hostCorners = hostCorners;
    sim.corners = resolveCorners(w, h, radius, hostCorners);
    sim.radius = radius;
    sim.ridgeEdge = edge === "bottom" && !openBottom ? "bottom" : "top";
    sim.heapable = openBottom;

    const perimSvg = perimeterSvgRef.current;
    if (perimSvg) {
      perimSvg.setAttribute("viewBox", `${-PERIM_PAD} ${-PERIM_PAD} ${w + PERIM_PAD * 2} ${h + PERIM_PAD * 2}`);
      perimSvg.style.width = `${w + PERIM_PAD * 2}px`;
      perimSvg.style.height = `${h + PERIM_PAD * 2}px`;
    }

    const snowSvg = snowSvgRef.current;
    if (snowSvg) {
      snowSvg.setAttribute("viewBox", `0 -24 ${w} ${h + 48}`);
      snowSvg.style.width = `${w}px`;
      snowSvg.style.height = `${h + 48}px`;
    }

    if (!season) return;
    if (isSnowSurface(season)) {
      syncSnowBinsForWidth(sim, w, season, pile ?? 14);
      sim.dirtyDrift = true;
      if (frostSpreadEnabled) {
        drawFrostSpread(frostCanvasRef.current, w, h, sim.corners, sim.ridgeEdge, openBottom);
      }
      if (sim.ridgeEdge === "bottom" && sim.settledH > 0) {
        const dy = (h - sim.settledH).toFixed(1);
        if (icicleGroupRef.current) icicleGroupRef.current.setAttribute("transform", `translate(0 ${dy})`);
        if (sparkleGroupRef.current) sparkleGroupRef.current.setAttribute("transform", `translate(0 ${dy})`);
      }
    } else if (perimeterGroupRef.current) {
      perimeterGroupRef.current.innerHTML = buildPerimeterMarkup(
        season,
        w,
        h,
        sim.corners,
        { closed: false, edge, openBottom },
        uid
      );
      if (season === "minecraft") {
        const nodes = Array.from(perimeterGroupRef.current.querySelectorAll<SVGGElement>(".mc-lantern"));
        sim.lanterns = nodes
          .map((node) => {
            const swing = node.querySelector<SVGGElement>(".mc-lantern-swing");
            if (!swing) return null;
            return {
              el: swing,
              x: parseFloat(node.dataset.x || "0"),
              y: parseFloat(node.dataset.y || "0"),
              angle: 0,
              vel: 0,
            };
          })
          .filter((item): item is { el: SVGGElement; x: number; y: number; angle: number; vel: number } => item !== null);
      }
    }
  };

  // A layout effect so a move/resize is painted correctly in the same frame.
  // `step()` keeps the size live during the spring; React only needs the
  // settled size, so continuous animation frames stay debounced.
  useLayoutEffect(() => {
    const el = layerRef.current;
    if (!el) return;
    let settleTimer: number | undefined;
    let lastCommit = 0;

    const commitGeom = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w <= 0 || h <= 0) return;
      lastCommit = performance.now();
      const hostCorners = readHostCorners(el);
      const isOpen = openBottom || h > 60;
      paintLive(w, h, hostCorners);
      setGeom((prev) => {
        const sameSize = prev.w === w && prev.h === h;
        const sameCorners =
          prev.corners?.tl === hostCorners?.tl &&
          prev.corners?.tr === hostCorners?.tr &&
          prev.corners?.br === hostCorners?.br &&
          prev.corners?.bl === hostCorners?.bl;
        // A surface that touches the screen edge on one side is a "panel": it
        // must not be drawn as a closed rounded rectangle. The notch pill
        // (36-48 px tall) is the only closed shape, everything taller hugs the
        // attachment edge instead of faking corners in empty space.
        if (sameSize && sameCorners && prev.open === isOpen) return prev;
        return { w, h, open: isOpen, corners: hostCorners };
      });
    };

    const sync = () => {
      // A gap in the callbacks means this is not the spring (which fires every
      // frame) but a jump: the notch changed edge or was re-laid-out. Commit
      // right away so the new surface is painted before the browser shows it.
      if (lastCommit === 0 || performance.now() - lastCommit > 250) {
        if (settleTimer !== undefined) {
          window.clearTimeout(settleTimer);
          settleTimer = undefined;
        }
        commitGeom();
        return;
      }
      // Paint live in ResizeObserver (same phase as SurfaceShape, after layout
      // and before paint) so the theme contour never lags behind the glass.
      // Debounce React state so we don't thrash React/RAF/listeners at 60fps.
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w > 0 && h > 0) paintLive(w, h, readHostCorners(el));
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(commitGeom, 80);
    };

    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
    };
  }, [season, openBottom, edge, revision, paused]);

  const corners = useMemo(
    () => resolveCorners(geom.w, geom.h, radius, geom.corners),
    [geom.w, geom.h, radius, geom.corners]
  );

  // Every surface this layer decorates is attached to a screen edge (the notch
  // to the top bezel, the dock to the bottom), so the border is never a closed
  // ring: `contourSpan` picks the visible "U".
  const contour = useMemo<ContourModel>(
    () => ({ closed: false, edge, openBottom }),
    [openBottom, edge]
  );

  // Where the snow ridge actually sits. The notch pill hangs from the top of the
  // screen, so its TOP border is against the bezel and cannot carry a ridge;
  // only its free bottom edge can. Everything else keeps the ridge on top.
  const ridgeEdge: "top" | "bottom" = edge === "bottom" && !openBottom ? "bottom" : "top";

  const icicles = useMemo(
    () => (isSnowSurface(season) && geom.w > 0 ? buildIcicles(geom.w, geom.h, corners, ridgeEdge) : []),
    [season, geom.w, geom.h, corners, ridgeEdge]
  );

  const sparkles = useMemo(
    () => (isSnowSurface(season) && geom.w > 0 ? buildSnowSparkles(geom.w, geom.h, ridgeEdge) : []),
    [season, geom.w, geom.h, ridgeEdge]
  );

  const perimeterMarkup = useMemo(
    () => (season && geom.w > 0 ? buildPerimeterMarkup(season, geom.w, geom.h, corners, contour, uid) : ""),
    [season, geom.w, geom.h, corners, contour, uid]
  );

  useEffect(() => {
    const grp = perimeterGroupRef.current;
    if (!grp || season !== "minecraft") {
      simRef.current.lanterns = [];
      return;
    }
    const nodes = Array.from(grp.querySelectorAll<SVGGElement>(".mc-lantern"));
    simRef.current.lanterns = nodes
      .map((node) => {
        const swing = node.querySelector<SVGGElement>(".mc-lantern-swing");
        if (!swing) return null;
        return {
          el: swing,
          x: parseFloat(node.dataset.x || "0"),
          y: parseFloat(node.dataset.y || "0"),
          angle: 0,
          vel: 0,
        };
      })
      .filter((item): item is { el: SVGGElement; x: number; y: number; angle: number; vel: number } => item !== null);
  }, [perimeterMarkup, season]);

  useEffect(() => {
    const sim = simRef.current;
    // `step()` keeps `sim.w` / `sim.h` at the live pixel size every frame, so
    // do not overwrite them with the settled (quantised) `geom` here.
    sim.settledH = geom.h;
    sim.radius = radius;
    sim.hostCorners = geom.corners;
    sim.frostSpread = frostSpreadEnabled;
    sim.corners = corners;
    sim.ridgeEdge = ridgeEdge;
    sim.season = season;
    sim.icicles = icicles;
    sim.heapable = openBottom;

    if (icicleGroupRef.current) icicleGroupRef.current.removeAttribute("transform");
    if (sparkleGroupRef.current) sparkleGroupRef.current.removeAttribute("transform");

    if (!season || geom.w <= 0) return;

    const perimSvg = perimeterSvgRef.current;
    if (perimSvg) {
      perimSvg.setAttribute("viewBox", `${-PERIM_PAD} ${-PERIM_PAD} ${geom.w + PERIM_PAD * 2} ${geom.h + PERIM_PAD * 2}`);
      perimSvg.style.width = `${geom.w + PERIM_PAD * 2}px`;
      perimSvg.style.height = `${geom.h + PERIM_PAD * 2}px`;
    }

    const snowSvg = snowSvgRef.current;
    if (snowSvg) {
      snowSvg.setAttribute("viewBox", `0 -24 ${geom.w} ${geom.h + 48}`);
      snowSvg.style.width = `${geom.w}px`;
      snowSvg.style.height = `${geom.h + 48}px`;
    }

    if (isSnowSurface(season) && frostSpreadEnabled) {
      drawFrostSpread(frostCanvasRef.current, geom.w, geom.h, corners, ridgeEdge, openBottom);
    }

    syncSnowBinsForWidth(sim, geom.w, season, pile ?? 14);
    const storeKey = season ?? "";

    if (sim.iceHealth.length !== icicles.length) {
      const nextHealth = new Float32Array(icicles.length);
      nextHealth.fill(1);
      sim.iceHealth = nextHealth;
    }

    sim.dirtyDrift = true;

    // A theme change must restart the falling particles. They live in the same
    // sim across renders, and a particle only re-seeds itself when it goes
    // inactive: switching from rain (135-195 px/s) to snow kept the rain speed,
    // so every theme suddenly rained down fast until the window was reopened.
    if (sim.fallKey !== storeKey) {
      sim.fallKey = storeKey;
      for (let i = 0; i < MAX_FALLING; i++) sim.falling[i].active = false;
    }

    const count = clamp(density ?? 14, 6, MAX_FALLING);
    for (let i = 0; i < MAX_FALLING; i++) {
      const p = sim.falling[i];
      if (i < count) {
        if (!p.active) {
          p.active = true;
          p.x = Math.random() * geom.w;
          p.y = -15 - Math.random() * 65;
          p.vy = season === "rain" ? 135 + Math.random() * 60 : season === "snow" ? 14 + Math.random() * 14 : 20 + Math.random() * 20;
          p.vx = season === "rain" ? -16 : (Math.random() - 0.5) * 14;
          p.rot = Math.random() * 360;
          p.vr = (Math.random() - 0.5) * 90;
          p.scale = 0.72 + Math.random() * 0.48;
          p.swayPhase = Math.random() * Math.PI * 2;
          p.swayAmp = season === "rain" ? 0 : 12 + Math.random() * 14;
          p.variant = i % 4;
          p.alpha = season === "rain" ? 0.35 + Math.random() * 0.2 : 0.72 + Math.random() * 0.25;
        }
      } else {
        p.active = false;
      }
    }
  }, [season, geom.w, geom.h, corners, edge, ridgeEdge, icicles, density, pile, frostSpreadEnabled, openBottom, radius]);

  const effectivePaused = paused || perfLite;
  const surfaceId = openBottom ? "dock" : "notch";

  useEffect(() => {
    if (!petAllowedOnSurface || petSettings.surface !== "both" || !effectivePetSeason || effectivePetSeason === "snow" || effectivePetSeason === "marble") return;
    let alive = true;
    let unlistenTransfer: (() => void) | undefined;
    let unlistenAck: (() => void) | undefined;

    listen<{ from: string; to: string; season: SeasonEffect; dir: 1 | -1 }>("kiro-pet-transfer", (event) => {
      if (!alive) return;
      const payload = event.payload;
      if (payload.to !== surfaceId || payload.season !== effectivePetSeason) return;
      const sim = simRef.current;
      if (effectivePaused || sim.w <= 60) return;
      const cr = sim.crab;
      cr.active = true;
      cr.transferOutTimer = 0;
      cr.dir = payload.dir;
      cr.x = payload.dir > 0 ? 26 : Math.max(26, sim.w - 26);
      cr.hopVy = -135;
      cr.hopY = -2;
      cr.pauseTimer = 0;
      cr.roamTime = 0;
      cr.mood = "happy";
      cr.moodTimer = 1.4;
      cr.scaleBoost = 0.18;
      const burstY = sim.ridgeEdge === "bottom" ? sim.h : 0;
      const kind: ScatteredParticle["kind"] =
        effectivePetSeason === "wave" || effectivePetSeason === "rain" ? "droplet"
        : effectivePetSeason === "leaves" ? "leaf"
        : effectivePetSeason === "blossom" ? "petal"
        : effectivePetSeason === "venom" || effectivePetSeason === "tentacle" ? "ink"
        : effectivePetSeason === "bordeaux" ? "wine"
        : "spark";
      spawnScattered(sim, kind, cr.x, burstY, cr.dir * 24, sim.ridgeEdge === "bottom" ? 45 : -45, 5);
      emit("kiro-pet-ack", { to: payload.from, season: effectivePetSeason }).catch(() => {});
    }).then((fn) => {
      if (!alive) fn();
      else unlistenTransfer = fn;
    }).catch(() => {});

    listen<{ to: string; season: SeasonEffect }>("kiro-pet-ack", (event) => {
      if (!alive) return;
      if (event.payload.to === surfaceId && event.payload.season === effectivePetSeason) {
        // Transfer confirmed; keep pet hidden on this surface until it returns.
        simRef.current.crab.transferOutTimer = -1;
      }
    }).then((fn) => {
      if (!alive) fn();
      else unlistenAck = fn;
    }).catch(() => {});

    return () => {
      alive = false;
      unlistenTransfer?.();
      unlistenAck?.();
    };
  }, [petAllowedOnSurface, petSettings.surface, effectivePetSeason, surfaceId, effectivePaused]);

  useEffect(() => {
    if (!season || effectivePaused || !scatter) return;

    const emitScattered = (
      kind: ScatteredParticle["kind"],
      x: number,
      y: number,
      vxBias: number,
      vyBias: number,
      count: number
    ) => {
      spawnScattered(simRef.current, kind, x, y, vxBias, vyBias, count);
    };

    const emitRipple = (x: number, y: number) => {
      const sim = simRef.current;
      for (let i = 0; i < MAX_RIPPLES; i++) {
        const rp = sim.ripples[i];
        if (rp.active) continue;
        rp.active = true;
        rp.x = x;
        rp.y = y;
        rp.age = 0;
        rp.maxAge = 0.65;
        rp.maxR = 11 + Math.random() * 6;
        break;
      }
    };

    // One entry point for every cursor sample, from either source: a real
    // `pointermove` over the interactive part of the surface, or a
    // `season-pointer` event from the native hit test for the click-through part
    // the webview never sees. Theme ornaments hang there — you can put the
    // pointer straight on a Minecraft lantern and the page gets nothing — so
    // without that feed the lanterns looked dead.
    const applyPointer = (rx: number, ry: number, source: "move" | "down" | "native") => {
      const sim = simRef.current;
      if (sim.w <= 0) return;

      // A hand anywhere near the surface wakes a napping pet: the whole point of
      // the sleep state is that it ends the moment it is noticed.
      const sleepingPet = sim.crab;
      sleepingPet.awakeFor = 8;
      if (sleepingPet.sleeping) {
        sleepingPet.sleeping = false;
      }

      // Same band as before: the visible surface plus the small overhang the
      // ball and icicles occupy. The theme ornaments outside it are fed by the
      // native `season-pointer` path instead, which does not touch this code.
      if (rx < -22 || rx > sim.w + 22 || ry < -40 || ry > sim.h + 24) {
        sim.hasPointer = false;
        return;
      }

      // `performance.now()`, not the event's `timeStamp`: some WebView2 pointer
      // events carry 0 there, which made every ball look instantly abandoned.
      const nowMs = performance.now();
      const gap = sim.hasPointer ? nowMs - sim.lastPointerT : 0;
      // A jump after a pause is not a hand sweep. The window may have been
      // hidden, the cursor parked outside, or the native feed throttled; taken
      // at face value the delta reads as thousands of px/s and flings every
      // ornament at once.
      const fresh = !sim.hasPointer || gap > 160;
      const dx = fresh ? 0 : rx - sim.lastPointerX;
      const dy = fresh ? 0 : ry - sim.lastPointerY;
      // Real hand speed in px/s. A per-event distance was the bug: the same
      // sweep reads as a different speed on a 60 Hz and a 1000 Hz mouse, so
      // the ball only formed on some machines.
      const velocity = fresh ? 0 : pointerSpeed(dx, dy, gap);
      // Time since the previous pointer sample, for the amount of snow a sweep
      // takes with it. Clamped so a stall (window dragged, tab throttled) does
      // not carve a crater in one event.
      const stepSec = fresh ? 0 : clamp(gap / 1000, 0, 0.05);
      sim.lastPointerX = rx;
      sim.lastPointerY = ry;
      sim.lastPointerT = nowMs;
      sim.hasPointer = true;

      // Gate on real speed, not on the distance between two events: a 1000 Hz
      // mouse reports 0.5 px per event while moving fast, so a per-event
      // threshold made the ball impossible to start on those mice.
      const moving = velocity >= 30;
      if (!moving && source !== "down") return;

      const vxBias = clamp(dx * 16, -150, 150);
      const vyBias = clamp(dy * 16, -120, 120);

      const nearTop = Math.abs(ry) < 22;
      const nearBottom = Math.abs(ry - sim.h) < 18;
      const nearLeft = Math.abs(rx) < 18;
      const nearRight = Math.abs(rx - sim.w) < 18;
      const onRim = nearTop || (!openBottom && nearBottom) || nearLeft || nearRight;
      // Only the edge that is really on screen reacts; the other one is off-screen.
      const ridgeY = sim.ridgeEdge === "bottom" ? sim.h : 0;

      // Lanterns: a passing hand should nudge them, not fling them. The swing is
      // deliberately tiny (±6°) and only starts when the pointer is almost on the
      // lantern, so the decoration stays calm at a glance.
      if (sim.season === "minecraft" && sim.lanterns.length > 0) {
        for (let i = 0; i < sim.lanterns.length; i++) {
          const lan = sim.lanterns[i];
          // The anchor is the cord's hook; the glass body hangs ~16 px below it.
          // Measuring to the anchor made the body itself dead to the cursor.
          const bodyY = lan.y + 16;
          const dist = Math.hypot(rx - lan.x, (ry - bodyY) / 2.1);
          if (dist < 24) {
            const falloff = 1 - dist / 24;
            // Direction of travel when there is one, otherwise away from the
            // side the pointer came from: a still hover still gives a soft sway.
            const push = vxBias !== 0 ? vxBias * 0.18 : rx >= lan.x ? -14 : 14;
            lan.vel = clamp(lan.vel + push * falloff, -26, 26);
          }
        }
      }

      if (isSnowSurface(sim.season)) {
        for (let i = 0; i < sim.icicles.length; i++) {
          const ic = sim.icicles[i];
          if (sim.iceHealth[i] <= 0.25) continue;
          const dist = Math.hypot(rx - ic.x, ry - (ic.y + ic.h * 0.45));
          if (dist < 24) {
            sim.iceHealth[i] = 0;
            emitScattered("shard", ic.x, ic.y + ic.h * 0.5, vxBias * 0.4, 20, 4);
            emitScattered("snow", ic.x, ic.y + 2, vxBias * 0.5, -18, 2);
          }
        }

        // The bank has height, and on a top ridge it grows *upwards* out of the
        // surface. The hand reacts across the whole visible mound, not only on
        // the very edge.
        const carveTop = ridgeY === 0 ? ridgeY - 34 : ridgeY - 24;
        if (ry >= carveTop && ry <= ridgeY + 24 && rx >= 0 && rx <= sim.w && sim.bins.length > 0) {
          // Brushing the bank puffs a little snow about and takes a thin layer
          // with it. The first version carved far too hard (a few sweeps ate the
          // whole surface), so this is a slow, time-based shave: the bank keeps
          // most of its height, and the falling snow slowly fills it back in.
          if (moving) {
            emitScattered("snow", rx, ridgeY, vxBias * 0.6, vyBias * 0.5, clamp(Math.round(1 + velocity * 0.001), 1, 3));
            if (stepSec > 0) {
              const idxCenter = (rx / sim.w) * (sim.bins.length - 1);
              const carveRadiusBins = 7;
              let removed = 0;
              for (let k = -carveRadiusBins; k <= carveRadiusBins; k++) {
                const idx = Math.round(idxCenter + k);
                if (idx < 0 || idx >= sim.bins.length) continue;
                const falloff = 1 - Math.abs(k) / (carveRadiusBins + 1);
                const floor = DRIFT_FULL * 0.04;
                // Kar topu veya imleç geçerken zemindeki kar belirgin şekilde azalsın
                // (kardan adam/kartopu yerdeki karı gerçekten topluyor hissi verir).
                const rate = sim.clump.active ? 2.4 : 1.35;
                const drop = Math.max(0, sim.bins[idx] - floor) * rate * falloff * stepSec;
                if (drop > 0) {
                  sim.bins[idx] -= drop;
                  removed += drop;
                  sim.dirtyDrift = true;
                }
              }
              if (removed > 0.2) {
                emitScattered("snow", rx, ridgeY, vxBias * 0.7, vyBias * 0.6, clamp(Math.round(removed * 1.4), 1, 4));
              }
            }
          }

          // Snow is rolled into one ball on the ridge. Only a hand that is
          // really moving gathers: a slow hover leaves nothing behind, so the
          // ball can never be summoned by accident. It grows by the distance it
          // actually rolls (see `clumpSim`), which keeps its size independent of
          // the mouse's report rate. This works on both surfaces: the dock's top
          // edge and the notch's floor.
          if (sim.snowmen.filter((s) => s.active).length < SNOWMAN_MAX) {
            const c = sim.clump;
            if (c.cooldown <= 0) {
              touchClump(c, { x: rx, velocity, now: nowMs, width: sim.w });
            }
          }
        }
      } else if (onRim) {
        if (sim.season === "rain") {
          emitScattered("droplet", rx, ry, vxBias, vyBias, 2);
          if (nearTop && Math.random() < 0.6) emitRipple(rx, 0);
        } else if (sim.season === "leaves") {
          emitScattered("leaf", rx, ry, vxBias, vyBias, 2);
        } else if (sim.season === "marble") {
          emitScattered("dust", rx, ry, vxBias * 0.7, vyBias * 0.5, 2);
        } else if (sim.season === "venom") {
          emitScattered("ink", rx, ry, vxBias * 0.8, vyBias * 0.6, 2);
        } else if (sim.season === "gilded") {
          emitScattered("spark", rx, ry, vxBias * 0.7, vyBias * 0.5, 2);
        } else if (sim.season === "tentacle") {
          emitScattered("ink", rx, ry, vxBias * 0.9, vyBias * 0.6, 2);
        } else if (sim.season === "bordeaux") {
          emitScattered("wine", rx, ry, vxBias * 0.85, vyBias * 0.55, 2);
        } else if (sim.season === "eclipse" || sim.season === "helios") {
          emitScattered("spark", rx, ry, vxBias * 0.7, vyBias * 0.5, 2);
        } else if (sim.season === "wave") {
          emitScattered("droplet", rx, ry, vxBias * 0.85, vyBias * 0.55, 2);
        } else if (sim.season === "blossom") {
          emitScattered("petal", rx, ry, vxBias, vyBias, 2);
        }
      }

      // A hand dragged through a heap knocks leaves out of it: they tumble off
      // the edge and land again later, which is what walking through a pile of
      // leaves actually does. The heap itself is grown by the leaves falling on
      // it, never by the cursor, so sweeping can only take it apart.
      if (
        (sim.season === "leaves" || sim.season === "blossom" || sim.season === "marble") &&
        sim.heapable &&
        moving
      ) {
        const kind =
          sim.season === "leaves" ? "leaf" : sim.season === "marble" ? "dust" : "petal";
        const knocked = knockLeaves(sim.pile, sim.ridgeEdge, sim.w, sim.h, rx, ry, 26, 4);
        for (const k of knocked) {
          emitScattered(kind, k.x, k.y, vxBias * 0.6, vyBias * 0.4, 1);
        }
      }

      // Theme pet cursor interaction: gentle hover = petting (happy ♥);
      // fast swoop near pet = startled / playful theme reaction!
      if (sim.petAllowed && sim.crab.active && sim.petSeason && sim.petSeason !== "snow" && sim.petSeason !== "marble") {
        const cr = sim.crab;
        const pSeason = sim.petSeason;
        const petBaseY = sim.ridgeEdge === "bottom" ? sim.h : 0;
        const pDist = Math.hypot(rx - cr.x, ry - petBaseY);
        if (pDist < 28 && velocity < 220 && cr.petCooldown <= 0) {
          cr.mood = "happy";
          cr.moodTimer = 1.25;
          cr.petCooldown = 1.8;
          cr.hopVy = -78;
          cr.hopY = -1;
          cr.scaleBoost = 0.14;
        } else if (pDist < 54 && velocity >= 220 && cr.mood === "roam") {
          if (pSeason === "leaves") {
            cr.mood = "curled";
            cr.moodTimer = 1.5;
            cr.pauseTimer = 1.5;
          } else if (pSeason === "venom") {
            cr.mood = "webdrop";
            cr.moodTimer = 1.4;
            cr.webDropY = 14;
          } else if (pSeason === "wave") {
            cr.mood = "alert";
            cr.moodTimer = 1.0;
            cr.dir = rx > cr.x ? -1 : 1;
          } else if (pSeason === "rain") {
            cr.hopVy = -135;
            cr.hopY = -1;
            cr.dir = rx > cr.x ? -1 : 1;
          } else if (pSeason === "blossom" || pSeason === "gilded" || pSeason === "helios") {
            cr.hopVy = -110;
            cr.hopY = -2;
            cr.mood = "happy";
            cr.moodTimer = 1.1;
          } else {
            cr.mood = "alert";
            cr.moodTimer = 1.1;
            cr.dir = rx > cr.x ? 1 : -1;
          }
        }
      }
    };

    const onMove = (e: PointerEvent) => {
      const el = layerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      applyPointer(e.clientX - rect.left, e.clientY - rect.top, "move");
    };

    const onDown = (e: PointerEvent) => {
      const el = layerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      applyPointer(e.clientX - rect.left, e.clientY - rect.top, "down");
    };

    const handleNativePointer = (payload: { inside: boolean; x?: number; y?: number }) => {
      const sim = simRef.current;
      if (!payload.inside || sim.season !== "minecraft" || sim.lanterns.length === 0) return;
      const el = layerRef.current;
      if (!el || typeof payload.x !== "number" || typeof payload.y !== "number") return;
      const rect = el.getBoundingClientRect();
      const rx = payload.x - rect.left;
      const ry = payload.y - rect.top;
      for (let i = 0; i < sim.lanterns.length; i++) {
        const lan = sim.lanterns[i];
        // Same body-centred reach as the in-page path.
        const dist = Math.hypot(rx - lan.x, (ry - (lan.y + 16)) / 2.1);
        if (dist < 24) {
          const falloff = 1 - dist / 24;
          const push = rx >= lan.x ? -14 : 14;
          lan.vel = clamp(lan.vel + push * falloff, -26, 26);
        }
      }
    };

    // `listen` throws synchronously outside a Tauri host (the dev harness in a
    // plain browser), and a throw here would take the pointer listeners below
    // with it. The feed is an enhancement, so a missing IPC is not an error.
    let unlistenPointer: Promise<() => void> | null = null;
    try {
      unlistenPointer = listen<{ inside: boolean; x?: number; y?: number }>(
        "season-pointer",
        (event) => handleNativePointer(event.payload)
      );
    } catch {
      unlistenPointer = null;
    }

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      void unlistenPointer?.then((off) => off()).catch(() => {});
    };
  }, [season, effectivePaused, scatter, openBottom]);

  useEffect(() => {
    if (!season || effectivePaused) return;

    // The surface may have been hidden and shown again (or the SVG remounted),
    // so repaint the bank from the stored accumulation on the first frame
    // instead of leaving the previous `d` on screen.
    simRef.current.dirtyDrift = true;

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const sim = simRef.current;

      const layerEl = layerRef.current;
      if (layerEl) {
        const cw = layerEl.clientWidth;
        const ch = layerEl.clientHeight;
        if (cw > 0 && ch > 0 && (cw !== sim.w || ch !== sim.h)) {
          sim.w = cw;
          sim.h = ch;
          sim.corners = resolveCorners(cw, ch, sim.radius, sim.hostCorners);

          const snowSvg = snowSvgRef.current;
          if (snowSvg) {
            snowSvg.setAttribute("viewBox", `0 -24 ${cw} ${ch + 48}`);
            snowSvg.style.width = `${cw}px`;
            snowSvg.style.height = `${ch + 48}px`;
          }

          if (isSnowSurface(sim.season)) {
            syncSnowBinsForWidth(sim, cw, sim.season, pile ?? 14);
            sim.dirtyDrift = true;
            if (sim.frostSpread) {
              drawFrostSpread(frostCanvasRef.current, cw, ch, sim.corners, sim.ridgeEdge, sim.heapable);
            }
            if (sim.ridgeEdge === "bottom" && sim.settledH > 0) {
              const dy = (ch - sim.settledH).toFixed(1);
              if (icicleGroupRef.current) icicleGroupRef.current.setAttribute("transform", `translate(0 ${dy})`);
              if (sparkleGroupRef.current) sparkleGroupRef.current.setAttribute("transform", `translate(0 ${dy})`);
            }
          } else if (sim.season && perimeterGroupRef.current) {
            const perimSvg = perimeterSvgRef.current;
            if (perimSvg) {
              perimSvg.setAttribute("viewBox", `${-PERIM_PAD} ${-PERIM_PAD} ${cw + PERIM_PAD * 2} ${ch + PERIM_PAD * 2}`);
              perimSvg.style.width = `${cw + PERIM_PAD * 2}px`;
              perimSvg.style.height = `${ch + PERIM_PAD * 2}px`;
            }
            const liveContour: ContourModel = { closed: false, edge, openBottom };
            perimeterGroupRef.current.innerHTML = buildPerimeterMarkup(
              sim.season,
              cw,
              ch,
              sim.corners,
              liveContour,
              uid
            );
            if (sim.season === "minecraft") {
              const nodes = Array.from(perimeterGroupRef.current.querySelectorAll<SVGGElement>(".mc-lantern"));
              sim.lanterns = nodes
                .map((node) => {
                  const swing = node.querySelector<SVGGElement>(".mc-lantern-swing");
                  if (!swing) return null;
                  return {
                    el: swing,
                    x: parseFloat(node.dataset.x || "0"),
                    y: parseFloat(node.dataset.y || "0"),
                    angle: 0,
                    vel: 0,
                  };
                })
                .filter((item): item is { el: SVGGElement; x: number; y: number; angle: number; vel: number } => item !== null);
            }
          }
        }
      }

      // A hidden or not-yet-measured surface has no simulation to advance. Stay
      // on the frame clock instead of tearing the loop down, so growing the
      // notch from 0 px does not restart the animation from scratch.
      if (sim.w <= 0 || sim.h <= 0) {
        rafId = requestAnimationFrame(step);
        return;
      }

      if (sim.season === "minecraft" && sim.lanterns.length > 0) {
        for (let i = 0; i < sim.lanterns.length; i++) {
          const lan = sim.lanterns[i];
          if (Math.abs(lan.angle) > 0.02 || Math.abs(lan.vel) > 0.1) {
            // A slow, heaviness-tuned spring: the lantern settles in about a
            // second and never swings past the small clamp below.
            const spring = -34 * lan.angle;
            lan.vel = (lan.vel + spring * dt) * Math.pow(0.2, dt);
            lan.angle = clamp(lan.angle + lan.vel * dt, -6, 6);
            lan.el.setAttribute("transform", `rotate(${lan.angle.toFixed(2)})`);
          } else if (lan.angle !== 0) {
            lan.angle = 0;
            lan.vel = 0;
            lan.el.setAttribute("transform", "rotate(0)");
          }
        }
      }

      if (isSnowSurface(sim.season) && sim.icicles.length > 0) {
        for (let i = 0; i < sim.icicles.length; i++) {
          let h = sim.iceHealth[i];
          if (h < 1) {
            h = Math.min(1, h + dt * 0.09);
            sim.iceHealth[i] = h;
          }
          const g = icicleRefs.current[i];
          if (g) {
            const sway = Math.sin(now * 0.0018 + sim.icicles[i].phase) * 1.3;
            const sy = h <= 0.02 ? 0 : h;
            const sx = 0.72 + 0.28 * h;
            g.style.opacity = h <= 0.02 ? "0" : String(0.25 + 0.75 * h);
            g.style.transform = `scale(${sx.toFixed(3)}, ${sy.toFixed(3)}) rotate(${sway.toFixed(2)}deg)`;
          }
        }
      }

      const resetBottom = sim.h + 44;

      for (let i = 0; i < MAX_FALLING; i++) {
        const p = sim.falling[i];
        const el = fallingRefs.current[i];
        if (!p.active || !el) {
          if (el) el.style.opacity = "0";
          continue;
        }

        p.swayPhase += dt * (sim.season === "leaves" ? 2.1 : 1.7);
        const swayX = p.swayAmp > 0 ? Math.sin(p.swayPhase) * p.swayAmp : 0;
        const prevY = p.y;
        p.x += (p.vx + swayX) * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;

        if (isSnowSurface(sim.season) && sim.bins.length > 0) {
          // Flakes only pile on the ridge that is actually on screen: the top
          // border for the dock, the free bottom border for the top notch.
          const ridgeY = sim.ridgeEdge === "bottom" ? sim.h : 0;
          const hitRidge = p.y >= ridgeY - 6 && p.y <= ridgeY + 5;
          const cornerMargin = Math.max(sim.corners.tl, sim.corners.tr) * 0.68;
          if (hitRidge && p.x > cornerMargin && p.x < sim.w - cornerMargin && Math.random() < 0.45) {
            const bIdx = clamp(Math.round((p.x / sim.w) * (sim.bins.length - 1)), 2, sim.bins.length - 3);
            // Slow accumulation: a dusting thickens into a full bank over a few
            // minutes, so the growth is something to watch instead of a burst.
            const cap = DRIFT_FULL * (0.92 + 0.08 * seededNoise(bIdx, 997));
            if (sim.bins[bIdx] < cap) {
              sim.bins[bIdx] = Math.min(cap, sim.bins[bIdx] + 0.4);
              sim.bins[bIdx - 1] = Math.min(cap, sim.bins[bIdx - 1] + 0.22);
              sim.bins[bIdx + 1] = Math.min(cap, sim.bins[bIdx + 1] + 0.22);
              sim.bins[bIdx - 2] = Math.min(cap, sim.bins[bIdx - 2] + 0.1);
              sim.bins[bIdx + 2] = Math.min(cap, sim.bins[bIdx + 2] + 0.1);
              sim.dirtyDrift = true;
            }
            // Recycle the flake above the surface so it keeps falling onto the ridge.
            p.y = ridgeY - 24 - Math.random() * 40;
            p.x = Math.random() * sim.w;
          }
        } else if (
          sim.season === "leaves" ||
          sim.season === "blossom" ||
          sim.season === "marble"
        ) {
          // A leaf that reaches the ridge tips over and stays. Most keep falling
          // past it, so the surface still looks exactly as it always did; the few
          // that settle gather at one of a handful of spots along the edge, which
          // is how real piles form — in heaps, never in an even band.
          const ridgeY = sim.ridgeEdge === "bottom" ? sim.h : 0;
          const crossed = prevY < ridgeY && p.y >= ridgeY - 1;
          if (crossed && sim.heapable && p.x > 10 && p.x < sim.w - 10 && Math.random() < 0.9) {
            // Leaves gather into several separate drifts, not one heap. The
            // edge is divided into lobes; each leaf is pulled toward its
            // segment's heart, which sits a little off-centre, and each lobe
            // has its own depth (some are shallow scuffs, some are tall piles
            // to jump into). Bare gaps between lobes keep it natural.
            const siteCount = clamp(Math.round(sim.w / 210), 3, 8);
            const step = sim.w / siteCount;
            const siteIdx = clamp(Math.floor(p.x / step), 0, siteCount - 1);
            const heart = (siteIdx + 0.5) * step + (seededNoise(siteIdx, 733) - 0.5) * step * 0.55;
            const siteX = heart + (Math.random() - 0.5) * 22;
            const fullness = 0.25 + 0.75 * seededNoise(siteIdx, 911);
            const cap = Math.round(5 + fullness * 10);
            let near = 0;
            for (let k = 0; k < sim.pile.length; k++) {
              const other = sim.pile[k];
              if (other.active && Math.abs(other.x - siteX) < 26) near++;
            }
            if (near < cap) {
              pileLeaf(
                sim.pile,
                sim.ridgeEdge,
                sim.w,
                sim.h,
                clamp(siteX, 6, sim.w - 6),
                2 + ((Math.random() * 3) | 0)
              );
            }
            p.y = sim.ridgeEdge === "bottom" ? ridgeY + 20 + Math.random() * 40 : -24 - Math.random() * 40;
            p.x = Math.random() * sim.w;
          }
        } else if (sim.season === "rain" && p.y >= 0 && p.y <= 3 && p.x >= 0 && p.x <= sim.w && Math.random() < 0.08) {
          for (let r = 0; r < MAX_RIPPLES; r++) {
            const rp = sim.ripples[r];
            if (!rp.active) {
              rp.active = true;
              rp.x = p.x;
              rp.y = 0;
              rp.age = 0;
              rp.maxAge = 0.55;
              rp.maxR = 9;
              break;
            }
          }
        }

        if (p.y > resetBottom || p.x < -36 || p.x > sim.w + 36) {
          p.x = Math.random() * sim.w;
          p.y = -20 - Math.random() * 55;
        } else if (
          PET_SYSTEM_ENABLED &&
          sim.crab.active &&
          sim.season &&
          sim.season !== "snow" &&
          sim.season !== "marble" &&
          sim.crab.mood === "roam"
        ) {
          const petY = sim.ridgeEdge === "bottom" ? sim.h : 0;
          if (Math.abs(p.x - sim.crab.x) < 13 && Math.abs(p.y - petY) < 11 && Math.random() < 0.22) {
            p.x = Math.random() * sim.w;
            p.y = -20 - Math.random() * 55;
            sim.crab.hopVy = -68;
            sim.crab.hopY = -1;
            sim.crab.scaleBoost = 0.12;
          }
        }

        const fadeY = p.y < -12 ? clamp((p.y + 50) / 38, 0, 1) : p.y > sim.h + 18 ? clamp((resetBottom - p.y) / 26, 0, 1) : 1;
        el.style.opacity = (p.alpha * fadeY).toFixed(2);
        el.style.transform =
          sim.season === "rain"
            ? `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) rotate(9deg) scale(${p.scale.toFixed(2)})`
            : `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) rotate(${p.rot.toFixed(0)}deg) scale(${p.scale.toFixed(2)})`;
      }

      if (isSnowSurface(sim.season) && sim.dirtyDrift) {
        sim.dirtyDrift = false;
        const { fill, crest } = buildSnowDriftPath(
          sim.bins,
          sim.profile,
          sim.w,
          sim.h,
          sim.corners,
          sim.ridgeEdge
        );
        if (driftPathRef.current) driftPathRef.current.setAttribute("d", fill);
        if (driftShadowRef.current) driftShadowRef.current.setAttribute("d", fill);
        if (driftShineRef.current) driftShineRef.current.setAttribute("d", crest);
      }

      for (let i = 0; i < MAX_SCATTERED; i++) {
        const sp = sim.scattered[i];
        const el = scatteredRefs.current[i];
        if (!sp.active || !el) {
          if (el) el.style.opacity = "0";
          continue;
        }

        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          sp.active = false;
          el.style.opacity = "0";
          continue;
        }

        const grav = sp.kind === "shard" ? 310 : sp.kind === "droplet" ? 270 : 155;
        sp.vy += grav * dt;
        sp.vx *= 1 - 0.9 * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.rot += sp.vr * dt;

        const t = sp.life / sp.maxLife;
        const alpha = clamp(1 - t * t, 0, 1);
        el.dataset.kind = sp.kind;
        el.dataset.variant = String(sp.variant);
        el.style.opacity = alpha.toFixed(2);
        el.style.transform = `translate3d(${sp.x.toFixed(1)}px, ${sp.y.toFixed(1)}px, 0) rotate(${sp.rot.toFixed(0)}deg) scale(${(sp.scale * (1 - 0.25 * t)).toFixed(2)})`;
      }

      for (let i = 0; i < MAX_RIPPLES; i++) {
        const rp = sim.ripples[i];
        const el = rippleRefs.current[i];
        if (!rp.active || !el) {
          if (el) el.style.opacity = "0";
          continue;
        }

        rp.age += dt;
        if (rp.age >= rp.maxAge) {
          rp.active = false;
          el.style.opacity = "0";
          continue;
        }

        const p = rp.age / rp.maxAge;
        const rad = rp.maxR * p;
        el.style.opacity = ((1 - p) * 0.55).toFixed(2);
        el.style.transform = `translate3d(${rp.x.toFixed(1)}px, ${rp.y.toFixed(1)}px, 0) scale(${(rad / 10).toFixed(2)}, ${(rad / 24).toFixed(2)})`;
      }

      // ---- The heap of leaves on the ridge --------------------------------
      for (let i = 0; i < MAX_PILE; i++) {
        const leaf = sim.pile[i];
        const el = pileRefs.current[i];
        if (!el) continue;
        if (!leaf.active) {
          if (el.style.opacity !== "0") el.style.opacity = "0";
          continue;
        }
        leaf.age += dt;
        const kind =
          sim.season === "blossom" ? "petal" : sim.season === "marble" ? "marble" : "leaf";
        const variant = String(leaf.variant);
        if (el.dataset.kind !== kind) el.dataset.kind = kind;
        if (el.dataset.variant !== variant) el.dataset.variant = variant;
        // A heap can outlive a width change (collapsed pill → expanded panel) or
        // a theme switch, and the stored lift is absolute. Clamp both here so a
        // stale leaf can never hang off the bar or stack into a tower: the
        // surface shows a shallow bank, never a column.
        const maxLift = PILE_HEIGHT * 1.45;
        const lift =
          sim.ridgeEdge === "bottom"
            ? clamp(leaf.y - sim.h, 0, maxLift)
            : clamp(-leaf.y, 0, maxLift);
        const drawY = sim.ridgeEdge === "bottom" ? sim.h + lift : -lift;
        const drawX = clamp(leaf.x, 4, Math.max(4, sim.w - 4));
        // A leaf fades in where it lands instead of popping into the heap.
        el.style.opacity = Math.min(1, leaf.age * 5).toFixed(2);
        el.style.transform =
          `translate3d(${drawX.toFixed(1)}px, ${drawY.toFixed(1)}px, 0) ` +
          `rotate(${leaf.rot.toFixed(0)}deg) scale(${leaf.scale.toFixed(2)})`;
      }

      // ---- The snowball the pointer rolls ---------------------------------
      const c = sim.clump;
      const clumpEl = clumpRef.current;
      const ridgeY = sim.ridgeEdge === "bottom" ? sim.h : 0;
      // The bank always grows *upwards*: above the top border on the dock,
      // inside the band from its bottom border on the notch. The ball therefore
      // always rolls on top of the snow, never underneath the surface.
      const outward: 1 | -1 = -1;
      if (c.cooldown > 0) c.cooldown = Math.max(0, c.cooldown - dt);

      if (c.active && clumpEl) {
        // Roll, do not teleport: the ball chases the hand and spins by the
        // distance it actually covered, so a fast sweep reads as a ball rolling
        // along the edge instead of one blinking from spot to spot.
        const rolledBefore = c.x;
        const b = stepClump(c, now, dt, ridgeY, outward, SNOWMAN_MIN_MASS);
        const dist = b.dist;
        const rolled = c.x - rolledBefore;
        const rad = b.radius;

        if (c.mass > 0.25 && dist > 0.4 && Math.random() < 0.25) {
          // A crumb of snow left behind by the ball.
          spawnScattered(sim, "snow", c.x - Math.sign(rolled) * rad * 0.7, c.y, -rolled * 6, -4, 1);
        }

        // Kar topu yuvarlandıkça tam altındaki kar birikintisini toplasın
        if (dist > 0.3 && isSnowSurface(sim.season) && sim.bins.length > 0) {
          const idxCenter = (c.x / sim.w) * (sim.bins.length - 1);
          const rBins = clamp(Math.round(rad / DRIFT_BIN_PX), 3, 8);
          const floor = DRIFT_FULL * 0.03;
          for (let k = -rBins; k <= rBins; k++) {
            const idx = Math.round(idxCenter + k);
            if (idx < 0 || idx >= sim.bins.length) continue;
            const falloff = 1 - Math.abs(k) / (rBins + 1);
            const drop = Math.max(0, sim.bins[idx] - floor) * Math.min(0.65, dist * 0.08) * falloff;
            if (drop > 0) {
              sim.bins[idx] -= drop;
              sim.dirtyDrift = true;
            }
          }
        }

        // The ball is held while the hand is on the ridge and set down only
        // after the hand has been away (or still) for a moment — see
        // `clumpSim`. Vanishing under a parked cursor looked broken; so did a
        // ball that stayed stuck there forever.
        if (b.release) {
          // The first free pedestal on this surface. Two can stand side by side;
          // a third full ball simply melts away instead of pushing one out.
          const slot = sim.snowmen.find((s) => !s.active);
          const worthSnowman =
            SNOWMAN_ENABLED &&
            sim.snowmanUnlocked &&
            isSnowSurface(sim.season) &&
            !!slot &&
            // The notch band is short: there has to be room to stack three
            // balls standing up from its floor, otherwise the ball just goes
            // back into the bank.
            sim.h >= 34 &&
            c.mass >= SNOWMAN_MIN_MASS;
          if (worthSnowman && slot) {
            // A full ball is not thrown away: it is set down on the ridge and
            // the snowman is stacked out of it.
            slot.active = true;
            slot.build = 0;
            slot.alpha = 0;
            let sx = clamp(c.x, 26, Math.max(26, sim.w - 26));
            // Do not stack the second snowman on top of the first: if the ball
            // was released next to the one already standing, nudge it to the
            // free side so both are visible and clickable.
            for (const other of sim.snowmen) {
              if (other === slot || !other.active) continue;
              if (Math.abs(other.x - sx) < 32) {
                const right = other.x + 34;
                const left = other.x - 34;
                sx = right <= sim.w - 26 ? right : left;
              }
            }
            slot.x = clamp(sx, 26, Math.max(26, sim.w - 26));
            spawnScattered(sim, "snow", c.x, c.y, 0, -34, 3);
          } else {
            // A ball that never filled up just melts away where it was rolled.
            // Nothing is added back to the drift: the bank keeps exactly the
            // level it had, which is what makes a sweep feel free.
            const fullBall = isSnowSurface(sim.season) && c.mass >= SNOWMAN_MIN_MASS;
            if (fullBall && sim.ridgeEdge === "top") {
              // A full ball and no snowman licence: tip it over the front edge
              // and let it fall off the bar. Still fun, and it keeps the paid
              // part exactly at "the snowman gets built".
              for (let i = 0; i < sim.pop.length; i++) {
                const pc = sim.pop[i];
                if (pc.active) continue;
                pc.active = true;
                pc.kind = "ball";
                pc.x = c.x;
                pc.y = c.y;
                pc.vx = (Math.random() - 0.5) * 26;
                pc.vy = 40 + Math.random() * 30;
                pc.rot = Math.random() * 360;
                pc.vr = (Math.random() - 0.5) * 220;
                pc.size = clamp(c.mass * 10, 9, 16);
                pc.landed = false;
                pc.bounces = 0;
                pc.rest = 0;
                pc.alpha = 1;
                pc.dropOff = true;
                break;
              }
            } else if (c.mass > 0.1) {
              spawnScattered(sim, "snow", c.x, c.y, 0, -20, 1);
            }
          }
          c.active = false;
          c.mass = 0;
          c.alpha = 0;
          c.cooldown = CLUMP_COOLDOWN;
        }

        if (c.active) {
          // Its size already tells how much it has picked up, so the ball is
          // simply faded in: multiplying the fade by the mass made a fresh ball
          // flicker at a quarter opacity.
          c.alpha = Math.min(1, c.alpha + dt * 6);
          clumpEl.style.opacity = c.alpha.toFixed(2);
          clumpEl.style.transform =
            `translate3d(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px, 0) ` +
            `rotate(${c.rot.toFixed(0)}deg) ` +
            `scale(${(rad / 10).toFixed(3)}, ${(rad / 10).toFixed(3)})`;
          clumpEl.style.setProperty("--clump-mass", c.mass.toFixed(3));
          for (let k = 0; k < MAX_CLUMP_PARTS; k++) {
            const part = clumpPartRefs.current[k];
            if (!part) continue;
            // Crumbs emerge one by one as the ball grows.
            part.style.opacity = c.mass > 0.16 + k * 0.095 ? "1" : "0";
          }
        } else {
          clumpEl.style.opacity = "0";
        }
      } else if (clumpEl) {
        clumpEl.style.opacity = "0";
      }

      // ---- The snowmen a full ball turns into ------------------------------
      // Built once and then they stay where they were built: no timer melts
      // them. Each surface can hold two.
      for (let si = 0; si < SNOWMAN_MAX; si++) {
        const sm = sim.snowmen[si];
        const snowmanEl = snowmanRefs.current[si];
        if (!snowmanEl) continue;
        // A season switch or a surface too small to hold it may have invalidated
        // it.
        if (sm.active && (!isSnowSurface(sim.season) || sim.w < 60 || sim.h < 34)) {
          sm.active = false;
          sm.alpha = 0;
        }
        if (!sm.active) {
          snowmanEl.style.opacity = "0";
          snowmanEl.style.pointerEvents = "none";
          if (snowmanEl.dataset.live !== "0") {
            snowmanEl.dataset.live = "0";
            window.dispatchEvent(new Event("kiro-snowman-change"));
          }
          continue;
        }
        if (sm.build < 1) sm.build = Math.min(1, sm.build + dt / SNOWMAN_BUILD);
        sm.alpha = Math.min(1, sm.alpha + dt * 4);
        // Feet stay on the snow, recomputed every frame: the surface can
        // resize under it, and the snowman has to keep its footing. On a top
        // ridge (the dock and the bottom-right pill) it stands up in the open
        // air above the surface; on the notch's bottom ridge it stands inside
        // the band, on the bank along its floor. `.season-snowman` is anchored
        // by its feet, so a smaller scale keeps them planted.
        const topRidge = sim.ridgeEdge === "top";
        sm.y = topRidge ? 2 : sim.h - 2;
        sm.x = clamp(sm.x, 26, Math.max(26, sim.w - 26));
        // 46 px tall at full size: shrink it to the band it stands in, so the
        // hat never pokes out of a short notch.
        const fit = topRidge ? 1 : clamp((sim.h - 8) / 46, 0.42, 1);

        snowmanEl.style.opacity = clamp(sm.alpha, 0, 1).toFixed(2);
        // Only a finished snowman is clickable.
        const live = sm.build >= 0.98;
        snowmanEl.style.pointerEvents = live ? "auto" : "none";
        // The dock reads this to grow its clickable area over the snowman:
        // the window ignores the cursor everywhere above the bar otherwise.
        const liveAttr = live ? "1" : "0";
        if (snowmanEl.dataset.live !== liveAttr) {
          snowmanEl.dataset.live = liveAttr;
          window.dispatchEvent(new Event("kiro-snowman-change"));
        }
        const sfit = fit * (0.86 + 0.14 * Math.min(1, sm.alpha));
        snowmanEl.style.transform =
          `translate3d(${sm.x.toFixed(1)}px, ${sm.y.toFixed(1)}px, 0) ` +
          `scale(${sfit.toFixed(3)})`;
        // Balls are stacked bottom-up: each one grows out of the one below.
        const p = sm.build;
        snowmanEl.style.setProperty("--p0", clamp(p / 0.34, 0, 1).toFixed(3));
        snowmanEl.style.setProperty("--p1", clamp((p - 0.22) / 0.34, 0, 1).toFixed(3));
        snowmanEl.style.setProperty("--p2", clamp((p - 0.5) / 0.5, 0, 1).toFixed(3));
      }

      // ---- Unified Theme Pet System (Dock + Notch, with cross-window travel) ---
      const petEl = petRef.current;
      const pSeason = sim.petSeason;
      const hasThemePet =
        sim.petAllowed &&
        pSeason !== null &&
        (sim.petPreview || (pSeason !== "snow" && pSeason !== "marble")) &&
        sim.w > 120;
      if (hasThemePet && petEl) {
        const cr = sim.crab;
        const brain = brainRef.current;
        const nowSec = now / 1000;
        const isFlyer = pSeason === "blossom" || pSeason === "gilded" || pSeason === "helios" || pSeason === "minecraft";
        const isHopper = pSeason === "rain";
        const edgeSign = sim.ridgeEdge === "bottom" ? -1 : 1;

        // A notification arrives once and the pet jumps once: mark it as read so
        // the flag does not retrigger every frame.
        if (brain.notifyAt > 0 && brain.notifyAt !== brain.notifyHandled) {
          brain.notifyHandled = brain.notifyAt;
          if (!perchedRef.current && cr.active) {
            cr.hopVy = -180;
            cr.hopY = -2;
            cr.scaleBoost = 0.24;
            cr.mood = "alert";
            cr.moodTimer = 1.5;
            cr.pauseTimer = 0;
          }
        }

        // Sleep: a long stretch with no keyboard or mouse, or a late night with
        // only a short pause. Any pointer activity wakes it for a few seconds.
        if (cr.awakeFor > 0) cr.awakeFor = Math.max(0, cr.awakeFor - dt);
        const sleepyNow =
          !perchedRef.current &&
          cr.awakeFor <= 0 &&
          (brain.idleSecs >= 180 || (brain.night && brain.idleSecs >= 75));
        if (sleepyNow && !cr.sleeping) {
          cr.sleeping = true;
          cr.mood = "roam";
          cr.moodTimer = 0;
          cr.hopY = 0;
          cr.hopVy = 0;
        } else if (!sleepyNow && cr.sleeping) {
          cr.sleeping = false;
        }

        const hot = brain.cpu >= 85 || brain.ram >= 92;
        const lowBattery = brain.battery !== null && brain.battery <= 20 && !brain.charging;
        const cheer = happinessLevel(brain.happiness);

        // Ambient moods only take over while the pet is simply roaming, so a
        // freshly petted or startled pet is never cut off mid-reaction.
        if (!cr.sleeping && cr.active && !perchedRef.current && cr.mood === "roam" && cr.moodTimer === 0) {
          if (hot && nowSec - brain.lastSweatAt > 42) {
            brain.lastSweatAt = nowSec;
            cr.mood = "sweat";
            cr.moodTimer = 2.2;
            cr.pauseTimer = Math.max(cr.pauseTimer, 0.7);
          } else if (lowBattery && nowSec - brain.lastYawnAt > 55) {
            brain.lastYawnAt = nowSec;
            cr.mood = "tired";
            cr.moodTimer = 2.4;
            cr.pauseTimer = Math.max(cr.pauseTimer, 1.1);
          } else if (brain.morning && nowSec - brain.lastYawnAt > 95) {
            brain.lastYawnAt = nowSec;
            cr.mood = "tired";
            cr.moodTimer = 1.6;
          } else if (cheer > 0.72 && nowSec - brain.lastHappyAt > 70) {
            brain.lastHappyAt = nowSec;
            cr.mood = "happy";
            cr.moodTimer = 1.3;
            cr.hopVy = -80;
            cr.hopY = -0.5;
            cr.scaleBoost = 0.1;
          }
        }

        if (cr.petCooldown > 0) cr.petCooldown = Math.max(0, cr.petCooldown - dt);
        if (cr.scaleBoost > 0) cr.scaleBoost = Math.max(0, cr.scaleBoost - dt * 0.9);
        if (cr.moodTimer > 0) {
          cr.moodTimer = Math.max(0, cr.moodTimer - dt);
          if (cr.moodTimer === 0) {
            cr.mood = "roam";
            cr.webDropY = 0;
          }
        }

        // If pet transferred out to the other window and no ack arrived, bring it back.
        if (!cr.active && cr.transferOutTimer > 0) {
          cr.transferOutTimer -= dt;
          if (cr.transferOutTimer <= 0) {
            cr.active = true;
            cr.transferOutTimer = 0;
            cr.roamTime = 0;
            cr.dir = cr.dir === 1 ? -1 : 1;
            cr.hopVy = -95;
            cr.hopY = -1;
          }
        } else if (!cr.active && cr.transferOutTimer === 0 && !(sim.petSurface === "both" && !openBottom)) {
          cr.active = true;
          cr.x = Math.max(24, Math.min(sim.w - 24, sim.w * (openBottom ? 0.35 : 0.5)));
          cr.dir = 1;
          cr.pauseTimer = 0;
          cr.hopY = 0;
          cr.hopVy = 0;
          cr.roamTime = 0;
        }

        if (cr.active) {
          cr.roamTime += dt;
          const tiredSlow = lowBattery ? 0.6 : 1;
          const speedMult = (cr.mood === "alert" ? 1.75 : cr.mood === "happy" ? 1.25 : cr.mood === "sweat" ? 0.85 : 1) * tiredSlow;
          const baseSpeed = (pSeason === "venom" ? 34 : isFlyer ? 28 : isHopper ? 18 : 22) * speedMult;

          if (cr.sleeping) {
            // Asleep: stays exactly where it stopped, breathing only.
            cr.x = clamp(cr.x, 22, Math.max(22, sim.w - 22));
          } else if (cr.mood === "curled") {
            // Curled hedgehog stays put until timer finishes
            cr.x = clamp(cr.x, 22, Math.max(22, sim.w - 22));
          } else if (cr.pauseTimer > 0) {
            cr.x = clamp(cr.x, 22, Math.max(22, sim.w - 22));
            cr.pauseTimer = Math.max(0, cr.pauseTimer - dt);
          } else {
            cr.x += cr.dir * baseSpeed * dt;
            cr.walkPhase += dt * (isFlyer ? 9 : 11) * speedMult;
            if (isHopper && cr.hopY === 0 && Math.random() < dt * 0.85) {
              cr.hopVy = -95;
              cr.hopY = -0.5;
            }
            const minX = 22;
            const maxX = Math.max(minX + 10, sim.w - 22);
            if (cr.x <= minX || cr.x >= maxX) {
              const hitDir: 1 | -1 = cr.x <= minX ? -1 : 1;
              cr.x = cr.x <= minX ? minX : maxX;
              // After roaming ~26s, attempt to cross to the other surface (Dock <-> Notch) if both enabled
              if (cr.roamTime > 26 && sim.petSurface === "both") {
                cr.active = false;
                cr.transferOutTimer = 0.65;
                cr.roamTime = 0;
                emit("kiro-pet-transfer", {
                  from: surfaceId,
                  to: openBottom ? "notch" : "dock",
                  season: pSeason,
                  dir: hitDir === -1 ? -1 : 1,
                }).catch(() => {});
              } else {
                cr.dir = hitDir === -1 ? 1 : -1;
                cr.pauseTimer = 0.6 + Math.random() * 1.1;
              }
            } else if (Math.random() < dt * 0.16) {
              cr.pauseTimer = 0.8 + Math.random() * 1.6;
              if (Math.random() < 0.45) cr.dir = cr.dir === 1 ? -1 : 1;
            }
          }

          if (cr.hopY < 0 || cr.hopVy !== 0) {
            cr.hopVy += 420 * dt;
            cr.hopY += cr.hopVy * dt;
            if (cr.hopY >= 0) {
              cr.hopY = 0;
              cr.hopVy = 0;
            }
          }

          if (cr.active) {
            const resting = cr.sleeping || (cr.pauseTimer > 0 && cr.hopY === 0) || cr.mood === "curled";
            const tiltDeg = resting ? 0 : Math.sin(cr.walkPhase) * (isFlyer ? 7 : 5);
            const rawBobY = isFlyer
              ? -5 - Math.sin(cr.walkPhase * 0.8) * 3.2
              : resting
              ? 0
              : -Math.abs(Math.sin(cr.walkPhase)) * 1.6;
            const totalY = (cr.hopY + rawBobY) * edgeSign + (cr.mood === "webdrop" ? cr.webDropY * edgeSign : 0);
            const faceFlip =
              pSeason === "leaves" ||
              pSeason === "bordeaux" ||
              pSeason === "rain" ||
              pSeason === "gilded" ||
              pSeason === "helios" ||
              pSeason === "blossom" ||
              pSeason === "minecraft" ||
              pSeason === "rdr"
                ? cr.dir
                : 1;
            const sc = (1 + cr.scaleBoost) * sim.petScale;
            if (petEl.dataset.live !== "1") {
              petEl.dataset.live = "1";
              window.dispatchEvent(new Event("kiro-snowman-change"));
            }
            petEl.classList.toggle("is-happy", cr.mood === "happy");
            petEl.classList.toggle("is-alert", cr.mood === "alert");
            petEl.classList.toggle("is-curled", cr.mood === "curled");
            petEl.classList.toggle("is-tongue", cr.mood === "tongue");
            petEl.classList.toggle("is-webdrop", cr.mood === "webdrop");
            petEl.classList.toggle("is-sweat", cr.mood === "sweat");
            petEl.classList.toggle("is-tired", cr.mood === "tired");
            petEl.classList.toggle("is-sleep", cr.sleeping);
            petEl.style.opacity = perchedRef.current ? "0" : "1";
            petEl.style.pointerEvents = perchedRef.current ? "none" : "";
            petEl.style.transform = `translate3d(${cr.x.toFixed(1)}px, ${totalY.toFixed(1)}px, 0) scale(${(faceFlip * sc).toFixed(3)}, ${sc.toFixed(3)}) rotate(${tiltDeg.toFixed(1)}deg)`;
          } else {
            if (petEl.dataset.live !== "0") {
              petEl.dataset.live = "0";
              window.dispatchEvent(new Event("kiro-snowman-change"));
            }
            petEl.style.opacity = "0";
          }
        } else {
          if (petEl.dataset.live !== "0") {
            petEl.dataset.live = "0";
            window.dispatchEvent(new Event("kiro-snowman-change"));
          }
          petEl.style.opacity = "0";
        }
      } else if (petEl) {
        if (petEl.dataset.live !== "0") {
          petEl.dataset.live = "0";
          window.dispatchEvent(new Event("kiro-snowman-change"));
        }
        petEl.style.opacity = "0";
      }

      for (let i = 0; i < MAX_POP_PIECES; i++) {
        const pc = sim.pop[i];
        const el = popRefs.current[i];
        if (!el) continue;
        if (!pc.active) {
          if (el.style.opacity !== "0") el.style.opacity = "0";
          continue;
        }
        if (!pc.landed) {
          pc.vy += POP_GRAVITY * dt;
          pc.x += pc.vx * dt;
          pc.y += pc.vy * dt;
          pc.rot += pc.vr * dt;
          // The ridge is the ground: above the bar on the dock, the band's floor
          // on the notch. The pieces fall onto it and sit there.
          const ground = (sim.ridgeEdge === "top" ? 0 : sim.h) - pc.size * 0.3;
          if (pc.dropOff) {
            // Snowball pushed off the bar: nothing catches it, it just keeps
            // falling out of the window while it fades.
            if (pc.y > sim.h + 26) {
              pc.alpha -= dt * 2.2;
              if (pc.alpha <= 0) {
                pc.active = false;
                el.style.opacity = "0";
                continue;
              }
            }
          } else if (pc.y >= ground && pc.vy > 0) {
            pc.y = ground;
            if (pc.bounces < 1 && pc.vy > 130) {
              pc.bounces++;
              pc.vy = -pc.vy * 0.32;
              pc.vx *= 0.55;
            } else {
              pc.landed = true;
              pc.vy = 0;
              pc.vx *= 0.4;
              pc.rest = pc.kind === "ball" ? POP_REST_BALL : POP_REST_CLOTH;
            }
          }
        } else {
          pc.x += pc.vx * dt;
          pc.vx *= 1 - Math.min(1, 3 * dt);
          pc.rest -= dt;
          if (pc.rest <= 0) pc.alpha -= dt * 2.4;
          if (pc.alpha <= 0) {
            pc.active = false;
            el.style.opacity = "0";
            continue;
          }
        }
        // Out of the frame on either side: let it go.
        if (pc.x < -40 || pc.x > sim.w + 40) {
          pc.active = false;
          el.style.opacity = "0";
          continue;
        }
        if (el.dataset.kind !== pc.kind) el.dataset.kind = pc.kind;
        el.style.opacity = clamp(pc.alpha, 0, 1).toFixed(2);
        el.style.transform =
          `translate3d(${pc.x.toFixed(1)}px, ${pc.y.toFixed(1)}px, 0) ` +
          `rotate(${pc.rot.toFixed(0)}deg)`;
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [season, effectivePaused, edge, openBottom]);

  /**
   * Clicking a finished snowman bursts it apart. The three balls fly out and
   * come down as snow, the scarf and hat drop onto the bar and sit there for a
   * moment before they disappear, and the snow goes back into the bank instead
   * of vanishing with it.
   */
  /** Clicking any theme pet triggers a rich theme-specific reaction + particle burst. */
  const pokePet = () => {
    const sim = simRef.current;
    const cr = sim.crab;
    const pSeason = sim.petSeason;
    if (!sim.petAllowed || !pSeason || pSeason === "snow" || !cr.active) return;
    // Petting wakes it and makes it a little happier. No feeding timer, no
    // punishment: happiness only drifts down slowly while nobody plays.
    cr.sleeping = false;
    cr.awakeFor = 12;
    const nextHappiness = addHappiness(4);
    setHappiness(nextHappiness);
    cr.hopVy = -155;
    cr.hopY = -1;
    cr.pauseTimer = 0;
    cr.dir = cr.dir === 1 ? -1 : 1;
    cr.scaleBoost = 0.22;
    if (pSeason === "rain") {
      cr.mood = "tongue";
      cr.moodTimer = 0.65;
    } else if (pSeason === "venom") {
      cr.mood = "webdrop";
      cr.moodTimer = 1.5;
      cr.webDropY = 16;
    } else if (pSeason === "leaves") {
      cr.mood = "curled";
      cr.moodTimer = 1.5;
      cr.pauseTimer = 1.5;
    } else if (pSeason === "wave") {
      cr.mood = "alert";
      cr.moodTimer = 1.1;
    } else {
      cr.mood = "happy";
      cr.moodTimer = 1.25;
    }
    const kind: ScatteredParticle["kind"] =
      pSeason === "wave" || pSeason === "rain" ? "droplet"
      : pSeason === "leaves" ? "leaf"
      : pSeason === "blossom" ? "petal"
      : pSeason === "venom" || pSeason === "tentacle" ? "ink"
      : pSeason === "bordeaux" ? "wine"
      : "spark";
    const burstY = sim.ridgeEdge === "bottom" ? sim.h : 0;
    const burstVy = sim.ridgeEdge === "bottom" ? 55 : -55;
    spawnScattered(sim, kind, cr.x, burstY, -cr.dir * 38, burstVy, 7);
  };

  const burstSnowman = (index: number) => {
    const sim = simRef.current;
    const sm = sim.snowmen[index];
    if (!sm || !sm.active || sm.build < 0.98) return;

    const x = sm.x;
    const y = sm.y;
    const pieces: { kind: "ball" | "hat" | "scarf"; oy: number; size: number }[] = [
      { kind: "ball", oy: -10, size: 11 },
      { kind: "ball", oy: -23, size: 9 },
      { kind: "ball", oy: -33, size: 7 },
      { kind: "hat", oy: -40, size: 10 },
      { kind: "scarf", oy: -26, size: 10 },
    ];

    for (let i = 0; i < pieces.length; i++) {
      const pc = sim.pop[i];
      const spec = pieces[i];
      // Mirrored left/right, so the burst opens like a flower instead of all
      // five pieces leaving in the same direction.
      const dir = i % 2 === 0 ? 1 : -1;
      pc.active = true;
      pc.kind = spec.kind;
      pc.x = x;
      pc.y = y + spec.oy;
      pc.size = spec.size;
      pc.vx = dir * (46 + Math.random() * 64);
      pc.vy = -(120 + Math.random() * 110);
      pc.rot = Math.random() * 360;
      pc.vr = dir * (170 + Math.random() * 220);
      pc.landed = false;
      pc.bounces = 0;
      pc.rest = 0;
      pc.alpha = 1;
    }

    // A puff of snow where it stood. The bank itself is left exactly as it is:
    // the snow level on the bar must not change, however much is played with.
    spawnScattered(sim, "snow", x, y - 24, 0, -46, 6);
    spawnScattered(sim, "snow", x - 7, y - 12, -70, -18, 4);
    spawnScattered(sim, "snow", x + 7, y - 12, 70, -18, 4);

    sm.active = false;
    sm.build = 0;
    sm.alpha = 0;
  };

  if (!season) return null;

  return (
    <div
      ref={layerRef}
      className={`season-layer season-${season} ${edge === "bottom" ? "season-edge-bottom" : "season-edge-top"} ${paused ? "is-paused" : ""} ${className ?? ""}`}
      style={{ "--season-radius": `${radius}px` } as React.CSSProperties}
      aria-hidden="true"
    >
      {isSnowSurface(season) && frostSpreadEnabled && geom.w > 0 && (
        <canvas ref={frostCanvasRef} className="season-frost-canvas" />
      )}
      {geom.w > 0 && geom.h > 0 && !isSnowSurface(season) && (
        <svg
          ref={perimeterSvgRef}
          className="season-perimeter"
          viewBox={`${-PERIM_PAD} ${-PERIM_PAD} ${geom.w + PERIM_PAD * 2} ${geom.h + PERIM_PAD * 2}`}
          style={{
            left: -PERIM_PAD,
            top: -PERIM_PAD,
            width: geom.w + PERIM_PAD * 2,
            height: geom.h + PERIM_PAD * 2,
          }}
        >
          <g ref={perimeterGroupRef} dangerouslySetInnerHTML={{ __html: perimeterMarkup }} />
        </svg>
      )}

      {isSnowSurface(season) && geom.w > 0 && (
        <svg
          ref={snowSvgRef}
          className="season-snow-svg"
          viewBox={`0 -24 ${geom.w} ${geom.h + 48}`}
          style={{
            top: -24,
            left: 0,
            width: geom.w,
            height: geom.h + 48,
          }}
        >
          <defs>
            <linearGradient id={snowGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="58%" stopColor="#f6fbff" stopOpacity="1" />
              <stop offset="100%" stopColor="#dcefff" stopOpacity="0.97" />
            </linearGradient>
            <linearGradient id={iceGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.96" />
              <stop offset="50%" stopColor="#e8f5ff" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#a9d4f7" stopOpacity="0.6" />
            </linearGradient>
          </defs>

          {/* Soft shadow the bank casts on the glass, so the snow reads as a
              raised layer and not as a painted white shape. */}
          <path ref={driftShadowRef} className="season-drift-shadow" transform="translate(0 1.6)" />

          <path ref={driftPathRef} fill={`url(#${snowGradId})`} className="season-drift-path" />
          <path
            ref={driftShineRef}
            fill="none"
            stroke="rgba(255,255,255,0.92)"
            strokeWidth="1.2"
            className="season-drift-shine"
          />

          {/* Ice crystals twinkling inside the bank: the detail that makes snow
              read as snowy rather than as a plain white shape. */}
          <g ref={sparkleGroupRef} className="season-snow-sparkles">
            {sparkles.map((sp) => {
              const cx = sp.x.toFixed(1);
              const cy = sp.y.toFixed(1);
              const top = (sp.y - sp.r).toFixed(1);
              const bottom = (sp.y + sp.r).toFixed(1);
              const left = (sp.x - sp.r).toFixed(1);
              const right = (sp.x + sp.r).toFixed(1);
              return (
                <path
                  key={sp.id}
                  className="season-sparkle"
                  d={`M ${cx},${top} Q ${cx},${cy} ${right},${cy} Q ${cx},${cy} ${cx},${bottom} Q ${cx},${cy} ${left},${cy} Q ${cx},${cy} ${cx},${top} Z`}
                  style={{
                    animationDelay: `${sp.delay.toFixed(2)}s`,
                    animationDuration: `${sp.duration.toFixed(2)}s`,
                  }}
                />
              );
            })}
          </g>

          <g ref={icicleGroupRef} className="season-icicle-group">
            {icicles.map((ic, idx) => {
              const half = ic.w * 0.5;
              const x0 = ic.x;
              const y0 = ic.y;
              // Translucent tapered ice-droplet curve + crisp highlight glint (never flat harsh teeth).
              const icePath =
                `M ${(x0 - half).toFixed(1)},${y0.toFixed(1)} ` +
                `Q ${(x0 - half * 0.58).toFixed(1)},${(y0 + ic.h * 0.62).toFixed(1)} ${(x0 - 0.7).toFixed(1)},${(y0 + ic.h - 1.0).toFixed(1)} ` +
                `Q ${x0.toFixed(1)},${(y0 + ic.h + 0.5).toFixed(1)} ${(x0 + 0.7).toFixed(1)},${(y0 + ic.h - 1.0).toFixed(1)} ` +
                `Q ${(x0 + half * 0.58).toFixed(1)},${(y0 + ic.h * 0.62).toFixed(1)} ${(x0 + half).toFixed(1)},${y0.toFixed(1)} Z`;

              return (
                <g
                  key={ic.id}
                  ref={(el) => {
                    icicleRefs.current[idx] = el;
                  }}
                  className="season-icicle-node"
                  style={{ transformOrigin: `${x0.toFixed(1)}px ${y0.toFixed(1)}px` }}
                >
                  <path
                    d={icePath}
                    fill={`url(#${iceGradId})`}
                    stroke="rgba(255,255,255,0.45)"
                    strokeWidth="0.4"
                  />
                  <line
                    x1={(x0 - half * 0.25).toFixed(1)}
                    y1={(y0 + 1.2).toFixed(1)}
                    x2={(x0 - 0.2).toFixed(1)}
                    y2={(y0 + ic.h * 0.72).toFixed(1)}
                    stroke="rgba(255,255,255,0.78)"
                    strokeWidth="0.55"
                    strokeLinecap="round"
                  />
                </g>
              );
            })}
          </g>
        </svg>
      )}

      <div className="season-stage">
        {Array.from({ length: MAX_FALLING }, (_, i) => (
          <span
            key={i}
            ref={(el) => {
              fallingRefs.current[i] = el;
            }}
            className={`season-flake season-variant-${i % 4}`}
          />
        ))}

        {Array.from({ length: MAX_SCATTERED }, (_, i) => (
          <span
            key={`s-${i}`}
            ref={(el) => {
              scatteredRefs.current[i] = el;
            }}
            className="season-scattered"
          />
        ))}

        {Array.from({ length: MAX_RIPPLES }, (_, i) => (
          <span
            key={`r-${i}`}
            ref={(el) => {
              rippleRefs.current[i] = el;
            }}
            className="season-ripple"
          />
        ))}

        {/* The heap of leaves on the ridge: one element per leaf, using the
            same material as the falling ones. Only on the dock, where the ridge
            is open air: across the notch a heap would hang off the band. */}
        {(season === "leaves" || season === "blossom" || season === "marble") &&
          openBottom &&
          Array.from({ length: MAX_PILE }, (_, i) => (
            <span
              key={`p-${i}`}
              ref={(el) => {
                pileRefs.current[i] = el;
              }}
              className="season-pile-leaf"
            />
          ))}

        {isSnowSurface(season) && geom.w > 40 && (
          <span
            ref={clumpRef}
            className="season-clump"
            style={{ "--clump-mass": "0" } as React.CSSProperties}
          >
            {Array.from({ length: MAX_CLUMP_PARTS }, (_, i) => (
              <span
                key={`c-${i}`}
                ref={(el) => {
                  clumpPartRefs.current[i] = el;
                }}
                className={`season-clump-part season-clump-part-${i}`}
                style={{ opacity: 0 }}
              />
            ))}
          </span>
        )}

        {/* Easter egg: the snowman a full snowball is stacked into. It stands on
            whichever ridge the snow rests on — above the bar on the dock, inside
            the band on the notch — and is scaled down when the surface is short.
            Always in the DOM here and hidden by opacity, so stacking never
            remounts nodes and the frame loop only writes custom properties. */}
        {snowmanUnlocked && petAllowedOnSurface && SNOWMAN_ENABLED && isSnowSurface(season) && geom.w > 40 &&
          Array.from({ length: SNOWMAN_MAX }, (_, si) => (
            <span
              key={`snowman-${si}`}
              ref={(el) => {
                snowmanRefs.current[si] = el;
              }}
              className="season-snowman"
              style={{ "--p0": "0", "--p1": "0", "--p2": "0" } as React.CSSProperties}
              onPointerDown={(e) => {
                e.stopPropagation();
                burstSnowman(si);
              }}
              // The click must not reach the surface under it: on the notch that
              // would open the quick settings panel instead of bursting the
              // snowman.
              onClick={(e) => e.stopPropagation()}
            >
              <span className="season-snowman-ball season-snowman-b0" />
              <span className="season-snowman-ball season-snowman-b1" />
              <span className="season-snowman-ball season-snowman-b2" />
              <span className="season-snowman-scarf" />
              <span className="season-snowman-hat" />
              <span className="season-snowman-eye season-snowman-eye-l" />
              <span className="season-snowman-eye season-snowman-eye-r" />
              <span className="season-snowman-nose" />
            </span>
          ))}

        {/* Unified Theme Pet: walks/hops/flutters on both Dock and Notch, and can cross between them. */}
        {petAllowedOnSurface && renderedPetSeason && (petPreview || renderedPetSeason !== "snow") && (petPreview || renderedPetSeason !== "marble") && geom.w > 60 && (
          <span
            ref={petRef}
            className={`season-crab${ridgeEdge === "bottom" ? " season-pet-bottom" : ""}`}
            data-live="0"
            onPointerDown={(e) => {
              e.stopPropagation();
              pokePet();
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {renderThemePetSvg(renderedPetSeason)}
            {accessoryDress !== "none" && (
              <span
                className={`season-pet-accessory acc-${accessoryDress}`}
                aria-hidden="true"
              />
            )}
          </span>
        )}

        {/* The pieces a clicked snowman throws, one per ball, hat and scarf. */}
        {SNOWMAN_ENABLED &&
          isSnowSurface(season) &&
          geom.w > 40 &&
          Array.from({ length: MAX_POP_PIECES }, (_, i) => (
            <span
              key={`pop-${i}`}
              ref={(el) => {
                popRefs.current[i] = el;
              }}
              className="season-snowman-debris"
            />
          ))}
      </div>
    </div>
  );
}
