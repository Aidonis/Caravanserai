/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import {
  LANTERN_EMBER_FADE_MS,
  LANTERN_ROLLING_TTL_MS,
} from "../../src/shared/constants";
import { LANTERN_HOOK_COUNT } from "../../src/shared/lanterns";
import type { AmeenWindowState, AvatarStyle, LanternOnWall, StationLantern } from "../../src/shared/types";
import type { ServerMessage, WelcomeMessage } from "../../src/shared/protocol";
import type { Clock, Env } from "../../src/worker/env";

const workerEnv = env as unknown as Env;
const STYLE: AvatarStyle = { headwearId: 2, garmentId: 1, scarfId: 3, paletteId: 4 };

const BOARD_KEYS = ["avatarStyle", "id", "intentionId", "litAt", "prayerWindow"].sort();

interface LanternResponse {
  ok: boolean;
  error?: string;
  message?: string;
  lantern?: LanternOnWall;
  hooks?: (LanternOnWall | null)[];
  board?: StationLantern[];
  replacedHookIndex?: number | null;
}

interface WallSnapshot {
  hooks: (LanternOnWall | null)[];
  board: StationLantern[];
}

function stationStub(stationId: string) {
  return workerEnv.Station.get(workerEnv.Station.idFromName(stationId));
}

