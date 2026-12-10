import { describe, expect, it } from "vitest";

import { STATIONS } from "../../src/shared/stations";
import {
  IFTAR_GLOW_AFTER_MINUTES,
  IFTAR_GLOW_BEFORE_MINUTES,
  PRAYER_ORDER,
  SUHOOR_GLOW_AFTER_MINUTES,
  SUHOOR_GLOW_BEFORE_MINUTES,
  SYNODIC_MONTH_DAYS,
  buildAladhanUrl,
  computeFallbackPrayerTimes,
  fetchPrayerTimesForStation,
  formatClockTime,
  formatDateKey,
  formatHorizonPill,
  lunarIllumination,
  parseAladhanTimings,
  resolveDiurnalPhase,
  resolveGlow,
  resolvePrayerClock,
  type PrayerTimes,
  type PrayerFetch,
} from "../../src/shared/prayer-clock";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY_UTC = Date.UTC(2026, 11, 9, 0, 0);

function atHour(hours: number): number {
  return DAY_UTC + Math.round(hours * HOUR);
}

function sampleTimes(): PrayerTimes {
  return {
    fajr: atHour(5),
    sunrise: atHour(6.5),
    dhuhr: atHour(12),
    asr: atHour(16.25),
    maghrib: atHour(18.75),
    isha: atHour(20),
  };
}

function samplePayload(times: Record<string, string>, timezone = "Europe/London"): unknown {
  return {
    code: 200,
    status: "OK",
    data: {
      timings: {
        Fajr: times.Fajr,
        Sunrise: times.Sunrise,
        Dhuhr: times.Dhuhr,
        Asr: times.Asr,
        Maghrib: times.Maghrib,
        Isha: times.Isha,
      },
      date: { gregorian: { date: "09-12-2026" } },
      meta: { timezone },
    },
  };
}

const SAMPLE_TIMINGS = {
  Fajr: "06:12",
  Sunrise: "07:38",
  Dhuhr: "12:10",
  Asr: "14:23",
  Maghrib: "16:41",
  Isha: "18:07",
};

