/**
 * Prayer clock, Glow windows, Hijri lunar phase and horizon-pill copy
 * (Spec #22 §3). The AlAdhan call is browser-direct and always has a
 * deterministic solar/lunar fallback so the sky never depends on a network.
 */

import { STATIONS, utcOffsetMinutesAt, type Station } from "./stations";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export const PRAYER_ORDER = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"] as const;
export type PrayerName = (typeof PRAYER_ORDER)[number];

export const PRAYER_LABELS: Record<PrayerName, string> = {
  fajr: "Fajr",
  sunrise: "Sunrise",
  dhuhr: "Dhuhr",
  asr: "Asr",
  maghrib: "Maghrib",
  isha: "Isha",
};

export interface PrayerTimes {
  fajr: number;
  sunrise: number;
  dhuhr: number;
  asr: number;
  maghrib: number;
  isha: number;
}

export const SUHOOR_GLOW_BEFORE_MINUTES = 90;
export const SUHOOR_GLOW_AFTER_MINUTES = 15;
export const IFTAR_GLOW_BEFORE_MINUTES = 60;
export const IFTAR_GLOW_AFTER_MINUTES = 45;

export type GlowWindow = "suhoor" | "iftar" | null;
export type DiurnalPhase =
  | "night"
  | "suhoor-glow"
  | "fajr"
  | "duha"
  | "dhuhr"
  | "asr"
  | "iftar-glow"
  | "maghrib"
  | "isha";

export type HorizonPillMode = "always" | "within-minutes";

/** One synodic month, in days (new moon to new moon). */
export const SYNODIC_MONTH_DAYS = 29.53;
/** Known new moon: 2000-01-06 18:14 UTC. */
const LUNAR_REFERENCE_EPOCH = Date.UTC(2000, 0, 6, 18, 14);
const SYNODIC_MONTH_MS = SYNODIC_MONTH_DAYS * DAY;

export interface LunarPhase {
  /** Days since the last new moon, in [0, 29.53). */
  synodicAge: number;
  /** 0 = new moon, 1 = full moon, back to 0. */
  illumination: number;
  waxing: boolean;
}

export interface PrayerClockState {
  now: number;
  times: PrayerTimes;
  glow: GlowWindow;
  phase: DiurnalPhase;
  /** Last prayer whose time has passed, or null in the pre-Fajr night. */
  activePrayer: PrayerName | null;
  nextPrayer: { name: PrayerName; at: number } | null;
  minutesToNext: number;
  lunar: LunarPhase;
}

export interface HorizonPillOptions {
  mode?: HorizonPillMode;
  withinMinutes?: number;
  timeZone?: string;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function zonedParts(epoch: number, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(epoch));

  const value = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((entry) => entry.type === type);
    return part ? Number(part.value) : Number.NaN;
  };

  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour") === 24 ? 0 : value("hour"),
    minute: value("minute"),
    second: value("second"),
  };
}

/** DD-MM-YYYY in the Station's anchor time zone (the AlAdhan path format). */
export function formatDateKey(date: Date, timeZone: string): string {
  const parts = zonedParts(date.getTime(), timeZone);
  return `${String(parts.day).padStart(2, "0")}-${String(parts.month).padStart(2, "0")}-${parts.year}`;
}

/** Calm hour/minute copy with no ticking seconds. */
export function formatClockTime(epoch: number, timeZone: string): string {
  const parts = zonedParts(epoch, timeZone);
  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  const suffix = parts.hour < 12 ? "AM" : "PM";
  return `${hour12}:${String(parts.minute).padStart(2, "0")} ${suffix}`;
}

function zonedWallTimeToEpoch(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  const firstOffset = utcOffsetMinutesAt(timeZone, new Date(wallAsUtc));
  if (firstOffset === null) return Number.NaN;

  let epoch = wallAsUtc - firstOffset * MINUTE;
  // Refine once so a DST boundary on the requested date resolves correctly.
  const refinedOffset = utcOffsetMinutesAt(timeZone, new Date(epoch));
  if (refinedOffset !== null && refinedOffset !== firstOffset) {
    epoch = wallAsUtc - refinedOffset * MINUTE;
  }
  return epoch;
}

export interface AladhanUrlParams {
  date: Date;
  latitude: number;
  longitude: number;
  method: number;
  timeZone: string;
}

