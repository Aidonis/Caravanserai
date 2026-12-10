import { PartySocket } from "partysocket";

import { COURTYARD_WS_PARTY } from "../../shared/constants";
import { parseServerMessage, type ClientMessage, type IdentifyMessage, type ServerMessage } from "../../shared/protocol";

export type CourtyardConnectionState = "connecting" | "open" | "closed";

export interface CourtyardConnection {
  send(message: ClientMessage): void;
  close(): void;
}

export interface ConnectCourtyardOptions {
  courtyardId: string;
  identify: IdentifyMessage;
  onMessage(message: ServerMessage): void;
  onState(state: CourtyardConnectionState): void;
}

/** One socket, one Courtyard: partysocket reconnects quietly on its own. */
export function connectCourtyard(options: ConnectCourtyardOptions): CourtyardConnection {
  const socket = new PartySocket({
    host: window.location.host,
    party: COURTYARD_WS_PARTY,
    room: options.courtyardId,
  });

  socket.addEventListener("open", () => {
    options.onState("open");
    socket.send(JSON.stringify(options.identify));
  });

  socket.addEventListener("message", (event) => {
    const message = parseServerMessage(String(event.data));
    if (message) options.onMessage(message);
  });

  socket.addEventListener("close", () => options.onState("closed"));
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