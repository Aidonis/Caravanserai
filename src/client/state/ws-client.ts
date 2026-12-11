import { PartySocket } from "partysocket";

import {
  CARAVAN_REMOVED_CLOSE_CODE,
  CARAVAN_WS_PARTY,
  COURTYARD_FULL_CLOSE_CODE,
  COURTYARD_WS_PARTY,
} from "../../shared/constants";
import {
  parseCaravanServerMessage,
  parseServerMessage,
  type CaravanServerMessage,
  type ClientMessage,
  type IdentifyMessage,
  type ServerMessage,
} from "../../shared/protocol";

export type WsMode = "courtyard" | "caravan";
export type WsConnectionState = "connecting" | "open" | "closed";

export interface ConnectCourtyardOptions {
  courtyardId: string;
  stationId: string;
  /** Resolved AMBIENT_BOTS for this session: "0" opts out entirely. */
  bots?: "0" | "1";
  identify: IdentifyMessage;
  onMessage(message: ServerMessage): void;
  onState(state: WsConnectionState): void;
  /** The Courtyard was full; ask the Station for another one. */
  onOverflow(): void;
}

export interface ConnectCaravanOptions {
  caravanId: string;
  identify: IdentifyMessage;
  onMessage(message: CaravanServerMessage): void;
  onState(state: WsConnectionState): void;
  /** The Caravan refused this socket (signed out, dissolved, or not a member). */
  onRefused?(): void;
}

export interface WsClient {
  connectCourtyard(options: ConnectCourtyardOptions): void;
  connectCaravan(options: ConnectCaravanOptions): void;
  send(message: ClientMessage): void;
  close(): void;
  mode(): WsMode | null;
  /** At most one socket is ever held; this is 0 or 1 by construction. */
  connectionCount(): number;
}

const CARAVAN_CLOSED_CODES = new Set([4001, 4003, 4004, 4005, CARAVAN_REMOVED_CLOSE_CODE]);

/**
 * Owns the single active WebSocket. Switching between the Station Courtyard
 * and a Caravan closes the outgoing Durable Object socket before opening the
 * incoming one, so two rooms never overlap and the Avatar State / Quiet Mode
 * identify payload carries across untouched.
 */
export function createWsClient(): WsClient {
  let socket: PartySocket | null = null;
  let pending: PartySocket | null = null;
  let activeMode: WsMode | null = null;
  let generation = 0;

  const closeCurrent = (): void => {
    // Keep the underlying handle so close() can stop a socket that is waiting
    // to reconnect even though it no longer counts as live.
    const current = pending ?? socket;
    socket = null;
    pending = null;
    activeMode = null;
    if (current) {
      try {
        current.close();
      } catch {
        // Already closing; nothing to do.
      }
    }
  };

  return {
    connectCourtyard(options) {
      closeCurrent();
      const id = ++generation;
      activeMode = "courtyard";

      const next = new PartySocket({
        host: window.location.host,
        party: COURTYARD_WS_PARTY,
        room: options.courtyardId,
        query: {
          station: options.stationId,
          ...(options.bots === undefined ? {} : { bots: options.bots }),
        },
        shouldReconnectOnClose: (event) => event.code !== COURTYARD_FULL_CLOSE_CODE,
      });
      socket = next;
      pending = next;

      let handledOverflow = false;
      const handleOverflow = (): void => {
        if (handledOverflow || id !== generation) return;
        handledOverflow = true;
        next.close(COURTYARD_FULL_CLOSE_CODE, "courtyard_full");
        options.onOverflow();
      };

      next.addEventListener("open", () => {
        if (id !== generation) return;
        socket = next;
        activeMode = "courtyard";
        options.onState("open");
        next.send(JSON.stringify(options.identify));
      });
      next.addEventListener("message", (event) => {
        if (id !== generation) return;
        const message = parseServerMessage(String(event.data));
        if (!message) return;
        if (message.type === "overflow") {
          handleOverflow();
          return;
        }
        options.onMessage(message);
      });
      next.addEventListener("close", (event) => {
        if (id !== generation) return;
        socket = null;
        activeMode = null;
        if (event.code === COURTYARD_FULL_CLOSE_CODE) {
          handleOverflow();
          return;
        }
        options.onState("closed");
      });
      next.addEventListener("error", () => {
        if (id !== generation) return;
        socket = null;
        activeMode = null;
        options.onState("closed");
      });
    },

    connectCaravan(options) {
      closeCurrent();
      const id = ++generation;
      activeMode = "caravan";

      const next = new PartySocket({
        host: window.location.host,
        party: CARAVAN_WS_PARTY,
        room: options.caravanId,
        shouldReconnectOnClose: (event) => !CARAVAN_CLOSED_CODES.has(event.code),
      });
      socket = next;
      pending = next;

      next.addEventListener("open", () => {
        if (id !== generation) return;
        socket = next;
        activeMode = "caravan";
        options.onState("open");
        next.send(JSON.stringify(options.identify));
      });
      next.addEventListener("message", (event) => {
        if (id !== generation) return;
        const message = parseCaravanServerMessage(String(event.data));
        if (!message) return;
        options.onMessage(message);
      });
      next.addEventListener("close", (event) => {
        if (id !== generation) return;
        socket = null;
        activeMode = null;
        options.onState("closed");
        if (CARAVAN_CLOSED_CODES.has(event.code)) options.onRefused?.();
      });
      next.addEventListener("error", () => {
        if (id !== generation) return;
        socket = null;
        activeMode = null;
        options.onState("closed");
      });
    },

    send(message) {
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
      }
    },

    close() {
      generation += 1;
      closeCurrent();
    },

    mode() {
      return activeMode;
    },

    connectionCount() {
      return socket === null ? 0 : 1;
    },
  };
}
