import { describe, expect, it } from "vitest";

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
    expect(routing.social).toBe(false);
  });

  it("silences every layer when Master Sound is muted", () => {
    const routing = resolveAudioRouting(preferences({ masterSound: "muted" }));
    expect(routing.ambient).toBe(false);
    expect(routing.chimes).toBe(false);
    expect(routing.hum).toBe(false);
    expect(routing.hospitality).toBe(false);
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

  it("honours the local-versus-incoming hospitality rules", () => {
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
    return new FakeBuffer(length);
  }

  createBufferSource(): FakeBufferSource {
    const source = new FakeBufferSource();
    this.bufferSources.push(source);
    return source;
  }

  resume(): Promise<void> {
    this.resumed = true;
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
  it("unlocks, crossfades beds, hums, cues and disposes cleanly with mocked nodes", () => {
    const { context, asAudioContext } = fakeContext();
    const cues: string[] = [];
    const soundscape: Soundscape = createSoundscape({
      createContext: () => asAudioContext,
      now: () => 0,
      onCue: (cue) => cues.push(cue.type),
    });

    expect(soundscape.isUnlocked()).toBe(false);
    expect(soundscape.unlock()).toBe(true);
    expect(soundscape.isUnlocked()).toBe(true);
    expect(context.resumed).toBe(true);
    expect(context.bufferSources).toHaveLength(3);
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

  it("stays silent for incoming social cues in Quiet Mode and for muted preferences", () => {
    const { context, asAudioContext } = fakeContext();
    const soundscape = createSoundscape({
      createContext: () => asAudioContext,
      now: () => 0,
    });
    soundscape.unlock();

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

  it("is a calm no-op when AudioContext is unavailable", () => {
    const soundscape = createSoundscape({ createContext: () => null });
    expect(soundscape.unlock()).toBe(false);
    expect(soundscape.isUnlocked()).toBe(false);
    expect(() => soundscape.playAmeenWave("peace")).not.toThrow();
    expect(() => soundscape.playOlderLanternNote("peace")).not.toThrow();
    expect(() => soundscape.playTeaTriad("local")).not.toThrow();
    expect(() => soundscape.playPourCup()).not.toThrow();
    expect(() => soundscape.dispose()).not.toThrow();
  });
});
