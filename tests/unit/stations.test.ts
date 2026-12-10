import { describe, expect, it } from "vitest";

import {
  STATION_IDS,
  STATIONS,
  isStationId,
  nearestStationForUtcOffset,
  resolveStationFromTimeZone,
  stationForId,
} from "../../src/shared/stations";

const REPRESENTATIVE_ZONES: Array<[string, string]> = [
  ["America/Los_Angeles", "americas-west"],
  ["America/New_York", "americas-east"],
  ["Europe/London", "uk-west-europe"],
  ["Europe/Istanbul", "central-east-europe"],
  ["Africa/Casablanca", "north-west-africa"],
  ["Africa/Cairo", "levant-egypt"],
  ["Asia/Riyadh", "arabian-gulf"],
  ["Africa/Nairobi", "east-south-africa"],
  ["Asia/Karachi", "south-asia"],
  ["Asia/Kuala_Lumpur", "southeast-asia"],
  ["Asia/Tokyo", "east-asia"],
  ["Australia/Sydney", "oceania"],
];

describe("twelve curated macro-region Stations", () => {
  it("lists exactly the twelve Stations with their anchor cities", () => {
    expect(STATION_IDS).toEqual([
      "americas-west",
      "americas-east",
      "uk-west-europe",
      "central-east-europe",
      "north-west-africa",
      "levant-egypt",
      "arabian-gulf",
      "east-south-africa",
      "south-asia",
      "southeast-asia",
      "east-asia",
      "oceania",
    ]);

    expect(STATIONS["americas-west"].name).toBe("Americas West");
    expect(STATIONS["americas-west"].anchorCity).toBe("Los Angeles");
    expect(STATIONS["americas-east"].anchorCity).toBe("New York");
    expect(STATIONS["uk-west-europe"].anchorCity).toBe("London");
    expect(STATIONS["central-east-europe"].anchorCity).toBe("Istanbul");
    expect(STATIONS["north-west-africa"].anchorCity).toBe("Casablanca");
    expect(STATIONS["levant-egypt"].anchorCity).toBe("Cairo");
    expect(STATIONS["arabian-gulf"].anchorCity).toBe("Riyadh");
    expect(STATIONS["east-south-africa"].anchorCity).toBe("Nairobi");
    expect(STATIONS["south-asia"].anchorCity).toBe("Karachi");
    expect(STATIONS["southeast-asia"].anchorCity).toBe("Kuala Lumpur");
    expect(STATIONS["east-asia"].anchorCity).toBe("Tokyo");
    expect(STATIONS["oceania"].anchorCity).toBe("Sydney");
  });

  it("gives every Station valid coordinates, an IANA anchor zone and a region-default method", () => {
    for (const id of STATION_IDS) {
      const station = STATIONS[id];
      expect(station.id).toBe(id);
      expect(station.latitude).toBeGreaterThanOrEqual(-90);
      expect(station.latitude).toBeLessThanOrEqual(90);
      expect(station.longitude).toBeGreaterThanOrEqual(-180);
      expect(station.longitude).toBeLessThanOrEqual(180);
      expect([1, 2, 3, 4, 11, 17]).toContain(station.method);
      expect(() => new Intl.DateTimeFormat("en-US", { timeZone: station.timeZone })).not.toThrow();
      expect(station.standardOffsetMinutes).toBeGreaterThanOrEqual(-720);
      expect(station.standardOffsetMinutes).toBeLessThanOrEqual(840);
    }
  });

  it("uses region-appropriate calculation methods (ISNA, MWL, Umm al-Qura, Karachi, JAKIM)", () => {
    expect(STATIONS["americas-west"].method).toBe(2);
    expect(STATIONS["americas-east"].method).toBe(2);
    expect(STATIONS["uk-west-europe"].method).toBe(3);
    expect(STATIONS["central-east-europe"].method).toBe(3);
    expect(STATIONS["north-west-africa"].method).toBe(3);
    expect(STATIONS["levant-egypt"].method).toBe(3);
    expect(STATIONS["arabian-gulf"].method).toBe(4);
    expect(STATIONS["east-south-africa"].method).toBe(3);
    expect(STATIONS["south-asia"].method).toBe(1);
    expect(STATIONS["southeast-asia"].method).toBe(17);
    expect(STATIONS["east-asia"].method).toBe(3);
    expect(STATIONS["oceania"].method).toBe(3);
  });

  it("round-trips every anchor IANA zone back to its own Station", () => {
    for (const id of STATION_IDS) {
      const resolution = resolveStationFromTimeZone(STATIONS[id].timeZone);
      expect(resolution.stationId).toBe(id);
      expect(resolution.source).toBe("iana");
      expect(resolution.station).toBe(STATIONS[id]);
    }
  });
});

describe("IANA time-zone mapping", () => {
  it("maps representative browser zones to all twelve macro-regions", () => {
    for (const [timeZone, stationId] of REPRESENTATIVE_ZONES) {
      const resolution = resolveStationFromTimeZone(timeZone);
      expect(resolution.stationId).toBe(stationId);
      expect(resolution.source).toBe("iana");
    }
  });

  it("is case-sensitive and rejects unknown Station ids", () => {
    expect(isStationId("uk-west-europe")).toBe(true);
    expect(isStationId("UK-West-Europe")).toBe(false);
    expect(isStationId("global")).toBe(false);
    expect(stationForId("not-a-station")).toBeNull();
    expect(stationForId("oceanía")).toBeNull();
  });
});

describe("nearest-UTC-offset fallback", () => {
  it("picks the nearest Station for a raw offset when no IANA zone is available", () => {
    expect(nearestStationForUtcOffset(-480)).toBe("americas-west");
    expect(nearestStationForUtcOffset(-300)).toBe("americas-east");
    expect(nearestStationForUtcOffset(0)).toBe("uk-west-europe");
    expect(nearestStationForUtcOffset(60)).toBe("north-west-africa");
    expect(nearestStationForUtcOffset(120)).toBe("levant-egypt");
    expect(nearestStationForUtcOffset(300)).toBe("south-asia");
    expect(nearestStationForUtcOffset(480)).toBe("southeast-asia");
    expect(nearestStationForUtcOffset(540)).toBe("east-asia");
    expect(nearestStationForUtcOffset(600)).toBe("oceania");
  });

  it("measures offsets circularly near the date line", () => {
    expect(nearestStationForUtcOffset(720)).toBe("oceania");
    expect(nearestStationForUtcOffset(-720)).toBe("oceania");
    expect(nearestStationForUtcOffset(660)).toBe("oceania");
    expect(nearestStationForUtcOffset(-660)).toBe("americas-west");
  });

  it("falls back to the injected offset when the time zone is missing or invalid", () => {
    const missing = resolveStationFromTimeZone(undefined, { fallbackOffsetMinutes: 540 });
    expect(missing.stationId).toBe("east-asia");
    expect(missing.source).toBe("offset");

    const invalid = resolveStationFromTimeZone("Not/AZone", { fallbackOffsetMinutes: -300 });
    expect(invalid.stationId).toBe("americas-east");
    expect(invalid.source).toBe("offset");
  });

  it("uses the offset fallback for a valid but unmapped IANA zone", () => {
    const resolution = resolveStationFromTimeZone("America/Adak", {
      now: new Date("2026-12-09T12:00:00Z"),
    });
    expect(resolution.stationId).toBe("americas-west");
    expect(resolution.source).toBe("offset");
  });
});
