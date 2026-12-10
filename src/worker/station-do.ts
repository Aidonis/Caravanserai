import { Server } from "partyserver";

import { isValidAvatarStyle } from "../shared/avatar";
import {
  COURTYARD_CAPACITY,
  LANTERN_BOARD_CAP,
  LANTERN_COOLDOWN_MS,
  LANTERN_ROLLING_TTL_MS,
} from "../shared/constants";
import { COPY } from "../shared/copy";
import { isIntentionId } from "../shared/intentions";
import {
  LANTERN_HOOK_COUNT,
  emptyLanternHooks,
  selectLanternHook,
  type LanternOnWall,
} from "../shared/lanterns";
import type { AvatarStyle, IntentionId } from "../shared/types";
import { jsonResponse } from "./http";
import type { Env } from "./env";

interface CourtyardDirectoryEntry {
  occupancy: number;
  capacity: number;
  createdAt: number;
}

interface DirectoryReport {
  courtyardId: string;
  occupancy: number;
  capacity?: number;
}

interface LanternRow {
  id: string;
  hook_index: number;
  intention_id: string;
  avatar_style_json: string;
  prayer_window: string;
  lit_at: number;
}

interface LightLanternBody {
  intentionId: IntentionId;
  avatarStyle: AvatarStyle;
  prayerWindow: string;
  anonToken: string;
  hookIndex?: number;
}

interface LightLanternResult {
  ok: boolean;
  error?: string;
  message?: string;
  lantern?: LanternOnWall;
  hooks?: (LanternOnWall | null)[];
  replacedHookIndex?: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/**
 * StationDO serves the Worker and CourtyardDO only. Those callers reach it
 * through a Durable Object stub with an internal URL; public clients can only
 * arrive through partyserver's `/parties/station/<name>` route. Reject that
 * route here as defence in depth so internal lantern/clock endpoints are never
 * exposed to the open internet.
 */
function isInternalStationRequest(request: Request): boolean {
  return !new URL(request.url).pathname.startsWith("/parties/");
}

/**
 * The edge Clock is injectable through the internal x-caravan-now header so the
 * worker seam can verify fifteen-minute cooldowns and day-long fading without
 * waiting. The override is honoured only for internal requests, which public
 * clients cannot forge because their party route is rejected above.
 */
function requestNow(request: Request): number {
  const header = isInternalStationRequest(request)
    ? request.headers.get("x-caravan-now")
    : null;
  if (header !== null) {
    const parsed = Number(header);
    if (Number.isFinite(parsed)) return Math.trunc(parsed);
  }
  return Date.now();
}

function isLightLanternBody(value: unknown): value is LightLanternBody {
  if (!isRecord(value)) return false;
  return (
    isIntentionId(value.intentionId) &&
    isValidAvatarStyle(value.avatarStyle) &&
    typeof value.prayerWindow === "string" &&
    value.prayerWindow.length > 0 &&
    value.prayerWindow.length <= 64 &&
    typeof value.anonToken === "string" &&
    value.anonToken.length > 0 &&
    value.anonToken.length <= 128 &&
    (value.hookIndex === undefined ||
      (typeof value.hookIndex === "number" &&
        Number.isInteger(value.hookIndex) &&
        value.hookIndex >= 0 &&
        value.hookIndex < LANTERN_HOOK_COUNT))
  );
}

/**
 * StationDO owns the ephemeral Courtyard directory and the Station-level Dua
 * Lantern wall (Spec #22 §2). Lanterns are strictly non-PII: intention, style,
 * prayer-window label and lit time only. Fifteen-minute cooldowns are keyed by
 * an anonymous visitor token that is never echoed back or broadcast.
 */
export class StationDO extends Server<Env> {
  private readonly courtyards = new Map<string, CourtyardDirectoryEntry>();

  async onStart(): Promise<void> {
    this.ensureLanternSchema();
    this.sql`CREATE TABLE IF NOT EXISTS lantern_cooldowns (
      anon_token TEXT PRIMARY KEY,
      lit_at INTEGER NOT NULL
    )`;

    // The directory is ephemeral: it is rebuilt from Courtyard reports after a
    // cold start and never persisted.
    this.courtyards.clear();
  }

