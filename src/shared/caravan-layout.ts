/**
 * Two local On the Road biomes. The biome is a local ambience choice only:
 * it lives in localStorage and is never persisted by CaravanDO.
 */
export type BiomeId = "dunes" | "oasis";
export interface CaravanSkylinePoint {
  /** Fraction across the plate, 0 = left edge, 1 = right edge. */
  x: number;
  /** Fraction down the plate, 0 = top edge, 1 = bottom edge. */
  y: number;
}

export interface CaravanBiome {
  id: BiomeId;
  name: string;
  plate: string;
  /** Painted horizon as a fraction from the top of the plate image. */
  plateHorizon: number;
  /** Alpha-cutout skyline in plate space, preserving dunes and palm silhouettes. */
  skyline: readonly CaravanSkylinePoint[];
}

export const CARAVAN_TARGET_HORIZON = 0.30;

export const CARAVAN_BIOMES: Record<BiomeId, CaravanBiome> = {
  dunes: {
    id: "dunes",
    name: "Golden Erg Dunes",
    plate: "/plates/caravan-road-dunes.jpg",
    // The painted dune ridge sits above the darkest foreground erg; cutting at
    // the ridge keeps the sunlit sand band instead of leaving a flat black field.
    plateHorizon: 0.6,
    skyline: [
      { x: 0, y: 0.59 },
      { x: 0.12, y: 0.58 },
      { x: 0.24, y: 0.59 },
      { x: 0.38, y: 0.6 },
      { x: 0.52, y: 0.61 },
      { x: 0.68, y: 0.61 },
      { x: 0.82, y: 0.6 },
      { x: 0.92, y: 0.62 },
      { x: 1, y: 0.63 },
    ],
  },
  oasis: {
    id: "oasis",
    name: "Moonlit Wadi & Palms",
    plate: "/plates/caravan-road-oasis.jpg",
    plateHorizon: 0.48,
    skyline: [
      { x: 0, y: 0.43 },
      { x: 0.12, y: 0.44 },
      { x: 0.2, y: 0.49 },
      { x: 0.34, y: 0.48 },
      { x: 0.48, y: 0.51 },
      { x: 0.56, y: 0.56 },
      { x: 0.68, y: 0.52 },
      { x: 0.76, y: 0.47 },
      { x: 0.87, y: 0.47 },
      { x: 1, y: 0.46 },
    ],
  },
};

export const CARAVAN_BIOME_LIST: readonly CaravanBiome[] = [
  CARAVAN_BIOMES.dunes,
  CARAVAN_BIOMES.oasis,
];

export function isBiomeId(value: unknown): value is BiomeId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(CARAVAN_BIOMES, value);
}

/** A purely local ambience choice: localStorage only, never sent to CaravanDO. */
export type SceneMode = "on_the_road" | "campsite";

export interface SceneModeMeta {
  id: SceneMode;
  label: string;
}

export const CARAVAN_SCENE_MODES: readonly SceneModeMeta[] = [
  { id: "on_the_road", label: "On the Road" },
  { id: "campsite", label: "Campsite" },
] as const;

export function isSceneMode(value: unknown): value is SceneMode {
  return value === "on_the_road" || value === "campsite";
}

export interface CaravanPlateFrame {
  /** Bottom-anchored uniform scale applied to the painted plate. */
  scale: number;
  /** Horizontal alpha-cut line in plate UV space (0 = bottom, 1 = top). */
  cutY: number;
}

/**
 * Ground-first framing: scale any painted plate from its bottom edge until its
 * horizon sits on the shared 30% line, leaving ~70% of the 9:16 frame for land.
 * Every Caravan scene frames its plate through this one path.
 */
export function plateFrameFor(plateHorizon: number): CaravanPlateFrame {
  return {
    scale: (1 - CARAVAN_TARGET_HORIZON) / (1 - plateHorizon),
    cutY: 1 - CARAVAN_TARGET_HORIZON,
  };
}

