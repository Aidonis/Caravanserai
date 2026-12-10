import { isAmeenWindowState } from "./ameen";
import { isValidAvatarStyle } from "./avatar";
import { AVATAR_STATE_IDS, PROTOCOL_VERSION } from "./constants";
import { isIntentionId } from "./intentions";
import { isWelcomeKettleState, type WelcomeKettleState } from "./kettle";
import {
  LANTERN_HOOK_COUNT,
  isCaravanLanternList,
  isLanternHooks,
  isLanternOnWall,
  isStationLanternList,
} from "./lanterns";
import { isRecord } from "./validation";
import type {
  AmeenWindowState,
  AvatarState,
  AvatarStyle,
  CaravanLantern,
  CaravanMemberView,
  CaravanSnapshot,
  IntentionId,
  LanternOnWall,
  StationLantern,
  VisitorSnapshot,
} from "./types";

export interface IdentifyMessage {
  type: "identify";
  avatarStyle: AvatarStyle;
  avatarState: AvatarState;
  quietMode: boolean;
}

/** One-tap Avatar State change from the sheet or diegetic tap. */
export interface UpdateStateMessage {
  type: "update_state";
  avatarState: AvatarState;
}

/** Ephemeral Quiet Mode change; never persisted on the server. */
export interface UpdateQuietMessage {
  type: "update_quiet";
  quietMode: boolean;
}

/** Live silhouette customization while the avatar stays seated. */
export interface UpdateStyleMessage {
  type: "update_style";
  avatarStyle: AvatarStyle;
}

export interface PassTeaMessage {
  type: "pass_tea";
}

/** Pour the returning member's own Welcome Kettle and clear its pending hosts. */
export interface PourKettleMessage {
  type: "pour_kettle";
}

/**
 * Light one of the sixteen Courtyard wall hooks. The anonymous token keys the
 * fifteen-minute cooldown in StationDO and is never broadcast.
 */
export interface LightLanternMessage {
  type: "light_lantern";
  intentionId: IntentionId;
  avatarStyle: AvatarStyle;
  prayerWindow: string;
  anonToken: string;
  /** Present when a specific unlit cage was tapped; omitted for dock Light. */
  hookIndex?: number;
}

/** One-tap collective resonance during the live Ameen Window. */
export interface SayAmeenMessage {
  type: "say_ameen";
  windowId: string;
  lanternId: string;
}

/**
 * A quiet, once-per-lantern answer to an older Dua Lantern seen in the inspect
 * card or on the Station Lantern Board. It re-kindles a subtle shimmer and
 * never opens a new Ameen Window.
 */
export interface RekindleLanternMessage {
  type: "rekindle_lantern";
  lanternId: string;
}

export type ClientMessage =
  | IdentifyMessage
  | UpdateStateMessage
  | UpdateQuietMessage
  | UpdateStyleMessage
  | PassTeaMessage
  | PourKettleMessage
  | LightLanternMessage
  | SayAmeenMessage
  | RekindleLanternMessage;

export interface WelcomeMessage {
  type: "welcome";
  protocol: typeof PROTOCOL_VERSION;
  stationId: string;
  courtyardId: string;
  connectionId: string;
  majlisIndex: number;
  seatIndex: number;
  snapshot: VisitorSnapshot[];
  /** The sixteen physical wall hooks, all dark until someone lights one. */
  lanterns: (LanternOnWall | null)[];
  /** The rolling day board, zero-PII, newest first. */
  lanternBoard: StationLantern[];
  /** The live Ameen Window on join, so a late visitor joins the collective pause. */
  ameenWindow: AmeenWindowState | null;
}

/**
 * Sent just before a full Courtyard closes the socket, so the client can ask
 * the Station for another Courtyard instead of retrying the same one.
 */
export interface OverflowMessage {
  type: "overflow";
  stationId: string;
  courtyardId: string;
}

export interface SnapshotMessage {
  type: "snapshot";
  snapshot: VisitorSnapshot[];
}

