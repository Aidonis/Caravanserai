import type { AvatarStyle } from "../shared/types";
import { isValidAvatarStyle } from "../shared/avatar";
import type { Clock, EmailProvider, Env } from "./env";
import { jsonResponse } from "./http";

/** Ten-minute single-use code TTL (Spec #22 §2). */
export const AUTH_CODE_TTL_MS = 10 * 60 * 1000;
/** Thirty-day sliding session lifetime expressed as a cookie Max-Age. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_MAX_AGE_SECONDS = SESSION_TTL_MS / 1000;

export const SESSION_COOKIE_NAME = "caravan_session";

export interface AuthDeps {
  clock: Clock;
  emailProvider: EmailProvider;
}

/** The only user shape that ever crosses the HTTP boundary. */
export interface PublicUser {
  userId: string;
  displayName: string | null;
  avatarStyle: AvatarStyle | null;
  caravanId: string | null;
}

/** The session identity trusted by Worker HTTP endpoints and Caravan WebSockets. */
export interface AuthenticatedSession {
  userId: string;
  email: string;
  displayName: string | null;
  avatarStyle: AvatarStyle | null;
  caravanId: string | null;
}

interface UserRow {
  user_id: string;
  email: string;
  display_name: string | null;
  avatar_style: string | null;
  caravan_id: string | null;
  created_at: number;
}

interface AuthCodeRow {
  rowid: number;
  code_hash: string;
  expires_at: number;
  consumed_at: number | null;
}

interface SessionUserRow extends UserRow {
  session_expires_at: number;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_PATTERN = /^\d{6}$/;

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > 254) return null;
  return EMAIL_PATTERN.test(email) ? email : null;
}

function generateCode(): string {
  const sample = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(sample).padStart(6, "0");
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Hash comparison that does not short-circuit on the first differing byte. */
function timingSafeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const separator = trimmed.indexOf("=");
    if (separator < 0) continue;
    if (trimmed.slice(0, separator) !== name) continue;
    try {
      return decodeURIComponent(trimmed.slice(separator + 1));
    } catch {
      return null;
    }
  }
  return null;
}

function sessionCookie(token: string, request: Request, maxAgeSeconds: number): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

