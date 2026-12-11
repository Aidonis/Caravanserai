import { describe, expect, it } from "vitest";

import {
  ATMOSPHERE_KEYFRAMES,
  ATMOSPHERE_PRESETS,
  AUTO_PREVIEW_STATE,
  BADR_AMBIENT_CAP,
  IFTAR_GLOW_HOURS,
  LUNAR_PHASE_PRESETS,
  SUHOOR_GLOW_HOURS,
  SYNODIC_MONTH_DAYS,
  atmosphereUniforms,
  evaluateAtmosphereKeyframes,
  hourInTimeZone,
  iftarGlowForHour,
  lunarAmbientIntensity,
  lunarPhaseForAge,
  mixOklab,
  resolveAtmospherePreview,
  srgbHexToLinear,
  suhoorGlowForHour,
  type Rgb,
  type ShaderAtmosphereUniforms,
} from "../../src/shared/atmosphere";
import {
  getSessionPreview,
  resetSessionPreview,
  setSessionPreview,
} from "../../src/client/state/session-preview";

const HOUR = 60 * 60 * 1000;

function assertRgb(value: Rgb): void {
  expect(value).toHaveLength(3);
  for (const channel of value) {
    expect(Number.isFinite(channel)).toBe(true);
    expect(channel).toBeGreaterThanOrEqual(0);
    expect(channel).toBeLessThanOrEqual(1.5);
  }
}

function assertFiniteUniforms(uniforms: ShaderAtmosphereUniforms): void {
  for (const value of [
    uniforms.sunPos.x,
    uniforms.sunPos.y,
    uniforms.moonPos.x,
    uniforms.moonPos.y,
    uniforms.moonVisible,
    uniforms.moonIllum,
    uniforms.nightFactor,
    uniforms.suhoorGlow,
    uniforms.iftarGlow,
    uniforms.brightness,
    uniforms.lanternBoost,
    uniforms.gradeOpacity,
    uniforms.ambientIntensity,
    uniforms.lunarAmbient,
    uniforms.lunarFill,
    ...uniforms.moonPhaseDir,
  ]) {
    expect(Number.isFinite(value)).toBe(true);
  }
  assertRgb(uniforms.zenith);
  assertRgb(uniforms.horizon);
}

describe("twelve diurnal keyframes across the five-prayer cycle", () => {
  it("ships exactly twelve ordered, seamless keyframes", () => {
    expect(ATMOSPHERE_KEYFRAMES).toHaveLength(12);
    for (let index = 1; index < ATMOSPHERE_KEYFRAMES.length; index++) {
      expect(ATMOSPHERE_KEYFRAMES[index].hour).toBeGreaterThan(ATMOSPHERE_KEYFRAMES[index - 1].hour);
    }
    expect(ATMOSPHERE_KEYFRAMES[0].hour).toBe(0);
    expect(ATMOSPHERE_KEYFRAMES[ATMOSPHERE_KEYFRAMES.length - 1].hour).toBe(24);
    expect(ATMOSPHERE_KEYFRAMES[0].zenithHex).toBe(
      ATMOSPHERE_KEYFRAMES[ATMOSPHERE_KEYFRAMES.length - 1].zenithHex,
    );
    const names = new Set(ATMOSPHERE_KEYFRAMES.map((frame) => frame.name));
    for (const name of ["isha", "fajr", "duha", "dhuhr", "asr", "maghrib"]) {
      expect(names.has(name as never)).toBe(true);
    }
  });

  it("interpolates zenith and horizon in Oklab while leaving the endpoints untouched", () => {
    const midnight = evaluateAtmosphereKeyframes(0);
    const noon = evaluateAtmosphereKeyframes(12.5);
    expect(midnight.zenith).toEqual(srgbHexToLinear(ATMOSPHERE_KEYFRAMES[0].zenithHex));
    expect(noon.zenith).toEqual(
      srgbHexToLinear(ATMOSPHERE_KEYFRAMES.find((frame) => frame.hour === 12.5)!.zenithHex),
    );

    const a: Rgb = srgbHexToLinear(0x101a36);
    const b: Rgb = srgbHexToLinear(0xe2a86b);
    expect(mixOklab(a, b, 0)[0]).toBeCloseTo(a[0], 5);
    expect(mixOklab(a, b, 1)[1]).toBeCloseTo(b[1], 5);
    const middle = mixOklab(a, b, 0.5);
    expect(middle[0]).toBeGreaterThan(Math.min(a[0], b[0]));
    expect(middle[0]).toBeLessThan(Math.max(a[0], b[0]));
  });

  it("wraps 24 hours back to the midnight keyframe and clamps night factor", () => {
    const midnight = evaluateAtmosphereKeyframes(0);
    const wrapped = evaluateAtmosphereKeyframes(24);
    const nextDay = evaluateAtmosphereKeyframes(48);
    expect(wrapped.zenith).toEqual(midnight.zenith);
    expect(nextDay.horizon).toEqual(midnight.horizon);
    expect(midnight.nightFactor).toBeCloseTo(1, 5);
    expect(evaluateAtmosphereKeyframes(12.5).nightFactor).toBeCloseTo(0, 5);
    expect(evaluateAtmosphereKeyframes(-2).nightFactor).toBeGreaterThan(0.9);
  });
});