/**
 * One coalesced, space-wide warmth ripple. Deliberately carries no sender
 * connectionId, display name or numeric count: Pass Tea is anonymous hospitality.
 */
export interface TeaRippleMessage {
  type: "tea_ripple";
}

/** A lantern update arrives one-by-one during bursts, never as a batch. */
export interface LanternsMessage {
  type: "lanterns";
  hooks: (LanternOnWall | null)[];
  litHookIndex: number | null;
  /** The rolling day board, so sibling Courtyards stay silently in step. */
  board: StationLantern[];
}

/**
 * A quiet re-kindling shimmer for one older lantern. It carries only the
 * lantern id: no window, no tapper, no count.
 */
export interface LanternRekindledMessage {
  type: "lantern_rekindled";
  lanternId: string;
}

/** Calm zero-guilt cooldown acknowledgement, sent only to the visitor. */
export interface LanternCooldownMessage {
  type: "lantern_cooldown";
  message: string;
}

/**
 * The live Ameen Window, or null when it closes. Never carries a per-player
 * list, name, participant count or ticking numeric countdown.
 */
export interface AmeenWindowMessage {
  type: "ameen_window";
  window: AmeenWindowState | null;
}

/**
 * One coalesced collective resonance. Only the shared warmth tier travels;
 * sender identities and numeric participation stay private.
 */
export interface AmeenResonanceMessage {
  type: "ameen_resonance";
  windowId: string;
  lanternId: string;
  resonanceTier: number;
}

export type ServerMessage =
  | WelcomeMessage
  | SnapshotMessage
  | TeaRippleMessage
  | OverflowMessage
  | LanternsMessage
  | LanternCooldownMessage
  | LanternRekindledMessage
  | AmeenWindowMessage
  | AmeenResonanceMessage;

export function isAvatarState(value: unknown): value is AvatarState {
  return typeof value === "string" && (AVATAR_STATE_IDS as readonly string[]).includes(value);
}

export function isVisitorSnapshot(value: unknown): value is VisitorSnapshot {
  if (!isRecord(value)) return false;
  return (
    typeof value.connectionId === "string" &&
    isValidAvatarStyle(value.avatarStyle) &&
    isAvatarState(value.avatarState) &&
    typeof value.majlisIndex === "number" &&
    typeof value.seatIndex === "number" &&
    typeof value.quietMode === "boolean"
  );
}

export function parseClientMessage(raw: string): ClientMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;

  if (parsed.type === "identify") {
    if (!isValidAvatarStyle(parsed.avatarStyle) || !isAvatarState(parsed.avatarState)) return null;
    return {
      type: "identify",
      avatarStyle: parsed.avatarStyle,
      avatarState: parsed.avatarState,
      quietMode: parsed.quietMode === true,
    };
  }
  if (parsed.type === "update_state" && isAvatarState(parsed.avatarState)) {
    return { type: "update_state", avatarState: parsed.avatarState };
  }
  if (parsed.type === "update_quiet" && typeof parsed.quietMode === "boolean") {
    return { type: "update_quiet", quietMode: parsed.quietMode };
  }
  if (parsed.type === "update_style" && isValidAvatarStyle(parsed.avatarStyle)) {
    return { type: "update_style", avatarStyle: parsed.avatarStyle };
  }
  if (parsed.type === "pass_tea") {
    return { type: "pass_tea" };
  }
  if (parsed.type === "pour_kettle") {
    return { type: "pour_kettle" };
  }
  if (parsed.type === "say_ameen") {
    if (
      typeof parsed.windowId !== "string" ||
      parsed.windowId.length === 0 ||
      parsed.windowId.length > 128 ||
      typeof parsed.lanternId !== "string" ||
      parsed.lanternId.length === 0 ||
      parsed.lanternId.length > 128
    ) {
      return null;
    }
    return {
      type: "say_ameen",
      windowId: parsed.windowId,
      lanternId: parsed.lanternId,
    };
  }
  if (
    parsed.type === "rekindle_lantern" &&
    typeof parsed.lanternId === "string" &&
    parsed.lanternId.length > 0 &&
    parsed.lanternId.length <= 128
  ) {
    return { type: "rekindle_lantern", lanternId: parsed.lanternId };
  }
  if (parsed.type === "light_lantern") {
    if (
      !isIntentionId(parsed.intentionId) ||
      !isValidAvatarStyle(parsed.avatarStyle) ||
      typeof parsed.prayerWindow !== "string" ||
      parsed.prayerWindow.length === 0 ||
      parsed.prayerWindow.length > 64 ||
      typeof parsed.anonToken !== "string" ||
      parsed.anonToken.length === 0 ||
      parsed.anonToken.length > 128 ||
      (parsed.hookIndex !== undefined &&
        (typeof parsed.hookIndex !== "number" ||
          !Number.isInteger(parsed.hookIndex) ||
          parsed.hookIndex < 0 ||
          parsed.hookIndex >= LANTERN_HOOK_COUNT))
    ) {
      return null;
    }
    return {
      type: "light_lantern",
      intentionId: parsed.intentionId,
      avatarStyle: parsed.avatarStyle,
      prayerWindow: parsed.prayerWindow,
      anonToken: parsed.anonToken,
      ...(parsed.hookIndex === undefined ? {} : { hookIndex: parsed.hookIndex }),
    };
  }
  return null;
}

