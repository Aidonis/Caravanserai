import { describe, expect, it } from "vitest";

import {
  CARAVAN_CAMPSITE_FIXTURES,
  CARAVAN_CAMPSITE_LANTERN_RACK_SLOTS,
  CARAVAN_LANTERN_RACK_CAP,
  CARAVAN_STAGE,
  CARAVAN_HUD_SAFE_BOTTOM,
  campsiteRackLanternPosition,
  roadLanternPosition,
  roadMemberPosition,
} from "../../src/shared/caravan-layout";
import { LANTERN_EMBER_FADE_MS, LANTERN_ROLLING_TTL_MS } from "../../src/shared/constants";
import {
  caravanLanternGlowStage,
  caravanLanternWarmth,
  isCaravanLantern,
  isCaravanLanternList,
} from "../../src/shared/lanterns";
import type { CaravanLantern } from "../../src/shared/types";

const HOUR = 60 * 60 * 1000;

const STYLE = { headwearId: 1, garmentId: 2, scarfId: 3, paletteId: 4 } as const;

function lantern(overrides: Partial<CaravanLantern> = {}): CaravanLantern {
  return {
    id: "caravan-lantern-1",
    userId: "user-1",
    displayName: "Amina",
    avatarStyle: STYLE,
    intentionId: "family",
    prayerWindow: "Iftar Glow",
    litAt: 1_000,
    ...overrides,
  };
}

describe("Caravan lantern decay", () => {
  it("dims from radiant to a lingering soft ember across three hours and ends at the day", () => {
    const litAt = 1_000;

    expect(caravanLanternWarmth(litAt, litAt)).toBeCloseTo(1, 5);
    expect(caravanLanternWarmth(litAt, litAt + 1.5 * HOUR)).toBeCloseTo(0.5, 5);
    expect(caravanLanternWarmth(litAt, litAt + LANTERN_EMBER_FADE_MS)).toBeCloseTo(0.18, 5);
    expect(caravanLanternWarmth(litAt, litAt + 12 * HOUR)).toBeCloseTo(0.18, 5);
    expect(caravanLanternWarmth(litAt, litAt + LANTERN_ROLLING_TTL_MS)).toBe(0);
  });

  it("keeps the qualitative glow stage as ember until the rolling day ends", () => {
    const litAt = 1_000;

    expect(caravanLanternGlowStage(litAt, litAt)).toBe("radiant");
    expect(caravanLanternGlowStage(litAt, litAt + 0.5 * HOUR)).toBe("radiant");
    expect(caravanLanternGlowStage(litAt, litAt + 1.5 * HOUR)).toBe("warm");
    expect(caravanLanternGlowStage(litAt, litAt + LANTERN_EMBER_FADE_MS)).toBe("ember");
    expect(caravanLanternGlowStage(litAt, litAt + 23 * HOUR)).toBe("ember");
    expect(caravanLanternGlowStage(litAt, litAt + LANTERN_ROLLING_TTL_MS)).toBe("unlit");
    // A lantern with no usable timestamp is already at rest, matching warmth.
    expect(caravanLanternGlowStage(Number.NaN, Date.now())).toBe("unlit");
    expect(caravanLanternWarmth(Number.NaN, Date.now())).toBe(0);
  });
});

describe("Caravan lantern anchors", () => {
  it("hangs up to eight lanterns on the right-side Belongings Lantern Rack", () => {
    expect(CARAVAN_LANTERN_RACK_CAP).toBe(8);
    expect(CARAVAN_CAMPSITE_LANTERN_RACK_SLOTS).toHaveLength(8);

    const rack = CARAVAN_CAMPSITE_FIXTURES.lanternRack;
    const keys = new Set<string>();
    for (const slot of CARAVAN_CAMPSITE_LANTERN_RACK_SLOTS) {
      expect(slot.nx).toBeGreaterThan(rack.nx - 40);
      expect(slot.nx).toBeLessThan(rack.nx + 40);
      expect(slot.ny).toBeGreaterThan(rack.ny - 70);
      expect(slot.ny).toBeLessThan(rack.ny + 10);
      expect(slot.ny).toBeLessThan(CARAVAN_HUD_SAFE_BOTTOM);
      expect(slot.scale).toBeGreaterThan(0);
      const key = `${slot.nx}:${slot.ny}`;
      expect(keys.has(key)).toBe(false);
      keys.add(key);
    }
  });

  it("clamps rack slot selection at both ends", () => {
    expect(campsiteRackLanternPosition(-4)).toEqual(CARAVAN_CAMPSITE_LANTERN_RACK_SLOTS[0]);
    expect(campsiteRackLanternPosition(2)).toEqual(CARAVAN_CAMPSITE_LANTERN_RACK_SLOTS[2]);
    expect(campsiteRackLanternPosition(99)).toEqual(CARAVAN_CAMPSITE_LANTERN_RACK_SLOTS[7]);
  });

  it("floats each road lantern softly beside its companion in the same lane", () => {
    for (let count = 1; count <= 8; count++) {
      for (let index = 0; index < count; index++) {
        for (const online of [true, false]) {
          const member = roadMemberPosition(index, count, online);
          const position = roadLanternPosition(index, count, online);
          expect(position.nx).toBeGreaterThan(member.nx);
          expect(position.ny).toBeLessThan(member.ny);
          expect(position.z).toBeGreaterThan(member.z);
          expect(position.scale).toBeGreaterThan(0);
          expect(position.scale).toBeLessThan(member.scale);
          expect(position.nx).toBeGreaterThan(0);
          expect(position.nx).toBeLessThan(CARAVAN_STAGE.width);
          expect(position.ny).toBeLessThan(CARAVAN_HUD_SAFE_BOTTOM);
        }
      }
    }
  });
});

describe("Caravan lantern validation", () => {
  it("accepts a named lantern and rejects malformed wire data", () => {
    expect(isCaravanLantern(lantern())).toBe(true);

    expect(isCaravanLantern({ ...lantern(), displayName: "" })).toBe(false);
    expect(isCaravanLantern({ ...lantern(), displayName: "x".repeat(21) })).toBe(false);
    expect(isCaravanLantern({ ...lantern(), intentionId: "unknown" })).toBe(false);
    expect(isCaravanLantern({ ...lantern(), avatarStyle: null })).toBe(false);
    expect(isCaravanLantern({ ...lantern(), litAt: Number.NaN })).toBe(false);
    expect(isCaravanLantern({ ...lantern(), userId: undefined })).toBe(false);
    expect(isCaravanLantern(null)).toBe(false);
  });

  it("caps the named lantern list at one per member", () => {
    const eight = Array.from({ length: 8 }, (_, index) =>
      lantern({ id: `lantern-${index}`, userId: `user-${index}` }),
    );
    expect(isCaravanLanternList(eight)).toBe(true);
    expect(isCaravanLanternList([...eight, lantern({ id: "ninth", userId: "user-9" })])).toBe(false);
    expect(isCaravanLanternList([])).toBe(true);
  });
});
