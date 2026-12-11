import { MAJLIS_SEATS_PER_CLUSTER, OPEN_FRONT_HEX_5_ANGLES } from "./constants";

/**
 * Fixed Majlis ring around the central octagonal fountain. Slot 0 is the
 * foreground-left hero position used for the local visitor's own Majlis; the
 * remaining slots step back clockwise around the fountain.
 */
export interface MajlisClusterSlot {
  x: number;
  y: number;
  /** Horizontal radius of the open-front hexagon. */
  radius: number;
  scale: number;
  /** 0 = foreground, 2 = furthest back. */
  layer: 0 | 1 | 2;
}

export const MAJLIS_CLUSTER_SLOTS: readonly MajlisClusterSlot[] = [
  { x: -7, y: -33, radius: 8.4, scale: 1.1, layer: 0 },
  { x: 12, y: -29, radius: 7.6, scale: 0.95, layer: 1 },
  { x: 18, y: -17, radius: 6.8, scale: 0.82, layer: 1 },
  { x: 7, y: -5, radius: 6.2, scale: 0.72, layer: 2 },
  { x: -7, y: -5, radius: 6.2, scale: 0.72, layer: 2 },
  { x: -14, y: -17, radius: 6.8, scale: 0.82, layer: 1 },
];

export interface MajlisSeatPoint {
  x: number;
  y: number;
  z: number;
  scale: number;
  /** Layout ring slot the cluster is rendered in (0 = local hero). */
  slotIndex: number;
  angle: number;
}

/**
 * Rotate the cluster ring so the local visitor's Majlis always lands in the
 * foreground hero slot while every other cluster keeps its clockwise
 * placement relative to them.
 */
export function orientedMajlisSlot(clusterIndex: number, localMajlisIndex: number): number {
  const count = MAJLIS_CLUSTER_SLOTS.length;
  return (((clusterIndex - localMajlisIndex) % count) + count) % count;
}

/** World-space point for one visitor's seat inside its oriented Majlis. */
export function majlisSeatPoint(
  clusterIndex: number,
  seatIndex: number,
  localMajlisIndex: number,
): MajlisSeatPoint {
  const slotIndex = orientedMajlisSlot(clusterIndex, localMajlisIndex);
  const slot = MAJLIS_CLUSTER_SLOTS[slotIndex];
  const angle = OPEN_FRONT_HEX_5_ANGLES[seatIndex % MAJLIS_SEATS_PER_CLUSTER];
  const radius = slot.radius;

  return {
    x: slot.x + Math.cos(angle) * radius,
    y: slot.y + Math.sin(angle) * radius * 0.52,
    z: 4 - slotIndex * 0.15,
    scale: slot.scale,
    slotIndex,
    angle,
  };
}
