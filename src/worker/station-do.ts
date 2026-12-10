import { Server } from "partyserver";

import { COURTYARD_CAPACITY } from "../shared/constants";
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
 * StationDO owns the ephemeral Courtyard directory (Spec #22 §2). Visitors are
 * routed fill-first to the least-occupied Courtyard that still has room, and a
 * fresh Courtyard is created only when every existing one is full. CourtyardDO
 * reports its live occupancy back here; a zero-occupancy report dissolves the
 * entry immediately.
 */
export class StationDO extends Server<Env> {
  private readonly courtyards = new Map<string, CourtyardDirectoryEntry>();

  async onStart(): Promise<void> {
    this.sql`CREATE TABLE IF NOT EXISTS dua_lanterns (
      id TEXT PRIMARY KEY,
      intention_id TEXT NOT NULL,
      avatar_style TEXT NOT NULL,
      prayer_window TEXT NOT NULL,
      lit_at INTEGER NOT NULL
    )`;

    // The directory is ephemeral: it is rebuilt from Courtyard reports after a
    // cold start and never persisted.
    this.courtyards.clear();
  }

  async onRequest(request: Request): Promise<Response> {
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

    return jsonResponse({ ok: true, station: this.name });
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
