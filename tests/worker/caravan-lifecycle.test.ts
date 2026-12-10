/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF, env } from "cloudflare:test";
import { vi } from "vitest";
import { describe, expect, it } from "vitest";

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
}

function fakeClock(start = Date.now()): Clock & { advance(ms: number): void } {
  let now = start;
  return {
    now: () => now,
    advance(ms) {
      now += ms;
    },
  };
}

function uniqueEmail(): string {
  return `caravan-${crypto.randomUUID()}@example.com`;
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
  style: unknown = STYLE,
): Promise<{ user: AuthUserBody; cookie: string }> {
  const email = uniqueEmail();
  const requested = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
  const { demoCode } = (await requested.json()) as { demoCode: string };

  const verified = await worker.fetch(
    post("/api/auth/verify-code", { email, code: demoCode, avatarStyle: style }),
    testEnv,
  );
  expect(verified.status).toBe(200);

  const setCookie = verified.headers.get("set-cookie")!;
  const cookie = setCookie.split(";")[0];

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

function invitePath(code: string): string {
  return `/api/invites/${encodeURIComponent(code)}`;
}

async function joinCaravan(
  worker: ReturnType<typeof createWorker>,
  cookie: string,
  code: string,
  confirmSwitch = false,
): Promise<Response> {
  return worker.fetch(post(`${invitePath(code)}/join`, { confirmSwitch }, cookie), testEnv);
}


interface OpenCaravanSocket {
  socket: WebSocket;
  messages: Record<string, unknown>[];
  close: () => void;
}

async function openCaravanSocket(caravanId: string, cookie: string): Promise<OpenCaravanSocket> {
  const response = await SELF.fetch(`http://example.com/parties/caravan/${encodeURIComponent(caravanId)}`, {
    headers: { Upgrade: "websocket", cookie },
  });
  expect(response.status).toBe(101);

  const socket = response.webSocket!;
  const messages: Record<string, unknown>[] = [];
  socket.addEventListener("message", (event) => {
    messages.push(JSON.parse(String(event.data)) as Record<string, unknown>);
  });
  socket.accept();

  return {
    socket,
    messages,
    close: () => socket.close(1000, "test finished"),
  };
}

async function nextCaravanMessage(open: OpenCaravanSocket): Promise<Record<string, unknown>> {
  await vi.waitFor(() => expect(open.messages.length).toBeGreaterThan(0), { timeout: 5_000 });
  return open.messages.shift()!;
}

describe("Caravan creation", () => {
  it("creates a solo Caravan, seats the keeper, and records a single membership in D1", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const { user, cookie } = await signIn(worker, "Layla");

    const response = await worker.fetch(post("/api/caravans", { name: "  Lantern Circle  " }, cookie), testEnv);
    expect(response.status).toBe(200);

    const { caravan } = (await response.json()) as { caravan: CaravanBody };
    expect(caravan.name).toBe("Lantern Circle");
    expect(caravan.caravanId).toMatch(/^cav_[\w-]+$/);
    expect(caravan.keeperUserId).toBe(user.userId);
    expect(caravan.inviteCode.startsWith(`${caravan.caravanId}.`)).toBe(true);
    expect(caravan.inviteExpiresAt).toBe(clock.now() + 7 * 24 * 60 * 60 * 1000);
    expect(caravan.members).toHaveLength(1);
    expect(caravan.members[0]).toMatchObject({
      userId: user.userId,
      displayName: "Layla",
      avatarStyle: STYLE,
      slotIndex: 0,
      avatarState: "travelling",
      online: false,
      quietMode: false,
      isKeeper: true,
    });
    expect(Object.keys(caravan.members[0])).not.toContain("lastSeenAt");

    const stored = await testEnv.DB.prepare("SELECT caravan_id FROM users WHERE user_id = ?")
      .bind(user.userId)
      .first<{ caravan_id: string | null }>();
    expect(stored!.caravan_id).toBe(caravan.caravanId);

    const current = await worker.fetch(
      new Request("http://example.com/api/caravans/current", { headers: { cookie } }),
      testEnv,
    );
    expect(current.status).toBe(200);
    const currentBody = (await current.json()) as { caravan: CaravanBody };
    expect(currentBody.caravan.caravanId).toBe(caravan.caravanId);
    expect(currentBody.caravan.inviteCode).toBe(caravan.inviteCode);

    const anonymous = await worker.fetch(post("/api/caravans", { name: "Anon" }), testEnv);
    expect(anonymous.status).toBe(401);
  });
  it("enforces the 1-8 cap, refuses the ninth scanner, and previews availability without names or counts", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const caravan = await createCaravan(worker, keeper.cookie, "Desert Rose");

    const openPreview = await worker.fetch(
      new Request(`http://example.com${invitePath(caravan.inviteCode)}`),
      testEnv,
    );
    expect(openPreview.status).toBe(200);
    const openBody = (await openPreview.json()) as { caravanName: string; status: string };
    expect(openBody).toEqual({ caravanName: "Desert Rose", status: "open" });

    for (let index = 1; index < 8; index++) {
      const companion = await signIn(worker, `Companion ${index}`);
      const joined = await joinCaravan(worker, companion.cookie, caravan.inviteCode);
      expect(joined.status).toBe(200);
      const body = (await joined.json()) as { status: string; caravan: CaravanBody };
      expect(body.status).toBe("joined");
      expect(body.caravan.members).toHaveLength(index + 1);
    }

    const fullPreview = await worker.fetch(
      new Request(`http://example.com${invitePath(caravan.inviteCode)}`),
      testEnv,
    );
    const fullText = await fullPreview.text();
    expect((JSON.parse(fullText) as { status: string }).status).toBe("full");
    expect(Object.keys(JSON.parse(fullText) as Record<string, unknown>).sort()).toEqual([
      "caravanName",
      "status",
    ]);
    expect(fullText).not.toContain("Keeper");
    expect(fullText).not.toContain("Companion");
    expect(fullText).not.toMatch(/\b\d+\s*\/\s*\d+\b/);
    expect(fullText).not.toContain("members");

    const ninth = await signIn(worker, "Ninth");
    const refused = await joinCaravan(worker, ninth.cookie, caravan.inviteCode);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ status: "full", caravanName: "Desert Rose" });

    const stored = await testEnv.DB.prepare("SELECT caravan_id FROM users WHERE user_id = ?")
      .bind(ninth.user.userId)
      .first<{ caravan_id: string | null }>();
    expect(stored!.caravan_id).toBeNull();

    const current = await worker.fetch(
      new Request("http://example.com/api/caravans/current", { headers: { cookie: keeper.cookie } }),
      testEnv,
    );
    const currentBody = (await current.json()) as { caravan: CaravanBody };
    expect(currentBody.caravan.members).toHaveLength(8);
    for (const member of currentBody.caravan.members) {
      expect(Object.keys(member)).not.toContain("lastSeenAt");
    }
  });
  it("expires invite codes after seven days and lazily mints a fresh code when the Caravan is opened", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const caravan = await createCaravan(worker, keeper.cookie, "Seven Days");

    clock.advance(24 * 60 * 60 * 1000);
    const stillFresh = await worker.fetch(
      new Request("http://example.com/api/caravans/current", { headers: { cookie: keeper.cookie } }),
      testEnv,
    );
    expect(((await stillFresh.json()) as { caravan: CaravanBody }).caravan.inviteCode).toBe(
      caravan.inviteCode,
    );

    clock.advance(7 * 24 * 60 * 60 * 1000);
    const refreshed = await worker.fetch(
      new Request("http://example.com/api/caravans/current", { headers: { cookie: keeper.cookie } }),
      testEnv,
    );
    const refreshedBody = (await refreshed.json()) as { caravan: CaravanBody };
    const freshCode = refreshedBody.caravan.inviteCode;
    expect(freshCode).not.toBe(caravan.inviteCode);
    expect(freshCode.startsWith(`${caravan.caravanId}.`)).toBe(true);
    expect(refreshedBody.caravan.inviteExpiresAt).toBe(clock.now() + 7 * 24 * 60 * 60 * 1000);

    const expiredPreview = await worker.fetch(
      new Request(`http://example.com${invitePath(caravan.inviteCode)}`),
      testEnv,
    );
    expect(await expiredPreview.json()).toEqual({ caravanName: "Seven Days", status: "expired" });

    const freshPreview = await worker.fetch(
      new Request(`http://example.com${invitePath(freshCode)}`),
      testEnv,
    );
    expect(await freshPreview.json()).toEqual({ caravanName: "Seven Days", status: "open" });

    const companion = await signIn(worker, "Late Friend");
    const expiredJoin = await joinCaravan(worker, companion.cookie, caravan.inviteCode);
    expect(expiredJoin.status).toBe(410);
    expect(await expiredJoin.json()).toEqual({ status: "expired", caravanName: "Seven Days" });

    const freshJoin = await joinCaravan(worker, companion.cookie, freshCode);
    expect(freshJoin.status).toBe(200);
    expect(((await freshJoin.json()) as { status: string }).status).toBe("joined");
  });
  it("keeps one Caravan at a time, asks before switching, then leaves the old circle cleanly", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeperA = await signIn(worker, "Keeper A");
    const keeperB = await signIn(worker, "Keeper B");
    const traveller = await signIn(worker, "Traveller");

    const caravanA = await createCaravan(worker, keeperA.cookie, "First Circle");
    const caravanB = await createCaravan(worker, keeperB.cookie, "Second Circle");
    expect((await joinCaravan(worker, traveller.cookie, caravanA.inviteCode)).status).toBe(200);

    const prompt = await joinCaravan(worker, traveller.cookie, caravanB.inviteCode);
    expect(prompt.status).toBe(200);
    expect(await prompt.json()).toEqual({
      status: "confirm_switch",
      currentCaravanName: "First Circle",
      targetCaravanName: "Second Circle",
    });

    const unchanged = await testEnv.DB.prepare("SELECT caravan_id FROM users WHERE user_id = ?")
      .bind(traveller.user.userId)
      .first<{ caravan_id: string | null }>();
    expect(unchanged!.caravan_id).toBe(caravanA.caravanId);

    const switched = await joinCaravan(worker, traveller.cookie, caravanB.inviteCode, true);
    expect(switched.status).toBe(200);
    const switchedBody = (await switched.json()) as { status: string; caravan: CaravanBody };
    expect(switchedBody.status).toBe("joined");
    expect(switchedBody.caravan.name).toBe("Second Circle");
    expect(switchedBody.caravan.members.map((member) => member.displayName).sort()).toEqual([
      "Keeper B",
      "Traveller",
    ]);

    const moved = await testEnv.DB.prepare("SELECT caravan_id FROM users WHERE user_id = ?")
      .bind(traveller.user.userId)
      .first<{ caravan_id: string | null }>();
    expect(moved!.caravan_id).toBe(caravanB.caravanId);

    const oldCircle = await worker.fetch(
      new Request("http://example.com/api/caravans/current", { headers: { cookie: keeperA.cookie } }),
      testEnv,
    );
    const oldBody = (await oldCircle.json()) as { caravan: CaravanBody };
    expect(oldBody.caravan.members.map((member) => member.displayName)).toEqual(["Keeper A"]);

    const keeperSwitch = await joinCaravan(worker, keeperA.cookie, caravanB.inviteCode, true);
    expect(keeperSwitch.status).toBe(200);

    const nowInB = await worker.fetch(
      new Request("http://example.com/api/caravans/current", { headers: { cookie: keeperA.cookie } }),
      testEnv,
    );
    expect(((await nowInB.json()) as { caravan: CaravanBody }).caravan.name).toBe("Second Circle");

    const movedAgain = await testEnv.DB.prepare("SELECT caravan_id FROM users WHERE user_id = ?")
      .bind(keeperA.user.userId)
      .first<{ caravan_id: string | null }>();
    expect(movedAgain!.caravan_id).toBe(caravanB.caravanId);

    // The emptied first circle dissolves: its old invite link is no longer valid.
    const dissolved = await worker.fetch(
      new Request(`http://example.com${invitePath(caravanA.inviteCode)}`),
      testEnv,
    );
    expect(await dissolved.json()).toEqual({ caravanName: null, status: "expired" });
  });
  it("hands keeper duties to the earliest recently-seen member, then falls back to the freshest", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Handover Keeper");
    const caravan = await createCaravan(worker, keeper.cookie, "Handover Circle");

    clock.advance(60 * 60 * 1000);
    const first = await signIn(worker, "First Companion");
    expect((await joinCaravan(worker, first.cookie, caravan.inviteCode)).status).toBe(200);

    clock.advance(60 * 60 * 1000);
    const second = await signIn(worker, "Second Companion");
    expect((await joinCaravan(worker, second.cookie, caravan.inviteCode)).status).toBe(200);

    clock.advance(60 * 60 * 1000);
    const third = await signIn(worker, "Third Companion");
    expect((await joinCaravan(worker, third.cookie, caravan.inviteCode)).status).toBe(200);

    const nextKeeper = await signIn(worker, "Next Keeper");
    const target = await createCaravan(worker, nextKeeper.cookie, "Next Circle");
    expect((await joinCaravan(worker, keeper.cookie, target.inviteCode, true)).status).toBe(200);

    async function keeperOfOldCircle(): Promise<string> {
      const response = await worker.fetch(
        new Request("http://example.com/api/caravans/current", { headers: { cookie: first.cookie } }),
        testEnv,
      );
      const body = (await response.json()) as { caravan: CaravanBody };
      return body.caravan.keeperUserId;
    }

    expect(await keeperOfOldCircle()).toBe(first.user.userId);

    // After everyone has rested for more than seven days, the freshest member
    // inherits instead of the earliest-joined one.
    clock.advance(8 * 24 * 60 * 60 * 1000);
    const thirdKeeper = await signIn(worker, "Third Keeper");
    const targetAfterRest = await createCaravan(worker, thirdKeeper.cookie, "After Rest");
    expect((await joinCaravan(worker, first.cookie, targetAfterRest.inviteCode, true)).status).toBe(200);

    const handover = await worker.fetch(
      new Request("http://example.com/api/caravans/current", { headers: { cookie: second.cookie } }),
      testEnv,
    );
    const handoverBody = (await handover.json()) as { caravan: CaravanBody };
    expect(handoverBody.caravan.keeperUserId).toBe(third.user.userId);
    expect(
      handoverBody.caravan.members.find((member) => member.userId === third.user.userId)?.isKeeper,
    ).toBe(true);
  });
  it("carries Avatar State and Quiet Mode over a live Caravan socket without ever exposing lastSeenAt", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const caravan = await createCaravan(worker, keeper.cookie, "Night Watch");

    const keeperSocket = await openCaravanSocket(caravan.caravanId, keeper.cookie);
    const welcome = await nextCaravanMessage(keeperSocket);
    expect(welcome.type).toBe("caravan_welcome");
    expect(welcome.selfUserId).toBe(keeper.user.userId);

    const welcomeCaravan = welcome.caravan as CaravanBody;
    expect(welcomeCaravan.name).toBe("Night Watch");
    expect(welcomeCaravan.members).toHaveLength(1);
    expect(welcomeCaravan.members[0].online).toBe(true);
    expect(JSON.stringify(welcome)).not.toMatch(/lastSeenAt|last_seen_at/);

    keeperSocket.socket.send(
      JSON.stringify({
        type: "identify",
        avatarStyle: STYLE,
        avatarState: "reading",
        quietMode: true,
      }),
    );

    const identified = await nextCaravanMessage(keeperSocket);
    expect(identified.type).toBe("caravan_snapshot");
    const identifiedCaravan = identified.caravan as CaravanBody;
    expect(identifiedCaravan.members[0].avatarState).toBe("reading");
    expect(identifiedCaravan.members[0].quietMode).toBe(true);
    expect(JSON.stringify(identified)).not.toMatch(/lastSeenAt|last_seen_at/);

    const companion = await signIn(worker, "Companion");
    expect((await joinCaravan(worker, companion.cookie, caravan.inviteCode)).status).toBe(200);
    const companionSocket = await openCaravanSocket(caravan.caravanId, companion.cookie);
    const companionWelcome = await nextCaravanMessage(companionSocket);
    const present = companionWelcome.caravan as CaravanBody;
    expect(present.members).toHaveLength(2);
    expect(present.members.every((member) => member.online)).toBe(true);

    const keeperSeesJoin = await nextCaravanMessage(keeperSocket);
    const keeperView = keeperSeesJoin.caravan as CaravanBody;
    expect(keeperView.members.map((member) => member.displayName).sort()).toEqual([
      "Companion",
      "Keeper",
    ]);

    companionSocket.close();
    await vi.waitFor(
      async () => {
        const message = await nextCaravanMessage(keeperSocket);
        const view = message.caravan as CaravanBody;
        const companionMember = view.members.find((member) => member.displayName === "Companion");
        expect(companionMember?.online).toBe(false);
      },
      { timeout: 5_000 },
    );

    keeperSocket.close();
  });
  it("refuses a signed-in outsider who guesses the Caravan room without an invite", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const outsider = await signIn(worker, "Outsider");
    const caravan = await createCaravan(worker, keeper.cookie, "Private Circle");

    const response = await SELF.fetch(
      `http://example.com/parties/caravan/${encodeURIComponent(caravan.caravanId)}`,
      { headers: { Upgrade: "websocket", cookie: outsider.cookie } },
    );
    expect(response.status).toBe(101);
    const socket = response.webSocket!;
    const closed = new Promise<number>((resolve) => {
      socket.addEventListener("close", (event) => resolve(event.code));
    });
    socket.accept();
    await expect(closed).resolves.toBe(4005);

    const current = await worker.fetch(
      new Request("http://example.com/api/caravans/current", { headers: { cookie: keeper.cookie } }),
      testEnv,
    );
    const currentBody = (await current.json()) as { caravan: CaravanBody };
    expect(currentBody.caravan.members.map((member) => member.displayName)).toEqual(["Keeper"]);
  });
});