/** Explicit date + coordinates + region-default method, never time zone alone. */
export function buildAladhanUrl(params: AladhanUrlParams): string {
  const url = new URL(`https://api.aladhan.com/v1/timings/${formatDateKey(params.date, params.timeZone)}`);
  url.searchParams.set("latitude", String(params.latitude));
  url.searchParams.set("longitude", String(params.longitude));
  url.searchParams.set("method", String(params.method));
  return url.toString();
}

function readTiming(value: unknown): { hour: number; minute: number } | null {
  if (typeof value !== "string") return null;
  // AlAdhan sometimes appends " (EET)" or similar.
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour > 23 || minute > 59) return null;
  return { hour, minute };
}

/** Parse the browser-direct AlAdhan payload into absolute prayer epochs. */
export function parseAladhanTimings(
  payload: unknown,
  options: { date: Date; timeZone: string },
): PrayerTimes | null {
  if (!isRecord(payload)) return null;
  const data = payload.data;
  if (!isRecord(data)) return null;
  const timings = data.timings;
  if (!isRecord(timings)) return null;

  const read = (name: string): { hour: number; minute: number } | null => readTiming(timings[name]);
  const fajr = read("Fajr");
  const sunrise = read("Sunrise");
  const dhuhr = read("Dhuhr");
  const asr = read("Asr");
  const maghrib = read("Maghrib");
  const isha = read("Isha");
  if (!fajr || !sunrise || !dhuhr || !asr || !maghrib || !isha) return null;

  const parts = zonedParts(options.date.getTime(), options.timeZone);
  const toEpoch = (time: { hour: number; minute: number }): number =>
    zonedWallTimeToEpoch(parts.year, parts.month, parts.day, time.hour, time.minute, options.timeZone);

  const times: PrayerTimes = {
    fajr: toEpoch(fajr),
    sunrise: toEpoch(sunrise),
    dhuhr: toEpoch(dhuhr),
    asr: toEpoch(asr),
    maghrib: toEpoch(maghrib),
    isha: toEpoch(isha),
  };

  if (PRAYER_ORDER.some((name) => !Number.isFinite(times[name]))) return null;
  return times;
}

const METHOD_ANGLES: Record<number, { fajr: number; isha: number; ishaInterval?: number }> = {
  1: { fajr: 18, isha: 18 },
  2: { fajr: 15, isha: 15 },
  3: { fajr: 18, isha: 17 },
  4: { fajr: 18.5, isha: 0, ishaInterval: 90 },
  11: { fajr: 20, isha: 18 },
  17: { fajr: 20, isha: 18 },
};

function dayOfYear(year: number, month: number, day: number): number {
  return Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / DAY) + 1;
}

function hourAngleRadians(latitudeRad: number, declinationRad: number, altitudeRad: number): number {
  const denominator = Math.cos(latitudeRad) * Math.cos(declinationRad);
  if (Math.abs(denominator) < 1e-9) return Math.PI;
  const cosH = (Math.sin(altitudeRad) - Math.sin(latitudeRad) * Math.sin(declinationRad)) / denominator;
  return Math.acos(Math.min(1, Math.max(-1, cosH)));
}

export interface FallbackPrayerParams {
  date: Date;
  latitude: number;
  longitude: number;
  method: number;
  timeZone: string;
}

/**
 * Deterministic solar-angle fallback used offline or when AlAdhan fails.
 * Times are derived from the NOAA fractional-year approximation and anchored to
 * the requested local calendar date, so they are identical in every runtime.
 */