describe("AlAdhan request surface", () => {
  it("builds an explicit DD-MM-YYYY timings URL with anchor coordinates and method", () => {
    const url = buildAladhanUrl({
      date: new Date("2026-12-09T12:00:00Z"),
      latitude: 51.5074,
      longitude: -0.1278,
      method: 3,
      timeZone: "Europe/London",
    });

    expect(url).toContain("https://api.aladhan.com/v1/timings/09-12-2026");
    expect(url).toContain("latitude=51.5074");
    expect(url).toContain("longitude=-0.1278");
    expect(url).toContain("method=3");
    expect(url).not.toContain("timezonestring");
  });

  it("formats the requested date in the Station anchor time zone", () => {
    const lateUtc = new Date("2026-12-09T02:00:00Z");
    expect(formatDateKey(lateUtc, "America/New_York")).toBe("08-12-2026");
    expect(formatDateKey(lateUtc, "Europe/London")).toBe("09-12-2026");
  });

  it("parses a live AlAdhan payload into absolute prayer epochs", () => {
    const times = parseAladhanTimings(samplePayload(SAMPLE_TIMINGS), {
      date: new Date("2026-12-09T12:00:00Z"),
      timeZone: "Europe/London",
    });

    expect(times).not.toBeNull();
    expect(times!.fajr).toBe(Date.UTC(2026, 11, 9, 6, 12));
    expect(times!.sunrise).toBe(Date.UTC(2026, 11, 9, 7, 38));
    expect(times!.dhuhr).toBe(Date.UTC(2026, 11, 9, 12, 10));
    expect(times!.asr).toBe(Date.UTC(2026, 11, 9, 14, 23));
    expect(times!.maghrib).toBe(Date.UTC(2026, 11, 9, 16, 41));
    expect(times!.isha).toBe(Date.UTC(2026, 11, 9, 18, 7));
  });

  it("strips AlAdhan time-zone suffixes and honours the anchor offset", () => {
    const times = parseAladhanTimings(
      samplePayload(
        {
          Fajr: "05:10 (EET)",
          Sunrise: "06:30 (EET)",
          Dhuhr: "11:50 (EET)",
          Asr: "15:05 (EET)",
          Maghrib: "16:00 (EET)",
          Isha: "17:30 (EET)",
        },
        "Asia/Riyadh",
      ),
      { date: new Date("2026-12-09T12:00:00Z"), timeZone: "Asia/Riyadh" },
    );

    expect(times).not.toBeNull();
    // Riyadh is UTC+3 in December, so 05:10 local is 02:10 UTC.
    expect(times!.fajr).toBe(Date.UTC(2026, 11, 9, 2, 10));
    expect(times!.maghrib).toBe(Date.UTC(2026, 11, 9, 13, 0));
  });

  it("rejects malformed payloads instead of inventing times", () => {
    expect(parseAladhanTimings(null, { date: new Date(), timeZone: "UTC" })).toBeNull();
    expect(parseAladhanTimings({ data: {} }, { date: new Date(), timeZone: "UTC" })).toBeNull();
    expect(
      parseAladhanTimings(samplePayload({ ...SAMPLE_TIMINGS, Fajr: "nope" }), {
        date: new Date("2026-12-09T12:00:00Z"),
        timeZone: "UTC",
      }),
    ).toBeNull();
  });

  it("fetches browser-direct and reports the AlAdhan source on success", async () => {
    const fetchImpl: PrayerFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => samplePayload(SAMPLE_TIMINGS),
    });

    const result = await fetchPrayerTimesForStation(STATIONS["uk-west-europe"], new Date("2026-12-09T12:00:00Z"), {
      fetchImpl,
    });

    expect(result.source).toBe("aladhan");
    expect(result.times.fajr).toBe(Date.UTC(2026, 11, 9, 6, 12));
  });

  it("falls back to deterministic solar math when the request fails", async () => {
    const fetchImpl: PrayerFetch = async () => {
      throw new Error("offline");
    };

    const result = await fetchPrayerTimesForStation(STATIONS["uk-west-europe"], new Date("2026-12-09T12:00:00Z"), {
      fetchImpl,
    });

    expect(result.source).toBe("fallback");
    expect(result.times.fajr).toBeLessThan(result.times.sunrise);
    expect(result.times.sunrise).toBeLessThan(result.times.dhuhr);
    expect(result.times.dhuhr).toBeLessThan(result.times.asr);
    expect(result.times.asr).toBeLessThan(result.times.maghrib);
    expect(result.times.maghrib).toBeLessThan(result.times.isha);
  });

  it("falls back when AlAdhan responds with an error status", async () => {
    const fetchImpl: PrayerFetch = async () => ({
      ok: false,
      status: 503,
      json: async () => ({}),
    });

    const result = await fetchPrayerTimesForStation(STATIONS["arabian-gulf"], new Date("2026-12-09T12:00:00Z"), {
      fetchImpl,
    });
    expect(result.source).toBe("fallback");
  });
});

describe("deterministic solar fallback", () => {
  it("keeps the five-prayer progression ordered for every Station across seasons", () => {
    for (const station of Object.values(STATIONS)) {
      for (const date of [new Date("2026-06-21T12:00:00Z"), new Date("2026-12-09T12:00:00Z")]) {
        const times = computeFallbackPrayerTimes({
          date,
          latitude: station.latitude,
          longitude: station.longitude,
          method: station.method,
          timeZone: station.timeZone,
        });

        const ordered = PRAYER_ORDER.map((name) => times[name]);
        for (let index = 1; index < ordered.length; index++) {
          expect(ordered[index]).toBeGreaterThan(ordered[index - 1]);
        }
        expect(times.fajr).toBeLessThan(times.sunrise - 20 * MINUTE);
        expect(times.sunrise).toBeLessThan(times.maghrib);
        expect(times.isha).toBeGreaterThan(times.maghrib);
      }
    }
  });

  it("places Dhuhr near solar noon at the Station longitude", () => {
    for (const station of Object.values(STATIONS)) {
      const date = new Date("2026-12-09T12:00:00Z");
      const times = computeFallbackPrayerTimes({
        date,
        latitude: station.latitude,
        longitude: station.longitude,
        method: station.method,
        timeZone: station.timeZone,
      });

      const solarNoonUtc = Date.UTC(2026, 11, 9) + (720 - 4 * station.longitude) * MINUTE;
      expect(Math.abs(times.dhuhr - solarNoonUtc)).toBeLessThan(30 * MINUTE);
    }
  });

  it("uses the Umm al-Qura ninety-minute Isha interval for the Gulf Station", () => {
    const station = STATIONS["arabian-gulf"];
    const times = computeFallbackPrayerTimes({
      date: new Date("2026-12-09T12:00:00Z"),
      latitude: station.latitude,
      longitude: station.longitude,
      method: station.method,
      timeZone: station.timeZone,
    });
    expect(times.isha - times.maghrib).toBeCloseTo(90 * MINUTE, -4);
  });
});

