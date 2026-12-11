import { describe, expect, it } from "vitest";

import {
  MAJLIS_CLUSTER_SLOTS,
  majlisSeatPoint,
  orientedMajlisSlot,
} from "../../src/shared/courtyard-layout";
import {
  COURTYARD_MAJLIS_COUNT,
  MAJLIS_SEATS_PER_CLUSTER,
  OPEN_FRONT_HEX_5_ANGLES,
} from "../../src/shared/constants";

function angularDistance(a: number, b: number): number {
  const twoPi = Math.PI * 2;
  const d = Math.abs(a - b) % twoPi;
  return Math.min(d, twoPi - d);
}

describe("local Majlis framing", () => {
  it("always places the local visitor's own cluster in the foreground hero slot", () => {
    for (let localIndex = 0; localIndex < COURTYARD_MAJLIS_COUNT; localIndex++) {
      expect(orientedMajlisSlot(localIndex, localIndex)).toBe(0);

      for (let seatIndex = 0; seatIndex < MAJLIS_SEATS_PER_CLUSTER; seatIndex++) {
        const point = majlisSeatPoint(localIndex, seatIndex, localIndex);
        expect(point.slotIndex).toBe(0);
        expect(point.scale).toBe(MAJLIS_CLUSTER_SLOTS[0].scale);
      }
    }
  });

  it("keeps every other cluster in its original clockwise order around the fountain", () => {
    for (let localIndex = 0; localIndex < COURTYARD_MAJLIS_COUNT; localIndex++) {
      const orderedClusters = Array.from({ length: COURTYARD_MAJLIS_COUNT }, (_, slotIndex) => slotIndex)
        .map((slotIndex) =>
          Array.from({ length: COURTYARD_MAJLIS_COUNT }, (_, clusterIndex) => clusterIndex).find(
            (clusterIndex) => orientedMajlisSlot(clusterIndex, localIndex) === slotIndex,
          ),
        );

      expect(orderedClusters).toEqual(
        Array.from({ length: COURTYARD_MAJLIS_COUNT }, (_, offset) => (localIndex + offset) % COURTYARD_MAJLIS_COUNT),
      );
    }
  });

  it("frames the hero slot closest to the camera, low and to the left", () => {
    const hero = MAJLIS_CLUSTER_SLOTS[0];
    expect(hero.x).toBeLessThan(0);
    for (const slot of MAJLIS_CLUSTER_SLOTS.slice(1)) {
      expect(hero.y).toBeLessThan(slot.y);
      expect(hero.scale).toBeGreaterThan(slot.scale);
    }
  });
});

describe("open-front hex seating", () => {
  it("gives all thirty visitors a distinct seat point", () => {
    const points = [] as Array<{ x: number; y: number }>;
    for (let majlisIndex = 0; majlisIndex < COURTYARD_MAJLIS_COUNT; majlisIndex++) {
      for (let seatIndex = 0; seatIndex < MAJLIS_SEATS_PER_CLUSTER; seatIndex++) {
        points.push(majlisSeatPoint(majlisIndex, seatIndex, 0));
      }
    }

    expect(points).toHaveLength(COURTYARD_MAJLIS_COUNT * MAJLIS_SEATS_PER_CLUSTER);
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        expect(Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y)).toBeGreaterThan(1.2);
      }
    }
  });

  it("leaves the camera-facing edge of every hexagon open", () => {
    for (let majlisIndex = 0; majlisIndex < COURTYARD_MAJLIS_COUNT; majlisIndex++) {
      for (const angle of OPEN_FRONT_HEX_5_ANGLES) {
        const point = majlisSeatPoint(majlisIndex, OPEN_FRONT_HEX_5_ANGLES.indexOf(angle), 0);
        expect(point.angle).toBe(angle);
        expect(angularDistance(angle, -Math.PI / 2)).toBeGreaterThan(0.9);
      }

      const centre = MAJLIS_CLUSTER_SLOTS[majlisIndex];
      for (let seatIndex = 0; seatIndex < MAJLIS_SEATS_PER_CLUSTER; seatIndex++) {
        const point = majlisSeatPoint(majlisIndex, seatIndex, 0);
        // no seat dips into the front opening below the cluster's mid-line
        expect(point.y).toBeGreaterThan(centre.y - centre.radius * 0.4);
      }
    }
  });
});