export function parseServerMessage(raw: string): ServerMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;

  if (parsed.type === "welcome") {
    if (
      parsed.protocol !== PROTOCOL_VERSION ||
      typeof parsed.stationId !== "string" ||
      typeof parsed.courtyardId !== "string" ||
      typeof parsed.connectionId !== "string" ||
      typeof parsed.majlisIndex !== "number" ||
      typeof parsed.seatIndex !== "number" ||
      !Array.isArray(parsed.snapshot) ||
      !parsed.snapshot.every(isVisitorSnapshot) ||
      !isLanternHooks(parsed.lanterns) ||
      !isStationLanternList(parsed.lanternBoard) ||
      (parsed.ameenWindow !== null && !isAmeenWindowState(parsed.ameenWindow))
    ) {
      return null;
    }
    return parsed as unknown as WelcomeMessage;
  }
  if (parsed.type === "snapshot") {
    if (!Array.isArray(parsed.snapshot) || !parsed.snapshot.every(isVisitorSnapshot)) return null;
    return parsed as unknown as SnapshotMessage;
  }
  if (parsed.type === "tea_ripple") {
    return { type: "tea_ripple" };
  }
  if (
    parsed.type === "overflow" &&
    typeof parsed.stationId === "string" &&
    typeof parsed.courtyardId === "string"
  ) {
    return { type: "overflow", stationId: parsed.stationId, courtyardId: parsed.courtyardId };
  }
  if (parsed.type === "lanterns") {
    if (
      !isLanternHooks(parsed.hooks) ||
      !isStationLanternList(parsed.board) ||
      (parsed.litHookIndex !== null &&
        (typeof parsed.litHookIndex !== "number" ||
          !Number.isInteger(parsed.litHookIndex) ||
          parsed.litHookIndex < 0 ||
          parsed.litHookIndex >= LANTERN_HOOK_COUNT))
    ) {
      return null;
    }
    return {
      type: "lanterns",
      hooks: parsed.hooks,
      litHookIndex: parsed.litHookIndex,
      board: parsed.board,
    };
  }
  if (
    parsed.type === "lantern_rekindled" &&
    typeof parsed.lanternId === "string" &&
    parsed.lanternId.length > 0 &&
    parsed.lanternId.length <= 128
  ) {
    return { type: "lantern_rekindled", lanternId: parsed.lanternId };
  }
  if (
    parsed.type === "lantern_cooldown" &&
    typeof parsed.message === "string" &&
    parsed.message.length > 0 &&
    parsed.message.length <= 64
  ) {
    return { type: "lantern_cooldown", message: parsed.message };
  }
  if (parsed.type === "ameen_window") {
    if (parsed.window !== null && !isAmeenWindowState(parsed.window)) return null;
    return { type: "ameen_window", window: parsed.window };
  }
  if (parsed.type === "ameen_resonance") {
    if (
      typeof parsed.windowId !== "string" ||
      parsed.windowId.length === 0 ||
      parsed.windowId.length > 128 ||
      typeof parsed.lanternId !== "string" ||
      parsed.lanternId.length === 0 ||
      parsed.lanternId.length > 128 ||
      typeof parsed.resonanceTier !== "number" ||
      !Number.isInteger(parsed.resonanceTier) ||
      parsed.resonanceTier < 1 ||
      parsed.resonanceTier > 4
    ) {
      return null;
    }
    return {
      type: "ameen_resonance",
      windowId: parsed.windowId,
      lanternId: parsed.lanternId,
      resonanceTier: parsed.resonanceTier,
    };
  }
  return null;
}

