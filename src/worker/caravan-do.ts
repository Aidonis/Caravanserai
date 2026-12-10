import { Server, type Connection, type ConnectionContext } from "partyserver";

import {
  advanceAmeenPacing,
  createAmeenPacingState,
  enqueueAmeenWindow,
  nextAmeenWakeAt,
  resonanceTierForCount,
} from "../shared/ameen";
import { generateAvatarStyle, isValidAvatarStyle } from "../shared/avatar";
import {
  AMEEN_COALESCE_MS,
  CARAVAN_INVITE_TTL_MS,
  CARAVAN_MAX_MEMBERS,
  CARAVAN_NAME_MAX_LENGTH,
  CARAVAN_SUCCESSION_WINDOW_MS,
  LANTERN_COOLDOWN_MS,
  LANTERN_ROLLING_TTL_MS,
  TEA_COALESCE_MS,
} from "../shared/constants";
import { CARAVAN_COPY, caravanDepartureCopy } from "../shared/copy";
import { isIntentionId } from "../shared/intentions";
import {
  WELCOME_KETTLE_TTL_MS,
  buildWelcomeKettleState,
  coalesceKettleSender,
  idleWelcomeKettleState,
  parseStoredKettleSenders,
  pruneKettleSenders,
  type WelcomeKettleSender,
} from "../shared/kettle";
import { isAvatarState, parseClientMessage } from "../shared/protocol";
import type {
  LightLanternMessage,
  SayAmeenMessage,
} from "../shared/protocol";
import type {
  AvatarState,
  AvatarStyle,
  CaravanLantern,
  CaravanMemberView,
  CaravanSnapshot,
  IntentionId,
  PendingKeeperHandoff,
} from "../shared/types";
import { authenticateSession, type AuthenticatedSession } from "./auth";
import type { Clock, Env } from "./env";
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

