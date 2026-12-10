/**
 * 100% procedural Web Audio soundscape (Spec #22 §9).
 *
 * There are zero media files here: every ambient bed and every cue is built
 * from oscillators, deterministic noise buffers, biquad filters and gain
 * envelopes. The engine is deliberately defensive — when AudioContext is
 * missing, blocked or closed, every method is a calm no-op with no console
 * noise. All routing decisions come from the pure `src/shared/audio.ts` model.
 */

import {
  AMEEN_PULSE_CHORD_CAP,
  AMEEN_PULSE_WINDOW_MS,
  DEFAULT_AUDIO_PREFERENCES,
  type AmbientBedId,
  type AmbientTone,
  type AudioPreferences,
  chimeFrequencyForIntention,
  createAmeenPulseCoalescer,
  isAudioPreferences,
  resolveAudioRouting,
  shouldPlayHospitality,
  shouldPlayOlderLanternNote,
} from "../../shared/audio";
import type { IntentionId } from "../../shared/types";

/* ------------------------------------------------------------------------- */
/* Minimal structural Web Audio surface (mockable in Vitest)                  */
/* ------------------------------------------------------------------------- */

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
  cancelScheduledValues?(time: number): unknown;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike | AudioParamLike): unknown;
  disconnect?(): void;
}

export interface OscillatorLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface GainLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface BiquadFilterLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  Q: AudioParamLike;
}

export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface BufferSourceLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface AudioContextLike {
  state: string;
  currentTime: number;
  sampleRate: number;
  destination: AudioNodeLike;
  createOscillator(): OscillatorLike;
  createGain(): GainLike;
  createBiquadFilter(): BiquadFilterLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): BufferSourceLike;
  resume?(): Promise<void>;
  close?(): Promise<void>;
}

export type SoundscapeCueType = "ameen" | "older-lantern" | "lantern" | "tea" | "pour";

export interface SoundscapeCue {
  type: SoundscapeCueType;
  /** Coalesced pulses in this swelling Ameen chord, when relevant. */
  pulses?: number;
}

export interface SoundscapeOptions {
  preferences?: AudioPreferences;
  quietMode?: boolean;
  hideUi?: boolean;
  /** Injected in Vitest; defaults to the platform AudioContext. */
  createContext?: () => AudioContextLike | null;
  /** Injected clock in milliseconds; defaults to performance.now(). */
  now?: () => number;
  onCue?: (cue: SoundscapeCue) => void;
  /** Called when a suspended context finishes resuming after the first tap. */
  onStateChange?: () => void;
}

export interface SoundscapeState {
  unlocked: boolean;
  /** The live AudioContext state ("running", "suspended"), or null before unlock. */
  contextState: string | null;
  bed: AmbientBedId;
  tone: AmbientTone;
  preferences: AudioPreferences;
  quietMode: boolean;
  hidden: boolean;
}

export interface Soundscape {
  /** Create/resume the context silently. Returns true when audio is available. */
  unlock(): boolean;
  isUnlocked(): boolean;
  setPreferences(preferences: AudioPreferences): void;
  setQuietMode(quietMode: boolean): void;
  setHidden(hidden: boolean): void;
  setScene(bed: AmbientBedId): void;
  setTone(tone: AmbientTone): void;
  /**
   * A live Ameen pulse; coalesced within 120 ms into one swelling chord.
   * Pulses may be a qualitative collective volume, never a per-player count.
   */
  playAmeenWave(intentionId: IntentionId, pulses?: number): void;
  /** The raw vocal-formant wordless nasheed bed. */
  playWarmHum(rootHz?: number, duration?: number, gainPeak?: number): void;
  /** One quiet personal note for an older lantern; never a hum swell. */
  playOlderLanternNote(intentionId: IntentionId): void;
  /** A soft key-locked cue for the visitor's own freshly lit lantern. */
  playLanternLit(intentionId: IntentionId): void;
  /** A gentle ceramic/kettle triad; incoming tea respects Quiet Mode. */
  playTeaTriad(source?: "local" | "incoming"): void;
  /** The triad plus a warm steam shimmer noise burst. */
  playPourCup(): void;
  getState(): SoundscapeState;
  dispose(): void;
}

