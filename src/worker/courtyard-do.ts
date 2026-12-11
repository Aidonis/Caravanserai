import { Server, type Connection, type ConnectionContext } from "partyserver";

import {
  advanceAmeenPacing,
  createAmeenPacingState,
  enqueueAmeenWindow,
  nextAmeenWakeAt,
  resonanceTierForCount,
} from "../shared/ameen";
import {
  ambientBotCountForSeed,
  ambientBotsEnabled,
  ambientPulseDelayForSeed,
  hashAmbientSeed,
  yieldedBotCount,
} from "../shared/ambient-bots";
import { generateAvatarStyle } from "../shared/avatar";
import {
  AMEEN_COALESCE_MS,
  AVATAR_STATE_IDS,
  COURTYARD_CAPACITY,
  COURTYARD_FULL_CLOSE_CODE,
  COURTYARD_FULL_CLOSE_REASON,
  DEFAULT_STATION_ID,
  LANTERN_EMBER_FADE_MS,
  MAJLIS_SEATS_PER_CLUSTER,
  PROTOCOL_VERSION,
  TEA_COALESCE_MS,
} from "../shared/constants";
import {
  emptyLanternHooks,
  isLanternHooks,
  isLanternOnWall,
  isStationLanternList,
  type LanternOnWall,
} from "../shared/lanterns";
import {
  parseClientMessage,
  type LanternsMessage,
  type LightLanternMessage,
  type SayAmeenMessage,
} from "../shared/protocol";
import type {
  AvatarState,
  AvatarStyle,
  IntentionId,
  StationLantern,
  VisitorSnapshot,
} from "../shared/types";
import { systemClock, type Clock, type Env } from "./env";
import { isRecord } from "./helpers";
import { jsonResponse } from "./http";

interface CourtyardVisitor {
  connectionId: string;
  stationId: string;
  avatarStyle: AvatarStyle;
  avatarState: AvatarState;
  quietMode: boolean;
  majlisIndex: number;
  seatIndex: number;
  /** Ambient background silhouettes yield their seats to every real visitor. */
  isBot: boolean;
  /** This real connection asked for a clean Courtyard (?bots=0). */
  botsOptOut: boolean;
}

function seatForIndex(seatIndex: number): { majlisIndex: number; seatIndex: number } | null {
  if (seatIndex < 0 || seatIndex >= COURTYARD_CAPACITY) return null;
  return {
    majlisIndex: Math.floor(seatIndex / MAJLIS_SEATS_PER_CLUSTER),
    seatIndex: seatIndex % MAJLIS_SEATS_PER_CLUSTER,
  };
}

function stationIdFromRequest(request: Request): string {
  try {
    const station = new URL(request.url).searchParams.get("station");
    return station && station.length > 0 ? station : DEFAULT_STATION_ID;
  } catch {
    return DEFAULT_STATION_ID;
  }
}

function botsParamFromRequest(request: Request): string | null {
  try {
    return new URL(request.url).searchParams.get("bots");
  } catch {
    return null;
  }
}

/**
 * CourtyardDO is 100% ephemeral by design (Spec #22 §2): zero SQLite writes.
 * It enforces the race-free cap of thirty visitors, seats each one in a
 * discrete open-front Majlis slot, and reports its occupancy back to StationDO
 * so empty Courtyards dissolve from the Station directory. Presence payloads
 * are strictly nameless.
 */
export class CourtyardDO extends Server<Env> {
  private readonly visitors = new Map<string, CourtyardVisitor>();
  private wallHooks: (LanternOnWall | null)[] = emptyLanternHooks();
  private lanternBoard: StationLantern[] = [];
  private lanternQueue: LanternsMessage[] = [];
  private lanternTimer: ReturnType<typeof setTimeout> | null = null;
  private teaRippleTimer: ReturnType<typeof setTimeout> | null = null;
  private clock: Clock = systemClock;
  private ameen = createAmeenPacingState();
  private ameenSaid = new Set<string>();
  private ameenCoalesceTimer: ReturnType<typeof setTimeout> | null = null;
  private ambientSeed = 0;
  private ambientBotTarget = 0;
  private ambientNextPulseAt: number | null = null;
  private ambientPulseCount = 0;
  private botSerial = 0;

