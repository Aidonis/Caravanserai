import { describe, expect, it } from "vitest";

import {
  LANTERN_BOARD_CAP,
  LANTERN_EMBER_FADE_MS,
  LANTERN_ROLLING_TTL_MS,
} from "../../src/shared/constants";
import {
  lanternGlowStage,
  lanternWarmth,
  rollLanternBoard,
} from "../../src/shared/lanterns";
import { COPY, litDuringCopy } from "../../src/shared/copy";
import { avatarBustSvg } from "../../src/shared/avatar-bust";
import type { AvatarStyle, StationLantern } from "../../src/shared/types";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const STYLE: AvatarStyle = { headwearId: 0, garmentId: 0, scarfId: 0, paletteId: 0 };

function boardLantern(index: number, litAt: number): StationLantern {
  return {
    id: `board-${index}`,
    intentionId: "healing",
    avatarStyle: STYLE,
    prayerWindow: "Iftar Glow",
    litAt,
  };
}

describe("three-hour wall fade", () => {
  it("softens linearly from radiant to soft ember across exactly 180 minutes", () => {
    const litAt = 1_000_000;
    expect(LANTERN_EMBER_FADE_MS).toBe(3 * HOUR);

    const samples: Array<[number, number]> = [
      [0, 1],
      [30 * MINUTE, 5 / 6],
      [45 * MINUTE, 3 / 4],
      [90 * MINUTE, 1 / 2],
      [135 * MINUTE, 1 / 4],
      [180 * MINUTE, 0],
      [181 * MINUTE, 0],
    ];
    for (const [elapsed, expected] of samples) {
      expect(lanternWarmth(litAt, litAt + elapsed, LANTERN_EMBER_FADE_MS)).toBeCloseTo(expected, 10);
    }
  });

  it("names the three calm stages without ever counting down", () => {
    const litAt = 5_000_000;
    expect(lanternGlowStage(litAt, litAt, LANTERN_EMBER_FADE_MS)).toBe("radiant");
    expect(lanternGlowStage(litAt, litAt + 59 * MINUTE, LANTERN_EMBER_FADE_MS)).toBe("radiant");
    expect(lanternGlowStage(litAt, litAt + 60 * MINUTE, LANTERN_EMBER_FADE_MS)).toBe("warm");
    expect(lanternGlowStage(litAt, litAt + 119 * MINUTE, LANTERN_EMBER_FADE_MS)).toBe("warm");
    expect(lanternGlowStage(litAt, litAt + 120 * MINUTE, LANTERN_EMBER_FADE_MS)).toBe("ember");
    expect(lanternGlowStage(litAt, litAt + 179 * MINUTE, LANTERN_EMBER_FADE_MS)).toBe("ember");
    expect(lanternGlowStage(litAt, litAt + 180 * MINUTE, LANTERN_EMBER_FADE_MS)).toBe("unlit");
  });
});

describe("rolling 24-hour Station Lantern Board", () => {
  it("keeps only lanterns lit within the last day", () => {
    const now = 50 * HOUR;
    expect(LANTERN_ROLLING_TTL_MS).toBe(24 * HOUR);

    const lanterns = [
      boardLantern(0, now - 23 * HOUR),
      boardLantern(1, now - 24 * HOUR + 1),
      boardLantern(2, now - 24 * HOUR),
      boardLantern(3, now - 30 * HOUR),
    ];

    const rolled = rollLanternBoard(lanterns, now);
    expect(rolled.map((lantern) => lantern.id)).toEqual(["board-0", "board-1"]);
  });

  it("lists the newest lanterns first and quietly evicts beyond the fifty cap", () => {
    expect(LANTERN_BOARD_CAP).toBe(50);
    const now = 40 * HOUR;
    const lanterns = Array.from({ length: 55 }, (_, index) =>
      boardLantern(index, now - index * MINUTE),
    );

    const rolled = rollLanternBoard(lanterns, now);
    expect(rolled).toHaveLength(50);
    expect(rolled[0]!.id).toBe("board-0");
    expect(rolled[49]!.id).toBe("board-49");
    expect(rolled.some((lantern) => lantern.id === "board-50")).toBe(false);
  });

  it("leaves a board under the cap untouched", () => {
    const now = 10 * HOUR;
    const lanterns = [boardLantern(0, now - HOUR), boardLantern(1, now - 2 * HOUR)];
    expect(rollLanternBoard(lanterns, now).map((lantern) => lantern.id)).toEqual([
      "board-0",
      "board-1",
    ]);
  });
});

describe("zero-guilt Station Lantern Board copy", () => {
  it("renders the prayer window as calm present-tense context, never a timestamp", () => {
    expect(litDuringCopy("Iftar Glow")).toBe("Lit during Iftar Glow");
    expect(litDuringCopy(" Suhoor Glow ")).toBe("Lit during Suhoor Glow");
    expect(litDuringCopy("")).toBe("Lit softly");
    expect(litDuringCopy("   ")).toBe("Lit softly");
  });

  it("keeps board and lantern copy free of counters, elapsed time and absence", () => {
    const boardCopy = [
      COPY.board,
      COPY.boardTitle,
      COPY.boardHint,
      COPY.boardLightCta,
      COPY.boardEmpty,
      COPY.boardLink,
      COPY.lanternStand,
      COPY.glowRadiant,
      COPY.glowWarm,
      COPY.glowEmber,
      COPY.glowUnlit,
      COPY.sayAmeen,
      COPY.intentionHeld,
      litDuringCopy("Iftar Glow"),
    ];
    for (const line of boardCopy) {
      expect(line.length).toBeGreaterThan(0);
      // Zero numeric counters, tallies or ratios (Spec #22 §8 rule 3).
      expect(line).not.toMatch(/\d/);
      expect(line).not.toMatch(/\b\d+\s*\/\s*\d+\b/);
      // No elapsed time or absence (rule 2).
      expect(line).not.toMatch(/\b(ago|hours?|minutes?|seconds?|last seen|missed|welcome back)\b/i);
      // Gentle decay, never failure (rule 5).
      expect(line).not.toMatch(/\b(failed|expired|missed|too late|hurry)\b/i);
    }
  });
});

describe("nameless avatar bust", () => {
  it("draws a deterministic bust from the avatar style with no identity", () => {
    const first = avatarBustSvg(STYLE);
    expect(first).toBe(avatarBustSvg(STYLE));
    expect(first).toMatch(/^<svg /);
    expect(first).toMatch(/viewBox="0 0 32 32"/);
    expect(first).toContain("#f0b46a");
    expect(first).not.toMatch(/displayName|userId|email|lastSeen/i);
    expect(first).not.toMatch(/<script|onload=|onclick=|javascript:/i);
  });

  it("changes with the headwear and palette while staying the same size", () => {
    const variants = [
      avatarBustSvg({ ...STYLE, headwearId: 0 }),
      avatarBustSvg({ ...STYLE, headwearId: 3 }),
      avatarBustSvg({ ...STYLE, paletteId: 5 }),
    ];
    expect(new Set(variants).size).toBe(3);
    for (const markup of variants) {
      expect(markup).toMatch(/^<svg /);
      expect(markup).not.toMatch(/<script|onload=/i);
    }
  });
});
