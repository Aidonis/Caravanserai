import { Server } from "partyserver";

import {
  ambientSeedLanternCountForSeed,
  hashAmbientSeed,
} from "../shared/ambient-bots";
import { generateAvatarStyle, isValidAvatarStyle } from "../shared/avatar";
import {
  COURTYARD_CAPACITY,
  LANTERN_BOARD_CAP,
  LANTERN_COOLDOWN_MS,
  LANTERN_EMBER_FADE_MS,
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
import type { AvatarStyle, IntentionId, StationLantern } from "../shared/types";
import type { Env } from "./env";
import { isRecord } from "./helpers";
import { jsonResponse } from "./http";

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
  /** The Courtyard that asked, so its siblings can be synced silently. */
  courtyardId?: string;
}

interface LightLanternResult {
  ok: boolean;
  error?: string;
  message?: string;
  lantern?: LanternOnWall;
  hooks?: (LanternOnWall | null)[];
  board?: StationLantern[];
  replacedHookIndex?: number | null;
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
        value.hookIndex < LANTERN_HOOK_COUNT)) &&
    (value.courtyardId === undefined ||
      (typeof value.courtyardId === "string" &&
        value.courtyardId.length > 0 &&
        value.courtyardId.length <= 128))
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

    if (url.pathname === "/seed-lanterns" && request.method === "POST") {
      const body = await readJson(request);
      const courtyardId =
        isRecord(body) && typeof body.courtyardId === "string" && body.courtyardId.length > 0
          ? body.courtyardId
          : undefined;
      const seed =
        isRecord(body) && typeof body.seed === "number" && Number.isFinite(body.seed)
          ? Math.trunc(body.seed)
          : hashAmbientSeed(`${this.name}:${courtyardId ?? ""}`);
      return jsonResponse(this.seedAmbientLanterns(requestNow(request), seed, courtyardId));
    }

    if (url.pathname === "/lanterns" && request.method === "GET") {
      const now = requestNow(request);
      return jsonResponse({
        hooks: this.readLanternHooks(now),
        board: this.readLanternBoard(now),
      });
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
    // Free the hook gently. A replaced or faded lantern stays on the day board
    // with hook_index -1; only the physical wall lets it go.
    this.sql`UPDATE dua_lanterns SET hook_index = -1 WHERE hook_index = ${hookIndex}`;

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

    const nextHooks = this.readLanternHooks(now);
    const board = this.readLanternBoard(now);
    this.syncSiblingCourtyards(nextHooks, board, body.courtyardId);
    return {
      ok: true,
      lantern,
      hooks: nextHooks,
      board,
      replacedHookIndex,
    };
  }

  /**
   * BuildGood/local demo warmth: when a Station has fewer than four lanterns,
   * seed four to six nameless Dua Lanterns across free hooks and the rolling
   * board. Seeded lanterns carry zero identity and never open an Ameen Window.
   */
  private seedAmbientLanterns(
    now: number,
    seed: number,
    courtyardId?: string,
  ): {
    ok: boolean;
    hooks: (LanternOnWall | null)[];
    board: StationLantern[];
    seeded: number;
  } {
    this.pruneLanterns(now);
    const hooks = this.readLanternHooks(now);
    const litCount = hooks.filter(Boolean).length;
    const target = ambientSeedLanternCountForSeed(seed);
    const toSeed = litCount >= 4 ? 0 : Math.max(0, target - litCount);

    if (toSeed > 0) {
      const random = seededRandom(seed);
      const intentions: IntentionId[] = [
        "healing",
        "guidance",
        "peace",
        "family",
        "hardship",
        "gratitude",
        "knowledge",
        "quiet",
      ];
      const prayerWindows = ["Fajr", "Duha", "Dhuhr", "Asr", "Maghrib", "Isha"];

      for (let index = 0; index < toSeed; index++) {
        const hookIndex = selectLanternHook(hooks, undefined, random);
        // A replacement only happens if every hook is somehow already lit; the
        // older lantern then stays on the day board with hook_index -1.
        this.sql`UPDATE dua_lanterns SET hook_index = -1 WHERE hook_index = ${hookIndex}`;

        const lantern: LanternOnWall = {
          id: `lantern-${crypto.randomUUID()}`,
          hookIndex,
          intentionId: intentions[(seed + index) % intentions.length]!,
          avatarStyle: generateAvatarStyle(random),
          prayerWindow: prayerWindows[(seed + index) % prayerWindows.length]!,
          litAt: now + index,
        };
        hooks[hookIndex] = lantern;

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
      }
    }

    const nextHooks = this.readLanternHooks(now);
    const board = this.readLanternBoard(now);
    if (toSeed > 0) this.syncSiblingCourtyards(nextHooks, board, courtyardId);
    return { ok: true, hooks: nextHooks, board, seeded: toSeed };
  }

  /**
   * Keep every other active Courtyard of this Station silently in step. The
   * call is fire-and-forget and never awaited: a Courtyard that is mid-light
   * never blocks this response, and siblings never inherit an Ameen Window.
   */
  private syncSiblingCourtyards(
    hooks: (LanternOnWall | null)[],
    board: StationLantern[],
    originCourtyardId?: string,
  ): void {
    const siblings = [...this.courtyards.keys()].filter(
      (courtyardId) => courtyardId !== originCourtyardId,
    );
    if (siblings.length === 0) return;

    const work = (async () => {
      await Promise.allSettled(
        siblings.map(async (courtyardId) => {
          const stub = this.env.Courtyard.get(this.env.Courtyard.idFromName(courtyardId));
          await stub.fetch("https://courtyard/sync-lanterns", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ hooks, board }),
          });
        }),
      );
    })();
    this.ctx.waitUntil(work);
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

  /**
   * Only lanterns still within their three-hour wall life hang on the hooks.
   * Older rows rest on the day board until the rolling day ends.
   */
  private readLanternHooks(now: number): (LanternOnWall | null)[] {
    this.pruneLanterns(now);
    const rows = this.sql<LanternRow>`
      SELECT id, hook_index, intention_id, avatar_style_json, prayer_window, lit_at
      FROM dua_lanterns
      WHERE hook_index >= 0 AND lit_at > ${now - LANTERN_EMBER_FADE_MS}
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

  /** The rolling day board: newest first, twenty-four hours, fifty rows max. */
  private readLanternBoard(now: number): StationLantern[] {
    this.pruneLanterns(now);
    const rows = this.sql<LanternRow>`
      SELECT id, hook_index, intention_id, avatar_style_json, prayer_window, lit_at
      FROM dua_lanterns
      ORDER BY lit_at DESC
      LIMIT ${LANTERN_BOARD_CAP}
    `;

    const board: StationLantern[] = [];
    for (const row of rows) {
      if (!isIntentionId(row.intention_id)) continue;
      const avatarStyle = parseAvatarStyle(row.avatar_style_json);
      if (!avatarStyle) continue;
      board.push({
        id: row.id,
        intentionId: row.intention_id as IntentionId,
        avatarStyle,
        prayerWindow: row.prayer_window,
        litAt: row.lit_at,
      });
    }
    return board;
  }
}

/** Deterministic LCG so a seeded wall looks the same on every warm read. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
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
