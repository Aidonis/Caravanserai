import { Server, type Connection, type ConnectionContext } from "partyserver";

import { generateAvatarStyle } from "../shared/avatar";
import {
  COURTYARD_CAPACITY,
  COURTYARD_FULL_CLOSE_CODE,
  COURTYARD_FULL_CLOSE_REASON,
  COURTYARD_WS_PARTY,
  DEFAULT_STATION_ID,
  MAJLIS_SEATS_PER_CLUSTER,
  PROTOCOL_VERSION,
  TEA_COALESCE_MS,
} from "../shared/constants";
import { parseClientMessage } from "../shared/protocol";
import type { AvatarState, AvatarStyle, VisitorSnapshot } from "../shared/types";
import type { Env } from "./env";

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
  private teaRippleTimer: ReturnType<typeof setTimeout> | null = null;

  onStart(): void {
    // Explicitly no storage: a Courtyard dissolves with its last visitor.
    this.visitors.clear();
    if (this.teaRippleTimer !== null) {
      clearTimeout(this.teaRippleTimer);
      this.teaRippleTimer = null;
    }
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

    const welcome = {
      type: "welcome" as const,
      protocol: PROTOCOL_VERSION,
      stationId,
      courtyardId: this.name,
      connectionId: visitor.connectionId,
      majlisIndex: visitor.majlisIndex,
      seatIndex: visitor.seatIndex,
      snapshot: this.snapshot(),
    };
    connection.send(JSON.stringify(welcome));

    // Everyone already present learns about the newcomer, silently.
    this.broadcast(JSON.stringify({ type: "snapshot", snapshot: this.snapshot() }), [connection.id]);
  }

  onMessage(connection: Connection, message: ArrayBuffer | ArrayBufferView | string): void {
    const text = typeof message === "string" ? message : new TextDecoder().decode(message as ArrayBuffer);
    const parsed = parseClientMessage(text);
    if (!parsed) return;

    const visitor = this.visitors.get(connection.id);
    if (!visitor) return;

    switch (parsed.type) {
      case "identify":
        visitor.avatarStyle = parsed.avatarStyle;
        visitor.avatarState = parsed.avatarState;
        visitor.quietMode = parsed.quietMode;
        this.broadcastSnapshot();
        break;
      case "set_state":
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
    }
  }

  async onClose(connection: Connection): Promise<void> {
    const visitor = this.visitors.get(connection.id);
    this.visitors.delete(connection.id);
    await this.reportOccupancy(visitor?.stationId ?? DEFAULT_STATION_ID);
    this.broadcastSnapshot();
  }

  private scheduleTeaRipple(): void {
    if (this.teaRippleTimer !== null) return;
    this.teaRippleTimer = setTimeout(() => {
      this.teaRippleTimer = null;
      this.broadcast(JSON.stringify({ type: "tea_ripple" }));
    }, TEA_COALESCE_MS);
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

/** The local Courtyard party namespace. */
export const COURTYARD_PARTY = COURTYARD_WS_PARTY;
