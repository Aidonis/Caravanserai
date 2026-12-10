import { Server, type Connection, type ConnectionContext } from "partyserver";

import {
  advanceAmeenPacing,
  createAmeenPacingState,
  enqueueAmeenWindow,
  nextAmeenWakeAt,
  resonanceTierForCount,
} from "../shared/ameen";
import { generateAvatarStyle } from "../shared/avatar";
import {
  AMEEN_COALESCE_MS,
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

  onStart(): void {
    // Explicitly no storage: a Courtyard dissolves with its last visitor.
    this.visitors.clear();
    this.wallHooks = emptyLanternHooks();
    this.lanternBoard = [];
    this.ameen = createAmeenPacingState();
    this.ameenSaid.clear();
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
    this.advanceAmeenTimeline();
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

    const seat = this.nextFreeSeat();
    if (!seat || this.visitors.size >= COURTYARD_CAPACITY) {
      // Structured overflow signal first, then the close code the client
      // watches for so it can re-route through StationDO.
      connection.send(
        JSON.stringify({
          type: "overflow" as const,
          stationId,
          courtyardId: this.name,
        }),
      );
      connection.close(COURTYARD_FULL_CLOSE_CODE, COURTYARD_FULL_CLOSE_REASON);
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
    };
    this.visitors.set(connection.id, visitor);

    // Publish occupancy before welcoming so the Station directory is current
    // by the time the next visitor asks where to sit.
    await this.reportOccupancy(stationId);

    // Hydrate the sixteen Station-level wall hooks and the rolling day board
    // before the first frame so a late visitor never sees an empty wall while
    // the Station already glows.
    const stationLanterns = await this.fetchStationLanterns(stationId);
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
      snapshot: this.snapshot(),
      lanterns: this.wallHooks,
      lanternBoard: this.lanternBoard,
      ameenWindow: this.ameen.window,
    };
    connection.send(JSON.stringify(welcome));
    this.advanceAmeenTimeline();

    // Everyone already present learns about the newcomer, silently.
    this.broadcast(JSON.stringify({ type: "snapshot", snapshot: this.snapshot() }), [connection.id]);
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
    this.scheduleAmeenWake();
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

  private scheduleAmeenWake(): void {
    const at = nextAmeenWakeAt(this.ameen);
    if (at === null) {
      void this.ctx.storage.deleteAlarm();
      return;
    }
    void this.ctx.storage.setAlarm(at);
  }

  private async reportOccupancy(stationId: string): Promise<void> {
    try {
      const stub = this.env.Station.get(this.env.Station.idFromName(stationId));
      await stub.fetch("https://station/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          courtyardId: this.name,
          occupancy: this.visitors.size,
          capacity: COURTYARD_CAPACITY,
        }),
      });
    } catch {
      // The Courtyard stays available even if the directory is unreachable.
    }
  }

  private nextFreeSeat(): { majlisIndex: number; seatIndex: number } | null {
    const taken = new Set<string>();
    for (const visitor of this.visitors.values()) {
      taken.add(`${visitor.majlisIndex}:${visitor.seatIndex}`);
    }
    for (let index = 0; index < COURTYARD_CAPACITY; index++) {
      const seat = seatForIndex(index);
      if (seat && !taken.has(`${seat.majlisIndex}:${seat.seatIndex}`)) return seat;
    }
    return null;
  }

  private snapshot(): VisitorSnapshot[] {
    return [...this.visitors.values()].map((visitor) => ({
      connectionId: visitor.connectionId,
      avatarStyle: visitor.avatarStyle,
      avatarState: visitor.avatarState,
      majlisIndex: visitor.majlisIndex,
      seatIndex: visitor.seatIndex,
      quietMode: visitor.quietMode,
    }));
  }

  private broadcastSnapshot(): void {
    this.broadcast(JSON.stringify({ type: "snapshot", snapshot: this.snapshot() }));
  }
}
