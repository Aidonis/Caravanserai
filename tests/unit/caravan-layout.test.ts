import { describe, expect, it } from "vitest";

import {
  CARAVAN_BIOME_LIST,
  CARAVAN_BIOMES,
  CARAVAN_HOWDAH_RESTING_SLOT,
  CARAVAN_HOWDAH_SLOT,
  CARAVAN_ROAD_FIXTURES,
  CARAVAN_ROAD_MEMBER_SLOTS,
  CARAVAN_TARGET_HORIZON,
  isBiomeId,
  roadMemberPosition,
  roadPlateFrame,
  roadProcessionSlots,
} from "../../src/shared/caravan-layout";

const HORIZON_STAGE_Y = 693 * CARAVAN_TARGET_HORIZON;
const HUD_SAFE_STAGE_BOTTOM = 596;

describe("Caravan local biomes", () => {
  it("exposes Golden Erg Dunes and Moonlit Wadi & Palms as local-only scenery", () => {
    expect(CARAVAN_BIOME_LIST.map((biome) => biome.id)).toEqual(["dunes", "oasis"]);
    expect(CARAVAN_BIOME_LIST.map((biome) => biome.name)).toEqual([
      "Golden Erg Dunes",
      "Moonlit Wadi & Palms",
    ]);
    expect(CARAVAN_BIOMES.dunes.plate).toBe("/plates/caravan-road-dunes.jpg");
    expect(CARAVAN_BIOMES.oasis.plate).toBe("/plates/caravan-road-oasis.jpg");

    expect(isBiomeId("dunes")).toBe(true);
    expect(isBiomeId("oasis")).toBe(true);
    expect(isBiomeId("camp")).toBe(false);
    expect(isBiomeId(null)).toBe(false);
  });

  it("scales each painted plate from its bottom edge until the horizon sits at 30%", () => {
    for (const biome of CARAVAN_BIOME_LIST) {
      const frame = roadPlateFrame(biome.id);
      expect(frame.scale).toBeGreaterThan(1);
      expect(frame.cutY).toBeCloseTo(1 - CARAVAN_TARGET_HORIZON, 5);
      // The painted horizon, after the bottom-anchored scale, lands exactly on
      // the ground-first 30% line rather than the plate's native horizon.
      const screenHorizon = 1 - frame.scale * (1 - biome.plateHorizon);
      expect(screenHorizon).toBeCloseTo(CARAVAN_TARGET_HORIZON, 5);
      expect(biome.skyline.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("Caravan On the Road procession", () => {
  it("gives every roster from 1 to 8 a consistent left-to-right slot above the HUD", () => {
    for (let count = 1; count <= 8; count++) {
      const slots = roadProcessionSlots(count);
      expect(slots).toHaveLength(count);

      for (let index = 0; index < slots.length; index++) {
        const slot = slots[index];
        expect(slot.nx).toBeGreaterThan(0);
        expect(slot.nx).toBeLessThan(390);
        if (index > 0) expect(slot.nx).toBeGreaterThan(slots[index - 1].nx);

        for (const lane of [slot.foreground, slot.midground]) {
          expect(lane.ny).toBeGreaterThan(HORIZON_STAGE_Y);
          expect(lane.ny).toBeLessThan(HUD_SAFE_STAGE_BOTTOM);
          expect(lane.scale).toBeGreaterThan(0);
        }
      }
    }
  });

  it("always places the lead companion nearest the Howdah for any roster size", () => {
    for (let count = 1; count <= 8; count++) {
      const slots = roadProcessionSlots(count);
      const lead = roadMemberPosition(0, count, true);
      expect(lead.nx).toBe(slots[slots.length - 1].nx);

      const positions = Array.from({ length: count }, (_, index) =>
        roadMemberPosition(index, count, true),
      );
      for (let index = 1; index < positions.length; index++) {
        expect(positions[index - 1].nx).toBeGreaterThan(positions[index].nx);
      }
    }
  });

  it("separates the foreground online lane from the midground away lane", () => {
    const online = roadMemberPosition(2, 6, true);
    const away = roadMemberPosition(2, 6, false);

    expect(online.lane).toBe("foreground");
    expect(away.lane).toBe("midground");
    expect(online.nx).toBe(away.nx);
    expect(online.ny - away.ny).toBeGreaterThanOrEqual(40);
    expect(online.z).toBeGreaterThan(away.z);
    expect(online.scale).toBeGreaterThan(away.scale);
  });

  it("keeps the Howdah resting perch inside the leading Howdah", () => {
    expect(Math.abs(CARAVAN_HOWDAH_RESTING_SLOT.nx - CARAVAN_HOWDAH_SLOT.nx)).toBeLessThanOrEqual(20);
    expect(CARAVAN_HOWDAH_RESTING_SLOT.ny).toBeGreaterThan(CARAVAN_HOWDAH_SLOT.ny - 40);
    expect(CARAVAN_HOWDAH_RESTING_SLOT.ny).toBeLessThan(CARAVAN_HOWDAH_SLOT.ny + 10);
    expect(CARAVAN_HOWDAH_RESTING_SLOT.scale).toBeLessThan(CARAVAN_HOWDAH_SLOT.scale);
  });

  it("hand-authors eight distinct slots plus the tea satchel and lantern fixtures", () => {
    expect(CARAVAN_ROAD_MEMBER_SLOTS).toHaveLength(8);
    const xs = CARAVAN_ROAD_MEMBER_SLOTS.map((slot) => slot.nx);
    expect(new Set(xs).size).toBe(8);

    expect(CARAVAN_ROAD_FIXTURES.teaSatchel.ny).toBeGreaterThan(HORIZON_STAGE_Y);
    expect(CARAVAN_ROAD_FIXTURES.teaSatchel.ny).toBeLessThan(HUD_SAFE_STAGE_BOTTOM);
    expect(CARAVAN_ROAD_FIXTURES.lantern.ny).toBeGreaterThan(HORIZON_STAGE_Y);
    expect(CARAVAN_ROAD_FIXTURES.lantern.ny).toBeLessThan(HUD_SAFE_STAGE_BOTTOM);
  });
});
