import { describe, expect, it } from "vitest";

import {
  AMBIENT_BOT_MAX,
  AMBIENT_BOT_MIN,
  AMBIENT_PULSE_MAX_MS,
  AMBIENT_PULSE_MIN_MS,
  AMBIENT_SEEDED_LANTERN_MAX,
  AMBIENT_SEEDED_LANTERN_MIN,
  ambientBotCountForSeed,
  ambientBotsEnabled,
  ambientPulseDelayForSeed,
  ambientSeedLanternCountForSeed,
  hashAmbientSeed,
  yieldedBotCount,
} from "../../src/shared/ambient-bots";

describe("AMBIENT_BOTS feature resolution", () => {
  it("is on by default only when the runtime flag is enabled", () => {
    expect(ambientBotsEnabled("true", null)).toBe(true);
    expect(ambientBotsEnabled("false", null)).toBe(false);
    expect(ambientBotsEnabled(undefined, null)).toBe(false);
  });

  it("lets any session opt out with ?bots=0, even on an enabled build", () => {
    expect(ambientBotsEnabled("true", "0")).toBe(false);
    expect(ambientBotsEnabled("false", "0")).toBe(false);
  });
});

describe("ambient bot population math", () => {
  it("is deterministic for a Courtyard seed and always lands in the 10..14 band", () => {
    const counts = new Set<number>();
    for (let seed = 0; seed < 64; seed++) {
      const count = ambientBotCountForSeed(seed);
      expect(count).toBeGreaterThanOrEqual(AMBIENT_BOT_MIN);
      expect(count).toBeLessThanOrEqual(AMBIENT_BOT_MAX);
      expect(ambientBotCountForSeed(seed)).toBe(count);
      counts.add(count);
    }
    expect(counts.size).toBeGreaterThan(1);
  });

  it("hashes a Courtyard name into a stable seed", () => {
    expect(hashAmbientSeed("courtyard-abc")).toBe(hashAmbientSeed("courtyard-abc"));
    expect(hashAmbientSeed("courtyard-abc")).not.toBe(hashAmbientSeed("courtyard-xyz"));
  });

  it("seeds four to six Dua Lanterns on a sparse Station", () => {
    const counts = new Set<number>();
    for (let seed = 0; seed < 32; seed++) {
      const count = ambientSeedLanternCountForSeed(seed);
      expect(count).toBeGreaterThanOrEqual(AMBIENT_SEEDED_LANTERN_MIN);
      expect(count).toBeLessThanOrEqual(AMBIENT_SEEDED_LANTERN_MAX);
      counts.add(count);
    }
    expect(counts.size).toBeGreaterThan(1);
  });
});

describe("ambient bot seat yielding", () => {
  it("keeps every bot while real visitors still leave room", () => {
    expect(yieldedBotCount(12, 0)).toBe(12);
    expect(yieldedBotCount(12, 1)).toBe(12);
    expect(yieldedBotCount(12, 18)).toBe(12);
  });

  it("yields one bot seat for each real visitor above the free-seat threshold", () => {
    expect(yieldedBotCount(12, 19)).toBe(11);
    expect(yieldedBotCount(12, 25)).toBe(5);
    expect(yieldedBotCount(12, 29)).toBe(1);
  });

  it("reaches zero bots at thirty real visitors and never goes negative", () => {
    expect(yieldedBotCount(12, 30)).toBe(0);
    expect(yieldedBotCount(12, 31)).toBe(0);
    expect(yieldedBotCount(14, 30)).toBe(0);
  });

  it("never asks for more bots than the twelve-to-fourteen target", () => {
    expect(yieldedBotCount(10, 5)).toBe(10);
    expect(yieldedBotCount(14, 5)).toBe(14);
  });
});

describe("calm ambient pulse cadence", () => {
  it("spaces pulses between thirty and forty-five seconds", () => {
    for (let seed = 0; seed < 32; seed++) {
      const delay = ambientPulseDelayForSeed(seed);
      expect(delay).toBeGreaterThanOrEqual(AMBIENT_PULSE_MIN_MS);
      expect(delay).toBeLessThanOrEqual(AMBIENT_PULSE_MAX_MS);
    }
  });
});
