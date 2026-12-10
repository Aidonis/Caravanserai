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

export interface CaravanPlateFrame {
  /** Bottom-anchored uniform scale applied to the painted plate. */
  scale: number;
  /** Horizontal alpha-cut line in plate UV space (0 = bottom, 1 = top). */
  cutY: number;
}

/**
 * Ground-first framing: scale each plate from its bottom edge until its painted
 * horizon sits on the shared 30% line, leaving ~70% of the 9:16 frame for land.
 */
export function roadPlateFrame(biomeId: BiomeId): CaravanPlateFrame {
  const biome = CARAVAN_BIOMES[biomeId];
  const scale = (1 - CARAVAN_TARGET_HORIZON) / (1 - biome.plateHorizon);
  return {
    scale,
    cutY: 1 - CARAVAN_TARGET_HORIZON,
  };
}

/** Stage space mirrors the final-frame prototype: 390 x 693, top-left origin. */
export const CARAVAN_STAGE = { width: 390, height: 693 } as const;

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

/** The leading Howdah rides ahead of the procession, right of centre. */
export const CARAVAN_HOWDAH_SLOT = { nx: 330, ny: 464, z: 6, scale: 1.02 } as const;

/** A companion in the Resting Avatar State rides inside the Howdah pavilion. */
export const CARAVAN_HOWDAH_RESTING_SLOT = { nx: 330, ny: 452, z: 8, scale: 0.4 } as const;

export const CARAVAN_ROAD_FIXTURES = {
  /** Diegetic tea satchel; tapping it Passes Tea & Dates. */
  teaSatchel: { nx: 282, ny: 498, z: 10, radius: 30 },
  /** Diegetic lantern fixture prepared for Dua Lanterns. */
  lantern: { nx: 300, ny: 418, z: 9, radius: 30 },
} as const;