describe("sun, moon and Suhoor / Iftar Glow", () => {
  it("raises the sun across the day and parks it below the horizon at night", () => {
    const sunrise = atmosphereUniforms(6.4, 0);
    const noon = atmosphereUniforms(12.5, 0);
    const midnight = atmosphereUniforms(0, 0);
    expect(noon.sunPos.y).toBeGreaterThan(sunrise.sunPos.y);
    expect(sunrise.sunPos.y).toBeGreaterThan(midnight.sunPos.y);
    expect(midnight.sunPos.y).toBeLessThanOrEqual(0.02);
  });

  it("opens Suhoor Glow around Fajr and Iftar Glow around Maghrib", () => {
    expect(SUHOOR_GLOW_HOURS.start).toBeLessThan(SUHOOR_GLOW_HOURS.peak);
    expect(SUHOOR_GLOW_HOURS.peak).toBeLessThan(SUHOOR_GLOW_HOURS.end);
    expect(suhoorGlowForHour(SUHOOR_GLOW_HOURS.start)).toBeCloseTo(0, 5);
    expect(suhoorGlowForHour(SUHOOR_GLOW_HOURS.peak)).toBeCloseTo(1, 5);
    expect(suhoorGlowForHour(SUHOOR_GLOW_HOURS.end)).toBeCloseTo(0, 5);
    expect(suhoorGlowForHour(12)).toBe(0);

    expect(iftarGlowForHour(IFTAR_GLOW_HOURS.peak)).toBeCloseTo(1, 5);
    expect(iftarGlowForHour(IFTAR_GLOW_HOURS.start)).toBeCloseTo(0, 5);
    expect(iftarGlowForHour(IFTAR_GLOW_HOURS.end)).toBeCloseTo(0, 5);
    expect(iftarGlowForHour(12)).toBe(0);
  });

  it("outputs finite shader uniforms for every hour of the 24-hour cycle", () => {
    for (let hour = 0; hour < 24; hour += 0.25) {
      assertFiniteUniforms(atmosphereUniforms(hour, (hour / 24) * SYNODIC_MONTH_DAYS));
    }
    const peakIftar = atmosphereUniforms(IFTAR_GLOW_HOURS.peak, 0);
    expect(peakIftar.iftarGlow).toBeGreaterThan(0.9);
    const peakSuhoor = atmosphereUniforms(SUHOOR_GLOW_HOURS.peak, 0);
    expect(peakSuhoor.suhoorGlow).toBeGreaterThan(0.9);
  });
});

describe("29.53-day Hijri lunar phase", () => {
  it("darkens at new moon, reaches full Badr at the half month and returns", () => {
    expect(SYNODIC_MONTH_DAYS).toBe(29.53);
    expect(lunarPhaseForAge(0).illumination).toBeCloseTo(0, 6);
    expect(lunarPhaseForAge(SYNODIC_MONTH_DAYS / 2).illumination).toBeCloseTo(1, 6);
    expect(lunarPhaseForAge(SYNODIC_MONTH_DAYS).illumination).toBeCloseTo(0, 6);
    expect(lunarPhaseForAge(SYNODIC_MONTH_DAYS / 2).label).toBe("Full Moon (Badr)");
    expect(lunarPhaseForAge(0).waxing).toBe(true);
    expect(lunarPhaseForAge(SYNODIC_MONTH_DAYS * 0.75).waxing).toBe(false);
  });

  it("returns a unit phase direction for every age in the synodic cycle", () => {
    for (let age = 0; age < SYNODIC_MONTH_DAYS; age += 0.5) {
      const phase = lunarPhaseForAge(age);
      const [x, y, z] = phase.phaseDirection;
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5);
      expect(phase.illumination).toBeGreaterThanOrEqual(0);
      expect(phase.illumination).toBeLessThanOrEqual(1);
      expect(phase.synodicAge).toBeGreaterThanOrEqual(0);
      expect(phase.synodicAge).toBeLessThan(SYNODIC_MONTH_DAYS);
    }
  });

  it("caps peak Badr ambient far below the daylight bounce", () => {
    const daylight = atmosphereUniforms(12.5, SYNODIC_MONTH_DAYS / 2);
    const badr = atmosphereUniforms(0, SYNODIC_MONTH_DAYS / 2);
    expect(BADR_AMBIENT_CAP).toBeCloseTo(0.4, 5);
    expect(lunarAmbientIntensity(1)).toBeCloseTo(BADR_AMBIENT_CAP, 5);
    expect(lunarAmbientIntensity(0)).toBe(0);
    expect(badr.lunarAmbient).toBeCloseTo(BADR_AMBIENT_CAP, 2);
    expect(badr.lunarAmbient).toBeLessThanOrEqual(daylight.ambientIntensity * 0.4 + 1e-6);
    expect(badr.moonIllum).toBeCloseTo(1, 5);
  });
});

