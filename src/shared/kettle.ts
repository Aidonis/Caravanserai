import { COPY } from "./copy";
import { isRecord } from "./validation";

/**
 * The Welcome Kettle is the Caravan's re-entry hospitality moment (Spec #22 §6).
 * It keeps at most six most recent unique hosts for each away member, expressed
 * only as qualitative warmth. There are no numeric counts or elapsed-time
 * strings anywhere in this module.
 */
export const WELCOME_KETTLE_MAX_SENDERS = 6;
export const WELCOME_KETTLE_TTL_MS = 48 * 60 * 60 * 1000;

export type KettleWarmthTier = "idle" | "gently_warm" | "steaming" | "brimming";

export interface WelcomeKettleSender {
  userId: string;
  displayName: string;
  /** Epoch milliseconds from the injected Clock, never wall-clock time. */
  warmedAt: number;
}

export interface WelcomeKettleState {
  tier: KettleWarmthTier;
  senders: WelcomeKettleSender[];
}

export function isKettleWarmthTier(value: unknown): value is KettleWarmthTier {
  return (
    value === "idle" ||
    value === "gently_warm" ||
    value === "steaming" ||
    value === "brimming"
  );
}

/** Exactly three qualitative warmth tiers above idle. */
export function deriveKettleTier(senderCount: number): KettleWarmthTier {
  if (!Number.isFinite(senderCount) || senderCount <= 0) return "idle";
  if (senderCount === 1) return "gently_warm";
  if (senderCount <= 3) return "steaming";
  return "brimming";
}

/** A small presentation scale for hearth steam and ember glow. */
export function kettleTierLevel(tier: KettleWarmthTier): number {
  if (tier === "gently_warm") return 1;
  if (tier === "steaming") return 2;
  if (tier === "brimming") return 3;
  return 0;
}

export function kettleTierCopy(tier: KettleWarmthTier): string {
  if (tier === "gently_warm") return COPY.kettleWarm;
  if (tier === "steaming") return COPY.kettleSteaming;
  if (tier === "brimming") return COPY.kettleBrimming;
  return COPY.kettleIdle;
}

export function idleWelcomeKettleState(): WelcomeKettleState {
  return { tier: "idle", senders: [] };
}

export function isKettleSenderFresh(sender: WelcomeKettleSender, now: number): boolean {
  return Number.isFinite(sender.warmedAt) && now - sender.warmedAt < WELCOME_KETTLE_TTL_MS;
}

/** Drop warmth that has rested past its silent forty-eight-hour window. */
export function pruneKettleSenders(
  senders: readonly WelcomeKettleSender[],
  now: number,
): WelcomeKettleSender[] {
  return senders.filter((sender) => isKettleSenderFresh(sender, now));
}

/**
 * Coalesce one hospitality gesture. A repeat host keeps a single row, moves to
 * the most recent position and refreshes their current Display Name.
 */
export function coalesceKettleSender(
  senders: readonly WelcomeKettleSender[],
  incoming: { userId: string; displayName: string },
  now: number,
): WelcomeKettleSender[] {
  const fresh = pruneKettleSenders(senders, now).filter(
    (sender) => sender.userId !== incoming.userId,
  );
  const displayName = incoming.displayName.trim() || "Traveller";
  return [{ userId: incoming.userId, displayName, warmedAt: now }, ...fresh].slice(
    0,
    WELCOME_KETTLE_MAX_SENDERS,
  );
}

/** Derive the shared warmth state once for the DO, boundary and the client. */
export function buildWelcomeKettleState(
  senders: readonly WelcomeKettleSender[],
  now: number,
): WelcomeKettleState {
  const fresh = pruneKettleSenders(senders, now).slice(0, WELCOME_KETTLE_MAX_SENDERS);
  return { tier: deriveKettleTier(fresh.length), senders: fresh };
}

function isWelcomeKettleSender(value: unknown): value is WelcomeKettleSender {
  if (!isRecord(value)) return false;
  return (
    typeof value.userId === "string" &&
    value.userId.length > 0 &&
    typeof value.displayName === "string" &&
    value.displayName.trim().length > 0 &&
    typeof value.warmedAt === "number" &&
    Number.isFinite(value.warmedAt)
  );
}

/** Runtime guard for the personalised kettle state that crosses the socket. */
export function isWelcomeKettleState(value: unknown): value is WelcomeKettleState {
  if (!isRecord(value) || !isKettleWarmthTier(value.tier)) return false;
  if (!Array.isArray(value.senders) || value.senders.length > WELCOME_KETTLE_MAX_SENDERS) {
    return false;
  }
  const userIds = new Set<string>();
  for (const sender of value.senders) {
    if (!isWelcomeKettleSender(sender)) return false;
    if (userIds.has(sender.userId)) return false;
    userIds.add(sender.userId);
  }
  return value.tier === deriveKettleTier(value.senders.length);
}

/**
 * Read a persisted senders_json value. Older local builds stored bare Display
 * Names; those migrate lazily into dated senders using the row's updatedAt.
 */
export function parseStoredKettleSenders(
  value: unknown,
  fallbackWarmedAt: number,
): WelcomeKettleSender[] {
  if (!Array.isArray(value)) return [];

  const parsed: WelcomeKettleSender[] = [];
  value.forEach((entry, index) => {
    if (typeof entry === "string") {
      const displayName = entry.trim();
      if (!displayName) return;
      parsed.push({
        userId: `legacy:${index}:${displayName}`,
        displayName,
        warmedAt: fallbackWarmedAt,
      });
      return;
    }
    if (!isRecord(entry)) return;
    const displayName =
      typeof entry.displayName === "string" ? entry.displayName.trim() : "";
    if (!displayName) return;
    const userId =
      typeof entry.userId === "string" && entry.userId.length > 0
        ? entry.userId
        : `legacy:${index}:${displayName}`;
    const warmedAt =
      typeof entry.warmedAt === "number" && Number.isFinite(entry.warmedAt)
        ? entry.warmedAt
        : fallbackWarmedAt;
    parsed.push({ userId, displayName, warmedAt });
  });

  parsed.sort((a, b) => b.warmedAt - a.warmedAt);
  const seen = new Set<string>();
  const unique: WelcomeKettleSender[] = [];
  for (const sender of parsed) {
    if (seen.has(sender.userId)) continue;
    seen.add(sender.userId);
    unique.push(sender);
    if (unique.length >= WELCOME_KETTLE_MAX_SENDERS) break;
  }
  return unique;
}

/** "Warmth left by Amina, Tariq, and Layla" — names only, never counts. */
export function warmHostsCopy(displayNames: readonly string[]): string {
  const names = displayNames.map((name) => name.trim()).filter((name) => name.length > 0);
  if (names.length === 0) return "";
  if (names.length === 1) return `${COPY.kettleHostsPrefix} ${names[0]}`;
  if (names.length === 2) {
    return `${COPY.kettleHostsPrefix} ${names[0]} and ${names[1]}`;
  }
  return `${COPY.kettleHostsPrefix} ${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}
