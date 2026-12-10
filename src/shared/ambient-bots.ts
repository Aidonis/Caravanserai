import { COURTYARD_CAPACITY } from "./constants";

/**
 * BuildGood AMBIENT_BOTS harness (Spec #22 §10, ticket #32).
 *
 * A sparse Courtyard is quietly populated with ten to fourteen nameless
 * silhouettes, four to six seeded Dua Lanterns and a calm pulse every thirty to
 * forty-five seconds. Every calculation here is pure and deterministic so the
 * worker seam can verify the population and the automatic seat yield without
 * waiting for random timers.
 */
export const AMBIENT_BOT_MIN = 10;
export const AMBIENT_BOT_MAX = 14;

export const AMBIENT_SEEDED_LANTERN_MIN = 4;
export const AMBIENT_SEEDED_LANTERN_MAX = 6;

export const AMBIENT_PULSE_MIN_MS = 30_000;
export const AMBIENT_PULSE_MAX_MS = 45_000;

/**
 * Resolve the runtime flag and the per-session override. The BuildGood/local
 * config sets AMBIENT_BOTS="true"; production sets "false"; any session may
 * append ?bots=0 to opt out and see a clean, empty Courtyard.
 */
export function ambientBotsEnabled(
  envFlag: string | undefined | null,
  botsParam: string | null | undefined,
): boolean {
  if (botsParam === "0") return false;
  return typeof envFlag === "string" && envFlag.trim().toLowerCase() === "true";
}

/** FNV-1a: a tiny stable hash so a Courtyard's population is reproducible. */
export function hashAmbientSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Ten to fourteen quiet background silhouettes for a sparse Courtyard. */
export function ambientBotCountForSeed(seed: number): number {
  const range = AMBIENT_BOT_MAX - AMBIENT_BOT_MIN + 1;
  return AMBIENT_BOT_MIN + (Math.abs(Math.trunc(seed)) % range);
}

/** Four to six Dua Lanterns seeded onto the hooks and Station Lantern Board. */
export function ambientSeedLanternCountForSeed(seed: number): number {
  const range = AMBIENT_SEEDED_LANTERN_MAX - AMBIENT_SEEDED_LANTERN_MIN + 1;
  const shifted = (Math.abs(Math.trunc(seed)) >>> 3) % range;
  return AMBIENT_SEEDED_LANTERN_MIN + shifted;
}

/**
 * How many bots may stay once real visitors arrive. Bots always yield enough
 * seats that realisation + bots fits inside the thirty-seat Courtyard, reaching
 * zero bots at thirty real visitors. Real visitors are never pushed into
 * overflow by a bot.
 */
export function yieldedBotCount(
  initialBots: number,
  realVisitors: number,
  capacity: number = COURTYARD_CAPACITY,
): number {
  const bots = Math.max(0, Math.trunc(initialBots));
  const visitors = Math.max(0, Math.trunc(realVisitors));
  return Math.max(0, Math.min(bots, capacity - visitors));
}

/** A calm pulse every thirty to forty-five seconds while the Courtyard lives. */
export function ambientPulseDelayForSeed(seed: number): number {
  const range = AMBIENT_PULSE_MAX_MS - AMBIENT_PULSE_MIN_MS + 1;
  return AMBIENT_PULSE_MIN_MS + (Math.abs(Math.trunc(seed)) % range);
}