describe("Suhoor Glow and Iftar Glow windows", () => {
  const times = sampleTimes();

  it("opens Suhoor Glow ninety minutes before Fajr and closes fifteen minutes after", () => {
    expect(SUHOOR_GLOW_BEFORE_MINUTES).toBe(90);
    expect(SUHOOR_GLOW_AFTER_MINUTES).toBe(15);

    expect(resolveGlow(times, times.fajr - 90 * MINUTE)).toBe("suhoor");
    expect(resolveGlow(times, times.fajr - 90 * MINUTE - 1)).toBeNull();
    expect(resolveGlow(times, times.fajr)).toBe("suhoor");
    expect(resolveGlow(times, times.fajr + 15 * MINUTE)).toBe("suhoor");
    expect(resolveGlow(times, times.fajr + 15 * MINUTE + 1)).toBeNull();
  });

  it("opens Iftar Glow sixty minutes before Maghrib and closes forty-five minutes after", () => {
    expect(IFTAR_GLOW_BEFORE_MINUTES).toBe(60);
    expect(IFTAR_GLOW_AFTER_MINUTES).toBe(45);

    expect(resolveGlow(times, times.maghrib - 60 * MINUTE)).toBe("iftar");
    expect(resolveGlow(times, times.maghrib - 60 * MINUTE - 1)).toBeNull();
    expect(resolveGlow(times, times.maghrib)).toBe("iftar");
    expect(resolveGlow(times, times.maghrib + 45 * MINUTE)).toBe("iftar");
    expect(resolveGlow(times, times.maghrib + 45 * MINUTE + 1)).toBeNull();
  });

  it("transitions from Fajr into Sunrise (Duha) exactly at sunrise", () => {
    expect(resolveDiurnalPhase(times, times.sunrise - 1)).toBe("fajr");
    expect(resolveDiurnalPhase(times, times.sunrise)).toBe("duha");
    expect(resolveDiurnalPhase(times, times.dhuhr - 1)).toBe("duha");
    expect(resolveDiurnalPhase(times, times.dhuhr)).toBe("dhuhr");
    expect(resolveDiurnalPhase(times, times.asr)).toBe("asr");
    expect(resolveDiurnalPhase(times, times.maghrib)).toBe("iftar-glow");
    expect(resolveDiurnalPhase(times, times.maghrib + 46 * MINUTE)).toBe("maghrib");
    expect(resolveDiurnalPhase(times, times.isha)).toBe("isha");
    expect(resolveDiurnalPhase(times, times.isha + HOUR)).toBe("isha");
    expect(resolveDiurnalPhase(times, times.fajr - 2 * HOUR)).toBe("night");
  });

  it("lets Glow take precedence over the underlying prayer phase", () => {
    expect(resolveDiurnalPhase(times, times.fajr)).toBe("suhoor-glow");
    expect(resolveDiurnalPhase(times, times.maghrib - 30 * MINUTE)).toBe("iftar-glow");
  });

  it("walks Fajr -> Sunrise -> Dhuhr -> Asr -> Maghrib -> Isha without skipping", () => {
    const steps = [times.fajr, times.sunrise, times.dhuhr, times.asr, times.maghrib, times.isha].map((now) => {
      const state = resolvePrayerClock(times, now);
      return state.nextPrayer?.name;
    });
    expect(steps).toEqual(["sunrise", "dhuhr", "asr", "maghrib", "isha", "fajr"]);
  });
});