describe("Atmosphere Preview override + Auto reset", () => {
  it("offers the five-prayer cycle plus Suhoor and Iftar Glow presets", () => {
    const ids = ATMOSPHERE_PRESETS.map((preset) => preset.id);
    expect(ids).toEqual(["fajr", "duha", "dhuhr", "asr", "maghrib", "isha", "suhoor", "iftar"]);
    for (const preset of ATMOSPHERE_PRESETS) {
      expect(preset.hour).toBeGreaterThanOrEqual(0);
      expect(preset.hour).toBeLessThan(24);
    }
  });

  it("overrides the hour and lunar phase without mutating the auto state", () => {
    const local = 9.5;
    const resolved = resolveAtmospherePreview(
      {
        active: true,
        hour: 19.1,
        lunarAge: LUNAR_PHASE_PRESETS.find((phase) => phase.id === "badr")!.age,
        suhoorGlow: 0,
        iftarGlow: 1,
        presetId: "iftar",
      },
      local,
      SYNODIC_MONTH_DAYS * 0.1,
    );
    expect(resolved.preview).toBe(true);
    expect(resolved.presetId).toBe("iftar");
    expect(resolved.hour).toBe(19.1);
    expect(resolved.iftarGlow).toBe(1);
    expect(resolved.suhoorGlow).toBe(0);
    expect(resolved.lunarAge).toBeCloseTo(SYNODIC_MONTH_DAYS / 2, 3);

    const uniforms = atmosphereUniforms(resolved.hour, resolved.lunarAge, {
      suhoorGlow: resolved.suhoorGlow,
      iftarGlow: resolved.iftarGlow,
    });
    expect(uniforms.iftarGlow).toBe(1);
    expect(uniforms.suhoorGlow).toBe(0);
    expect(uniforms.moonIllum).toBeCloseTo(1, 3);

    expect(AUTO_PREVIEW_STATE).toMatchObject({ active: false, hour: null, lunarAge: null });
  });

  it("returns to live local time with a one-tap Auto reset", () => {
    const auto = resolveAtmospherePreview(AUTO_PREVIEW_STATE, 15.25, 2);
    expect(auto.preview).toBe(false);
    expect(auto.hour).toBe(15.25);
    expect(auto.lunarAge).toBe(2);
    expect(auto.iftarGlow).toBe(0);
    expect(auto.suhoorGlow).toBe(0);
  });

  it("keeps session overrides across scene changes and clears them on Auto/reload", () => {
    resetSessionPreview();
    expect(getSessionPreview().active).toBe(false);

    const fajr = setSessionPreview({ presetId: "fajr", hour: 5.45 });
    expect(fajr.active).toBe(true);
    expect(fajr.hour).toBe(5.45);
    // A scene transition only re-reads the store; it does not recreate it.
    expect(getSessionPreview()).toMatchObject({ active: true, hour: 5.45, presetId: "fajr" });

    const lunar = setSessionPreview({ lunarAge: SYNODIC_MONTH_DAYS / 2 });
    expect(lunar).toMatchObject({ active: true, hour: 5.45 });
    expect(lunar.lunarAge).toBeCloseTo(SYNODIC_MONTH_DAYS / 2, 6);

    expect(resetSessionPreview().active).toBe(false);
    expect(getSessionPreview().active).toBe(false);
  });
});

describe("local hour conversion", () => {
  it("reads the wall-clock hour in the Station's display zone", () => {
    const epoch = Date.UTC(2026, 11, 9, 16, 15);
    expect(hourInTimeZone(epoch, "UTC")).toBeCloseTo(16.25, 5);
    expect(hourInTimeZone(epoch, "Asia/Riyadh")).toBeCloseTo(19.25, 5);
    expect(hourInTimeZone(epoch + 45 * HOUR, "UTC")).toBeCloseTo(13.25, 5);
  });
});