  onStart(): void {
    // Explicitly no storage: a Courtyard dissolves with its last visitor.
    this.visitors.clear();
    this.wallHooks = emptyLanternHooks();
    this.lanternBoard = [];
    this.ameen = createAmeenPacingState();
    this.ameenSaid.clear();
    this.ambientSeed = hashAmbientSeed(this.name);
    this.ambientBotTarget = 0;
    this.ambientNextPulseAt = null;
    this.ambientPulseCount = 0;
    this.botSerial = 0;
    if (this.teaRippleTimer !== null) {
      clearTimeout(this.teaRippleTimer);
      this.teaRippleTimer = null;
    }
    if (this.ameenCoalesceTimer !== null) {
      clearTimeout(this.ameenCoalesceTimer);
      this.ameenCoalesceTimer = null;
    }
  }

  /**
   * Edge Clock seam used by the worker test harness. Production always keeps
   * the system clock; injecting time never changes the public protocol.
   */
  setClock(clock: Clock): void {
    this.clock = clock;
  }

  async onAlarm(): Promise<void> {
    const now = this.clock.now();
    this.advanceAmeenTimeline();
    if (
      this.ambientNextPulseAt !== null &&
      now >= this.ambientNextPulseAt &&
      this.botCount() > 0 &&
      this.realVisitorCount() > 0
    ) {
      this.emitAmbientPulse();
      this.ambientPulseCount += 1;
      this.ambientNextPulseAt =
        now + ambientPulseDelayForSeed(this.ambientSeed + this.ambientPulseCount);
    }
    this.scheduleNextAlarm();
  }