export { isIntentionId } from "./intentions";
export { isLanternOnWall };

export interface CaravanWelcomeMessage {
  type: "caravan_welcome";
  protocol: typeof PROTOCOL_VERSION;
  selfUserId: string;
  slotIndex: number;
  caravan: CaravanSnapshot;
  /** A late member joins any live collective pause. */
  ameenWindow: AmeenWindowState | null;
  /** Only this member's own waiting warmth; never another member's hosts. */
  welcomeKettle: WelcomeKettleState;
}

/** The one member's own coalesced Welcome Kettle, after warming or expiry. */
export interface WelcomeKettleMessage {
  type: "welcome_kettle";
  kettle: WelcomeKettleState;
}

/** A calm confirmation that this member poured their own waiting cup. */
export interface KettlePouredMessage {
  type: "kettle_poured";
  kettle: WelcomeKettleState;
}

/**
 * The complete named lantern list for a private Caravan. litLanternId is only
 * present on the broadcast that answers a light, so a companion can spark the
 * newly lit lantern while every other lantern stays settled.
 */
export interface CaravanLanternsMessage {
  type: "caravan_lanterns";
  lanterns: CaravanLantern[];
  litLanternId: string | null;
}

export interface CaravanSnapshotMessage {
  type: "caravan_snapshot";
  caravan: CaravanSnapshot;
}

export interface CaravanTeaSharedMessage {
  type: "caravan_tea_shared";
  userId: string;
}

/**
 * Sent only to a member who has just been gently removed. The copy is calm and
 * present-tense (never "kicked" or "banned") and the socket then closes.
 */
export interface CaravanRemovedMessage {
  type: "caravan_removed";
  caravanName: string;
  message: string;
}

export type CaravanServerMessage =
  | CaravanWelcomeMessage
  | CaravanSnapshotMessage
  | CaravanTeaSharedMessage
  | WelcomeKettleMessage
  | KettlePouredMessage
  | TeaRippleMessage
  | CaravanRemovedMessage
  | CaravanLanternsMessage
  | LanternCooldownMessage
  | LanternRekindledMessage
  | AmeenWindowMessage
  | AmeenResonanceMessage;

function isCaravanMember(value: unknown): value is CaravanMemberView {
  if (!isRecord(value)) return false;
  return (
    typeof value.userId === "string" &&
    typeof value.displayName === "string" &&
    isValidAvatarStyle(value.avatarStyle) &&
    typeof value.slotIndex === "number" &&
    isAvatarState(value.avatarState) &&
    typeof value.online === "boolean" &&
    typeof value.quietMode === "boolean" &&
    typeof value.isKeeper === "boolean"
  );
}

function isPendingKeeperHandoff(value: unknown): boolean {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  return typeof value.targetUserId === "string" && typeof value.offeredAt === "number";
}

export function isCaravanSnapshot(value: unknown): value is CaravanSnapshot {
  if (!isRecord(value)) return false;
  return (
    typeof value.caravanId === "string" &&
    typeof value.name === "string" &&
    typeof value.inviteCode === "string" &&
    typeof value.inviteExpiresAt === "number" &&
    typeof value.keeperUserId === "string" &&
    isPendingKeeperHandoff(value.pendingKeeperHandoff) &&
    Array.isArray(value.members) &&
    value.members.every(isCaravanMember) &&
    isCaravanLanternList(value.lanterns)
  );
}

