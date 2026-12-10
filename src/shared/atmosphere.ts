/**
 * Five-prayer diurnal atmosphere, Oklab keyframe interpolation and the offline
 * 29.53-day Hijri lunar phase (Spec #22 §3-4).
 *
 * This module is deliberately free of Three.js so Vitest can exhaustively walk
 * the 24-hour and 29.53-day cycles in Node. The renderer consumes
 * `atmosphereUniforms()` and converts the linear RGB triples to THREE.Color.
 */

export const SYNODIC_MONTH_DAYS = 29.53;

export type Rgb = [number, number, number];
export type Rgb3 = [number, number, number];

export type DiurnalPhaseName =
  | "isha"
  | "fajr"
  | "duha"
  | "dhuhr"
  | "asr"
  | "maghrib";

export interface AtmosphereKeyframe {
  hour: number;
  name: DiurnalPhaseName;
  zenithHex: number;
  horizonHex: number;
  lightHex: number;
  lightIntensity: number;
  ambientHex: number;
  ambientIntensity: number;
  gradeHex: number;
  gradeOpacity: number;
  nightFactor: number;
  lanternBoost: number;
  brightness: number;
}

/**
 * Twelve diurnal keyframes copied from the final-frame prototype. Hours 0.00
 * and 24.00 are identical so the loop is seamless; the steep 18.55 -> 19.10
 * step produces the Maghrib crimson dip. The names span the five-prayer cycle
 * plus Sunrise (Duha).
 */
export const ATMOSPHERE_KEYFRAMES: readonly AtmosphereKeyframe[] = [
  { hour: 0.0, name: "isha", zenithHex: 0x050919, horizonHex: 0x111a34, lightHex: 0x6284c9, lightIntensity: 0.35, ambientHex: 0x1a2444, ambientIntensity: 0.55, gradeHex: 0x1b274f, gradeOpacity: 0.56, nightFactor: 1.0, lanternBoost: 1.1, brightness: 0.74 },
  { hour: 3.8, name: "isha", zenithHex: 0x060b20, horizonHex: 0x162244, lightHex: 0x7aa0e8, lightIntensity: 0.38, ambientHex: 0x1d284c, ambientIntensity: 0.58, gradeHex: 0x1e2c59, gradeOpacity: 0.52, nightFactor: 0.96, lanternBoost: 1.15, brightness: 0.78 },
  { hour: 4.6, name: "isha", zenithHex: 0x0d1538, horizonHex: 0x4b3f66, lightHex: 0xb6b8f5, lightIntensity: 0.55, ambientHex: 0x2d2c54, ambientIntensity: 0.68, gradeHex: 0x36325e, gradeOpacity: 0.4, nightFactor: 0.72, lanternBoost: 1.35, brightness: 0.86 },
  { hour: 5.45, name: "fajr", zenithHex: 0x1b2756, horizonHex: 0xc26e68, lightHex: 0xf7a886, lightIntensity: 1.05, ambientHex: 0x4c3a54, ambientIntensity: 0.78, gradeHex: 0x70495e, gradeOpacity: 0.28, nightFactor: 0.3, lanternBoost: 0.9, brightness: 0.95 },
  { hour: 6.7, name: "duha", zenithHex: 0x2c568e, horizonHex: 0xe8ab74, lightHex: 0xffd2a1, lightIntensity: 1.85, ambientHex: 0x6b6070, ambientIntensity: 0.85, gradeHex: 0xc4966e, gradeOpacity: 0.16, nightFactor: 0.04, lanternBoost: 0.32, brightness: 1.08 },
  { hour: 9.2, name: "duha", zenithHex: 0x286cb0, horizonHex: 0xe6cfa8, lightHex: 0xffe8c2, lightIntensity: 2.25, ambientHex: 0x7b7888, ambientIntensity: 0.95, gradeHex: 0xe3d0b1, gradeOpacity: 0.1, nightFactor: 0.0, lanternBoost: 0.16, brightness: 1.14 },
  { hour: 12.5, name: "dhuhr", zenithHex: 0x1d63a8, horizonHex: 0xd8c39e, lightHex: 0xfff2d9, lightIntensity: 2.5, ambientHex: 0x828496, ambientIntensity: 1.0, gradeHex: 0xe6d8be, gradeOpacity: 0.08, nightFactor: 0.0, lanternBoost: 0.12, brightness: 1.16 },
  { hour: 16.0, name: "asr", zenithHex: 0x224c8c, horizonHex: 0xe2a86b, lightHex: 0xffc67d, lightIntensity: 2.05, ambientHex: 0x6b5c6e, ambientIntensity: 0.86, gradeHex: 0xc98e55, gradeOpacity: 0.18, nightFactor: 0.0, lanternBoost: 0.28, brightness: 1.07 },
  { hour: 18.55, name: "asr", zenithHex: 0x281d4e, horizonHex: 0xd96638, lightHex: 0xff9a4d, lightIntensity: 1.35, ambientHex: 0x452d47, ambientIntensity: 0.72, gradeHex: 0x7d3f3d, gradeOpacity: 0.22, nightFactor: 0.18, lanternBoost: 1.2, brightness: 0.99 },
  { hour: 19.1, name: "maghrib", zenithHex: 0x1c143d, horizonHex: 0xb83c34, lightHex: 0xff7b42, lightIntensity: 0.85, ambientHex: 0x32213d, ambientIntensity: 0.64, gradeHex: 0x4b2a46, gradeOpacity: 0.3, nightFactor: 0.44, lanternBoost: 1.4, brightness: 0.92 },
  { hour: 20.4, name: "isha", zenithHex: 0x080d22, horizonHex: 0x1a2142, lightHex: 0x6e8ed1, lightIntensity: 0.38, ambientHex: 0x1c2545, ambientIntensity: 0.56, gradeHex: 0x1e274a, gradeOpacity: 0.5, nightFactor: 0.94, lanternBoost: 1.1, brightness: 0.78 },
  { hour: 24.0, name: "isha", zenithHex: 0x050919, horizonHex: 0x111a34, lightHex: 0x6284c9, lightIntensity: 0.35, ambientHex: 0x1a2444, ambientIntensity: 0.55, gradeHex: 0x1b274f, gradeOpacity: 0.56, nightFactor: 1.0, lanternBoost: 1.1, brightness: 0.74 },
];

