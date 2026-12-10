/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import type { ServerMessage, WelcomeMessage } from "../../src/shared/protocol";
import type { CourtyardJoin } from "../../src/shared/types";

interface OpenCourtyard {
  socket: WebSocket;
  messages: ServerMessage[];
  close: () => void;
}

async function allocate(stationId?: string): Promise<CourtyardJoin> {
  const suffix = stationId === undefined ? "" : `?stationId=${encodeURIComponent(stationId)}`;
  const response = await SELF.fetch(`http://example.com/api/courtyard/join${suffix}`);
  expect(response.status).toBe(200);
  return (await response.json()) as CourtyardJoin;
}

async function openCourtyard(join: CourtyardJoin): Promise<OpenCourtyard> {
  const url = new URL(`http://example.com${join.wsPath}`);
  url.searchParams.set("bots", "0");
  const response = await SELF.fetch(url.toString(), {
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

async function connect(join: CourtyardJoin): Promise<{ open: OpenCourtyard; welcome: WelcomeMessage }> {
  const open = await openCourtyard(join);
  const welcome = (await nextMessage(open)) as WelcomeMessage;
  expect(welcome.type).toBe("welcome");
  return { open, welcome };
}

function uniqueStation(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

describe("StationDO routing by stationId", () => {
  it("routes /api/courtyard/join?stationId=... into that macro-region", async () => {
    const join = await allocate("arabian-gulf");
    expect(join.stationId).toBe("arabian-gulf");
    expect(join.wsPath).toContain("parties/courtyard/");
    expect(join.wsPath).toContain("station=arabian-gulf");
    expect(join.capacity).toBe(30);
  });

  it("keeps the default anonymous Station when no stationId is supplied", async () => {
    const join = await allocate();
    expect(join.stationId).toBe("global");
    expect(join.wsPath).toContain("station=global");
  });

  it("prefers the stationId parameter over the legacy station parameter", async () => {
    const join = await allocate("levant-egypt");
    expect(join.stationId).toBe("levant-egypt");

    const response = await SELF.fetch(
      "http://example.com/api/courtyard/join?stationId=levant-egypt&station=ignored-station",
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as CourtyardJoin;
    expect(body.stationId).toBe("levant-egypt");
    expect(body.wsPath).toContain("station=levant-egypt");
  });

  it("reuses one StationDO directory per station so fill-first packing stays local", async () => {
    const station = uniqueStation("station-reuse");
    const first = await allocate(station);
    const second = await allocate(station);
    expect(second.stationId).toBe(station);
    expect(second.courtyardId).toBe(first.courtyardId);
  });

  it("isolates presence between different Stations", async () => {
    const stationA = uniqueStation("station-a");
    const stationB = uniqueStation("station-b");

    const joinA = await allocate(stationA);
    const joinB = await allocate(stationB);
    expect(joinA.stationId).toBe(stationA);
    expect(joinB.stationId).toBe(stationB);
    expect(joinA.courtyardId).not.toBe(joinB.courtyardId);

    const visitorA = await connect(joinA);
    const visitorB = await connect(joinB);

    try {
      expect(visitorA.welcome.stationId).toBe(stationA);
      expect(visitorB.welcome.stationId).toBe(stationB);
      expect(visitorA.welcome.snapshot).toHaveLength(1);
      expect(visitorB.welcome.snapshot).toHaveLength(1);
      expect(visitorA.welcome.snapshot[0].connectionId).toBe(visitorA.welcome.connectionId);
      expect(visitorB.welcome.snapshot[0].connectionId).toBe(visitorB.welcome.connectionId);
    } finally {
      visitorA.open.close();
      visitorB.open.close();
    }
  });
});
