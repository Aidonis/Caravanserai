import { CARAVAN_INVITE_TTL_MS, CARAVAN_NAME_MAX_LENGTH } from "../shared/constants";
import type { CaravanSnapshot, InviteStatus } from "../shared/types";
import { authenticateSession, type AuthenticatedSession } from "./auth";
import type { Clock, Env } from "./env";
import { mintInviteCode, readJson } from "./helpers";
import { jsonResponse } from "./http";

export interface CaravanDeps {
  clock: Clock;
}

interface CaravanSnapshotEnvelope {
  caravan: CaravanSnapshot;
}

interface InviteResponse {
  status: InviteStatus;
  caravanName: string | null;
  caravanId?: string;
}

function normalizeName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  const length = [...name].length;
  if (length < 1 || length > CARAVAN_NAME_MAX_LENGTH) return null;
  return name;
}

function caravanIdFromInvite(code: string): string | null {
  const separator = code.indexOf(".");
  if (separator <= 0) return null;
  const caravanId = code.slice(0, separator);
  return /^cav_[\w-]+$/.test(caravanId) ? caravanId : null;
}

async function callCaravan(
  env: Env,
  caravanId: string,
  path: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const stub = env.Caravan.get(env.Caravan.idFromName(caravanId));
  return stub.fetch(`https://caravan${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function readSnapshot(response: Response): Promise<CaravanSnapshot | null> {
  if (!response.ok) return null;
  try {
    const body = (await response.json()) as CaravanSnapshotEnvelope;
    return body.caravan ?? null;
  } catch {
    return null;
  }
}

function unauthorized(): Response {
  return jsonResponse({ ok: false, error: "unauthenticated" }, 401);
}

function normalizeRename(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  const length = [...name].length;
  if (length < 1 || length > CARAVAN_NAME_MAX_LENGTH) return null;
  return name;
}

interface CaravanActionResult {
  status: number;
  payload: Record<string, unknown> | null;
}

/**
 * Forward one Keeper action to the CaravanDO. The DO itself compares
 * keeperUserId === userId, so a member can never govern by guessing a route.
 */
async function caravanAction(
  env: Env,
  deps: CaravanDeps,
  session: AuthenticatedSession,
  path: string,
  body: Record<string, unknown>,
): Promise<CaravanActionResult> {
  if (!session.caravanId) {
    return { status: 409, payload: { ok: false, error: "not_in_caravan" } };
  }

  const response = await callCaravan(env, session.caravanId, path, {
    ...body,
    userId: session.userId,
    now: deps.clock.now(),
  });

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  return {
    status: response.status,
    payload: payload !== null && typeof payload === "object" ? (payload as Record<string, unknown>) : null,
  };
}

function sendCaravanAction(result: CaravanActionResult): Response {
  if (result.status !== 200) {
    return jsonResponse(result.payload ?? { ok: false, error: "caravan_unavailable" }, result.status);
  }
  return jsonResponse(result.payload);
}

async function createCaravan(
  request: Request,
  env: Env,
  deps: CaravanDeps,
  session: AuthenticatedSession,
): Promise<Response> {
  if (session.caravanId) {
    return jsonResponse({ ok: false, error: "already_in_caravan" }, 409);
  }

  const body = await readJson(request);
  const name = normalizeName(body?.name);
  if (!name) return jsonResponse({ ok: false, error: "invalid_name" }, 400);

  const now = deps.clock.now();
  const caravanId = `cav_${crypto.randomUUID()}`;
  const inviteCode = mintInviteCode(caravanId);

  const response = await callCaravan(env, caravanId, "/create", {
    name,
    inviteCode,
    inviteExpiresAt: now + CARAVAN_INVITE_TTL_MS,
    keeper: {
      userId: session.userId,
      displayName: session.displayName,
      avatarStyle: session.avatarStyle,
    },
    now,
  });
  const caravan = await readSnapshot(response);
  if (!caravan) return jsonResponse({ ok: false, error: "caravan_unavailable" }, 502);

  await env.DB.prepare("UPDATE users SET caravan_id = ? WHERE user_id = ?")
    .bind(caravanId, session.userId)
    .run();

  return jsonResponse({ caravan });
}

/** Read and clear the one-shot departure notice left by an offline removal. */
async function consumeRemovedNotice(env: Env, userId: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT removed_caravan_name FROM users WHERE user_id = ?")
    .bind(userId)
    .first<{ removed_caravan_name: string | null }>();
  const removedCaravanName = row?.removed_caravan_name ?? null;
  if (removedCaravanName !== null) {
    await env.DB.prepare("UPDATE users SET removed_caravan_name = NULL WHERE user_id = ?")
      .bind(userId)
      .run();
  }
  return removedCaravanName;
}

async function currentCaravan(
  env: Env,
  deps: CaravanDeps,
  session: AuthenticatedSession,
): Promise<Response> {
  const removedCaravanName = await consumeRemovedNotice(env, session.userId);
  const notice = removedCaravanName === null ? {} : { removedCaravanName };

  if (!session.caravanId) return jsonResponse({ caravan: null, ...notice });

  const response = await callCaravan(env, session.caravanId, "/snapshot", { now: deps.clock.now() });
  const caravan = await readSnapshot(response);
  if (!caravan) {
    // A dissolved Caravan must not trap the user in a dangling D1 reference.
    await env.DB.prepare("UPDATE users SET caravan_id = NULL WHERE user_id = ?")
      .bind(session.userId)
      .run();
    return jsonResponse({ caravan: null, ...notice });
  }

  return jsonResponse({ caravan, ...notice });
}

async function invitePreview(code: string, env: Env, deps: CaravanDeps): Promise<Response> {
  const caravanId = caravanIdFromInvite(code);
  if (!caravanId) {
    return jsonResponse({ caravanName: null, status: "expired" });
  }

  const response = await callCaravan(env, caravanId, "/invite", { code, now: deps.clock.now() });
  if (!response.ok) return jsonResponse({ caravanName: null, status: "expired" });

  const body = (await response.json()) as InviteResponse;
  // Privacy-first: only the name and open/full/expired leave the server.
  return jsonResponse({ caravanName: body.caravanName ?? null, status: body.status });
}

async function joinInvite(
  request: Request,
  code: string,
  env: Env,
  deps: CaravanDeps,
  session: AuthenticatedSession,
): Promise<Response> {
  const caravanId = caravanIdFromInvite(code);
  if (!caravanId) return jsonResponse({ status: "expired" }, 410);

  const now = deps.clock.now();

  if (session.caravanId === caravanId) {
    const response = await callCaravan(env, caravanId, "/snapshot", { now });
    const caravan = await readSnapshot(response);
    if (!caravan) return jsonResponse({ status: "expired" }, 410);
    return jsonResponse({ status: "joined", caravan });
  }

  const inviteResponse = await callCaravan(env, caravanId, "/invite", { code, now });
  if (!inviteResponse.ok) return jsonResponse({ status: "expired" }, 410);

  const invite = (await inviteResponse.json()) as InviteResponse;
  if (invite.status === "expired") {
    return jsonResponse({ status: "expired", caravanName: invite.caravanName }, 410);
  }
  if (invite.status === "full") {
    return jsonResponse({ status: "full", caravanName: invite.caravanName }, 409);
  }

  const body = await readJson(request);
  const confirmSwitch = body?.confirmSwitch === true;

  if (session.caravanId && !confirmSwitch) {
    const currentResponse = await callCaravan(env, session.caravanId, "/snapshot", { now });
    const current = await readSnapshot(currentResponse);
    return jsonResponse({
      status: "confirm_switch",
      currentCaravanName: current?.name ?? "your Caravan",
      targetCaravanName: invite.caravanName,
    });
  }

  const joinResponse = await callCaravan(env, caravanId, "/join", {
    userId: session.userId,
    displayName: session.displayName,
    avatarStyle: session.avatarStyle,
    now,
  });
  const caravan = await readSnapshot(joinResponse);
  if (!caravan) {
    if (joinResponse.status === 409) {
      return jsonResponse({ status: "full", caravanName: invite.caravanName }, 409);
    }
    return jsonResponse({ status: "expired", caravanName: invite.caravanName }, 410);
  }

  // Leave the previous circle only after the target accepted the member.
  if (session.caravanId && session.caravanId !== caravanId) {
    await callCaravan(env, session.caravanId, "/leave", { userId: session.userId, now }).catch(() => null);
  }

  await env.DB.prepare("UPDATE users SET caravan_id = ? WHERE user_id = ?")
    .bind(caravanId, session.userId)
    .run();

  return jsonResponse({ status: "joined", caravan });
}

/**
 * The private Caravan HTTP surface. Every endpoint except the public invite
 * preview requires the 30-day session cookie; single-Caravan membership lives
 * in D1 while CaravanDO owns the circle itself.
 */
export async function handleCaravanRequest(
  request: Request,
  env: Env,
  deps: CaravanDeps,
): Promise<Response | null> {
  const url = new URL(request.url);
  const now = deps.clock.now();

  if (url.pathname === "/api/caravans") {
    if (request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    const session = await authenticateSession(request, env, now);
    if (!session) return unauthorized();
    return createCaravan(request, env, deps, session);
  }

  if (url.pathname === "/api/caravans/current") {
    if (request.method !== "GET") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    const session = await authenticateSession(request, env, now);
    if (!session) return unauthorized();
    return currentCaravan(env, deps, session);
  }

  if (url.pathname === "/api/caravans/current/name") {
    if (request.method !== "PATCH") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    const session = await authenticateSession(request, env, now);
    if (!session) return unauthorized();
    const body = await readJson(request);
    const name = normalizeRename(body?.name);
    if (!name) return jsonResponse({ ok: false, error: "invalid_name" }, 400);
    return sendCaravanAction(await caravanAction(env, deps, session, "/rename", { name }));
  }

  if (url.pathname === "/api/caravans/current/invite/rotate") {
    if (request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    const session = await authenticateSession(request, env, now);
    if (!session) return unauthorized();
    return sendCaravanAction(await caravanAction(env, deps, session, "/invite/rotate", {}));
  }

  if (url.pathname === "/api/caravans/current/invite/revoke") {
    if (request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    const session = await authenticateSession(request, env, now);
    if (!session) return unauthorized();
    return sendCaravanAction(await caravanAction(env, deps, session, "/invite/revoke", {}));
  }

  if (url.pathname === "/api/caravans/current/handoff") {
    const session = await authenticateSession(request, env, now);
    if (!session) return unauthorized();

    if (request.method === "POST") {
      const body = await readJson(request);
      const targetUserId = typeof body?.targetUserId === "string" ? body.targetUserId : "";
      if (!targetUserId) return jsonResponse({ ok: false, error: "invalid_target" }, 400);
      return sendCaravanAction(
        await caravanAction(env, deps, session, "/handoff", { targetUserId }),
      );
    }
    if (request.method === "DELETE") {
      return sendCaravanAction(await caravanAction(env, deps, session, "/handoff/cancel", {}));
    }
    return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
  }

  if (url.pathname === "/api/caravans/current/handoff/respond") {
    if (request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    const session = await authenticateSession(request, env, now);
    if (!session) return unauthorized();
    const body = await readJson(request);
    if (typeof body?.accept !== "boolean") {
      return jsonResponse({ ok: false, error: "invalid_response" }, 400);
    }
    return sendCaravanAction(
      await caravanAction(env, deps, session, "/handoff/respond", { accept: body.accept }),
    );
  }

  if (url.pathname === "/api/caravans/current/remove") {
    if (request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    const session = await authenticateSession(request, env, now);
    if (!session) return unauthorized();
    const body = await readJson(request);
    const targetUserId = typeof body?.targetUserId === "string" ? body.targetUserId : "";
    if (!targetUserId) return jsonResponse({ ok: false, error: "invalid_target" }, 400);

    const result = await caravanAction(env, deps, session, "/remove", {
      targetUserId,
      rotateInvite: body?.rotateInvite !== false,
    });
    if (result.status === 200 && session.caravanId) {
      // The removed member keeps their account and Display Name; only the
      // single-Caravan membership reference is cleared. A member who was away
      // receives the calm departure copy on their next /current check.
      const removedCaravanName =
        typeof result.payload?.caravanName === "string" ? result.payload.caravanName : null;
      const notice = result.payload?.notifiedRemoved === true ? null : removedCaravanName;
      await env.DB.prepare(
        "UPDATE users SET caravan_id = NULL, removed_caravan_name = ? WHERE user_id = ? AND caravan_id = ?",
      )
        .bind(notice, targetUserId, session.caravanId)
        .run();
    }
    return sendCaravanAction(result);
  }

  const inviteMatch = /^\/api\/invites\/([^/]+)$/.exec(url.pathname);
  if (inviteMatch) {
    if (request.method !== "GET") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    return invitePreview(decodeURIComponent(inviteMatch[1]), env, deps);
  }

  const joinMatch = /^\/api\/invites\/([^/]+)\/join$/.exec(url.pathname);
  if (joinMatch) {
    if (request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    const session = await authenticateSession(request, env, now);
    if (!session) return unauthorized();
    return joinInvite(request, decodeURIComponent(joinMatch[1]), env, deps, session);
  }

  return null;
}
