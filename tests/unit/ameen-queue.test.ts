import { describe, expect, it } from "vitest";

import {
  AMEEN_BREATHING_GAP_MS,
  AMEEN_COALESCE_MS,
  AMEEN_HELD_DISMISS_MS,
  AMEEN_QUEUE_CAP,
  AMEEN_WINDOW_MS,
} from "../../src/shared/constants";
import {
  advanceAmeenPacing,
  ameenWindowDurationMs,
  createAmeenGivenLedger,
  createAmeenPacingState,
  enqueueAmeenWindow,
  nextAmeenWakeAt,
  resonanceTierForCount,
  type AmeenPendingIntention,
} from "../../src/shared/ameen";

function pending(lanternId: string): AmeenPendingIntention {
  return { lanternId, intentionId: "peace" };
}

describe("Ameen Window timing constants", () => {
  it("uses the tuned nine-second window, breathing gap, queue cap and coalescing window", () => {
    expect(AMEEN_WINDOW_MS).toBe(9_000);
    expect(AMEEN_HELD_DISMISS_MS).toBe(650);
    expect(AMEEN_BREATHING_GAP_MS).toBe(4_200);
    expect(AMEEN_QUEUE_CAP).toBe(6);
    expect(AMEEN_COALESCE_MS).toBe(120);
  });
});

describe("Ameen FIFO pacing", () => {
  it("opens the first lantern immediately and queues the next six while it is live", () => {
    const state = createAmeenPacingState();
    const start = 1_000;

    const first = enqueueAmeenWindow(state, pending("lantern-1"), start);
    expect(first).toHaveLength(1);
    expect(first[0]?.type).toBe("opened");
    if (first[0]?.type !== "opened") return;
    expect(first[0].window.lanternId).toBe("lantern-1");
    expect(first[0].window.startedAt).toBe(start);
    expect(first[0].window.expiresAt).toBe(start + AMEEN_WINDOW_MS);

    // Eight more lanterns arrive during the live window: six queue, two overflow.
    for (let index = 2; index <= 9; index++) {
      const events = enqueueAmeenWindow(state, pending(`lantern-${index}`), start + index);
      expect(events).toHaveLength(0);
    }

    expect(state.queue.map((entry) => entry.lanternId)).toEqual([
      "lantern-2",
      "lantern-3",
      "lantern-4",
      "lantern-5",
      "lantern-6",
      "lantern-7",
    ]);

    // The surviving queue drains strictly first-in, first-out.
    const cleared = advanceAmeenPacing(state, start + AMEEN_WINDOW_MS);
    expect(cleared).toHaveLength(1);
    expect(cleared[0]?.type).toBe("cleared");

    const next = advanceAmeenPacing(
      state,
      start + AMEEN_WINDOW_MS + AMEEN_BREATHING_GAP_MS,
    );
    expect(next).toHaveLength(1);
    if (next[0]?.type !== "opened") return;
    expect(next[0].window.lanternId).toBe("lantern-2");
  });

  it("enforces the calm breathing gap before the next queued intention surfaces", () => {
    const state = createAmeenPacingState();
    const start = 20_000;
    enqueueAmeenWindow(state, pending("first"), start);
    enqueueAmeenWindow(state, pending("second"), start + 10);

    // Still live one millisecond before expiry.
    expect(advanceAmeenPacing(state, start + AMEEN_WINDOW_MS - 1)).toHaveLength(0);
    expect(state.window?.lanternId).toBe("first");

    // Expiry clears the window but never opens the next one immediately.
    const expiry = start + AMEEN_WINDOW_MS;
    const cleared = advanceAmeenPacing(state, expiry);
    expect(cleared.map((event) => event.type)).toEqual(["cleared"]);
    expect(state.window).toBeNull();

    expect(advanceAmeenPacing(state, expiry + AMEEN_BREATHING_GAP_MS - 1)).toHaveLength(0);
    expect(state.window).toBeNull();

    const opened = advanceAmeenPacing(state, expiry + AMEEN_BREATHING_GAP_MS);
    expect(opened).toHaveLength(1);
    if (opened[0]?.type !== "opened") return;
    expect(opened[0].window.lanternId).toBe("second");
    expect(opened[0].window.startedAt).toBe(expiry + AMEEN_BREATHING_GAP_MS);
    expect(opened[0].window.expiresAt).toBe(
      expiry + AMEEN_BREATHING_GAP_MS + AMEEN_WINDOW_MS,
    );
  });

  it("queues an arrival that lands during the breathing gap and opens it when the gap elapses", () => {
    const state = createAmeenPacingState();
    const start = 50_000;
    enqueueAmeenWindow(state, pending("first"), start);
    advanceAmeenPacing(state, start + AMEEN_WINDOW_MS);

    const expiry = start + AMEEN_WINDOW_MS;
    expect(enqueueAmeenWindow(state, pending("later"), expiry + 500)).toHaveLength(0);
    expect(state.queue.map((entry) => entry.lanternId)).toEqual(["later"]);
    expect(nextAmeenWakeAt(state)).toBe(expiry + AMEEN_BREATHING_GAP_MS);
  });
});

describe("collective Say Ameen resonance", () => {
  it("scales warmth tiers without exposing per-player counts", () => {
    const tiers = [0, 1, 2, 3, 5, 8, 30].map(resonanceTierForCount);
    expect(tiers[0]).toBe(0);
    for (let index = 1; index < tiers.length; index++) {
      expect(tiers[index]).toBeGreaterThanOrEqual(tiers[index - 1] ?? 0);
      expect(tiers[index]).toBeLessThanOrEqual(4);
    }
    expect(new Set(tiers.slice(1)).size).toBeGreaterThanOrEqual(3);
  });
});

describe("once-per-lantern Say Ameen tracking", () => {
  it("remembers a lantern across reads so the same visitor cannot double-tap", () => {
    const store = new Map<string, string>();
    const ledger = createAmeenGivenLedger({
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
    });

    expect(ledger.has("lantern-a")).toBe(false);
    expect(ledger.mark("lantern-a")).toBe(true);
    expect(ledger.has("lantern-a")).toBe(true);
    expect(ledger.mark("lantern-a")).toBe(false);

    // A reload sees the persisted set and stays quiet for the same lantern.
    const restored = createAmeenGivenLedger({
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
    });
    expect(restored.has("lantern-a")).toBe(true);
    expect(restored.has("lantern-b")).toBe(false);
  });

  it("stays calm when storage is unavailable", () => {
    const ledger = createAmeenGivenLedger(null);
    expect(ledger.mark("lantern-a")).toBe(true);
    expect(ledger.has("lantern-a")).toBe(true);
  });
});

describe("Ameen Window relative duration", () => {
  it("measures the worker span, so a skewed device clock cannot resize the pause", () => {
    const window = {
      id: "ameen-1",
      lanternId: "lantern-a",
      intentionId: "peace" as const,
      startedAt: 5_000,
      expiresAt: 14_000,
      resonanceTier: 0,
    };

    expect(ameenWindowDurationMs(window)).toBe(9_000);
    // Moving the absolute timestamps together changes nothing: only the span
    // the worker authored is measured, never the client's wall clock.
    expect(ameenWindowDurationMs({ ...window, startedAt: -90_000, expiresAt: -81_000 })).toBe(9_000);
    // A malformed or over-long span falls back to the tuned nine seconds.
    expect(ameenWindowDurationMs({ ...window, startedAt: 100, expiresAt: 100 })).toBe(9_000);
    expect(ameenWindowDurationMs({ ...window, startedAt: 0, expiresAt: 90_000 })).toBe(9_000);
  });
});
