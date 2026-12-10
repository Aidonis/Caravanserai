/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF, env, runInDurableObject } from "cloudflare:test";
import { vi } from "vitest";
import { describe, expect, it } from "vitest";

import { handleCaravanRequest } from "../../src/worker/caravans";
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

interface PendingHandoffBody {
  targetUserId: string;
  offeredAt: number;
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
  pendingKeeperHandoff: PendingHandoffBody | null;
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
  return `caravan-gov-${crypto.randomUUID()}@example.com`;
}

function request(
  path: string,
  method: string,
  body: unknown,
  cookie?: string,
): Request {
  return new Request(`http://example.com${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function signIn(
  worker: ReturnType<typeof createWorker>,
  displayName: string,
): Promise<{ user: AuthUserBody; cookie: string }> {
  const email = uniqueEmail();
  const requested = await worker.fetch(request("/api/auth/request-code", "POST", { email }), testEnv);
  const { demoCode } = (await requested.json()) as { demoCode: string };

  const verified = await worker.fetch(
    request("/api/auth/verify-code", "POST", { email, code: demoCode, avatarStyle: STYLE }),
    testEnv,
  );
  expect(verified.status).toBe(200);
  const cookie = verified.headers.get("set-cookie")!.split(";")[0];

  const named = await worker.fetch(
    request("/api/auth/display-name", "PATCH", { displayName }, cookie),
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
  const response = await worker.fetch(request("/api/caravans", "POST", { name }, cookie), testEnv);
  expect(response.status).toBe(200);
  return ((await response.json()) as { caravan: CaravanBody }).caravan;
}

async function freshCaravan(
  worker: ReturnType<typeof createWorker>,
  cookie: string,
): Promise<CaravanBody> {
  const response = await worker.fetch(request("/api/caravans/current", "GET", undefined, cookie), testEnv);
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
    request(`/api/invites/${encodeURIComponent(code)}/join`, "POST", { confirmSwitch }, cookie),
    testEnv,
  );
}

interface OpenCaravanSocket {
  socket: WebSocket;
  messages: Record<string, unknown>[];
  close: () => void;
}

async function openCaravanSocket(caravanId: string, cookie: string): Promise<OpenCaravanSocket> {
  const response = await SELF.fetch(
    `http://example.com/parties/caravan/${encodeURIComponent(caravanId)}`,
    { headers: { Upgrade: "websocket", cookie } },
  );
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

describe("Caravan Keeper governance", () => {
  it("lets only the Keeper rename the Caravan within 1-40 trimmed characters", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const companion = await signIn(worker, "Companion");
    const caravan = await createCaravan(worker, keeper.cookie, "Lantern Circle");
    expect((await joinCaravan(worker, companion.cookie, caravan.inviteCode)).status).toBe(200);

    const anonymous = await worker.fetch(
      request("/api/caravans/current/name", "PATCH", { name: "Anonymous Circle" }),
      testEnv,
    );
    expect(anonymous.status).toBe(401);

    const forbidden = await worker.fetch(
      request("/api/caravans/current/name", "PATCH", { name: "Companion Circle" }, companion.cookie),
      testEnv,
    );
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ ok: false, error: "keeper_only" });

    const blank = await worker.fetch(
      request("/api/caravans/current/name", "PATCH", { name: "   " }, keeper.cookie),
      testEnv,
    );
    expect(blank.status).toBe(400);

    const atLimit = "x".repeat(40);
    const accepted = await worker.fetch(
      request("/api/caravans/current/name", "PATCH", { name: atLimit }, keeper.cookie),
      testEnv,
    );
    expect(accepted.status).toBe(200);
    expect(((await accepted.json()) as { caravan: CaravanBody }).caravan.name).toBe(atLimit);

    const tooLong = "x".repeat(41);
    const long = await worker.fetch(
      request("/api/caravans/current/name", "PATCH", { name: tooLong }, keeper.cookie),
      testEnv,
    );
    expect(long.status).toBe(400);

    // The old duplicate /rename alias is gone; only /name routes the action.
    const legacyRoute = await handleCaravanRequest(
      request("/api/caravans/current/rename", "PATCH", { name: "Legacy Circle" }, keeper.cookie),
      testEnv,
      { clock },
    );
    expect(legacyRoute).toBeNull();

    const keeperSocket = await openCaravanSocket(caravan.caravanId, keeper.cookie);
    const liveWelcome = await nextCaravanMessage(keeperSocket);
    expect(liveWelcome.type).toBe("caravan_welcome");
    expect(JSON.stringify(liveWelcome)).not.toMatch(/lastSeenAt|last_seen_at/);

    const renamed = await worker.fetch(
      request("/api/caravans/current/name", "PATCH", { name: "  Moonlit Circle  " }, keeper.cookie),
      testEnv,
    );
    expect(renamed.status).toBe(200);
    const renamedBody = (await renamed.json()) as { caravan: CaravanBody };
    expect(renamedBody.caravan.name).toBe("Moonlit Circle");
    expect(JSON.stringify(renamedBody)).not.toMatch(/lastSeenAt|last_seen_at/);

    const liveSnapshot = await nextCaravanMessage(keeperSocket);
    expect(liveSnapshot.type).toBe("caravan_snapshot");
    expect(JSON.stringify(liveSnapshot)).not.toMatch(/lastSeenAt|last_seen_at/);
    keeperSocket.close();

    const companionView = await freshCaravan(worker, companion.cookie);
    expect(companionView.name).toBe("Moonlit Circle");
    expect(JSON.stringify(companionView)).not.toMatch(/lastSeenAt|last_seen_at/);
  });

  it("uses one 40-character name limit for creation", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const creator = await signIn(worker, "Creator");

    const tooLong = await worker.fetch(
      request("/api/caravans", "POST", { name: "x".repeat(41) }, creator.cookie),
      testEnv,
    );
    expect(tooLong.status).toBe(400);

    const caravan = await createCaravan(worker, creator.cookie, "x".repeat(40));
    expect(caravan.name).toHaveLength(40);
  });

  it("rotates the seven-day invite link immediately for the Keeper only", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const companion = await signIn(worker, "Companion");
    const caravan = await createCaravan(worker, keeper.cookie, "Fresh Link");
    expect((await joinCaravan(worker, companion.cookie, caravan.inviteCode)).status).toBe(200);

    const forbidden = await worker.fetch(
      request("/api/caravans/current/invite/rotate", "POST", {}, companion.cookie),
      testEnv,
    );
    expect(forbidden.status).toBe(403);

    clock.advance(60 * 60 * 1000);
    const rotated = await worker.fetch(
      request("/api/caravans/current/invite/rotate", "POST", {}, keeper.cookie),
      testEnv,
    );
    expect(rotated.status).toBe(200);
    const rotatedBody = (await rotated.json()) as { caravan: CaravanBody };
    expect(rotatedBody.caravan.inviteCode).not.toBe(caravan.inviteCode);
    expect(rotatedBody.caravan.inviteCode.startsWith(`${caravan.caravanId}.`)).toBe(true);
    expect(rotatedBody.caravan.inviteExpiresAt).toBe(clock.now() + 7 * 24 * 60 * 60 * 1000);

    const stalePreview = await worker.fetch(
      new Request(`http://example.com/api/invites/${encodeURIComponent(caravan.inviteCode)}`),
      testEnv,
    );
    expect(await stalePreview.json()).toEqual({ caravanName: "Fresh Link", status: "expired" });

    const freshPreview = await worker.fetch(
      new Request(`http://example.com/api/invites/${encodeURIComponent(rotatedBody.caravan.inviteCode)}`),
      testEnv,
    );
    expect(await freshPreview.json()).toEqual({ caravanName: "Fresh Link", status: "open" });
  });

  it("revokes the invite link without minting a replacement until the Keeper asks for one", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const companion = await signIn(worker, "Companion");
    const caravan = await createCaravan(worker, keeper.cookie, "Closed Circle");
    expect((await joinCaravan(worker, companion.cookie, caravan.inviteCode)).status).toBe(200);

    const forbidden = await worker.fetch(
      request("/api/caravans/current/invite/revoke", "POST", {}, companion.cookie),
      testEnv,
    );
    expect(forbidden.status).toBe(403);

    const revoked = await worker.fetch(
      request("/api/caravans/current/invite/revoke", "POST", {}, keeper.cookie),
      testEnv,
    );
    expect(revoked.status).toBe(200);
    const revokedBody = (await revoked.json()) as { caravan: CaravanBody };
    expect(revokedBody.caravan.inviteCode).toBe("");
    expect(revokedBody.caravan.inviteExpiresAt).toBe(0);
    expect(JSON.stringify(revokedBody)).not.toMatch(/lastSeenAt|last_seen_at/);

    // Opening the Caravan again must not silently mint a replacement code.
    const current = await freshCaravan(worker, keeper.cookie);
    expect(current.inviteCode).toBe("");
    expect(current.inviteExpiresAt).toBe(0);

    const oldPreview = await worker.fetch(
      new Request(`http://example.com/api/invites/${encodeURIComponent(caravan.inviteCode)}`),
      testEnv,
    );
    expect(await oldPreview.json()).toEqual({ caravanName: "Closed Circle", status: "expired" });

    const late = await signIn(worker, "Late Member");
    const expiredJoin = await joinCaravan(worker, late.cookie, caravan.inviteCode);
    expect(expiredJoin.status).toBe(410);

    const recreated = await worker.fetch(
      request("/api/caravans/current/invite/rotate", "POST", {}, keeper.cookie),
      testEnv,
    );
    expect(recreated.status).toBe(200);
    const recreatedBody = (await recreated.json()) as { caravan: CaravanBody };
    expect(recreatedBody.caravan.inviteCode).not.toBe("");
    expect(recreatedBody.caravan.inviteCode.startsWith(`${caravan.caravanId}.`)).toBe(true);
    expect((await joinCaravan(worker, late.cookie, recreatedBody.caravan.inviteCode)).status).toBe(200);
  });

  it("offers, cancels, declines and accepts a single pending Keeper handoff", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const first = await signIn(worker, "First Companion");
    const second = await signIn(worker, "Second Companion");
    const caravan = await createCaravan(worker, keeper.cookie, "Handoff Circle");
    expect((await joinCaravan(worker, first.cookie, caravan.inviteCode)).status).toBe(200);
    expect((await joinCaravan(worker, second.cookie, caravan.inviteCode)).status).toBe(200);

    const selfOffer = await worker.fetch(
      request("/api/caravans/current/handoff", "POST", { targetUserId: keeper.user.userId }, keeper.cookie),
      testEnv,
    );
    expect(selfOffer.status).toBe(400);

    const outsiderOffer = await worker.fetch(
      request("/api/caravans/current/handoff", "POST", { targetUserId: "usr_outsider" }, keeper.cookie),
      testEnv,
    );
    expect(outsiderOffer.status).toBe(404);

    const forbidden = await worker.fetch(
      request("/api/caravans/current/handoff", "POST", { targetUserId: second.user.userId }, first.cookie),
      testEnv,
    );
    expect(forbidden.status).toBe(403);

    const offered = await worker.fetch(
      request("/api/caravans/current/handoff", "POST", { targetUserId: first.user.userId }, keeper.cookie),
      testEnv,
    );
    expect(offered.status).toBe(200);
    const offeredBody = (await offered.json()) as { caravan: CaravanBody };
    expect(offeredBody.caravan.pendingKeeperHandoff).toEqual({
      targetUserId: first.user.userId,
      offeredAt: clock.now(),
    });
    expect(offeredBody.caravan.keeperUserId).toBe(keeper.user.userId);

    const wrongAnswer = await worker.fetch(
      request("/api/caravans/current/handoff/respond", "POST", { accept: true }, second.cookie),
      testEnv,
    );
    expect(wrongAnswer.status).toBe(403);

    const declined = await worker.fetch(
      request("/api/caravans/current/handoff/respond", "POST", { accept: false }, first.cookie),
      testEnv,
    );
    expect(declined.status).toBe(200);
    const declinedBody = (await declined.json()) as { caravan: CaravanBody };
    expect(declinedBody.caravan.pendingKeeperHandoff).toBeNull();
    expect(declinedBody.caravan.keeperUserId).toBe(keeper.user.userId);

    await worker.fetch(
      request("/api/caravans/current/handoff", "POST", { targetUserId: first.user.userId }, keeper.cookie),
      testEnv,
    );
    const cancelled = await worker.fetch(
      request("/api/caravans/current/handoff", "DELETE", {}, keeper.cookie),
      testEnv,
    );
    expect(cancelled.status).toBe(200);
    expect(((await cancelled.json()) as { caravan: CaravanBody }).caravan.pendingKeeperHandoff).toBeNull();

    await worker.fetch(
      request("/api/caravans/current/handoff", "POST", { targetUserId: first.user.userId }, keeper.cookie),
      testEnv,
    );
    const accepted = await worker.fetch(
      request("/api/caravans/current/handoff/respond", "POST", { accept: true }, first.cookie),
      testEnv,
    );
    expect(accepted.status).toBe(200);
    const acceptedBody = (await accepted.json()) as { caravan: CaravanBody };
    expect(acceptedBody.caravan.keeperUserId).toBe(first.user.userId);
    expect(acceptedBody.caravan.pendingKeeperHandoff).toBeNull();
    expect(
      acceptedBody.caravan.members.find((member) => member.userId === first.user.userId)?.isKeeper,
    ).toBe(true);
    expect(JSON.stringify(acceptedBody)).not.toMatch(/lastSeenAt|last_seen_at/);

    const oldKeeperRename = await worker.fetch(
      request("/api/caravans/current/name", "PATCH", { name: "Old Keeper Circle" }, keeper.cookie),
      testEnv,
    );
    expect(oldKeeperRename.status).toBe(403);

    const newKeeperRename = await worker.fetch(
      request("/api/caravans/current/name", "PATCH", { name: "First Circle" }, first.cookie),
      testEnv,
    );
    expect(newKeeperRename.status).toBe(200);
  });

  it("gently removes a member: clears D1, rotates the link by default, cleans lantern/kettle and sends calm copy", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const companion = await signIn(worker, "Companion");
    const caravan = await createCaravan(worker, keeper.cookie, "Gentle Circle");
    expect((await joinCaravan(worker, companion.cookie, caravan.inviteCode)).status).toBe(200);

    const companionSocket = await openCaravanSocket(caravan.caravanId, companion.cookie);
    await nextCaravanMessage(companionSocket);

    const stub = testEnv.Caravan.get(testEnv.Caravan.idFromName(caravan.caravanId));
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        "INSERT INTO caravan_lanterns (user_id, intention_id, prayer_window, lit_at) VALUES (?, ?, ?, ?)",
        companion.user.userId,
        "peace",
        "Iftar Glow",
        clock.now(),
      );
      state.storage.sql.exec(
        "INSERT INTO welcome_kettle (recipient_user_id, senders_json, updated_at) VALUES (?, ?, ?)",
        companion.user.userId,
        JSON.stringify(["Keeper"]),
        clock.now(),
      );
      state.storage.sql.exec(
        "INSERT INTO welcome_kettle (recipient_user_id, senders_json, updated_at) VALUES (?, ?, ?)",
        keeper.user.userId,
        JSON.stringify(["Companion", "Kind Soul"]),
        clock.now(),
      );
    });

    const forbidden = await worker.fetch(
      request(
        "/api/caravans/current/remove",
        "POST",
        { targetUserId: companion.user.userId },
        companion.cookie,
      ),
      testEnv,
    );
    expect(forbidden.status).toBe(403);

    const selfRemoval = await worker.fetch(
      request(
        "/api/caravans/current/remove",
        "POST",
        { targetUserId: keeper.user.userId },
        keeper.cookie,
      ),
      testEnv,
    );
    expect(selfRemoval.status).toBe(400);

    const removed = await worker.fetch(
      request(
        "/api/caravans/current/remove",
        "POST",
        { targetUserId: companion.user.userId },
        keeper.cookie,
      ),
      testEnv,
    );
    expect(removed.status).toBe(200);
    const removedBody = (await removed.json()) as { caravan: CaravanBody; removedUserId: string };
    expect(removedBody.removedUserId).toBe(companion.user.userId);
    expect(removedBody.caravan.members.map((member) => member.displayName)).toEqual(["Keeper"]);
    expect(removedBody.caravan.inviteCode).not.toBe(caravan.inviteCode);
    expect(removedBody.caravan.inviteExpiresAt).toBe(clock.now() + 7 * 24 * 60 * 60 * 1000);
    expect(JSON.stringify(removedBody)).not.toMatch(/lastSeenAt|last_seen_at/);

    const departure = await nextCaravanMessage(companionSocket);
    expect(departure.type).toBe("caravan_removed");
    expect(departure.caravanName).toBe("Gentle Circle");
    expect(departure.message).toBe(
      "You're no longer travelling with Gentle Circle — you can start or join another Caravan anytime",
    );
    expect(String(departure.message)).not.toMatch(/kicked|banned/i);
    companionSocket.close();

    const stored = await testEnv.DB.prepare(
      "SELECT caravan_id, removed_caravan_name FROM users WHERE user_id = ?",
    )
      .bind(companion.user.userId)
      .first<{ caravan_id: string | null; removed_caravan_name: string | null }>();
    expect(stored!.caravan_id).toBeNull();
    // The live socket already received the calm copy, so no queued notice.
    expect(stored!.removed_caravan_name).toBeNull();

    const cleaned = await runInDurableObject(stub, (_instance, state) => ({
      lanterns: state.storage.sql
        .exec<{ count: number }>("SELECT COUNT(*) AS count FROM caravan_lanterns")
        .one().count,
      removedKettle: state.storage.sql
        .exec<{ count: number }>(
          "SELECT COUNT(*) AS count FROM welcome_kettle WHERE recipient_user_id = ?",
          companion.user.userId,
        )
        .one().count,
      keeperSenders: state.storage.sql
        .exec<{ senders_json: string }>(
          "SELECT senders_json FROM welcome_kettle WHERE recipient_user_id = ?",
          keeper.user.userId,
        )
        .one().senders_json,
    }));
    expect(cleaned.lanterns).toBe(0);
    expect(cleaned.removedKettle).toBe(0);
    // The departing member's Display Name is scrubbed from other kettles.
    expect(JSON.parse(cleaned.keeperSenders)).toEqual(["Kind Soul"]);

    const stalePreview = await worker.fetch(
      new Request(`http://example.com/api/invites/${encodeURIComponent(caravan.inviteCode)}`),
      testEnv,
    );
    expect(await stalePreview.json()).toEqual({ caravanName: "Gentle Circle", status: "expired" });

    // A second removal can opt out of rotation by passing rotateInvite: false.
    const late = await signIn(worker, "Late Companion");
    const current = await freshCaravan(worker, keeper.cookie);
    expect((await joinCaravan(worker, late.cookie, current.inviteCode)).status).toBe(200);
    const joined = await freshCaravan(worker, keeper.cookie);
    const unrotated = await worker.fetch(
      request(
        "/api/caravans/current/remove",
        "POST",
        { targetUserId: late.user.userId, rotateInvite: false },
        keeper.cookie,
      ),
      testEnv,
    );
    expect(unrotated.status).toBe(200);
    const unrotatedBody = (await unrotated.json()) as { caravan: CaravanBody };
    expect(unrotatedBody.caravan.inviteCode).toBe(joined.inviteCode);
  });

  it("leaves an offline removed member a one-shot calm departure notice on their next current check", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const away = await signIn(worker, "Away Companion");
    const caravan = await createCaravan(worker, keeper.cookie, "Quiet Circle");
    expect((await joinCaravan(worker, away.cookie, caravan.inviteCode)).status).toBe(200);

    const removed = await worker.fetch(
      request("/api/caravans/current/remove", "POST", { targetUserId: away.user.userId }, keeper.cookie),
      testEnv,
    );
    expect(removed.status).toBe(200);
    expect(((await removed.json()) as { notifiedRemoved: boolean }).notifiedRemoved).toBe(false);

    const firstCheck = await worker.fetch(
      request("/api/caravans/current", "GET", undefined, away.cookie),
      testEnv,
    );
    expect(firstCheck.status).toBe(200);
    expect(await firstCheck.json()).toEqual({
      caravan: null,
      removedCaravanName: "Quiet Circle",
    });

    // The notice is one-shot: the next check is quiet again.
    const secondCheck = await worker.fetch(
      request("/api/caravans/current", "GET", undefined, away.cookie),
      testEnv,
    );
    expect(await secondCheck.json()).toEqual({ caravan: null });
  });

  it("scrubs a departing member's Display Name from the Welcome Kettle when they leave", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeperA = await signIn(worker, "Keeper A");
    const keeperB = await signIn(worker, "Keeper B");
    const traveller = await signIn(worker, "Traveller");
    const caravanA = await createCaravan(worker, keeperA.cookie, "Old Circle");
    const caravanB = await createCaravan(worker, keeperB.cookie, "New Circle");
    expect((await joinCaravan(worker, traveller.cookie, caravanA.inviteCode)).status).toBe(200);

    const stub = testEnv.Caravan.get(testEnv.Caravan.idFromName(caravanA.caravanId));
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        "INSERT INTO welcome_kettle (recipient_user_id, senders_json, updated_at) VALUES (?, ?, ?)",
        keeperA.user.userId,
        JSON.stringify(["Traveller", "Kind Soul"]),
        clock.now(),
      );
    });

    expect((await joinCaravan(worker, traveller.cookie, caravanB.inviteCode, true)).status).toBe(200);

    const senders = await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql
        .exec<{ senders_json: string }>(
          "SELECT senders_json FROM welcome_kettle WHERE recipient_user_id = ?",
          keeperA.user.userId,
        )
        .one().senders_json,
    );
    expect(JSON.parse(senders)).toEqual(["Kind Soul"]);
  });

  it("auto-promotes the earliest recently-seen member and clears any pending handoff when the Keeper leaves", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const first = await signIn(worker, "First Companion");
    const second = await signIn(worker, "Second Companion");
    const caravan = await createCaravan(worker, keeper.cookie, "Succession Circle");

    clock.advance(60 * 60 * 1000);
    expect((await joinCaravan(worker, first.cookie, caravan.inviteCode)).status).toBe(200);
    clock.advance(60 * 60 * 1000);
    expect((await joinCaravan(worker, second.cookie, caravan.inviteCode)).status).toBe(200);

    await worker.fetch(
      request("/api/caravans/current/handoff", "POST", { targetUserId: second.user.userId }, keeper.cookie),
      testEnv,
    );

    const nextKeeper = await signIn(worker, "Next Keeper");
    const target = await createCaravan(worker, nextKeeper.cookie, "Next Circle");
    clock.advance(60 * 60 * 1000);
    expect((await joinCaravan(worker, keeper.cookie, target.inviteCode, true)).status).toBe(200);

    const inherited = await freshCaravan(worker, first.cookie);
    expect(inherited.keeperUserId).toBe(first.user.userId);
    expect(inherited.pendingKeeperHandoff).toBeNull();
    expect(inherited.members.find((member) => member.userId === first.user.userId)?.isKeeper).toBe(true);
    expect(JSON.stringify(inherited)).not.toMatch(/lastSeenAt|last_seen_at/);
  });

  it("falls back to the most recently seen member when every member has rested over seven days", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Keeper");
    const first = await signIn(worker, "First Companion");
    const second = await signIn(worker, "Second Companion");
    const caravan = await createCaravan(worker, keeper.cookie, "Dormant Circle");

    clock.advance(60 * 60 * 1000);
    expect((await joinCaravan(worker, first.cookie, caravan.inviteCode)).status).toBe(200);
    clock.advance(60 * 60 * 1000);
    expect((await joinCaravan(worker, second.cookie, caravan.inviteCode)).status).toBe(200);

    clock.advance(8 * 24 * 60 * 60 * 1000);
    const nextKeeper = await signIn(worker, "Fresh Keeper");
    const target = await createCaravan(worker, nextKeeper.cookie, "Fresh Circle");
    expect((await joinCaravan(worker, keeper.cookie, target.inviteCode, true)).status).toBe(200);

    const inherited = await freshCaravan(worker, first.cookie);
    expect(inherited.keeperUserId).toBe(second.user.userId);
    expect(JSON.stringify(inherited)).not.toMatch(/lastSeenAt|last_seen_at/);
  });

  it("dissolves automatically when the last member leaves and clears DO storage", async () => {
    const clock = fakeClock();
    const worker = createWorker({ clock });
    const keeper = await signIn(worker, "Last Traveller");
    const caravan = await createCaravan(worker, keeper.cookie, "Solo Circle");

    const nextKeeper = await signIn(worker, "New Keeper");
    const target = await createCaravan(worker, nextKeeper.cookie, "New Circle");
    expect((await joinCaravan(worker, keeper.cookie, target.inviteCode, true)).status).toBe(200);

    const stalePreview = await worker.fetch(
      new Request(`http://example.com/api/invites/${encodeURIComponent(caravan.inviteCode)}`),
      testEnv,
    );
    expect(await stalePreview.json()).toEqual({ caravanName: null, status: "expired" });

    const stub = testEnv.Caravan.get(testEnv.Caravan.idFromName(caravan.caravanId));
    const snapshot = await stub.fetch("https://caravan/snapshot", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(snapshot.status).toBe(404);

    const counts = await runInDurableObject(stub, (_instance, state) => ({
      caravan: state.storage.sql
        .exec<{ count: number }>("SELECT COUNT(*) AS count FROM caravan")
        .one().count,
      members: state.storage.sql
        .exec<{ count: number }>("SELECT COUNT(*) AS count FROM members")
        .one().count,
      lanterns: state.storage.sql
        .exec<{ count: number }>("SELECT COUNT(*) AS count FROM caravan_lanterns")
        .one().count,
      kettle: state.storage.sql
        .exec<{ count: number }>("SELECT COUNT(*) AS count FROM welcome_kettle")
        .one().count,
    }));
    expect(counts).toEqual({ caravan: 0, members: 0, lanterns: 0, kettle: 0 });
  });
});
