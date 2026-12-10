import type { AvatarStyle } from "../../shared/types";

/** The self-only account shape returned by the auth endpoints. */
export interface AuthUser {
  userId: string;
  displayName: string | null;
  avatarStyle: AvatarStyle | null;
  caravanId: string | null;
}

export type AuthResult<T> = { ok: true; value: T } | { ok: false; error: string };

export interface AuthClient {
  requestCode(email: string): Promise<AuthResult<{ demoCode?: string }>>;
  verifyCode(email: string, code: string, avatarStyle: AvatarStyle): Promise<AuthResult<AuthUser>>;
  me(): Promise<AuthResult<AuthUser | null>>;
  updateDisplayName(displayName: string): Promise<AuthResult<AuthUser>>;
  signOut(): Promise<AuthResult<null>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readUser(value: unknown): AuthUser | null {
  if (!isRecord(value)) return null;
  if (typeof value.userId !== "string") return null;
  const avatarStyle = isRecord(value.avatarStyle) ? (value.avatarStyle as unknown as AvatarStyle) : null;
  return {
    userId: value.userId,
    displayName: typeof value.displayName === "string" ? value.displayName : null,
    avatarStyle,
    caravanId: typeof value.caravanId === "string" ? value.caravanId : null,
  };
}

async function request(path: string, init: RequestInit): Promise<AuthResult<Record<string, unknown>>> {
  try {
    const response = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init.headers ?? {}),
      },
    });

    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }

    if (!response.ok) {
      const error = isRecord(body) && typeof body.error === "string" ? body.error : `http_${response.status}`;
      return { ok: false, error };
    }
    return { ok: true, value: isRecord(body) ? body : {} };
  } catch {
    return { ok: false, error: "network_unavailable" };
  }
}

/**
 * Thin browser client for the passwordless auth endpoints. It never renders
 * account data into Station presence; the caller keeps it inside the sheet.
 */
export function createAuthClient(): AuthClient {
  return {
    async requestCode(email) {
      const result = await request("/api/auth/request-code", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      if (!result.ok) return result;
      const demoCode = typeof result.value.demoCode === "string" ? result.value.demoCode : undefined;
      return { ok: true, value: { demoCode } };
    },

    async verifyCode(email, code, avatarStyle) {
      const result = await request("/api/auth/verify-code", {
        method: "POST",
        body: JSON.stringify({ email, code, avatarStyle }),
      });
      if (!result.ok) return result;
      const user = readUser(result.value.user);
      if (!user) return { ok: false, error: "invalid_response" };
      return { ok: true, value: user };
    },

    async me() {
      const result = await request("/api/auth/me", { method: "GET" });
      if (!result.ok) return result;
      if (result.value.user === null) return { ok: true, value: null };
      const user = readUser(result.value.user);
      if (!user) return { ok: true, value: null };
      return { ok: true, value: user };
    },

    async updateDisplayName(displayName) {
      const result = await request("/api/auth/display-name", {
        method: "PATCH",
        body: JSON.stringify({ displayName }),
      });
      if (!result.ok) return result;
      const user = readUser(result.value.user);
      if (!user) return { ok: false, error: "invalid_response" };
      return { ok: true, value: user };
    },

    async signOut() {
      const result = await request("/api/auth/sign-out", { method: "POST" });
      if (!result.ok) return result;
      return { ok: true, value: null };
    },
  };
}