/* ------------------------------------------------------------------------- */
/* Engine constants                                                           */
/* ------------------------------------------------------------------------- */

const MASTER_LEVEL = 0.85;
const FADE_IN_SECONDS = 1.8;
const CROSSFADE_SECONDS = 1.6;
const PREFERENCE_RAMP_SECONDS = 0.4;
const TONE_RAMP_SECONDS = 1.2;
const NOISE_SECONDS = 2;

const BED_LEVELS: Record<AmbientBedId, number> = {
  courtyard: 0.22,
  road: 0.2,
  campsite: 0.24,
};

const BED_TONE_HZ: Record<AmbientBedId, Record<AmbientTone, number>> = {
  courtyard: { day: 2200, night: 1100 },
  road: { day: 900, night: 380 },
  campsite: { day: 3000, night: 1500 },
};

const BED_FILTER: Record<
  AmbientBedId,
  { type: string; q: number; lfoHz: number; lfoDepth: number }
> = {
  courtyard: { type: "bandpass", q: 0.9, lfoHz: 0.11, lfoDepth: 140 },
  road: { type: "lowpass", q: 0.5, lfoHz: 0.07, lfoDepth: 40 },
  campsite: { type: "bandpass", q: 1.1, lfoHz: 0.31, lfoDepth: 180 },
};

// A D-major ceramic triad inside the fixed D4–E5 scale (F#4, A4, D5).
const CERAMIC_TRIAD_HZ = [369.99, 440.0, 587.33] as const;
const HUM_ROOT_HZ = 146.83;

interface BedVoice {
  id: AmbientBedId;
  gain: GainLike;
  filter: BiquadFilterLike;
}

type NoiseKind = "white" | "brown" | "crackle";

function defaultCreateContext(): AudioContextLike | null {
  const scope = globalThis as unknown as {
    AudioContext?: new () => unknown;
    webkitAudioContext?: new () => unknown;
  };
  const ContextConstructor = scope.AudioContext ?? scope.webkitAudioContext;
  if (!ContextConstructor) return null;
  try {
    return new ContextConstructor() as AudioContextLike;
  } catch {
    return null;
  }
}

/** Small deterministic PRNG so every reload hears the same gentle noise. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function buildNoiseBuffer(
  context: AudioContextLike,
  kind: NoiseKind,
): AudioBufferLike {
  const sampleRate = context.sampleRate || 44_100;
  const length = Math.max(1, Math.floor(sampleRate * NOISE_SECONDS));
  const buffer = context.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  const random =
    kind === "brown" ? mulberry32(0xb0a7) : kind === "crackle" ? mulberry32(0x51ed) : mulberry32(0x7a11);

  let brown = 0;
  for (let index = 0; index < length; index += 1) {
    const white = random() * 2 - 1;
    if (kind === "brown") {
      brown = (brown + 0.02 * white) / 1.02;
      data[index] = brown * 3.2;
    } else if (kind === "crackle") {
      data[index] = random() > 0.9992 ? white : 0;
    } else {
      data[index] = white * 0.7;
    }
  }
  return buffer;
}

/* ------------------------------------------------------------------------- */
/* Engine factory                                                             */
/* ------------------------------------------------------------------------- */