export function roadPlateFrame(biomeId: BiomeId): CaravanPlateFrame {
  return plateFrameFor(CARAVAN_BIOMES[biomeId].plateHorizon);
}

/** Stage space mirrors the final-frame prototype: 390 x 693, top-left origin. */
export const CARAVAN_STAGE = { width: 390, height: 693 } as const;

/**
 * Last stage-space row a tap target may occupy: below this the bottom dock and
 * scene pill would sit between a thumb and the fixture.
 */
export const CARAVAN_HUD_SAFE_BOTTOM = 596;

/**
 * The one projection from the 390 x 693 final-frame stage into stage world
 * units. The scale fits the whole 9:16 composition instead of stretching it, so
 * a taller phone keeps every silhouette in proportion, and the stage rests on
 * the bottom edge: extra height becomes sky above the same ground-first
 * framing rather than an empty foreground under the procession. A 9:16
 * viewport reproduces the hand-authored coordinates exactly.
 *
 * `viewWidth` / `viewHeight` are the orthographic camera's world extent
 * (`StageRenderer.viewWidth`, `VIEW_HEIGHT`); `nx` / `ny` are stage pixels.
 */
export function caravanStageToWorld(
  nx: number,
  ny: number,
  viewWidth: number,
  viewHeight: number,
): { x: number; y: number } {
  const scale = Math.min(viewWidth / CARAVAN_STAGE.width, viewHeight / CARAVAN_STAGE.height);
  return {
    x: (nx - CARAVAN_STAGE.width / 2) * scale,
    y: -viewHeight / 2 + (CARAVAN_STAGE.height - ny) * scale,
  };
}

export interface CaravanRoadLane {
  nx: number;
  ny: number;
  z: number;
  scale: number;
}

export interface CaravanRoadSlot {
  /** Visual order, left to right. */
  index: number;
  nx: number;
  foreground: CaravanRoadLane;
  midground: CaravanRoadLane;
}

/**
 * Eight hand-authored procession columns. They stop short of the leading
 * Howdah (which now stands taller and wider) and keep a ~20 px edge margin on
 * a 390 px frame, so every roster from 1 to 8 stays inside the stage without
 * clipping the Howdah or the bottom HUD.
 */
const PROCESSION_X = [36, 68, 100, 132, 164, 196, 228, 260] as const;
const FOREGROUND_Y = 486;
const MIDGROUND_Y = 414;

/**
 * Hand-authored two-column procession behind the leading Howdah. Every roster
 * size uses the same right-most (nearest-Howdah) slots, so a solo Caravan still
 * walks beside its Howdah instead of drifting to the edge of the frame.
 */
export const CARAVAN_ROAD_MEMBER_SLOTS: readonly CaravanRoadSlot[] = PROCESSION_X.map(
  (nx, index) => ({
    index,
    nx,
    foreground: { nx, ny: FOREGROUND_Y, z: 6, scale: 0.99 },
    midground: { nx, ny: MIDGROUND_Y, z: 3, scale: 0.78 },
  }),
);

export function roadProcessionSlots(count: number): CaravanRoadSlot[] {
  const safeCount = Math.max(1, Math.min(CARAVAN_ROAD_MEMBER_SLOTS.length, Math.round(count)));
  return CARAVAN_ROAD_MEMBER_SLOTS.slice(CARAVAN_ROAD_MEMBER_SLOTS.length - safeCount);
}

export type CaravanRoadLaneId = "foreground" | "midground";

/**
 * Every lane a Caravan silhouette can occupy: the two road columns, the Howdah
 * pavilion, a Campsite seat and the Campsite tent nook.
 */
export type CaravanSceneLane = CaravanRoadLaneId | "howdah" | "campsite" | "tent";

export interface CaravanRoadPosition extends CaravanRoadLane {
  lane: CaravanRoadLaneId;
}

/**
 * Member 0 always leads nearest the Howdah; later members extend rearward to
 * the left. Online companions take the foreground lane, away companions keep
 * their warm silhouette in the midground lane.
 */
