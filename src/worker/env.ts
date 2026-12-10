import type { CaravanDO as CaravanDurableObject } from "./caravan-do";
import type { CourtyardDO as CourtyardDurableObject } from "./courtyard-do";
import type { StationDO as StationDurableObject } from "./station-do";

/**
 * The Worker environment. Everything here is local-first: Miniflare supplies
 * D1 and the Durable Object namespaces, so no Cloudflare account is required.
 */
export interface Env extends Cloudflare.Env {
  DB: D1Database;
  ASSETS: Fetcher;

  Station: DurableObjectNamespace<StationDurableObject>;
  Courtyard: DurableObjectNamespace<CourtyardDurableObject>;
  Caravan: DurableObjectNamespace<CaravanDurableObject>;

  AUTH_EMAIL_MODE: "demo" | "production";
  AMBIENT_BOTS: string;
}

/** Injectable time source so atmosphere and TTL rules can be tested without waiting. */
export interface Clock {
  now(): number;
}

export const systemClock: Clock = {
  now: () => Date.now(),
};

/** Swappable passwordless-email boundary (demo mode surfaces the code in the UI). */
export interface EmailProvider {
  sendCode(email: string, code: string): Promise<void>;
}

export interface DemoEmailProvider extends EmailProvider {
  lastCodeFor(email: string): string | undefined;
}

/** BuildGood demo provider: captures codes in memory instead of sending email. */
export function createDemoEmailProvider(clock: Clock): DemoEmailProvider {
  const codes = new Map<string, { code: string; expiresAt: number }>();
  return {
    async sendCode(email, code) {
      codes.set(email, { code, expiresAt: clock.now() + 10 * 60 * 1000 });
    },
    lastCodeFor(email) {
      const entry = codes.get(email);
      if (!entry) return undefined;
      if (entry.expiresAt <= clock.now()) {
        codes.delete(email);
        return undefined;
      }
      return entry.code;
    },
  };
}

/**
 * The single swap point for transactional email. Demo mode never leaves the
 * machine; production deploys replace this branch with Resend/Brevo. Tests
 * inject a provider directly, which bypasses this factory entirely.
 */
export function createEmailProvider(env: Env, clock: Clock): EmailProvider {
  if (env.AUTH_EMAIL_MODE === "demo") return createDemoEmailProvider(clock);

  return {
    async sendCode() {
      throw new Error("AUTH_EMAIL_PROVIDER_UNCONFIGURED");
    },
  };
}