export function createSoundscape(options: SoundscapeOptions = {}): Soundscape {
  const createContext = options.createContext ?? defaultCreateContext;
  const nowMs =
    options.now ??
    (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));

  let preferences: AudioPreferences = isAudioPreferences(options.preferences)
    ? { ...options.preferences }
    : { ...DEFAULT_AUDIO_PREFERENCES };
  let quietMode = options.quietMode === true;
  let hidden = options.hideUi === true;

  let context: AudioContextLike | null = null;
  let masterGain: GainLike | null = null;
  let beds: Record<AmbientBedId, BedVoice> | null = null;
  let currentBed: AmbientBedId = "courtyard";
  let currentTone: AmbientTone = "night";

  const cleanups: Array<() => void> = [];
  const coalescer = createAmeenPulseCoalescer();
  let ameenTimer: ReturnType<typeof setTimeout> | null = null;

  function rememberDisconnect(node: AudioNodeLike): void {
    cleanups.push(() => {
      try {
        node.disconnect?.();
      } catch {
        // Already disconnected.
      }
    });
  }

  function rememberStoppable(node: OscillatorLike | BufferSourceLike): void {
    cleanups.push(() => {
      try {
        node.stop();
      } catch {
        // Already stopped.
      }
      try {
        node.disconnect?.();
      } catch {
        // Already disconnected.
      }
    });
  }

  function ramp(param: AudioParamLike, target: number, seconds: number): void {
    if (!context) return;
    const at = context.currentTime;
    try {
      param.cancelScheduledValues?.(at);
      param.setValueAtTime(param.value, at);
      param.linearRampToValueAtTime(target, at + Math.max(0.001, seconds));
    } catch {
      // A closed context is allowed to ignore late scheduling.
    }
  }

  function applyMix(seconds: number): void {
    if (!context || !beds) return;
    const audible = resolveAudioRouting(preferences, { quietMode, hideUi: hidden }).ambient;
    for (const bed of Object.values(beds)) {
      const target = audible && bed.id === currentBed ? BED_LEVELS[bed.id] : 0;
      ramp(bed.gain.gain, target, seconds);
    }
    if (masterGain) {
      ramp(masterGain.gain, preferences.masterSound === "on" ? MASTER_LEVEL : 0, seconds);
    }
  }

  function applyTone(seconds: number): void {
    if (!context || !beds) return;
    for (const bed of Object.values(beds)) {
      ramp(bed.filter.frequency, BED_TONE_HZ[bed.id][currentTone], seconds);
    }
  }

  function buildBeds(): void {
    if (!context || !masterGain) return;
    const ctx = context;
    const master = masterGain;

    const makeBed = (id: AmbientBedId, kind: NoiseKind): BedVoice => {
      const source = ctx.createBufferSource();
      source.buffer = buildNoiseBuffer(ctx, kind);
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      const shape = BED_FILTER[id];
      filter.type = shape.type;
      filter.frequency.value = BED_TONE_HZ[id][currentTone];
      filter.Q.value = shape.q;

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(master);

      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = shape.lfoHz;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = shape.lfoDepth;
      lfo.connect(lfoDepth);
      lfoDepth.connect(filter.frequency);

      source.start();
      lfo.start();

      rememberStoppable(source);
      rememberStoppable(lfo);
      rememberDisconnect(lfoDepth);
      rememberDisconnect(gain);
      rememberDisconnect(filter);

      return { id, gain, filter };
    };

    beds = {
      courtyard: makeBed("courtyard", "white"),
      road: makeBed("road", "brown"),
      campsite: makeBed("campsite", "crackle"),
    };
  }

  function ensureUnlocked(): boolean {
    return context !== null && masterGain !== null;
  }

  function playChime(frequency: number, duration: number, gainPeak: number, delay = 0): void {
    if (!ensureUnlocked() || !context || !masterGain) return;
    try {
      const at = context.currentTime + Math.max(0, delay);
      const mix = context.createGain();
      mix.gain.setValueAtTime(0.0001, at);
      mix.gain.exponentialRampToValueAtTime(Math.max(0.0001, gainPeak), at + 0.035);
      mix.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.08, duration));
      mix.connect(masterGain);
      rememberDisconnect(mix);

      const partials: ReadonlyArray<readonly [number, string]> = [
        [frequency, "sine"],
        [frequency * 1.5, "triangle"],
      ];
      for (const [hz, type] of partials) {
        const oscillator = context.createOscillator();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(hz, at);
        oscillator.connect(mix);
        oscillator.start(at);
        oscillator.stop(at + duration + 0.05);
        rememberStoppable(oscillator);
      }
    } catch {
      // Audio is always best-effort.
    }
  }

  function playNoiseBurst(
    duration: number,
    gainPeak: number,
    filterType: string,
    frequency: number,
    q: number,
    delay = 0,
  ): void {
    if (!ensureUnlocked() || !context || !masterGain) return;
    try {
      const at = context.currentTime + Math.max(0, delay);
      const source = context.createBufferSource();
      source.buffer = buildNoiseBuffer(context, "white");
      source.loop = false;

      const filter = context.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(frequency, at);
      filter.Q.setValueAtTime(q, at);

      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, gainPeak), at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.05, duration));

      source.connect(filter);
      filter.connect(gain);
      gain.connect(masterGain);
      source.start(at);
      source.stop(at + duration + 0.05);

      rememberStoppable(source);
      rememberDisconnect(filter);
      rememberDisconnect(gain);
    } catch {
      // Audio is always best-effort.
    }
  }

  function playCeramicTriad(): void {
    CERAMIC_TRIAD_HZ.forEach((frequency, index) => {
      playChime(frequency, 0.7, 0.045, index * 0.045);
    });
  }

  function flushAmeenChords(): void {
    if (!context) return;
    let chord = coalescer.takeReady(nowMs());
    while (chord !== null) {
      const routing = resolveAudioRouting(preferences, { quietMode, hideUi: hidden });
      if (routing.chimes) {
        const notes = Array.from(
          new Set(chord.intentionIds.map((intentionId) => chimeFrequencyForIntention(intentionId))),
        );
        const peak = 0.035 + 0.025 * Math.min(1, chord.count / AMEEN_PULSE_CHORD_CAP);
        notes.forEach((frequency, index) => {
          playChime(frequency, 1.15, peak, index * 0.02);
        });
      }
      if (routing.hum) {
        playWarmHum(HUM_ROOT_HZ, 2.2, 0.06);
      }
      if (routing.chimes || routing.hum) {
        options.onCue?.({ type: "ameen", pulses: chord.count });
      }
      chord = coalescer.takeReady(nowMs());
    }
    if (coalescer.pendingCount() > 0) scheduleAmeenFlush();
  }

  function scheduleAmeenFlush(): void {
    if (ameenTimer !== null) return;
    ameenTimer = setTimeout(() => {
      ameenTimer = null;
      flushAmeenChords();
    }, AMEEN_PULSE_WINDOW_MS);
  }

  function playWarmHum(
    rootHz = HUM_ROOT_HZ,
    duration = 1.9,
    gainPeak = 0.065,
  ): void {
    if (!ensureUnlocked() || !context || !masterGain) return;
    try {
      const at = context.currentTime;

      const humGain = context.createGain();
      humGain.gain.setValueAtTime(0.0001, at);
      humGain.gain.exponentialRampToValueAtTime(
        Math.max(0.0001, gainPeak),
        at + 0.32,
      );
      humGain.gain.exponentialRampToValueAtTime(
        Math.max(0.0001, gainPeak * 0.72),
        at + duration * 0.65,
      );
      humGain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      humGain.connect(masterGain);
      rememberDisconnect(humGain);

      // Two vowel formants ("oo / aa" choral resonance); there is no dry path,
      // so the output reads as a hummed vowel rather than a synth chord.
      const formantOne = context.createBiquadFilter();
      formantOne.type = "bandpass";
      formantOne.frequency.setValueAtTime(340, at);
      formantOne.Q.setValueAtTime(3.2, at);
      const formantTwo = context.createBiquadFilter();
      formantTwo.type = "bandpass";
      formantTwo.frequency.setValueAtTime(760, at);
      formantTwo.Q.setValueAtTime(4.0, at);
      formantOne.connect(humGain);
      formantTwo.connect(humGain);
      rememberDisconnect(formantOne);
      rememberDisconnect(formantTwo);

      const voices: ReadonlyArray<readonly [number, string, number]> = [
        [rootHz, "sawtooth", 0.35],
        [rootHz * 1.004, "sawtooth", 0.35],
        [rootHz * 1.498, "triangle", 0.22],
        [rootHz * 2.0, "triangle", 0.22],
      ];
      for (const [frequency, type, level] of voices) {
        const oscillator = context.createOscillator();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(frequency, at);
        const voiceGain = context.createGain();
        voiceGain.gain.value = level;
        oscillator.connect(voiceGain);
        voiceGain.connect(formantOne);
        voiceGain.connect(formantTwo);
        oscillator.start(at);
        oscillator.stop(at + duration + 0.08);
        rememberStoppable(oscillator);
        rememberDisconnect(voiceGain);
      }
    } catch {
      // Audio is always best-effort.
    }
  }

  function dispose(): void {
    if (ameenTimer !== null) {
      clearTimeout(ameenTimer);
      ameenTimer = null;
    }
    for (const cleanup of cleanups.splice(0)) {
      try {
        cleanup();
      } catch {
        // A node may already be gone.
      }
    }
    const closing = context;
    context = null;
    masterGain = null;
    beds = null;
    if (closing) {
      try {
        void Promise.resolve(closing.close?.()).catch(() => {
          // Closing a suspended context is already calm.
        });
      } catch {
        // Nothing left to close.
      }
    }
  }

  return {
    unlock() {
      if (context) {
        try {
          if (context.state === "suspended") {
            void Promise.resolve(context.resume?.())
              .then(() => options.onStateChange?.())
              .catch(() => {
                // A later gesture may resume it; never log or gate the world.
              });
          }
        } catch {
          // Resume is optional.
        }
        return true;
      }

      let created: AudioContextLike | null = null;
      try {
        created = createContext();
      } catch {
        return false;
      }
      if (!created) return false;

      context = created;
      try {
        masterGain = context.createGain();
        masterGain.gain.value = 0.0001;
        masterGain.connect(context.destination);

        buildBeds();
        applyTone(0.001);
        applyMix(FADE_IN_SECONDS);

        if (context.state === "suspended") {
          void Promise.resolve(context.resume?.())
            .then(() => options.onStateChange?.())
            .catch(() => {
              // The first tap already satisfied the gesture; stay quiet if not.
            });
        } else {
          options.onStateChange?.();
        }
        return true;
      } catch {
        dispose();
        return false;
      }
    },

    isUnlocked() {
      return context !== null;
    },

    setPreferences(next) {
      if (!isAudioPreferences(next)) return;
      if (
        next.masterSound === preferences.masterSound &&
        next.sceneAmbience === preferences.sceneAmbience &&
        next.socialResonance === preferences.socialResonance
      ) {
        return;
      }
      preferences = { ...next };
      applyMix(PREFERENCE_RAMP_SECONDS);
    },

    setQuietMode(next) {
      quietMode = next;
    },

    setHidden(next) {
      // Hide UI is purely visual: the soundscape is intentionally untouched.
      hidden = next;
    },

    setScene(bed) {
      if (bed === currentBed) return;
      currentBed = bed;
      applyMix(CROSSFADE_SECONDS);
    },

    setTone(tone) {
      if (tone === currentTone) return;
      currentTone = tone;
      applyTone(TONE_RAMP_SECONDS);
    },

    playAmeenWave(intentionId, pulses = 1) {
      if (!ensureUnlocked()) return;
      const routing = resolveAudioRouting(preferences, { quietMode, hideUi: hidden });
      if (!routing.chimes && !routing.hum) return;
      const count = Math.min(
        AMEEN_PULSE_CHORD_CAP,
        Math.max(1, Math.round(pulses)),
      );
      const at = nowMs();
      for (let pulse = 0; pulse < count; pulse += 1) {
        coalescer.push(intentionId, at);
      }
      scheduleAmeenFlush();
    },

    playWarmHum,

    playOlderLanternNote(intentionId) {
      if (!ensureUnlocked() || !shouldPlayOlderLanternNote(preferences)) return;
      playChime(chimeFrequencyForIntention(intentionId), 0.9, 0.045);
      options.onCue?.({ type: "older-lantern" });
    },

    playLanternLit(intentionId) {
      if (!ensureUnlocked() || !shouldPlayOlderLanternNote(preferences)) return;
      playChime(chimeFrequencyForIntention(intentionId), 1.0, 0.04);
      options.onCue?.({ type: "lantern" });
    },

    playTeaTriad(source = "local") {
      if (
        !ensureUnlocked() ||
        !shouldPlayHospitality(preferences, {
          incoming: source === "incoming",
          quietMode,
        })
      ) {
        return;
      }
      playCeramicTriad();
      options.onCue?.({ type: "tea" });
    },

    playPourCup() {
      if (!ensureUnlocked() || !shouldPlayHospitality(preferences)) return;
      playCeramicTriad();
      playNoiseBurst(1.1, 0.03, "bandpass", 1200, 0.7, 0.05);
      options.onCue?.({ type: "pour" });
    },

    getState() {
      return {
        unlocked: context !== null,
        contextState: context?.state ?? null,
        bed: currentBed,
        tone: currentTone,
        preferences: { ...preferences },
        quietMode,
        hidden,
      };
    },

    dispose,
  };
}