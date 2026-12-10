import {
  CARAVAN_MAX_MEMBERS,
  LANTERN_BOARD_CAP,
  LANTERN_EMBER_FADE_MS,
  LANTERN_PENDULUM_GENTLE,
  LANTERN_ROLLING_TTL_MS,
} from "./constants";
import { isIntentionId } from "./intentions";
import { isValidAvatarStyle } from "./avatar";
import type { CaravanLantern, LanternOnWall, StationLantern } from "./types";
import { isRecord } from "./validation";

export type { CaravanLantern, LanternOnWall, StationLantern } from "./types";

/** A fixed hanging point on the Courtyard plate (normalized 0..1). */
export type LanternHookKind = "archway" | "garland" | "alcove";

export interface LanternHookLayout {
  hookIndex: number;
  /** Horizontal position as a fraction of the painted plate width. */
  nx: number;
  /** Vertical position as a fraction of the painted plate height (0 = top). */
  ny: number;
  /** Chain drop as a fraction of the painted plate height. */
  chain: number;
  scale: number;
  kind: LanternHookKind;
}

/**
 * Sixteen physical hooks distributed naturally across the upper colonnade
 * arches, the catenary garlands and the left-wall alcoves. All sixteen hang as
 * dark wrought-iron cages from the very first frame; only their glass warms.
 */
export const LANTERN_HOOK_LAYOUT: readonly LanternHookLayout[] = [
  // Five back colonnade arches, framed across the top of 9:16.
  { hookIndex: 0, nx: 0.3, ny: 0.262, chain: 0.038, scale: 0.86, kind: "archway" },
  { hookIndex: 1, nx: 0.385, ny: 0.252, chain: 0.04, scale: 0.9, kind: "archway" },
  { hookIndex: 2, nx: 0.47, ny: 0.248, chain: 0.042, scale: 0.92, kind: "archway" },
  { hookIndex: 3, nx: 0.555, ny: 0.252, chain: 0.04, scale: 0.9, kind: "archway" },
  { hookIndex: 4, nx: 0.64, ny: 0.262, chain: 0.038, scale: 0.86, kind: "archway" },
  // Six sweeping catenary garland hooks, gently dipping toward the centre.
  { hookIndex: 5, nx: 0.26, ny: 0.33, chain: 0.05, scale: 0.82, kind: "garland" },
  { hookIndex: 6, nx: 0.355, ny: 0.362, chain: 0.052, scale: 0.8, kind: "garland" },
  { hookIndex: 7, nx: 0.45, ny: 0.378, chain: 0.054, scale: 0.78, kind: "garland" },
  { hookIndex: 8, nx: 0.545, ny: 0.378, chain: 0.054, scale: 0.78, kind: "garland" },
  { hookIndex: 9, nx: 0.64, ny: 0.362, chain: 0.052, scale: 0.8, kind: "garland" },
  { hookIndex: 10, nx: 0.735, ny: 0.33, chain: 0.05, scale: 0.82, kind: "garland" },
  // Three right colonnade arches stepping back down the arcade.
  { hookIndex: 11, nx: 0.805, ny: 0.325, chain: 0.04, scale: 0.86, kind: "archway" },
  { hookIndex: 12, nx: 0.845, ny: 0.375, chain: 0.042, scale: 0.82, kind: "archway" },
  { hookIndex: 13, nx: 0.875, ny: 0.432, chain: 0.044, scale: 0.78, kind: "archway" },
  // Two intimate left-wall alcove / sconce hooks.
  { hookIndex: 14, nx: 0.132, ny: 0.505, chain: 0.034, scale: 1.06, kind: "alcove" },
  { hookIndex: 15, nx: 0.247, ny: 0.462, chain: 0.032, scale: 1.0, kind: "alcove" },
] as const;

/** Sixteen physical hanging Dua Lantern hooks derived from their layout. */
export const LANTERN_HOOK_COUNT = LANTERN_HOOK_LAYOUT.length;

/** World-space anchor for one hook on the fixed 9:16 painted plate. */
export function lanternHookWorldPoint(
  hook: LanternHookLayout,
  viewHeight: number,
  plateAspect: number,
): { x: number; y: number; z: number } {
  const plateWidth = viewHeight * plateAspect;
  return {
    x: (hook.nx - 0.5) * plateWidth,
    y: (0.5 - hook.ny) * viewHeight,
    z: 1.2,
  };
}

export function emptyLanternHooks(): (LanternOnWall | null)[] {
  return new Array<LanternOnWall | null>(LANTERN_HOOK_COUNT).fill(null);
}

