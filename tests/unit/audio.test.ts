import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STORAGE_KEYS,
  loadAudioPreferences,
  saveAudioPreferences,
} from "../../src/client/state/storage";
import { INTENTION_IDS } from "../../src/shared/intentions";
import {
  AMEEN_PULSE_CHORD_CAP,
  AMEEN_PULSE_WINDOW_MS,
  CHIME_SCALE,
  CHIME_SCALE_HZ,
  DEFAULT_AUDIO_PREFERENCES,
  ambientBedForScene,
  ambientToneForAtmosphere,
  ambientToneForPhase,
  ameenPulseCountForTier,
  chimeFrequencyForIntention,
  coalesceAmeenPulses,
  createAmeenPulseCoalescer,
  isAudioPreferences,
  resolveAudioRouting,
  shouldPlayHospitality,
  shouldPlayOlderLanternNote,
} from "../../src/shared/audio";
import {
  type AudioContextLike,
  type Soundscape,
  createSoundscape,
} from "../../src/client/audio/soundscape";

function preferences(overrides: Partial<typeof DEFAULT_AUDIO_PREFERENCES> = {}) {
  return { ...DEFAULT_AUDIO_PREFERENCES, ...overrides };
}

describe("audio preference model", () => {
  it("is unmuted by default with ambience on and both social resonances", () => {
    expect(DEFAULT_AUDIO_PREFERENCES).toEqual({
      masterSound: "on",
      sceneAmbience: "on",
      socialResonance: "both",
    });
  });

  it("accepts only the documented preference shapes", () => {
    expect(isAudioPreferences(DEFAULT_AUDIO_PREFERENCES)).toBe(true);
    expect(
      isAudioPreferences({
        masterSound: "muted",
        sceneAmbience: "off",
        socialResonance: "chimes",
      }),
    ).toBe(true);
    expect(
      isAudioPreferences({
        masterSound: "muted",
        sceneAmbience: "off",
        socialResonance: "hum",
      }),
    ).toBe(true);

    expect(isAudioPreferences(null)).toBe(false);
    expect(isAudioPreferences("on")).toBe(false);
    expect(isAudioPreferences({})).toBe(false);
    expect(
      isAudioPreferences({ masterSound: "off", sceneAmbience: "on", socialResonance: "both" }),
    ).toBe(false);
    expect(
      isAudioPreferences({ masterSound: "on", sceneAmbience: "muted", socialResonance: "both" }),
    ).toBe(false);
    expect(
      isAudioPreferences({ masterSound: "on", sceneAmbience: "on", socialResonance: "loud" }),
    ).toBe(false);
  });
});

describe("audio routing", () => {
  it("keeps the local ambience alive in Quiet Mode while silencing social resonance", () => {
    const routing = resolveAudioRouting(DEFAULT_AUDIO_PREFERENCES, { quietMode: true });
    expect(routing.ambient).toBe(true);
    expect(routing.chimes).toBe(false);
    expect(routing.hum).toBe(false);
    expect(routing.incomingHospitality).toBe(false);
    // Local hospitality is not an incoming social sound, so it stays.
    expect(routing.localHospitality).toBe(true);
  });

  it("silences every layer when Master Sound is muted", () => {
    const routing = resolveAudioRouting(preferences({ masterSound: "muted" }));
    expect(routing.ambient).toBe(false);
    expect(routing.chimes).toBe(false);
    expect(routing.hum).toBe(false);
    expect(routing.localHospitality).toBe(false);
    expect(routing.incomingHospitality).toBe(false);
  });

  it("keeps ambience independent from Scene Ambience and Social Resonance choices", () => {
    expect(resolveAudioRouting(preferences({ sceneAmbience: "off" })).ambient).toBe(false);

    expect(resolveAudioRouting(preferences({ socialResonance: "chimes" }))).toMatchObject({
      ambient: true,
      chimes: true,
      hum: false,
    });
    expect(resolveAudioRouting(preferences({ socialResonance: "hum" }))).toMatchObject({
      ambient: true,
      chimes: false,
      hum: true,
    });
    expect(resolveAudioRouting(preferences({ socialResonance: "both" }))).toMatchObject({
      ambient: true,
      chimes: true,
      hum: true,
    });
    expect(resolveAudioRouting(preferences({ socialResonance: "off" }))).toMatchObject({
      ambient: true,
      chimes: false,
      hum: false,
    });
  });

  it("leaves every route unchanged under Hide UI", () => {
    expect(resolveAudioRouting(DEFAULT_AUDIO_PREFERENCES, { hideUi: true })).toEqual(
      resolveAudioRouting(DEFAULT_AUDIO_PREFERENCES),
    );
    expect(resolveAudioRouting(DEFAULT_AUDIO_PREFERENCES, { quietMode: true, hideUi: true })).toEqual(
      resolveAudioRouting(DEFAULT_AUDIO_PREFERENCES, { quietMode: true }),
    );
  });

  it("honours the local-versus-incoming hospitality rules from one routing decision", () => {
    expect(shouldPlayHospitality(DEFAULT_AUDIO_PREFERENCES, { incoming: false, quietMode: true })).toBe(
      true,
    );
    expect(shouldPlayHospitality(DEFAULT_AUDIO_PREFERENCES, { incoming: true, quietMode: true })).toBe(
      false,
    );
    expect(
      shouldPlayHospitality(preferences({ masterSound: "muted" }), {
        incoming: false,
        quietMode: false,
      }),
    ).toBe(false);
    expect(
      shouldPlayHospitality(preferences({ masterSound: "muted" }), {
        incoming: true,
        quietMode: true,
      }),
    ).toBe(false);
    expect(
      shouldPlayHospitality(preferences({ socialResonance: "off" }), {
        incoming: true,
        quietMode: false,
      }),
    ).toBe(true);

    expect(shouldPlayOlderLanternNote(DEFAULT_AUDIO_PREFERENCES)).toBe(true);
    expect(shouldPlayOlderLanternNote(preferences({ socialResonance: "off" }))).toBe(false);
    expect(shouldPlayOlderLanternNote(preferences({ masterSound: "muted" }))).toBe(false);
  });
});

