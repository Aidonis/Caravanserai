/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import { AMEEN_BREATHING_GAP_MS, AMEEN_WINDOW_MS } from "../../src/shared/constants";
import type { AmeenWindowState, AvatarStyle } from "../../src/shared/types";
import type {
  AmeenWindowMessage,
  ServerMessage,
  WelcomeMessage,
} from "../../src/shared/protocol";
import type { Clock, Env } from "../../src/worker/env";

const workerEnv = env as unknown as Env;

const STYLE: AvatarStyle = {
  headwearId: 2,
  garmentId: 1,
  scarfId: 3,
  paletteId: 4,
};

interface OpenCourtyard {
  socket: WebSocket;
  messages: ServerMessage[];
  room: string;
  close: () => void;
}

interface FakeClock extends Clock {
  current: number;
}

async function openCourtyard(stationId?: string, room?: string): Promise<OpenCourtyard> {
  const courtyardRoom = room ?? `ameen-${crypto.randomUUID()}`;
  const query = stationId
    ? `?station=${encodeURIComponent(stationId)}&bots=0`
    : "?bots=0";
  const response = await SELF.fetch(
    `http://example.com/parties/courtyard/${encodeURIComponent(courtyardRoom)}${query}`,
    { headers: { Upgrade: "websocket" } },
  );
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

async function waitFor(
  open: OpenCourtyard,
  predicate: (message: ServerMessage) => boolean,
  timeout = 5_000,
): Promise<ServerMessage> {
  await vi.waitFor(
    () => expect(open.messages.some(predicate)).toBe(true),
    { timeout },
  );
  const index = open.messages.findIndex(predicate);
  return open.messages.splice(index, 1)[0]!;
}

async function waitForAmeenWindow(
  open: OpenCourtyard,
  expected: "open" | "cleared",
): Promise<AmeenWindowState | null> {
  const message = (await waitFor(
    open,
    (candidate) =>
      candidate.type === "ameen_window" &&
      (expected === "open" ? candidate.window !== null : candidate.window === null),
  )) as AmeenWindowMessage;
  return message.window;
}

async function injectClock(room: string, clock: FakeClock): Promise<DurableObjectStub> {
  const stub = workerEnv.Courtyard.get(workerEnv.Courtyard.idFromName(room));
  await runInDurableObject(stub, (instance) => {
    (instance as unknown as { setClock(clock: Clock): void }).setClock(clock);
  });
  return stub;
}

async function lightLantern(
  open: OpenCourtyard,
  hookIndex: number,
  token = `anon-${crypto.randomUUID()}`,
): Promise<void> {
  open.socket.send(
    JSON.stringify({
      type: "light_lantern",
      intentionId: "peace",
      avatarStyle: STYLE,
      prayerWindow: "Iftar Glow",
      anonToken: token,
      hookIndex,
    }),
  );
  await waitFor(
    open,
    (message) => message.type === "lanterns" && message.litHookIndex === hookIndex,
  );
}

const WINDOW_KEYS = [
  "expiresAt",
  "id",
  "intentionId",
  "lanternId",
  "resonanceTier",
  "startedAt",
].sort();

function expectZeroPii(message: unknown): void {
  const payload = JSON.stringify(message);
  expect(payload).not.toMatch(
    /connectionId|displayName|display_name|userId|user_id|email|sessionToken|anonToken|participants?|count|players?/i,
  );
}

function expectWindowShape(window: AmeenWindowState): void {
  expect(Object.keys(window).sort()).toEqual(WINDOW_KEYS);
  expect(window.expiresAt - window.startedAt).toBe(AMEEN_WINDOW_MS);
  expectZeroPii(window);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("CourtyardDO Ameen Windows", () => {
  it("opens immediately, queues FIFO cap six, and lets overflow hang silently", async () => {
    const stationId = `ameen-station-${crypto.randomUUID()}`;
    const visitor = await openCourtyard(stationId);
    const welcome = (await waitFor(visitor, (message) => message.type === "welcome")) as WelcomeMessage;
    expect(welcome.ameenWindow).toBeNull();

    const base = Date.now();
    const clock: FakeClock = { current: base, now() { return clock.current; } };
    const stub = await injectClock(welcome.courtyardId, clock);

    await lightLantern(visitor, 0);
    const first = await waitForAmeenWindow(visitor, "open");
    expect(first).not.toBeNull();
    expect(first!.lanternId.length).toBeGreaterThan(0);
    expectWindowShape(first!);

    // Eight more lanterns arrive while the first window is live: six queue,
    // two overflow and never open a window.
    for (let hook = 1; hook <= 8; hook++) {
      await lightLantern(visitor, hook);
    }

    // Still the same single live window.
    expect(visitor.messages.filter((message) => message.type === "ameen_window")).toHaveLength(0);

    clock.current = first!.expiresAt;
    await runDurableObjectAlarm(stub);
    await waitForAmeenWindow(visitor, "cleared");

    // Drain the six queued intentions exactly in arrival order.
    const seen: string[] = [];
    for (let index = 0; index < 6; index++) {
      clock.current =
        first!.expiresAt + AMEEN_BREATHING_GAP_MS + index * (AMEEN_WINDOW_MS + AMEEN_BREATHING_GAP_MS);
      await runDurableObjectAlarm(stub);
      const window = await waitForAmeenWindow(visitor, "open");
      expect(window).not.toBeNull();
      expectWindowShape(window!);
      seen.push(window!.id);

      clock.current = window!.expiresAt;
      await runDurableObjectAlarm(stub);
      await waitForAmeenWindow(visitor, "cleared");
    }
    expect(new Set(seen).size).toBe(6);

    // The two overflow lanterns do not open a seventh window.
    clock.current += AMEEN_BREATHING_GAP_MS + AMEEN_WINDOW_MS;
    await runDurableObjectAlarm(stub);
    await sleep(150);
    expect(visitor.messages.filter((message) => message.type === "ameen_window")).toHaveLength(0);

    visitor.close();
  });

  it("holds a calm breathing gap between expiry and the next queued window", async () => {
    const stationId = `ameen-gap-${crypto.randomUUID()}`;
    const visitor = await openCourtyard(stationId);
    const welcome = (await waitFor(visitor, (message) => message.type === "welcome")) as WelcomeMessage;

    const clock: FakeClock = { current: Date.now(), now() { return clock.current; } };
    const stub = await injectClock(welcome.courtyardId, clock);

    await lightLantern(visitor, 0);
    const first = await waitForAmeenWindow(visitor, "open");
    await lightLantern(visitor, 1);

    // One millisecond before expiry the window still stands.
    clock.current = first!.expiresAt - 1;
    await runDurableObjectAlarm(stub);
    await sleep(100);
    expect(visitor.messages.filter((message) => message.type === "ameen_window")).toHaveLength(0);

    // Expiry clears the window but the next intention waits out the gap.
    clock.current = first!.expiresAt;
    await runDurableObjectAlarm(stub);
    await waitForAmeenWindow(visitor, "cleared");

    clock.current = first!.expiresAt + AMEEN_BREATHING_GAP_MS - 1;
    await runDurableObjectAlarm(stub);
    await sleep(150);
    expect(visitor.messages.filter((message) => message.type === "ameen_window")).toHaveLength(0);

    clock.current = first!.expiresAt + AMEEN_BREATHING_GAP_MS;
    await runDurableObjectAlarm(stub);
    const second = await waitForAmeenWindow(visitor, "open");
    expect(second).not.toBeNull();
    expect(second!.startedAt).toBe(first!.expiresAt + AMEEN_BREATHING_GAP_MS);
    expect(second!.expiresAt).toBe(
      first!.expiresAt + AMEEN_BREATHING_GAP_MS + AMEEN_WINDOW_MS,
    );
    expect(second!.lanternId).not.toBe(first!.lanternId);
    expectWindowShape(second!);

    visitor.close();
  });

  it("coalesces simultaneous Say Ameen taps into one anonymous resonance tier", async () => {
    const stationId = `ameen-resonance-${crypto.randomUUID()}`;
    const first = await openCourtyard(stationId);
    const welcome = (await waitFor(first, (message) => message.type === "welcome")) as WelcomeMessage;
    const second = await openCourtyard(stationId, welcome.courtyardId);
    await waitFor(second, (message) => message.type === "welcome");
    // The first visitor learns about the second joining.
    await waitFor(first, (message) => message.type === "snapshot");

    const clock: FakeClock = { current: Date.now(), now() { return clock.current; } };
    await injectClock(welcome.courtyardId, clock);

    await lightLantern(first, 0);
    const window = await waitForAmeenWindow(first, "open");
    expect(window).not.toBeNull();

    const say = (open: OpenCourtyard) =>
      open.socket.send(
        JSON.stringify({
          type: "say_ameen",
          windowId: window!.id,
          lanternId: window!.lanternId,
        }),
      );

    say(first);
    say(second);

    const resonanceForFirst = await waitFor(
      first,
      (message) => message.type === "ameen_resonance",
    );
    const resonanceForSecond = await waitFor(
      second,
      (message) => message.type === "ameen_resonance",
    );
    expect(resonanceForFirst).toEqual(resonanceForSecond);
    expect(resonanceForFirst).toMatchObject({
      type: "ameen_resonance",
      windowId: window!.id,
      lanternId: window!.lanternId,
    });
    if (resonanceForFirst.type !== "ameen_resonance") return;
    expect(resonanceForFirst.resonanceTier).toBeGreaterThanOrEqual(1);
    expect(resonanceForFirst.resonanceTier).toBeLessThanOrEqual(4);
    expect(Object.keys(resonanceForFirst).sort()).toEqual([
      "lanternId",
      "resonanceTier",
      "type",
      "windowId",
    ]);
    expectZeroPii(resonanceForFirst);

    // One visitor cannot inflate the shared warmth by tapping twice.
    await sleep(200);
    say(first);
    await sleep(250);
    expect(first.messages.filter((message) => message.type === "ameen_resonance")).toHaveLength(0);

    first.close();
    second.close();
  });
});
