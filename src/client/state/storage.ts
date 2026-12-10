import { generateAvatarStyle, isValidAvatarStyle } from "../../shared/avatar";
import { AVATAR_STATE_IDS } from "../../shared/constants";
import type { AvatarState, AvatarStyle } from "../../shared/types";

const STORAGE_PREFIX = "caravan:";

export const STORAGE_KEYS = {
  avatarStyle: `${STORAGE_PREFIX}avatarStyle`,
  avatarState: `${STORAGE_PREFIX}avatarState`,
  hideUi: `${STORAGE_PREFIX}hideUi`,
  anonToken: `${STORAGE_PREFIX}anonToken`,
} as const;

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
