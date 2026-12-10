import { afterEach, describe, expect, it, vi } from "vitest";

import { loadStationPrayerDay } from "../../src/client/state/station-clock";
import { readPrayerDayCache } from "../../src/client/state/storage";
import { formatDateKey, type PrayerFetch } from "../../src/shared/prayer-clock";
import { STATIONS } from "../../src/shared/stations";

const station = STATIONS["uk-west-europe"];
const date = new Date("2026-12-09T12:00:00Z");

const SAMPLE_TIMINGS = {
  Fajr: "06:12",
  Sunrise: "07:38",
  Dhuhr: "12:10",
  Asr: "14:23",
  Maghrib: "16:41",
  Isha: "18:07",
};

function aladhanPayload(): unknown {
  return {
    code: 200,
    status: "OK",
    data: {
      timings: SAMPLE_TIMINGS,
      date: { gregorian: { date: "09-12-2026" } },
      meta: { timezone: station.timeZone },
    },
  };
}

/** Minimal in-memory Storage so the client cache can run under Node. */
function memoryStorage(): Storage {
  const entries = new Map<string, string>();
  return {
    get length() {
      return entries.size;
    },
    clear() {
      entries.clear();
    },
    getItem(key: string) {
      return entries.get(key) ?? null;
    },
    key(index: number) {
      return [...entries.keys()][index] ?? null;
    },
    removeItem(key: string) {
      entries.delete(key);
    },
    setItem(key: string, value: string) {
      entries.set(key, value);
    },
  };
}

function useMemoryStorage(): void {
  vi.stubGlobal("window", { localStorage: memoryStorage() });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Station prayer-day cache", () => {
  it("does not cache a fallback and retries AlAdhan on the next load", async () => {
    useMemoryStorage();
    const dateKey = formatDateKey(date, station.timeZone);

    const failingFetch: PrayerFetch = async () => {
      throw new Error("offline");
    };
    const fallback = await loadStationPrayerDay(station, date, failingFetch);
    expect(fallback.source).toBe("fallback");
    expect(fallback.dateKey).toBe(dateKey);
    expect(readPrayerDayCache(station.id, dateKey)).toBeNull();

    const succeedingFetch = vi.fn<PrayerFetch>(async () => ({
      ok: true,
      status: 200,
      json: async () => aladhanPayload(),
    }));
    const live = await loadStationPrayerDay(station, date, succeedingFetch);

    expect(succeedingFetch).toHaveBeenCalledTimes(1);
    expect(live.source).toBe("aladhan");
    expect(readPrayerDayCache(station.id, dateKey)?.source).toBe("aladhan");
  });

  it("reuses a cached AlAdhan response without another request", async () => {
    useMemoryStorage();
    const fetchImpl = vi.fn<PrayerFetch>(async () => ({
      ok: true,
      status: 200,
      json: async () => aladhanPayload(),
    }));

    const first = await loadStationPrayerDay(station, date, fetchImpl);
    const second = await loadStationPrayerDay(station, date, fetchImpl);

    expect(first.source).toBe("aladhan");
    expect(second.source).toBe("aladhan");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(second.times).toEqual(first.times);
  });
});