export function computeFallbackPrayerTimes(params: FallbackPrayerParams): PrayerTimes {
  const parts = zonedParts(params.date.getTime(), params.timeZone);
  const n = dayOfYear(parts.year, parts.month, parts.day);
  const gamma = (2 * Math.PI / 365) * (n - 1 + 0.5);

  const equationOfTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));
  const declination =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const latitudeRad = params.latitude * RAD;
  const solarNoonUtcMinutes = 720 - 4 * params.longitude - equationOfTime;
  const angles = METHOD_ANGLES[params.method] ?? METHOD_ANGLES[3];

  const sunriseMinutes = solarNoonUtcMinutes - (hourAngleRadians(latitudeRad, declination, -0.833 * RAD) * DEG) * 4;
  const sunsetMinutes = solarNoonUtcMinutes + (hourAngleRadians(latitudeRad, declination, -0.833 * RAD) * DEG) * 4;
  const fajrMinutes =
    solarNoonUtcMinutes - (hourAngleRadians(latitudeRad, declination, -angles.fajr * RAD) * DEG) * 4;

  const asrAltitude = Math.atan(1 / (1 + Math.tan(Math.abs(latitudeRad - declination))));
  const asrMinutes =
    solarNoonUtcMinutes + (hourAngleRadians(latitudeRad, declination, asrAltitude) * DEG) * 4;

  const ishaMinutes =
    angles.ishaInterval !== undefined
      ? sunsetMinutes + angles.ishaInterval
      : solarNoonUtcMinutes + (hourAngleRadians(latitudeRad, declination, -angles.isha * RAD) * DEG) * 4;

  const baseUtc = Date.UTC(parts.year, parts.month - 1, parts.day);
  const toEpoch = (minutes: number): number => baseUtc + Math.round(minutes) * MINUTE;

  const ordered: PrayerTimes = {
    fajr: toEpoch(fajrMinutes),
    sunrise: toEpoch(sunriseMinutes),
    dhuhr: toEpoch(solarNoonUtcMinutes + 1),
    asr: toEpoch(asrMinutes),
    maghrib: toEpoch(sunsetMinutes),
    isha: toEpoch(ishaMinutes),
  };

  // Keep the diurnal progression monotonic even at extreme latitudes.
  for (let index = 1; index < PRAYER_ORDER.length; index++) {
    const previous = ordered[PRAYER_ORDER[index - 1]];
    const current = PRAYER_ORDER[index];
    if (ordered[current] <= previous) ordered[current] = previous + MINUTE;
  }

  return ordered;
}

export interface PrayerFetchResponse {
  ok: boolean;
  status?: number;
  json(): Promise<unknown>;
}

export type PrayerFetch = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<PrayerFetchResponse>;

export interface PrayerTimesResult {
  times: PrayerTimes;
  source: "aladhan" | "fallback";
}

export interface PrayerTimesOptions {
  fetchImpl?: PrayerFetch;
  timeoutMs?: number;
}

/**
 * Fetch one Station's daily timings browser-direct. Any failure (offline,
 * rate-limit, malformed payload) quietly returns the deterministic fallback.
 */
export async function fetchPrayerTimesForStation(
  station: Station,
  date: Date,
  options: PrayerTimesOptions = {},
): Promise<PrayerTimesResult> {
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as PrayerFetch | undefined);
  const url = buildAladhanUrl({
    date,
    latitude: station.latitude,
    longitude: station.longitude,
    method: station.method,
    timeZone: station.timeZone,
  });

  if (fetchImpl) {
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      if (typeof AbortController !== "undefined") {
        controller = new AbortController();
        timer = setTimeout(() => controller?.abort(), options.timeoutMs ?? 4_000);
      }
      const response = await fetchImpl(url, {
        headers: { accept: "application/json" },
        signal: controller?.signal,
      });
      if (!response.ok) throw new Error(`AlAdhan responded ${response.status ?? "with an error"}`);
      const parsed = parseAladhanTimings(await response.json(), { date, timeZone: station.timeZone });
      if (!parsed) throw new Error("AlAdhan payload could not be parsed");
      return { times: parsed, source: "aladhan" };
    } catch {
      // Fall through to the deterministic solar clock.
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  return {
    times: computeFallbackPrayerTimes({
      date,
      latitude: station.latitude,
      longitude: station.longitude,
      method: station.method,
      timeZone: station.timeZone,
    }),
    source: "fallback",
  };
}

export function resolveGlow(times: PrayerTimes, now: number): GlowWindow {
  if (
    now >= times.fajr - SUHOOR_GLOW_BEFORE_MINUTES * MINUTE &&
    now <= times.fajr + SUHOOR_GLOW_AFTER_MINUTES * MINUTE
  ) {
    return "suhoor";
  }
  if (
    now >= times.maghrib - IFTAR_GLOW_BEFORE_MINUTES * MINUTE &&
    now <= times.maghrib + IFTAR_GLOW_AFTER_MINUTES * MINUTE
  ) {
    return "iftar";
  }
  return null;
}

