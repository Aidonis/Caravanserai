import { AVATAR_PALETTES } from "./constants";
import type { AvatarStyle } from "./types";

/**
 * A tiny nameless bust for the inspect card and Station Lantern Board rows.
 * It is derived only from the four public silhouette facets, so two visitors
 * can never be told apart by name or id (Spec #22 §8). Deterministic: the same
 * style always draws the same headwear, garment, scarf and palette.
 */
const HEADWEAR: readonly string[] = [
  // 0 · soft cap
  '<path d="M9.6 13.2a6.4 6.4 0 0 1 12.8 0v.6H9.6Z"/>',
  // 1 · wrapped turban
  '<ellipse cx="16" cy="11.6" rx="7" ry="3.4"/><path d="M10.2 11.8c2 1.8 9.6 1.8 11.6 0" fill="none" stroke="rgba(0,0,0,0.22)"/>',
  // 2 · deep hood
  '<path d="M16 4.4c4 0 6.6 3.1 6.6 6.8 0 2.1-.8 3.6-2 4.6H11.4c-1.2-1-2-2.5-2-4.6 0-3.7 2.6-6.8 6.6-6.8Z"/>',
  // 3 · head scarf
  '<path d="M16 4.6c3.6 0 6.2 2.6 6.2 6.2v4.2h-2.6v-3.4c0-2-1.3-3.4-3.6-3.4s-3.6 1.4-3.6 3.4V15H9.8v-4.2c0-3.6 2.6-6.2 6.2-6.2Z"/>',
  // 4 · keffiyeh
  '<path d="M16 4.2c3.9 0 6.8 2.8 6.8 6.5v1.6l2 3.5h-4.2l-1.4-2.2h-6.4l-1.4 2.2H7.2l2-3.5v-1.6c0-3.7 2.9-6.5 6.8-6.5Z"/>',
  // 5 · top knot
  '<path d="M11 12.4a5 5 0 0 1 10 0v1.2H11Z"/><circle cx="16" cy="5.8" r="2.1"/>',
  // 6 · wide brim
  '<ellipse cx="16" cy="10.6" rx="8.4" ry="2.2"/><path d="M11.6 10.4a4.4 4.4 0 0 1 8.8 0Z"/>',
];

const GARMENT: readonly string[] = [
  '<path d="M6.4 31c.5-5.6 2.2-9.6 5.2-11.4h8.8c3 1.8 4.7 5.8 5.2 11.4Z"/>',
  '<path d="M7.2 31c.2-5.4 1.6-9.2 4.4-11h8.8c2.8 1.8 4.2 5.6 4.4 11Z"/>',
  '<path d="M8.6 31c0-5 1.1-8.7 3.4-10.6h8c2.3 1.9 3.4 5.6 3.4 10.6Z"/>',
  '<path d="M5.8 31c.8-5.2 2.7-8.9 5.8-10.9h8.8c3.1 2 5 5.7 5.8 10.9Z"/>',
];

const SCARF: readonly string[] = [
  '<path d="M11.8 19.8c2.6 1.6 5.8 1.6 8.4 0" fill="none" stroke-width="1.5"/>',
  '<path d="M12.2 19.6 16 25.4l3.8-5.8" fill="none" stroke-width="1.5"/>',
  '<path d="M12 19.8c2.4 2.6 5.6 2.6 8 0l1.8 2.4c-3.4 3.2-8.2 3.2-11.6 0Z"/>',
  '<path d="M11.8 20.2h8.4" fill="none" stroke-width="1.7"/>',
];

const HEAD_TONE = "#e8c3a0";
const FACE_SHADOW = "rgba(255, 214, 170, 0.18)";

export function avatarBustSvg(style: AvatarStyle): string {
  const palette = AVATAR_PALETTES[style.paletteId] ?? AVATAR_PALETTES[0];
  const headwear = HEADWEAR[style.headwearId] ?? HEADWEAR[0];
  const garment = GARMENT[style.garmentId] ?? GARMENT[0];
  const scarf = SCARF[style.scarfId] ?? SCARF[0];

  return (
    '<svg viewBox="0 0 32 32" width="32" height="32" role="img" aria-hidden="true" focusable="false" ' +
    `data-headwear="${style.headwearId}" data-garment="${style.garmentId}" data-scarf="${style.scarfId}" data-palette="${style.paletteId}">` +
    `<circle cx="16" cy="12.4" r="6.4" fill="${HEAD_TONE}"/>` +
    `<path d="M9.6 12.6a6.4 6.4 0 0 1 12.8 0v1.8a6.4 6.4 0 0 1-12.8 0Z" fill="${FACE_SHADOW}"/>` +
    `<g fill="${palette.robe}">${garment}</g>` +
    `<g fill="${palette.scarf}">${scarf}</g>` +
    `<g fill="${palette.trim}">${headwear}</g>` +
    "</svg>"
  );
}