describe("ambient bed and day/night tone classification", () => {
  it("maps each scene to its procedural bed", () => {
    expect(ambientBedForScene("station", "on_the_road")).toBe("courtyard");
    expect(ambientBedForScene("station", "campsite")).toBe("courtyard");
    expect(ambientBedForScene("caravan", "on_the_road")).toBe("road");
    expect(ambientBedForScene("caravan", "campsite")).toBe("campsite");
  });

  it("keeps Duha, Dhuhr and Asr as daytime and every dawn/night window at night", () => {
    expect(ambientToneForPhase("duha")).toBe("day");
    expect(ambientToneForPhase("dhuhr")).toBe("day");
    expect(ambientToneForPhase("asr")).toBe("day");

    for (const phase of [
      "night",
      "suhoor-glow",
      "fajr",
      "iftar-glow",
      "maghrib",
      "isha",
    ] as const) {
      expect(ambientToneForPhase(phase)).toBe("night");
    }
  });

  it("turns to night at the first minute of an Iftar or Suhoor Glow window", () => {
    expect(ambientToneForAtmosphere("asr", 0, 0)).toBe("day");
    expect(ambientToneForAtmosphere("asr", 0, 0.01)).toBe("night");
    expect(ambientToneForAtmosphere("asr", 0.01, 0)).toBe("night");
    expect(ambientToneForAtmosphere("dhuhr", 0, 0)).toBe("day");
  });
});

describe("fixed key-locked chime scale", () => {
  it("locks one consonant D4 -> E5 scale independent of Atmosphere Preview", () => {
    expect(CHIME_SCALE.map((note) => note.note)).toEqual([
      "D4",
      "E4",
      "F#4",
      "A4",
      "B4",
      "D5",
      "E5",
    ]);
    expect(CHIME_SCALE_HZ).toEqual([293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25]);
    expect(CHIME_SCALE_HZ[0]).toBe(293.66);
    expect(CHIME_SCALE_HZ[CHIME_SCALE_HZ.length - 1]).toBe(659.25);
  });

  it("maps every intention onto the fixed scale without any preview input", () => {
    for (const intentionId of INTENTION_IDS) {
      const hz = chimeFrequencyForIntention(intentionId);
      expect(CHIME_SCALE_HZ).toContain(hz);
      expect(hz).toBeGreaterThanOrEqual(293.66);
      expect(hz).toBeLessThanOrEqual(659.25);
    }
  });
});

