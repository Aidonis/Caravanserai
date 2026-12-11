/**
 * Shared domain types for Project: Caravan (Spec #22 §2).
 * Everything here is safe to send across the wire: no names, emails or user ids.
 */

export type AvatarState =
  | "travelling"
  | "resting"
  | "reading"
  | "reflecting"
  | "cooking"
  | "working";

/** Which local world view is active: the Station Courtyard or a Caravan. */
export type ModeId = "station" | "caravan";

export type IntentionId =
  | "healing"
  | "guidance"
  | "peace"
  | "family"
  | "hardship"
  | "gratitude"
  | "knowledge"
  | "quiet";

export type HeadwearId = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type GarmentId = 0 | 1 | 2 | 3;
export type ScarfId = 0 | 1 | 2 | 3;
export type PaletteId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** The four-piece faceted look of an anonymous silhouette. */
export interface AvatarStyle {
  headwearId: HeadwearId;
  garmentId: GarmentId;
  scarfId: ScarfId;
  paletteId: PaletteId;
}

/**
 * The anonymous presence broadcast by a Courtyard.
 * Deliberately contains no displayName, userId, email or session token.
 */
export interface VisitorSnapshot {
  /** Ephemeral, per-connection presence handle. Not a durable user id. */
  connectionId: string;
  avatarStyle: AvatarStyle;
  avatarState: AvatarState;
  majlisIndex: number;
  seatIndex: number;
  quietMode: boolean;
}

/**
 * One zero-PII row on the rolling twenty-four-hour Station Lantern Board.
 * It deliberately carries no hook and no identity: only the intention, the
 * anonymous silhouette, the prayer-window label and when it was lit.
 */
export interface StationLantern {
  id: string;
  intentionId: IntentionId;
  avatarStyle: AvatarStyle;
  /** Prayer-window label such as "Iftar Glow" — never a raw timestamp. */
  prayerWindow: string;
  litAt: number;
}

/** One physical Dua Lantern hanging on the Courtyard wall (zero PII). */
export interface LanternOnWall {
  id: string;
  /** Physical preset hook index (0..15). */
  hookIndex: number;
  intentionId: IntentionId;
  avatarStyle: AvatarStyle;
  /** Prayer-window label such as "Iftar Glow" — never a raw timestamp. */
  prayerWindow: string;
  litAt: number;
}

/** A seat handed out by the Station for the Courtyard the visitor should connect to. */
export interface CourtyardJoin {
  stationId: string;
  courtyardId: string;
  capacity: number;
  wsPath: string;
  /** Whether this session resolved AMBIENT_BOTS on (false for ?bots=0). */
  ambientBots: boolean;
}

/**
 * One collective resonance window opened by a newly lit Dua Lantern.
 * resonanceTier is shared warmth scaling only: there is never a per-player
 * list, name or numeric participation count on the wire.
 */
export interface AmeenWindowState {
  id: string;
  lanternId: string;
  intentionId: IntentionId;
  startedAt: number;
  expiresAt: number;
  resonanceTier: number;
}

/** A named member inside a private Caravan (never includes lastSeenAt). */
export interface CaravanMemberView {
  userId: string;
  displayName: string;
  avatarStyle: AvatarStyle;
  slotIndex: number;
  avatarState: AvatarState;
  online: boolean;
  quietMode: boolean;
  isKeeper: boolean;
}

/**
 * One named Dua Lantern lit by a Caravan member. Unlike Station lanterns this
 * is a private, named circle, so it carries the lighter's Display Name and
 * Avatar Style for direct in-scene inspection. It is never serialized outside
 * the CaravanDO socket and never carries lastSeenAt.
 */
export interface CaravanLantern {
  id: string;
  userId: string;
  displayName: string;
  avatarStyle: AvatarStyle;
  intentionId: IntentionId;
  /** Prayer-window label such as "Iftar Glow" — never a raw timestamp. */
  prayerWindow: string;
  litAt: number;
}

/**
 * A single cancellable offer to hand the Caravan Keeper role to another
 * member. The role transfers only when that member accepts.
 */
export interface PendingKeeperHandoff {
  targetUserId: string;
  offeredAt: number;
}

/** The complete private Caravan snapshot shared with its members. */
export interface CaravanSnapshot {
  caravanId: string;
  name: string;
  inviteCode: string;
  inviteExpiresAt: number;
  keeperUserId: string;
  pendingKeeperHandoff: PendingKeeperHandoff | null;
  members: CaravanMemberView[];
  /** At most one active lantern per member, already pruned to the last day. */
  lanterns: CaravanLantern[];
}

/** Public availability shown on /join/<code>; never member names or counts. */
export type InviteStatus = "open" | "full" | "expired";

export interface InvitePreview {
  caravanName: string | null;
  status: InviteStatus;
}
