import { isValidAvatarStyle } from "./avatar";
import { AVATAR_STATE_IDS, INTENTION_IDS, PROTOCOL_VERSION } from "./constants";
import type {
  AvatarState,
  AvatarStyle,
  CaravanMemberView,
  CaravanSnapshot,
  VisitorSnapshot,
} from "./types";

export interface IdentifyMessage {
  type: "identify";
  avatarStyle: AvatarStyle;
  avatarState: AvatarState;
  quietMode: boolean;
}

export interface SetStateMessage {
  type: "set_state";
  avatarState: AvatarState;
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

export type ClientMessage =
  | IdentifyMessage
  | SetStateMessage
  | UpdateStateMessage
  | UpdateQuietMessage
  | UpdateStyleMessage
  | PassTeaMessage;

export interface WelcomeMessage {
  type: "welcome";
  protocol: typeof PROTOCOL_VERSION;
  stationId: string;
  courtyardId: string;
  connectionId: string;
  majlisIndex: number;
  seatIndex: number;
  snapshot: VisitorSnapshot[];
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

export type ServerMessage = WelcomeMessage | SnapshotMessage | TeaRippleMessage | OverflowMessage;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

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
  if (parsed.type === "set_state" && isAvatarState(parsed.avatarState)) {
    return { type: "set_state", avatarState: parsed.avatarState };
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
      !parsed.snapshot.every(isVisitorSnapshot)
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
  return null;
}

/** True when an intention id belongs to the eight curated dua themes. */
export function isIntentionId(value: unknown): boolean {
  return typeof value === "string" && (INTENTION_IDS as readonly string[]).includes(value);
}

export interface CaravanWelcomeMessage {
  type: "caravan_welcome";
  protocol: typeof PROTOCOL_VERSION;
  selfUserId: string;
  slotIndex: number;
  caravan: CaravanSnapshot;
}

export interface CaravanSnapshotMessage {
  type: "caravan_snapshot";
  caravan: CaravanSnapshot;
}

export interface CaravanTeaSharedMessage {
  type: "caravan_tea_shared";
  userId: string;
}

export type CaravanServerMessage =
  | CaravanWelcomeMessage
  | CaravanSnapshotMessage
  | CaravanTeaSharedMessage;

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

export function isCaravanSnapshot(value: unknown): value is CaravanSnapshot {
  if (!isRecord(value)) return false;
  return (
    typeof value.caravanId === "string" &&
    typeof value.name === "string" &&
    typeof value.inviteCode === "string" &&
    typeof value.inviteExpiresAt === "number" &&
    typeof value.keeperUserId === "string" &&
    Array.isArray(value.members) &&
    value.members.every(isCaravanMember)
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
      !isCaravanSnapshot(parsed.caravan)
    ) {
      return null;
    }
    return parsed as unknown as CaravanWelcomeMessage;
  }
  if (parsed.type === "caravan_snapshot" && isCaravanSnapshot(parsed.caravan)) {
    return parsed as unknown as CaravanSnapshotMessage;
  }
  if (parsed.type === "caravan_tea_shared" && typeof parsed.userId === "string") {
    return { type: "caravan_tea_shared", userId: parsed.userId };
  }
  return null;
}