describe("120 ms Ameen pulse coalescing", () => {
  it("swells up to thirty simultaneous pulses into one chord", () => {
    const coalescer = createAmeenPulseCoalescer();
    for (let pulse = 0; pulse < AMEEN_PULSE_CHORD_CAP; pulse++) {
      coalescer.push(pulse % 2 === 0 ? "peace" : "family", 0);
    }

    expect(AMEEN_PULSE_WINDOW_MS).toBe(120);
    expect(AMEEN_PULSE_CHORD_CAP).toBe(30);
    expect(coalescer.takeReady(119)).toBeNull();

    const chord = coalescer.takeReady(120);
    expect(chord).not.toBeNull();
    expect(chord?.count).toBe(30);
    expect(chord?.intentionIds).toHaveLength(30);
    expect(coalescer.takeReady(120)).toBeNull();
  });

  it("keeps the thirty-pulse cap and starts a fresh chord for overflow", () => {
    const pulses = Array.from({ length: 35 }, (_, index) => ({
      intentionId: "peace" as const,
      at: index,
    }));
    const chords = coalesceAmeenPulses(pulses);
    expect(chords).toHaveLength(2);
    expect(chords[0]?.count).toBe(30);
    expect(chords[1]?.count).toBe(5);
  });

  it("maps the qualitative collective tier to a bounded pulse volume", () => {
    expect(ameenPulseCountForTier(0)).toBe(1);
    expect(ameenPulseCountForTier(1)).toBe(2);
    expect(ameenPulseCountForTier(4)).toBe(AMEEN_PULSE_CHORD_CAP);
    expect(ameenPulseCountForTier(99)).toBe(AMEEN_PULSE_CHORD_CAP);
  });

  it("separates pulses that fall outside the 120 ms window", () => {
    const chords = coalesceAmeenPulses([
      { intentionId: "peace", at: 0 },
      { intentionId: "peace", at: 119 },
      { intentionId: "peace", at: 121 },
    ]);
    expect(chords.map((chord) => chord.count)).toEqual([2, 1]);
  });
});

class FakeParam {
  value = 0;
  events = 0;

  setValueAtTime(value: number): this {
    this.value = value;
    this.events += 1;
    return this;
  }

  linearRampToValueAtTime(value: number): this {
    this.value = value;
    this.events += 1;
    return this;
  }

  exponentialRampToValueAtTime(value: number): this {
    this.value = value;
    this.events += 1;
    return this;
  }

  cancelScheduledValues(): this {
    this.events += 1;
    return this;
  }
}

class FakeNode {
  connections: unknown[] = [];

  connect(destination: unknown): unknown {
    this.connections.push(destination);
    return destination;
  }

  disconnect(): void {
    this.connections = [];
  }
}

class FakeOscillator extends FakeNode {
  type = "sine";
  frequency = new FakeParam();
  started = false;
  stopped = false;
  onended: (() => void) | null = null;

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
  }
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeFilter extends FakeNode {
  type = "lowpass";
  frequency = new FakeParam();
  Q = new FakeParam();
}

class FakeBuffer {
  data: Float32Array;

  constructor(length: number) {
    this.data = new Float32Array(length);
  }

  getChannelData(): Float32Array {
    return this.data;
  }
}

class FakeBufferSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  loop = false;
  started = false;
  stopped = false;
  onended: (() => void) | null = null;

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
  }
}

class FakeContext {
  state = "suspended";
  currentTime = 0;
  sampleRate = 44_100;
  destination = new FakeNode();
  oscillators: FakeOscillator[] = [];
  gains: FakeGain[] = [];
  filters: FakeFilter[] = [];
  bufferSources: FakeBufferSource[] = [];
  buffers: FakeBuffer[] = [];
  closed = false;
  resumed = false;

  createOscillator(): FakeOscillator {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }

  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }

  createBiquadFilter(): FakeFilter {
    const filter = new FakeFilter();
    this.filters.push(filter);
    return filter;
  }

  createBuffer(_channels: number, length: number): FakeBuffer {
    const buffer = new FakeBuffer(length);
    this.buffers.push(buffer);
    return buffer;
  }

  createBufferSource(): FakeBufferSource {
    const source = new FakeBufferSource();
    this.bufferSources.push(source);
    return source;
  }

  resume(): Promise<void> {
    this.resumed = true;
    this.state = "running";
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }
}

function fakeContext(): { context: FakeContext; asAudioContext: AudioContextLike } {
  const context = new FakeContext();
  return { context, asAudioContext: context as unknown as AudioContextLike };
}

