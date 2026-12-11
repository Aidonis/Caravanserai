import { describe, expect, it } from "vitest";

import { AVATAR_STATE_LIST } from "../../src/shared/avatar";
import { CARAVAN_MAX_MEMBERS, AMEEN_WINDOW_MS } from "../../src/shared/constants";
import {
  DEMO_COMPANION_MAX,
  DEMO_COMPANION_MIN,
  DEMO_COMPANION_NAMES,
  DEMO_KETTLE_HOST_NAMES,
  buildDemoAmeenWindow,
  buildDemoKettleState,
  createDemoCaravanSandbox,
  cueDemoCompanionLantern,
  isDirectorDrawerEnabled,
  lightDemoSelfLantern,
  pourDemoKettle,
  refillDemoKettle,
  rekindleDemoLantern,
  updateDemoSelf,
  type DemoCaravanSandbox,
} from "../../src/shared/demo-caravan";
import { caravanLanternGlowStage, isCaravanLantern } from "../../src/shared/lanterns";
import type { AvatarStyle } from "../../src/shared/types";

const NOW = 1_760_000_000_000;

const SELF_STYLE: AvatarStyle = { headwearId: 6, garmentId: 2, scarfId: 3, paletteId: 5 };

function sandbox(seed = "judge-alpha", identityNonce?: string): DemoCaravanSandbox {
  return createDemoCaravanSandbox({
    visitorSeed: seed,
    identityNonce,
    now: NOW,
    selfDisplayName: "Layla",
    selfStyle: SELF_STYLE,
    selfState: "travelling",
    quietMode: false,
  });
}

describe("?demo=1 query detection", () => {
  it("enables the Director Drawer only for demo=1", () => {
    expect(isDirectorDrawerEnabled("?demo=1")).toBe(true);
    expect(isDirectorDrawerEnabled("demo=1")).toBe(true);
    expect(isDirectorDrawerEnabled("?foo=bar&demo=1")).toBe(true);
    expect(isDirectorDrawerEnabled("?demo=0")).toBe(false);
    expect(isDirectorDrawerEnabled("?demo=true")).toBe(false);
    expect(isDirectorDrawerEnabled("?demolition=1")).toBe(false);
    expect(isDirectorDrawerEnabled("")).toBe(false);
  });
});