export function roadMemberPosition(
  memberIndex: number,
  memberCount: number,
  online: boolean,
): CaravanRoadPosition {
  const slots = roadProcessionSlots(memberCount);
  const safeIndex = Math.max(0, Math.min(slots.length - 1, Math.floor(memberIndex)));
  const slot = slots[slots.length - 1 - safeIndex];
  const lane = online ? slot.foreground : slot.midground;
  const densityScale = slots.length >= 7 ? 0.9 : slots.length >= 5 ? 0.95 : 1;
  return {
    nx: lane.nx,
    ny: lane.ny,
    z: lane.z,
    scale: lane.scale * densityScale,
    lane: online ? "foreground" : "midground",
  };
}

/**
 * One member's active Dua Lantern hangs softly beside their silhouette On the
 * Road. The anchor is derived from the shared procession lane so a lantern
 * never floats independently of the companion who lit it.
 */
export interface CaravanLanternAnchor {
  nx: number;
  ny: number;
  z: number;
  scale: number;
}

/**
 * A lantern hangs just beside the companion's shoulder, clear of the torso
 * centre that opens Avatar State. The pointer resolver in the scene still
 * compares centre distances, so the two tap targets never fight.
 */
const ROAD_LANTERN_OFFSET = { dx: 26, dy: -46, z: 0.4, scale: 0.92 } as const;

export function roadLanternPosition(
  memberIndex: number,
  memberCount: number,
  online: boolean,
): CaravanLanternAnchor {
  const companion = roadMemberPosition(memberIndex, memberCount, online);
  return {
    nx: companion.nx + ROAD_LANTERN_OFFSET.dx,
    ny: companion.ny + ROAD_LANTERN_OFFSET.dy,
    z: companion.z + ROAD_LANTERN_OFFSET.z,
    scale: companion.scale * ROAD_LANTERN_OFFSET.scale,
  };
}

/** The leading Howdah rides ahead of the procession, right of centre. */
export const CARAVAN_HOWDAH_SLOT = { nx: 330, ny: 464, z: 6, scale: 1.02 } as const;

/** A companion in the Resting Avatar State rides inside the Howdah pavilion. */
export const CARAVAN_HOWDAH_RESTING_SLOT = { nx: 330, ny: 452, z: 8, scale: 0.4 } as const;

/** A tap-able diegetic prop: stage anchor plus its projected hit target. */
export interface CaravanFixture {
  nx: number;
  ny: number;
  z: number;
  /** Model-space X offset from the prop origin to the tap target centre. */
  hitOffsetX?: number;
  /** Model-space Y offset from the prop origin to the tap target centre. */
  hitOffsetY: number;
  /** Generous thumb-friendly tap radius in CSS pixels. */
  radius: number;
}

export const CARAVAN_ROAD_FIXTURES = {
  /** Diegetic tea satchel; tapping it Passes Tea & Dates. */
  teaSatchel: { nx: 282, ny: 498, z: 10, hitOffsetY: 1.1, radius: 30 },
  /** Diegetic lantern fixture prepared for Dua Lanterns. */
  lantern: { nx: 300, ny: 418, z: 9, hitOffsetX: 2.3, hitOffsetY: 6.3, radius: 30 },
  /**
   * Brass travel kettle slung from the leading Howdah's pack frame, so the
   * Welcome Kettle stays reachable On the Road as well as at the Campsite.
   */
  kettle: { nx: 292, ny: 452, z: 10, hitOffsetY: 1.6, radius: 30 },
} as const satisfies Record<string, CaravanFixture>;

// ---------------------------------------------------------------------------
// The Campsite: a hearth-centred clearing for the same 1-8 companions.
// Every coordinate below is a local stage anchor, never shared state.
// ---------------------------------------------------------------------------

export interface CaravanCampsitePlate {
  plate: string;
  /** Painted horizon as a fraction from the top of the plate image. */
  plateHorizon: number;
  skyline: readonly CaravanSkylinePoint[];
}