export function resolveDiurnalPhase(times: PrayerTimes, now: number): DiurnalPhase {
  const glow = resolveGlow(times, now);
  if (glow === "suhoor") return "suhoor-glow";
  if (glow === "iftar") return "iftar-glow";

  if (now < times.fajr) return "night";
  if (now < times.sunrise) return "fajr";
  if (now < times.dhuhr) return "duha";
  if (now < times.asr) return "dhuhr";
  if (now < times.maghrib) return "asr";
  if (now < times.isha) return "maghrib";
  return "isha";
}

function activePrayerAt(times: PrayerTimes, now: number): PrayerName | null {
  let active: PrayerName | null = null;
  for (const name of PRAYER_ORDER) {
    if (times[name] <= now) active = name;
  }
  return active;
}

function nextPrayerAt(times: PrayerTimes, now: number): { name: PrayerName; at: number } {
  for (const name of PRAYER_ORDER) {
    if (times[name] > now) return { name, at: times[name] };
  }
  return { name: "fajr", at: times.fajr + DAY };
}

export function lunarIllumination(epoch: number): LunarPhase {
  const offset = (((epoch - LUNAR_REFERENCE_EPOCH) % SYNODIC_MONTH_MS) + SYNODIC_MONTH_MS) % SYNODIC_MONTH_MS;
  const fraction = offset / SYNODIC_MONTH_MS;
  return {
    synodicAge: fraction * SYNODIC_MONTH_DAYS,
    illumination: (1 - Math.cos(2 * Math.PI * fraction)) / 2,
    waxing: fraction < 0.5,
  };
}

export function resolvePrayerClock(times: PrayerTimes, now: number = Date.now()): PrayerClockState {
  const nextPrayer = nextPrayerAt(times, now);
  return {
    now,
    times,
    glow: resolveGlow(times, now),
    phase: resolveDiurnalPhase(times, now),
    activePrayer: activePrayerAt(times, now),
    nextPrayer,
    minutesToNext: Math.max(0, Math.ceil((nextPrayer.at - now) / MINUTE)),
    lunar: lunarIllumination(now),
  };
}

/** Calm, minute-level pill copy; null when within-minutes mode hides it. */
export function formatHorizonPill(
  state: PrayerClockState,
  options: HorizonPillOptions = {},
): string | null {
  const timeZone = options.timeZone ?? "UTC";
  const mode = options.mode ?? "always";
  const withinMinutes = options.withinMinutes ?? 30;

  const minutesUntil = (at: number): number => Math.max(0, Math.ceil((at - state.now) / MINUTE));

  if (state.glow === "suhoor") {
    if (state.now < state.times.fajr) return `Suhoor in ${minutesUntil(state.times.fajr)}m`;
    return "Suhoor · Fajr";
  }
  if (state.glow === "iftar") {
    if (state.now < state.times.maghrib) return `Iftar in ${minutesUntil(state.times.maghrib)}m`;
    return "Iftar · Maghrib";
  }

  if (!state.nextPrayer) return null;
  if (mode === "within-minutes" && state.minutesToNext > withinMinutes) return null;

  return `${PRAYER_LABELS[state.nextPrayer.name]} · ${formatClockTime(state.nextPrayer.at, timeZone)}`;
}

/** Prayer-window label used by lantern inspect cards (no raw timestamps). */
export function describePrayerWindow(state: PrayerClockState): string {
  switch (state.phase) {
    case "suhoor-glow":
      return "Suhoor Glow";
    case "iftar-glow":
      return "Iftar Glow";
    case "fajr":
      return "Fajr";
    case "duha":
      return "Duha";
    case "dhuhr":
      return "Dhuhr";
    case "asr":
      return "Asr";
    case "maghrib":
      return "Maghrib";
    case "isha":
      return "Isha";
    default:
      return "Night";
  }
}

/** Convenience for callers that only need the station's UTC offset. */
export function stationUtcOffsetMinutes(stationId: keyof typeof STATIONS, at: Date = new Date()): number {
  return utcOffsetMinutesAt(STATIONS[stationId].timeZone, at) ?? STATIONS[stationId].standardOffsetMinutes;
}
