import { describe, expect, it } from "vitest";

import { MAJLIS_CLUSTER_SLOTS } from "../../src/shared/courtyard-layout";
import { WARMTH_RIPPLE, warmthRippleFrame } from "../../src/client/scene/ripples";

describe("Courtyard warmth ripple", () => {
  it("sweeps all six Majlis clusters with a staggered outward golden ring", () => {
    const clusters = MAJLIS_CLUSTER_SLOTS.length;
    expect(clusters).toBe(6);

    const startedAt = 10;
    const midSweep = startedAt + WARMTH_RIPPLE.stagger * (clusters - 1) + WARMTH_RIPPLE.duration * 0.5;

    const frames = Array.from({ length: clusters }, (_, index) =>
      warmthRippleFrame(midSweep, startedAt, index),
    );

    expect(frames.every((frame) => frame.active)).toBe(true);
    expect(frames.every((frame) => frame.opacity > 0)).toBe(true);
    // Later clusters begin their own ring slightly after the foreground one.
    expect(frames[0].progress).toBeGreaterThan(frames[clusters - 1].progress);

    // The ring expands while it fades.
    const early = warmthRippleFrame(startedAt + 0.05, startedAt, 0);
    const late = warmthRippleFrame(startedAt + WARMTH_RIPPLE.duration * 0.8, startedAt, 0);
    expect(late.radiusScale).toBeGreaterThan(early.radiusScale);
    expect(late.opacity).toBeLessThan(early.opacity);

    // Before the tap and after the final cluster, nothing is drawn.
    expect(warmthRippleFrame(startedAt - 0.01, startedAt, 0).active).toBe(false);
    const finished = startedAt + WARMTH_RIPPLE.stagger * (clusters - 1) + WARMTH_RIPPLE.duration + 0.01;
    expect(warmthRippleFrame(finished, startedAt, clusters - 1).active).toBe(false);
  });
});