export function oldestLitHook(hooks: readonly (LanternOnWall | null)[]): number | null {
  let oldest: number | null = null;
  let oldestLitAt = Number.POSITIVE_INFINITY;
  for (let index = 0; index < hooks.length; index++) {
    const lantern = hooks[index];
    if (!lantern) continue;
    if (lantern.litAt < oldestLitAt) {
      oldestLitAt = lantern.litAt;
      oldest = index;
    }
  }
  return oldest;
}

/**
 * Hook selection shared by StationDO and the client:
 * 1. an exact unlit tapped hook wins;
 * 2. otherwise a random empty hook;
 * 3. when every hook is lit, the oldest lantern is gently replaced.
 */
export function selectLanternHook(
  hooks: readonly (LanternOnWall | null)[],
  targetHookIndex?: number,
  random: () => number = Math.random,
): number {
  if (
    targetHookIndex !== undefined &&
    Number.isInteger(targetHookIndex) &&
    targetHookIndex >= 0 &&
    targetHookIndex < hooks.length &&
    hooks[targetHookIndex] === null
  ) {
    return targetHookIndex;
  }

  const empty: number[] = [];
  for (let index = 0; index < hooks.length; index++) {
    if (hooks[index] === null) empty.push(index);
  }
  if (empty.length > 0) {
    const pick = Math.min(empty.length - 1, Math.max(0, Math.floor(random() * empty.length)));
    return empty[pick];
  }

  return oldestLitHook(hooks) ?? 0;
}

export interface LanternPendulumState {
  angle: number;
  angVel: number;
  phaseOffset: number;
}

export interface LanternPendulumOptions {
  angle?: number;
  angVel?: number;
  phaseOffset?: number;
  random?: () => number;
}

/**
 * Gentle Breeze chain pendulum: acc = -g*sin(theta) - c*omega + breeze.
 * New lanterns leave the hand with a soft hang impulse and a breath of breeze
 * so the wall never feels switched on.
 */
export function createLanternPendulum(options: LanternPendulumOptions = {}): LanternPendulumState {
  const random = options.random ?? Math.random;
  const direction = random() < 0.5 ? -1 : 1;
  return {
    angle: options.angle ?? direction * 0.08,
    angVel: options.angVel ?? direction * LANTERN_PENDULUM_GENTLE.hangImpulse,
    phaseOffset: options.phaseOffset ?? random() * Math.PI * 2,
  };
}

const MAX_PENDULUM_STEP_SECONDS = 1 / 30;
const MAX_FRAME_SECONDS = 0.25;

/** Semi-implicit Euler with clamped substeps, stable even after a dropped frame. */
export function stepLanternPendulum(
  state: LanternPendulumState,
  dtSeconds: number,
  timeSeconds: number,
  physics = LANTERN_PENDULUM_GENTLE,
): void {
  let remaining = Math.min(Math.max(dtSeconds, 0), MAX_FRAME_SECONDS);
  let time = timeSeconds;
  while (remaining > 1e-6) {
    const step = Math.min(remaining, MAX_PENDULUM_STEP_SECONDS);
    const breeze = Math.sin(time * 1.35 + state.phaseOffset) * physics.breezeAmp;
    const acc = -physics.gravity * Math.sin(state.angle) - physics.damping * state.angVel + breeze;
    state.angVel += acc * step;
    state.angle += state.angVel * step;
    remaining -= step;
    time += step;
  }
}

/** A tap nudges a lit lantern without ever flipping the chain over. */
export function nudgeLanternPendulum(
  state: LanternPendulumState,
  direction: 1 | -1 = 1,
  physics = LANTERN_PENDULUM_GENTLE,
): void {
  state.angVel += physics.nudgeImpulse * direction;
}

/** 1 = freshly lit, 0 = lingering soft ember after the three-hour fade. */
export function lanternWarmth(
  litAt: number,
  now: number,
  fadeMs: number,
): number {
  if (!Number.isFinite(litAt) || fadeMs <= 0) return 1;
  const elapsed = Math.max(0, now - litAt);
  return Math.max(0, Math.min(1, 1 - elapsed / fadeMs));
}

/**
 * The three calm stages a wall lantern moves through across its three hours:
 * radiant glow, then warm glow, then a lingering soft ember, then unlit. The
 * wording is qualitative on purpose; a visitor never sees a countdown.
 */
export type LanternGlowStage = "radiant" | "warm" | "ember" | "unlit";

export function lanternGlowStage(
  litAt: number,
  now: number,
  fadeMs: number = LANTERN_EMBER_FADE_MS,
): LanternGlowStage {
  if (!Number.isFinite(litAt) || fadeMs <= 0) return "radiant";
  const elapsed = Math.max(0, now - litAt);
  if (elapsed >= fadeMs) return "unlit";
  if (elapsed < fadeMs / 3) return "radiant";
  if (elapsed < (fadeMs * 2) / 3) return "warm";
  return "ember";
}

