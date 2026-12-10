/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import { isValidAvatarStyle } from "../../src/shared/avatar";
import type { ServerMessage, WelcomeMessage } from "../../src/shared/protocol";

interface OpenCourtyard {
  socket: WebSocket;
  messages: ServerMessage[];
  room: string;
  close: () => void;
}

async function openCourtyard(room?: string): Promise<OpenCourtyard> {
  const courtyardRoom = room ?? `walking-skeleton-${crypto.randomUUID()}`;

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
    room: courtyardRoom,
    close: () => socket!.close(1000, "test finished"),
  };
}

async function nextMessage(open: OpenCourtyard): Promise<ServerMessage> {
  await vi.waitFor(() => expect(open.messages.length).toBeGreaterThan(0), { timeout: 5_000 });
  return open.messages.shift()!;
}

function parseJson(text: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(text);
  expect(parsed).toBeTypeOf("object");
  return parsed as Record<string, unknown>;
}

describe("Worker HTTP surface", () => {
  it("reports health without any Cloudflare account", async () => {
    const response = await SELF.fetch("http://example.com/api/health");
    expect(response.status).toBe(200);

    const body = parseJson(await response.text());
    expect(body.ok).toBe(true);
    expect(body.service).toBe("caravan");
    expect(body.mode).toBe("demo");
  });

  it("offers a Courtyard to join with a realtime path", async () => {
    const response = await SELF.fetch("http://example.com/api/courtyard/join");
    expect(response.status).toBe(200);

    const body = parseJson(await response.text());
    expect(body.stationId).toBe("global");
    expect(body.courtyardId).toBeTypeOf("string");
    expect(body.capacity).toBe(30);
    expect(body.wsPath).toBe(
      `/parties/courtyard/${encodeURIComponent(String(body.courtyardId))}?station=global&bots=1`,
    );
  });
});

describe("CourtyardDO walking skeleton", () => {
  it("seats the first visitor at seat zero of the first Majlis and welcomes them anonymously", async () => {
    const visitor = await openCourtyard();
    const welcome = (await nextMessage(visitor)) as WelcomeMessage;

    expect(welcome.type).toBe("welcome");
    expect(welcome.majlisIndex).toBe(0);
    expect(welcome.seatIndex).toBe(0);
    expect(welcome.connectionId).toMatch(/[\w-]+/);
    expect(welcome.snapshot).toHaveLength(1);
    expect(welcome.snapshot[0].seatIndex).toBe(0);
    expect(welcome.snapshot[0].majlisIndex).toBe(0);
    expect(isValidAvatarStyle(welcome.snapshot[0].avatarStyle)).toBe(true);
    expect(welcome.snapshot[0].avatarState).toBe("travelling");

    visitor.close();
  });

  it("fills the next seat of the same Majlis before opening another one", async () => {
    const first = await openCourtyard();
    const firstWelcome = (await nextMessage(first)) as WelcomeMessage;

    const second = await openCourtyard(first.room);

    await vi.waitFor(() => expect(second.messages.length).toBeGreaterThan(0), { timeout: 5_000 });
    const secondWelcome = second.messages[0] as WelcomeMessage;

    expect(firstWelcome.seatIndex).toBe(0);
    expect(secondWelcome.seatIndex).toBe(1);
    expect(secondWelcome.majlisIndex).toBe(0);
    expect(secondWelcome.snapshot.map((v) => v.seatIndex).sort()).toEqual([0, 1]);

    second.close();
    first.close();
  });

  it("broadcasts zero-PII presence snapshots", async () => {
    const visitor = await openCourtyard();
    const welcome = (await nextMessage(visitor)) as WelcomeMessage;
    const payload = JSON.stringify(welcome.snapshot);

    expect(payload).not.toMatch(/displayName|display_name|userId|user_id|email|@|sessionToken/i);
    for (const entry of welcome.snapshot) {
      expect(Object.keys(entry).sort()).toEqual(
        ["avatarState", "avatarStyle", "connectionId", "majlisIndex", "quietMode", "seatIndex"].sort(),
      );
    }

    visitor.close();
  });

  it("accepts an anonymous avatar identity and re-broadcasts it", async () => {
    const visitor = await openCourtyard();
    await nextMessage(visitor);

    const style = { headwearId: 4, garmentId: 2, scarfId: 1, paletteId: 6 };
    visitor.socket.send(
      JSON.stringify({ type: "identify", avatarStyle: style, avatarState: "reflecting", quietMode: true }),
    );

    const snapshot = await nextMessage(visitor);
    expect(snapshot.type).toBe("snapshot");
    if (snapshot.type === "snapshot") {
      expect(snapshot.snapshot[0].avatarStyle).toEqual(style);
      expect(snapshot.snapshot[0].avatarState).toBe("reflecting");
      expect(snapshot.snapshot[0].quietMode).toBe(true);
    }

    visitor.close();
  });
});