/** Ground-first painted clearing: the tent corner at left, dunes at right. */
export const CAMPSITE_PLATE: CaravanCampsitePlate = {
  plate: "/plates/caravan-campsite.jpg",
  plateHorizon: 0.5,
  skyline: [
    { x: 0, y: 0.37 },
    { x: 0.06, y: 0.41 },
    { x: 0.14, y: 0.43 },
    { x: 0.22, y: 0.45 },
    { x: 0.3, y: 0.46 },
    { x: 0.36, y: 0.52 },
    { x: 0.56, y: 0.52 },
    { x: 0.78, y: 0.53 },
    { x: 0.85, y: 0.46 },
    { x: 0.91, y: 0.52 },
    { x: 1, y: 0.52 },
  ],
};

/** Same 30% sky / 70% land framing as On the Road. */
export function campsitePlateFrame(): CaravanPlateFrame {
  return plateFrameFor(CAMPSITE_PLATE.plateHorizon);
}

export interface CaravanCampsiteSlot {
  /** Visual order, index 0 is the closest seat by the hearth. */
  index: number;
  nx: number;
  ny: number;
  z: number;
  scale: number;
}

/**
 * Eight hand-authored seats ringing the campfire. With a shorter roster the
 * first slots fill, so a solo Caravan still sits warmly beside the fire
 * instead of at the edge of the clearing. The centre column stays empty at
 * every depth so the flames, the kettle tripod and the foreground tray are
 * never hidden behind a standing silhouette.
 */
const CAMPSITE_SLOT_POINTS: ReadonlyArray<Omit<CaravanCampsiteSlot, "index">> = [
  { nx: 126, ny: 540, z: 10, scale: 1.02 }, // 0: you, foreground left of the hearth
  { nx: 264, ny: 540, z: 10, scale: 1.02 }, // 1: foreground right of the hearth
  { nx: 78, ny: 494, z: 9, scale: 0.98 }, // 2: left flank
  { nx: 312, ny: 494, z: 9, scale: 0.98 }, // 3: right flank
  { nx: 132, ny: 432, z: 4, scale: 0.9 }, // 4: back left
  { nx: 258, ny: 432, z: 4, scale: 0.9 }, // 5: back right
  { nx: 166, ny: 408, z: 3, scale: 0.86 }, // 6: back centre left
  { nx: 224, ny: 408, z: 3, scale: 0.86 }, // 7: back centre right
];

export const CARAVAN_CAMPSITE_MEMBER_SLOTS: readonly CaravanCampsiteSlot[] =
  CAMPSITE_SLOT_POINTS.map((slot, index) => ({ index, ...slot }));

export function campsiteMemberPosition(memberIndex: number): CaravanCampsiteSlot {
  const safeIndex = Math.max(
    0,
    Math.min(CARAVAN_CAMPSITE_MEMBER_SLOTS.length - 1, Math.floor(memberIndex)),
  );
  return CARAVAN_CAMPSITE_MEMBER_SLOTS[safeIndex];
}

/** The left tent nook where Resting silhouettes settle on cushions. */
export const CARAVAN_CAMPSITE_TENT_NOOK = {
  nx: 44,
  ny: 404,
  z: 3,
  scale: 0.86,
  resting: true,
  hitOffsetY: 2.8,
  radius: 34,
} as const;

export type CaravanCampsiteFixture = CaravanFixture;

/** 1:1 dock-to-fixture parity for the four Caravan actions at the Campsite. */
export const CARAVAN_CAMPSITE_FIXTURES = {
  /** Central hearth, seated in the painted stone ring at the clearing's heart. */
  campfire: { nx: 195, ny: 462, z: 6, hitOffsetY: 4.4, radius: 34 },
  /** Simmering Welcome Kettle tripod, a step right of the fire. */
  kettle: { nx: 242, ny: 456, z: 7, hitOffsetY: 5.6, radius: 32 },
  /** Foreground Tea & Dates tray, closest to the seated companions. */
  teaTray: { nx: 195, ny: 566, z: 9, hitOffsetY: 2, radius: 32 },
  /**
   * Right-side Belongings Lantern Rack. Its Light tap anchor rides the upper
   * crossbeam above the three hanging shelves, so a full rack never swallows
   * the fixture: tapping the crossbeam still opens the Light wheel.
   */
  lanternRack: { nx: 336, ny: 404, z: 4, hitOffsetY: 10.6, radius: 34 },
} as const satisfies Record<string, CaravanCampsiteFixture>;

