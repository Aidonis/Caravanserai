/**
 * Pure audio model for the 100% procedural soundscape (Spec #22 §9).
 *
 * All preference shapes, defaults, routing rules, ambient-bed and day/night
 * classification, the fixed key-locked chime scale and the ~120 ms Ameen pulse
 * coalescer live here so the client engine, storage and Vitest share one source
 * of truth. Nothing in this module touches Web Audio or the DOM.
 */

import type { SceneMode } from "./caravan-layout";
import type { DiurnalPhase } from "./prayer-clock";
import type { IntentionId, ModeId } from "./types";
import { isRecord } from "./validation";

export type MasterSound = "on" | "muted";
export type SceneAmbience = "on" | "off";
export type SocialResonance = "chimes" | "hum" | "both" | "off";

/** Persisted corner-settings choices (Spec #22 §9). */
export interface AudioPreferences {
  masterSound: MasterSound;
  sceneAmbience: SceneAmbience;
  socialResonance: SocialResonance;
}

/** Unmuted by default: the world begins softly on the first gentle tap. */
export const DEFAULT_AUDIO_PREFERENCES: Readonly<AudioPreferences> = Object.freeze({
  masterSound: "on",
  sceneAmbience: "on",
  socialResonance: "both",
});

export function isAudioPreferences(value: unknown): value is AudioPreferences {
  if (!isRecord(value)) return false;
  return (
    (value.masterSound === "on" || value.masterSound === "muted") &&
    (value.sceneAmbience === "on" || value.sceneAmbience === "off") &&
    (value.socialResonance === "chimes" ||
      value.socialResonance === "hum" ||
      value.socialResonance === "both" ||
      value.socialResonance === "off")
  );
}

/* ------------------------------------------------------------------------- */
/* Ambient beds and day/night tone                                            */
/* ------------------------------------------------------------------------- */

/** The three procedural ambient beds (Spec #22 §9). */
export type AmbientBedId = "courtyard" | "road" | "campsite";

/** Daytime is Duha–Asr; every dawn/night/Glow window is warm and low. */
export type AmbientTone = "day" | "night";

export function ambientBedForScene(
  mode: ModeId,
  sceneMode: SceneMode = "on_the_road",
): AmbientBedId {
  if (mode === "station") return "courtyard";
  return sceneMode === "campsite" ? "campsite" : "road";
}

/**
 * Duha, Dhuhr and Asr are the three daylight phases. Night, Fajr (dawn),
 * Maghrib, Isha, Suhoor Glow and Iftar Glow all use the warmer night tone.
 */
export function ambientToneForPhase(phase: DiurnalPhase): AmbientTone {
  switch (phase) {
    case "duha":
    case "dhuhr":
    case "asr":
      return "day";
    default:
      return "night";
  }
}

/**
 * A Glow window always reads as night/dawn, including the first and last
 * minutes when the lobe is still small. Outside a Glow the five-prayer phase
 * decides the tone.
 */
export function ambientToneForAtmosphere(
  phase: DiurnalPhase,
  suhoorGlow: number,
  iftarGlow: number,
): AmbientTone {
  if (suhoorGlow > 0 || iftarGlow > 0) return "night";
  return ambientToneForPhase(phase);
}

/* ------------------------------------------------------------------------- */
/* Fixed key-locked chime scale (D4 -> E5)                                    */
/* ------------------------------------------------------------------------- */

export interface ChimeNote {
  note: string;
  hz: number;
}

/**
 * One consonant D-based pentatonic scale spanning D4 (293.66 Hz) to E5
 * (659.25 Hz). Chimes always pick from this fixed set, so Atmosphere Preview
 * scrubbing can never transpose them and simultaneous taps always stack into a
 * warm chord.
 */
export const CHIME_SCALE: readonly ChimeNote[] = Object.freeze([
  { note: "D4", hz: 293.66 },
  { note: "E4", hz: 329.63 },
  { note: "F#4", hz: 369.99 },
  { note: "A4", hz: 440.0 },
  { note: "B4", hz: 493.88 },
  { note: "D5", hz: 587.33 },
  { note: "E5", hz: 659.25 },
]);

