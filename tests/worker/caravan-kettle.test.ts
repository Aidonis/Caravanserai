/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF, env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import { TEA_COALESCE_MS } from "../../src/shared/constants";
import { WELCOME_KETTLE_TTL_MS } from "../../src/shared/kettle";
import type { WelcomeKettleState } from "../../src/shared/kettle";
import type { Clock, Env } from "../../src/worker/env";
import { createWorker } from "../../src/worker/index";

const testEnv = env as unknown as Env;

const STYLE = { headwearId: 2, garmentId: 1, scarfId: 2, paletteId: 4 } as const;

interface AuthUserBody {
  userId: string;
  displayName: string | null;
  avatarStyle: unknown;
  caravanId: string | null;
}

interface CaravanBody {
  caravanId: string;
  name: string;
  inviteCode: string;
  keeperUserId: string;
  members: Array<{ userId: string; displayName: string; online: boolean }>;
}

interface SocketMessage {
  type: string;
  [key: string]: unknown;
}

interface OpenCaravanSocket {
  socket: WebSocket;
  messages: SocketMessage[];
  close: () => void;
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
  return `caravan-kettle-${crypto.randomUUID()}@example.com`;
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

async function injectClock(caravanId: string, clock: Clock): Promise<void> {
  const stub = testEnv.Caravan.get(testEnv.Caravan.idFromName(caravanId));
  await runInDurableObject(stub, (instance) => {
    (instance as unknown as { setClock(next: Clock): void }).setClock(clock);
  });
}

async function runAlarm(caravanId: string): Promise<boolean> {
  const stub = testEnv.Caravan.get(testEnv.Caravan.idFromName(caravanId));
  return runDurableObjectAlarm(stub);
}

function kettleOf(message: SocketMessage): WelcomeKettleState {
  return message.kettle as WelcomeKettleState;
}

function welcomeKettleOf(message: SocketMessage): WelcomeKettleState {
  return message.welcomeKettle as WelcomeKettleState;
}

async function openWelcome(
  caravanId: string,
  cookie: string,
): Promise<WelcomeKettleState> {
  const open = await openCaravanSocket(caravanId, cookie);
  const welcome = await waitFor(open, (message) => message.type === "caravan_welcome");
  const kettle = welcomeKettleOf(welcome);
  open.close();
  return kettle;
}

async function waitForAway(
  open: OpenCaravanSocket,
  userId: string,
): Promise<void> {
  await waitFor(
    open,
    (message) =>
      message.type === "caravan_snapshot" &&
      ((message.caravan as CaravanBody).members.find((member) => member.userId === userId)
        ?.online ?? true) === false,
  );
}

async function passTea(open: OpenCaravanSocket, observer?: OpenCaravanSocket): Promise<void> {
  open.socket.send(JSON.stringify({ type: "pass_tea" }));
  if (observer) await waitFor(observer, (message) => message.type === "tea_ripple");
}

async function kettleRows(caravanId: string): Promise<
  Array<{ recipient: string; senders: Array<{ userId: string; displayName: string; warmedAt: number }> }>
> {
  const stub = testEnv.Caravan.get(testEnv.Caravan.idFromName(caravanId));
  return runInDurableObject(stub, (_instance, state) => {
    const rows = state.storage.sql
      .exec<{ recipient_user_id: string; senders_json: string }>(
        "SELECT recipient_user_id, senders_json FROM welcome_kettle",
      )
      .toArray();
    return rows.map((row) => ({
      recipient: row.recipient_user_id,
      senders: JSON.parse(row.senders_json) as Array<{
        userId: string;
        displayName: string;
        warmedAt: number;
      }>,
    }));
  });
}

describe("CaravanDO Welcome Kettle", () => {
  it("warms only other away members for Pass Tea, never the sender or online companions, and never from Light Lantern", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const amina = await signIn(worker, "Amina");
    const tariq = await signIn(worker, "Tariq");
    const layla = await signIn(worker, "Layla");
    const caravan = await createCaravan(worker, amina.cookie, "Kettle Circle");
    expect((await joinCaravan(worker, tariq.cookie, caravan.inviteCode)).status).toBe(200);
    expect((await joinCaravan(worker, layla.cookie, caravan.inviteCode)).status).toBe(200);
    await injectClock(caravan.caravanId, clock);

    const aminaSocket = await openCaravanSocket(caravan.caravanId, amina.cookie);
    const tariqSocket = await openCaravanSocket(caravan.caravanId, tariq.cookie);
    const aminaWelcome = await waitFor(aminaSocket, (message) => message.type === "caravan_welcome");
    const tariqWelcome = await waitFor(tariqSocket, (message) => message.type === "caravan_welcome");
    expect(welcomeKettleOf(aminaWelcome)).toEqual({ tier: "idle", senders: [] });
    expect(welcomeKettleOf(tariqWelcome)).toEqual({ tier: "idle", senders: [] });

    await passTea(aminaSocket, tariqSocket);

    const afterTea = await kettleRows(caravan.caravanId);
    expect(afterTea).toHaveLength(1);
    expect(afterTea[0]!.recipient).toBe(layla.user.userId);
    expect(afterTea[0]!.senders).toEqual([
      { userId: amina.user.userId, displayName: "Amina", warmedAt: clock.now() },
    ]);
    // Another member never receives Layla's private host list.
    expect((await openWelcome(caravan.caravanId, amina.cookie)).tier).toBe("idle");
    expect((await openWelcome(caravan.caravanId, tariq.cookie)).tier).toBe("idle");

    // Light Lantern is a collective pause, never hospitality.
    aminaSocket.socket.send(
      JSON.stringify({
        type: "light_lantern",
        intentionId: "peace",
        avatarStyle: STYLE,
        prayerWindow: "Iftar Glow",
        anonToken: "anon-kettle-light",
      }),
    );
    await waitFor(aminaSocket, (message) => message.type === "caravan_lanterns");
    expect(await kettleRows(caravan.caravanId)).toEqual(afterTea);

    aminaSocket.close();
    tariqSocket.close();
  });

  it("coalesces rapid Pass Tea bursts into a single tea_ripple", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const amina = await signIn(worker, "Amina");
    const tariq = await signIn(worker, "Tariq");
    const caravan = await createCaravan(worker, amina.cookie, "Coalesced Tea");
    expect((await joinCaravan(worker, tariq.cookie, caravan.inviteCode)).status).toBe(200);
    await injectClock(caravan.caravanId, clock);

    const aminaSocket = await openCaravanSocket(caravan.caravanId, amina.cookie);
    const tariqSocket = await openCaravanSocket(caravan.caravanId, tariq.cookie);
    await waitFor(aminaSocket, (message) => message.type === "caravan_welcome");
    await waitFor(tariqSocket, (message) => message.type === "caravan_welcome");

    const ripples = () => tariqSocket.messages.filter((message) => message.type === "tea_ripple");
    for (let index = 0; index < 5; index++) {
      aminaSocket.socket.send(JSON.stringify({ type: "pass_tea" }));
    }
    await vi.waitFor(() => expect(ripples()).toHaveLength(1));

    // Nothing stays queued behind the coalescing window, however many taps landed.
    await new Promise((resolve) => setTimeout(resolve, TEA_COALESCE_MS * 2));
    expect(ripples()).toHaveLength(1);

    // A later gesture outside the window ripples once more.
    tariqSocket.messages.length = 0;
    aminaSocket.socket.send(JSON.stringify({ type: "pass_tea" }));
    await vi.waitFor(() => expect(ripples()).toHaveLength(1));

    aminaSocket.close();
    tariqSocket.close();
  });