/** Exact sRGB -> linear (IEC 61966-2-1); never pow(1/2.2), which fogs the toe. */
export function srgbHexToLinear(hex: number): Rgb {
  const toLinear = (channel: number): number => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return [toLinear((hex >> 16) & 0xff), toLinear((hex >> 8) & 0xff), toLinear(hex & 0xff)];
}

function linearSrgbToOklab(color: Rgb): Rgb {
  const [r, g, b] = color;
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l3 = Math.cbrt(l);
  const m3 = Math.cbrt(m);
  const s3 = Math.cbrt(s);
  return [
    0.2104542553 * l3 + 0.793617785 * m3 - 0.0040720468 * s3,
    1.9779984951 * l3 - 2.428592205 * m3 + 0.4505937099 * s3,
    0.0259040371 * l3 + 0.7827717662 * m3 - 0.808675766 * s3,
  ];
}

function oklabToLinearSrgb(lab: Rgb): Rgb {
  const [L, a, b] = lab;
  const l = L + 0.3963377774 * a + 0.2158037573 * b;
  const m = L - 0.1055613458 * a - 0.0638541728 * b;
  const s = L - 0.0894841775 * a - 1.291485548 * b;
  const l3 = l * l * l;
  const m3 = m * m * m;
  const s3 = s * s * s;
  return [
    Math.max(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3, 0),
    Math.max(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3, 0),
    Math.max(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3, 0),
  ];
}

/** Perceptual Oklab interpolation of two linear-sRGB colors. */
export function mixOklab(a: Rgb, b: Rgb, t: number): Rgb {
  if (t <= 0) return [...a];
  if (t >= 1) return [...b];
  const labA = linearSrgbToOklab(a);
  const labB = linearSrgbToOklab(b);
  return oklabToLinearSrgb([
    labA[0] + (labB[0] - labA[0]) * t,
    labA[1] + (labB[1] - labA[1]) * t,
    labA[2] + (labB[2] - labA[2]) * t,
  ]);
}

function smoothstep(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return clamped * clamped * (3 - 2 * clamped);
}

function smoothBell(x: number, start: number, peak: number, end: number): number {
  if (x <= start || x >= end) return 0;
  const t = x < peak ? (x - start) / (peak - start) : (end - x) / (end - peak);
  return smoothstep(t);
}

function normalizeHour(hour: number): number {
  return ((hour % 24) + 24) % 24;
}