describe("procedural soundscape engine", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("unlocks, crossfades beds, hums, cues and disposes cleanly with mocked nodes", async () => {
    const { context, asAudioContext } = fakeContext();
    const cues: string[] = [];
    const soundscape: Soundscape = createSoundscape({
      createContext: () => asAudioContext,
      now: () => 0,
      onCue: (cue) => cues.push(cue.type),
    });

    expect(soundscape.isUnlocked()).toBe(false);
    await expect(soundscape.unlock()).resolves.toBe(true);
    expect(soundscape.isUnlocked()).toBe(true);
    expect(context.resumed).toBe(true);
    // Courtyard air, its fountain shimmer, road wind and campsite crackle.
    expect(context.bufferSources).toHaveLength(4);
    expect(context.bufferSources.every((source) => source.started && source.loop)).toBe(true);
    expect(soundscape.getState().bed).toBe("courtyard");

    const rampsBefore = context.gains.reduce((total, gain) => total + gain.gain.events, 0);
    soundscape.setScene("road");
    expect(soundscape.getState().bed).toBe("road");
    expect(context.gains.reduce((total, gain) => total + gain.gain.events, 0)).toBeGreaterThan(
      rampsBefore,
    );

    const beforeHum = context.oscillators.length;
    soundscape.playWarmHum();
    expect(context.oscillators.length - beforeHum).toBe(4);

    const beforeNote = context.oscillators.length;
    soundscape.playOlderLanternNote("peace");
    const noteOscillators = context.oscillators.slice(beforeNote);
    expect(noteOscillators).toHaveLength(2);
    expect(noteOscillators.some((oscillator) => oscillator.frequency.value === 146.83)).toBe(false);
    expect(
      noteOscillators.some(
        (oscillator) =>
          oscillator.frequency.value === chimeFrequencyForIntention("peace"),
      ),
    ).toBe(true);

    const beforeLight = context.oscillators.length;
    soundscape.playLanternLit("peace");
    expect(context.oscillators.length - beforeLight).toBe(2);

    const beforeTea = context.oscillators.length;
    soundscape.playTeaTriad("local");
    expect(context.oscillators.length - beforeTea).toBe(6);

    const sourcesBeforePour = context.bufferSources.length;
    soundscape.playPourCup();
    expect(context.bufferSources.length).toBeGreaterThan(sourcesBeforePour);

    expect(cues).toContain("older-lantern");
    expect(cues).toContain("lantern");
    expect(cues).toContain("tea");
    expect(cues).toContain("pour");

    soundscape.dispose();
    expect(context.closed).toBe(true);
    expect(context.bufferSources.every((source) => source.stopped)).toBe(true);
    expect(soundscape.isUnlocked()).toBe(false);
  });

  it("reuses one cached white-noise buffer for the Courtyard bed and every pour", async () => {
    const { context, asAudioContext } = fakeContext();
    const soundscape = createSoundscape({
      createContext: () => asAudioContext,
      now: () => 0,
    });
    await soundscape.unlock();

    // Exactly one two-second buffer per noise kind, no matter how many voices.
    expect(context.buffers).toHaveLength(3);
    expect(context.bufferSources[1]?.buffer).toBe(context.buffers[0]);

    soundscape.playPourCup();
    soundscape.playPourCup();

    expect(context.buffers).toHaveLength(3);
    const pourSources = context.bufferSources.slice(4);
    expect(pourSources.length).toBeGreaterThan(0);
    expect(pourSources.every((source) => source.buffer === context.buffers[0])).toBe(true);

    soundscape.dispose();
  });

  it("flushes coalesced Ameen chords on the 120 ms clock and releases voices onended", async () => {
    vi.useFakeTimers();
    const { context, asAudioContext } = fakeContext();
    const cues: string[] = [];
    let clock = 0;
    const soundscape = createSoundscape({
      createContext: () => asAudioContext,
      now: () => clock,
      onCue: (cue) => cues.push(cue.type),
    });
    await soundscape.unlock();

    const beforeChord = context.oscillators.length;
    soundscape.playAmeenWave("peace", 4);
    // Nothing sings before the coalescing window closes.
    expect(context.oscillators.length).toBe(beforeChord);
    expect(soundscape.getState().activeVoices).toBe(0);

    clock = AMEEN_PULSE_WINDOW_MS;
    vi.advanceTimersByTime(AMEEN_PULSE_WINDOW_MS);

    expect(cues).toContain("ameen");
    const oneShots = context.oscillators
      .slice(beforeChord)
      .filter((oscillator) => oscillator.onended !== null);
    // One chime note (two partials) plus the four-voice wordless hum.
    expect(oneShots).toHaveLength(6);
    expect(soundscape.getState().activeVoices).toBe(6);

    for (const voice of oneShots) voice.onended?.();

    expect(oneShots.every((voice) => voice.connections.length === 0)).toBe(true);
    expect(soundscape.getState().activeVoices).toBe(0);

    soundscape.dispose();
  });

  it("drains pending Ameen timers and stops every source when disposed twice", async () => {
    vi.useFakeTimers();
    const { context, asAudioContext } = fakeContext();
    const soundscape = createSoundscape({
      createContext: () => asAudioContext,
      now: () => 0,
    });
    await soundscape.unlock();

    soundscape.playAmeenWave("peace", AMEEN_PULSE_CHORD_CAP);
    expect(vi.getTimerCount()).toBe(1);

    soundscape.dispose();

    expect(vi.getTimerCount()).toBe(0);
    expect(context.closed).toBe(true);
    expect(context.oscillators.every((oscillator) => oscillator.stopped)).toBe(true);
    expect(context.bufferSources.every((source) => source.stopped)).toBe(true);
    expect(soundscape.getState().activeVoices).toBe(0);
    expect(() => soundscape.dispose()).not.toThrow();
  });

  it("stays silent for incoming social cues in Quiet Mode and for muted preferences", async () => {
    const { context, asAudioContext } = fakeContext();
    const soundscape = createSoundscape({
      createContext: () => asAudioContext,
      now: () => 0,
    });
    await soundscape.unlock();

    soundscape.setQuietMode(true);
    const quietBefore = context.oscillators.length + context.bufferSources.length;
    soundscape.playAmeenWave("peace");
    soundscape.playTeaTriad("incoming");
    expect(context.oscillators.length + context.bufferSources.length).toBe(quietBefore);

    soundscape.setQuietMode(false);
    soundscape.setPreferences(preferences({ masterSound: "muted" }));
    const mutedBefore = context.oscillators.length + context.bufferSources.length;
    soundscape.playOlderLanternNote("peace");
    soundscape.playPourCup();
    expect(context.oscillators.length + context.bufferSources.length).toBe(mutedBefore);

    soundscape.setPreferences(preferences({ socialResonance: "off" }));
    const offBefore = context.oscillators.length + context.bufferSources.length;
    soundscape.playOlderLanternNote("peace");
    soundscape.playLanternLit("peace");
    expect(context.oscillators.length + context.bufferSources.length).toBe(offBefore);

    soundscape.dispose();
  });

  it("is a calm no-op when AudioContext is unavailable", async () => {
    const soundscape = createSoundscape({ createContext: () => null });
    await expect(soundscape.unlock()).resolves.toBe(false);
    expect(soundscape.isUnlocked()).toBe(false);
    expect(() => soundscape.playAmeenWave("peace")).not.toThrow();
    expect(() => soundscape.playOlderLanternNote("peace")).not.toThrow();
    expect(() => soundscape.playTeaTriad("local")).not.toThrow();
    expect(() => soundscape.playPourCup()).not.toThrow();
    expect(() => soundscape.dispose()).not.toThrow();
  });
});

