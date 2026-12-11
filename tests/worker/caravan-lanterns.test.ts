/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF, env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import {
  AMEEN_BREATHING_GAP_MS,
  AMEEN_WINDOW_MS,
  LANTERN_COOLDOWN_MS,
  LANTERN_ROLLING_TTL_MS,
} from "../../src/shared/constants";
import { CARAVAN_COPY } from "../../src/shared/copy";
import type { AmeenWindowState, CaravanLantern } from "../../src/shared/types";
import type { Clock, Env } from "../../src/worker/env";
import { createWorker } from "../../src/worker/index";

const testEnv = env as unknown as Env;

const STYLE = { headwearId: 6, garmentId: 2, scarfId: 3, paletteId: 5 } as const;

interface AuthUserBody {
  userId: string;
  displayName: string | null;
  avatarStyle: unknown;
  caravanId: string | null;
}

interface CaravanMemberBody {
  userId: string;
  displayName: string;
  avatarStyle: unknown;
  slotIndex: number;
  avatarState: string;
  online: boolean;
  quietMode: boolean;
  isKeeper: boolean;
}

interface CaravanBody {
  caravanId: string;
  name: string;
  inviteCode: string;
  inviteExpiresAt: number;
  keeperUserId: string;
  members: CaravanMemberBody[];
  lanterns: CaravanLantern[];
}

interface SocketMessage {
  type: string;
  [key: string]: unknown;
}

function fakeClock(start = Date.now()): Clock & { advance(ms: number): void; set(now: number): void } {
  let now = start;
  return {
    now: () => now,
    advance(ms) {
      now += ms;
    },
    set(next) {
      now = next;
    },
  };
}

function uniqueEmail(): string {
  return `caravan-lanterns-${crypto.randomUUID()}@example.com`;
}

function post(path: string, body: unknown, cookie?: string): Request {
  return new Request(`http://example.com${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function signIn(
  worker: ReturnType<typeof createWorker>,
  displayName: string,
): Promise<{ user: AuthUserBody; cookie: string }> {
  const email = uniqueEmail();
  const requested = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
  const { demoCode } = (await requested.json()) as { demoCode: string };

  const verified = await worker.fetch(
    post("/api/auth/verify-code", { email, code: demoCode, avatarStyle: STYLE }),
    testEnv,
  );
  expect(verified.status).toBe(200);
  const cookie = verified.headers.get("set-cookie")!.split(";")[0];

  const named = await worker.fetch(
    new Request("http://example.com/api/auth/display-name", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ displayName }),
    }),
    testEnv,
  );
  expect(named.status).toBe(200);

  return {
    user: ((await named.json()) as { user: AuthUserBody }).user,
    cookie,
  };
}

async function createCaravan(
  worker: ReturnType<typeof createWorker>,
  cookie: string,
  name: string,
): Promise<CaravanBody> {
  const response = await worker.fetch(post("/api/caravans", { name }, cookie), testEnv);
  expect(response.status).toBe(200);
  return ((await response.json()) as { caravan: CaravanBody }).caravan;
}

async function joinCaravan(
  worker: ReturnType<typeof createWorker>,
  cookie: string,
  code: string,
  confirmSwitch = false,
): Promise<Response> {
  return worker.fetch(
    post(`/api/invites/${encodeURIComponent(code)}/join`, { confirmSwitch }, cookie),
    testEnv,
  );
}

interface OpenCaravanSocket {
  socket: WebSocket;
  messages: SocketMessage[];
  close: () => void;
}

async function openCaravanSocket(caravanId: string, cookie: string): Promise<OpenCaravanSocket> {
  const response = await SELF.fetch(
    `http://example.com/parties/caravan/${encodeURIComponent(caravanId)}`,
    { headers: { Upgrade: "websocket", cookie } },
  );
  expect(response.status).toBe(101);

  const socket = response.webSocket!;
  const messages: SocketMessage[] = [];
  socket.addEventListener("message", (event) => {
    messages.push(JSON.parse(String(event.data)) as SocketMessage);
  });
  socket.accept();

  return { socket, messages, close: () => socket.close(1000, "test finished") };
}