export const SUHOOR_GLOW_HOURS = { start: 3.83, peak: 4.72, end: 5.58 } as const;
export const IFTAR_GLOW_HOURS = { start: 17.92, peak: 18.82, end: 19.67 } as const;

export function suhoorGlowForHour(hour: number): number {
  return smoothBell(normalizeHour(hour), SUHOOR_GLOW_HOURS.start, SUHOOR_GLOW_HOURS.peak, SUHOOR_GLOW_HOURS.end);
}

export function iftarGlowForHour(hour: number): number {
  return smoothBell(normalizeHour(hour), IFTAR_GLOW_HOURS.start, IFTAR_GLOW_HOURS.peak, IFTAR_GLOW_HOURS.end);
}

export interface EvaluatedAtmosphere {
  hour: number;
  name: DiurnalPhaseName;
  zenith: Rgb;
  horizon: Rgb;
  light: Rgb;
  lightIntensity: number;
  ambientColor: Rgb;
  ambientIntensity: number;
  gradeColor: Rgb;
  gradeOpacity: number;
  nightFactor: number;
  lanternBoost: number;
  brightness: number;
  suhoorGlow: number;
  iftarGlow: number;
}

/** Smoothstep interpolation between the two surrounding diurnal keyframes. */
export function evaluateAtmosphereKeyframes(hour: number): EvaluatedAtmosphere {
  const h = normalizeHour(hour);
  let index = 0;
  while (
    index < ATMOSPHERE_KEYFRAMES.length - 2 &&
    h > ATMOSPHERE_KEYFRAMES[index + 1].hour
  ) {
    index += 1;
  }
  const a = ATMOSPHERE_KEYFRAMES[index];
  const b = ATMOSPHERE_KEYFRAMES[index + 1];
  const rawT = (h - a.hour) / Math.max(b.hour - a.hour, 0.0001);
  const t = smoothstep(rawT);

  const mixHex = (from: number, to: number): Rgb =>
    t <= 0 ? srgbHexToLinear(from) : t >= 1 ? srgbHexToLinear(to) : mixOklab(srgbHexToLinear(from), srgbHexToLinear(to), t);
  const lerp = (from: number, to: number): number => from + (to - from) * t;

  const suhoorGlow = suhoorGlowForHour(h);
  const iftarGlow = iftarGlowForHour(h);

  return {
    hour: h,
    name: t >= 0.5 ? b.name : a.name,
    zenith: mixHex(a.zenithHex, b.zenithHex),
    horizon: mixHex(a.horizonHex, b.horizonHex),
    light: mixHex(a.lightHex, b.lightHex),
    lightIntensity: lerp(a.lightIntensity, b.lightIntensity),
    ambientColor: mixHex(a.ambientHex, b.ambientHex),
    ambientIntensity: lerp(a.ambientIntensity, b.ambientIntensity),
    gradeColor: mixHex(a.gradeHex, b.gradeHex),
    gradeOpacity: lerp(a.gradeOpacity, b.gradeOpacity),
    nightFactor: lerp(a.nightFactor, b.nightFactor),
    lanternBoost: lerp(a.lanternBoost, b.lanternBoost) + suhoorGlow * 0.35 + iftarGlow * 0.55,
    brightness: lerp(a.brightness, b.brightness),
    suhoorGlow,
    iftarGlow,
  };
}

const SUNRISE_HOUR = 6.3;
const SUNSET_HOUR = 18.95;

export function sunPositionForHour(hour: number): { x: number; y: number } {
  const h = normalizeHour(hour);
  const daySpan = (h - SUNRISE_HOUR) / (SUNSET_HOUR - SUNRISE_HOUR);
  const angle = daySpan * Math.PI;
  return { x: -Math.cos(angle) * 0.36, y: Math.sin(angle) * 0.34 + 0.02 };
}

export function moonPositionForHour(hour: number): { x: number; y: number; visible: number } {
  const h = normalizeHour(hour);
  const moonHour = (h - 18.3 + 24) % 24;
  const moonSpan = moonHour / 12.6;
  const moonAngle = moonSpan * Math.PI;
  const x = -Math.cos(moonAngle) * 0.32;
  const y = Math.sin(moonAngle) * 0.24 + 0.14;
  const visible = moonSpan >= -0.05 && moonSpan <= 1.05 ? Math.sin(Math.min(1, Math.max(0, moonSpan)) * Math.PI) : 0;
  return { x, y, visible };
}