describe("Demo Caravan seeding", () => {
  it("is deterministic for one visitor seed", () => {
    expect(sandbox("judge-alpha")).toEqual(sandbox("judge-alpha"));
    expect(sandbox("judge-alpha").snapshot.caravanId).not.toBe(
      sandbox("judge-beta").snapshot.caravanId,
    );
  });

  it("seats six or seven companions plus the visitor inside the max of eight", () => {
    for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
      const state = sandbox(seed);
      const companions = state.snapshot.members.filter(
        (member) => member.userId !== state.selfUserId,
      );
      expect(companions.length).toBeGreaterThanOrEqual(DEMO_COMPANION_MIN);
      expect(companions.length).toBeLessThanOrEqual(DEMO_COMPANION_MAX);
      expect(state.snapshot.members.length).toBe(companions.length + 1);
      expect(state.snapshot.members.length).toBeLessThanOrEqual(CARAVAN_MAX_MEMBERS);
      expect(new Set(state.snapshot.members.map((member) => member.displayName)).size).toBe(
        state.snapshot.members.length,
      );
    }
  });

  it("varies Avatar States and keeps every modular silhouette distinct", () => {
    const state = sandbox("judge-alpha");
    const companions = state.snapshot.members.filter(
      (member) => member.userId !== state.selfUserId,
    );
    const states = new Set(companions.map((member) => member.avatarState));
    expect(states.size).toBeGreaterThanOrEqual(6);

    const styleKeys = new Set(
      state.snapshot.members.map(
        (member) =>
          `${member.avatarStyle.headwearId}:${member.avatarStyle.garmentId}:${member.avatarStyle.scarfId}:${member.avatarStyle.paletteId}`,
      ),
    );
    expect(styleKeys.size).toBe(state.snapshot.members.length);

    const self = state.snapshot.members.find((member) => member.userId === state.selfUserId);
    expect(self?.displayName).toBe("Layla");
    expect(self?.avatarStyle).toEqual(SELF_STYLE);
    expect(AVATAR_STATE_LIST.map((entry) => entry.id)).toContain(self?.avatarState);
  });

  it("lights active named lanterns in radiant, warm and soft-ember stages", () => {
    const state = sandbox("judge-alpha");
    const companions = state.snapshot.members.filter(
      (member) => member.userId !== state.selfUserId,
    );
    expect(state.snapshot.lanterns).toHaveLength(companions.length);
    for (const lantern of state.snapshot.lanterns) {
      expect(isCaravanLantern(lantern)).toBe(true);
      expect(lantern.displayName.length).toBeGreaterThan(0);
    }
    const stages = new Set(
      state.snapshot.lanterns.map((lantern) => caravanLanternGlowStage(lantern.litAt, NOW)),
    );
    expect(stages.has("radiant")).toBe(true);
    expect(stages.has("warm")).toBe(true);
    expect(stages.has("ember")).toBe(true);
  });

  it("pre-warms the Welcome Kettle with three or four demo hosts", () => {
    const state = sandbox("judge-alpha");
    expect(state.kettle.senders.length).toBeGreaterThanOrEqual(3);
    expect(state.kettle.senders.length).toBeLessThanOrEqual(4);
    expect(state.kettle.tier === "steaming" || state.kettle.tier === "brimming").toBe(true);
    expect(buildDemoKettleState(state.seed, NOW, "Layla")).toEqual(state.kettle);
  });

  it("never mutates a sandbox in place and leaves another visitor untouched", () => {
    const alpha = sandbox("judge-alpha");
    // Snapshot the original BEFORE any transition so an in-place mutation is
    // caught even when the same object is passed back out.
    const alphaBefore = structuredClone(alpha);
    const beta = sandbox("judge-beta");
    const betaBefore = structuredClone(beta);

    const lit = lightDemoSelfLantern(alpha, "family", "Iftar Glow", NOW);
    cueDemoCompanionLantern(lit.sandbox, NOW);
    pourDemoKettle(alpha);
    refillDemoKettle(alpha, NOW + 1_000);
    updateDemoSelf(alpha, SELF_STYLE, "reading", true, "Mariam");

    expect(alpha).toEqual(alphaBefore);
    expect(lit.sandbox).not.toBe(alpha);
    expect(beta).toEqual(betaBefore);
    expect(alpha.snapshot.lanterns).not.toEqual(beta.snapshot.lanterns);
    expect(alpha.kettle).not.toEqual(betaBefore.kettle);
  });

  it("keeps kettle hosts strictly disjoint from online companions", () => {
    const companions = new Set<string>(DEMO_COMPANION_NAMES);
    expect(new Set(DEMO_KETTLE_HOST_NAMES).size).toBe(DEMO_KETTLE_HOST_NAMES.length);
    for (const host of DEMO_KETTLE_HOST_NAMES) {
      expect(companions.has(host)).toBe(false);
    }
  });

  it("keeps the warm layout deterministic while identity ids are fresh per session", () => {
    const first = sandbox("judge-alpha", "session-a");
    const second = sandbox("judge-alpha", "session-b");

    // The visual circle and every lit moment stay exactly the same.
    expect(first.snapshot.members.map((member) => member.displayName)).toEqual(
      second.snapshot.members.map((member) => member.displayName),
    );
    const view = (state: DemoCaravanSandbox) =>
      state.snapshot.lanterns.map((lantern) => ({
        displayName: lantern.displayName,
        intentionId: lantern.intentionId,
        prayerWindow: lantern.prayerWindow,
        litAt: lantern.litAt,
      }));
    expect(view(first)).toEqual(view(second));

    // But no ledgable id is reused across sessions.
    expect(first.selfUserId).not.toBe(second.selfUserId);
    expect(first.snapshot.lanterns.map((lantern) => lantern.id)).not.toEqual(
      second.snapshot.lanterns.map((lantern) => lantern.id),
    );
    expect(first.snapshot.caravanId).not.toBe(second.snapshot.caravanId);

    const window = (identityNonce: string) =>
      buildDemoAmeenWindow({
        seed: "director",
        sequence: 1,
        lanternId: `director-lantern-${identityNonce}-1`,
        intentionId: "family",
        now: NOW,
        identityNonce,
      });
    expect(window("session-a").id).not.toBe(window("session-b").id);
  });
});