export const CHIME_SCALE_HZ: readonly number[] = Object.freeze(
  CHIME_SCALE.map((note) => note.hz),
);

/** The eight intentions map onto entries of the same fixed scale. */
const INTENTION_CHIME_NOTE: Record<IntentionId, ChimeNote> = {
  healing: CHIME_SCALE[0],
  guidance: CHIME_SCALE[1],
  peace: CHIME_SCALE[2],
  family: CHIME_SCALE[3],
  hardship: CHIME_SCALE[4],
  gratitude: CHIME_SCALE[5],
  knowledge: CHIME_SCALE[6],
  quiet: CHIME_SCALE[0],
};

export function chimeNoteForIntention(intentionId: IntentionId): ChimeNote {
  return INTENTION_CHIME_NOTE[intentionId];
}

export function chimeFrequencyForIntention(intentionId: IntentionId): number {
  return chimeNoteForIntention(intentionId).hz;
}

/* ------------------------------------------------------------------------- */
/* Routing: what is audible right now                                         */
/* ------------------------------------------------------------------------- */

export interface AudioRoutingOptions {
  /** Quiet Mode silences incoming social resonance, never local ambience. */
  quietMode?: boolean;
  /** Hide UI is a purely visual toggle; audio routes deliberately ignore it. */
  hideUi?: boolean;
}

export interface AudioAudibility {
  /** Local Scene Ambience bed. */
  ambient: boolean;
  /** Incoming key-locked chimes. */
  chimes: boolean;
  /** Incoming wordless warm hum swells. */
  hum: boolean;
  /** Local hospitality cues such as Pass Tea & Dates and Pour a cup. */
  localHospitality: boolean;
  /** Incoming Pass Tea & Dates from a companion; rests in Quiet Mode. */
  incomingHospitality: boolean;
}

/**
 * The single routing decision for ambient beds and incoming social resonance.
 * Quiet Mode keeps the visitor inside a Focus Sanctuary: local ambience still
 * plays, while incoming chimes and hum swells rest. Hide UI is intentionally
 * absent from the outcome, so toggling it can never change a sound.
 */
export function resolveAudioRouting(
  preferences: AudioPreferences,
  options: AudioRoutingOptions = {},
): AudioAudibility {
  const master = preferences.masterSound === "on";
  const ambient = master && preferences.sceneAmbience === "on";
  const socialAllowed = master && options.quietMode !== true;
  const resonance = preferences.socialResonance;

  const chimes = socialAllowed && (resonance === "chimes" || resonance === "both");
  const hum = socialAllowed && (resonance === "hum" || resonance === "both");

  return {
    ambient,
    chimes,
    hum,
    localHospitality: master,
    incomingHospitality: socialAllowed,
  };
}

/**
 * A quiet personal note on an older lantern is a local answer, so Quiet Mode
 * never silences it; Master Sound and an "off" Social Resonance still do.
 */
export function shouldPlayOlderLanternNote(preferences: AudioPreferences): boolean {
  return preferences.masterSound === "on" && preferences.socialResonance !== "off";
}

/**
 * Local hospitality always honours Master Sound. Incoming Pass Tea & Dates is
 * an incoming social sound, so Quiet Mode rests it too. Both read the single
 * routing decision above so there is only one predicate to keep in sync.
 */
export function shouldPlayHospitality(
  preferences: AudioPreferences,
  options: { incoming?: boolean; quietMode?: boolean } = {},
): boolean {
  const routing = resolveAudioRouting(preferences, { quietMode: options.quietMode });
  return options.incoming === true
    ? routing.incomingHospitality
    : routing.localHospitality;
}

/* ------------------------------------------------------------------------- */
/* ~120 ms Ameen pulse coalescing                                              */
/* ------------------------------------------------------------------------- */