export type LunarPhaseLabel =
  | "New Moon"
  | "Hilal"
  | "Waxing Crescent"
  | "First Quarter"
  | "Waxing Gibbous"
  | "Full Moon (Badr)"
  | "Waning Gibbous"
  | "Last Quarter"
  | "Waning Crescent";

export interface LunarPhaseInfo {
  /** Days since the last new moon, in [0, 29.53). */
  synodicAge: number;
  /** 0 = new moon, 1 = full Badr, back to 0. */
  illumination: number;
  waxing: boolean;
  phaseDirection: Rgb3;
  label: LunarPhaseLabel;
}

function normalizeAge(ageDays: number): number {
  return ((ageDays % SYNODIC_MONTH_DAYS) + SYNODIC_MONTH_DAYS) % SYNODIC_MONTH_DAYS;
}

/** Offline Hijri lunar phase from the 29.53-day synodic month. */
export function lunarPhaseForAge(ageDays: number): LunarPhaseInfo {
  const age = normalizeAge(ageDays);
  const angle = (age / SYNODIC_MONTH_DAYS) * Math.PI * 2;
  const raw: Rgb3 = [Math.sin(angle), 0.14, -Math.cos(angle)];
  const length = Math.hypot(raw[0], raw[1], raw[2]) || 1;
  const phaseDirection: Rgb3 = [raw[0] / length, raw[1] / length, raw[2] / length];
  const illumination = 0.5 * (1 - Math.cos(angle));

  let label: LunarPhaseLabel;
  if (age < 2) label = "Hilal";
  else if (age < 6.5) label = "Waxing Crescent";
  else if (age < 8.5) label = "First Quarter";
  else if (age < 13.5) label = "Waxing Gibbous";
  else if (age < 16.5) label = "Full Moon (Badr)";
  else if (age < 21.5) label = "Waning Gibbous";
  else if (age < 23.5) label = "Last Quarter";
  else label = "Waning Crescent";

  return {
    synodicAge: age,
    illumination,
    waxing: age < SYNODIC_MONTH_DAYS / 2,
    phaseDirection,
    label,
  };
}

/**
 * Restrained lunar bounce. Peak Badr is capped at 40% of the Dhuhr daylight
 * ambient so a full moon reads as moonlight, never a second sun.
 */
export const BADR_AMBIENT_CAP = 0.4;

export function lunarAmbientIntensity(illumination: number): number {
  return Math.max(0, Math.min(BADR_AMBIENT_CAP, illumination));
}

export interface ShaderAtmosphereUniforms {
  hour: number;
  zenith: Rgb;
  horizon: Rgb;
  light: Rgb;
  lightIntensity: number;
  ambientColor: Rgb;
  ambientIntensity: number;
  gradeColor: Rgb;
  gradeOpacity: number;
  brightness: number;
  lanternBoost: number;
  sunPos: { x: number; y: number };
  moonPos: { x: number; y: number };
  moonVisible: number;
  moonPhaseDir: Rgb3;
  moonIllum: number;
  nightFactor: number;
  suhoorGlow: number;
  iftarGlow: number;
  /** Peak ambient curve for the phase, capped at 40% of the daylight bounce. */
  lunarAmbient: number;
  /** Visibility-weighted fill the 3D scene actually receives. */
  lunarFill: number;
  phaseLabel: LunarPhaseLabel;
}

export interface AtmosphereOverrides {
  suhoorGlow?: number | null;
  iftarGlow?: number | null;
}

/** CPU-side shader uniform set for the GLSL3 sky and the 3D scene lights. */
export function atmosphereUniforms(
  hour: number,
  lunarAge: number,
  overrides: AtmosphereOverrides = {},
): ShaderAtmosphereUniforms {
  const evaluated = evaluateAtmosphereKeyframes(hour);
  const sun = sunPositionForHour(hour);
  const moon = moonPositionForHour(hour);
  const phase = lunarPhaseForAge(lunarAge);
  const moonVisible = Math.min(1, Math.max(0, moon.visible * (0.28 + 0.72 * evaluated.nightFactor)));
  const suhoorGlow = overrides.suhoorGlow ?? evaluated.suhoorGlow;
  const iftarGlow = overrides.iftarGlow ?? evaluated.iftarGlow;

  return {
    hour: evaluated.hour,
    zenith: evaluated.zenith,
    horizon: evaluated.horizon,
    light: evaluated.light,
    lightIntensity: evaluated.lightIntensity,
    ambientColor: evaluated.ambientColor,
    ambientIntensity: evaluated.ambientIntensity,
    gradeColor: evaluated.gradeColor,
    gradeOpacity: evaluated.gradeOpacity,
    brightness: evaluated.brightness,
    lanternBoost: evaluated.lanternBoost + suhoorGlow * 0.35 + iftarGlow * 0.55,
    sunPos: sun,
    moonPos: { x: moon.x, y: moon.y },
    moonVisible,
    moonPhaseDir: phase.phaseDirection,
    moonIllum: phase.illumination,
    nightFactor: evaluated.nightFactor,
    suhoorGlow,
    iftarGlow,
    lunarAmbient: lunarAmbientIntensity(phase.illumination),
    lunarFill: lunarAmbientIntensity(phase.illumination) * Math.max(moonVisible, 0.15),
    phaseLabel: phase.label,
  };
}

