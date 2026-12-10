import {
  AMEEN_BREATHING_GAP_MS,
  AMEEN_GIVEN_STORAGE_KEY,
  AMEEN_QUEUE_CAP,
  AMEEN_WINDOW_MS,
} from "./constants";
import { isIntentionId } from "./intentions";
import type { AmeenWindowState, IntentionId } from "./types";
import { isRecord } from "./validation";

/** A lantern that has been lit while another Ameen Window is live. */
export interface AmeenPendingIntention {
  lanternId: string;
  intentionId: IntentionId;
}

/**
 * Worker-owned pacing state. It is deliberately never serialized: the wire
 * only ever carries the active AmeenWindowState or a cleared signal.
 */
export interface AmeenPacingState {
  window: AmeenWindowState | null;
  queue: AmeenPendingIntention[];
  /** End of the last window; the breathing gap is measured from here. */
  lastWindowEndedAt: number | null;
  sequence: number;
}

export type AmeenPacingEvent =
  | { type: "opened"; window: AmeenWindowState }
  | { type: "cleared"; window: AmeenWindowState };

export function createAmeenPacingState(): AmeenPacingState {
  return {
    window: null,
    queue: [],
    lastWindowEndedAt: null,
    sequence: 0,
  };
}

function openWindow(
  state: AmeenPacingState,
  pending: AmeenPendingIntention,
  now: number,
): AmeenWindowState {
  state.sequence += 1;
  return {
    id: `ameen-${now}-${state.sequence}`,
    lanternId: pending.lanternId,
    intentionId: pending.intentionId,
    startedAt: now,
    expiresAt: now + AMEEN_WINDOW_MS,
    resonanceTier: 0,
  };
}

/** The earliest moment a queued intention may surface from the calm gap. */
function ameenReadyAt(state: AmeenPacingState, now: number): number {
  return state.lastWindowEndedAt === null
    ? now
    : state.lastWindowEndedAt + AMEEN_BREATHING_GAP_MS;
}

/** Open one window only when the breathing gap has fully elapsed. */
function openIfReady(
  state: AmeenPacingState,
  pending: AmeenPendingIntention,
  now: number,
): AmeenPacingEvent | null {
  if (now < ameenReadyAt(state, now)) return null;
  state.window = openWindow(state, pending, now);
  return { type: "opened", window: state.window };
}

/**
 * Advance the clock lazily: close an expired window, wait out the calm
 * breathing gap, then surface the next FIFO intention. Returns the events the
 * worker should broadcast, in order.
 */
export function advanceAmeenPacing(
  state: AmeenPacingState,
  now: number,
): AmeenPacingEvent[] {
  const events: AmeenPacingEvent[] = [];

  if (state.window !== null && now >= state.window.expiresAt) {
    events.push({ type: "cleared", window: state.window });
    state.lastWindowEndedAt = state.window.expiresAt;
    state.window = null;
  }

  if (state.window === null && state.queue.length > 0) {
    const next = state.queue[0];
    const opened = next ? openIfReady(state, next, now) : null;
    if (opened) {
      state.queue.shift();
      events.push(opened);
    }
  }

  // Once the queue has drained and the pause has fully elapsed, forget the old
  // window end so a much later lantern opens immediately.
  if (
    state.window === null &&
    state.queue.length === 0 &&
    state.lastWindowEndedAt !== null &&
    now >= state.lastWindowEndedAt + AMEEN_BREATHING_GAP_MS
  ) {
    state.lastWindowEndedAt = null;
  }

  return events;
}

/**
 * Pair a newly lit Dua Lantern with an Ameen Window. A quiet room opens the
 * window immediately; a busy room queues FIFO up to six and lets overflow hang
 * silently on the wall.
 */
export function enqueueAmeenWindow(
  state: AmeenPacingState,
  pending: AmeenPendingIntention,
  now: number,
): AmeenPacingEvent[] {
  const events = advanceAmeenPacing(state, now);

  if (state.window !== null) {
    if (state.queue.length < AMEEN_QUEUE_CAP) state.queue.push(pending);
    return events;
  }

  const opened = openIfReady(state, pending, now);
  if (opened) {
    events.push(opened);
    return events;
  }

  if (state.queue.length < AMEEN_QUEUE_CAP) state.queue.push(pending);
  return events;
}

/** The next moment the worker must wake to expire a window or end a gap. */
export function nextAmeenWakeAt(state: AmeenPacingState): number | null {
  if (state.window !== null) return state.window.expiresAt;
  if (state.queue.length > 0 && state.lastWindowEndedAt !== null) {
    return state.lastWindowEndedAt + AMEEN_BREATHING_GAP_MS;
  }
  return null;
}

/**
 * Collective warmth tier from unique tappers. Only the tier ever leaves the
 * worker: names, connection ids and counts stay private.
 */
export function resonanceTierForCount(count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  if (count <= 2) return 1;
  if (count <= 4) return 2;
  if (count <= 7) return 3;
  return 4;
}

const AMEEN_GIVEN_CAP = 200;

/** Minimal storage shape shared by localStorage and the in-memory unit tests. */
export interface AmeenLedgerStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AmeenGivenLedger {
  has(lanternId: string): boolean;
  /** True only on the first mark; repeated taps on one lantern are ignored. */
  mark(lanternId: string): boolean;
}

/**
 * Client-side once-per-lantern Say Ameen tracking (Spec #22 §5). A visitor who
 * already answered a lantern stays quiet for it across reloads, and the local
 * list is gently bounded so it never grows without limit.
 */
export function createAmeenGivenLedger(
  store: AmeenLedgerStore | null,
  key = AMEEN_GIVEN_STORAGE_KEY,
): AmeenGivenLedger {
  const read = (): string[] => {
    if (!store) return [];
    try {
      const raw = store.getItem(key);
      if (raw === null) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter(
            (entry): entry is string => typeof entry === "string" && entry.length > 0,
          )
        : [];
    } catch {
      return [];
    }
  };

  const memory = new Set<string>(read());

  return {
    has(lanternId) {
      return memory.has(lanternId);
    },
    mark(lanternId) {
      if (memory.has(lanternId)) return false;
      memory.add(lanternId);
      if (store) {
        const ids = [...memory].slice(-AMEEN_GIVEN_CAP);
        try {
          store.setItem(key, JSON.stringify(ids));
        } catch {
          // Private mode or quota: the session still behaves calmly.
        }
      }
      return true;
    },
  };
}

/**
 * The worker-authored span of one Ameen Window. The client dims for this
 * relative duration instead of `expiresAt - Date.now()`, so a device clock
 * skewed against the server can neither shorten nor stretch the ~9 s pause.
 */
export function ameenWindowDurationMs(window: AmeenWindowState): number {
  const span = window.expiresAt - window.startedAt;
  if (!Number.isFinite(span) || span <= 0) return AMEEN_WINDOW_MS;
  return Math.min(span, AMEEN_WINDOW_MS);
}

/** Strict wire validation for AmeenWindowState (zero per-player fields). */
export function isAmeenWindowState(value: unknown): value is AmeenWindowState {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 128 &&
    typeof value.lanternId === "string" &&
    value.lanternId.length > 0 &&
    value.lanternId.length <= 128 &&
    isIntentionId(value.intentionId) &&
    typeof value.startedAt === "number" &&
    Number.isFinite(value.startedAt) &&
    typeof value.expiresAt === "number" &&
    Number.isFinite(value.expiresAt) &&
    typeof value.resonanceTier === "number" &&
    Number.isInteger(value.resonanceTier) &&
    value.resonanceTier >= 0 &&
    value.resonanceTier <= 4
  );
}
