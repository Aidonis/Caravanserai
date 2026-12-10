import { describe, expect, it } from "vitest";

import { COPY } from "../../src/shared/copy";
import {
  WELCOME_KETTLE_MAX_SENDERS,
  WELCOME_KETTLE_TTL_MS,
  buildWelcomeKettleState,
  coalesceKettleSender,
  deriveKettleTier,
  idleWelcomeKettleState,
  isWelcomeKettleState,
  kettleTierCopy,
  parseStoredKettleSenders,
  pruneKettleSenders,
  scrubStoredKettleSenders,
  warmHostsCopy,
  type WelcomeKettleSender,
} from "../../src/shared/kettle";

const NOW = 1_760_000_000_000;
const HOUR = 60 * 60 * 1000;

function sender(userId: string, displayName = userId, warmedAt = NOW): WelcomeKettleSender {
  return { userId, displayName, warmedAt };
}

describe("Welcome Kettle domain", () => {
  it("uses the shared six-sender cap and forty-eight-hour silent TTL", () => {
    expect(WELCOME_KETTLE_MAX_SENDERS).toBe(6);
    expect(WELCOME_KETTLE_TTL_MS).toBe(48 * 60 * 60 * 1000);
  });

  it("derives exactly three qualitative tiers plus idle", () => {
    expect(deriveKettleTier(0)).toBe("idle");
    expect(deriveKettleTier(1)).toBe("gently_warm");
    expect(deriveKettleTier(2)).toBe("steaming");
    expect(deriveKettleTier(3)).toBe("steaming");
    expect(deriveKettleTier(4)).toBe("brimming");
    expect(deriveKettleTier(6)).toBe("brimming");
    expect(deriveKettleTier(7)).toBe("brimming");
    expect(deriveKettleTier(Number.NaN)).toBe("idle");
  });

  it("maps each tier to its exact zero-guilt copy", () => {
    expect(kettleTierCopy("idle")).toBe(COPY.kettleIdle);
    expect(kettleTierCopy("gently_warm")).toBe("The kettle is gently warm");
    expect(kettleTierCopy("steaming")).toBe("The kettle is steaming warmly");
    expect(kettleTierCopy("brimming")).toBe("The kettle is brimming with warmth");
  });

  it("coalesces a new sender to the most recent position", () => {
    const initial = [sender("amina"), sender("tariq")];
    const next = coalesceKettleSender(
      initial,
      { userId: "layla", displayName: "Layla" },
      NOW + HOUR,
    );
    expect(next.map((entry) => entry.userId)).toEqual(["layla", "amina", "tariq"]);
    expect(next[0]).toEqual({ userId: "layla", displayName: "Layla", warmedAt: NOW + HOUR });
  });

  it("updates and re-orders an existing sender without duplicating", () => {
    const initial = [sender("layla"), sender("amina"), sender("tariq")];
    const next = coalesceKettleSender(
      initial,
      { userId: "tariq", displayName: "Tariq Ibn Ziyad" },
      NOW + 2 * HOUR,
    );
    expect(next).toHaveLength(3);
    expect(next.map((entry) => entry.userId)).toEqual(["tariq", "layla", "amina"]);
    expect(next[0]).toEqual({
      userId: "tariq",
      displayName: "Tariq Ibn Ziyad",
      warmedAt: NOW + 2 * HOUR,
    });
  });

  it("keeps only the six most recent unique senders", () => {
    let senders: WelcomeKettleSender[] = [];
    for (let index = 0; index < 7; index++) {
      senders = coalesceKettleSender(
        senders,
        { userId: `sender-${index}`, displayName: `Sender ${index}` },
        NOW + index * 1000,
      );
    }
    expect(senders).toHaveLength(6);
    expect(senders.map((entry) => entry.userId)).toEqual([
      "sender-6",
      "sender-5",
      "sender-4",
      "sender-3",
      "sender-2",
      "sender-1",
    ]);
  });

  it("prunes warmth at the forty-eight-hour mark, silently", () => {
    const senders = [sender("amina", "Amina", NOW)];
    expect(pruneKettleSenders(senders, NOW + WELCOME_KETTLE_TTL_MS - 1)).toHaveLength(1);
    expect(pruneKettleSenders(senders, NOW + WELCOME_KETTLE_TTL_MS)).toEqual([]);
  });

  it("builds a state whose tier follows the surviving senders", () => {
    const state = buildWelcomeKettleState(
      [
        sender("amina", "Amina", NOW),
        sender("tariq", "Tariq", NOW - 49 * HOUR),
      ],
      NOW,
    );
    expect(state.senders.map((entry) => entry.userId)).toEqual(["amina"]);
    expect(state.tier).toBe("gently_warm");
  });

  it("returns idle copy and no hosts when nothing is waiting", () => {
    expect(idleWelcomeKettleState()).toEqual({ tier: "idle", senders: [] });
    expect(warmHostsCopy([])).toBe("");
  });

  it("lists hosts warmly with natural conjunctions and no counts", () => {
    expect(warmHostsCopy(["Amina"])).toBe("Warmth left by Amina");
    expect(warmHostsCopy(["Amina", "Tariq"])).toBe("Warmth left by Amina and Tariq");
    expect(warmHostsCopy(["Amina", "Tariq", "Layla"])).toBe(
      "Warmth left by Amina, Tariq, and Layla",
    );
    expect(warmHostsCopy(["Amina", "Tariq", "Layla"])).not.toMatch(/\d/);
    // Two members may share a Display Name; the names still read once.
    expect(warmHostsCopy(["Amina", "Amina", "Tariq"])).toBe("Warmth left by Amina and Tariq");
  });

  it("accepts only well-shaped welcome kettle state at runtime", () => {
    const valid = buildWelcomeKettleState([sender("amina", "Amina")], NOW);
    expect(isWelcomeKettleState(valid)).toBe(true);
    expect(isWelcomeKettleState(idleWelcomeKettleState())).toBe(true);

    expect(isWelcomeKettleState(null)).toBe(false);
    expect(isWelcomeKettleState({ tier: "warm", senders: [] })).toBe(false);
    expect(isWelcomeKettleState({ tier: "gently_warm", senders: [] })).toBe(false);
    expect(
      isWelcomeKettleState({
        tier: "gently_warm",
        senders: [{ userId: "amina", displayName: "", warmedAt: NOW }],
      }),
    ).toBe(false);
    expect(
      isWelcomeKettleState({
        tier: "gently_warm",
        senders: [
          { userId: "amina", displayName: "Amina", warmedAt: NOW },
          { userId: "amina", displayName: "Amina", warmedAt: NOW },
        ],
      }),
    ).toBe(false);
  });

  it("migrates legacy display-name rows into dated senders", () => {
    expect(parseStoredKettleSenders(["Amina", "Tariq"], NOW - HOUR)).toEqual([
      { userId: "legacy:0:Amina", displayName: "Amina", warmedAt: NOW - HOUR },
      { userId: "legacy:1:Tariq", displayName: "Tariq", warmedAt: NOW - HOUR },
    ]);
    expect(parseStoredKettleSenders("not an array", NOW)).toEqual([]);
  });

  it("scrubs a legacy synthetic sender by Display Name", () => {
    const stored = parseStoredKettleSenders(["Amina", "Tariq"], NOW - HOUR);
    expect(scrubStoredKettleSenders(stored, "tariq-user-id", "Tariq")).toEqual([
      { userId: "legacy:0:Amina", displayName: "Amina", warmedAt: NOW - HOUR },
    ]);
    // A legacy key never stands in for a stable userId: other names stay warm.
    expect(scrubStoredKettleSenders(stored, "tariq-user-id", "Yusuf")).toEqual(stored);
    // New rows still scrub on their stable userId, not their Display Name.
    expect(
      scrubStoredKettleSenders(
        [sender("tariq-user-id", "Tariq")],
        "tariq-user-id",
        "Someone Else",
      ),
    ).toEqual([]);
  });
});