describe("calm horizon pill copy", () => {
  const times = sampleTimes();

  it("counts down in whole minutes only during Iftar Glow", () => {
    const label = formatHorizonPill(resolvePrayerClock(times, times.maghrib - 24 * MINUTE), {
      timeZone: "UTC",
    });
    expect(label).toBe("Iftar in 24m");
    expect(label).not.toMatch(/\d+s\b/);
    expect(label).not.toMatch(/\d{1,2}:\d{2}:\d{2}/);
  });

  it("becomes a calm entry label once Maghrib is entered", () => {
    expect(
      formatHorizonPill(resolvePrayerClock(times, times.maghrib + 1 * MINUTE), { timeZone: "UTC" }),
    ).toBe("Iftar · Maghrib");
  });

  it("does the same for Suhoor Glow around Fajr", () => {
    expect(
      formatHorizonPill(resolvePrayerClock(times, times.fajr - 30 * MINUTE), { timeZone: "UTC" }),
    ).toBe("Suhoor in 30m");
    expect(
      formatHorizonPill(resolvePrayerClock(times, times.fajr + 1 * MINUTE), { timeZone: "UTC" }),
    ).toBe("Suhoor · Fajr");
  });

  it("shows a quiet next-prayer label and local time outside Glows", () => {
    const label = formatHorizonPill(resolvePrayerClock(times, times.asr - 30 * MINUTE), {
      timeZone: "UTC",
    });
    expect(label).toBe("Asr · 4:15 PM");
  });

  it("respects the within-minutes mode outside Glows", () => {
    const beforeAsr = resolvePrayerClock(times, times.asr - 30 * MINUTE);
    expect(formatHorizonPill(beforeAsr, { timeZone: "UTC", mode: "within-minutes", withinMinutes: 20 })).toBeNull();
    expect(formatHorizonPill(beforeAsr, { timeZone: "UTC", mode: "within-minutes", withinMinutes: 40 })).toBe(
      "Asr · 4:15 PM",
    );
  });

  it("keeps heightened Glow moments visible in within-minutes mode", () => {
    const duringIftar = resolvePrayerClock(times, times.maghrib - 24 * MINUTE);
    expect(
      formatHorizonPill(duringIftar, { timeZone: "UTC", mode: "within-minutes", withinMinutes: 5 }),
    ).toBe("Iftar in 24m");
  });

  it("formats clock times without seconds in the requested time zone", () => {
    expect(formatClockTime(Date.UTC(2026, 11, 9, 16, 15), "UTC")).toBe("4:15 PM");
    expect(formatClockTime(Date.UTC(2026, 11, 9, 0, 0), "UTC")).toBe("12:00 AM");
    expect(formatClockTime(Date.UTC(2026, 11, 9, 12, 0), "UTC")).toBe("12:00 PM");
    // 16:15 UTC is 19:15 in Riyadh.
    expect(formatClockTime(Date.UTC(2026, 11, 9, 16, 15), "Asia/Riyadh")).toBe("7:15 PM");
  });
});

describe("29.53-day Hijri synodic lunar curve", () => {
  const reference = Date.UTC(2000, 0, 6, 18, 14);
  const period = SYNODIC_MONTH_DAYS * DAY_UTC_MILLIS();

  function DAY_UTC_MILLIS(): number {
    return 24 * HOUR;
  }

  it("starts dark, reaches full at the half month and returns dark", () => {
    expect(SYNODIC_MONTH_DAYS).toBe(29.53);
    expect(lunarIllumination(reference).illumination).toBeCloseTo(0, 6);
    expect(lunarIllumination(reference + period / 2).illumination).toBeCloseTo(1, 6);
    expect(lunarIllumination(reference + period * 2).illumination).toBeCloseTo(0, 6);
  });

  it("is half-lit at the quarter phases and waxing before full", () => {
    const quarter = lunarIllumination(reference + period * 0.25);
    expect(quarter.illumination).toBeCloseTo(0.5, 6);
    expect(quarter.waxing).toBe(true);

    const waningQuarter = lunarIllumination(reference + period * 0.75);
    expect(waningQuarter.illumination).toBeCloseTo(0.5, 6);
    expect(waningQuarter.waxing).toBe(false);
  });

  it("rises monotonically through the waxing half and reports a ~29.53-day age", () => {
    const samples = Array.from({ length: 11 }, (_, index) =>
      lunarIllumination(reference + period * (index / 20)).illumination,
    );
    for (let index = 1; index < samples.length; index++) {
      expect(samples[index]).toBeGreaterThan(samples[index - 1]);
    }

    const age = lunarIllumination(reference + period * 0.5).synodicAge;
    expect(age).toBeCloseTo(SYNODIC_MONTH_DAYS / 2, 6);
  });
});