/** At most one active Dua Lantern per member: eight rack hooks. */
export const CARAVAN_LANTERN_RACK_CAP = 8;

/**
 * Eight hanging points across the right-side Belongings Lantern Rack. The
 * slots follow the rack's three shelves so a full Caravan reads as a warm
 * cluster rather than a single crowded lantern.
 */
const CAMPSITE_RACK_LANTERN_POINTS: ReadonlyArray<Omit<CaravanLanternAnchor, "z">> = [
  { nx: 312, ny: 390, scale: 0.94 }, // bottom shelf, left
  { nx: 336, ny: 390, scale: 0.94 }, // bottom shelf, centre
  { nx: 360, ny: 390, scale: 0.94 }, // bottom shelf, right
  { nx: 312, ny: 372, scale: 0.9 }, // middle shelf, left
  { nx: 336, ny: 372, scale: 0.9 }, // middle shelf, centre
  { nx: 360, ny: 372, scale: 0.9 }, // middle shelf, right
  { nx: 324, ny: 354, scale: 0.86 }, // top shelf, left
  { nx: 348, ny: 354, scale: 0.86 }, // top shelf, right
];

export const CARAVAN_CAMPSITE_LANTERN_RACK_SLOTS: readonly CaravanLanternAnchor[] =
  CAMPSITE_RACK_LANTERN_POINTS.map((slot) => ({ ...slot, z: 5 }));

export function campsiteRackLanternPosition(lanternIndex: number): CaravanLanternAnchor {
  const safeIndex = Math.max(
    0,
    Math.min(CARAVAN_CAMPSITE_LANTERN_RACK_SLOTS.length - 1, Math.floor(lanternIndex)),
  );
  return CARAVAN_CAMPSITE_LANTERN_RACK_SLOTS[safeIndex];
}

/** One cushion seat inside the left tent nook. */
export interface CaravanCampsiteNookSeat {
  nx: number;
  ny: number;
  z: number;
  scale: number;
}

/** Widest cushion row that still reads as sitting inside the painted tent. */
const NOOK_ROW_SPREAD = 76;
const NOOK_SEAT_STEP_MAX = 40;
/** Each seat away from the row's centre settles a little deeper on the rug. */
const NOOK_SEAT_DEPTH = 2;

/**
 * Resting silhouettes share the left tent nook, so two or more of them sit
 * side-by-side on its cushions instead of stacking on one identical anchor.
 * A solo Resting member keeps the hand-authored nook anchor exactly.
 */
export function campsiteNookPosition(
  restingIndex: number,
  restingCount: number,
): CaravanCampsiteNookSeat {
  const safeCount = Math.max(1, Math.round(restingCount));
  const safeIndex = Math.max(0, Math.min(safeCount - 1, Math.floor(restingIndex)));
  const step =
    safeCount > 1 ? Math.min(NOOK_SEAT_STEP_MAX, NOOK_ROW_SPREAD / (safeCount - 1)) : 0;
  const offset = safeIndex - (safeCount - 1) / 2;
  return {
    nx: CARAVAN_CAMPSITE_TENT_NOOK.nx + offset * step,
    ny: CARAVAN_CAMPSITE_TENT_NOOK.ny + Math.abs(offset) * NOOK_SEAT_DEPTH,
    z: CARAVAN_CAMPSITE_TENT_NOOK.z,
    scale: CARAVAN_CAMPSITE_TENT_NOOK.scale,
  };
}
