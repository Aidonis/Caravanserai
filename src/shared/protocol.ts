import { isValidAvatarStyle } from "./avatar";
import { AVATAR_STATE_IDS, INTENTION_IDS, PROTOCOL_VERSION } from "./constants";
import type { AvatarState, AvatarStyle, VisitorSnapshot } from "./types";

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

export interface PassTeaMessage {
  type: "pass_tea";
}

export type ClientMessage = IdentifyMessage | SetStateMessage | PassTeaMessage;

export interface WelcomeMessage {
  type: "welcome";
  protocol: typeof PROTOCOL_VERSION;
  stationId: string;
  courtyardId: string;
  presenceId: string;
  majlisIndex: number;
  seatIndex: number;
  snapshot: VisitorSnapshot[];
}

export interface SnapshotMessage {
  type: "snapshot";
  snapshot: VisitorSnapshot[];
}

export interface TeaSharedMessage {
  type: "tea_shared";
  presenceId: string;
}

export type ServerMessage = WelcomeMessage | SnapshotMessage | TeaSharedMessage;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isAvatarState(value: unknown): value is AvatarState {
  return typeof value === "string" && (AVATAR_STATE_IDS as readonly string[]).includes(value);
}

export function isVisitorSnapshot(value: unknown): value is VisitorSnapshot {
  if (!isRecord(value)) return false;
  return (
    typeof value.presenceId === "string" &&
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
      typeof parsed.presenceId !== "string" ||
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
  if (parsed.type === "tea_shared" && typeof parsed.presenceId === "string") {
    return { type: "tea_shared", presenceId: parsed.presenceId };
  }
  return null;
}

/** True when an intention id belongs to the eight curated dua themes. */
export function isIntentionId(value: unknown): boolean {
  return typeof value === "string" && (INTENTION_IDS as readonly string[]).includes(value);
}