export interface AtmospherePreviewState {
  active: boolean;
  hour: number | null;
  lunarAge: number | null;
  suhoorGlow: number | null;
  iftarGlow: number | null;
  presetId: string | null;
}

export const AUTO_PREVIEW_STATE: AtmospherePreviewState = Object.freeze({
  active: false,
  hour: null,
  lunarAge: null,
  suhoorGlow: null,
  iftarGlow: null,
  presetId: null,
});

export interface AtmospherePreset {
  id: string;
  label: string;
  hour: number;
  suhoorGlow?: number;
  iftarGlow?: number;
}

export const ATMOSPHERE_PRESETS: readonly AtmospherePreset[] = [
  { id: "fajr", label: "Fajr", hour: 5.45 },
  { id: "duha", label: "Sunrise (Duha)", hour: 9.2 },
  { id: "dhuhr", label: "Dhuhr", hour: 12.5 },
  { id: "asr", label: "Asr", hour: 16.0 },
  { id: "maghrib", label: "Maghrib", hour: 19.1 },
  { id: "isha", label: "Isha", hour: 22.0 },
  { id: "suhoor", label: "Suhoor Glow", hour: SUHOOR_GLOW_HOURS.peak, suhoorGlow: 1, iftarGlow: 0 },
  { id: "iftar", label: "Iftar Glow", hour: IFTAR_GLOW_HOURS.peak, suhoorGlow: 0, iftarGlow: 1 },
];

export interface LunarPhasePreset {
  id: string;
  label: string;
  age: number;
}

export const LUNAR_PHASE_PRESETS: readonly LunarPhasePreset[] = [
  { id: "new", label: "New Moon", age: 0 },
  { id: "crescent", label: "Crescent", age: 3.4 },
  { id: "quarter", label: "First Quarter", age: SYNODIC_MONTH_DAYS / 4 },
  { id: "badr", label: "Full Badr", age: SYNODIC_MONTH_DAYS / 2 },
  { id: "waning", label: "Waning", age: SYNODIC_MONTH_DAYS * 0.76 },
];

export interface ResolvedAtmosphere {
  hour: number;
  lunarAge: number;
  suhoorGlow: number;
  iftarGlow: number;
  preview: boolean;
  presetId: string | null;
}

/** Overlay a session preview on live local time without mutating either. */
export function resolveAtmospherePreview(
  preview: AtmospherePreviewState,
  localHour: number,
  lunarAge: number,
): ResolvedAtmosphere {
  if (!preview.active) {
    const evaluated = evaluateAtmosphereKeyframes(localHour);
    return {
      hour: normalizeHour(localHour),
      lunarAge: normalizeAge(lunarAge),
      suhoorGlow: evaluated.suhoorGlow,
      iftarGlow: evaluated.iftarGlow,
      preview: false,
      presetId: null,
    };
  }

  const hour = normalizeHour(preview.hour ?? localHour);
  const evaluated = evaluateAtmosphereKeyframes(hour);
  return {
    hour,
    lunarAge: normalizeAge(preview.lunarAge ?? lunarAge),
    suhoorGlow: preview.suhoorGlow ?? evaluated.suhoorGlow,
    iftarGlow: preview.iftarGlow ?? evaluated.iftarGlow,
    preview: true,
    presetId: preview.presetId,
  };
}

/** Local wall-clock hour (fractional) in an IANA zone. */
export function hourInTimeZone(epoch: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(epoch));
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((entry) => entry.type === type);
    return part ? Number(part.value) : Number.NaN;
  };
  const hour = read("hour") === 24 ? 0 : read("hour");
  return hour + read("minute") / 60 + read("second") / 3600;
}