function uniqueStation(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function clockHeaders(now?: number): Record<string, string> {
  return now === undefined ? {} : { "x-caravan-now": String(now) };
}

async function readWall(stationId: string, now?: number): Promise<WallSnapshot> {
  const response = await stationStub(stationId).fetch("https://station/lanterns", {
    headers: clockHeaders(now),
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as WallSnapshot;
  return { hooks: body.hooks, board: body.board };
}

async function light(
  stationId: string,
  options: { now: number; anonToken?: string; hookIndex?: number; courtyardId?: string },
): Promise<LanternResponse> {
  const response = await stationStub(stationId).fetch("https://station/lanterns", {
    method: "POST",
    headers: { "content-type": "application/json", ...clockHeaders(options.now) },
    body: JSON.stringify({
      intentionId: "family",
      avatarStyle: STYLE,
      prayerWindow: "Iftar Glow",
      anonToken: options.anonToken ?? `anon-${crypto.randomUUID()}`,
      ...(options.hookIndex === undefined ? {} : { hookIndex: options.hookIndex }),
      ...(options.courtyardId === undefined ? {} : { courtyardId: options.courtyardId }),
    }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as LanternResponse;
}

function expectZeroPiiBoard(rows: StationLantern[]): void {
  for (const row of rows) {
    expect(Object.keys(row).sort()).toEqual(BOARD_KEYS);
    const payload = JSON.stringify(row);
    expect(payload).not.toMatch(
      /displayName|display_name|userId|user_id|email|sessionToken|anonToken|hookIndex/i,
    );
  }
}

describe("StationDO 3-hour wall fade and rolling day board", () => {
  it("unlights a hook after three hours while the lantern rests on the day board", async () => {
    const stationId = uniqueStation("board-fade");
    const start = 10_000_000;
    const lit = await light(stationId, { now: start, hookIndex: 6, courtyardId: "courtyard-a" });
    expect(lit.ok).toBe(true);
    const lanternId = lit.lantern!.id;

    const ember = await readWall(stationId, start + LANTERN_EMBER_FADE_MS - 1);
    expect(ember.hooks[6]?.id).toBe(lanternId);

    const unlit = await readWall(stationId, start + LANTERN_EMBER_FADE_MS + 1);
    expect(unlit.hooks.filter(Boolean)).toHaveLength(0);
    expect(unlit.board.map((row) => row.id)).toContain(lanternId);

    const faded = await readWall(stationId, start + LANTERN_ROLLING_TTL_MS + 1);
    expect(faded.hooks.filter(Boolean)).toHaveLength(0);
    expect(faded.board).toHaveLength(0);
  });

  it("keeps the rolling board newest-first and evicts beyond fifty rows", async () => {
    const stationId = uniqueStation("board-cap");
    const start = 20_000_000;
    const litIds: string[] = [];

    for (let index = 0; index < 51; index++) {
      const result = await light(stationId, {
        now: start + index * 1_000,
        anonToken: `cap-visitor-${index}`,
        hookIndex: index % LANTERN_HOOK_COUNT,
      });
      expect(result.ok).toBe(true);
      litIds.push(result.lantern!.id);
    }

    const wall = await readWall(stationId, start + 51_000);
    expect(wall.board).toHaveLength(50);
    expect(wall.board[0]!.id).toBe(litIds[50]);
    expect(wall.board.some((row) => row.id === litIds[0])).toBe(false);
    expectZeroPiiBoard(wall.board);
  });

  it("drops a row from the board once it has rested a full day", async () => {
    const stationId = uniqueStation("board-ttl");
    const start = 30_000_000;
    await light(stationId, { now: start, hookIndex: 1 });
    await light(stationId, { now: start + LANTERN_ROLLING_TTL_MS + 10, hookIndex: 2 });

    const wall = await readWall(stationId, start + LANTERN_ROLLING_TTL_MS + 11);
    expect(wall.board).toHaveLength(1);
    expect(wall.board[0]!.litAt).toBe(start + LANTERN_ROLLING_TTL_MS + 10);
  });
});

interface OpenCourtyard {
  socket: WebSocket;
  messages: ServerMessage[];
  courtyardId: string;
  close: () => void;
}

async function openCourtyard(stationId: string, courtyardId?: string): Promise<OpenCourtyard> {
  const courtyard = courtyardId ?? `board-courtyard-${crypto.randomUUID()}`;
  const response = await SELF.fetch(
    `http://example.com/parties/courtyard/${encodeURIComponent(courtyard)}?station=${encodeURIComponent(stationId)}&bots=0`,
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
    courtyardId: courtyard,
    close: () => socket!.close(1000, "test finished"),
  };
}

async function setCourtyardClock(courtyardId: string, now: number): Promise<DurableObjectStub> {
  const stub = workerEnv.Courtyard.get(workerEnv.Courtyard.idFromName(courtyardId));
  await runInDurableObject(stub, (instance) => {
    (instance as unknown as { setClock(clock: Clock): void }).setClock({ now: () => now });
  });
  return stub;
}

async function take(
  open: OpenCourtyard,
  predicate: (message: ServerMessage) => boolean,
  timeout = 5_000,
  label = "message",
): Promise<ServerMessage> {
  await vi.waitFor(
    () => expect(open.messages.some(predicate), `waiting for ${label}`).toBe(true),
    { timeout },
  );
  return open.messages.splice(open.messages.findIndex(predicate), 1)[0]!;
}

async function nextWelcome(open: OpenCourtyard): Promise<WelcomeMessage> {
  return (await take(open, (message) => message.type === "welcome")) as WelcomeMessage;
}

function ameenWindows(open: OpenCourtyard): AmeenWindowState[] {
  return open.messages
    .filter((message) => message.type === "ameen_window")
    .map((message) => (message.type === "ameen_window" ? message.window : null))
    .filter((window): window is AmeenWindowState => window !== null);
}

describe("CourtyardDO silent cross-Courtyard lantern sync", () => {
  it("mirrors a sibling Courtyard's hook and board without opening an Ameen Window", async () => {
    const stationId = uniqueStation("board-sync");
    const origin = await openCourtyard(stationId);
    await nextWelcome(origin);
    const sibling = await openCourtyard(stationId, "sibling-courtyard");
    const siblingWelcome = await nextWelcome(sibling);
    expect(siblingWelcome.lanternBoard).toEqual([]);

    origin.socket.send(
      JSON.stringify({
        type: "light_lantern",
        intentionId: "family",
        avatarStyle: STYLE,
        prayerWindow: "Iftar Glow",
        anonToken: `sync-anon-${crypto.randomUUID()}`,
        hookIndex: 5,
      }),
    );

    const originUpdate = await take(
      origin,
      (message) => message.type === "lanterns" && message.litHookIndex === 5,
    );
    expect(originUpdate.type).toBe("lanterns");
    if (originUpdate.type === "lanterns") {
      expect(originUpdate.board).toHaveLength(1);
      expect(originUpdate.hooks[5]).not.toBeNull();
    }

    const siblingUpdate = await take(
      sibling,
      (message) => message.type === "lanterns" && message.litHookIndex === null,
    );
    expect(siblingUpdate.type).toBe("lanterns");
    if (siblingUpdate.type === "lanterns") {
      expect(siblingUpdate.hooks[5]?.intentionId).toBe("family");
      expect(siblingUpdate.board).toHaveLength(1);
      expect(siblingUpdate.board[0]!.id).toBe(originUpdate.type === "lanterns" ? originUpdate.hooks[5]!.id : "");
      expectZeroPiiBoard(siblingUpdate.board);
      expect(JSON.stringify(siblingUpdate)).not.toMatch(/displayName|userId|anonToken|email/i);
    }

    // The sibling silently reflects the wall and board; it never inherits the
    // origin Courtyard's collective pause.
    expect(ameenWindows(sibling)).toHaveLength(0);
    expect(ameenWindows(origin)).toHaveLength(1);

    origin.close();
    sibling.close();
  });

  it("clears wall hooks older than three hours when a Courtyard connects or refreshes", async () => {
    const stationId = uniqueStation("board-expire");
    const start = Date.now();
    const lit = await light(stationId, { now: start, hookIndex: 3 });
    expect(lit.ok).toBe(true);
    const lanternId = lit.lantern!.id;

    const courtyardId = `expire-courtyard-${crypto.randomUUID()}`;
    const expiredAt = start + LANTERN_EMBER_FADE_MS + 1;
    // The Station still holds a fresh hook (real clock) while this Courtyard's
    // own clock has moved past the three-hour wall life.
    const stub = await setCourtyardClock(courtyardId, expiredAt);

    const courtyard = await openCourtyard(stationId, courtyardId);
    const welcome = await nextWelcome(courtyard);
    expect(welcome.lanterns.filter(Boolean)).toHaveLength(0);
    expect(welcome.lanternBoard.map((row) => row.id)).toContain(lanternId);

    // A silent sibling refresh keeps a fresh hook and drops an expired one.
    const stale = { ...lit.lantern!, hookIndex: 3 };
    const fresh: LanternOnWall = {
      id: `fresh-${crypto.randomUUID()}`,
      hookIndex: 7,
      intentionId: "family",
      avatarStyle: STYLE,
      prayerWindow: "Iftar Glow",
      litAt: expiredAt - 1_000,
    };
    const hooks = new Array<LanternOnWall | null>(LANTERN_HOOK_COUNT).fill(null);
    hooks[3] = stale;
    hooks[7] = fresh;

    const response = await stub.fetch("https://courtyard/sync-lanterns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hooks, board: [] }),
    });
    expect(response.status).toBe(200);

    const refreshed = await take(
      courtyard,
      (message) => message.type === "lanterns" && message.litHookIndex === null,
      5_000,
      "pruned lantern sync",
    );
    expect(refreshed.type).toBe("lanterns");
    if (refreshed.type === "lanterns") {
      expect(refreshed.hooks[3]).toBeNull();
      expect(refreshed.hooks[7]?.id).toBe(fresh.id);
    }

    courtyard.close();
  });

  it("carries an older lantern's quiet re-kindling without a new Ameen Window", async () => {
    const stationId = uniqueStation("board-rekindle");
    const courtyardId = `rekindle-courtyard-${crypto.randomUUID()}`;
    const first = await openCourtyard(stationId, courtyardId);
    const companion = await openCourtyard(stationId, courtyardId);
    const sibling = await openCourtyard(stationId, "rekindle-sibling-courtyard");
    await nextWelcome(first);
    await nextWelcome(companion);
    await nextWelcome(sibling);

    first.socket.send(
      JSON.stringify({
        type: "light_lantern",
        intentionId: "quiet",
        avatarStyle: STYLE,
        prayerWindow: "Suhoor Glow",
        anonToken: `rekindle-anon-${crypto.randomUUID()}`,
        hookIndex: 9,
      }),
    );
    const update = await take(
      first,
      (message) => message.type === "lanterns" && message.litHookIndex === 9,
      5_000,
      "origin lanterns",
    );
    const lanternId = update.type === "lanterns" ? update.hooks[9]!.id : "";
    await take(
      companion,
      (message) => message.type === "lanterns" && message.litHookIndex === 9,
      5_000,
      "companion lanterns",
    );
    await take(
      sibling,
      (message) => message.type === "lanterns" && message.litHookIndex === null,
      5_000,
      "sibling lanterns",
    );

    // Drain the origin's live Ameen Window; it must not reopen on re-kindling.
    await take(
      first,
      (message) => message.type === "ameen_window" && message.window !== null,
      5_000,
      "origin ameen window",
    );
    first.messages.length = 0;
    companion.messages.length = 0;
    sibling.messages.length = 0;

    first.socket.send(JSON.stringify({ type: "rekindle_lantern", lanternId }));

    // A companion in the same Courtyard sees the quiet shimmer; the sender's
    // own client already shimmered locally, so no echo comes back.
    const rekindled = await take(
      companion,
      (message) => message.type === "lantern_rekindled",
      5_000,
      "rekindled shimmer",
    );
    expect(rekindled.type).toBe("lantern_rekindled");
    if (rekindled.type === "lantern_rekindled") {
      expect(rekindled.lanternId).toBe(lanternId);
    }

    // The answer stays local to one Courtyard: the sibling Courtyard receives
    // no shimmer and neither Courtyard opens another collective window.
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(first.messages.filter((message) => message.type === "lantern_rekindled")).toHaveLength(0);
    expect(sibling.messages.filter((message) => message.type === "lantern_rekindled")).toHaveLength(0);
    expect(ameenWindows(first)).toHaveLength(0);
    expect(ameenWindows(companion)).toHaveLength(0);
    expect(ameenWindows(sibling)).toHaveLength(0);

    first.close();
    companion.close();
    sibling.close();
  });
});
