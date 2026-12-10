import { describe, expect, it } from "vitest";

import { generateAvatarStyle, isValidAvatarStyle } from "../../src/shared/avatar";
import {
  AVATAR_STATE_IDS,
  COURTYARD_CAPACITY,
  COURTYARD_MAJLIS_COUNT,
  MAJLIS_SEATS_PER_CLUSTER,
  OPEN_FRONT_HEX_5_ANGLES,
} from "../../src/shared/constants";
import { COPY } from "../../src/shared/copy";

/** Small deterministic PRNG so style generation can be exercised without touching Math.random. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function angularDistance(a: number, b: number): number {
  const twoPi = Math.PI * 2;
  const d = Math.abs(a - b) % twoPi;
  return Math.min(d, twoPi - d);
}

describe("anonymous avatar style", () => {
  it("keeps every generated style inside the curated headwear, garment, scarf and palette ranges", () => {
    const random = seeded(23);
    for (let i = 0; i < 500; i++) {
      const style = generateAvatarStyle(random);
      expect(Number.isInteger(style.headwearId)).toBe(true);
      expect(style.headwearId).toBeGreaterThanOrEqual(0);
      expect(style.headwearId).toBeLessThanOrEqual(6);
      expect(style.garmentId).toBeGreaterThanOrEqual(0);
      expect(style.garmentId).toBeLessThanOrEqual(3);
      expect(style.scarfId).toBeGreaterThanOrEqual(0);
      expect(style.scarfId).toBeLessThanOrEqual(3);
      expect(style.paletteId).toBeGreaterThanOrEqual(0);
      expect(style.paletteId).toBeLessThanOrEqual(7);
      expect(isValidAvatarStyle(style)).toBe(true);
    }
  });

  it("reaches both ends of every range", () => {
    const lowest = generateAvatarStyle(() => 0);
    expect(lowest).toEqual({ headwearId: 0, garmentId: 0, scarfId: 0, paletteId: 0 });

    const highest = generateAvatarStyle(() => 0.999999);
    expect(highest).toEqual({ headwearId: 6, garmentId: 3, scarfId: 3, paletteId: 7 });
  });

  it("rejects malformed styles", () => {
    expect(isValidAvatarStyle({ headwearId: 7, garmentId: 0, scarfId: 0, paletteId: 0 })).toBe(false);
    expect(isValidAvatarStyle({ headwearId: 0, garmentId: 0, scarfId: 0, paletteId: 8 })).toBe(false);
    expect(isValidAvatarStyle({ headwearId: 1.5, garmentId: 0, scarfId: 0, paletteId: 0 })).toBe(false);
    expect(isValidAvatarStyle(null)).toBe(false);
  });
});

describe("open-front hexagonal Majlis seating", () => {
  it("fits the Courtyard cap into six Majlis clusters of five seats", () => {
    expect(MAJLIS_SEATS_PER_CLUSTER).toBe(5);
    expect(COURTYARD_MAJLIS_COUNT).toBe(6);
    expect(COURTYARD_CAPACITY).toBe(30);
    expect(OPEN_FRONT_HEX_5_ANGLES).toHaveLength(MAJLIS_SEATS_PER_CLUSTER);
  });

  it("centres one seat on the back edge and fans the others symmetrically around it", () => {
    const [centre, ...flanks] = OPEN_FRONT_HEX_5_ANGLES;
    expect(centre).toBeCloseTo(Math.PI / 2, 10);

    const offsets = flanks.map((angle) => Math.abs(angle - Math.PI / 2)).sort((a, b) => a - b);
    expect(offsets[0]).toBeCloseTo(0.95, 10);
    expect(offsets[1]).toBeCloseTo(0.95, 10);
    expect(offsets[2]).toBeCloseTo(1.92, 10);
    expect(offsets[3]).toBeCloseTo(1.92, 10);

    const left = flanks.filter((angle) => angle < Math.PI / 2);
    const right = flanks.filter((angle) => angle > Math.PI / 2);
    expect(left).toHaveLength(2);
    expect(right).toHaveLength(2);
  });

  it("leaves a wide camera-facing opening so avatars and the tea tray are never occluded", () => {
    // The open front is the gap centred on -PI/2 (the camera-facing edge of the hexagon).
    for (const angle of OPEN_FRONT_HEX_5_ANGLES) {
      expect(angularDistance(angle, -Math.PI / 2)).toBeGreaterThan(0.9);
    }

    const twoPi = Math.PI * 2;
    const sorted = [...OPEN_FRONT_HEX_5_ANGLES]
      .map((a) => ((a % twoPi) + twoPi) % twoPi)
      .sort((a, b) => a - b);

    // Measure every circular gap between adjacent seats (including the wrap-around).
    let widest = { start: 0, width: 0 };
    for (let i = 0; i < sorted.length; i++) {
      const start = sorted[i];
      const end = i === sorted.length - 1 ? sorted[0] + twoPi : sorted[i + 1];
      const width = end - start;
      if (width > widest.width) widest = { start, width };
    }

    expect(widest.width).toBeGreaterThan(1.5);
    const openingCentre = ((widest.start + widest.width / 2) % twoPi + twoPi) % twoPi;
    expect(angularDistance(openingCentre, -Math.PI / 2)).toBeLessThan(0.1);
  });

  it("never overlaps two seat positions", () => {
    const points = OPEN_FRONT_HEX_5_ANGLES.map((angle) => ({ x: Math.cos(angle), y: Math.sin(angle) }));
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const distance = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
        expect(distance).toBeGreaterThan(0.5);
      }
    }
  });
});

describe("zero-guilt copy", () => {
  it("keeps every rendered string free of numeric counters", () => {
    for (const value of Object.values(COPY)) {
      expect(value).not.toMatch(/\d/);
    }
  });

  it("names only the six cozy Avatar States", () => {
    expect(AVATAR_STATE_IDS).toEqual(["travelling", "resting", "reading", "reflecting", "cooking", "working"]);
    for (const state of AVATAR_STATE_IDS) {
      expect(state).not.toMatch(/fast|exempt|offline|idle/i);
    }
  });
});