export function parseCaravanServerMessage(raw: string): CaravanServerMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;

  if (parsed.type === "caravan_welcome") {
    if (
      parsed.protocol !== PROTOCOL_VERSION ||
      typeof parsed.selfUserId !== "string" ||
      typeof parsed.slotIndex !== "number" ||
      !isCaravanSnapshot(parsed.caravan) ||
      (parsed.ameenWindow !== null && !isAmeenWindowState(parsed.ameenWindow)) ||
      !isWelcomeKettleState(parsed.welcomeKettle)
    ) {
      return null;
    }
    return parsed as unknown as CaravanWelcomeMessage;
  }
  if (parsed.type === "welcome_kettle" && isWelcomeKettleState(parsed.kettle)) {
    return { type: "welcome_kettle", kettle: parsed.kettle };
  }
  if (parsed.type === "kettle_poured" && isWelcomeKettleState(parsed.kettle)) {
    return { type: "kettle_poured", kettle: parsed.kettle };
  }
  if (parsed.type === "tea_ripple") {
    return { type: "tea_ripple" };
  }
  if (parsed.type === "caravan_snapshot" && isCaravanSnapshot(parsed.caravan)) {
    return parsed as unknown as CaravanSnapshotMessage;
  }
  if (parsed.type === "caravan_lanterns") {
    if (
      !isCaravanLanternList(parsed.lanterns) ||
      (parsed.litLanternId !== null &&
        (typeof parsed.litLanternId !== "string" ||
          parsed.litLanternId.length === 0 ||
          parsed.litLanternId.length > 128))
    ) {
      return null;
    }
    return {
      type: "caravan_lanterns",
      lanterns: parsed.lanterns,
      litLanternId: parsed.litLanternId,
    };
  }
  if (
    parsed.type === "lantern_rekindled" &&
    typeof parsed.lanternId === "string" &&
    parsed.lanternId.length > 0 &&
    parsed.lanternId.length <= 128
  ) {
    return { type: "lantern_rekindled", lanternId: parsed.lanternId };
  }
  if (
    parsed.type === "lantern_cooldown" &&
    typeof parsed.message === "string" &&
    parsed.message.length > 0 &&
    parsed.message.length <= 64
  ) {
    return { type: "lantern_cooldown", message: parsed.message };
  }
  if (parsed.type === "ameen_window") {
    if (parsed.window !== null && !isAmeenWindowState(parsed.window)) return null;
    return { type: "ameen_window", window: parsed.window };
  }
  if (parsed.type === "ameen_resonance") {
    if (
      typeof parsed.windowId !== "string" ||
      parsed.windowId.length === 0 ||
      parsed.windowId.length > 128 ||
      typeof parsed.lanternId !== "string" ||
      parsed.lanternId.length === 0 ||
      parsed.lanternId.length > 128 ||
      typeof parsed.resonanceTier !== "number" ||
      !Number.isInteger(parsed.resonanceTier) ||
      parsed.resonanceTier < 1 ||
      parsed.resonanceTier > 4
    ) {
      return null;
    }
    return {
      type: "ameen_resonance",
      windowId: parsed.windowId,
      lanternId: parsed.lanternId,
      resonanceTier: parsed.resonanceTier,
    };
  }
  if (parsed.type === "caravan_tea_shared" && typeof parsed.userId === "string") {
    return { type: "caravan_tea_shared", userId: parsed.userId };
  }
  if (
    parsed.type === "caravan_removed" &&
    typeof parsed.caravanName === "string" &&
    typeof parsed.message === "string" &&
    parsed.message.length > 0
  ) {
    return {
      type: "caravan_removed",
      caravanName: parsed.caravanName,
      message: parsed.message,
    };
  }
  return null;
}
