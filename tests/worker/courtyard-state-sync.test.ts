/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import type { ServerMessage, WelcomeMessage } from "../../src/shared/protocol";

interface OpenCourtyard {
  socket: WebSocket;
  messages: ServerMessage[];
  close: () => void;
}

async function openCourtyard(room?: string): Promise<OpenCourtyard> {
  const courtyardRoom = room ?? `state-sync-${crypto.randomUUID()}`;

  const response = await SELF.fetch(`http://example.com/parties/courtyard/${courtyardRoom}?bots=0`, {
    headers: { Upgrade: "websocket" },
  });
  expect(response.status).toBe(101);

  const socket = response.webSocket;
  expect(socket).toBeTruthy();

  const messages: ServerMessage[] = [];
  socket!.addEventListener("message", (event) => {
    messages.push(JSON.parse(String(event.data)) as ServerMessage);
  });
  socket!.accept();

  return {
    socket: socket!,
    messages,
    close: () => socket!.close(1000, "test finished"),
  };
}

async function nextMessage(open: OpenCourtyard): Promise<ServerMessage> {
  await vi.waitFor(() => expect(open.messages.length).toBeGreaterThan(0), { timeout: 5_000 });
  return open.messages.shift()!;
}

const ANONYMOUS_KEYS = [
  "avatarState",
  "avatarStyle",
  "connectionId",
  "majlisIndex",
  "quietMode",
  "seatIndex",
].sort();

function expectZeroPii(message: ServerMessage): void {
  expect(message.type).toBe("snapshot");
  if (message.type !== "snapshot") return;

  expect(message.snapshot.length).toBeGreaterThan(0);
  for (const entry of message.snapshot) {
    expect(Object.keys(entry).sort()).toEqual(ANONYMOUS_KEYS);
  }

  const payload = JSON.stringify(message.snapshot);
  expect(payload).not.toMatch(/displayName|display_name|userId|user_id|email|sessionToken/i);
}

describe("Courtyard avatar identity sync", () => {
  it("broadcasts an updated Avatar State cleanly without PII", async () => {
    const visitor = await openCourtyard();
    const welcome = (await nextMessage(visitor)) as WelcomeMessage;
    expect(welcome.type).toBe("welcome");

    visitor.socket.send(JSON.stringify({ type: "update_state", avatarState: "reading" }));

    const snapshot = await nextMessage(visitor);
    expectZeroPii(snapshot);
    if (snapshot.type === "snapshot") {
      expect(snapshot.snapshot[0].avatarState).toBe("reading");
    }

    visitor.close();
  });
it("broadcasts an ephemeral Quiet Mode change cleanly without PII", async () => {
    const visitor = await openCourtyard();
    await nextMessage(visitor);

    visitor.socket.send(JSON.stringify({ type: "update_quiet", quietMode: true }));
    const quietSnapshot = await nextMessage(visitor);
    expectZeroPii(quietSnapshot);
    if (quietSnapshot.type === "snapshot") {
      expect(quietSnapshot.snapshot[0].quietMode).toBe(true);
    }

    visitor.socket.send(JSON.stringify({ type: "update_quiet", quietMode: false }));
    const awakeSnapshot = await nextMessage(visitor);
    expectZeroPii(awakeSnapshot);
    if (awakeSnapshot.type === "snapshot") {
      expect(awakeSnapshot.snapshot[0].quietMode).toBe(false);
    }

    visitor.close();
  });

  it("broadcasts a modular Avatar Style change cleanly without PII", async () => {
    const visitor = await openCourtyard();
    await nextMessage(visitor);

    const style = { headwearId: 6, garmentId: 2, scarfId: 3, paletteId: 7 };
    visitor.socket.send(JSON.stringify({ type: "update_style", avatarStyle: style }));

    const snapshot = await nextMessage(visitor);
    expectZeroPii(snapshot);
    if (snapshot.type === "snapshot") {
      expect(snapshot.snapshot[0].avatarStyle).toEqual(style);
    }

    visitor.close();
  });

  it("relays one visitor's state, style and quiet changes to companions anonymously", async () => {
    const first = await openCourtyard();
    const room = (await nextMessage(first)) as WelcomeMessage;
    const second = await openCourtyard(room.courtyardId);
    const secondWelcome = (await nextMessage(second)) as WelcomeMessage;
    expect(secondWelcome.snapshot).toHaveLength(2);

    // The first visitor also learns about the second joining.
    await nextMessage(first);

    const style = { headwearId: 1, garmentId: 3, scarfId: 0, paletteId: 5 };
    first.socket.send(JSON.stringify({ type: "update_state", avatarState: "cooking" }));
    first.socket.send(JSON.stringify({ type: "update_style", avatarStyle: style }));
    first.socket.send(JSON.stringify({ type: "update_quiet", quietMode: true }));

    const seenBySecond: ServerMessage[] = [];
    for (let index = 0; index < 3; index++) {
      const message = await nextMessage(second);
      expectZeroPii(message);
      seenBySecond.push(message);
    }

    const last = seenBySecond[seenBySecond.length - 1];
    if (last.type === "snapshot") {
      const visitor = last.snapshot.find((entry) => entry.connectionId !== secondWelcome.connectionId);
      expect(visitor?.avatarState).toBe("cooking");
      expect(visitor?.avatarStyle).toEqual(style);
      expect(visitor?.quietMode).toBe(true);
    }

    first.close();
    second.close();
  });
});