describe("Demo Caravan transitions", () => {
  it("lights the visitor's own lantern, replacing an earlier one and opening a live window", () => {
    const start = sandbox();
    const companions = start.snapshot.lanterns.length;

    const first = lightDemoSelfLantern(start, "family", "Iftar Glow", NOW);
    expect(first.sandbox.snapshot.lanterns).toHaveLength(companions + 1);
    const selfLantern = first.sandbox.snapshot.lanterns.find(
      (lantern) => lantern.userId === first.sandbox.selfUserId,
    );
    expect(selfLantern?.intentionId).toBe("family");
    expect(selfLantern?.litAt).toBe(NOW);
    expect(first.window.lanternId).toBe(selfLantern?.id);
    expect(first.window.intentionId).toBe("family");
    expect(first.window.expiresAt).toBe(NOW + AMEEN_WINDOW_MS);
    expect(first.sandbox.sequence).toBe(start.sequence + 1);

    const second = lightDemoSelfLantern(first.sandbox, "peace", "Asr", NOW + 10);
    expect(second.sandbox.snapshot.lanterns).toHaveLength(companions + 1);
    expect(second.window.id).not.toBe(first.window.id);
    expect(second.sandbox.snapshot.lanterns.filter((l) => l.userId === start.selfUserId)).toHaveLength(1);
  });

  it("cues a companion lantern in place and opens a fresh named window", () => {
    const start = sandbox();
    const transition = cueDemoCompanionLantern(start, NOW, "gratitude");
    const companionIds = new Set(
      start.snapshot.members
        .filter((member) => member.userId !== start.selfUserId)
        .map((member) => member.userId),
    );
    const cued = transition.sandbox.snapshot.lanterns.find(
      (lantern) => lantern.id === transition.window.lanternId,
    );
    expect(cued).toBeDefined();
    expect(companionIds.has(cued!.userId)).toBe(true);
    expect(cued!.litAt).toBe(NOW);
    expect(cued!.intentionId).toBe("gratitude");
    expect(transition.sandbox.snapshot.lanterns).toHaveLength(start.snapshot.lanterns.length);
    expect(transition.window.id).not.toBe(
      cueDemoCompanionLantern(transition.sandbox, NOW).window.id,
    );
  });

  it("pours the kettle idle and refills it to the pre-warmed welcome", () => {
    const start = sandbox();
    expect(start.kettle.tier).not.toBe("idle");

    const poured = pourDemoKettle(start);
    expect(poured.kettle.tier).toBe("idle");
    expect(poured.kettle.senders).toEqual([]);
    expect(start.kettle.tier).not.toBe("idle");

    const refilled = refillDemoKettle(poured, NOW + 5_000);
    expect(refilled.kettle.tier === "steaming" || refilled.kettle.tier === "brimming").toBe(true);
    expect(refilled.kettle.senders.length).toBeGreaterThanOrEqual(3);
  });

  it("re-kindles one named lantern with a shimmer only, leaving its decay intact", () => {
    const start = sandbox();
    const target = start.snapshot.lanterns[0]!;
    const later = NOW + 90_000;
    const reflow = rekindleDemoLantern(start, target.id, later);
    expect(reflow).not.toBeNull();
    expect(reflow!.lantern.id).toBe(target.id);
    expect(reflow!.lantern.litAt).toBe(target.litAt);
    expect(reflow!.sandbox).toEqual(start);
    expect(reflow!.sandbox.snapshot.lanterns).toHaveLength(start.snapshot.lanterns.length);
    expect(rekindleDemoLantern(start, "missing", later)).toBeNull();
  });

  it("keeps the visitor's own name and silhouette in step", () => {
    const start = sandbox();
    const nextStyle: AvatarStyle = { headwearId: 0, garmentId: 0, scarfId: 0, paletteId: 0 };
    const updated = updateDemoSelf(start, nextStyle, "reading", true, "Mariam");
    const self = updated.snapshot.members.find((member) => member.userId === start.selfUserId);
    expect(self?.avatarStyle).toEqual(nextStyle);
    expect(self?.avatarState).toBe("reading");
    expect(self?.quietMode).toBe(true);
    expect(self?.displayName).toBe("Mariam");
    expect(start.snapshot.members.find((m) => m.userId === start.selfUserId)?.displayName).toBe(
      "Layla",
    );
  });
});
