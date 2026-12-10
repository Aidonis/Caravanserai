import { Server, type Connection, type ConnectionContext } from "partyserver";

import { generateAvatarStyle, isValidAvatarStyle } from "../shared/avatar";
import {
  CARAVAN_INVITE_TTL_MS,
  CARAVAN_MAX_MEMBERS,
  CARAVAN_SUCCESSION_WINDOW_MS,
} from "../shared/constants";
import { isAvatarState, parseClientMessage } from "../shared/protocol";
import type { AvatarState, AvatarStyle, CaravanMemberView, CaravanSnapshot } from "../shared/types";
import { authenticateSession, type AuthenticatedSession } from "./auth";
import type { Env } from "./env";
import { systemClock } from "./env";
import { isRecord, mintInviteCode, readJson } from "./helpers";
import { jsonResponse } from "./http";

interface CaravanRow {
  caravan_id: string;
  name: string;
  invite_code: string | null;
  invite_expires_at: number | null;
  keeper_user_id: string | null;
  pending_keeper_handoff: string | null;
  created_at: number;
}

interface MemberRow {
  user_id: string;
  display_name: string;
  avatar_style_json: string;
  slot_index: number;
  last_avatar_state: string;
  joined_at: number;
  last_seen_at: number;
}

interface PresenceEntry {
  userId: string;
  quietMode: boolean;
}

interface JoinBody {
  userId?: unknown;
  displayName?: unknown;
  avatarStyle?: unknown;
  now?: unknown;
}

interface InviteBody {
  code?: unknown;
  now?: unknown;
}

interface SnapshotBody {
  now?: unknown;
}

interface CreateBody {
  name?: unknown;
  inviteCode?: unknown;
  inviteExpiresAt?: unknown;
  keeper?: unknown;
  now?: unknown;
}

/** Prefer the caller's injected timestamp, falling back to the shared Clock. */
function requestNow(body: { now?: unknown } | null): number {
  const value = body?.now;
  return typeof value === "number" && Number.isFinite(value) ? value : systemClock.now();
}

function parseStyle(value: unknown): AvatarStyle {
  return isValidAvatarStyle(value) ? value : generateAvatarStyle();
}

function parseState(value: string): AvatarState {
  return isAvatarState(value) ? value : "travelling";
}

function parseStyleJson(value: string): AvatarStyle {
  try {
    return parseStyle(JSON.parse(value));
  } catch {
    return generateAvatarStyle();
  }
}

/**
 * CaravanDO owns one private 1-8 member circle, its keeper, and its 7-day
 * invite code (Spec #22 §2). Member rows keep last_seen_at strictly server-side;
 * snapshots never serialize it. Presence and Quiet Mode are ephemeral and live
 * only for the lifetime of each WebSocket.
 */
export class CaravanDO extends Server<Env> {
  private readonly presence = new Map<string, PresenceEntry>();

  async onStart(): Promise<void> {
    this.sql`CREATE TABLE IF NOT EXISTS caravan (
      caravan_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      invite_code TEXT,
      invite_expires_at INTEGER,
      keeper_user_id TEXT,
      pending_keeper_handoff TEXT,
      created_at INTEGER NOT NULL
    )`;

    // #23 owns this column name; rename local DOs created by an earlier build
    // so persisted dev state keeps working with the canonical schema.
    const columns = this.sql<{ name: string }>`SELECT name FROM pragma_table_info('caravan')`;
    const names = new Set(columns.map((column) => column.name));
    if (names.has("pending_keeper_handoff_json") && !names.has("pending_keeper_handoff")) {
      this.sql`ALTER TABLE caravan RENAME COLUMN pending_keeper_handoff_json TO pending_keeper_handoff`;
    }

    this.sql`CREATE TABLE IF NOT EXISTS members (
      user_id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      avatar_style_json TEXT NOT NULL,
      slot_index INTEGER NOT NULL,
      last_avatar_state TEXT NOT NULL,
      joined_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    )`;

    this.presence.clear();
  }

