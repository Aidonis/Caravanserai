import { AVATAR_STYLE_RANGES } from "./constants";
import type { AvatarState, AvatarStyle, GarmentId, HeadwearId, PaletteId, ScarfId } from "./types";

function pick(bound: number, random: () => number): number {
  const raw = Math.floor(random() * bound);
  if (!Number.isFinite(raw) || raw < 0) return 0;
  return Math.min(raw, bound - 1);
}

/** Deterministically sample the curated look from any [0, 1) source. */
export function generateAvatarStyle(random: () => number = Math.random): AvatarStyle {
  return {
    headwearId: pick(AVATAR_STYLE_RANGES.headwearId, random) as HeadwearId,
    garmentId: pick(AVATAR_STYLE_RANGES.garmentId, random) as GarmentId,
    scarfId: pick(AVATAR_STYLE_RANGES.scarfId, random) as ScarfId,
    paletteId: pick(AVATAR_STYLE_RANGES.paletteId, random) as PaletteId,
  };
}

function isIntInRange(value: unknown, upperExclusive: number): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < upperExclusive;
}

export function isValidAvatarStyle(value: unknown): value is AvatarStyle {
  if (typeof value !== "object" || value === null) return false;
  const style = value as Record<string, unknown>;
  return (
    isIntInRange(style.headwearId, AVATAR_STYLE_RANGES.headwearId) &&
    isIntInRange(style.garmentId, AVATAR_STYLE_RANGES.garmentId) &&
    isIntInRange(style.scarfId, AVATAR_STYLE_RANGES.scarfId) &&
    isIntInRange(style.paletteId, AVATAR_STYLE_RANGES.paletteId)
  );
}

/** The full curated silhouette space: 7 headwear x 4 garment x 4 scarf x 8 palette. */
export const AVATAR_COMBINATION_COUNT =
  AVATAR_STYLE_RANGES.headwearId *
  AVATAR_STYLE_RANGES.garmentId *
  AVATAR_STYLE_RANGES.scarfId *
  AVATAR_STYLE_RANGES.paletteId;

/** Every modular silhouette in a stable headwear -> garment -> scarf -> palette order. */
export function allAvatarStyles(): AvatarStyle[] {
  const styles: AvatarStyle[] = [];
  for (let headwearId = 0; headwearId < AVATAR_STYLE_RANGES.headwearId; headwearId++) {
    for (let garmentId = 0; garmentId < AVATAR_STYLE_RANGES.garmentId; garmentId++) {
      for (let scarfId = 0; scarfId < AVATAR_STYLE_RANGES.scarfId; scarfId++) {
        for (let paletteId = 0; paletteId < AVATAR_STYLE_RANGES.paletteId; paletteId++) {
          styles.push({
            headwearId: headwearId as HeadwearId,
            garmentId: garmentId as GarmentId,
            scarfId: scarfId as ScarfId,
            paletteId: paletteId as PaletteId,
          });
        }
      }
    }
  }
  return styles;
}

/** Presentation metadata for the six cozy in-world Avatar States (Spec #22 §18). */
export interface AvatarStateMeta {
  id: AvatarState;
  label: string;
  copy: string;
  glyph: string;
}

export const AVATAR_STATE_LIST: readonly AvatarStateMeta[] = [
  { id: "travelling", label: "Travelling", copy: "Strolling gently through the Courtyard", glyph: "🚶" },
  { id: "resting", label: "Resting", copy: "Resting comfortably on cushions", glyph: "🛋️" },
  { id: "reading", label: "Reading", copy: "Reading by soft lantern light", glyph: "📖" },
  { id: "reflecting", label: "Reflecting", copy: "Quiet reflection in your Majlis", glyph: "🌙" },
  { id: "cooking", label: "Cooking", copy: "Brewing warm tea for the Courtyard", glyph: "☕" },
  { id: "working", label: "Working", copy: "Quietly studying alongside others", glyph: "✍️" },
] as const;

export const AVATAR_STATE_META: Record<AvatarState, AvatarStateMeta> = Object.fromEntries(
  AVATAR_STATE_LIST.map((state) => [state.id, state]),
) as Record<AvatarState, AvatarStateMeta>;

/** A stable key covering every visual input so the 3D mesh can rebuild only when needed. */
export function avatarAppearanceKey(
  style: AvatarStyle,
  avatarState: AvatarState,
  quietMode: boolean,
): string {
  return [
    style.headwearId,
    style.garmentId,
    style.scarfId,
    style.paletteId,
    avatarState,
    quietMode ? "quiet" : "warm",
  ].join(":");
}
