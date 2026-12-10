import { describe, expect, it } from "vitest";

import { isDiegeticHit } from "../../src/client/scene/diegetic-hit";
import { QuietBuffer } from "../../src/client/state/quiet-buffer";
import {
  AVATAR_COMBINATION_COUNT,
  AVATAR_STATE_LIST,
  allAvatarStyles,
  avatarAppearanceKey,
  isValidAvatarStyle,
} from "../../src/shared/avatar";
import { COPY } from "../../src/shared/copy";

describe("896 modular avatar combinations", () => {
  it("enumerates every headwear x garment x scarf x palette look exactly once", () => {
    const styles = allAvatarStyles();

    expect(styles).toHaveLength(896);
    expect(AVATAR_COMBINATION_COUNT).toBe(896);
    expect(new Set(styles.map((style) => JSON.stringify(style))).size).toBe(896);

    expect(new Set(styles.map((style) => style.headwearId))).toEqual(
      new Set([0, 1, 2, 3, 4, 5, 6]),
    );
    expect(new Set(styles.map((style) => style.garmentId))).toEqual(new Set([0, 1, 2, 3]));
    expect(new Set(styles.map((style) => style.scarfId))).toEqual(new Set([0, 1, 2, 3]));
    expect(new Set(styles.map((style) => style.paletteId))).toEqual(
      new Set([0, 1, 2, 3, 4, 5, 6, 7]),
    );

    for (const style of styles) {
      expect(isValidAvatarStyle(style)).toBe(true);
    }
  });
});

describe("six zero-guilt Avatar States", () => {
  it("names only the six cozy states and never Fasting or Exempt", () => {
    expect(AVATAR_STATE_LIST.map((state) => state.id)).toEqual([
      "travelling",
      "resting",
      "reading",
      "reflecting",
      "cooking",
      "working",
    ]);

    const serialized = JSON.stringify(AVATAR_STATE_LIST);
    expect(serialized).not.toMatch(/fast|exempt|offline|idle|away/i);

    for (const state of AVATAR_STATE_LIST) {
      expect(state.label.length).toBeGreaterThan(0);
      expect(state.copy.length).toBeGreaterThan(0);
      expect(state.label).not.toMatch(/\d/);
      expect(state.copy).not.toMatch(/\d/);
    }

    expect(new Set(AVATAR_STATE_LIST.map((state) => state.label)).size).toBe(6);
    expect(AVATAR_STATE_LIST.map((state) => state.label)).toEqual([
      "Travelling",
      "Resting",
      "Reading",
      "Reflecting",
      "Cooking",
      "Working",
    ]);
  });
});

describe("Quiet Mode hospitality buffer", () => {
  it("holds hospitality silently while quiet and releases it in order once quiet ends", () => {
    let quiet = true;
    const buffer = new QuietBuffer(() => quiet);

    expect(buffer.receive({ id: "tea-1", kind: "tea", label: COPY.teaShared })).toBe(true);
    expect(buffer.receive({ id: "tea-2", kind: "tea", label: COPY.teaShared })).toBe(true);
    expect(buffer.size()).toBe(2);

    // Toggling while still quiet must not leak buffered popups.
    expect(buffer.release()).toEqual([]);
    expect(buffer.size()).toBe(2);

    quiet = false;
    const released = buffer.release();
    expect(released.map((event) => event.id)).toEqual(["tea-1", "tea-2"]);
    expect(buffer.size()).toBe(0);
    expect(buffer.release()).toEqual([]);

    // With Quiet Mode off, new hospitality is delivered immediately, not queued.
    expect(buffer.receive({ id: "tea-3", kind: "tea", label: COPY.teaShared })).toBe(false);
    expect(buffer.size()).toBe(0);
  });
});

describe("live 3D silhouette appearance", () => {
  it("gives every style, state and Quiet Mode combination its own mesh key", () => {
    const keys = new Set<string>();
    for (const style of allAvatarStyles()) {
      for (const state of AVATAR_STATE_LIST) {
        keys.add(avatarAppearanceKey(style, state.id, false));
        keys.add(avatarAppearanceKey(style, state.id, true));
      }
    }

    expect(keys.size).toBe(896 * 6 * 2);
    expect(avatarAppearanceKey({ headwearId: 6, garmentId: 3, scarfId: 3, paletteId: 7 }, "working", true)).not.toBe(
      avatarAppearanceKey({ headwearId: 6, garmentId: 3, scarfId: 3, paletteId: 7 }, "working", false),
    );
  });
});

describe("diegetic self-avatar hit-testing", () => {
  it("opens only for a tap inside the thumb-friendly silhouette target", () => {
    const target = { x: 120, y: 640, radius: 50 };

    expect(isDiegeticHit(target, 120, 640)).toBe(true);
    expect(isDiegeticHit(target, 160, 640)).toBe(true);
    expect(isDiegeticHit(target, 260, 640)).toBe(false);
    expect(isDiegeticHit(null, 120, 640)).toBe(false);
  });
});