function publicUser(row: UserRow): PublicUser {
  let avatarStyle: AvatarStyle | null = null;
  if (row.avatar_style) {
    try {
      const parsed: unknown = JSON.parse(row.avatar_style);
      if (isValidAvatarStyle(parsed)) avatarStyle = parsed;
    } catch {
      avatarStyle = null;
    }
  }
  return {
    userId: row.user_id,
    displayName: row.display_name,
    avatarStyle,
    caravanId: row.caravan_id,
  };
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function requestCode(
  request: Request,
  env: Env,
  deps: AuthDeps,
): Promise<Response> {
  const body = await readJsonBody(request);
  const email = normalizeEmail(body?.email);
  if (!email) {
    return jsonResponse({ ok: false, error: "invalid_email" }, 400);
  }

  const code = generateCode();
  const codeHash = await sha256Hex(code);
  const now = deps.clock.now();
  const expiresAt = now + AUTH_CODE_TTL_MS;

  // Only the newest code survives, so a stale email can never be redeemed.
  await env.DB.prepare("DELETE FROM auth_codes WHERE email = ?").bind(email).run();
  await env.DB.prepare(
    "INSERT INTO auth_codes (email, code_hash, expires_at, consumed_at) VALUES (?, ?, ?, NULL)",
  )
    .bind(email, codeHash, expiresAt)
    .run();

  try {
    await deps.emailProvider.sendCode(email, code);
  } catch {
    return jsonResponse({ ok: false, error: "email_unavailable" }, 502);
  }

  const payload: { ok: true; demoCode?: string } = { ok: true };
  if (env.AUTH_EMAIL_MODE === "demo") payload.demoCode = code;
  return jsonResponse(payload);
}

async function verifyCode(
  request: Request,
  env: Env,
  deps: AuthDeps,
): Promise<Response> {
  const body = await readJsonBody(request);
  const email = normalizeEmail(body?.email);
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!email) return jsonResponse({ ok: false, error: "invalid_email" }, 400);
  if (!CODE_PATTERN.test(code)) {
    return jsonResponse({ ok: false, error: "invalid_code" }, 400);
  }

  const now = deps.clock.now();
  const candidate = await env.DB.prepare(
    "SELECT rowid, code_hash, expires_at, consumed_at FROM auth_codes WHERE email = ? ORDER BY expires_at DESC LIMIT 1",
  )
    .bind(email)
    .first<AuthCodeRow>();

  if (!candidate || candidate.consumed_at !== null || candidate.expires_at <= now) {
    return jsonResponse({ ok: false, error: "invalid_code" }, 400);
  }

  const codeHash = await sha256Hex(code);
  if (!timingSafeEqual(candidate.code_hash, codeHash)) {
    return jsonResponse({ ok: false, error: "invalid_code" }, 400);
  }

  // Single-use is race-free: only the request that flips consumed_at wins.
  const consumed = await env.DB.prepare(
    "UPDATE auth_codes SET consumed_at = ? WHERE rowid = ? AND consumed_at IS NULL",
  )
    .bind(now, candidate.rowid)
    .run();
  if ((consumed.meta.changes ?? 0) !== 1) {
    return jsonResponse({ ok: false, error: "invalid_code" }, 400);
  }

  const requestedStyle: unknown = body?.avatarStyle;
  const avatarStyle = isValidAvatarStyle(requestedStyle) ? requestedStyle : null;

  let user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first<UserRow>();
  if (!user) {
    const userId = `usr_${crypto.randomUUID()}`;
    await env.DB.prepare(
      "INSERT INTO users (user_id, email, display_name, avatar_style, caravan_id, created_at) VALUES (?, ?, NULL, ?, NULL, ?)",
    )
      .bind(userId, email, avatarStyle ? JSON.stringify(avatarStyle) : null, now)
      .run();
    user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first<UserRow>();
  } else if (user.avatar_style === null && avatarStyle) {
    // First sign-in copied the local silhouette; later sign-ins never overwrite it.
    await env.DB.prepare("UPDATE users SET avatar_style = ? WHERE user_id = ?")
      .bind(JSON.stringify(avatarStyle), user.user_id)
      .run();
    user = { ...user, avatar_style: JSON.stringify(avatarStyle) };
  }

  if (!user) return jsonResponse({ ok: false, error: "auth_unavailable" }, 503);

  const sessionToken = randomToken();
  await env.DB.prepare(
    "INSERT INTO sessions (session_token_hash, user_id, expires_at) VALUES (?, ?, ?)",
  )
    .bind(await sha256Hex(sessionToken), user.user_id, now + SESSION_TTL_MS)
    .run();

  return jsonResponse(
    { user: publicUser(user) },
    200,
    { "set-cookie": sessionCookie(sessionToken, request, SESSION_MAX_AGE_SECONDS) },
  );
}

