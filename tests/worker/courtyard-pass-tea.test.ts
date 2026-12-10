/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import type { ServerMessage, WelcomeMessage } from "../../src/shared/protocol";
import type { Env } from "../../src/worker/env";

interface OpenCourtyard {
  socket: WebSocket;
  messages: ServerMessage[];
  room: string;
  close: () => void;
}

async function openCourtyard(room?: string): Promise<OpenCourtyard> {
  const courtyardRoom = room ?? `pass-tea-${crypto.randomUUID()}`;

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("Courtyard Pass Tea & Dates", () => {
  it("broadcasts one anonymous tea_ripple for a burst of pulses", async () => {
    const visitor = await openCourtyard();
    const welcome = (await nextMessage(visitor)) as WelcomeMessage;
    expect(welcome.type).toBe("welcome");

    for (let pulse = 0; pulse < 5; pulse++) {
      visitor.socket.send(JSON.stringify({ type: "pass_tea" }));
    }

    const ripple = await nextMessage(visitor);
    expect(ripple).toEqual({ type: "tea_ripple" });

    // Coalescing means no second ripple arrives for this burst.
    await sleep(220);
    expect(visitor.messages).toHaveLength(0);

    // The broadcast carries zero sender identity or numeric counts.
    const payload = JSON.stringify(ripple);
    expect(payload).not.toMatch(/connectionId|displayName|display_name|userId|user_id|email|count/i);
    expect(Object.keys(ripple).sort()).toEqual(["type"]);

    visitor.close();
  });

  it("coalesces simultaneous visitors into one space-wide ripple without sender PII", async () => {
    const first = await openCourtyard();
    const welcome = (await nextMessage(first)) as WelcomeMessage;

    const second = await openCourtyard(welcome.courtyardId);
    await nextMessage(second);
    // The first visitor learns about the second joining.
    await nextMessage(first);

    first.socket.send(JSON.stringify({ type: "pass_tea" }));
    second.socket.send(JSON.stringify({ type: "pass_tea" }));

    const rippleForFirst = await nextMessage(first);
    const rippleForSecond = await nextMessage(second);

    expect(rippleForFirst).toEqual({ type: "tea_ripple" });
    expect(rippleForSecond).toEqual({ type: "tea_ripple" });

    await sleep(220);
    expect(first.messages).toHaveLength(0);
    expect(second.messages).toHaveLength(0);

    first.close();
    second.close();
  });

  it("keeps Pass Tea fire-and-forget with zero durable storage", async () => {
    const visitor = await openCourtyard();
    await nextMessage(visitor);

    const workerEnv = env as unknown as Env;
    const stub = workerEnv.Courtyard.get(workerEnv.Courtyard.idFromName(visitor.room));
    const readStoredKeys = () =>
      runInDurableObject(stub, async (_instance, state) => {
        const entries = await state.storage.list();
        return [...entries.keys()].sort();
      });

    const before = await readStoredKeys();

    visitor.socket.send(JSON.stringify({ type: "pass_tea" }));
    const ripple = await nextMessage(visitor);
    expect(ripple.type).toBe("tea_ripple");

    // Fire-and-forget: the hospitality pulse adds no durable trace at all.
    expect(await readStoredKeys()).toEqual(before);

    visitor.close();
  });

  it("broadcasts again once a later pulse falls outside the coalescing window", async () => {
    const visitor = await openCourtyard();
    await nextMessage(visitor);

    visitor.socket.send(JSON.stringify({ type: "pass_tea" }));
    expect((await nextMessage(visitor)).type).toBe("tea_ripple");

    await sleep(160);
    visitor.socket.send(JSON.stringify({ type: "pass_tea" }));
    expect((await nextMessage(visitor)).type).toBe("tea_ripple");

    visitor.close();
  });
});
