/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import {
  AMBIENT_BOT_MAX,
  AMBIENT_BOT_MIN,
  AMBIENT_PULSE_MAX_MS,
  AMBIENT_SEEDED_LANTERN_MAX,
  AMBIENT_SEEDED_LANTERN_MIN,
  ambientBotsEnabled,
  yieldedBotCount,
} from "../../src/shared/ambient-bots";
import { COURTYARD_CAPACITY } from "../../src/shared/constants";
import { isValidAvatarStyle } from "../../src/shared/avatar";
import type { ServerMessage, WelcomeMessage } from "../../src/shared/protocol";
import type { Clock, Env } from "../../src/worker/env";

const workerEnv = env as unknown as Env;

interface OpenCourtyard {
  socket: WebSocket;
  messages: ServerMessage[];
  closed: Promise<{ code: number; reason: string }>;
  close: () => void;
}

function uniqueStation(prefix: string): string {
  return `ambient-${prefix}-${crypto.randomUUID()}`;
}

async function openCourtyard(
  stationId: string,
  room: string,
  bots?: "0" | "1",
): Promise<OpenCourtyard> {
  const params = new URLSearchParams({ station: stationId });
  if (bots !== undefined) params.set("bots", bots);

  const response = await SELF.fetch(
    `http://example.com/parties/courtyard/${encodeURIComponent(room)}?${params.toString()}`,
    { headers: { Upgrade: "websocket" } },
  );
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

async function nextWelcome(open: OpenCourtyard): Promise<WelcomeMessage> {
  await vi.waitFor(
    () => expect(open.messages.some((message) => message.type === "welcome")).toBe(true),
    { timeout: 5_000 },
  );
  const index = open.messages.findIndex((message) => message.type === "welcome");
  return open.messages.splice(index, 1)[0] as WelcomeMessage;
}

async function allocate(stationId: string): Promise<{
  courtyardId: string;
  wsPath: string;
  ambientBots: boolean;
}> {
  const response = await SELF.fetch(
    `http://example.com/api/courtyard/join?station=${encodeURIComponent(stationId)}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as {
    courtyardId: string;
    wsPath: string;
    ambientBots: boolean;
  };
}

function botsIn(snapshot: WelcomeMessage["snapshot"]) {
  return snapshot.filter((visitor) => visitor.connectionId.startsWith("bot-"));
}

function realVisitorsIn(snapshot: WelcomeMessage["snapshot"]) {
  return snapshot.filter((visitor) => !visitor.connectionId.startsWith("bot-"));
}

const SNAPSHOT_KEYS = [
  "avatarState",
  "avatarStyle",
  "connectionId",
  "majlisIndex",
  "quietMode",
  "seatIndex",
].sort();

describe("AMBIENT_BOTS Courtyard population", () => {
  it("populates ten to fourteen nameless silhouettes and four to six seeded lanterns by default", async () => {
    expect(ambientBotsEnabled("true", null)).toBe(true);
    expect(ambientBotsEnabled("false", null)).toBe(false);

    const stationId = uniqueStation("default");
    const room = `courtyard-${crypto.randomUUID()}`;
    const visitor = await openCourtyard(stationId, room);

    try {
      const welcome = await nextWelcome(visitor);
      const bots = botsIn(welcome.snapshot);

      expect(welcome.snapshot).toHaveLength(realVisitorsIn(welcome.snapshot).length + bots.length);
      expect(bots.length).toBeGreaterThanOrEqual(AMBIENT_BOT_MIN);
      expect(bots.length).toBeLessThanOrEqual(AMBIENT_BOT_MAX);
      expect(realVisitorsIn(welcome.snapshot)).toHaveLength(1);

      // Every silhouette is a valid, indistinguishable VisitorSnapshot.
      for (const bot of bots) {
        expect(Object.keys(bot).sort()).toEqual(SNAPSHOT_KEYS);
        expect(isValidAvatarStyle(bot.avatarStyle)).toBe(true);
        expect(bot.seatIndex).toBeGreaterThanOrEqual(0);
        expect(bot.seatIndex).toBeLessThan(5);
        expect(bot.majlisIndex).toBeGreaterThanOrEqual(0);
        expect(bot.majlisIndex).toBeLessThan(6);
      }
      // Varied poses and Majlis clusters, never a wall of clones.
      expect(new Set(bots.map((bot) => bot.avatarState)).size).toBeGreaterThanOrEqual(4);
      expect(new Set(bots.map((bot) => bot.majlisIndex)).size).toBeGreaterThanOrEqual(4);

      const payload = JSON.stringify(welcome.snapshot);
      expect(payload).not.toMatch(/displayName|display_name|userId|user_id|email|sessionToken/i);

      const lanterns = welcome.lanterns.filter(Boolean);
      expect(lanterns.length).toBeGreaterThanOrEqual(AMBIENT_SEEDED_LANTERN_MIN);
      expect(lanterns.length).toBeLessThanOrEqual(AMBIENT_SEEDED_LANTERN_MAX);
      expect(welcome.lanternBoard.length).toBe(lanterns.length);
      for (const lantern of lanterns) {
        expect(lantern!.intentionId).toBeTruthy();
        expect(isValidAvatarStyle(lantern!.avatarStyle)).toBe(true);
        expect(lantern!.prayerWindow.length).toBeGreaterThan(0);
      }
      const boardIds = welcome.lanternBoard.map((lantern) => lantern.id).sort();
      expect(boardIds).toEqual(lanterns.map((lantern) => lantern!.id).sort());
    } finally {
      visitor.close();
    }
  });

  it("spawns zero bots and zero seeded lanterns with ?bots=0", async () => {
    const stationId = uniqueStation("opt-out");
    const room = `courtyard-${crypto.randomUUID()}`;
    const visitor = await openCourtyard(stationId, room, "0");

    try {
      const welcome = await nextWelcome(visitor);
      expect(welcome.snapshot).toHaveLength(1);
      expect(botsIn(welcome.snapshot)).toHaveLength(0);
      expect(welcome.snapshot[0].connectionId.startsWith("bot-")).toBe(false);
      expect(welcome.lanterns.filter(Boolean)).toHaveLength(0);
      expect(welcome.lanternBoard).toHaveLength(0);
    } finally {
      visitor.close();
    }
  });

  it("propagates the resolved AMBIENT_BOTS flag through the join response", async () => {
    const stationId = uniqueStation("join-flag");
    const enabledResponse = await SELF.fetch(
      `http://example.com/api/courtyard/join?station=${encodeURIComponent(stationId)}`,
    );
    expect(enabledResponse.status).toBe(200);
    const enabled = (await enabledResponse.json()) as {
      wsPath: string;
      ambientBots: boolean;
    };
    expect(enabled.ambientBots).toBe(true);
    expect(enabled.wsPath).toContain("bots=1");

    const disabledResponse = await SELF.fetch(
      `http://example.com/api/courtyard/join?station=${encodeURIComponent(stationId)}&bots=0`,
    );
    expect(disabledResponse.status).toBe(200);
    const disabled = (await disabledResponse.json()) as {
      wsPath: string;
      ambientBots: boolean;
    };
    expect(disabled.ambientBots).toBe(false);
    expect(disabled.wsPath).toContain("bots=0");
  });

  it("counts only real visitors in Station occupancy so bots never fill a Courtyard", async () => {
    const stationId = uniqueStation("occupancy");
    const first = await allocate(stationId);
    const firstVisitor = await openCourtyard(stationId, first.courtyardId);

    try {
      const welcome = await nextWelcome(firstVisitor);
      expect(botsIn(welcome.snapshot).length).toBeGreaterThanOrEqual(AMBIENT_BOT_MIN);

      // A Courtyard that looks crowded to the eye still has 29 real seats open.
      const second = await allocate(stationId);
      expect(second.courtyardId).toBe(first.courtyardId);
      expect(second.ambientBots).toBe(true);
    } finally {
      firstVisitor.close();
    }
  });

  it("clears ambient silhouettes when a ?bots=0 session joins a populated Courtyard", async () => {
    const stationId = uniqueStation("mixed-override");
    const room = `courtyard-${crypto.randomUUID()}`;
    const first = await openCourtyard(stationId, room);
    const second = await openCourtyard(stationId, room, "0");

    try {
      const firstWelcome = await nextWelcome(first);
      expect(botsIn(firstWelcome.snapshot).length).toBeGreaterThanOrEqual(AMBIENT_BOT_MIN);

      const secondWelcome = await nextWelcome(second);
      expect(secondWelcome.snapshot).toHaveLength(2);
      expect(botsIn(secondWelcome.snapshot)).toHaveLength(0);

      await vi.waitFor(() => {
        const snapshot = first.messages
          .filter((message): message is Extract<ServerMessage, { type: "snapshot" }> => message.type === "snapshot")
          .pop();
        expect(snapshot?.snapshot).toHaveLength(2);
      });
      const latest = first.messages
        .filter((message): message is Extract<ServerMessage, { type: "snapshot" }> => message.type === "snapshot")
        .pop();
      expect(botsIn(latest!.snapshot)).toHaveLength(0);
    } finally {
      first.close();
      second.close();
    }
  });

  it("yields bot seats as real visitors arrive, seats all thirty real visitors and overflows only the thirty-first", async () => {
    const stationId = uniqueStation("yield");
    const room = `courtyard-${crypto.randomUUID()}`;
    const visitors: OpenCourtyard[] = [];
    const initialBots = { value: 0 };
    let lastWelcome: WelcomeMessage | null = null;

    try {
      for (let index = 0; index < COURTYARD_CAPACITY; index++) {
        const visitor = await openCourtyard(stationId, room);
        visitors.push(visitor);
        const welcome = await nextWelcome(visitor);
        lastWelcome = welcome;
        const real = realVisitorsIn(welcome.snapshot);
        const bots = botsIn(welcome.snapshot);

        expect(real).toHaveLength(index + 1);
        if (index === 0) initialBots.value = bots.length;
        expect(bots).toHaveLength(yieldedBotCount(initialBots.value, index + 1));
        expect(welcome.snapshot.length).toBeLessThanOrEqual(COURTYARD_CAPACITY);

        const realSeats = real.map((view) => `${view.majlisIndex}:${view.seatIndex}`);
        expect(new Set(realSeats).size).toBe(realSeats.length);
      }

      expect(lastWelcome).not.toBeNull();
      expect(botsIn(lastWelcome!.snapshot)).toHaveLength(0);
      expect(realVisitorsIn(lastWelcome!.snapshot)).toHaveLength(COURTYARD_CAPACITY);

      const overflow = await openCourtyard(stationId, room);
      const signal = await vi.waitFor(() => {
        const message = overflow.messages.find((candidate) => candidate.type === "overflow");
        expect(message).toBeTruthy();
        return message!;
      });
      expect(signal).toMatchObject({ type: "overflow", stationId, courtyardId: room });
      const closed = await overflow.closed;
      expect(closed.code).toBe(4001);
      expect(closed.reason).toBe("courtyard_full");
    } finally {
      for (const visitor of visitors) visitor.close();
    }
  });

  it("clears bots and dissolves the Courtyard when the last real visitor leaves", async () => {
    const stationId = uniqueStation("dissolve");
    const allocate = async () => {
      const response = await SELF.fetch(
        `http://example.com/api/courtyard/join?station=${encodeURIComponent(stationId)}`,
      );
      expect(response.status).toBe(200);
      return (await response.json()) as { courtyardId: string; wsPath: string };
    };

    const first = await allocate();
    const visitor = await openCourtyard(stationId, first.courtyardId);
    const welcome = await nextWelcome(visitor);
    expect(botsIn(welcome.snapshot).length).toBeGreaterThanOrEqual(AMBIENT_BOT_MIN);

    visitor.close();

    await vi.waitFor(
      async () => {
        const next = await allocate();
        expect(next.courtyardId).not.toBe(first.courtyardId);
      },
      { timeout: 10_000, interval: 100 },
    );
  });

  it("emits calm Pass Tea and Ameen Window pulses while bots and real visitors are present", async () => {
    const stationId = uniqueStation("pulse");
    const room = `courtyard-${crypto.randomUUID()}`;
    const visitor = await openCourtyard(stationId, room);

    try {
      await nextWelcome(visitor);

      const stub = workerEnv.Courtyard.get(workerEnv.Courtyard.idFromName(room));
      const clock = { current: Date.now(), now() { return clock.current; } };
      await runInDurableObject(stub, (instance) => {
        (instance as unknown as { setClock(clock: Clock): void }).setClock(clock);
      });

      clock.current += AMBIENT_PULSE_MAX_MS + 1;
      await runDurableObjectAlarm(stub);
      const firstPulse = await vi.waitFor(() => {
        const message = visitor.messages.find(
          (candidate) => candidate.type === "tea_ripple" || candidate.type === "ameen_window",
        );
        expect(message).toBeTruthy();
        return message!;
      });
      expect(firstPulse.type).toBe("tea_ripple");

      clock.current += AMBIENT_PULSE_MAX_MS + 1;
      await runDurableObjectAlarm(stub);
      const secondPulse = await vi.waitFor(() => {
        const message = visitor.messages.find(
          (candidate) => candidate.type === "ameen_window" && candidate.window !== null,
        );
        expect(message).toBeTruthy();
        return message!;
      });
      expect(secondPulse.type).toBe("ameen_window");
    } finally {
      visitor.close();
    }
  });
});
