/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { env, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import {
  LANTERN_COOLDOWN_MS,
  LANTERN_EMBER_FADE_MS,
} from "../../src/shared/constants";
import { LANTERN_HOOK_COUNT } from "../../src/shared/lanterns";
import type { LanternOnWall } from "../../src/shared/types";
import type { ServerMessage, WelcomeMessage } from "../../src/shared/protocol";
import type { Env } from "../../src/worker/env";

const stationEnv = env as unknown as Env;

interface LanternResponse {
  ok: boolean;
  error?: string;
  message?: string;
  lantern?: LanternOnWall;
  hooks?: (LanternOnWall | null)[];
  replacedHookIndex?: number | null;
}

const STYLE = { headwearId: 2 as const, garmentId: 1 as const, scarfId: 3 as const, paletteId: 4 as const };

function stationStub(stationId: string) {
  return stationEnv.Station.get(stationEnv.Station.idFromName(stationId));
}

function uniqueStation(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function clockHeaders(now?: number): Record<string, string> {
  return now === undefined ? {} : { "x-caravan-now": String(now) };
}

async function getHooks(stationId: string, now?: number): Promise<(LanternOnWall | null)[]> {
  const response = await stationStub(stationId).fetch("https://station/lanterns", {
    headers: clockHeaders(now),
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { hooks: (LanternOnWall | null)[] };
  return body.hooks;
}

async function light(
  stationId: string,
  options: {
    anonToken?: string;
    now?: number;
    hookIndex?: number;
    intentionId?: string;
  } = {},
): Promise<LanternResponse> {
  const response = await stationStub(stationId).fetch("https://station/lanterns", {
    method: "POST",
    headers: { "content-type": "application/json", ...clockHeaders(options.now) },
    body: JSON.stringify({
      intentionId: options.intentionId ?? "healing",
      avatarStyle: STYLE,
      prayerWindow: "Iftar Glow",
      anonToken: options.anonToken ?? `anon-${crypto.randomUUID()}`,
      ...(options.hookIndex === undefined ? {} : { hookIndex: options.hookIndex }),
    }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as LanternResponse;
}

const LANTERN_KEYS = [
  "avatarStyle",
  "hookIndex",
  "id",
  "intentionId",
  "litAt",
  "prayerWindow",
].sort();

function expectZeroPii(lantern: LanternOnWall): void {
  expect(Object.keys(lantern).sort()).toEqual(LANTERN_KEYS);
  const payload = JSON.stringify(lantern);
  expect(payload).not.toMatch(/displayName|display_name|userId|user_id|email|sessionToken|anonToken|anon_token/i);
}

describe("StationDO Dua Lantern wall", () => {
  it("persists a lit lantern on the Station wall as a zero-PII payload", async () => {
    const stationId = uniqueStation("lantern-persist");

    const result = await light(stationId, { hookIndex: 7, now: 1_000_000, intentionId: "guidance" });
    expect(result.ok).toBe(true);
    expect(result.lantern).toBeTruthy();
    expect(result.lantern!.hookIndex).toBe(7);
    expect(result.lantern!.intentionId).toBe("guidance");
    expect(result.lantern!.prayerWindow).toBe("Iftar Glow");
    expect(result.lantern!.avatarStyle).toEqual(STYLE);
    expectZeroPii(result.lantern!);

    const hooks = await getHooks(stationId, 1_000_000);
    expect(hooks).toHaveLength(LANTERN_HOOK_COUNT);
    expect(hooks[7]?.id).toBe(result.lantern!.id);
    expect(hooks.filter(Boolean)).toHaveLength(1);

    // A second read proves the row is durable SQLite state, not a response echo.
    const reread = await getHooks(stationId, 1_000_001);
    expect(reread[7]?.id).toBe(result.lantern!.id);
  });

  it("targets an exact unlit hook and ignores a target that is already lit", async () => {
    const stationId = uniqueStation("lantern-target");
    const first = await light(stationId, { hookIndex: 5, now: 2_000_000 });
    expect(first.lantern!.hookIndex).toBe(5);

    const second = await light(stationId, { hookIndex: 5, now: 2_000_001 });
    expect(second.ok).toBe(true);
    expect(second.lantern!.hookIndex).not.toBe(5);

    const hooks = await getHooks(stationId, 2_000_002);
    expect(hooks[5]!.id).toBe(first.lantern!.id);
    expect(hooks.filter(Boolean)).toHaveLength(2);
  });

  it("replaces the oldest lit hook when all sixteen hooks are full", async () => {
    const stationId = uniqueStation("lantern-oldest");
    const lit: LanternOnWall[] = [];
    for (let hookIndex = 0; hookIndex < LANTERN_HOOK_COUNT; hookIndex++) {
      const result = await light(stationId, {
        hookIndex,
        now: 3_000_000 + hookIndex * 1_000,
        intentionId: hookIndex === 0 ? "healing" : "peace",
      });
      expect(result.ok).toBe(true);
      lit.push(result.lantern!);
    }

    const before = await getHooks(stationId, 3_000_016);
    expect(before.filter(Boolean)).toHaveLength(LANTERN_HOOK_COUNT);
    const oldest = before[0]!;
    expect(oldest.litAt).toBe(Math.min(...lit.map((lantern) => lantern.litAt)));

    const replacement = await light(stationId, {
      now: 3_100_000,
      intentionId: "gratitude",
      anonToken: "fresh-visitor",
    });
    expect(replacement.ok).toBe(true);
    expect(replacement.lantern!.hookIndex).toBe(0);
    expect(replacement.replacedHookIndex).toBe(0);

    const after = await getHooks(stationId, 3_100_001);
    expect(after[0]!.id).not.toBe(oldest.id);
    expect(after[0]!.intentionId).toBe("gratitude");
    expect(after.filter(Boolean)).toHaveLength(LANTERN_HOOK_COUNT);
  });

  it("enforces a fifteen-minute per-visitor cooldown with calm copy", async () => {
    const stationId = uniqueStation("lantern-cooldown");
    const anonToken = "steady-visitor";
    const start = 4_000_000;

    const first = await light(stationId, { anonToken, now: start, hookIndex: 2 });
    expect(first.ok).toBe(true);

    const tooSoon = await light(stationId, {
      anonToken,
      now: start + LANTERN_COOLDOWN_MS - 1,
      intentionId: "quiet",
    });
    expect(tooSoon.ok).toBe(false);
    expect(tooSoon.error).toBe("cooldown");
    expect(tooSoon.message).toBe("Your lantern is already glowing on the wall");

    const unchanged = await getHooks(stationId, start + LANTERN_COOLDOWN_MS - 1);
    expect(unchanged.filter(Boolean)).toHaveLength(1);
    expect(unchanged[2]!.id).toBe(first.lantern!.id);

    const readyAgain = await light(stationId, {
      anonToken,
      now: start + LANTERN_COOLDOWN_MS,
      intentionId: "quiet",
    });
    expect(readyAgain.ok).toBe(true);
    expect(readyAgain.lantern!.intentionId).toBe("quiet");
  });

  it("lets another anonymous visitor light immediately on a different hook", async () => {
    const stationId = uniqueStation("lantern-visitors");
    const start = 5_000_000;
    const first = await light(stationId, { anonToken: "visitor-a", now: start, hookIndex: 9 });
    const second = await light(stationId, { anonToken: "visitor-b", now: start + 1, hookIndex: 10 });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(second.lantern!.hookIndex).toBe(10);

    const hooks = await getHooks(stationId, start + 2);
    expect(hooks[9]!.id).toBe(first.lantern!.id);
    expect(hooks[10]!.id).toBe(second.lantern!.id);
  });

  it("softens a lantern off the wall after three quiet hours", async () => {
    const stationId = uniqueStation("lantern-fade");
    const start = 6_000_000;
    const result = await light(stationId, { hookIndex: 1, now: start });
    expect(result.ok).toBe(true);

    const stillEmber = await getHooks(stationId, start + LANTERN_EMBER_FADE_MS - 1);
    expect(stillEmber[1]).not.toBeNull();

    const unlit = await getHooks(stationId, start + LANTERN_EMBER_FADE_MS + 1);
    expect(unlit.filter(Boolean)).toHaveLength(0);
  });

  it("rejects public party traffic so internal lantern endpoints stay private", async () => {
    const stationId = uniqueStation("lantern-private");
    const partyUrl = `http://example.com/parties/station/${encodeURIComponent(stationId)}/lanterns`;

    const publicRead = await SELF.fetch(partyUrl, { headers: clockHeaders(7_000_000) });
    expect(publicRead.status).toBe(404);

    const publicWrite = await SELF.fetch(partyUrl, {
      method: "POST",
      headers: { "content-type": "application/json", ...clockHeaders(7_000_000) },
      body: JSON.stringify({
        intentionId: "guidance",
        avatarStyle: STYLE,
        prayerWindow: "Iftar Glow",
        anonToken: "untrusted-public-visitor",
        hookIndex: 3,
      }),
    });
    expect(publicWrite.status).toBe(404);

    // No public request reached the Station wall or forged its clock.
    const hooks = await getHooks(stationId, 7_000_001);
    expect(hooks.filter(Boolean)).toHaveLength(0);
  });
});

interface OpenCourtyard {
  socket: WebSocket;
  messages: ServerMessage[];
  close: () => void;
}

async function openCourtyard(stationId: string, courtyardId?: string): Promise<OpenCourtyard> {
  const resolvedCourtyardId = courtyardId ?? `lantern-courtyard-${crypto.randomUUID()}`;
  const response = await SELF.fetch(
    `http://example.com/parties/courtyard/${encodeURIComponent(resolvedCourtyardId)}?station=${encodeURIComponent(stationId)}&bots=0`,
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
    close: () => socket!.close(1000, "test finished"),
  };
}

async function nextMessage(open: OpenCourtyard, type: ServerMessage["type"]): Promise<ServerMessage> {
  await vi.waitFor(
    () => expect(open.messages.some((message) => message.type === type)).toBe(true),
    { timeout: 5_000 },
  );
  const index = open.messages.findIndex((message) => message.type === type);
  return open.messages.splice(index, 1)[0];
}

describe("CourtyardDO lantern wall sync", () => {
  it("welcomes every visitor with sixteen hooks and broadcasts lit hook updates", async () => {
    const stationId = uniqueStation("lantern-ws");
    const first = await openCourtyard(stationId);
    const firstWelcome = (await nextMessage(first, "welcome")) as WelcomeMessage;
    expect(firstWelcome.lanterns).toHaveLength(LANTERN_HOOK_COUNT);
    expect(firstWelcome.lanterns.every((hook) => hook === null)).toBe(true);

    const second = await openCourtyard(stationId, firstWelcome.courtyardId);
    const secondWelcome = (await nextMessage(second, "welcome")) as WelcomeMessage;
    expect(secondWelcome.lanterns).toHaveLength(LANTERN_HOOK_COUNT);

    first.socket.send(
      JSON.stringify({
        type: "light_lantern",
        intentionId: "family",
        avatarStyle: STYLE,
        prayerWindow: "Suhoor Glow",
        anonToken: `ws-anon-${crypto.randomUUID()}`,
        hookIndex: 4,
      }),
    );

    const firstUpdate = await nextMessage(first, "lanterns");
    const secondUpdate = await nextMessage(second, "lanterns");
    for (const update of [firstUpdate, secondUpdate]) {
      expect(update.type).toBe("lanterns");
      if (update.type !== "lanterns") continue;
      expect(update.litHookIndex).toBe(4);
      expect(update.hooks).toHaveLength(LANTERN_HOOK_COUNT);
      const lit = update.hooks[4];
      expect(lit).toBeTruthy();
      expectZeroPii(lit!);
      const payload = JSON.stringify(update);
      expect(payload).not.toMatch(/displayName|userId|email|sessionToken|anonToken/i);
    }

    const late = await openCourtyard(stationId, firstWelcome.courtyardId);
    const lateWelcome = (await nextMessage(late, "welcome")) as WelcomeMessage;
    expect(lateWelcome.lanterns[4]?.intentionId).toBe("family");

    first.close();
    second.close();
    late.close();
  });
});
