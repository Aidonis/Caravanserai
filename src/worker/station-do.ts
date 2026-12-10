import { Server } from "partyserver";

import type { Env } from "./env";

/**
 * StationDO owns the ephemeral Courtyard directory and the rolling 24-hour
 * Station Lantern Board (zero PII). Ticket #23 only needs the skeleton, but the
 * SQLite schema is created up front so later tickets can persist lanterns.
 */
export class StationDO extends Server<Env> {
  async onStart(): Promise<void> {
    this.sql`CREATE TABLE IF NOT EXISTS dua_lanterns (
      id TEXT PRIMARY KEY,
      intention_id TEXT NOT NULL,
      avatar_style TEXT NOT NULL,
      prayer_window TEXT NOT NULL,
      lit_at INTEGER NOT NULL
    )`;
  }

  onRequest(): Response {
    return Response.json({ ok: true, station: this.name });
  }
}