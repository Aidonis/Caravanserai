/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF, env } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

import type { Clock, DemoEmailProvider, Env } from "../../src/worker/env";
import { createDemoEmailProvider } from "../../src/worker/env";
import { createWorker } from "../../src/worker/index";

const testEnv = env as unknown as Env;

interface AuthCodeRow {
  email: string;
  code_hash: string;
  expires_at: number;
  consumed_at: number | null;
}

function fakeClock(start = 1_700_000_000_000): Clock & { advance(ms: number): void } {
  let now = start;
  return {
    now: () => now,
    advance(ms) {
      now += ms;
    },
  };
}

function uniqueEmail(): string {
  return `traveler-${crypto.randomUUID()}@example.com`;
}

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`http://example.com${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function authWorker(clock: Clock, provider?: DemoEmailProvider) {
  return createWorker({
    clock,
    emailProvider: provider ?? createDemoEmailProvider(clock),
  });
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

describe("Passwordless auth codes", () => {
  it("surfaces a demo code while storing only its SHA-256 hash with a ten-minute expiry", async () => {
    const clock = fakeClock();
    const provider = createDemoEmailProvider(clock);
    const worker = authWorker(clock, provider);
    const email = uniqueEmail();

    const response = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
    expect(response.status).toBe(200);

    const body = (await response.json()) as { ok: boolean; demoCode?: string };
    expect(body.ok).toBe(true);
    expect(body.demoCode).toMatch(/^\d{6}$/);

    // The exact production pipeline ran: the email provider received the code.
    expect(provider.lastCodeFor(email)).toBe(body.demoCode);

    const stored = await testEnv.DB.prepare(
      "SELECT email, code_hash, expires_at, consumed_at FROM auth_codes WHERE email = ?",
    )
      .bind(email)
      .all<AuthCodeRow>();

    expect(stored.results).toHaveLength(1);
    const row = stored.results[0];
    expect(row.code_hash).not.toBe(body.demoCode);
    expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.code_hash).toBe(await sha256Hex(body.demoCode!));
    expect(row.expires_at).toBe(clock.now() + 10 * 60 * 1000);
    expect(row.consumed_at).toBeNull();
  });
});

interface UserRow {
  user_id: string;
  email: string;
  display_name: string | null;
  avatar_style: string | null;
  caravan_id: string | null;
  created_at: number;
}

interface SessionRow {
  session_token_hash: string;
  user_id: string;
  expires_at: number;
}

interface AuthUserBody {
  userId: string;
  displayName: string | null;
  avatarStyle: unknown;
  caravanId: string | null;
}

const STYLE = { headwearId: 6, garmentId: 2, scarfId: 3, paletteId: 5 } as const;

function cookieValue(setCookie: string): string {
  const pair = setCookie.split(";")[0];
  return pair.slice(pair.indexOf("=") + 1);
}

describe("Passwordless verification", () => {
  it("verifies the code, creates the user, syncs avatarStyle and issues a thirty-day HttpOnly Lax cookie", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();

    const requested = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
    const { demoCode } = (await requested.json()) as { demoCode: string };

    const response = await worker.fetch(
      post("/api/auth/verify-code", { email, code: demoCode, avatarStyle: STYLE }),
      testEnv,
    );
    expect(response.status).toBe(200);

    const body = (await response.json()) as { user: AuthUserBody };
    expect(body.user.userId).toMatch(/^usr_[\w-]+$/);
    expect(body.user.displayName).toBeNull();
    expect(body.user.avatarStyle).toEqual(STYLE);
    expect(body.user.caravanId).toBeNull();

    const setCookie = response.headers.get("set-cookie");
    expect(setCookie).not.toBeNull();
    expect(setCookie!.toLowerCase()).toContain("httponly");
    expect(setCookie!).toMatch(/samesite=lax/i);
    expect(setCookie!).toMatch(/max-age=2592000/i);
    expect(setCookie!).toMatch(/path=\//i);
    expect(setCookie!).not.toMatch(/secure/i);

    const token = cookieValue(setCookie!);
    expect(token.length).toBeGreaterThan(20);

    const sessions = await testEnv.DB.prepare(
      "SELECT session_token_hash, user_id, expires_at FROM sessions WHERE user_id = ?",
    )
      .bind(body.user.userId)
      .all<SessionRow>();
    expect(sessions.results).toHaveLength(1);
    expect(sessions.results[0].session_token_hash).toBe(await sha256Hex(token));
    expect(sessions.results[0].session_token_hash).not.toBe(token);
    expect(sessions.results[0].expires_at).toBe(clock.now() + 30 * 24 * 60 * 60 * 1000);

    const user = await testEnv.DB.prepare("SELECT * FROM users WHERE email = ?")
      .bind(email)
      .first<UserRow>();
    expect(user).not.toBeNull();
    expect(user!.user_id).toBe(body.user.userId);
    expect(user!.display_name).toBeNull();
    expect(JSON.parse(user!.avatar_style!)).toEqual(STYLE);
  });

  it("marks the session Secure when verification arrives over HTTPS", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();

    const requested = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
    const { demoCode } = (await requested.json()) as { demoCode: string };

    const response = await worker.fetch(
      new Request("https://example.com/api/auth/verify-code", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, code: demoCode }),
      }),
      testEnv,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toMatch(/;\s*Secure/i);
  });

  it("returns the signed-in user from /api/auth/me and null for anonymous visitors", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();

    const anonymous = await worker.fetch(new Request("http://example.com/api/auth/me"), testEnv);
    expect(anonymous.status).toBe(200);
    expect(await anonymous.json()).toEqual({ user: null });

    const requested = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
    const { demoCode } = (await requested.json()) as { demoCode: string };
    const verified = await worker.fetch(
      post("/api/auth/verify-code", { email, code: demoCode, avatarStyle: STYLE }),
      testEnv,
    );
    const setCookie = verified.headers.get("set-cookie")!;
    const cookie = `${setCookie.split(";")[0]}`;

    const me = await worker.fetch(
      new Request("http://example.com/api/auth/me", { headers: { cookie } }),
      testEnv,
    );
    expect(me.status).toBe(200);
    const body = (await me.json()) as { user: AuthUserBody };
    expect(body.user.userId).toMatch(/^usr_/);
    expect(body.user.avatarStyle).toEqual(STYLE);
  });

  it("keeps one user per email, preserves the first avatarStyle and the chosen Display Name", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();

    async function signIn(style: unknown): Promise<AuthUserBody> {
      const requested = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
      const { demoCode } = (await requested.json()) as { demoCode: string };
      const verified = await worker.fetch(
        post("/api/auth/verify-code", { email, code: demoCode, avatarStyle: style }),
        testEnv,
      );
      expect(verified.status).toBe(200);
      return ((await verified.json()) as { user: AuthUserBody }).user;
    }

    const first = await signIn(STYLE);
    await testEnv.DB.prepare("UPDATE users SET display_name = ? WHERE user_id = ?")
      .bind("Layla", first.userId)
      .run();

    const second = await signIn({ headwearId: 0, garmentId: 0, scarfId: 0, paletteId: 0 });

    expect(second.userId).toBe(first.userId);
    expect(second.displayName).toBe("Layla");
    expect(second.avatarStyle).toEqual(STYLE);
  });
});

describe("Code safety", () => {
  it("rejects a wrong code without consuming the real one", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();

    const requested = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
    const { demoCode } = (await requested.json()) as { demoCode: string };
    const wrong = demoCode === "000000" ? "111111" : "000000";

    const rejected = await worker.fetch(
      post("/api/auth/verify-code", { email, code: wrong }),
      testEnv,
    );
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({ ok: false, error: "invalid_code" });
    expect(rejected.headers.get("set-cookie")).toBeNull();

    const accepted = await worker.fetch(
      post("/api/auth/verify-code", { email, code: demoCode }),
      testEnv,
    );
    expect(accepted.status).toBe(200);
  });

  it("expires the code after ten minutes via the injected clock", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();

    const requested = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
    const { demoCode } = (await requested.json()) as { demoCode: string };

    clock.advance(10 * 60 * 1000 + 1);

    const rejected = await worker.fetch(
      post("/api/auth/verify-code", { email, code: demoCode }),
      testEnv,
    );
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({ ok: false, error: "invalid_code" });
  });

  it("accepts the code right up to the ten-minute boundary", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();

    const requested = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
    const { demoCode } = (await requested.json()) as { demoCode: string };

    clock.advance(10 * 60 * 1000 - 1);

    const accepted = await worker.fetch(
      post("/api/auth/verify-code", { email, code: demoCode }),
      testEnv,
    );
    expect(accepted.status).toBe(200);
  });

  it("enforces single use: a redeemed code can never sign in twice", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();

    const requested = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
    const { demoCode } = (await requested.json()) as { demoCode: string };

    const first = await worker.fetch(
      post("/api/auth/verify-code", { email, code: demoCode }),
      testEnv,
    );
    expect(first.status).toBe(200);

    const second = await worker.fetch(
      post("/api/auth/verify-code", { email, code: demoCode }),
      testEnv,
    );
    expect(second.status).toBe(400);
    expect(await second.json()).toMatchObject({ ok: false, error: "invalid_code" });

    const users = await testEnv.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE email = ?")
      .bind(email)
      .first<{ count: number }>();
    expect(users!.count).toBe(1);
  });

  it("runs the same pipeline with a swapped transactional provider and hides the code in production", async () => {
    const clock = fakeClock();
    const sent: Array<{ email: string; code: string }> = [];
    const worker = createWorker({
      clock,
      emailProvider: {
        async sendCode(email, code) {
          sent.push({ email, code });
        },
      },
    });
    const productionEnv = { ...testEnv, AUTH_EMAIL_MODE: "production" } as Env;
    const email = uniqueEmail();

    const response = await worker.fetch(post("/api/auth/request-code", { email }), productionEnv);
    expect(response.status).toBe(200);

    const body = (await response.json()) as { ok: boolean; demoCode?: string };
    expect(body.ok).toBe(true);
    expect(body.demoCode).toBeUndefined();
    expect(sent).toHaveLength(1);
    expect(sent[0].email).toBe(email);
    expect(sent[0].code).toMatch(/^\d{6}$/);

    const stored = await testEnv.DB.prepare("SELECT code_hash FROM auth_codes WHERE email = ?")
      .bind(email)
      .first<{ code_hash: string }>();
    expect(stored!.code_hash).toBe(await sha256Hex(sent[0].code));
  });

  it("rejects malformed emails and codes without touching D1", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);

    const badEmail = await worker.fetch(post("/api/auth/request-code", { email: "nope" }), testEnv);
    expect(badEmail.status).toBe(400);
    expect(await badEmail.json()).toMatchObject({ ok: false, error: "invalid_email" });

    const badCode = await worker.fetch(
      post("/api/auth/verify-code", { email: "reader@example.com", code: "12ab" }),
      testEnv,
    );
    expect(badCode.status).toBe(400);
    expect(await badCode.json()).toMatchObject({ ok: false, error: "invalid_code" });
  });
});

function patch(path: string, body: unknown, cookie?: string): Request {
  return new Request(`http://example.com${path}`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function signIn(
  worker: ReturnType<typeof createWorker>,
  email: string,
  style: unknown = STYLE,
): Promise<{ user: AuthUserBody; cookie: string }> {
  const requested = await worker.fetch(post("/api/auth/request-code", { email }), testEnv);
  const { demoCode } = (await requested.json()) as { demoCode: string };
  const verified = await worker.fetch(
    post("/api/auth/verify-code", { email, code: demoCode, avatarStyle: style }),
    testEnv,
  );
  expect(verified.status).toBe(200);
  const setCookie = verified.headers.get("set-cookie")!;
  return {
    user: ((await verified.json()) as { user: AuthUserBody }).user,
    cookie: setCookie.split(";")[0],
  };
}

