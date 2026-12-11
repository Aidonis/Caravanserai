/**
 * Shared synodic-month lunar math (Spec #22 §3-4). Both the prayer clock and
 * the atmosphere renderer derive the offline Hijri phase from this one source
 * of truth: a 29.53-day month anchored at a known new moon.
 */

/** One synodic month, in days (new moon to new moon). */
export const SYNODIC_MONTH_DAYS = 29.53;

const DAY_MS = 24 * 60 * 60 * 1000;
const SYNODIC_MONTH_MS = SYNODIC_MONTH_DAYS * DAY_MS;
/** Known new moon: 2000-01-06 18:14 UTC. */
const LUNAR_REFERENCE_EPOCH = Date.UTC(2000, 0, 6, 18, 14);

export interface SynodicLunarPhase {
  /** Days since the last new moon, in [0, 29.53). */
  synodicAge: number;
  /** 0 = new moon, 1 = full moon, back to 0. */
  illumination: number;
  waxing: boolean;
}

/** Wrap any synodic age in days into [0, 29.53). */
export function normalizeSynodicAge(ageDays: number): number {
  return ((ageDays % SYNODIC_MONTH_DAYS) + SYNODIC_MONTH_DAYS) % SYNODIC_MONTH_DAYS;
}

/** 0 = new moon, 1 = full moon, back to 0. */
export function synodicIllumination(ageDays: number): number {
  const fraction = normalizeSynodicAge(ageDays) / SYNODIC_MONTH_DAYS;
  return (1 - Math.cos(2 * Math.PI * fraction)) / 2;
}

/** Synodic age, illumination and waxing flag at an absolute epoch. */
export function synodicPhaseAt(epoch: number): SynodicLunarPhase {
  const offset = (((epoch - LUNAR_REFERENCE_EPOCH) % SYNODIC_MONTH_MS) + SYNODIC_MONTH_MS) % SYNODIC_MONTH_MS;
  const synodicAge = (offset / SYNODIC_MONTH_MS) * SYNODIC_MONTH_DAYS;
  return {
    synodicAge,
    illumination: synodicIllumination(synodicAge),
    waxing: synodicAge < SYNODIC_MONTH_DAYS / 2,
  };
}
