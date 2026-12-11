/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import { COURTYARD_CAPACITY } from "../../src/shared/constants";
import type { ServerMessage, WelcomeMessage } from "../../src/shared/protocol";
import type { CourtyardJoin } from "../../src/shared/types";

interface OpenCourtyard {
  socket: WebSocket;
  messages: ServerMessage[];
  closed: Promise<{ code: number; reason: string }>;
  close: () => void;
}

interface Seat {
  connectionId: string;
  majlisIndex: number;
  seatIndex: number;
}

async function allocate(stationId: string): Promise<CourtyardJoin> {
  const response = await SELF.fetch(
    `http://example.com/api/courtyard/join?station=${encodeURIComponent(stationId)}`,
  );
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

  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket!.addEventListener("close", (event) => {
      resolve({ code: (event as CloseEvent).code, reason: (event as CloseEvent).reason });
    });
  });

  socket!.accept();

  return {
    socket: socket!,
    messages,
    closed,
    close: () => socket!.close(1000, "test finished"),
  };
}

async function nextMessage(open: OpenCourtyard): Promise<ServerMessage> {
  await vi.waitFor(() => expect(open.messages.length).toBeGreaterThan(0), { timeout: 5_000 });
  return open.messages.shift()!;
}

async function connectVisitor(join: CourtyardJoin): Promise<{ open: OpenCourtyard; welcome: WelcomeMessage }> {
  const open = await openCourtyard(join);
  const welcome = (await nextMessage(open)) as WelcomeMessage;
  expect(welcome.type).toBe("welcome");
  return { open, welcome };
}

function uniqueStation(): string {
  return `routing-${crypto.randomUUID()}`;
}

describe("fill-first Courtyard routing", () => {
  it("packs thirty visitors into distinct Majlis seats of one Courtyard", async () => {
    const station = uniqueStation();
    const join = await allocate(station);
    expect(join.stationId).toBe(station);
    expect(join.capacity).toBe(COURTYARD_CAPACITY);

    const visitors: Array<{ open: OpenCourtyard; welcome: WelcomeMessage }> = [];
    try {
      for (let index = 0; index < COURTYARD_CAPACITY; index++) {
        visitors.push(await connectVisitor(join));
      }

      const seats = visitors.map(({ welcome }) => ({
        connectionId: welcome.connectionId,
        majlisIndex: welcome.majlisIndex,
        seatIndex: welcome.seatIndex,
      })) satisfies Seat[];

      expect(new Set(seats.map((seat) => seat.connectionId)).size).toBe(COURTYARD_CAPACITY);
      expect(
        new Set(seats.map((seat) => `${seat.majlisIndex}:${seat.seatIndex}`)).size,
      ).toBe(COURTYARD_CAPACITY);
      expect(
        new Set(seats.map((seat) => seat.majlisIndex * 5 + seat.seatIndex)),
      ).toEqual(new Set(Array.from({ length: COURTYARD_CAPACITY }, (_, index) => index)));

      for (const seat of seats) {
        expect(seat.majlisIndex).toBeGreaterThanOrEqual(0);
        expect(seat.majlisIndex).toBeLessThanOrEqual(5);
        expect(seat.seatIndex).toBeGreaterThanOrEqual(0);
        expect(seat.seatIndex).toBeLessThanOrEqual(4);
      }

      const lastWelcome = visitors[visitors.length - 1].welcome;
      expect(lastWelcome.snapshot).toHaveLength(COURTYARD_CAPACITY);
    } finally {
      for (const { open } of visitors) open.close();
    }
  });

  it("rejects the thirty-first visitor with a structured overflow signal and close code", async () => {
    const station = uniqueStation();
    const join = await allocate(station);

    const visitors: Array<{ open: OpenCourtyard; welcome: WelcomeMessage }> = [];
    try {
      for (let index = 0; index < COURTYARD_CAPACITY; index++) {
        visitors.push(await connectVisitor(join));
      }

      const overflow = await openCourtyard(join);
      const signal = await nextMessage(overflow);
      expect(signal).toMatchObject({
        type: "overflow",
        stationId: station,
        courtyardId: join.courtyardId,
      });

      const closed = await overflow.closed;
      expect(closed.code).toBe(4001);
      expect(closed.reason).toBe("courtyard_full");
    } finally {
      for (const { open } of visitors) open.close();
    }
  });

  it("allocates a fresh Courtyard for overflow visitors so the client can re-route", async () => {
    const station = uniqueStation();
    const first = await allocate(station);

    const visitors: Array<{ open: OpenCourtyard; welcome: WelcomeMessage }> = [];
    try {
      for (let index = 0; index < COURTYARD_CAPACITY; index++) {
        visitors.push(await connectVisitor(first));
      }

      const second = await allocate(station);
      expect(second.courtyardId).not.toBe(first.courtyardId);
      expect(second.wsPath).toContain(`station=${encodeURIComponent(station)}`);

      const overflowVisitor = await connectVisitor(second);
      visitors.push(overflowVisitor);
      expect(overflowVisitor.welcome.majlisIndex).toBe(0);
      expect(overflowVisitor.welcome.seatIndex).toBe(0);
      expect(overflowVisitor.welcome.snapshot).toHaveLength(1);
    } finally {
      for (const { open } of visitors) open.close();
    }
  });

  it("dissolves an empty Courtyard from the Station directory", async () => {
    const station = uniqueStation();
    const first = await allocate(station);

    const visitors = [await connectVisitor(first), await connectVisitor(first)];
    for (const { open } of visitors) open.close();

    await vi.waitFor(
      async () => {
        const next = await allocate(station);
        expect(next.courtyardId).not.toBe(first.courtyardId);
      },
      { timeout: 10_000, interval: 100 },
    );
  });
});

describe("nameless Courtyard presence", () => {
  it("broadcasts only anonymous presence fields, addressed by connectionId", async () => {
    const station = uniqueStation();
    const join = await allocate(station);
    const visitor = await connectVisitor(join);

    try {
      const welcome = visitor.welcome;
      expect(typeof welcome.connectionId).toBe("string");
      expect(welcome.connectionId.length).toBeGreaterThan(0);
      expect(welcome.snapshot).toHaveLength(1);

      for (const entry of welcome.snapshot) {
        expect(Object.keys(entry).sort()).toEqual(
          ["avatarState", "avatarStyle", "connectionId", "majlisIndex", "quietMode", "seatIndex"].sort(),
        );
      }

      const payload = JSON.stringify(welcome.snapshot);
      expect(payload).not.toMatch(/displayName|display_name|userId|user_id|email|sessionToken/i);
    } finally {
      visitor.open.close();
    }
  });
});