describe("Display Name", () => {
  it("trims and updates a one-to-twenty character Display Name", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();
    const { cookie, user } = await signIn(worker, email);

    const updated = await worker.fetch(
      patch("/api/auth/display-name", { displayName: "  Layla  " }, cookie),
      testEnv,
    );
    expect(updated.status).toBe(200);
    const body = (await updated.json()) as { user: AuthUserBody };
    expect(body.user.displayName).toBe("Layla");
    expect(body.user.userId).toBe(user.userId);

    const me = await worker.fetch(
      new Request("http://example.com/api/auth/me", { headers: { cookie } }),
      testEnv,
    );
    expect(((await me.json()) as { user: AuthUserBody }).user.displayName).toBe("Layla");

    const stored = await testEnv.DB.prepare("SELECT display_name FROM users WHERE user_id = ?")
      .bind(user.userId)
      .first<{ display_name: string }>();
    expect(stored!.display_name).toBe("Layla");
  });

  it("rejects empty, oversized and unauthenticated Display Name changes", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();
    const { cookie } = await signIn(worker, email);

    const empty = await worker.fetch(
      patch("/api/auth/display-name", { displayName: "   " }, cookie),
      testEnv,
    );
    expect(empty.status).toBe(400);

    const oversized = await worker.fetch(
      patch("/api/auth/display-name", { displayName: "a".repeat(21) }, cookie),
      testEnv,
    );
    expect(oversized.status).toBe(400);

    const missing = await worker.fetch(
      patch("/api/auth/display-name", { displayName: "Layla" }),
      testEnv,
    );
    expect(missing.status).toBe(401);

    const boundary = await worker.fetch(
      patch("/api/auth/display-name", { displayName: "a".repeat(20) }, cookie),
      testEnv,
    );
    expect(boundary.status).toBe(200);
  });

  it("never exposes the Display Name through Station presence", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();
    const { cookie, user } = await signIn(worker, email);

    await worker.fetch(patch("/api/auth/display-name", { displayName: "Layla" }, cookie), testEnv);

    const joinResponse = await worker.fetch(
      new Request(`http://example.com/api/courtyard/join?station=privacy-${crypto.randomUUID()}`),
      testEnv,
    );
    expect(joinResponse.status).toBe(200);
    const joinText = await joinResponse.text();
    expect(joinText).not.toContain("Layla");
    expect(joinText).not.toContain(email);
    expect(joinText).not.toContain(user.userId);

    const join = JSON.parse(joinText) as { wsPath: string };
    const socketResponse = await SELF.fetch(`http://example.com${join.wsPath}`, {
      headers: { Upgrade: "websocket" },
    });
    expect(socketResponse.status).toBe(101);
    const socket = socketResponse.webSocket!;
    const messages: string[] = [];
    socket.addEventListener("message", (event) => {
      messages.push(String(event.data));
    });
    socket.accept();

    await vi.waitFor(() => expect(messages.length).toBeGreaterThan(0), { timeout: 5_000 });
    const payload = messages.join("\n");
    expect(payload).not.toContain("Layla");
    expect(payload).not.toContain(email);
    expect(payload).not.toContain(user.userId);
    expect(payload).not.toMatch(/displayName|display_name|userId|user_id|email/i);
    socket.close(1000, "privacy check done");
  });
});