  async onRequest(request: Request): Promise<Response> {
    if (!isInternalStationRequest(request)) {
      return jsonResponse({ ok: false, error: "not_found" }, 404);
    }

    const url = new URL(request.url);

    if (url.pathname === "/allocate") {
      return jsonResponse(this.allocateCourtyard());
    }

    if (url.pathname === "/report") {
      const body = await readJson(request);
      if (!isDirectoryReport(body)) {
        return jsonResponse({ ok: false, error: "invalid_report" }, 400);
      }
      this.recordOccupancy(body);
      return jsonResponse({ ok: true });
    }

    if (url.pathname === "/lanterns" && request.method === "GET") {
      const hooks = this.readLanternHooks(requestNow(request));
      return jsonResponse({ hooks });
    }

    if (url.pathname === "/lanterns" && request.method === "POST") {
      const body = await readJson(request);
      if (!isLightLanternBody(body)) {
        return jsonResponse({ ok: false, error: "invalid_lantern" }, 400);
      }
      return jsonResponse(this.lightLantern(body, requestNow(request)));
    }

    return jsonResponse({ ok: true, station: this.name });
  }

  /**
   * The pre-lantern scaffold created an empty table with a different shape.
   * Recreate it only when that shape is detected; shipped lantern rows are
   * never touched by this check.
   */
  private ensureLanternSchema(): void {
    this.sql`CREATE TABLE IF NOT EXISTS dua_lanterns (
      id TEXT PRIMARY KEY,
      hook_index INTEGER NOT NULL,
      intention_id TEXT NOT NULL,
      avatar_style_json TEXT NOT NULL,
      prayer_window TEXT NOT NULL,
      lit_at INTEGER NOT NULL
    )`;

    const columns = this.sql<{ name: string }>`PRAGMA table_info(dua_lanterns)`;
    const names = new Set(columns.map((column) => column.name));
    if (!names.has("hook_index") || !names.has("avatar_style_json")) {
      this.sql`DROP TABLE dua_lanterns`;
      this.sql`CREATE TABLE dua_lanterns (
        id TEXT PRIMARY KEY,
        hook_index INTEGER NOT NULL,
        intention_id TEXT NOT NULL,
        avatar_style_json TEXT NOT NULL,
        prayer_window TEXT NOT NULL,
        lit_at INTEGER NOT NULL
      )`;
    }

    this.sql`CREATE INDEX IF NOT EXISTS idx_dua_lanterns_lit_at
      ON dua_lanterns (lit_at)`;
  }

  private allocateCourtyard(): {
    stationId: string;
    courtyardId: string;
    occupancy: number;
    capacity: number;
  } {
    let selected: { courtyardId: string; entry: CourtyardDirectoryEntry } | null = null;

    for (const [courtyardId, entry] of this.courtyards) {
      if (entry.occupancy >= entry.capacity) continue;
      if (
        selected === null ||
        entry.occupancy < selected.entry.occupancy ||
        (entry.occupancy === selected.entry.occupancy && entry.createdAt < selected.entry.createdAt)
      ) {
        selected = { courtyardId, entry };
      }
    }

    if (selected === null) {
      const courtyardId = `courtyard-${crypto.randomUUID()}`;
      const entry: CourtyardDirectoryEntry = {
        occupancy: 0,
        capacity: COURTYARD_CAPACITY,
        createdAt: Date.now(),
      };
      this.courtyards.set(courtyardId, entry);
      selected = { courtyardId, entry };
    }

    return {
      stationId: this.name,
      courtyardId: selected.courtyardId,
      occupancy: selected.entry.occupancy,
      capacity: selected.entry.capacity,
    };
  }

  private recordOccupancy(report: DirectoryReport): void {
    if (report.occupancy <= 0) {
      // Last visitor left: the Courtyard dissolves from the directory.
      this.courtyards.delete(report.courtyardId);
      return;
    }

    const existing = this.courtyards.get(report.courtyardId);
    this.courtyards.set(report.courtyardId, {
      occupancy: report.occupancy,
      capacity: report.capacity ?? existing?.capacity ?? COURTYARD_CAPACITY,
      createdAt: existing?.createdAt ?? Date.now(),
    });
  }