/** Minimal in-memory Storage so persisted preferences can run under Node. */
function memoryStorage(): Storage {
  const entries = new Map<string, string>();
  return {
    get length() {
      return entries.size;
    },
    clear() {
      entries.clear();
    },
    getItem(key: string) {
      return entries.get(key) ?? null;
    },
    key(index: number) {
      return [...entries.keys()][index] ?? null;
    },
    removeItem(key: string) {
      entries.delete(key);
    },
    setItem(key: string, value: string) {
      entries.set(key, value);
    },
  };
}

describe("audio preference persistence", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { localStorage: memoryStorage() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("round-trips the typed AudioPreferences through localStorage", () => {
    const saved = {
      masterSound: "muted",
      sceneAmbience: "off",
      socialResonance: "chimes",
    } as const;

    saveAudioPreferences(saved);

    expect(loadAudioPreferences()).toEqual(saved);
    expect(
      JSON.parse(window.localStorage.getItem(STORAGE_KEYS.audioPreferences) ?? "null"),
    ).toEqual(saved);
  });

  it("falls back to the calm defaults for malformed payloads", () => {
    const storage = window.localStorage;
    const payloads = [
      "not-json",
      JSON.stringify({ masterSound: "off", sceneAmbience: "on", socialResonance: "both" }),
      JSON.stringify({ masterSound: "on" }),
      JSON.stringify(null),
    ];

    for (const payload of payloads) {
      storage.setItem(STORAGE_KEYS.audioPreferences, payload);
      expect(loadAudioPreferences()).toEqual(DEFAULT_AUDIO_PREFERENCES);
    }
  });
});
