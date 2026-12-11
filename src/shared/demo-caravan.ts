import { ATMOSPHERE_PRESETS } from "./atmosphere";
import { AVATAR_STATE_LIST, allAvatarStyles } from "./avatar";
import { AMEEN_WINDOW_MS, CARAVAN_MAX_MEMBERS } from "./constants";
import { CARAVAN_COPY } from "./copy";
import { INTENTION_IDS } from "./intentions";
import { PRAYER_LABELS } from "./prayer-clock";
import {
  buildWelcomeKettleState,
  idleWelcomeKettleState,
  type WelcomeKettleState,
} from "./kettle";
import type {
  AmeenWindowState,
  AvatarState,
  AvatarStyle,
  CaravanLantern,
  CaravanMemberView,
  CaravanSnapshot,
  IntentionId,
} from "./types";

/**
 * The 1-Tap Demo Caravan sandbox (Spec #22 §10, ticket #41).
 *
 * Everything here is pure and deterministic: one visitor seed produces the same
 * warm circle, and every transition returns fresh state so two browsers can
 * never mutate each other. There is deliberately no server, socket or shared
 * Durable Object behind this module.
 */
export const DEMO_COMPANION_NAMES = [
  "Amina",
  "Tariq",
  "Layla",
  "Yusuf",
  "Zahra",
  "Bilal",
  "Idris",
  "Noor",
  "Safiya",
] as const;

/**
 * Separate warm hosts for the pre-warmed kettle. Every name here is strictly
 * disjoint from DEMO_COMPANION_NAMES, so a host can never be an online companion.
 */
export const DEMO_KETTLE_HOST_NAMES = [
  "Maryam",
  "Hamza",
  "Omar",
  "Khadija",
  "Ruqayya",
] as const;

export const DEMO_COMPANION_MIN = 6;
export const DEMO_COMPANION_MAX = 7;

/** Qualitative prayer-window labels derived from the shared prayer day. */
function atmospherePresetLabel(id: string): string {
  return ATMOSPHERE_PRESETS.find((preset) => preset.id === id)?.label ?? id;
}

export const DEMO_PRAYER_WINDOWS = [
  atmospherePresetLabel("suhoor"),
  PRAYER_LABELS.sunrise,
  PRAYER_LABELS.dhuhr,
  PRAYER_LABELS.asr,
  atmospherePresetLabel("iftar"),
  PRAYER_LABELS.maghrib,
  PRAYER_LABELS.isha,
] as const;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/**
 * Identity ids carry a per-session nonce while the visual seed still comes from
 * the visitor token, so a reload never reuses an id the localStorage Ameen
 * ledger already recorded.
 */
function identitySuffix(identityNonce: string | undefined): string {
  const trimmed = identityNonce?.trim() ?? "";
  return trimmed.length > 0 ? `-${trimmed}` : "";
}

/** Offsets chosen so a demo circle always shows radiant, warm and soft ember. */
const DEMO_LANTERN_AGES_MS = [10 * MINUTE, 45 * MINUTE, 80 * MINUTE, 150 * MINUTE, 5 * HOUR, 9 * HOUR, 30 * MINUTE] as const;

export interface DemoCaravanInit {
  /** Per-visitor seed (the anonymous token) so two judges never share a circle. */
  visitorSeed: string;
  /**
   * Fresh per-session identity suffix. It never changes the deterministic
   * visual seed, but it keeps every lantern and Ameen Window id unique across
   * reloads so the local ledger cannot suppress a new session's moment.
   */
  identityNonce?: string;
  /** Injected wall-clock time; the domain never reads Date.now() itself. */
  now: number;
  selfDisplayName: string;
  selfStyle: AvatarStyle;
  selfState: AvatarState;
  quietMode?: boolean;
}

export interface DemoCaravanSandbox {
  /** Stable numeric seed derived from the visitor seed. */
  seed: number;
  /** Per-session identity suffix woven into every ledgable id. */
  identityNonce: string;
  selfUserId: string;
  snapshot: CaravanSnapshot;
  kettle: WelcomeKettleState;
  /** Monotonic counter for unique lantern and Ameen Window ids. */
  sequence: number;
}

export interface DemoLanternTransition {
  sandbox: DemoCaravanSandbox;
  window: AmeenWindowState;
}