  it("coalesces the six most recent unique hosts, updates a repeat host and evicts the oldest", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const names = ["Amina", "Tariq", "Yusuf", "Idris", "Layla", "Zayd", "Noor"];
    const senders: Array<{ user: AuthUserBody; cookie: string }> = [];
    for (const name of names) senders.push(await signIn(worker, name));
    const recipient = await signIn(worker, "Recipient");

    const keeper = senders[0]!;
    const caravan = await createCaravan(worker, keeper.cookie, "Coalescing Circle");
    for (const sender of [...senders.slice(1), recipient]) {
      expect((await joinCaravan(worker, sender.cookie, caravan.inviteCode)).status).toBe(200);
    }
    await injectClock(caravan.caravanId, clock);

    const sockets: OpenCaravanSocket[] = [];
    for (const sender of senders) {
      const open = await openCaravanSocket(caravan.caravanId, sender.cookie);
      await waitFor(open, (message) => message.type === "caravan_welcome");
      sockets.push(open);
    }

    for (const socket of sockets) {
      await passTea(socket, sockets[0]!);
      clock.advance(1_000);
    }

    const rows = await kettleRows(caravan.caravanId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.recipient).toBe(recipient.user.userId);
    expect(rows[0]!.senders.map((sender) => sender.displayName)).toEqual([
      "Noor",
      "Zayd",
      "Layla",
      "Idris",
      "Yusuf",
      "Tariq",
    ]);
    expect(rows[0]!.senders).toHaveLength(6);

    // A repeat host refreshes and moves to the front without duplicating.
    await passTea(sockets[6]!, sockets[0]!);
    const repeated = (await kettleRows(caravan.caravanId))[0]!;
    expect(repeated.senders).toHaveLength(6);
    expect(repeated.senders[0]!.displayName).toBe("Noor");
    expect(repeated.senders.filter((sender) => sender.userId === senders[6]!.user.userId)).toHaveLength(1);
    expect(repeated.senders[0]!.warmedAt).toBe(clock.now());

    for (const socket of sockets) socket.close();
  });

  it("derives the exact three qualitative tiers from one, two, three and four hosts", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const amina = await signIn(worker, "Amina");
    const tariq = await signIn(worker, "Tariq");
    const yusuf = await signIn(worker, "Yusuf");
    const idris = await signIn(worker, "Idris");
    const layla = await signIn(worker, "Layla");
    const caravan = await createCaravan(worker, amina.cookie, "Tier Circle");
    for (const sender of [tariq, yusuf, idris, layla]) {
      expect((await joinCaravan(worker, sender.cookie, caravan.inviteCode)).status).toBe(200);
    }
    await injectClock(caravan.caravanId, clock);

    const senders = [amina, tariq, yusuf, idris];
    const sockets: OpenCaravanSocket[] = [];
    for (const sender of senders) {
      const open = await openCaravanSocket(caravan.caravanId, sender.cookie);
      await waitFor(open, (message) => message.type === "caravan_welcome");
      sockets.push(open);
    }

    await passTea(sockets[0]!, sockets[1]!);
    expect((await openWelcome(caravan.caravanId, layla.cookie)).tier).toBe("gently_warm");
    await waitForAway(sockets[1]!, layla.user.userId);

    await passTea(sockets[1]!, sockets[0]!);
    expect((await openWelcome(caravan.caravanId, layla.cookie)).tier).toBe("steaming");
    await waitForAway(sockets[0]!, layla.user.userId);

    // A third unique host is still Steaming.
    await passTea(sockets[2]!, sockets[0]!);
    expect((await openWelcome(caravan.caravanId, layla.cookie)).tier).toBe("steaming");
    await waitForAway(sockets[0]!, layla.user.userId);

    // A fourth unique host moves the same kettle to Brimming.
    await passTea(sockets[3]!, sockets[0]!);
    expect((await openWelcome(caravan.caravanId, layla.cookie)).tier).toBe("brimming");

    for (const socket of sockets) socket.close();
  });

  it("silently expires warmth after forty-eight hours on the shared alarm and on reconnect", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const amina = await signIn(worker, "Amina");
    const layla = await signIn(worker, "Layla");
    const caravan = await createCaravan(worker, amina.cookie, "Resting Kettle");
    expect((await joinCaravan(worker, layla.cookie, caravan.inviteCode)).status).toBe(200);
    await injectClock(caravan.caravanId, clock);

    const aminaSocket = await openCaravanSocket(caravan.caravanId, amina.cookie);
    await waitFor(aminaSocket, (message) => message.type === "caravan_welcome");
    await passTea(aminaSocket, aminaSocket);
    expect((await kettleRows(caravan.caravanId))[0]!.senders).toHaveLength(1);

    clock.set(clock.now() + WELCOME_KETTLE_TTL_MS);
    expect(await runAlarm(caravan.caravanId)).toBe(true);
    expect(await kettleRows(caravan.caravanId)).toEqual([]);

    // No expiry notice ever travels; the returning member simply finds idle.
    expect(
      aminaSocket.messages.some((message) =>
        /expire|missed|last seen|hours? ago/i.test(JSON.stringify(message)),
      ),
    ).toBe(false);
    expect((await openWelcome(caravan.caravanId, layla.cookie)).tier).toBe("idle");

    // A reconnect prunes stale warmth even if the alarm was missed.
    await waitForAway(aminaSocket, layla.user.userId);
    await passTea(aminaSocket, aminaSocket);
    clock.set(clock.now() + WELCOME_KETTLE_TTL_MS);
    expect((await openWelcome(caravan.caravanId, layla.cookie)).tier).toBe("idle");

    aminaSocket.close();
  });

  it("clears the pending kettle on pour and confirms only the pouring member", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const amina = await signIn(worker, "Amina");
    const layla = await signIn(worker, "Layla");
    const caravan = await createCaravan(worker, amina.cookie, "Pour Circle");
    expect((await joinCaravan(worker, layla.cookie, caravan.inviteCode)).status).toBe(200);
    await injectClock(caravan.caravanId, clock);

    const aminaSocket = await openCaravanSocket(caravan.caravanId, amina.cookie);
    await waitFor(aminaSocket, (message) => message.type === "caravan_welcome");
    await passTea(aminaSocket, aminaSocket);

    const laylaSocket = await openCaravanSocket(caravan.caravanId, layla.cookie);
    const welcome = await waitFor(laylaSocket, (message) => message.type === "caravan_welcome");
    expect(welcomeKettleOf(welcome).senders.map((sender) => sender.displayName)).toEqual(["Amina"]);

    laylaSocket.socket.send(JSON.stringify({ type: "pour_kettle" }));
    const poured = await waitFor(laylaSocket, (message) => message.type === "kettle_poured");
    expect(kettleOf(poured)).toEqual({ tier: "idle", senders: [] });
    expect(await kettleRows(caravan.caravanId)).toEqual([]);

    laylaSocket.close();
    expect((await openWelcome(caravan.caravanId, layla.cookie)).tier).toBe("idle");
    aminaSocket.close();
  });

  it("cleans a removed recipient and scrubs a departing host's pending warmth", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const amina = await signIn(worker, "Amina");
    const tariq = await signIn(worker, "Tariq");
    const layla = await signIn(worker, "Layla");
    const otherKeeper = await signIn(worker, "Other Keeper");

    const caravan = await createCaravan(worker, amina.cookie, "Clean Kettle");
    const other = await createCaravan(worker, otherKeeper.cookie, "Other Circle");
    expect((await joinCaravan(worker, tariq.cookie, caravan.inviteCode)).status).toBe(200);
    expect((await joinCaravan(worker, layla.cookie, caravan.inviteCode)).status).toBe(200);
    await injectClock(caravan.caravanId, clock);

    const aminaSocket = await openCaravanSocket(caravan.caravanId, amina.cookie);
    const tariqSocket = await openCaravanSocket(caravan.caravanId, tariq.cookie);
    await waitFor(aminaSocket, (message) => message.type === "caravan_welcome");
    await waitFor(tariqSocket, (message) => message.type === "caravan_welcome");

    await passTea(aminaSocket, tariqSocket);
    await passTea(tariqSocket, aminaSocket);

    // Layla is online with a warm card open when Tariq departs.
    const laylaSocket = await openCaravanSocket(caravan.caravanId, layla.cookie);
    const laylaWelcome = await waitFor(
      laylaSocket,
      (message) => message.type === "caravan_welcome",
    );
    expect(
      welcomeKettleOf(laylaWelcome).senders.map((sender) => sender.displayName),
    ).toEqual(["Tariq", "Amina"]);

    // A departing host leaves no ghost warmth in anyone's live list.
    expect((await joinCaravan(worker, tariq.cookie, other.inviteCode, true)).status).toBe(200);
    const refreshed = await waitFor(
      laylaSocket,
      (message) =>
        message.type === "welcome_kettle" &&
        kettleOf(message).senders.every((sender) => sender.displayName !== "Tariq"),
    );
    expect(kettleOf(refreshed).senders.map((sender) => sender.displayName)).toEqual(["Amina"]);
    const afterDeparture = (await kettleRows(caravan.caravanId))[0]!;
    expect(afterDeparture.senders.map((sender) => sender.displayName)).toEqual(["Amina"]);

    // Removing the recipient clears their own pending kettle completely.
    const removed = await worker.fetch(
      post(
        "/api/caravans/current/remove",
        { targetUserId: layla.user.userId, rotateInvite: false },
        amina.cookie,
      ),
      testEnv,
    );
    expect(removed.status).toBe(200);
    expect(await kettleRows(caravan.caravanId)).toEqual([]);

    aminaSocket.close();
  });
});