  async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/create") {
      return this.handleCreate(request);
    }
    if (url.pathname === "/snapshot") {
      return this.handleSnapshot(request);
    }
    if (url.pathname === "/invite") {
      return this.handleInvite(request);
    }
    if (url.pathname === "/join") {
      return this.handleJoin(request);
    }
    if (url.pathname === "/leave") {
      return this.handleLeave(request);
    }

    return jsonResponse({ ok: true, caravan: this.name });
  }

  async onConnect(connection: Connection, ctx: ConnectionContext): Promise<void> {
    const now = systemClock.now();
    const session = await authenticateSession(ctx.request, this.env, now);
    if (!session) {
      connection.close(4003, "caravan_sign_in_required");
      return;
    }

    let caravan = this.readCaravan();
    if (!caravan) {
      connection.close(4004, "caravan_not_found");
      return;
    }

    const member = this.findMember(session.userId);
    if (!member) {
      // Invite-only: membership is granted by POST /api/invites/:code/join,
      // never by guessing the Durable Object room.
      connection.close(4005, "not_a_member");
      return;
    }

    const displayName = session.displayName?.trim();
    if (displayName) {
      this.sql`UPDATE members SET display_name = ${displayName} WHERE user_id = ${session.userId}`;
    }
    this.sql`UPDATE members SET last_seen_at = ${now} WHERE user_id = ${session.userId}`;
    caravan = this.readCaravan() ?? caravan;

    this.presence.set(connection.id, { userId: session.userId, quietMode: false });

    connection.send(
      JSON.stringify({
        type: "caravan_welcome",
        protocol: 1,
        selfUserId: session.userId,
        slotIndex: member.slot_index,
        caravan: this.snapshot(caravan),
      }),
    );
    this.broadcastSnapshot(caravan, [connection.id]);
  }

  onMessage(connection: Connection, message: ArrayBuffer | ArrayBufferView | string): void {
    const text = typeof message === "string" ? message : new TextDecoder().decode(message as ArrayBuffer);
    const parsed = parseClientMessage(text);
    if (!parsed) return;

    const presence = this.presence.get(connection.id);
    const caravan = this.readCaravan();
    if (!presence || !caravan) return;

    switch (parsed.type) {
      case "identify":
        this.sql`UPDATE members
                    SET avatar_style_json = ${JSON.stringify(parsed.avatarStyle)},
                        last_avatar_state = ${parsed.avatarState}
                  WHERE user_id = ${presence.userId}`;
        presence.quietMode = parsed.quietMode;
        break;
      case "set_state":
      case "update_state":
        this.sql`UPDATE members SET last_avatar_state = ${parsed.avatarState} WHERE user_id = ${presence.userId}`;
        break;
      case "update_quiet":
        presence.quietMode = parsed.quietMode;
        break;
      case "update_style":
        this.sql`UPDATE members SET avatar_style_json = ${JSON.stringify(parsed.avatarStyle)} WHERE user_id = ${presence.userId}`;
        break;
      case "pass_tea":
        this.broadcast(JSON.stringify({ type: "caravan_tea_shared", userId: presence.userId }));
        return;
    }

    this.sql`UPDATE members SET last_seen_at = ${systemClock.now()} WHERE user_id = ${presence.userId}`;
    this.broadcastSnapshot(caravan);
  }

  onClose(connection: Connection): void {
    const presence = this.presence.get(connection.id);
    this.presence.delete(connection.id);
    if (presence) {
      this.sql`UPDATE members SET last_seen_at = ${systemClock.now()} WHERE user_id = ${presence.userId}`;
    }
    const caravan = this.readCaravan();
    if (caravan) this.broadcastSnapshot(caravan);
  }

  private async handleCreate(request: Request): Promise<Response> {
    const body = (await readJson(request)) as CreateBody | null;
    const existing = this.readCaravan();
    if (existing) return jsonResponse({ caravan: this.snapshot(existing) });

    const now = requestNow(body);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const inviteCode = typeof body?.inviteCode === "string" ? body.inviteCode : mintInviteCode(this.name);
    const inviteExpiresAt =
      typeof body?.inviteExpiresAt === "number" ? body.inviteExpiresAt : now + CARAVAN_INVITE_TTL_MS;
    const keeper = isRecord(body?.keeper) ? body.keeper : null;
    const keeperUserId = typeof keeper?.userId === "string" ? keeper.userId : "";
    if (!name || !keeperUserId) return jsonResponse({ ok: false, error: "invalid_caravan" }, 400);

    const displayName =
      typeof keeper?.displayName === "string" && keeper.displayName.trim().length > 0
        ? keeper.displayName.trim()
        : "Traveller";
    const style = parseStyle(keeper?.avatarStyle);

    this.sql`INSERT INTO caravan (caravan_id, name, invite_code, invite_expires_at, keeper_user_id, pending_keeper_handoff, created_at)
              VALUES (${this.name}, ${name}, ${inviteCode}, ${inviteExpiresAt}, ${keeperUserId}, NULL, ${now})`;
    this.sql`INSERT INTO members (user_id, display_name, avatar_style_json, slot_index, last_avatar_state, joined_at, last_seen_at)
              VALUES (${keeperUserId}, ${displayName}, ${JSON.stringify(style)}, 0, 'travelling', ${now}, ${now})`;

    return jsonResponse({ caravan: this.snapshot(this.readCaravan()!) });
  }

  private async handleSnapshot(request: Request): Promise<Response> {
    const body = (await readJson(request)) as SnapshotBody | null;
    const caravan = this.readCaravan();
    if (!caravan) return jsonResponse({ ok: false, error: "caravan_not_found" }, 404);

    const fresh = this.ensureInvite(caravan, requestNow(body));
    return jsonResponse({ caravan: this.snapshot(fresh) });
  }

  private async handleInvite(request: Request): Promise<Response> {
    const body = (await readJson(request)) as InviteBody | null;
    const caravan = this.readCaravan();
    if (!caravan) return jsonResponse({ status: "expired", caravanName: null });

    const now = requestNow(body);
    const code = typeof body?.code === "string" ? body.code : "";
    const expired =
      caravan.invite_expires_at === null || caravan.invite_expires_at <= now || code !== caravan.invite_code;

    if (expired) {
      return jsonResponse({ status: "expired", caravanName: caravan.name });
    }

    const status = this.memberCount() >= CARAVAN_MAX_MEMBERS ? "full" : "open";
    return jsonResponse({ status, caravanName: caravan.name, caravanId: caravan.caravan_id });
  }

  private async handleJoin(request: Request): Promise<Response> {
    const body = (await readJson(request)) as JoinBody | null;
    const caravan = this.readCaravan();
    if (!caravan) return jsonResponse({ ok: false, error: "caravan_not_found" }, 404);

    const userId = typeof body?.userId === "string" ? body.userId : "";
    if (!userId) return jsonResponse({ ok: false, error: "invalid_user" }, 400);

    const now = requestNow(body);
    const existing = this.findMember(userId);
    if (existing) {
      const displayName = typeof body?.displayName === "string" ? body.displayName.trim() : "";
      const style = isValidAvatarStyle(body?.avatarStyle) ? body.avatarStyle : null;
      this.sql`UPDATE members SET last_seen_at = ${now} WHERE user_id = ${userId}`;
      if (displayName) {
        this.sql`UPDATE members SET display_name = ${displayName} WHERE user_id = ${userId}`;
      }
      if (style) {
        this.sql`UPDATE members SET avatar_style_json = ${JSON.stringify(style)} WHERE user_id = ${userId}`;
      }
      return jsonResponse({ caravan: this.snapshot(this.ensureInvite(caravan, now)) });
    }

    if (this.memberCount() >= CARAVAN_MAX_MEMBERS) {
      return jsonResponse({ ok: false, error: "full" }, 409);
    }

    this.insertMember(
      {
        userId,
        email: "",
        displayName: typeof body?.displayName === "string" ? body.displayName : null,
        avatarStyle: isValidAvatarStyle(body?.avatarStyle) ? body.avatarStyle : null,
        caravanId: this.name,
      },
      now,
    );

    return jsonResponse({ caravan: this.snapshot(this.ensureInvite(caravan, now)) });
  }

  private async handleLeave(request: Request): Promise<Response> {
    const body = await readJson(request);
    const now = requestNow(body);
    const userId = typeof body?.userId === "string" ? body.userId : "";
    const caravan = this.readCaravan();
    if (!caravan) return jsonResponse({ ok: true, dissolved: true });
    if (!userId) return jsonResponse({ ok: false, error: "invalid_user" }, 400);

    this.sql`DELETE FROM members WHERE user_id = ${userId}`;

    if (this.memberCount() === 0) {
      this.sql`DELETE FROM caravan WHERE caravan_id = ${caravan.caravan_id}`;
      return jsonResponse({ ok: true, dissolved: true });
    }

    if (caravan.keeper_user_id === userId) {
      const successor = this.chooseSuccessor(now);
      if (successor) {
        this.sql`UPDATE caravan SET keeper_user_id = ${successor.user_id} WHERE caravan_id = ${caravan.caravan_id}`;
      }
    }

    return jsonResponse({ ok: true, dissolved: false });
  }

  /**
   * Hand the Caravan to a recently-seen member, earliest joined first. If no
   * member has been seen within seven days, fall back to the freshest member.
   */
  private chooseSuccessor(now: number): MemberRow | null {
    const members = this.sql<MemberRow>`SELECT * FROM members`;
    if (members.length === 0) return null;

    const windowStart = now - CARAVAN_SUCCESSION_WINDOW_MS;
    const recentlySeen = members.filter((member) => member.last_seen_at >= windowStart);
    if (recentlySeen.length > 0) {
      recentlySeen.sort((a, b) => a.joined_at - b.joined_at || a.slot_index - b.slot_index);
      return recentlySeen[0];
    }

    members.sort((a, b) => b.last_seen_at - a.last_seen_at || a.slot_index - b.slot_index);
    return members[0];
  }

  private readCaravan(): CaravanRow | null {
    return this.sql<CaravanRow>`SELECT * FROM caravan LIMIT 1`[0] ?? null;
  }

  private findMember(userId: string): MemberRow | null {
    return this.sql<MemberRow>`SELECT * FROM members WHERE user_id = ${userId}`[0] ?? null;
  }

  private memberCount(): number {
    return this.sql<{ count: number }>`SELECT COUNT(*) AS count FROM members`[0]?.count ?? 0;
  }

  private insertMember(session: AuthenticatedSession, now: number): MemberRow {
    const taken = new Set(
      this.sql<{ slot_index: number }>`SELECT slot_index FROM members`.map((row) => row.slot_index),
    );
    let slotIndex = 0;
    while (taken.has(slotIndex) && slotIndex < CARAVAN_MAX_MEMBERS) slotIndex += 1;

    const displayName = session.displayName?.trim() || "Traveller";
    const style = session.avatarStyle ?? generateAvatarStyle();
    this.sql`INSERT INTO members (user_id, display_name, avatar_style_json, slot_index, last_avatar_state, joined_at, last_seen_at)
              VALUES (${session.userId}, ${displayName}, ${JSON.stringify(style)}, ${slotIndex}, 'travelling', ${now}, ${now})`;
    return this.findMember(session.userId)!;
  }

  private ensureInvite(caravan: CaravanRow, now: number): CaravanRow {
    if (caravan.invite_code && caravan.invite_expires_at !== null && caravan.invite_expires_at > now) {
      return caravan;
    }
    const inviteCode = mintInviteCode(caravan.caravan_id);
    const inviteExpiresAt = now + CARAVAN_INVITE_TTL_MS;
    this.sql`UPDATE caravan
                SET invite_code = ${inviteCode}, invite_expires_at = ${inviteExpiresAt}
              WHERE caravan_id = ${caravan.caravan_id}`;
    return { ...caravan, invite_code: inviteCode, invite_expires_at: inviteExpiresAt };
  }

  private snapshot(caravan: CaravanRow): CaravanSnapshot {
    const rows = this.sql<MemberRow>`SELECT * FROM members ORDER BY slot_index ASC`;
    const online = new Set<string>();
    const quiet = new Map<string, boolean>();
    for (const entry of this.presence.values()) {
      online.add(entry.userId);
      quiet.set(entry.userId, entry.quietMode);
    }

    const members: CaravanMemberView[] = rows.map((row) => ({
      userId: row.user_id,
      displayName: row.display_name,
      avatarStyle: parseStyleJson(row.avatar_style_json),
      slotIndex: row.slot_index,
      avatarState: parseState(row.last_avatar_state),
      online: online.has(row.user_id),
      quietMode: quiet.get(row.user_id) === true,
      isKeeper: row.user_id === caravan.keeper_user_id,
    }));

    return {
      caravanId: caravan.caravan_id,
      name: caravan.name,
      inviteCode: caravan.invite_code ?? "",
      inviteExpiresAt: caravan.invite_expires_at ?? 0,
      keeperUserId: caravan.keeper_user_id ?? "",
      members,
    };
  }

  private broadcastSnapshot(caravan: CaravanRow, exclude: string[] = []): void {
    this.broadcast(JSON.stringify({ type: "caravan_snapshot", caravan: this.snapshot(caravan) }), exclude);
  }
}
