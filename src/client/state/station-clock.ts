import {
  fetchPrayerTimesForStation,
  formatDateKey,
  type PrayerFetch,
  type PrayerTimes,
} from "../../shared/prayer-clock";
import type { Station } from "../../shared/stations";
import { readPrayerDayCache, writePrayerDayCache } from "./storage";

export interface LoadedPrayerDay {
  times: PrayerTimes;
  source: "aladhan" | "fallback";
  dateKey: string;
}

/**
 * Load one Station's daily timings, preferring the per-station/date
 * localStorage cache and falling back to deterministic solar math.
 *
 * Only a real AlAdhan response is cached: persisting the deterministic fallback
 * would mask a transient network failure for the rest of the day, so a
 * fallback is returned immediately but retried on the next load.
 */
export async function loadStationPrayerDay(
  station: Station,
  date: Date = new Date(),
  fetchImpl?: PrayerFetch,
): Promise<LoadedPrayerDay> {
  const dateKey = formatDateKey(date, station.timeZone);
  const cached = readPrayerDayCache(station.id, dateKey);
  if (cached?.source === "aladhan") {
    return { times: cached.times, source: cached.source, dateKey };
  }

  const result = await fetchPrayerTimesForStation(station, date, fetchImpl ? { fetchImpl } : {});
  if (result.source === "aladhan") {
    writePrayerDayCache({
      stationId: station.id,
      dateKey,
      times: result.times,
      source: result.source,
      fetchedAt: Date.now(),
    });
  }
  return { times: result.times, source: result.source, dateKey };
}

/**
 * A visited Station keeps its anchor city's clock. The auto-detected Station
 * uses the visitor's own IANA zone so the pill matches their device.
 */
export function resolveDisplayTimeZone(
  station: Station,
  manual: boolean,
  localTimeZone?: string | null,
): string {
  if (manual) return station.timeZone;
  if (typeof localTimeZone === "string" && localTimeZone.length > 0) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: localTimeZone });
      return localTimeZone;
    } catch {
      // Invalid browser zone: keep the Station anchor.
    }
  }
  return station.timeZone;
}
