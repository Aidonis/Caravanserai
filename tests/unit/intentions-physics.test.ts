import { describe, expect, it } from "vitest";

import {
  LANTERN_COOLDOWN_MS,
  LANTERN_HOOK_COUNT,
  LANTERN_PENDULUM_GENTLE,
} from "../../src/shared/constants";
import { INTENTIONS, INTENTION_IDS, intentionById } from "../../src/shared/intentions";
import {
  LANTERN_HOOK_LAYOUT,
  createLanternPendulum,
  emptyLanternHooks,
  nudgeLanternPendulum,
  oldestLitHook,
  selectLanternHook,
  stepLanternPendulum,
  type LanternOnWall,
} from "../../src/shared/lanterns";
import type { AvatarStyle } from "../../src/shared/types";

const STYLE: AvatarStyle = { headwearId: 0, garmentId: 0, scarfId: 0, paletteId: 0 };

function lantern(hookIndex: number, litAt: number, id = `lantern-${hookIndex}`): LanternOnWall {
  return {
    id,
    hookIndex,
    intentionId: "healing",
    avatarStyle: STYLE,
    prayerWindow: "Isha",
    litAt,
  };
}

describe("eight locked Dua Lantern intentions", () => {
  it("keeps the eight curated intention ids in wheel order", () => {
    expect(INTENTION_IDS).toEqual([
      "healing",
      "guidance",
      "peace",
      "family",
      "hardship",
      "gratitude",
      "knowledge",
      "quiet",
    ]);
    expect(INTENTIONS.map((intention) => intention.id)).toEqual(INTENTION_IDS);
    expect(INTENTIONS).toHaveLength(8);
  });

  it("uses the locked labels, including the unspoken quiet dua", () => {
    expect(INTENTIONS.map((intention) => intention.label)).toEqual([
      "For Health & Healing",
      "For Guidance & Clarity",
      "For Peace & Ease",
      "For Family & Loved Ones",
      "For Those in Hardship",
      "For Gratitude & Barakah",
      "For Knowledge & Growth",
      "A Quiet Dua",
    ]);
    expect(intentionById("quiet").subtitle).toBe("Unspoken, in the heart");
  });

  it("maps the eight intentions to consonant notes from D4 to E5", () => {
    expect(INTENTIONS.map((intention) => intention.noteHz)).toEqual([
      293.66, 329.63, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25,
    ]);
    expect(INTENTIONS.map((intention) => intention.note)).toEqual([
      "D4",
      "E4",
      "G4",
      "A4",
      "B4",
      "C5",
      "D5",
      "E5",
    ]);
    for (let index = 1; index < INTENTIONS.length; index++) {
      expect(INTENTIONS[index].noteHz).toBeGreaterThan(INTENTIONS[index - 1].noteHz);
    }
  });

  it("gives every intention a distinct inline SVG icon motif", () => {
    const icons = INTENTIONS.map((intention) => intention.icon);
    expect(new Set(icons).size).toBe(8);
    for (const icon of icons) {
      expect(icon.length).toBeGreaterThan(20);
      expect(icon).toMatch(/<(path|polygon|circle|ellipse)/);
      expect(icon).not.toMatch(/<script|onload=|onclick=|javascript:/i);
    }
  });
});

describe("Gentle chain pendulum physics", () => {
  it("keeps the locked Gentle Breeze constants", () => {
    expect(LANTERN_PENDULUM_GENTLE).toEqual({
      gravity: 11.5,
      damping: 1.45,
      hangImpulse: 2.1,
      nudgeImpulse: 1.2,
      breezeAmp: 0.025,
    });
  });

  it("keeps a hanging swing bounded and gently decaying", () => {
    const pendulum = createLanternPendulum({
      angle: -0.08,
      angVel: -LANTERN_PENDULUM_GENTLE.hangImpulse,
      phaseOffset: 0.4,
    });

    let firstSecondPeak = 0;
    let lastSecondPeak = 0;
    const dt = 1 / 60;
    for (let frame = 0; frame < 600; frame++) {
      stepLanternPendulum(pendulum, dt, frame * dt);
      expect(Number.isFinite(pendulum.angle)).toBe(true);
      expect(Number.isFinite(pendulum.angVel)).toBe(true);
      expect(Math.abs(pendulum.angle)).toBeLessThan(1.2);
      if (frame < 60) firstSecondPeak = Math.max(firstSecondPeak, Math.abs(pendulum.angle));
      if (frame >= 540) lastSecondPeak = Math.max(lastSecondPeak, Math.abs(pendulum.angle));
    }

    expect(firstSecondPeak).toBeGreaterThan(0.05);
    expect(lastSecondPeak).toBeLessThan(firstSecondPeak);
    expect(Math.abs(pendulum.angVel)).toBeLessThan(LANTERN_PENDULUM_GENTLE.hangImpulse);
  });

  it("stays stable when a frame arrives late", () => {
    const pendulum = createLanternPendulum();
    stepLanternPendulum(pendulum, 1.5, 1.5);
    expect(Number.isFinite(pendulum.angle)).toBe(true);
    expect(Math.abs(pendulum.angle)).toBeLessThan(1.5);
  });

  it("adds a gentle nudge impulse without flipping the swing", () => {
    const pendulum = createLanternPendulum({ angle: 0, angVel: 0, phaseOffset: 0 });
    nudgeLanternPendulum(pendulum, 1);
    expect(pendulum.angVel).toBeCloseTo(LANTERN_PENDULUM_GENTLE.nudgeImpulse, 10);

    nudgeLanternPendulum(pendulum, -1);
    expect(pendulum.angVel).toBeCloseTo(0, 10);
  });
});

