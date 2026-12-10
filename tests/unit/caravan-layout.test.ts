import { describe, expect, it } from "vitest";

import {
  CAMPSITE_PLATE,
  CARAVAN_BIOME_LIST,
  CARAVAN_BIOMES,
  CARAVAN_CAMPSITE_FIXTURES,
  CARAVAN_CAMPSITE_MEMBER_SLOTS,
  CARAVAN_CAMPSITE_TENT_NOOK,
  CARAVAN_HOWDAH_RESTING_SLOT,
  CARAVAN_HOWDAH_SLOT,
  CARAVAN_ROAD_FIXTURES,
  CARAVAN_ROAD_MEMBER_SLOTS,
  CARAVAN_SCENE_MODES,
  CARAVAN_TARGET_HORIZON,
  campsiteMemberPosition,
  campsitePlateFrame,
  isBiomeId,
  isSceneMode,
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

describe("Caravan scene mode", () => {
  it("offers exactly the two local ambience choices, On the Road and Campsite", () => {
    expect(CARAVAN_SCENE_MODES.map((mode) => mode.id)).toEqual(["on_the_road", "campsite"]);
    expect(CARAVAN_SCENE_MODES.map((mode) => mode.label)).toEqual(["On the Road", "Campsite"]);

    expect(isSceneMode("on_the_road")).toBe(true);
    expect(isSceneMode("campsite")).toBe(true);
    expect(isSceneMode("station")).toBe(false);
    expect(isSceneMode(null)).toBe(false);
  });
});

describe("Caravan Campsite", () => {
  it("frames the painted clearing with the horizon at 30% and a hearth-sized skyline", () => {
    expect(CAMPSITE_PLATE.plate).toBe("/plates/caravan-campsite.jpg");
    expect(CAMPSITE_PLATE.plateHorizon).toBeGreaterThan(CARAVAN_TARGET_HORIZON);
    expect(CAMPSITE_PLATE.plateHorizon).toBeLessThan(0.7);
    expect(CAMPSITE_PLATE.skyline.length).toBeGreaterThanOrEqual(8);

    const frame = campsitePlateFrame();
    expect(frame.cutY).toBeCloseTo(1 - CARAVAN_TARGET_HORIZON, 5);
    const screenHorizon = 1 - frame.scale * (1 - CAMPSITE_PLATE.plateHorizon);
    expect(screenHorizon).toBeCloseTo(CARAVAN_TARGET_HORIZON, 5);
  });

  it("hand-authors eight slots seated around the central campfire", () => {
    expect(CARAVAN_CAMPSITE_MEMBER_SLOTS).toHaveLength(8);
    const fire = CARAVAN_CAMPSITE_FIXTURES.campfire;

    CARAVAN_CAMPSITE_MEMBER_SLOTS.forEach((slot, index) => {
      expect(slot.index).toBe(index);
      expect(slot.nx).toBeGreaterThan(0);
      expect(slot.nx).toBeLessThan(390);
      expect(slot.ny).toBeGreaterThan(HORIZON_STAGE_Y);
      expect(slot.ny).toBeLessThan(HUD_SAFE_STAGE_BOTTOM);
      expect(slot.scale).toBeGreaterThan(0);

      // Every companion gathers within a warm hearth radius instead of
      // drifting to the edges of the clearing.
      expect(Math.hypot(slot.nx - fire.nx, slot.ny - fire.ny)).toBeLessThan(180);
    });

    expect(new Set(CARAVAN_CAMPSITE_MEMBER_SLOTS.map((slot) => `${slot.nx}:${slot.ny}`)).size).toBe(8);
    expect(campsiteMemberPosition(0)).toEqual(CARAVAN_CAMPSITE_MEMBER_SLOTS[0]);
    expect(campsiteMemberPosition(7)).toEqual(CARAVAN_CAMPSITE_MEMBER_SLOTS[7]);
    expect(campsiteMemberPosition(4)).toEqual(CARAVAN_CAMPSITE_MEMBER_SLOTS[4]);
    expect(campsiteMemberPosition(99)).toEqual(CARAVAN_CAMPSITE_MEMBER_SLOTS[7]);
    expect(campsiteMemberPosition(-3)).toEqual(CARAVAN_CAMPSITE_MEMBER_SLOTS[0]);
  });

  it("keeps the hearth's flame column clear of every standing silhouette", () => {
    const fire = CARAVAN_CAMPSITE_FIXTURES.campfire;

    for (const slot of CARAVAN_CAMPSITE_MEMBER_SLOTS) {
      // Back-row seats read behind the flames (lower z); only the seats that
      // draw in front of the hearth must stay beside it. Otherwise a solo
      // Caravan stands on top of the fire and hides the signature fixture.
      if (slot.z < fire.z) continue;
      expect(Math.abs(slot.nx - fire.nx)).toBeGreaterThan(50);
    }

    // The Tea & Dates tray is the true foreground layer, below every seat.
    expect(CARAVAN_CAMPSITE_FIXTURES.teaTray.ny).toBeGreaterThan(
      Math.max(...CARAVAN_CAMPSITE_MEMBER_SLOTS.map((slot) => slot.ny)),
    );
    expect(CARAVAN_CAMPSITE_FIXTURES.teaTray.z).toBeGreaterThan(CARAVAN_CAMPSITE_TENT_NOOK.z);
  });

  it("keeps a left tent nook for Resting silhouettes below the horizon", () => {
    expect(CARAVAN_CAMPSITE_TENT_NOOK.nx).toBeGreaterThan(0);
    expect(CARAVAN_CAMPSITE_TENT_NOOK.nx).toBeLessThan(120);
    expect(CARAVAN_CAMPSITE_TENT_NOOK.ny).toBeGreaterThan(HORIZON_STAGE_Y);
    expect(CARAVAN_CAMPSITE_TENT_NOOK.ny).toBeLessThan(HUD_SAFE_STAGE_BOTTOM);
    expect(CARAVAN_CAMPSITE_TENT_NOOK.scale).toBeLessThan(CARAVAN_CAMPSITE_MEMBER_SLOTS[0].scale);
    expect(CARAVAN_CAMPSITE_TENT_NOOK.resting).toBe(true);
  });

  it("anchors the hearth, kettle tripod, tea tray, rack and tent inside the clearing", () => {
    const fire = CARAVAN_CAMPSITE_FIXTURES.campfire;
    const kettle = CARAVAN_CAMPSITE_FIXTURES.kettle;
    const tray = CARAVAN_CAMPSITE_FIXTURES.teaTray;
    const rack = CARAVAN_CAMPSITE_FIXTURES.lanternRack;

    // Hearth-centred: the fire sits on the stage midline and the Welcome Kettle
    // tripod stands within a step of it.
    expect(Math.abs(fire.nx - 195)).toBeLessThanOrEqual(10);
    expect(fire.ny).toBeGreaterThan(HORIZON_STAGE_Y);
    expect(kettle.nx).toBeGreaterThan(fire.nx);
    expect(Math.hypot(kettle.nx - fire.nx, kettle.ny - fire.ny)).toBeLessThan(60);

    // Foreground tea tray and a right-side belongings rack.
    expect(tray.ny).toBeGreaterThan(fire.ny);
    expect(rack.nx).toBeGreaterThan(300);
    expect(rack.ny).toBeGreaterThan(HORIZON_STAGE_Y);

    for (const fixture of [fire, kettle, tray, rack]) {
      expect(fixture.ny).toBeGreaterThan(HORIZON_STAGE_Y);
      expect(fixture.ny).toBeLessThan(HUD_SAFE_STAGE_BOTTOM);
      expect(fixture.radius).toBeGreaterThanOrEqual(24);
      expect(fixture.z).toBeGreaterThan(0);
    }

    // The tent nook lives at the far left, mirroring the right-side rack.
    expect(CARAVAN_CAMPSITE_TENT_NOOK.nx).toBeLessThan(tray.nx);
  });
});