/** Simultaneous Ameen pulses inside this window become one swelling chord. */
export const AMEEN_PULSE_WINDOW_MS = 120;
/** At most thirty simultaneous pulses are voiced in one chord. */
export const AMEEN_PULSE_CHORD_CAP = 30;

/**
 * The worker only ever sends a qualitative warmth tier (zero per-player counts).
 * Map it to a small, bounded number of audio pulses so a crowded collective
 * chord swells without exposing how many people tapped.
 */
const TIER_PULSE_COUNTS: readonly number[] = [1, 2, 4, 10, AMEEN_PULSE_CHORD_CAP];

export function ameenPulseCountForTier(tier: number): number {
  if (!Number.isFinite(tier) || tier <= 0) return 1;
  const index = Math.min(TIER_PULSE_COUNTS.length - 1, Math.floor(tier));
  return TIER_PULSE_COUNTS[index] ?? 1;
}

export interface AmeenPulseChord {
  intentionIds: IntentionId[];
  count: number;
  startedAt: number;
}

export interface AmeenPulseCoalescer {
  push(intentionId: IntentionId, at: number): void;
  /** Take the oldest chord once its 120 ms window has elapsed. */
  takeReady(at: number): AmeenPulseChord | null;
  /** Take the oldest chord immediately (batch/test use). */
  takeAll(): AmeenPulseChord | null;
  pendingCount(): number;
  /** Drop every pending bucket, for a defensive engine teardown. */
  clear(): void;
}

interface PulseBucket {
  intentionIds: IntentionId[];
  startedAt: number;
}

function chordFrom(bucket: PulseBucket): AmeenPulseChord {
  return {
    intentionIds: bucket.intentionIds,
    count: bucket.intentionIds.length,
    startedAt: bucket.startedAt,
  };
}

/**
 * A small deterministic rolling coalescer. Pulses join the newest bucket while
 * they arrive inside the window and the chord has room; the thirty-first pulse
 * (or the first pulse after the window) opens a fresh bucket so crowded moments
 * stay musical instead of clipping or stacking into noise.
 */
export function createAmeenPulseCoalescer(
  windowMs: number = AMEEN_PULSE_WINDOW_MS,
  cap: number = AMEEN_PULSE_CHORD_CAP,
): AmeenPulseCoalescer {
  const buckets: PulseBucket[] = [];
  const safeWindow = Math.max(1, windowMs);
  const safeCap = Math.max(1, cap);

  return {
    push(intentionId, at) {
      const newest = buckets[buckets.length - 1];
      if (
        newest &&
        at - newest.startedAt < safeWindow &&
        newest.intentionIds.length < safeCap
      ) {
        newest.intentionIds.push(intentionId);
        return;
      }
      buckets.push({ intentionIds: [intentionId], startedAt: at });
    },
    takeReady(at) {
      const oldest = buckets[0];
      if (!oldest || at - oldest.startedAt < safeWindow) return null;
      buckets.shift();
      return chordFrom(oldest);
    },
    takeAll() {
      const oldest = buckets.shift();
      return oldest ? chordFrom(oldest) : null;
    },
    pendingCount() {
      return buckets.reduce((total, bucket) => total + bucket.intentionIds.length, 0);
    },
    clear() {
      buckets.length = 0;
    },
  };
}

/** Batch helper for pure tests and callers that already hold the pulse list. */
export function coalesceAmeenPulses(
  pulses: readonly { intentionId: IntentionId; at: number }[],
  windowMs: number = AMEEN_PULSE_WINDOW_MS,
  cap: number = AMEEN_PULSE_CHORD_CAP,
): AmeenPulseChord[] {
  const coalescer = createAmeenPulseCoalescer(windowMs, cap);
  for (const pulse of pulses) coalescer.push(pulse.intentionId, pulse.at);

  const chords: AmeenPulseChord[] = [];
  let chord = coalescer.takeAll();
  while (chord !== null) {
    chords.push(chord);
    chord = coalescer.takeAll();
  }
  return chords;
}