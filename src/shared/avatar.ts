import { AVATAR_STYLE_RANGES } from "./constants";
import type { AvatarStyle, GarmentId, HeadwearId, PaletteId, ScarfId } from "./types";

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