/** FNV-1a: a tiny stable hash from a visitor token to a demo seed. */
export function hashDemoVisitorSeed(visitorSeed: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < visitorSeed.length; index++) {
    hash ^= visitorSeed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Deterministic PRNG so one visitor always sees the same warm circle. */
function demoRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Six or seven companions keeps the visitor at seven or eight in total. */
export function demoCompanionCountForSeed(seed: number): number {
  const range = DEMO_COMPANION_MAX - DEMO_COMPANION_MIN + 1;
  return DEMO_COMPANION_MIN + (Math.abs(Math.trunc(seed)) % range);
}

function sameStyle(left: AvatarStyle, right: AvatarStyle): boolean {
  return (
    left.headwearId === right.headwearId &&
    left.garmentId === right.garmentId &&
    left.scarfId === right.scarfId &&
    left.paletteId === right.paletteId
  );
}

/** Distinct modular silhouettes, never repeating the visitor's own look. */
function pickDistinctStyles(
  random: () => number,
  count: number,
  selfStyle: AvatarStyle,
): AvatarStyle[] {
  const pool = allAvatarStyles().filter((style) => !sameStyle(style, selfStyle));
  for (let index = pool.length - 1; index > 0; index--) {
    const swapWith = Math.floor(random() * (index + 1));
    const current = pool[index]!;
    pool[index] = pool[swapWith]!;
    pool[swapWith] = current;
  }
  return pool.slice(0, count);
}

/**
 * The pre-warmed Welcome Kettle: three or four recent demo hosts, never a
 * count and never an elapsed-time string.
 */
export function buildDemoKettleState(
  seed: number,
  now: number,
  excludeDisplayName?: string,
): WelcomeKettleState {
  const random = demoRandom(seed ^ 0x9e3779b9);
  const availableNames = DEMO_KETTLE_HOST_NAMES.filter(
    (name) => name.toLowerCase() !== (excludeDisplayName ?? "").trim().toLowerCase(),
  );
  const nameStart = Math.abs(Math.trunc(seed)) % availableNames.length;
  const hostCount = 3 + (Math.abs(Math.trunc(seed)) % 2);
  const senders = Array.from({ length: hostCount }, (_, index) => {
    const name = availableNames[(nameStart + index) % availableNames.length]!;
    return {
      userId: `demo-host-${seed}-${index}`,
      displayName: name,
      warmedAt: now - Math.round(random() * 40 * MINUTE) - 5 * MINUTE,
    };
  });
  return buildWelcomeKettleState(senders, now);
}

/** The visitor's saved Display Name, or the warm demo "You". */
export function demoVisitorDisplayName(savedDisplayName: string | null | undefined): string {
  const trimmed = savedDisplayName?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : CARAVAN_COPY.demoVisitorName;
}

function buildCompanions(
  seed: number,
  identity: string,
  selfStyle: AvatarStyle,
  selfDisplayName: string,
): CaravanMemberView[] {
  const random = demoRandom(seed);
  const availableNames = DEMO_COMPANION_NAMES.filter(
    (name) => name.toLowerCase() !== selfDisplayName.trim().toLowerCase(),
  );
  const count = Math.min(demoCompanionCountForSeed(seed), availableNames.length);
  const styles = pickDistinctStyles(random, count, selfStyle);
  const nameStart = Math.abs(Math.trunc(seed)) % availableNames.length;
  const stateStart = Math.abs(Math.trunc(seed) >>> 4) % AVATAR_STATE_LIST.length;
  const states = AVATAR_STATE_LIST.map((entry) => entry.id);

  return Array.from({ length: count }, (_, index) => {
    const name = availableNames[(nameStart + index) % availableNames.length]!;
    return {
      userId: `demo-companion-${seed}${identity}-${index}`,
      displayName: name,
      avatarStyle: styles[index]!,
      slotIndex: index + 1,
      avatarState: states[(stateStart + index) % states.length]!,
      online: true,
      quietMode: false,
      isKeeper: false,
    };
  });
}

function buildLanterns(
  seed: number,
  identity: string,
  companions: readonly CaravanMemberView[],
  now: number,
): CaravanLantern[] {
  const intentionStart = Math.abs(Math.trunc(seed) >>> 2) % INTENTION_IDS.length;
  const windowStart = Math.abs(Math.trunc(seed) >>> 5) % DEMO_PRAYER_WINDOWS.length;

  return companions.map((member, index) => ({
    id: `demo-lantern-${seed}${identity}-${index}`,
    userId: member.userId,
    displayName: member.displayName,
    avatarStyle: member.avatarStyle,
    intentionId: INTENTION_IDS[(intentionStart + index) % INTENTION_IDS.length]!,
    prayerWindow: DEMO_PRAYER_WINDOWS[(windowStart + index) % DEMO_PRAYER_WINDOWS.length]!,
    litAt: now - DEMO_LANTERN_AGES_MS[index % DEMO_LANTERN_AGES_MS.length]!,
  }));
}

/** Build one isolated, pre-populated Demo Caravan for a single visitor. */
export function createDemoCaravanSandbox(init: DemoCaravanInit): DemoCaravanSandbox {
  const seed = hashDemoVisitorSeed(init.visitorSeed);
  const identity = identitySuffix(init.identityNonce);
  const selfUserId = `demo-self-${seed}${identity}`;
  const selfDisplayName = demoVisitorDisplayName(init.selfDisplayName);
  const self: CaravanMemberView = {
    userId: selfUserId,
    displayName: selfDisplayName,
    avatarStyle: init.selfStyle,
    slotIndex: 0,
    avatarState: init.selfState,
    online: true,
    quietMode: init.quietMode === true,
    isKeeper: true,
  };
  const companions = buildCompanions(seed, identity, init.selfStyle, selfDisplayName);
  const members = [self, ...companions].slice(0, CARAVAN_MAX_MEMBERS);
  const snapshot: CaravanSnapshot = {
    caravanId: `demo-caravan-${seed}${identity}`,
    name: CARAVAN_COPY.demoCaravanName,
    inviteCode: "",
    inviteExpiresAt: 0,
    keeperUserId: selfUserId,
    pendingKeeperHandoff: null,
    members,
    lanterns: buildLanterns(seed, identity, companions, init.now),
  };

  return {
    seed,
    identityNonce: init.identityNonce?.trim() ?? "",
    selfUserId,
    snapshot,
    kettle: buildDemoKettleState(seed, init.now, selfDisplayName),
    sequence: 0,
  };
}

/** One shared shape for every local Ameen cue, demo or Station. */
export function buildDemoAmeenWindow(options: {
  seed: number | string;
  sequence: number;
  lanternId: string;
  intentionId: IntentionId;
  now: number;
  identityNonce?: string;
}): AmeenWindowState {
  return {
    id: `demo-ameen-${options.seed}${identitySuffix(options.identityNonce)}-${options.sequence}`,
    lanternId: options.lanternId,
    intentionId: options.intentionId,
    startedAt: options.now,
    expiresAt: options.now + AMEEN_WINDOW_MS,
    resonanceTier: 0,
  };
}

function withLantern(
  sandbox: DemoCaravanSandbox,
  lantern: CaravanLantern,
): CaravanSnapshot {
  return {
    ...sandbox.snapshot,
    lanterns: [
      ...sandbox.snapshot.lanterns.filter((entry) => entry.userId !== lantern.userId),
      lantern,
    ],
  };
}

/** Light the visitor's own lantern, replacing any earlier one they lit. */
export function lightDemoSelfLantern(
  sandbox: DemoCaravanSandbox,
  intentionId: IntentionId,
  prayerWindow: string,
  now: number,
): DemoLanternTransition {
  const self = sandbox.snapshot.members.find((member) => member.userId === sandbox.selfUserId);
  if (!self) throw new Error("Demo Caravan is missing its visitor");
  const sequence = sandbox.sequence + 1;
  const lantern: CaravanLantern = {
    id: `demo-lantern-self-${sandbox.seed}${identitySuffix(sandbox.identityNonce)}-${sequence}`,
    userId: self.userId,
    displayName: self.displayName,
    avatarStyle: self.avatarStyle,
    intentionId,
    prayerWindow,
    litAt: now,
  };
  const next: DemoCaravanSandbox = {
    ...sandbox,
    snapshot: withLantern(sandbox, lantern),
    sequence,
  };
  return {
    sandbox: next,
    window: buildDemoAmeenWindow({
      seed: sandbox.seed,
      sequence,
      lanternId: lantern.id,
      intentionId,
      now,
      identityNonce: sandbox.identityNonce,
    }),
  };
}

/** Cue a companion's fresh named lantern so every scene can inspect it. */
export function cueDemoCompanionLantern(
  sandbox: DemoCaravanSandbox,
  now: number,
  intentionId?: IntentionId,
): DemoLanternTransition {
  const companions = sandbox.snapshot.members.filter(
    (member) => member.userId !== sandbox.selfUserId,
  );
  if (companions.length === 0) throw new Error("Demo Caravan has no companions");
  const companion = companions[sandbox.sequence % companions.length]!;
  const sequence = sandbox.sequence + 1;
  const intention =
    intentionId ??
    INTENTION_IDS[(Math.abs(sandbox.seed) + sequence) % INTENTION_IDS.length]!;
  const prayerWindow =
    DEMO_PRAYER_WINDOWS[(Math.abs(sandbox.seed >>> 3) + sequence) % DEMO_PRAYER_WINDOWS.length]!;
  const lantern: CaravanLantern = {
    id: `demo-lantern-cue-${sandbox.seed}${identitySuffix(sandbox.identityNonce)}-${sequence}`,
    userId: companion.userId,
    displayName: companion.displayName,
    avatarStyle: companion.avatarStyle,
    intentionId: intention,
    prayerWindow,
    litAt: now,
  };
  const next: DemoCaravanSandbox = {
    ...sandbox,
    snapshot: withLantern(sandbox, lantern),
    sequence,
  };
  return {
    sandbox: next,
    window: buildDemoAmeenWindow({
      seed: sandbox.seed,
      sequence,
      lanternId: lantern.id,
      intentionId: intention,
      now,
      identityNonce: sandbox.identityNonce,
    }),
  };
}

/** A quiet once-per-lantern Say Ameen re-kindles the same lantern. */
export function rekindleDemoLantern(
  sandbox: DemoCaravanSandbox,
  lanternId: string,
  now: number,
): { sandbox: DemoCaravanSandbox; lantern: CaravanLantern } | null {
  if (!Number.isFinite(now)) return null;
  const existing = sandbox.snapshot.lanterns.find((lantern) => lantern.id === lanternId);
  if (!existing) return null;
  // Like the real CaravanDO, a quiet Say Ameen only shimmers; it never resets
  // the lantern's three-hour decay or creates another lantern.
  return { sandbox, lantern: existing };
}

/** Pouring this visitor's cup calmly clears the demo kettle. */
export function pourDemoKettle(sandbox: DemoCaravanSandbox): DemoCaravanSandbox {
  return { ...sandbox, kettle: idleWelcomeKettleState() };
}

/** The Director's refill returns the demo kettle to its pre-warmed welcome. */
export function refillDemoKettle(
  sandbox: DemoCaravanSandbox,
  now: number,
): DemoCaravanSandbox {
  const self = sandbox.snapshot.members.find((member) => member.userId === sandbox.selfUserId);
  return { ...sandbox, kettle: buildDemoKettleState(sandbox.seed, now, self?.displayName) };
}

/** Keep the visitor's own silhouette and name in step with their settings. */
export function updateDemoSelf(
  sandbox: DemoCaravanSandbox,
  style: AvatarStyle,
  avatarState: AvatarState,
  quietMode: boolean,
  displayName?: string,
): DemoCaravanSandbox {
  const nextName = displayName?.trim();
  const members = sandbox.snapshot.members.map((member) => {
    if (member.userId !== sandbox.selfUserId) return member;
    return {
      ...member,
      avatarStyle: style,
      avatarState,
      quietMode,
      ...(nextName && nextName.length > 0 ? { displayName: nextName } : {}),
    };
  });
  const self = members.find((member) => member.userId === sandbox.selfUserId);
  const lanterns = sandbox.snapshot.lanterns.map((lantern) =>
    lantern.userId === sandbox.selfUserId && self
      ? {
          ...lantern,
          displayName: self.displayName,
          avatarStyle: self.avatarStyle,
        }
      : lantern,
  );
  return { ...sandbox, snapshot: { ...sandbox.snapshot, members, lanterns } };
}

/**
 * The hidden Director Drawer exists only when the page URL asked for ?demo=1.
 * The check is a pure helper so the client and its unit test share one rule.
 */
export function isDirectorDrawerEnabled(search: string): boolean {
  try {
    return new URLSearchParams(search).get("demo") === "1";
  } catch {
    return false;
  }
}