export interface LanternBoardRollOptions {
  ttlMs?: number;
  cap?: number;
}

/**
 * The rolling Station Lantern Board: newest first, only lanterns lit within the
 * last day, never more than fifty rows. Pure so the client can keep a synced
 * board honest between worker messages without any local clock arithmetic.
 */
export function rollLanternBoard(
  lanterns: readonly StationLantern[],
  now: number,
  options: LanternBoardRollOptions = {},
): StationLantern[] {
  const ttlMs = options.ttlMs ?? LANTERN_ROLLING_TTL_MS;
  const cap = Math.max(0, options.cap ?? LANTERN_BOARD_CAP);
  return lanterns
    .filter((lantern) => Number.isFinite(lantern.litAt) && lantern.litAt > now - ttlMs)
    .sort((left, right) => right.litAt - left.litAt)
    .slice(0, cap);
}

/** Strict, PII-free validation for the lantern payload broadcast on the wall. */
export function isLanternOnWall(value: unknown): value is LanternOnWall {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.hookIndex === "number" &&
    Number.isInteger(value.hookIndex) &&
    value.hookIndex >= 0 &&
    value.hookIndex < LANTERN_HOOK_COUNT &&
    isIntentionId(value.intentionId) &&
    isValidAvatarStyle(value.avatarStyle) &&
    typeof value.prayerWindow === "string" &&
    value.prayerWindow.length > 0 &&
    typeof value.litAt === "number" &&
    Number.isFinite(value.litAt)
  );
}

export function isLanternHooks(value: unknown): value is (LanternOnWall | null)[] {
  if (!Array.isArray(value) || value.length !== LANTERN_HOOK_COUNT) return false;
  return value.every((hook) => hook === null || isLanternOnWall(hook));
}


/** Strict, PII-free validation for one Station Lantern Board row. */
export function isStationLantern(value: unknown): value is StationLantern {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    isIntentionId(value.intentionId) &&
    isValidAvatarStyle(value.avatarStyle) &&
    typeof value.prayerWindow === "string" &&
    value.prayerWindow.length > 0 &&
    typeof value.litAt === "number" &&
    Number.isFinite(value.litAt)
  );
}

export function isStationLanternList(value: unknown): value is StationLantern[] {
  return (
    Array.isArray(value) &&
    value.length <= LANTERN_BOARD_CAP &&
    value.every(isStationLantern)
  );
}

/**
 * A Caravan lantern keeps glowing as a soft ember long after its three-hour
 * radiant fade, so it never reads as "off" inside a private circle. The floor
 * is qualitative warmth, not a numeric timer, and it ends at the day TTL.
 */
export function caravanLanternWarmth(
  litAt: number,
  now: number,
  fadeMs: number = LANTERN_EMBER_FADE_MS,
  ttlMs: number = LANTERN_ROLLING_TTL_MS,
): number {
  if (!Number.isFinite(litAt)) return 0;
  const elapsed = Math.max(0, now - litAt);
  if (elapsed >= ttlMs) return 0;
  return Math.max(0.18, lanternWarmth(litAt, now, fadeMs));
}

/**
 * The qualitative glow stage of a Caravan lantern: radiant, warm, then a
 * lingering soft ember for the rest of the day. It only becomes "unlit" once
 * the rolling day has fully rested.
 */
export function caravanLanternGlowStage(
  litAt: number,
  now: number,
  fadeMs: number = LANTERN_EMBER_FADE_MS,
  ttlMs: number = LANTERN_ROLLING_TTL_MS,
): LanternGlowStage {
  if (!Number.isFinite(litAt)) return "radiant";
  const elapsed = Math.max(0, now - litAt);
  if (elapsed >= ttlMs) return "unlit";
  if (elapsed < fadeMs / 3) return "radiant";
  if (elapsed < (fadeMs * 2) / 3) return "warm";
  return "ember";
}

/** Strict validation for one named Caravan lantern (private circle only). */
export function isCaravanLantern(value: unknown): value is CaravanLantern {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 128 &&
    typeof value.userId === "string" &&
    value.userId.length > 0 &&
    value.userId.length <= 128 &&
    typeof value.displayName === "string" &&
    value.displayName.length > 0 &&
    [...value.displayName].length <= 20 &&
    isValidAvatarStyle(value.avatarStyle) &&
    isIntentionId(value.intentionId) &&
    typeof value.prayerWindow === "string" &&
    value.prayerWindow.length > 0 &&
    value.prayerWindow.length <= 64 &&
    typeof value.litAt === "number" &&
    Number.isFinite(value.litAt)
  );
}

export function isCaravanLanternList(value: unknown): value is CaravanLantern[] {
  return (
    Array.isArray(value) &&
    value.length <= CARAVAN_MAX_MEMBERS &&
    value.every(isCaravanLantern)
  );
}
