import { Server } from "partyserver";

import type { Env } from "./env";

/**
 * CaravanDO will own the private 1-8 member circle, invite codes, Dua Lanterns
 * and the Welcome Kettle. Ticket #23 only stands up the runtime and SQLite-ready
 * class so the Durable Object namespace exists locally.
 */
export class CaravanDO extends Server<Env> {
  async onStart(): Promise<void> {
    this.sql`CREATE TABLE IF NOT EXISTS caravan (
      caravan_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      invite_code TEXT,
      invite_expires_at INTEGER,
      keeper_user_id TEXT,
      pending_keeper_handoff TEXT,
      created_at INTEGER NOT NULL
    )`;
  }

  onRequest(): Response {
    return Response.json({ ok: true, caravan: this.name });
  }
}