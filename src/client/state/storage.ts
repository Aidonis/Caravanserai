import { createAmeenGivenLedger, type AmeenGivenLedger } from "../../shared/ameen";
import {
  DEFAULT_AUDIO_PREFERENCES,
  isAudioPreferences,
  type AudioPreferences,
} from "../../shared/audio";
import { generateAvatarStyle, isValidAvatarStyle } from "../../shared/avatar";
import { isBiomeId, isSceneMode, type BiomeId, type SceneMode } from "../../shared/caravan-layout";
import { AMEEN_GIVEN_STORAGE_KEY, AVATAR_STATE_IDS } from "../../shared/constants";
import { PRAYER_ORDER, type HorizonPillMode, type PrayerTimes } from "../../shared/prayer-clock";
import { isStationId, type StationId } from "../../shared/stations";
import type { AvatarState, AvatarStyle } from "../../shared/types";

const STORAGE_PREFIX = "caravan:";

export const STORAGE_KEYS = {
  avatarStyle: `${STORAGE_PREFIX}avatarStyle`,
  avatarState: `${STORAGE_PREFIX}avatarState`,
  hideUi: `${STORAGE_PREFIX}hideUi`,
  anonToken: `${STORAGE_PREFIX}anonToken`,
  preferredStationId: `${STORAGE_PREFIX}preferredStationId`,
  horizonPillMode: `${STORAGE_PREFIX}horizonPillMode`,
  horizonPillWithinMinutes: `${STORAGE_PREFIX}horizonPillWithinMinutes`,
  wheelLayout: `${STORAGE_PREFIX}wheelLayout`,
  biomeId: `${STORAGE_PREFIX}biomeId`,
  sceneMode: `${STORAGE_PREFIX}sceneMode`,
  showCaravanNames: `${STORAGE_PREFIX}showCaravanNames`,
  ameenGiven: AMEEN_GIVEN_STORAGE_KEY,
  audioPreferences: `${STORAGE_PREFIX}audioPreferences`,
  prayerDayPrefix: `${STORAGE_PREFIX}prayerDay:`,
} as const;

export const DEFAULT_HORIZON_PILL_WITHIN_MINUTES = 30;

function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readJson<T>(key: string, fallback: T): T {
  const storage = getStorage();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode, quota); the scene still works.
  }
}

export function loadAvatarStyle(): AvatarStyle {
  const stored: unknown = readJson<unknown>(STORAGE_KEYS.avatarStyle, null);
  if (isValidAvatarStyle(stored)) return stored;
  const style = generateAvatarStyle();
  writeJson(STORAGE_KEYS.avatarStyle, style);
  return style;
}

export function saveAvatarStyle(style: AvatarStyle): void {
  writeJson(STORAGE_KEYS.avatarStyle, style);
}

export function loadHideUi(): boolean {
  return readJson<boolean>(STORAGE_KEYS.hideUi, false) === true;
}

export function saveHideUi(hidden: boolean): void {
  writeJson(STORAGE_KEYS.hideUi, hidden);
}

export function ensureAnonToken(): string {
  const existing = readJson<string | null>(STORAGE_KEYS.anonToken, null);
  if (typeof existing === "string" && existing.length > 0) return existing;
  const token = crypto.randomUUID();
  writeJson(STORAGE_KEYS.anonToken, token);
  return token;
}

function isAvatarStateValue(value: unknown): value is AvatarState {
  return typeof value === "string" && (AVATAR_STATE_IDS as readonly string[]).includes(value);
}

export function loadAvatarState(): AvatarState {
  const stored: unknown = readJson<unknown>(STORAGE_KEYS.avatarState, null);
  return isAvatarStateValue(stored) ? stored : "travelling";
}

export function saveAvatarState(state: AvatarState): void {
  writeJson(STORAGE_KEYS.avatarState, state);
}

/** null means "auto-detect from the browser IANA zone". */
export function loadPreferredStationId(): StationId | null {
  const stored: unknown = readJson<unknown>(STORAGE_KEYS.preferredStationId, null);
  return isStationId(stored) ? stored : null;
}

export function savePreferredStationId(stationId: StationId | null): void {
  writeJson(STORAGE_KEYS.preferredStationId, isStationId(stationId) ? stationId : null);
}

export function loadHorizonPillMode(): HorizonPillMode {
  const stored: unknown = readJson<unknown>(STORAGE_KEYS.horizonPillMode, "always");
  return stored === "within-minutes" ? "within-minutes" : "always";
}

export function saveHorizonPillMode(mode: HorizonPillMode): void {
  writeJson(STORAGE_KEYS.horizonPillMode, mode === "within-minutes" ? "within-minutes" : "always");
}

export function loadHorizonPillWithinMinutes(): number {
  const stored: unknown = readJson<unknown>(
    STORAGE_KEYS.horizonPillWithinMinutes,
    DEFAULT_HORIZON_PILL_WITHIN_MINUTES,
  );
  if (typeof stored !== "number" || !Number.isFinite(stored)) {
    return DEFAULT_HORIZON_PILL_WITHIN_MINUTES;
  }
  return Math.min(180, Math.max(1, Math.round(stored)));
}