describe("sixteen hanging wall hooks", () => {
  it("distributes sixteen distinct hooks across arches, garlands and the left alcove", () => {
    expect(LANTERN_HOOK_COUNT).toBe(16);
    expect(LANTERN_HOOK_LAYOUT).toHaveLength(16);
    expect(LANTERN_HOOK_LAYOUT.map((hook) => hook.hookIndex)).toEqual(
      Array.from({ length: 16 }, (_, index) => index),
    );

    const kinds = LANTERN_HOOK_LAYOUT.map((hook) => hook.kind);
    expect(kinds.filter((kind) => kind === "archway")).toHaveLength(8);
    expect(kinds.filter((kind) => kind === "garland")).toHaveLength(6);
    expect(kinds.filter((kind) => kind === "alcove")).toHaveLength(2);

    for (const hook of LANTERN_HOOK_LAYOUT) {
      expect(hook.nx).toBeGreaterThanOrEqual(0.05);
      expect(hook.nx).toBeLessThanOrEqual(0.95);
      expect(hook.ny).toBeGreaterThanOrEqual(0.15);
      expect(hook.ny).toBeLessThanOrEqual(0.7);
      expect(hook.chain).toBeGreaterThan(0);
    }

    for (let a = 0; a < LANTERN_HOOK_LAYOUT.length; a++) {
      for (let b = a + 1; b < LANTERN_HOOK_LAYOUT.length; b++) {
        const left = LANTERN_HOOK_LAYOUT[a];
        const right = LANTERN_HOOK_LAYOUT[b];
        expect(Math.hypot(left.nx - right.nx, left.ny - right.ny)).toBeGreaterThan(0.05);
      }
    }
  });

  it("targets an exact unlit hook when one is tapped", () => {
    const hooks = emptyLanternHooks();
    expect(selectLanternHook(hooks, 7, () => 0.99)).toBe(7);
  });

  it("falls back to an empty hook when the targeted hook is already lit", () => {
    const hooks = emptyLanternHooks();
    hooks[7] = lantern(7, 1_000);
    const chosen = selectLanternHook(hooks, 7, () => 0);
    expect(chosen).not.toBe(7);
    expect(hooks[chosen]).toBeNull();
  });

  it("chooses an empty hook by default and never an occupied one", () => {
    const hooks = emptyLanternHooks();
    hooks[0] = lantern(0, 1_000);
    hooks[1] = lantern(1, 2_000);
    const chosen = selectLanternHook(hooks, undefined, () => 0);
    expect([0, 1]).not.toContain(chosen);
    expect(hooks[chosen]).toBeNull();
  });

  it("replaces the oldest lit hook only when all sixteen are lit", () => {
    const hooks = emptyLanternHooks();
    for (let index = 0; index < 16; index++) {
      hooks[index] = lantern(index, 10_000 + index * 1_000);
    }

    expect(oldestLitHook(hooks)).toBe(0);
    expect(selectLanternHook(hooks, undefined, () => 0.5)).toBe(0);
    // A tapped hook that is already lit is never replaced by the target itself.
    expect(selectLanternHook(hooks, 9, () => 0.5)).toBe(0);
  });

  it("leaves the fifteen-minute cooldown locked", () => {
    expect(LANTERN_COOLDOWN_MS).toBe(15 * 60 * 1000);
  });
});
