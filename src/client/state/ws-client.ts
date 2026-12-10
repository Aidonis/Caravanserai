import { PartySocket } from "partysocket";

import { COURTYARD_FULL_CLOSE_CODE, COURTYARD_WS_PARTY } from "../../shared/constants";
import { parseServerMessage, type ClientMessage, type IdentifyMessage, type ServerMessage } from "../../shared/protocol";

export type CourtyardConnectionState = "connecting" | "open" | "closed";

export interface CourtyardConnection {
  send(message: ClientMessage): void;
  close(): void;
}

export interface ConnectCourtyardOptions {
  courtyardId: string;
  stationId: string;
  identify: IdentifyMessage;
  onMessage(message: ServerMessage): void;
  onState(state: CourtyardConnectionState): void;
  /** The Courtyard was full; ask the Station for another one. */
  onOverflow(): void;
}

/** One socket, one Courtyard: partysocket reconnects quietly on its own. */
export function connectCourtyard(options: ConnectCourtyardOptions): CourtyardConnection {
  const socket = new PartySocket({
    host: window.location.host,
    party: COURTYARD_WS_PARTY,
    room: options.courtyardId,
    query: { station: options.stationId },
    // A full Courtyard must not be retried; the Station will route elsewhere.
    shouldReconnectOnClose: (event) => event.code !== COURTYARD_FULL_CLOSE_CODE,
  });

  let handledOverflow = false;
  const handleOverflow = () => {
    if (handledOverflow) return;
    handledOverflow = true;
    socket.close(COURTYARD_FULL_CLOSE_CODE, "courtyard_full");
    options.onOverflow();
  };

  socket.addEventListener("open", () => {
    options.onState("open");
    socket.send(JSON.stringify(options.identify));
  });

  socket.addEventListener("message", (event) => {
    const message = parseServerMessage(String(event.data));
    if (!message) return;
    if (message.type === "overflow") {
      handleOverflow();
      return;
    }
    options.onMessage(message);
  });

  socket.addEventListener("close", (event) => {
    if (event.code === COURTYARD_FULL_CLOSE_CODE) {
      handleOverflow();
      return;
    }
    options.onState("closed");
  });
  socket.addEventListener("error", () => options.onState("closed"));

  return {
    send(message: ClientMessage) {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
    close() {
      socket.close();
    },
  };
}