  private lightLantern(body: LightLanternBody, now: number): LightLanternResult {
    this.pruneLanterns(now);

    const cooldown = this.sql<{ lit_at: number }>`
      SELECT lit_at FROM lantern_cooldowns WHERE anon_token = ${body.anonToken}
    `;
    if (cooldown.length > 0 && now - cooldown[0].lit_at < LANTERN_COOLDOWN_MS) {
      return { ok: false, error: "cooldown", message: COPY.lanternCooldown };
    }

    const hooks = this.readLanternHooks(now);
    const hookIndex = selectLanternHook(hooks, body.hookIndex);
    const replacedHookIndex = hooks[hookIndex] ? hookIndex : null;
    if (replacedHookIndex !== null) {
      this.sql`DELETE FROM dua_lanterns WHERE hook_index = ${hookIndex}`;
    }

    const lantern: LanternOnWall = {
      id: `lantern-${crypto.randomUUID()}`,
      hookIndex,
      intentionId: body.intentionId,
      avatarStyle: body.avatarStyle,
      prayerWindow: body.prayerWindow,
      litAt: now,
    };

    this.sql`INSERT INTO dua_lanterns
      (id, hook_index, intention_id, avatar_style_json, prayer_window, lit_at)
      VALUES (
        ${lantern.id},
        ${lantern.hookIndex},
        ${lantern.intentionId},
        ${JSON.stringify(lantern.avatarStyle)},
        ${lantern.prayerWindow},
        ${lantern.litAt}
      )`;

    this.sql`INSERT INTO lantern_cooldowns (anon_token, lit_at)
      VALUES (${body.anonToken}, ${now})
      ON CONFLICT(anon_token) DO UPDATE SET lit_at = excluded.lit_at`;

    return {
      ok: true,
      lantern,
      hooks: this.readLanternHooks(now),
      replacedHookIndex,
    };
  }

  /** Drop day-old lanterns and keep the internal board capped at fifty rows. */
  private pruneLanterns(now: number): void {
    this.sql`DELETE FROM dua_lanterns WHERE lit_at < ${now - LANTERN_ROLLING_TTL_MS}`;
    this.sql`DELETE FROM lantern_cooldowns WHERE lit_at < ${now - LANTERN_COOLDOWN_MS}`;

    const overflow = this.sql<{ id: string }>`
      SELECT id FROM dua_lanterns ORDER BY lit_at DESC LIMIT -1 OFFSET ${LANTERN_BOARD_CAP}
    `;
    for (const row of overflow) {
      this.sql`DELETE FROM dua_lanterns WHERE id = ${row.id}`;
    }
  }

  private readLanternHooks(now: number): (LanternOnWall | null)[] {
    this.pruneLanterns(now);
    const rows = this.sql<LanternRow>`
      SELECT id, hook_index, intention_id, avatar_style_json, prayer_window, lit_at
      FROM dua_lanterns
      ORDER BY lit_at ASC
    `;

    const hooks = emptyLanternHooks();
    for (const row of rows) {
      if (row.hook_index < 0 || row.hook_index >= LANTERN_HOOK_COUNT) continue;
      if (hooks[row.hook_index] !== null) continue;
      if (!isIntentionId(row.intention_id)) continue;
      const avatarStyle = parseAvatarStyle(row.avatar_style_json);
      if (!avatarStyle) continue;
      hooks[row.hook_index] = {
        id: row.id,
        hookIndex: row.hook_index,
        intentionId: row.intention_id as IntentionId,
        avatarStyle,
        prayerWindow: row.prayer_window,
        litAt: row.lit_at,
      };
    }
    return hooks;
  }
}

function parseAvatarStyle(raw: string): AvatarStyle | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isValidAvatarStyle(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isDirectoryReport(value: unknown): value is DirectoryReport {
  if (!isRecord(value)) return false;
  return (
    typeof value.courtyardId === "string" &&
    value.courtyardId.length > 0 &&
    typeof value.occupancy === "number" &&
    Number.isInteger(value.occupancy) &&
    value.occupancy >= 0 &&
    (value.capacity === undefined || (typeof value.capacity === "number" && value.capacity > 0))
  );
}