export function saveHorizonPillWithinMinutes(minutes: number): void {
  const safe = Math.min(180, Math.max(1, Math.round(minutes)));
  writeJson(STORAGE_KEYS.horizonPillWithinMinutes, safe);
}

/** Default lower-middle Rub-el-Hizb wheel, or an opt-in corner Thumb-Arc. */
export type WheelLayout = "rub" | "arc-r" | "arc-l";

export function loadWheelLayout(): WheelLayout {
  const stored: unknown = readJson<unknown>(STORAGE_KEYS.wheelLayout, "rub");
  return stored === "arc-r" || stored === "arc-l" ? stored : "rub";
}

export function saveWheelLayout(layout: WheelLayout): void {
  writeJson(STORAGE_KEYS.wheelLayout, layout === "arc-r" || layout === "arc-l" ? layout : "rub");
}

export interface CachedPrayerDay {
  stationId: StationId;
  dateKey: string;
  times: PrayerTimes;
  source: "aladhan" | "fallback";
  fetchedAt: number;
}

function isPrayerTimes(value: unknown): value is PrayerTimes {
  if (typeof value !== "object" || value === null) return false;
  const times = value as Record<string, unknown>;
  return PRAYER_ORDER.every((name) => typeof times[name] === "number" && Number.isFinite(times[name]));
}

function isCachedPrayerDay(value: unknown): value is CachedPrayerDay {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    isStationId(entry.stationId) &&
    typeof entry.dateKey === "string" &&
    isPrayerTimes(entry.times) &&
    (entry.source === "aladhan" || entry.source === "fallback") &&
    typeof entry.fetchedAt === "number"
  );
}

export function prayerDayCacheKey(stationId: StationId, dateKey: string): string {
  return `${STORAGE_KEYS.prayerDayPrefix}${stationId}:${dateKey}`;
}

/** Daily localStorage cache keyed by station + DD-MM-YYYY (Spec #22 §3). */
export function readPrayerDayCache(stationId: StationId, dateKey: string): CachedPrayerDay | null {
  const stored: unknown = readJson<unknown>(prayerDayCacheKey(stationId, dateKey), null);
  if (!isCachedPrayerDay(stored)) return null;
  if (stored.stationId !== stationId || stored.dateKey !== dateKey) return null;
  return stored;
}

export function writePrayerDayCache(entry: CachedPrayerDay): void {
  writeJson(prayerDayCacheKey(entry.stationId, entry.dateKey), entry);
}

/** Local On the Road biome choice; never sent to CaravanDO. */
export function loadBiomeId(): BiomeId {
  const stored: unknown = readJson<unknown>(STORAGE_KEYS.biomeId, "dunes");
  return isBiomeId(stored) ? stored : "dunes";
}

export function saveBiomeId(biomeId: BiomeId): void {
  writeJson(STORAGE_KEYS.biomeId, isBiomeId(biomeId) ? biomeId : "dunes");
}

/**
 * The local ambience choice. It is deliberately stored as a plain string and
 * never sent to CaravanDO: one member resting at the Campsite must not change
 * what anyone else sees.
 */
export function loadSceneMode(): SceneMode {
  const stored: unknown = readJson<unknown>(STORAGE_KEYS.sceneMode, "on_the_road");
  return isSceneMode(stored) ? stored : "on_the_road";
}

export function saveSceneMode(sceneMode: SceneMode): void {
  writeJson(STORAGE_KEYS.sceneMode, isSceneMode(sceneMode) ? sceneMode : "on_the_road");
}

/** Below-avatar display names default ON in Caravan. */
export function loadShowCaravanNames(): boolean {
  return readJson<boolean>(STORAGE_KEYS.showCaravanNames, true) !== false;
}

export function saveShowCaravanNames(show: boolean): void {
  writeJson(STORAGE_KEYS.showCaravanNames, show === true);
}

/**
 * Client-side once-per-lantern Say Ameen memory. The ledger is intentionally
 * local: a visitor cannot double-tap the same lantern, and no list ever travels
 * to the server or appears on screen.
 */
export function createAmeenLedger(): AmeenGivenLedger {
  return createAmeenGivenLedger(getStorage(), STORAGE_KEYS.ameenGiven);
}

/** Corner-settings audio choices, unmuted by default and local to this device. */
export function loadAudioPreferences(): AudioPreferences {
  const stored: unknown = readJson<unknown>(STORAGE_KEYS.audioPreferences, null);
  return isAudioPreferences(stored) ? stored : { ...DEFAULT_AUDIO_PREFERENCES };
}

export function saveAudioPreferences(preferences: AudioPreferences): void {
  writeJson(
    STORAGE_KEYS.audioPreferences,
    isAudioPreferences(preferences) ? preferences : DEFAULT_AUDIO_PREFERENCES,
  );
}
