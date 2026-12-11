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
  CARAVAN_HUD_SAFE_BOTTOM,
  CARAVAN_ROAD_FIXTURES,
  CARAVAN_ROAD_MEMBER_SLOTS,
  CARAVAN_SCENE_MODES,
  CARAVAN_STAGE,
  CARAVAN_TARGET_HORIZON,
  caravanStageToWorld,
  campsiteMemberPosition,
  campsiteNookPosition,
  campsitePlateFrame,
  isBiomeId,
  isSceneMode,
  plateFrameFor,
  roadMemberPosition,
  roadPlateFrame,
  roadProcessionSlots,
} from "../../src/shared/caravan-layout";

const HORIZON_STAGE_Y = CARAVAN_STAGE.height * CARAVAN_TARGET_HORIZON;
const HUD_SAFE_STAGE_BOTTOM = CARAVAN_HUD_SAFE_BOTTOM;

/** The orthographic camera always shows 100 world units of height. */
const VIEW_HEIGHT = 100;
const viewWidthFor = (designWidth: number, designHeight: number): number =>
  (VIEW_HEIGHT * designWidth) / designHeight;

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
        expect(slot.nx).toBeLessThan(CARAVAN_STAGE.width);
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

    // The brass travel kettle keeps the Welcome Kettle reachable On the Road.
    expect(CARAVAN_ROAD_FIXTURES.kettle.ny).toBeGreaterThan(HORIZON_STAGE_Y);
    expect(CARAVAN_ROAD_FIXTURES.kettle.ny).toBeLessThan(HUD_SAFE_STAGE_BOTTOM);
    expect(CARAVAN_ROAD_FIXTURES.kettle.ny).toBeLessThan(CARAVAN_ROAD_FIXTURES.teaSatchel.ny);
    for (const fixture of Object.values(CARAVAN_ROAD_FIXTURES)) {
      expect(fixture.radius).toBeGreaterThanOrEqual(24);
      expect(fixture.hitOffsetY).toBeGreaterThan(0);
    }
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
    // Both scenes frame their plate through the one shared projection path.
    expect(campsitePlateFrame()).toEqual(plateFrameFor(CAMPSITE_PLATE.plateHorizon));
    expect(roadPlateFrame("dunes")).toEqual(plateFrameFor(CARAVAN_BIOMES.dunes.plateHorizon));
  });

  it("hand-authors eight slots seated around the central campfire", () => {
    expect(CARAVAN_CAMPSITE_MEMBER_SLOTS).toHaveLength(8);
    const fire = CARAVAN_CAMPSITE_FIXTURES.campfire;

    CARAVAN_CAMPSITE_MEMBER_SLOTS.forEach((slot, index) => {
      expect(slot.index).toBe(index);
      expect(slot.nx).toBeGreaterThan(0);
      expect(slot.nx).toBeLessThan(CARAVAN_STAGE.width);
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

  it("seats multiple Resting silhouettes side by side in the tent nook", () => {
    // A solo Resting member keeps the hand-authored nook anchor exactly.
    expect(campsiteNookPosition(0, 1)).toEqual({
      nx: CARAVAN_CAMPSITE_TENT_NOOK.nx,
      ny: CARAVAN_CAMPSITE_TENT_NOOK.ny,
      z: CARAVAN_CAMPSITE_TENT_NOOK.z,
      scale: CARAVAN_CAMPSITE_TENT_NOOK.scale,
    });

    for (let count = 2; count <= 8; count++) {
      const seats = Array.from({ length: count }, (_, index) => campsiteNookPosition(index, count));
      const keys = seats.map((seat) => `${seat.nx}:${seat.ny}`);
      expect(new Set(keys).size).toBe(count);

      for (const seat of seats) {
        expect(seat.nx).toBeGreaterThan(0);
        expect(seat.nx).toBeLessThan(120);
        expect(seat.ny).toBeGreaterThan(HORIZON_STAGE_Y);
        expect(seat.ny).toBeLessThan(HUD_SAFE_STAGE_BOTTOM);
        expect(seat.z).toBe(CARAVAN_CAMPSITE_TENT_NOOK.z);
        expect(seat.scale).toBe(CARAVAN_CAMPSITE_TENT_NOOK.scale);
      }

      // Side by side: every seat sits on its own cushion column.
      const xs = seats.map((seat) => seat.nx).sort((a, b) => a - b);
      for (let index = 1; index < xs.length; index++) {
        expect(xs[index] - xs[index - 1]).toBeGreaterThan(6);
      }
    }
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

describe("Caravan stage projection", () => {
  it("reproduces the hand-authored 9:16 stage exactly", () => {
    const viewWidth = viewWidthFor(CARAVAN_STAGE.width, CARAVAN_STAGE.height);
    const topPoint = caravanStageToWorld(0, 0, viewWidth, VIEW_HEIGHT);
    const bottomPoint = caravanStageToWorld(CARAVAN_STAGE.width, CARAVAN_STAGE.height, viewWidth, VIEW_HEIGHT);

    expect(topPoint.x).toBeCloseTo(-viewWidth / 2, 5);
    expect(topPoint.y).toBeCloseTo(VIEW_HEIGHT / 2, 5);
    expect(bottomPoint.y).toBeCloseTo(-VIEW_HEIGHT / 2, 5);

    const horizon = caravanStageToWorld(0, HORIZON_STAGE_Y, viewWidth, VIEW_HEIGHT);
    expect(horizon.y).toBeCloseTo(VIEW_HEIGHT / 2 - VIEW_HEIGHT * CARAVAN_TARGET_HORIZON, 5);
  });

  it("never stretches a silhouette on a taller phone", () => {
    // A 390 x 844 phone is a 9:19.5 portrait: taller than the 9:16 stage.
    const tall = viewWidthFor(390, 844);
    const wide = viewWidthFor(CARAVAN_STAGE.width, CARAVAN_STAGE.height);

    for (const viewWidth of [tall, wide]) {
      const a = caravanStageToWorld(100, 400, viewWidth, VIEW_HEIGHT);
      const b = caravanStageToWorld(120, 420, viewWidth, VIEW_HEIGHT);
      // 20 stage px horizontally and vertically span the same world distance,
      // so nothing is squashed or lengthened by the viewport aspect.
      expect(b.x - a.x).toBeCloseTo(a.y - b.y, 5);
    }
  });

  it("rests the stage on the bottom edge so the procession clears the dock", () => {
    for (const [width, height] of [
      [390, 844],
      [360, 800],
      [390, 693],
    ] as const) {
      const viewWidth = viewWidthFor(width, height);
      const stageBottom = caravanStageToWorld(0, CARAVAN_STAGE.height, viewWidth, VIEW_HEIGHT);
      expect(stageBottom.y).toBeCloseTo(-VIEW_HEIGHT / 2, 5);

      // The last tappable row stays above the bottom HUD band.
      const safeRow = caravanStageToWorld(0, HUD_SAFE_STAGE_BOTTOM, viewWidth, VIEW_HEIGHT);
      expect(safeRow.y).toBeGreaterThan(-VIEW_HEIGHT / 2);
    }
  });
});
