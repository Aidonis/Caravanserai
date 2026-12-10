import { Server, type Connection } from "partyserver";

import { generateAvatarStyle } from "../shared/avatar";
import {
  COURTYARD_MAJLIS_COUNT,
  COURTYARD_WS_PARTY,
  DEFAULT_STATION_ID,
  MAJLIS_SEATS_PER_CLUSTER,
} from "../shared/constants";
import { parseClientMessage } from "../shared/protocol";
import type { AvatarState, AvatarStyle, VisitorSnapshot } from "../shared/types";
import type { Env } from "./env";

interface CourtyardVisitor {
  presenceId: string;
  avatarStyle: AvatarStyle;
  avatarState: AvatarState;
  quietMode: boolean;
  majlisIndex: number;
  seatIndex: number;
}

function seatForIndex(seatIndex: number): { majlisIndex: number; seatIndex: number } | null {
  if (seatIndex < 0 || seatIndex >= COURTYARD_MAJLIS_COUNT * MAJLIS_SEATS_PER_CLUSTER) return null;
  return {
    majlisIndex: Math.floor(seatIndex / MAJLIS_SEATS_PER_CLUSTER),
    seatIndex: seatIndex % MAJLIS_SEATS_PER_CLUSTER,
  };
}

/**
 * CourtyardDO is 100% ephemeral by design (Spec #22 §2): zero SQLite writes.
 * Ticket #23 fills seat 0 of Majlis 0 first and broadcasts anonymous silhouettes
 * only — never a displayName, userId, email or session token.
 */
export class CourtyardDO extends Server<Env> {
  private readonly visitors = new Map<string, CourtyardVisitor>();

  onStart(): void {
    // Explicitly no storage: a Courtyard dissolves with its last visitor.
    this.visitors.clear();
  }

  onConnect(connection: Connection): void {
    const seat = this.nextFreeSeat();
    if (!seat) {
      connection.close(4001, "Courtyard is full");
      return;
    }

    const visitor: CourtyardVisitor = {
      presenceId: crypto.randomUUID(),
      avatarStyle: generateAvatarStyle(),
      avatarState: "travelling",
      quietMode: false,
      majlisIndex: seat.majlisIndex,
      seatIndex: seat.seatIndex,
    };
    this.visitors.set(connection.id, visitor);

    const welcome = {
      type: "welcome" as const,
      protocol: 1 as const,
      stationId: DEFAULT_STATION_ID,
      courtyardId: this.name,
      presenceId: visitor.presenceId,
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
        visitor.avatarState = parsed.avatarState;
        this.broadcastSnapshot();
        break;
      case "pass_tea":
        this.broadcast(JSON.stringify({ type: "tea_shared", presenceId: visitor.presenceId }));
        break;
    }
  }

  onClose(connection: Connection): void {
    this.visitors.delete(connection.id);
    this.broadcastSnapshot();
  }

  private nextFreeSeat(): { majlisIndex: number; seatIndex: number } | null {
    const taken = new Set<string>();
    for (const visitor of this.visitors.values()) {
      taken.add(`${visitor.majlisIndex}:${visitor.seatIndex}`);
    }
    for (let index = 0; index < COURTYARD_MAJLIS_COUNT * MAJLIS_SEATS_PER_CLUSTER; index++) {
      const seat = seatForIndex(index);
      if (seat && !taken.has(`${seat.majlisIndex}:${seat.seatIndex}`)) return seat;
    }
    return null;
  }

  private snapshot(): VisitorSnapshot[] {
    return [...this.visitors.values()].map((visitor) => ({
      presenceId: visitor.presenceId,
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

/** The local walking-skeleton Courtyard room name (station-wide for now). */
export const COURTYARD_PARTY = COURTYARD_WS_PARTY;