function avatarStyleFromRow(row: UserRow): AvatarStyle | null {
  if (!row.avatar_style) return null;
  try {
    const parsed: unknown = JSON.parse(row.avatar_style);
    return isValidAvatarStyle(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Validate the 30-day HttpOnly session cookie for non-auth endpoints. The
 * clock is injected so expiry stays testable without waiting.
 */
export async function authenticateSession(
  request: Request,
  env: Env,
  now: number,
): Promise<AuthenticatedSession | null> {
  const token = readCookie(request, SESSION_COOKIE_NAME);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);

  const row = await env.DB.prepare(
    `SELECT u.user_id, u.email, u.display_name, u.avatar_style, u.caravan_id, u.created_at,
            s.expires_at AS session_expires_at
       FROM sessions s JOIN users u ON u.user_id = s.user_id
      WHERE s.session_token_hash = ?`,
  )
    .bind(tokenHash)
    .first<SessionUserRow>();

  if (!row) return null;
  if (row.session_expires_at <= now) {
    await env.DB.prepare("DELETE FROM sessions WHERE session_token_hash = ?").bind(tokenHash).run();
    return null;
  }

  return {
    userId: row.user_id,
    email: row.email,
    displayName: row.display_name,
    avatarStyle: avatarStyleFromRow(row),
    caravanId: row.caravan_id,
  };
}

async function currentUser(
  request: Request,
  env: Env,
  deps: AuthDeps,
): Promise<{ user: UserRow; tokenHash: string } | null> {
  const token = readCookie(request, SESSION_COOKIE_NAME);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);

  const row = await env.DB.prepare(
    `SELECT u.user_id, u.email, u.display_name, u.avatar_style, u.caravan_id, u.created_at,
            s.expires_at AS session_expires_at
       FROM sessions s JOIN users u ON u.user_id = s.user_id
      WHERE s.session_token_hash = ?`,
  )
    .bind(tokenHash)
    .first<SessionUserRow>();

  if (!row) return null;
  if (row.session_expires_at <= deps.clock.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE session_token_hash = ?").bind(tokenHash).run();
    return null;
  }
  return { user: row, tokenHash };
}

async function me(request: Request, env: Env, deps: AuthDeps): Promise<Response> {
  const session = await currentUser(request, env, deps);
  return jsonResponse({ user: session ? publicUser(session.user) : null });
}

const DISPLAY_NAME_MAX = 20;

async function updateDisplayName(
  request: Request,
  env: Env,
  deps: AuthDeps,
): Promise<Response> {
  const session = await currentUser(request, env, deps);
  if (!session) return jsonResponse({ ok: false, error: "unauthenticated" }, 401);

  const body = await readJsonBody(request);
  const raw = body?.displayName;
  if (typeof raw !== "string") {
    return jsonResponse({ ok: false, error: "invalid_display_name" }, 400);
  }
  const displayName = raw.trim();
  const length = [...displayName].length;
  if (length < 1 || length > DISPLAY_NAME_MAX) {
    return jsonResponse({ ok: false, error: "invalid_display_name" }, 400);
  }

  await env.DB.prepare("UPDATE users SET display_name = ? WHERE user_id = ?")
    .bind(displayName, session.user.user_id)
    .run();

  return jsonResponse({ user: publicUser({ ...session.user, display_name: displayName }) });
}

async function signOut(request: Request, env: Env): Promise<Response> {
  const token = readCookie(request, SESSION_COOKIE_NAME);
  if (token) {
    await env.DB.prepare("DELETE FROM sessions WHERE session_token_hash = ?")
      .bind(await sha256Hex(token))
      .run();
  }
  // Membership and Display Name stay untouched: signing out only ends this device's session.
  return jsonResponse({ ok: true }, 200, {
    "set-cookie": sessionCookie("", request, 0),
  });
}

/**
 * The passwordless auth HTTP surface. All private identity lives here and in
 * D1; nothing in this module is ever included in a Station/Courtyard payload.
 */
export async function handleAuthRequest(
  request: Request,
  env: Env,
  deps: AuthDeps,
): Promise<Response | null> {
  const url = new URL(request.url);

  if (url.pathname === "/api/auth/request-code") {
    if (request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    return requestCode(request, env, deps);
  }

  if (url.pathname === "/api/auth/verify-code") {
    if (request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    return verifyCode(request, env, deps);
  }

  if (url.pathname === "/api/auth/me") {
    if (request.method !== "GET") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    return me(request, env, deps);
  }

  if (url.pathname === "/api/auth/display-name") {
    if (request.method !== "PATCH") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    return updateDisplayName(request, env, deps);
  }

  if (url.pathname === "/api/auth/sign-out") {
    if (request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    return signOut(request, env);
  }

  return null;
}