async function waitFor(
  open: OpenCaravanSocket,
  predicate: (message: SocketMessage) => boolean,
  timeout = 5_000,
): Promise<SocketMessage> {
  await vi.waitFor(() => expect(open.messages.some(predicate)).toBe(true), { timeout });
  const index = open.messages.findIndex(predicate);
  return open.messages.splice(index, 1)[0]!;
}

function lanternsOf(message: SocketMessage): CaravanLantern[] {
  return (message.lanterns ?? []) as CaravanLantern[];
}

async function injectClock(caravanId: string, clock: Clock): Promise<void> {
  const stub = testEnv.Caravan.get(testEnv.Caravan.idFromName(caravanId));
  await runInDurableObject(stub, (instance) => {
    (instance as unknown as { setClock(next: Clock): void }).setClock(clock);
  });
}

function light(
  open: OpenCaravanSocket,
  intentionId: string,
  prayerWindow = "Iftar Glow",
): void {
  open.socket.send(
    JSON.stringify({
      type: "light_lantern",
      intentionId,
      avatarStyle: STYLE,
      prayerWindow,
      anonToken: `anon-${crypto.randomUUID()}`,
    }),
  );
}

async function waitForLanterns(
  open: OpenCaravanSocket,
  predicate: (lanterns: CaravanLantern[]) => boolean,
): Promise<CaravanLantern[]> {
  const message = await waitFor(
    open,
    (candidate) => candidate.type === "caravan_lanterns" && predicate(lanternsOf(candidate)),
  );
  return lanternsOf(message);
}

async function waitForAmeen(
  open: OpenCaravanSocket,
  expected: "open" | "cleared",
): Promise<AmeenWindowState | null> {
  const message = await waitFor(
    open,
    (candidate) =>
      candidate.type === "ameen_window" &&
      (expected === "open" ? candidate.window !== null : candidate.window === null),
  );
  return message.window as AmeenWindowState | null;
}

async function runAlarm(caravanId: string): Promise<void> {
  const stub = testEnv.Caravan.get(testEnv.Caravan.idFromName(caravanId));
  await runDurableObjectAlarm(stub);
}