describe("Sessions and sign-out", () => {
  it("expires the session after thirty days via the injected clock", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();
    const { cookie, user } = await signIn(worker, email);

    clock.advance(30 * 24 * 60 * 60 * 1000 + 1);

    const me = await worker.fetch(
      new Request("http://example.com/api/auth/me", { headers: { cookie } }),
      testEnv,
    );
    expect(await me.json()).toEqual({ user: null });

    const sessions = await testEnv.DB.prepare(
      "SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?",
    )
      .bind(user.userId)
      .first<{ count: number }>();
    expect(sessions!.count).toBe(0);
  });

  it("signs out by clearing the cookie and session without touching Caravan membership", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();
    const { cookie, user } = await signIn(worker, email);

    // Simulate a Caravan membership created by a later ticket.
    await testEnv.DB.prepare("UPDATE users SET caravan_id = ? WHERE user_id = ?")
      .bind("caravan-abc", user.userId)
      .run();

    const signedOut = await worker.fetch(
      new Request("http://example.com/api/auth/sign-out", { method: "POST", headers: { cookie } }),
      testEnv,
    );
    expect(signedOut.status).toBe(200);
    expect(await signedOut.json()).toEqual({ ok: true });

    const setCookie = signedOut.headers.get("set-cookie")!;
    expect(setCookie).toContain("caravan_session=;");
    expect(setCookie).toMatch(/max-age=0/i);
    expect(setCookie.toLowerCase()).toContain("httponly");

    const me = await worker.fetch(
      new Request("http://example.com/api/auth/me", { headers: { cookie } }),
      testEnv,
    );
    expect(await me.json()).toEqual({ user: null });

    const stored = await testEnv.DB.prepare(
      "SELECT caravan_id, display_name FROM users WHERE user_id = ?",
    )
      .bind(user.userId)
      .first<{ caravan_id: string | null; display_name: string | null }>();
    expect(stored!.caravan_id).toBe("caravan-abc");
  });

  it("restores the same Display Name and Caravan membership on a later sign-in", async () => {
    const clock = fakeClock();
    const worker = authWorker(clock);
    const email = uniqueEmail();
    const first = await signIn(worker, email);

    await worker.fetch(
      patch("/api/auth/display-name", { displayName: "Yusuf" }, first.cookie),
      testEnv,
    );
    await testEnv.DB.prepare("UPDATE users SET caravan_id = ? WHERE user_id = ?")
      .bind("caravan-xyz", first.user.userId)
      .run();
    await worker.fetch(
      new Request("http://example.com/api/auth/sign-out", {
        method: "POST",
        headers: { cookie: first.cookie },
      }),
      testEnv,
    );

    const second = await signIn(worker, email);
    expect(second.user.userId).toBe(first.user.userId);
    expect(second.user.displayName).toBe("Yusuf");
    expect(second.user.caravanId).toBe("caravan-xyz");
  });
});