interface CaravanLanternRow {
  id: string;
  user_id: string;
  intention_id: string;
  prayer_window: string;
  lit_at: number;
  display_name: string;
  avatar_style_json: string;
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

interface GovernanceBody {
  userId?: unknown;
  now?: unknown;
}

interface RenameBody extends GovernanceBody {
  name?: unknown;
}

interface HandoffBody extends GovernanceBody {
  targetUserId?: unknown;
}

interface HandoffRespondBody extends GovernanceBody {
  accept?: unknown;
}

interface RemoveBody extends GovernanceBody {
  targetUserId?: unknown;
  rotateInvite?: unknown;
}

/** Prefer the caller's injected timestamp, falling back to the shared Clock. */
function requestNow(body: { now?: unknown } | null, clock: Clock): number {
  const value = body?.now;
  return typeof value === "number" && Number.isFinite(value) ? value : clock.now();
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
  private clock: Clock = systemClock;
  private ameen = createAmeenPacingState();
  private ameenSaid = new Set<string>();
  private ameenCoalesceTimer: ReturnType<typeof setTimeout> | null = null;
  private teaRippleTimer: ReturnType<typeof setTimeout> | null = null;

  async onStart(): Promise<void> {
    this.ensureSchema();
    this.presence.clear();
    this.ameen = createAmeenPacingState();
    this.ameenSaid.clear();
    const now = this.clock.now();
    this.pruneLanterns(now);
    this.pruneKettles(now);
    // Keep the shared alarm honest from a cold start, even before the first
    // socket writes: it still wakes for the earliest lantern or kettle expiry.
    this.scheduleNextAlarm();
  }

  /**
   * Edge Clock seam used by the worker test harness. Production always keeps
   * the system clock; injecting time never changes the public protocol.
   */
  setClock(clock: Clock): void {
    this.clock = clock;
  }

  async onAlarm(): Promise<void> {
    // One alarm serves the Ameen timeline, the rolling lantern day and the
    // Welcome Kettle's silent forty-eight-hour rest. Warmth that expires is
    // pruned here without a notice; only a quietly updated state travels.
    const now = this.clock.now();
    const pruned = this.pruneLanterns(now);
    if (pruned > 0) this.broadcastLanterns(null);
    const prunedKettles = this.pruneKettles(now);
    if (prunedKettles.length > 0) this.broadcastKettleUpdates(prunedKettles);
    this.advanceAmeenTimeline();
    this.scheduleNextAlarm();
  }

  /**
   * Create every Caravan table. Called on cold start and again after a
   * dissolution wipes Durable Object storage, so the same live instance can
   * safely receive a fresh Caravan later.
   */
  private ensureSchema(): void {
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

    // A member's single active Caravan Dua Lantern and the Welcome Kettle
    // hospitality queued for an away member (Spec #22 §2). Removal cleans both.
    this.sql`CREATE TABLE IF NOT EXISTS caravan_lanterns (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      intention_id TEXT NOT NULL,
      prayer_window TEXT NOT NULL,
      lit_at INTEGER NOT NULL
    )`;

    // An earlier local build keyed this table by user_id without a lantern id.
    // Add the column in place and backfill it, so persisted dev rows survive a
    // schema change instead of being dropped (CODING_STANDARDS.md).
    const lanternColumns = this.sql<{ name: string }>`
      SELECT name FROM pragma_table_info('caravan_lanterns')`;
    if (!lanternColumns.some((column) => column.name === "id")) {
      this.sql`ALTER TABLE caravan_lanterns ADD COLUMN id TEXT`;
      this.sql`
        UPDATE caravan_lanterns
           SET id = 'caravan-lantern-' || lower(hex(randomblob(16)))
         WHERE id IS NULL`;
      this.sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_caravan_lanterns_id
        ON caravan_lanterns (id)`;
    }

    this.sql`CREATE INDEX IF NOT EXISTS idx_caravan_lanterns_lit_at
      ON caravan_lanterns (lit_at)`;

    this.sql`CREATE TABLE IF NOT EXISTS welcome_kettle (
      recipient_user_id TEXT PRIMARY KEY,
      senders_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    )`;
  }

  async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // These endpoints are internal Worker-only. A public client can only reach
    // the Durable Object through partyserver's /parties/... route, so reject it
    // here as defence in depth. WebSocket upgrades are handled by onConnect.
    if (url.pathname.startsWith("/parties/")) {
      return jsonResponse({ ok: false, error: "not_found" }, 404);
    }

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
    if (url.pathname === "/rename") {
      return this.handleRename(request);
    }
    if (url.pathname === "/invite/rotate") {
      return this.handleRotateInvite(request);
    }
    if (url.pathname === "/invite/revoke") {
      return this.handleRevokeInvite(request);
    }
    if (url.pathname === "/handoff") {
      return this.handleOfferHandoff(request);
    }
    if (url.pathname === "/handoff/cancel") {
      return this.handleCancelHandoff(request);
    }
    if (url.pathname === "/handoff/respond") {
      return this.handleRespondHandoff(request);
    }
    if (url.pathname === "/remove") {
      return this.handleRemove(request);
    }

    return jsonResponse({ ok: true, caravan: this.name });
  }

  async onConnect(connection: Connection, ctx: ConnectionContext): Promise<void> {
    const now = this.clock.now();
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
    this.pruneLanterns(now);
    const prunedKettles = this.pruneKettles(now);

    connection.send(
      JSON.stringify({
        type: "caravan_welcome",
        protocol: 1,
        selfUserId: session.userId,
        slotIndex: member.slot_index,
        caravan: this.snapshot(caravan),
        ameenWindow: this.ameen.window,
        welcomeKettle: this.readWelcomeKettle(session.userId, now),
      }),
    );
    this.broadcastSnapshot(caravan, [connection.id]);
    if (prunedKettles.length > 0) this.broadcastKettleUpdates(prunedKettles);
    this.advanceAmeenTimeline();
  }

  onMessage(connection: Connection, message: ArrayBuffer | ArrayBufferView | string): void {
    const text = typeof message === "string" ? message : new TextDecoder().decode(message as ArrayBuffer);
    const parsed = parseClientMessage(text);
    if (!parsed) return;

    const presence = this.presence.get(connection.id);
    const caravan = this.readCaravan();
    if (!presence || !caravan) return;

    // Every message is a chance to close an expired window or end a gap even
    // if a hibernated alarm was missed.
    this.advanceAmeenTimeline();

    switch (parsed.type) {
      case "identify":
        this.sql`UPDATE members
                    SET avatar_style_json = ${JSON.stringify(parsed.avatarStyle)},
                        last_avatar_state = ${parsed.avatarState}
                  WHERE user_id = ${presence.userId}`;
        presence.quietMode = parsed.quietMode;
        break;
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
        // Hospitality reaches online companions as one coalesced live ripple,
        // while every other currently away member's kettle warms privately.
        this.sql`UPDATE members SET last_seen_at = ${this.clock.now()} WHERE user_id = ${presence.userId}`;
        this.warmAwayKettles(presence.userId, this.clock.now());
        this.scheduleTeaRipple();
        return;
      case "pour_kettle":
        this.pourKettle(connection, presence.userId);
        return;
      case "light_lantern":
        this.lightLantern(connection, presence.userId, parsed);
        return;
      case "say_ameen":
        this.sayAmeen(connection.id, parsed);
        return;
      case "rekindle_lantern": {
        // A quiet answer to an older lantern: only the shimmer travels, never a
        // new Ameen Window. The sender already shimmered locally. Only a
        // lantern that still exists in this Caravan may re-kindle.
        const active = this.sql<{ id: string }>`
          SELECT id FROM caravan_lanterns
           WHERE id = ${parsed.lanternId}
             AND lit_at > ${this.clock.now() - LANTERN_ROLLING_TTL_MS}`[0];
        if (!active) return;
        this.broadcast(
          JSON.stringify({ type: "lantern_rekindled", lanternId: parsed.lanternId }),
          [connection.id],
        );
        return;
      }
    }

    this.sql`UPDATE members SET last_seen_at = ${this.clock.now()} WHERE user_id = ${presence.userId}`;
    this.broadcastSnapshot(caravan);
  }

  onClose(connection: Connection): void {
    const presence = this.presence.get(connection.id);
    this.presence.delete(connection.id);
    // A departed socket must not keep a Say Ameen stake in the next tier.
    this.ameenSaid.delete(connection.id);
    if (presence) {
      this.sql`UPDATE members SET last_seen_at = ${this.clock.now()} WHERE user_id = ${presence.userId}`;
    }
    if (this.presence.size === 0) {
      // No one is present to gather around; the collective pause rests until
      // the next lantern is lit.
      this.ameen = createAmeenPacingState();
      this.ameenSaid.clear();
      if (this.ameenCoalesceTimer !== null) {
        clearTimeout(this.ameenCoalesceTimer);
        this.ameenCoalesceTimer = null;
      }
      if (this.teaRippleTimer !== null) {
        clearTimeout(this.teaRippleTimer);
        this.teaRippleTimer = null;
      }
      // Keep the shared alarm for the rolling lantern day and any waiting
      // kettle even while the Caravan is empty, so a later arrival never
      // meets stale warmth.
      this.scheduleNextAlarm();
    }
    const caravan = this.readCaravan();
    if (caravan) this.broadcastSnapshot(caravan);
  }

  /** Prune lanterns older than the rolling day on load, snapshot and writes. */
  private pruneLanterns(now: number): number {
    const expired = this.sql<{ id: string }>`
      SELECT id FROM caravan_lanterns WHERE lit_at <= ${now - LANTERN_ROLLING_TTL_MS}`;
    if (expired.length === 0) return 0;
    this.sql`DELETE FROM caravan_lanterns WHERE lit_at <= ${now - LANTERN_ROLLING_TTL_MS}`;
    return expired.length;
  }

  /** One coalesced live ripple for a burst of Pass Tea & Dates gestures. */
  private scheduleTeaRipple(): void {
    if (this.teaRippleTimer !== null) return;
    this.teaRippleTimer = setTimeout(() => {
      this.teaRippleTimer = null;
      this.broadcast(JSON.stringify({ type: "tea_ripple" }));
    }, TEA_COALESCE_MS);
  }

  /**
   * Warm the Welcome Kettle only for other members who are genuinely away.
   * Online companions already felt the live ripple, the sender never warms
   * their own kettle, and Light Lantern never reaches this method.
   */
  private warmAwayKettles(senderUserId: string, now: number): void {
    const sender = this.findMember(senderUserId);
    if (!sender) return;

    const online = new Set<string>();
    for (const entry of this.presence.values()) online.add(entry.userId);

    const recipients = this.sql<MemberRow>`
      SELECT * FROM members WHERE user_id != ${senderUserId}`;
    for (const recipient of recipients) {
      if (online.has(recipient.user_id)) continue;
      const current = this.readKettleSenders(recipient.user_id);
      const senders = coalesceKettleSender(
        current,
        { userId: sender.user_id, displayName: sender.display_name },
        now,
      );
      this.writeKettleSenders(recipient.user_id, senders, now);
    }
    this.scheduleNextAlarm();
  }

  /** One member's pending warmth, pruned to the current instant. */
  private readWelcomeKettle(recipientUserId: string, now: number) {
    return buildWelcomeKettleState(this.readKettleSenders(recipientUserId), now);
  }

  private readKettleSenders(recipientUserId: string): WelcomeKettleSender[] {
    const row = this.sql<{ senders_json: string; updated_at: number }>`
      SELECT senders_json, updated_at FROM welcome_kettle
       WHERE recipient_user_id = ${recipientUserId}`[0];
    if (!row) return [];
    try {
      return parseStoredKettleSenders(JSON.parse(row.senders_json), row.updated_at);
    } catch {
      return [];
    }
  }

  private writeKettleSenders(
    recipientUserId: string,
    senders: readonly WelcomeKettleSender[],
    now: number,
  ): void {
    if (senders.length === 0) {
      this.sql`DELETE FROM welcome_kettle WHERE recipient_user_id = ${recipientUserId}`;
      return;
    }
    this.sql`
      INSERT INTO welcome_kettle (recipient_user_id, senders_json, updated_at)
      VALUES (${recipientUserId}, ${JSON.stringify(senders)}, ${now})
      ON CONFLICT(recipient_user_id) DO UPDATE SET
        senders_json = excluded.senders_json,
        updated_at = excluded.updated_at`;
  }

  /**
   * Prune every kettle row silently. It returns the recipients whose state
   * actually changed so an online member can receive one calm update.
   */
  private pruneKettles(now: number): string[] {
    const rows = this.sql<{
      recipient_user_id: string;
      senders_json: string;
      updated_at: number;
    }>`SELECT recipient_user_id, senders_json, updated_at FROM welcome_kettle`;

    const changed: string[] = [];
    for (const row of rows) {
      let senders: WelcomeKettleSender[];
      try {
        senders = parseStoredKettleSenders(JSON.parse(row.senders_json), row.updated_at);
      } catch {
        senders = [];
      }
      const fresh = pruneKettleSenders(senders, now);
      if (fresh.length === senders.length && fresh.length > 0) continue;
      changed.push(row.recipient_user_id);
      if (fresh.length === 0) {
        this.sql`DELETE FROM welcome_kettle WHERE recipient_user_id = ${row.recipient_user_id}`;
      } else {
        this.sql`UPDATE welcome_kettle
                    SET senders_json = ${JSON.stringify(fresh)}, updated_at = ${now}
                  WHERE recipient_user_id = ${row.recipient_user_id}`;
      }
    }
    return changed;
  }

  /** Send only each recipient their own updated kettle state. */
  private broadcastKettleUpdates(recipientIds: readonly string[]): void {
    if (recipientIds.length === 0) return;
    const now = this.clock.now();
    const wanted = new Set(recipientIds);
    for (const [connectionId, entry] of this.presence) {
      if (!wanted.has(entry.userId)) continue;
      const connection = this.getConnection(connectionId);
      if (!connection) continue;
      connection.send(
        JSON.stringify({
          type: "welcome_kettle",
          kettle: this.readWelcomeKettle(entry.userId, now),
        }),
      );
    }
  }

  /**
   * Pour this member's own waiting warmth. The row is cleared so a reload finds
   * the kettle calm again; only the pouring member hears the confirmation.
   */
  private pourKettle(connection: Connection, userId: string): void {
    const now = this.clock.now();
    this.sql`DELETE FROM welcome_kettle WHERE recipient_user_id = ${userId}`;
    this.sql`UPDATE members SET last_seen_at = ${now} WHERE user_id = ${userId}`;
    connection.send(
      JSON.stringify({ type: "kettle_poured", kettle: idleWelcomeKettleState() }),
    );
    this.scheduleNextAlarm();
    const caravan = this.readCaravan();
    if (caravan) this.broadcastSnapshot(caravan);
  }

  /**
   * Read every active lantern joined with its member's name and avatar, so a
   * companion inspecting directly in-scene always sees the named lighter.
   */
  private readCaravanLanterns(now: number): CaravanLantern[] {
    this.pruneLanterns(now);
    const rows = this.sql<CaravanLanternRow>`
      SELECT l.id, l.user_id, l.intention_id, l.prayer_window, l.lit_at,
             m.display_name, m.avatar_style_json
      FROM caravan_lanterns l
      JOIN members m ON m.user_id = l.user_id
      ORDER BY l.lit_at ASC
    `;
    const lanterns: CaravanLantern[] = [];
    for (const row of rows) {
      if (!isIntentionId(row.intention_id)) continue;
      lanterns.push({
        id: row.id,
        userId: row.user_id,
        displayName: row.display_name,
        avatarStyle: parseStyleJson(row.avatar_style_json),
        intentionId: row.intention_id,
        prayerWindow: row.prayer_window,
        litAt: row.lit_at,
      });
    }
    return lanterns;
  }

  /** Broadcast the complete named lantern list (and which one just lit). */
  private broadcastLanterns(litLanternId: string | null): void {
    this.broadcast(
      JSON.stringify({
        type: "caravan_lanterns",
        lanterns: this.readCaravanLanterns(this.clock.now()),
        litLanternId,
      }),
    );
  }

  /**
   * One active lantern per member, gently replaced after the fifteen-minute
   * cooldown. It is named by the member's Display Name and never leaves the
   * private Caravan.
   */
  private lightLantern(
    connection: Connection,
    userId: string,
    message: LightLanternMessage,
  ): void {
    const now = this.clock.now();
    this.pruneLanterns(now);

    const member = this.findMember(userId);
    if (!member) return;

    const existing = this.sql<{ lit_at: number }>`
      SELECT lit_at FROM caravan_lanterns WHERE user_id = ${userId}
    `[0];
    if (existing && now - existing.lit_at < LANTERN_COOLDOWN_MS) {
      connection.send(
        JSON.stringify({ type: "lantern_cooldown", message: CARAVAN_COPY.lanternCooldown }),
      );
      return;
    }

    this.sql`DELETE FROM caravan_lanterns WHERE user_id = ${userId}`;
    const lanternId = `caravan-lantern-${crypto.randomUUID()}`;
    const trimmedWindow = message.prayerWindow.trim();
    const prayerWindow = trimmedWindow.length > 0 ? trimmedWindow : message.prayerWindow;
    this.sql`INSERT INTO caravan_lanterns (id, user_id, intention_id, prayer_window, lit_at)
              VALUES (${lanternId}, ${userId}, ${message.intentionId}, ${prayerWindow}, ${now})`;

    this.broadcastLanterns(lanternId);
    this.noteLanternForAmeen(lanternId, message.intentionId);
  }

  /** Pair a newly lit named lantern with the shared collective pause. */
  private noteLanternForAmeen(lanternId: string, intentionId: IntentionId): void {
    const events = enqueueAmeenWindow(this.ameen, { lanternId, intentionId }, this.clock.now());
    this.applyAmeenEvents(events);
  }

  private advanceAmeenTimeline(): void {
    const events = advanceAmeenPacing(this.ameen, this.clock.now());
    this.applyAmeenEvents(events);
  }

  private applyAmeenEvents(events: ReturnType<typeof advanceAmeenPacing>): void {
    for (const event of events) {
      if (event.type === "opened") {
        // A fresh window begins a fresh collective pause with no stored taps.
        this.ameenSaid.clear();
        this.broadcast(JSON.stringify({ type: "ameen_window", window: event.window }));
      } else {
        this.broadcast(JSON.stringify({ type: "ameen_window", window: null }));
      }
    }
    this.scheduleNextAlarm();
  }

  /**
   * Coalesce simultaneous Say Ameen taps into one shared resonance tier. The
   * per-connection set never leaves this method; only warmth travels.
   */
  private sayAmeen(connectionId: string, message: SayAmeenMessage): void {
    const window = this.ameen.window;
    if (!window || window.id !== message.windowId || window.lanternId !== message.lanternId) {
      return;
    }
    if (this.ameenSaid.has(connectionId)) return;
    this.ameenSaid.add(connectionId);
    if (this.ameenCoalesceTimer !== null) return;

    this.ameenCoalesceTimer = setTimeout(() => {
      this.ameenCoalesceTimer = null;
      const active = this.ameen.window;
      if (!active || active.id !== message.windowId) return;
      const resonanceTier = resonanceTierForCount(this.ameenSaid.size);
      if (resonanceTier <= active.resonanceTier) return;
      active.resonanceTier = resonanceTier;
      this.broadcast(
        JSON.stringify({
          type: "ameen_resonance",
          windowId: active.id,
          lanternId: active.lanternId,
          resonanceTier,
        }),
      );
    }, AMEEN_COALESCE_MS);
  }

  /**
   * The single DO alarm wakes for whichever comes first: the next Ameen
   * window/breathing gap, or the earliest named lantern resting at its day's
   * end. Coordinating both here keeps the rack honest without extra timers.
   */
  private scheduleNextAlarm(): void {
    const candidates: number[] = [];
    const ameenAt = nextAmeenWakeAt(this.ameen);
    if (ameenAt !== null) candidates.push(ameenAt);
    const lanternAt = this.nextLanternExpiryAt();
    if (lanternAt !== null) candidates.push(lanternAt);
    const kettleAt = this.nextKettleExpiryAt();
    if (kettleAt !== null) candidates.push(kettleAt);
    if (candidates.length === 0) {
      void this.ctx.storage.deleteAlarm();
      return;
    }
    // Never ask for an alarm in the past; just-expired warmth wakes now.
    void this.ctx.storage.setAlarm(Math.max(this.clock.now(), Math.min(...candidates)));
  }

  /** The instant the oldest active lantern reaches the end of its rolling day. */
  private nextLanternExpiryAt(): number | null {
    const row = this.sql<{ expires_at: number | null }>`
      SELECT MIN(lit_at) + ${LANTERN_ROLLING_TTL_MS} AS expires_at FROM caravan_lanterns`[0];
    return row?.expires_at ?? null;
  }

  /** The first moment any waiting kettle sender reaches its silent day's end. */
  private nextKettleExpiryAt(): number | null {
    const rows = this.sql<{ senders_json: string; updated_at: number }>`
      SELECT senders_json, updated_at FROM welcome_kettle`;
    let earliest: number | null = null;
    for (const row of rows) {
      let senders: WelcomeKettleSender[];
      try {
        senders = parseStoredKettleSenders(JSON.parse(row.senders_json), row.updated_at);
      } catch {
        continue;
      }
      for (const sender of senders) {
        const expiresAt = sender.warmedAt + WELCOME_KETTLE_TTL_MS;
        if (earliest === null || expiresAt < earliest) earliest = expiresAt;
      }
    }
    return earliest;
  }

  private async handleCreate(request: Request): Promise<Response> {
    const body = (await readJson(request)) as CreateBody | null;
    const existing = this.readCaravan();
    if (existing) return jsonResponse({ caravan: this.snapshot(existing) });

    const now = requestNow(body, this.clock);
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

    const fresh = this.ensureInvite(caravan, requestNow(body, this.clock));
    return jsonResponse({ caravan: this.snapshot(fresh) });
  }

  private async handleInvite(request: Request): Promise<Response> {
    const body = (await readJson(request)) as InviteBody | null;
    const caravan = this.readCaravan();
    if (!caravan) return jsonResponse({ status: "expired", caravanName: null });

    const now = requestNow(body, this.clock);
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

    const now = requestNow(body, this.clock);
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
    const now = requestNow(body, this.clock);
    const userId = typeof body?.userId === "string" ? body.userId : "";
    const caravan = this.readCaravan();
    if (!caravan) return jsonResponse({ ok: true, dissolved: true });
    if (!userId) return jsonResponse({ ok: false, error: "invalid_user" }, 400);

    const pending = this.readHandoff(caravan);
    const leaving = this.findMember(userId);
    if (leaving) this.scrubKettleSender(userId, leaving.display_name);
    this.sql`DELETE FROM caravan_lanterns WHERE user_id = ${userId}`;
    this.sql`DELETE FROM welcome_kettle WHERE recipient_user_id = ${userId}`;
    this.sql`DELETE FROM members WHERE user_id = ${userId}`;

    if (this.memberCount() === 0) {
      // The last member left: the Caravan dissolves and its storage is cleared.
      await this.dissolve();
      return jsonResponse({ ok: true, dissolved: true });
    }

    // No ghost lantern remains where a departed member used to travel.
    this.broadcastLanterns(null);

    // A departing Keeper ends any offer still in flight; a departing target
    // also clears the offer because it can no longer be accepted.
    if (caravan.keeper_user_id === userId || pending?.targetUserId === userId) {
      this.sql`UPDATE caravan SET pending_keeper_handoff = NULL WHERE caravan_id = ${caravan.caravan_id}`;
    }

    if (caravan.keeper_user_id === userId) {
      const successor = this.chooseSuccessor(now);
      if (successor) {
        this.sql`UPDATE caravan SET keeper_user_id = ${successor.user_id} WHERE caravan_id = ${caravan.caravan_id}`;
      }
    }

    const fresh = this.readCaravan();
    if (fresh) this.broadcastSnapshot(fresh);

    return jsonResponse({ ok: true, dissolved: false });
  }

  /**
   * Rename the Caravan. Keeper-only; the name is trimmed and must be 1–40
   * characters so the place pill always reads cleanly on a 9:16 screen.
   */
  private async handleRename(request: Request): Promise<Response> {
    const body = (await readJson(request)) as RenameBody | null;
    const gate = this.requireKeeper(body, this.readCaravan());
    if (!gate.ok) return gate.response;
    const { caravan } = gate;

    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const length = [...name].length;
    if (length < 1 || length > CARAVAN_NAME_MAX_LENGTH) {
      return jsonResponse({ ok: false, error: "invalid_name" }, 400);
    }

    this.sql`UPDATE caravan SET name = ${name} WHERE caravan_id = ${caravan.caravan_id}`;
    const fresh = this.readCaravan()!;
    this.broadcastSnapshot(fresh);
    return jsonResponse({ ok: true, caravan: this.snapshot(fresh) });
  }

  /** Mint a fresh seven-day invite link, retiring the old one. Keeper-only. */
  private async handleRotateInvite(request: Request): Promise<Response> {
    const body = (await readJson(request)) as GovernanceBody | null;
    const gate = this.requireKeeper(body, this.readCaravan());
    if (!gate.ok) return gate.response;

    const fresh = this.rotateInvite(gate.caravan, requestNow(body, this.clock));
    this.broadcastSnapshot(fresh);
    return jsonResponse({ ok: true, caravan: this.snapshot(fresh) });
  }

  /** Close the invite link without minting a replacement. Keeper-only. */
  private async handleRevokeInvite(request: Request): Promise<Response> {
    const body = (await readJson(request)) as GovernanceBody | null;
    const gate = this.requireKeeper(body, this.readCaravan());
    if (!gate.ok) return gate.response;

    const fresh = this.revokeInvite(gate.caravan);
    this.broadcastSnapshot(fresh);
    return jsonResponse({ ok: true, caravan: this.snapshot(fresh) });
  }

  /** Offer the Keeper role to another member; a single pending offer exists. */
  private async handleOfferHandoff(request: Request): Promise<Response> {
    const body = (await readJson(request)) as HandoffBody | null;
    const now = requestNow(body, this.clock);
    const gate = this.requireKeeper(body, this.readCaravan());
    if (!gate.ok) return gate.response;
    const { caravan, userId } = gate;
    const targetUserId = typeof body?.targetUserId === "string" ? body.targetUserId : "";
    if (!targetUserId) return jsonResponse({ ok: false, error: "invalid_target" }, 400);
    if (targetUserId === userId) return jsonResponse({ ok: false, error: "invalid_target" }, 400);
    if (!this.findMember(targetUserId)) {
      return jsonResponse({ ok: false, error: "member_not_found" }, 404);
    }

    const handoff: PendingKeeperHandoff = { targetUserId, offeredAt: now };
    this.sql`UPDATE caravan SET pending_keeper_handoff = ${JSON.stringify(handoff)} WHERE caravan_id = ${caravan.caravan_id}`;
    const fresh = this.readCaravan()!;
    this.broadcastSnapshot(fresh);
    return jsonResponse({ ok: true, caravan: this.snapshot(fresh) });
  }

  /** Cancel the single pending Keeper handoff. Keeper-only. */
  private async handleCancelHandoff(request: Request): Promise<Response> {
    const body = (await readJson(request)) as GovernanceBody | null;
    const gate = this.requireKeeper(body, this.readCaravan());
    if (!gate.ok) return gate.response;
    const { caravan } = gate;

    this.sql`UPDATE caravan SET pending_keeper_handoff = NULL WHERE caravan_id = ${caravan.caravan_id}`;
    const fresh = this.readCaravan()!;
    this.broadcastSnapshot(fresh);
    return jsonResponse({ ok: true, caravan: this.snapshot(fresh) });
  }

  /**
   * Accept or decline a pending Keeper handoff. Only the named recipient may
   * answer, and the role transfers only on acceptance.
   */
  private async handleRespondHandoff(request: Request): Promise<Response> {
    const body = (await readJson(request)) as HandoffRespondBody | null;
    const userId = typeof body?.userId === "string" ? body.userId : "";
    const caravan = this.readCaravan();
    if (!caravan) return jsonResponse({ ok: false, error: "caravan_not_found" }, 404);
    if (!userId) return jsonResponse({ ok: false, error: "invalid_user" }, 400);
    if (typeof body?.accept !== "boolean") {
      return jsonResponse({ ok: false, error: "invalid_response" }, 400);
    }

    const pending = this.readHandoff(caravan);
    if (!pending) return jsonResponse({ ok: false, error: "no_pending_handoff" }, 409);
    if (pending.targetUserId !== userId) {
      return jsonResponse({ ok: false, error: "not_handoff_target" }, 403);
    }
    if (!this.findMember(userId)) {
      return jsonResponse({ ok: false, error: "member_not_found" }, 404);
    }

    if (body.accept) {
      this.sql`UPDATE caravan
                  SET keeper_user_id = ${userId}, pending_keeper_handoff = NULL
                WHERE caravan_id = ${caravan.caravan_id}`;
    } else {
      this.sql`UPDATE caravan SET pending_keeper_handoff = NULL WHERE caravan_id = ${caravan.caravan_id}`;
    }

    const fresh = this.readCaravan()!;
    this.broadcastSnapshot(fresh);
    return jsonResponse({ ok: true, caravan: this.snapshot(fresh) });
  }

  /**
   * Gently remove a member: drop their slot, lantern and kettle, rotate the
   * invite link by default, and send them calm zero-guilt departure copy.
   */
  private async handleRemove(request: Request): Promise<Response> {
    const body = (await readJson(request)) as RemoveBody | null;
    const now = requestNow(body, this.clock);
    const gate = this.requireKeeper(body, this.readCaravan());
    if (!gate.ok) return gate.response;
    const { caravan, userId } = gate;
    const targetUserId = typeof body?.targetUserId === "string" ? body.targetUserId : "";
    if (!targetUserId) return jsonResponse({ ok: false, error: "invalid_target" }, 400);
    if (targetUserId === userId) return jsonResponse({ ok: false, error: "invalid_target" }, 400);
    const target = this.findMember(targetUserId);
    if (!target) return jsonResponse({ ok: false, error: "member_not_found" }, 404);

    const pending = this.readHandoff(caravan);
    this.scrubKettleSender(targetUserId, target.display_name);
    this.sql`DELETE FROM caravan_lanterns WHERE user_id = ${targetUserId}`;
    this.sql`DELETE FROM welcome_kettle WHERE recipient_user_id = ${targetUserId}`;
    this.sql`DELETE FROM members WHERE user_id = ${targetUserId}`;

    if (pending?.targetUserId === targetUserId) {
      this.sql`UPDATE caravan SET pending_keeper_handoff = NULL WHERE caravan_id = ${caravan.caravan_id}`;
    }

    let fresh = this.readCaravan()!;
    if (body?.rotateInvite !== false) {
      fresh = this.rotateInvite(fresh, now);
    }

    const notifiedRemoved = this.notifyRemoved(targetUserId, fresh.name);
    if (this.memberCount() === 0) {
      await this.dissolve();
      return jsonResponse({
        ok: true,
        dissolved: true,
        removedUserId: targetUserId,
        caravanName: fresh.name,
        notifiedRemoved,
      });
    }

    // The removed member's lantern leaves with them, with no ghost left on the
    // rack or beside their old companion.
    this.broadcastLanterns(null);
    this.broadcastSnapshot(fresh);
    return jsonResponse({
      ok: true,
      dissolved: false,
      removedUserId: targetUserId,
      caravanName: fresh.name,
      notifiedRemoved,
      caravan: this.snapshot(fresh),
    });
  }

  /**
   * Send one calm departure notice to every live socket of the removed
   * member. Returns whether at least one socket received it, so the Worker
   * only queues the one-shot D1 notice for a member who was away.
   */
  private notifyRemoved(userId: string, caravanName: string): boolean {
    const payload = JSON.stringify({
      type: "caravan_removed",
      caravanName,
      message: caravanDepartureCopy(caravanName),
    });

    let notified = false;
    for (const [connectionId, entry] of [...this.presence]) {
      if (entry.userId !== userId) continue;
      this.presence.delete(connectionId);
      const connection = this.getConnection(connectionId);
      if (!connection) continue;
      try {
        connection.send(payload);
        notified = true;
        connection.close(4006, "removed_from_caravan");
      } catch {
        // The socket already closed; the Worker will queue a D1 notice instead.
      }
    }
    return notified;
  }

  /**
   * The last member left. Clear every Caravan row and the Durable Object's
   * storage, then leave an empty schema ready for any future Caravan.
   */
  private async dissolve(): Promise<void> {
    this.sql`DELETE FROM welcome_kettle`;
    this.sql`DELETE FROM caravan_lanterns`;
    this.sql`DELETE FROM members`;
    this.sql`DELETE FROM caravan`;
    this.presence.clear();
    await this.ctx.storage.deleteAll();
    this.ensureSchema();
  }

  private rotateInvite(caravan: CaravanRow, now: number): CaravanRow {
    const inviteCode = mintInviteCode(caravan.caravan_id);
    const inviteExpiresAt = now + CARAVAN_INVITE_TTL_MS;
    this.sql`UPDATE caravan
                SET invite_code = ${inviteCode}, invite_expires_at = ${inviteExpiresAt}
              WHERE caravan_id = ${caravan.caravan_id}`;
    return { ...caravan, invite_code: inviteCode, invite_expires_at: inviteExpiresAt };
  }

  /** Close the link explicitly; ensureInvite will not silently mint a new one. */
  private revokeInvite(caravan: CaravanRow): CaravanRow {
    this.sql`UPDATE caravan
                SET invite_code = NULL, invite_expires_at = NULL
              WHERE caravan_id = ${caravan.caravan_id}`;
    return { ...caravan, invite_code: null, invite_expires_at: null };
  }

  /**
   * Shared Keeper gate for every governance endpoint. Keeper identity is read
   * from the stored caravan row, never from a client-supplied role claim.
   */
  private requireKeeper(
    body: GovernanceBody | null,
    caravan: CaravanRow | null,
  ):
    | { ok: true; caravan: CaravanRow; userId: string }
    | { ok: false; response: Response } {
    const userId = typeof body?.userId === "string" ? body.userId : "";
    if (!caravan) {
      return { ok: false, response: jsonResponse({ ok: false, error: "caravan_not_found" }, 404) };
    }
    if (!userId) {
      return { ok: false, response: jsonResponse({ ok: false, error: "invalid_user" }, 400) };
    }
    if (caravan.keeper_user_id !== userId) {
      return { ok: false, response: jsonResponse({ ok: false, error: "keeper_only" }, 403) };
    }
    return { ok: true, caravan, userId };
  }

  /**
   * A departing member's Display Name must not linger in anyone's Welcome
   * Kettle hosts list. Rows left with no hosts are dropped with the name.
   */
  private scrubKettleSender(userId: string, displayName: string): void {
    const rows = this.sql<{ recipient_user_id: string; senders_json: string }>`
      SELECT recipient_user_id, senders_json FROM welcome_kettle`;
    for (const row of rows) {
      let senders: unknown;
      try {
        senders = JSON.parse(row.senders_json);
      } catch {
        continue;
      }
      if (!Array.isArray(senders)) continue;
      // Legacy rows stored bare Display Names; new rows store the stable userId.
      const kept = senders.filter((sender) => {
        if (typeof sender === "string") return sender !== displayName;
        if (!isRecord(sender)) return false;
        return typeof sender.userId === "string" && sender.userId.length > 0
          ? sender.userId !== userId
          : sender.displayName !== displayName;
      });
      if (kept.length === senders.length) continue;
      if (kept.length === 0) {
        this.sql`DELETE FROM welcome_kettle WHERE recipient_user_id = ${row.recipient_user_id}`;
      } else {
        // Keep the row's original updated_at so a legacy bare-name entry does
        // not gain extra warmth time merely because another host departed.
        this.sql`UPDATE welcome_kettle SET senders_json = ${JSON.stringify(kept)} WHERE recipient_user_id = ${row.recipient_user_id}`;
      }
    }
  }

  private readHandoff(caravan: CaravanRow): PendingKeeperHandoff | null {
    if (!caravan.pending_keeper_handoff) return null;
    try {
      const parsed: unknown = JSON.parse(caravan.pending_keeper_handoff);
      if (
        isRecord(parsed) &&
        typeof parsed.targetUserId === "string" &&
        typeof parsed.offeredAt === "number"
      ) {
        return { targetUserId: parsed.targetUserId, offeredAt: parsed.offeredAt };
      }
    } catch {
      // A malformed offer is treated as no offer at all.
    }
    return null;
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
    // An explicitly revoked link stays closed until the Keeper asks for a new
    // one; only a naturally expired code is refreshed lazily (#34 behaviour).
    if (caravan.invite_code === null) return caravan;
    if (caravan.invite_expires_at !== null && caravan.invite_expires_at > now) {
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
      pendingKeeperHandoff: this.readHandoff(caravan),
      members,
      lanterns: this.readCaravanLanterns(this.clock.now()),
    };
  }

  private broadcastSnapshot(caravan: CaravanRow, exclude: string[] = []): void {
    this.broadcast(JSON.stringify({ type: "caravan_snapshot", caravan: this.snapshot(caravan) }), exclude);
  }
}