describe("CaravanDO named Dua Lanterns", () => {
  it("keeps one active lantern per member, replaces after fifteen minutes and expires after a day", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Amina");
    const caravan = await createCaravan(worker, keeper.cookie, "Lantern Circle");
    await injectClock(caravan.caravanId, clock);

    const open = await openCaravanSocket(caravan.caravanId, keeper.cookie);
    const welcome = await waitFor(open, (message) => message.type === "caravan_welcome");
    expect((welcome.caravan as CaravanBody).lanterns).toEqual([]);
    expect(welcome.ameenWindow).toBeNull();

    light(open, "peace");
    const firstList = await waitForLanterns(open, (lanterns) => lanterns.length === 1);
    const first = firstList[0]!;
    expect(first).toMatchObject({
      userId: keeper.user.userId,
      displayName: "Amina",
      avatarStyle: STYLE,
      intentionId: "peace",
      prayerWindow: "Iftar Glow",
      litAt: clock.now(),
    });
    expect(JSON.stringify(first)).not.toMatch(/lastSeenAt|last_seen_at/);
    await waitForAmeen(open, "open");

    // Fifteen quiet minutes later a fresh lantern replaces the old one cleanly.
    clock.advance(LANTERN_COOLDOWN_MS);
    light(open, "family");
    const replaced = await waitForLanterns(
      open,
      (lanterns) => lanterns.length === 1 && lanterns[0]!.intentionId === "family",
    );
    expect(replaced[0]!.id).not.toBe(first.id);
    expect(replaced[0]!.userId).toBe(keeper.user.userId);
    await waitForAmeen(open, "open");

    // A quick second light is answered with calm zero-guilt copy only.
    clock.advance(60_000);
    light(open, "guidance");
    const cooldown = await waitFor(open, (message) => message.type === "lantern_cooldown");
    expect(cooldown.message).toBe(CARAVAN_COPY.lanternCooldown);
    expect(open.messages.some((message) => message.type === "caravan_lanterns")).toBe(false);

    // A full day later the lantern has rested and is pruned on the next write.
    clock.advance(LANTERN_ROLLING_TTL_MS);
    open.socket.send(JSON.stringify({ type: "update_state", avatarState: "reading" }));
    const snapshot = await waitFor(open, (message) => message.type === "caravan_snapshot");
    expect((snapshot.caravan as CaravanBody).lanterns).toEqual([]);

    open.close();
  });

  it("wakes on the lantern day's own alarm and broadcasts the emptied rack without a write", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Amina");
    const caravan = await createCaravan(worker, keeper.cookie, "Resting Rack");
    await injectClock(caravan.caravanId, clock);

    const open = await openCaravanSocket(caravan.caravanId, keeper.cookie);
    await waitFor(open, (message) => message.type === "caravan_welcome");

    light(open, "peace");
    const [first] = await waitForLanterns(open, (lanterns) => lanterns.length === 1);
    const window = await waitForAmeen(open, "open");

    // Let the collective pause clear so the shared alarm is scheduled only by
    // the lantern day, then advance past the rolling TTL with no client write.
    clock.set(window!.expiresAt);
    await runAlarm(caravan.caravanId);
    await waitForAmeen(open, "cleared");

    clock.set(first!.litAt + LANTERN_ROLLING_TTL_MS);
    await runAlarm(caravan.caravanId);

    const emptied = await waitForLanterns(open, (lanterns) => lanterns.length === 0);
    expect(emptied).toEqual([]);

    open.close();
  });

  it("queues Ameen Windows FIFO, coalesces Say Ameen and re-kindles an older lantern without a window", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Amina");
    const companion = await signIn(worker, "Yusuf");
    const caravan = await createCaravan(worker, keeper.cookie, "Two Lanterns");
    expect((await joinCaravan(worker, companion.cookie, caravan.inviteCode)).status).toBe(200);
    await injectClock(caravan.caravanId, clock);

    const keeperSocket = await openCaravanSocket(caravan.caravanId, keeper.cookie);
    const companionSocket = await openCaravanSocket(caravan.caravanId, companion.cookie);
    await waitFor(keeperSocket, (message) => message.type === "caravan_welcome");
    await waitFor(companionSocket, (message) => message.type === "caravan_welcome");

    light(keeperSocket, "peace");
    const firstWindow = await waitForAmeen(keeperSocket, "open");
    await waitForAmeen(companionSocket, "open");
    expect(firstWindow).not.toBeNull();

    // A second member's lantern joins the wall but waits FIFO behind the pause.
    light(companionSocket, "family");
    const twoLanterns = await waitForLanterns(
      keeperSocket,
      (lanterns) => lanterns.length === 2,
    );
    expect(twoLanterns.map((lantern) => lantern.intentionId)).toEqual(["peace", "family"]);
    expect(keeperSocket.messages.some((message) => message.type === "ameen_window")).toBe(false);

    // Two simultaneous taps coalesce into one shared tier, never per-player data.
    const windowId = firstWindow!.id;
    const lanternId = firstWindow!.lanternId;
    keeperSocket.socket.send(JSON.stringify({ type: "say_ameen", windowId, lanternId }));
    companionSocket.socket.send(JSON.stringify({ type: "say_ameen", windowId, lanternId }));

    const resonance = await waitFor(
      keeperSocket,
      (message) => message.type === "ameen_resonance",
    );
    await waitFor(companionSocket, (message) => message.type === "ameen_resonance");
    expect(Object.keys(resonance).sort()).toEqual([
      "lanternId",
      "resonanceTier",
      "type",
      "windowId",
    ]);
    expect(resonance.resonanceTier).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(resonance)).not.toMatch(/userId|displayName|participants?|count|players?/i);

    // Close the first window, wait out the breathing gap, then surface the
    // second lantern in calm FIFO order.
    clock.set(firstWindow!.expiresAt);
    await runAlarm(caravan.caravanId);
    await waitForAmeen(keeperSocket, "cleared");
    await waitForAmeen(companionSocket, "cleared");

    clock.set(firstWindow!.expiresAt + AMEEN_BREATHING_GAP_MS);
    await runAlarm(caravan.caravanId);
    const secondWindow = await waitForAmeen(keeperSocket, "open");
    await waitForAmeen(companionSocket, "open");
    expect(secondWindow).not.toBeNull();
    expect(secondWindow!.lanternId).toBe(twoLanterns[1]!.id);
    expect(secondWindow!.startedAt).toBe(firstWindow!.expiresAt + AMEEN_BREATHING_GAP_MS);
    expect(secondWindow!.expiresAt - secondWindow!.startedAt).toBe(AMEEN_WINDOW_MS);

    // Let the queue drain completely before answering an older lantern.
    clock.set(secondWindow!.expiresAt);
    await runAlarm(caravan.caravanId);
    await waitForAmeen(keeperSocket, "cleared");
    await waitForAmeen(companionSocket, "cleared");

    // A quiet re-kindling shimmer travels, but no new Ameen Window opens.
    companionSocket.socket.send(
      JSON.stringify({ type: "rekindle_lantern", lanternId: twoLanterns[0]!.id }),
    );
    const rekindled = await waitFor(
      keeperSocket,
      (message) => message.type === "lantern_rekindled",
    );
    expect(rekindled.lanternId).toBe(twoLanterns[0]!.id);
    expect(keeperSocket.messages.some((message) => message.type === "ameen_window")).toBe(false);

    keeperSocket.close();
    companionSocket.close();
  });

  it("cleans a member's lantern on removal and on leaving for another Caravan", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Amina");
    const firstCompanion = await signIn(worker, "Yusuf");
    const secondCompanion = await signIn(worker, "Layla");
    const otherKeeper = await signIn(worker, "Other Keeper");

    const caravan = await createCaravan(worker, keeper.cookie, "Careful Circle");
    const other = await createCaravan(worker, otherKeeper.cookie, "Another Circle");
    expect((await joinCaravan(worker, firstCompanion.cookie, caravan.inviteCode)).status).toBe(200);
    expect((await joinCaravan(worker, secondCompanion.cookie, caravan.inviteCode)).status).toBe(200);
    await injectClock(caravan.caravanId, clock);

    const keeperSocket = await openCaravanSocket(caravan.caravanId, keeper.cookie);
    const firstSocket = await openCaravanSocket(caravan.caravanId, firstCompanion.cookie);
    const secondSocket = await openCaravanSocket(caravan.caravanId, secondCompanion.cookie);
    await waitFor(keeperSocket, (message) => message.type === "caravan_welcome");
    await waitFor(firstSocket, (message) => message.type === "caravan_welcome");
    await waitFor(secondSocket, (message) => message.type === "caravan_welcome");

    light(firstSocket, "healing");
    await waitForLanterns(
      keeperSocket,
      (lanterns) => lanterns.some((lantern) => lantern.userId === firstCompanion.user.userId),
    );
    light(secondSocket, "gratitude");
    await waitForLanterns(
      keeperSocket,
      (lanterns) =>
        lanterns.some((lantern) => lantern.userId === firstCompanion.user.userId) &&
        lanterns.some((lantern) => lantern.userId === secondCompanion.user.userId),
    );

    // Gently removing a member immediately clears their lantern.
    const removed = await worker.fetch(
      post(
        "/api/caravans/current/remove",
        { targetUserId: firstCompanion.user.userId, rotateInvite: false },
        keeper.cookie,
      ),
      testEnv,
    );
    expect(removed.status).toBe(200);
    const afterRemoval = await waitForLanterns(
      keeperSocket,
      (lanterns) => lanterns.every((lantern) => lantern.userId !== firstCompanion.user.userId),
    );
    expect(afterRemoval.map((lantern) => lantern.userId)).toEqual([
      secondCompanion.user.userId,
    ]);

    // Leaving for another Caravan also leaves no ghost lantern behind.
    const switched = await joinCaravan(
      worker,
      secondCompanion.cookie,
      other.inviteCode,
      true,
    );
    expect(switched.status).toBe(200);
    await waitForLanterns(keeperSocket, (lanterns) => lanterns.length === 0);

    keeperSocket.close();
    secondSocket.close();
  });
});