  /**
   * Internal-only Station sync. The Station pushes a sibling Courtyard's fresh
   * hook and board state here after a lantern is lit elsewhere; the update is
   * deliberately silent: no chime, no Ameen Window.
   */
  async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/parties/")) {
      return jsonResponse({ ok: false, error: "not_found" }, 404);
    }
    if (url.pathname !== "/sync-lanterns" || request.method !== "POST") {
      return jsonResponse({ ok: true, courtyard: this.name });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: "invalid_sync" }, 400);
    }
    if (
      !isRecord(body) ||
      !isLanternHooks(body.hooks) ||
      !isStationLanternList(body.board)
    ) {
      return jsonResponse({ ok: false, error: "invalid_sync" }, 400);
    }

    this.applyWallHooks(body.hooks);
    this.lanternBoard = body.board;
    this.queueLanternBroadcast({
      type: "lanterns",
      hooks: this.wallHooks,
      litHookIndex: null,
      board: this.lanternBoard,
    });
    return jsonResponse({ ok: true });
  }

  async onConnect(connection: Connection, ctx: ConnectionContext): Promise<void> {
    const stationId = stationIdFromRequest(ctx.request);
    // ?bots=0 is a per-connection preference: it only hides silhouettes from
    // this visitor and never strips them from another concurrent visitor.
    const botsOptOut = botsParamFromRequest(ctx.request) === "0";

    const realCountBefore = this.realVisitorCount();
    if (realCountBefore >= COURTYARD_CAPACITY) {
      this.overflow(connection, stationId);
      return;
    }

    const nextRealCount = realCountBefore + 1;
    // Free enough seats for the newcomer before looking for one. Bots always
    // yield; a real visitor is never pushed into overflow by a silhouette.
    this.reconcileAmbientBots(nextRealCount, {
      incomingWantsBots: !botsOptOut,
      populate: false,
    });

    const seat = this.nextFreeSeat();
    if (!seat) {
      this.overflow(connection, stationId);
      return;
    }

    const visitor: CourtyardVisitor = {
      connectionId: connection.id,
      stationId,
      avatarStyle: generateAvatarStyle(),
      avatarState: "travelling",
      quietMode: false,
      majlisIndex: seat.majlisIndex,
      seatIndex: seat.seatIndex,
      isBot: false,
      botsOptOut,
    };
    this.visitors.set(connection.id, visitor);

    this.reconcileAmbientBots(nextRealCount);
    this.scheduleAmbientPulse();

    // Publish occupancy before welcoming so the Station directory is current
    // by the time the next visitor asks where to sit. Bots never count toward
    // occupancy: only real visitors occupy Station capacity.
    await this.reportOccupancy(stationId);

    // Hydrate the sixteen Station-level wall hooks and the rolling day board
    // before the first frame so a late visitor never sees an empty wall while
    // the Station already glows. The first real arrival on an enabled build
    // also seeds a few warm lanterns for the BuildGood demo; an opted-out
    // arrival stays completely clean.
    const stationLanterns =
      realCountBefore === 0 && !botsOptOut && this.ambientBotsOn()
        ? await this.seedStationLanterns(stationId)
        : await this.fetchStationLanterns(stationId);
    this.applyWallHooks(stationLanterns.hooks);
    this.lanternBoard = stationLanterns.board;

    const welcome = {
      type: "welcome" as const,
      protocol: PROTOCOL_VERSION,
      stationId,
      courtyardId: this.name,
      connectionId: visitor.connectionId,
      majlisIndex: visitor.majlisIndex,
      seatIndex: visitor.seatIndex,
      snapshot: this.snapshotFor(visitor),
      lanterns: this.wallHooks,
      lanternBoard: this.lanternBoard,
      ameenWindow: this.ameen.window,
    };
    connection.send(JSON.stringify(welcome));
    this.advanceAmeenTimeline();

    // Everyone already present learns about the newcomer, silently.
    this.broadcastSnapshot(connection.id);
  }

  onMessage(connection: Connection, message: ArrayBuffer | ArrayBufferView | string): void {
    const text = typeof message === "string" ? message : new TextDecoder().decode(message as ArrayBuffer);
    const parsed = parseClientMessage(text);
    if (!parsed) return;

    const visitor = this.visitors.get(connection.id);
    if (!visitor) return;

    // Every message is a chance to close an expired window or end a gap, so
    // pacing stays correct even if a hibernated alarm was missed.
    this.advanceAmeenTimeline();

    switch (parsed.type) {
      case "identify":
        visitor.avatarStyle = parsed.avatarStyle;
        visitor.avatarState = parsed.avatarState;
        visitor.quietMode = parsed.quietMode;
        this.broadcastSnapshot();
        break;
      case "update_state":
        if (visitor.avatarState !== parsed.avatarState) {
          visitor.avatarState = parsed.avatarState;
          this.broadcastSnapshot();
        }
        break;
      case "update_quiet":
        if (visitor.quietMode !== parsed.quietMode) {
          visitor.quietMode = parsed.quietMode;
          this.broadcastSnapshot();
        }
        break;
      case "update_style":
        if (JSON.stringify(visitor.avatarStyle) !== JSON.stringify(parsed.avatarStyle)) {
          visitor.avatarStyle = parsed.avatarStyle;
          this.broadcastSnapshot();
        }
        break;
      case "pass_tea":
        // Fire-and-forget hospitality: nothing is stored and no sender identity
        // is ever attached. Pulses inside the window collapse into one ripple.
        this.scheduleTeaRipple();
        break;
      case "light_lantern":
        void this.lightLantern(connection, visitor, parsed);
        break;
      case "say_ameen":
        this.sayAmeen(connection.id, parsed);
        break;
      case "rekindle_lantern":
        // A quiet answer to an older lantern: only the shimmer travels to the
        // other present visitors, never a new Ameen Window. The sender already
        // shimmered locally, so it is not echoed back.
        this.broadcast(
          JSON.stringify({ type: "lantern_rekindled", lanternId: parsed.lanternId }),
          [connection.id],
        );
        break;
    }
  }

  async onClose(connection: Connection): Promise<void> {
    const visitor = this.visitors.get(connection.id);
    this.visitors.delete(connection.id);

    if (this.realVisitorCount() === 0) {
      // The last real visitor left: the ambient silhouettes fade out, pending
      // music stops and the empty Courtyard dissolves from StationDO.
      this.ambientBotTarget = 0;
      this.ambientNextPulseAt = null;
      this.clearBots();
      this.ameen = createAmeenPacingState();
      this.ameenSaid.clear();
      void this.ctx.storage.deleteAlarm();
    } else {
      // Recompute from the seed so a Courtyard that becomes sparse again
      // regains its ten-to-fourteen quiet silhouettes.
      this.reconcileAmbientBots(this.realVisitorCount());
      this.scheduleAmbientPulse();
    }

    await this.reportOccupancy(visitor?.stationId ?? DEFAULT_STATION_ID);
    this.broadcastSnapshot();
  }

  /**
   * Keep only hooks still inside their three-hour wall life. The Station prunes
   * on read, but a long-lived Courtyard can hold an older snapshot in memory;
   * clearing here keeps a stale ember from lingering until the next light.
   */
  private applyWallHooks(hooks: (LanternOnWall | null)[]): void {
    const now = this.clock.now();
    this.wallHooks = hooks.map((hook) =>
      hook && now - hook.litAt < LANTERN_EMBER_FADE_MS ? hook : null,
    );
  }

  private async fetchStationLanterns(
    stationId: string,
  ): Promise<{ hooks: (LanternOnWall | null)[]; board: StationLantern[] }> {
    try {
      const stub = this.env.Station.get(this.env.Station.idFromName(stationId));
      const response = await stub.fetch("https://station/lanterns", { method: "GET" });
      if (!response.ok) return { hooks: emptyLanternHooks(), board: [] };
      const body = (await response.json()) as { hooks?: unknown; board?: unknown };
      return {
        hooks: isLanternHooks(body.hooks) ? body.hooks : emptyLanternHooks(),
        board: isStationLanternList(body.board) ? body.board : [],
      };
    } catch {
      return { hooks: emptyLanternHooks(), board: [] };
    }
  }

  /**
   * On the first real arrival of an AMBIENT_BOTS Courtyard, ask the Station to
   * seed four to six warm lanterns across the hooks and the rolling board. The
   * seed is deterministic per Station/Courtyard so the wall stays calm and the
   * same on a warm restart.
   */
  private async seedStationLanterns(
    stationId: string,
  ): Promise<{ hooks: (LanternOnWall | null)[]; board: StationLantern[] }> {
    try {
      const stub = this.env.Station.get(this.env.Station.idFromName(stationId));
      const response = await stub.fetch("https://station/seed-lanterns", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ courtyardId: this.name, seed: this.ambientSeed }),
      });
      if (!response.ok) return this.fetchStationLanterns(stationId);
      const body = (await response.json()) as { hooks?: unknown; board?: unknown };
      return {
        hooks: isLanternHooks(body.hooks) ? body.hooks : emptyLanternHooks(),
        board: isStationLanternList(body.board) ? body.board : [],
      };
    } catch {
      return this.fetchStationLanterns(stationId);
    }
  }

  private realVisitorCount(): number {
    let count = 0;
    for (const visitor of this.visitors.values()) {
      if (!visitor.isBot) count += 1;
    }
    return count;
  }

  private botCount(): number {
    let count = 0;
    for (const visitor of this.visitors.values()) {
      if (visitor.isBot) count += 1;
    }
    return count;
  }

  /** The single source of truth for whether this deploy shows silhouettes. */
  private ambientBotsOn(): boolean {
    return ambientBotsEnabled(this.env.AMBIENT_BOTS, null);
  }

  /** True only when a real visitor is present and none of them want bots. */
  private allRealVisitorsOptedOut(): boolean {
    let anyReal = false;
    for (const visitor of this.visitors.values()) {
      if (visitor.isBot) continue;
      anyReal = true;
      if (!visitor.botsOptOut) return false;
    }
    return anyReal;
  }

  /**
   * The sparse target always starts from the Courtyard seed, never from a
   * previously yielded value, so the population recovers as visitors leave.
   */
  private desiredBotCount(realCount: number, incomingWantsBots: boolean): number {
    if (!this.ambientBotsOn() || realCount <= 0) return 0;
    if (!incomingWantsBots && this.allRealVisitorsOptedOut()) return 0;
    return yieldedBotCount(ambientBotCountForSeed(this.ambientSeed), realCount);
  }

  /**
   * Reconcile the ambient population to the real headcount: remove surplus
   * silhouettes so a newcomer can always sit, then (optionally) refill the
   * Courtyard toward its ten-to-fourteen sparse target.
   */
  private reconcileAmbientBots(
    realCount: number,
    options: { incomingWantsBots?: boolean; populate?: boolean } = {},
  ): void {
    this.ambientBotTarget = this.desiredBotCount(
      realCount,
      options.incomingWantsBots ?? false,
    );
    while (this.botCount() > this.ambientBotTarget) this.removeOneBot();
    if (options.populate !== false && this.botCount() < this.ambientBotTarget) {
      this.populateBots(this.ambientBotTarget - this.botCount());
    }
  }

  private populateBots(count: number): void {
    const available = this.freeSeats();
    if (available.length === 0) return;

    // One silhouette in each Majlis first, so the Courtyard reads as a warm
    // gathering rather than a single crowded cluster.
    const chosen: { majlisIndex: number; seatIndex: number }[] = [];
    const byCluster = new Map<number, { majlisIndex: number; seatIndex: number }[]>();
    for (const seat of available) {
      const list = byCluster.get(seat.majlisIndex) ?? [];
      list.push(seat);
      byCluster.set(seat.majlisIndex, list);
    }
    for (const cluster of [...byCluster.keys()].sort((left, right) => left - right)) {
      const seats = byCluster.get(cluster)!;
      const picked = seats[(this.botSerial + cluster) % seats.length]!;
      chosen.push(picked);
      if (chosen.length >= count) break;
    }

    const remaining = available.filter(
      (seat) =>
        !chosen.some(
          (picked) => picked.majlisIndex === seat.majlisIndex && picked.seatIndex === seat.seatIndex,
        ),
    );
    for (const seat of remaining) {
      if (chosen.length >= count) break;
      chosen.push(seat);
    }

    for (const seat of chosen) {
      const serial = this.botSerial++;
      // Opaque, indistinguishable from a real presence handle: the wire never
      // learns that a silhouette is background.
      const connectionId = crypto.randomUUID();
      this.visitors.set(connectionId, {
        connectionId,
        stationId: DEFAULT_STATION_ID,
        avatarStyle: generateAvatarStyle(),
        avatarState: AVATAR_STATE_IDS[serial % AVATAR_STATE_IDS.length]!,
        quietMode: false,
        majlisIndex: seat.majlisIndex,
        seatIndex: seat.seatIndex,
        isBot: true,
        botsOptOut: false,
      });
    }
  }

  private removeOneBot(): void {
    let highest: CourtyardVisitor | null = null;
    for (const visitor of this.visitors.values()) {
      if (!visitor.isBot) continue;
      if (
        highest === null ||
        visitor.majlisIndex * MAJLIS_SEATS_PER_CLUSTER + visitor.seatIndex >
          highest.majlisIndex * MAJLIS_SEATS_PER_CLUSTER + highest.seatIndex
      ) {
        highest = visitor;
      }
    }
    if (highest) this.visitors.delete(highest.connectionId);
  }

  private clearBots(): void {
    for (const [connectionId, visitor] of [...this.visitors]) {
      if (visitor.isBot) this.visitors.delete(connectionId);
    }
  }

  private freeSeats(): { majlisIndex: number; seatIndex: number }[] {
    const taken = this.takenSeats();
    const seats: { majlisIndex: number; seatIndex: number }[] = [];
    for (let index = 0; index < COURTYARD_CAPACITY; index++) {
      const seat = seatForIndex(index);
      if (seat && !taken.has(`${seat.majlisIndex}:${seat.seatIndex}`)) seats.push(seat);
    }
    return seats;
  }

  /** One seat scan shared by the free-seat list and the next-seat lookup. */
  private takenSeats(): Set<string> {
    const taken = new Set<string>();
    for (const visitor of this.visitors.values()) {
      taken.add(`${visitor.majlisIndex}:${visitor.seatIndex}`);
    }
    return taken;
  }

  private overflow(connection: Connection, stationId: string): void {
    // Structured overflow signal first, then the close code the client watches
    // for so it can re-route through StationDO.
    connection.send(
      JSON.stringify({
        type: "overflow" as const,
        stationId,
        courtyardId: this.name,
      }),
    );
    connection.close(COURTYARD_FULL_CLOSE_CODE, COURTYARD_FULL_CLOSE_REASON);
  }

  private scheduleAmbientPulse(): void {
    if (!this.ambientBotsOn() || this.botCount() === 0 || this.realVisitorCount() === 0) {
      this.ambientNextPulseAt = null;
      this.scheduleNextAlarm();
      return;
    }
    if (this.ambientNextPulseAt === null) {
      this.ambientNextPulseAt =
        this.clock.now() +
        ambientPulseDelayForSeed(this.ambientSeed + this.ambientPulseCount);
    }
    this.scheduleNextAlarm();
  }

  private emitAmbientPulse(): void {
    // Alternate calm hospitality and a collective pause; both carry zero
    // identity and never reveal that a background silhouette triggered them.
    if (this.ambientPulseCount % 2 === 0) {
      this.broadcast(JSON.stringify({ type: "tea_ripple" }));
      return;
    }

    // Only a real lit hook can open an Ameen Window. When the wall has gone
    // dark there is nothing to gather around, so the pulse stays silent rather
    // than inventing a lantern that does not exist.
    const lit = this.wallHooks.filter((lantern): lantern is LanternOnWall => lantern !== null);
    if (lit.length === 0) return;
    const lantern = lit[this.ambientPulseCount % lit.length]!;
    this.noteLanternForAmeen(lantern.id, lantern.intentionId);
  }

  /**
   * StationDO owns the cooldown and hook allocation. A successful light updates
   * this Courtyard's wall immediately; bursts are broadcast one-by-one so the
   * ember arrivals never clump into a single flash.
   */
  private async lightLantern(
    connection: Connection,
    visitor: CourtyardVisitor,
    message: LightLanternMessage,
  ): Promise<void> {
    try {
      const stub = this.env.Station.get(this.env.Station.idFromName(visitor.stationId));
      const response = await stub.fetch("https://station/lanterns", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          intentionId: message.intentionId,
          avatarStyle: message.avatarStyle,
          prayerWindow: message.prayerWindow,
          anonToken: message.anonToken,
          courtyardId: this.name,
          ...(message.hookIndex === undefined ? {} : { hookIndex: message.hookIndex }),
        }),
      });
      if (!response.ok) return;

      const result = (await response.json()) as {
        ok?: boolean;
        message?: string;
        hooks?: unknown;
        board?: unknown;
        lantern?: unknown;
      };

      if (result.ok !== true) {
        if (typeof result.message === "string") {
          connection.send(JSON.stringify({ type: "lantern_cooldown", message: result.message }));
        }
        return;
      }

      if (!isLanternHooks(result.hooks)) return;
      this.applyWallHooks(result.hooks);
      this.lanternBoard = isStationLanternList(result.board) ? result.board : this.lanternBoard;
      const lantern = isLanternOnWall(result.lantern) ? result.lantern : null;
      const litHookIndex = lantern ? lantern.hookIndex : null;
      this.queueLanternBroadcast({
        type: "lanterns",
        hooks: this.wallHooks,
        litHookIndex,
        board: this.lanternBoard,
      });
      if (lantern) this.noteLanternForAmeen(lantern.id, lantern.intentionId);
    } catch {
      // A calm Station remains usable if the lantern wall is unreachable.
    }
  }

  private queueLanternBroadcast(message: LanternsMessage): void {
    this.lanternQueue.push(message);
    if (this.lanternTimer !== null) return;

    const flush = (): void => {
      const next = this.lanternQueue.shift();
      if (!next) {
        this.lanternTimer = null;
        return;
      }
      this.broadcast(JSON.stringify(next));
      this.lanternTimer = setTimeout(flush, 160);
    };
    flush();
  }

  private scheduleTeaRipple(): void {
    if (this.teaRippleTimer !== null) return;
    this.teaRippleTimer = setTimeout(() => {
      this.teaRippleTimer = null;
      this.broadcast(JSON.stringify({ type: "tea_ripple" }));
    }, TEA_COALESCE_MS);
  }

  /** Pair a newly lit lantern with the collective Ameen pacing queue. */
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
        // A fresh window begins a fresh collective pause with no stored tappers.
        this.ameenSaid.clear();
        this.broadcast(JSON.stringify({ type: "ameen_window", window: event.window }));
      } else {
        this.broadcast(JSON.stringify({ type: "ameen_window", window: null }));
      }
    }
    this.scheduleNextAlarm();
  }

  /**
   * Coalesce simultaneous Say Ameen taps inside ~120 ms into one shared
   * resonance broadcast. Only the collective tier ever leaves this method.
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
   * One Courtyard alarm serves both the Ameen pacing queue and the calm ambient
   * pulse, so a hibernated Courtyard still wakes gently for either.
   */
  private scheduleNextAlarm(): void {
    const candidates: number[] = [];
    const ameenAt = nextAmeenWakeAt(this.ameen);
    if (ameenAt !== null) candidates.push(ameenAt);
    if (
      this.ambientNextPulseAt !== null &&
      this.botCount() > 0 &&
      this.realVisitorCount() > 0
    ) {
      candidates.push(this.ambientNextPulseAt);
    }
    if (candidates.length === 0) {
      void this.ctx.storage.deleteAlarm();
      return;
    }
    void this.ctx.storage.setAlarm(Math.min(...candidates));
  }

  private async reportOccupancy(stationId: string): Promise<void> {
    try {
      const stub = this.env.Station.get(this.env.Station.idFromName(stationId));
      await stub.fetch("https://station/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          courtyardId: this.name,
          occupancy: this.realVisitorCount(),
          capacity: COURTYARD_CAPACITY,
        }),
      });
    } catch {
      // The Courtyard stays available even if the directory is unreachable.
    }
  }

  private nextFreeSeat(): { majlisIndex: number; seatIndex: number } | null {
    return this.freeSeats()[0] ?? null;
  }

  /**
   * Project the internal visitor map onto the nameless wire shape. `isBot`
   * and every other internal flag stay private; a bot is only ever a normal
   * VisitorSnapshot with an opaque UUID handle.
   */
  private snapshot(includeBots = true): VisitorSnapshot[] {
    const views: VisitorSnapshot[] = [];
    for (const visitor of this.visitors.values()) {
      if (visitor.isBot && !includeBots) continue;
      views.push({
        connectionId: visitor.connectionId,
        avatarStyle: visitor.avatarStyle,
        avatarState: visitor.avatarState,
        majlisIndex: visitor.majlisIndex,
        seatIndex: visitor.seatIndex,
        quietMode: visitor.quietMode,
      });
    }
    return views;
  }

  /** The welcome view for one visitor; ?bots=0 sees real company only. */
  private snapshotFor(visitor: CourtyardVisitor): VisitorSnapshot[] {
    return this.snapshot(!visitor.botsOptOut);
  }

  /**
   * Presence is per-connection: an opted-out visitor never receives
   * silhouettes, while every other visitor keeps the full, warm Courtyard.
   */
  private broadcastSnapshot(excludeId?: string): void {
    const full = this.snapshot();
    const realOnly = this.snapshot(false);
    for (const connection of this.getConnections()) {
      if (connection.id === excludeId) continue;
      const viewer = this.visitors.get(connection.id);
      const snapshot = viewer?.botsOptOut ? realOnly : full;
      connection.send(JSON.stringify({ type: "snapshot", snapshot }));
    }
  }
}
