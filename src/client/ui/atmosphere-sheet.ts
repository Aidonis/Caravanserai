import {
  ATMOSPHERE_PRESETS,
  LUNAR_PHASE_PRESETS,
  type AtmospherePreviewState,
  type AtmospherePreset,
  type LunarPhasePreset,
} from "../../shared/atmosphere";
import type { AudioPreferences } from "../../shared/audio";
import { COPY } from "../../shared/copy";

export interface AtmosphereSheetOptions {
  getState(): AtmospherePreviewState;
  onSelectPreset(preset: AtmospherePreset): void;
  onHourChange(hour: number): void;
  onGlowChange(window: "suhoor" | "iftar", intensity: number): void;
  onLunarPhase(phase: LunarPhasePreset): void;
  onAuto(): void;
  getAudioPreferences(): AudioPreferences;
  onAudioPreferencesChange(preferences: AudioPreferences): void;
  onOpenChange?(open: boolean): void;
}

export interface AtmosphereSheet {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  sync(): void;
  destroy(): void;
}

function formatHour(hour: number): string {
  const whole = Math.floor(((hour % 24) + 24) % 24);
  const minutes = Math.round((hour - Math.floor(hour)) * 60) % 60;
  return `${String(whole).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * Always-available Atmosphere Preview: scrub any hour of the five-prayer cycle,
 * lift Suhoor Glow or Iftar Glow on demand, and pick a real Hijri lunar phase.
 * The session store (not this sheet) owns the override.
 */
export function createAtmosphereSheet(
  container: HTMLElement,
  options: AtmosphereSheetOptions,
): AtmosphereSheet {
  const backdrop = document.createElement("div");
  backdrop.className = "sheet-backdrop";
  backdrop.dataset.testid = "atmosphere-sheet-backdrop";
  backdrop.hidden = true;

  const sheet = document.createElement("section");
  sheet.className = "sheet atmosphere-sheet";
  sheet.dataset.testid = "atmosphere-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", COPY.atmosphereSettingsTitle);
  sheet.hidden = true;

  container.appendChild(backdrop);
  container.appendChild(sheet);

  let open = false;

  interface AudioChoice {
    testId: string;
    label: string;
    isPressed(preferences: AudioPreferences): boolean;
    /** The next preference shape; the sheet never re-renders for audio. */
    select(preferences: AudioPreferences): AudioPreferences;
  }

  const audioButtons: Array<{ button: HTMLButtonElement; choice: AudioChoice }> = [];

  /**
   * Audio toggles update their own aria-pressed state in place so keyboard
   * focus and the sheet's scroll position survive every choice.
   */
  const refreshAudioChoices = (): void => {
    const preferences = options.getAudioPreferences();
    for (const { button, choice } of audioButtons) {
      const pressed = choice.isPressed(preferences);
      button.setAttribute("aria-pressed", String(pressed));
      button.classList.toggle("is-active", pressed);
    }
  };

  const makeAudioGroup = (
    groupTestId: string,
    label: string,
    choices: readonly AudioChoice[],
  ): HTMLElement => {
    const group = document.createElement("div");
    group.className = "atmosphere-audio__group";
    group.dataset.testid = groupTestId;

    const heading = document.createElement("div");
    heading.className = "atmosphere-audio__label";
    heading.textContent = label;

    const row = document.createElement("div");
    row.className = "atmosphere-audio__choices";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", label);

    const preferences = options.getAudioPreferences();
    for (const choice of choices) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "atmosphere-toggle";
      button.dataset.testid = choice.testId;
      const pressed = choice.isPressed(preferences);
      button.setAttribute("aria-pressed", String(pressed));
      button.classList.toggle("is-active", pressed);
      button.textContent = choice.label;
      button.addEventListener("click", () => {
        options.onAudioPreferencesChange(choice.select(options.getAudioPreferences()));
        refreshAudioChoices();
      });
      audioButtons.push({ button, choice });
      row.appendChild(button);
    }

    group.appendChild(heading);
    group.appendChild(row);
    return group;
  };

  const close = (): void => {
    if (!open) return;
    open = false;
    backdrop.hidden = true;
    sheet.hidden = true;
    document.body.classList.remove("sheet-open");
    options.onOpenChange?.(false);
  };

  const render = (): void => {
    const state = options.getState();
    audioButtons.length = 0;
    sheet.replaceChildren();

    const header = document.createElement("div");
    header.className = "sheet__header";

    const title = document.createElement("h2");
    title.className = "sheet__title";
    title.textContent = COPY.atmosphereSettingsTitle;

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "sheet__close";
    closeButton.dataset.testid = "atmosphere-sheet-close";
    closeButton.setAttribute("aria-label", COPY.closeSettings);
    closeButton.textContent = "Close";
    closeButton.addEventListener("click", close);

    header.appendChild(title);
    header.appendChild(closeButton);

    const hint = document.createElement("p");
    hint.className = "sheet__hint";
    hint.textContent = state.active
      ? COPY.atmospherePreviewActiveHint
      : COPY.atmospherePreviewIdleHint;

    const presets = document.createElement("div");
    presets.className = "atmosphere-presets";
    presets.setAttribute("role", "group");
    presets.setAttribute("aria-label", "Five-prayer presets");
    for (const preset of ATMOSPHERE_PRESETS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "atmosphere-preset";
      button.dataset.testid = `atmosphere-preset-${preset.id}`;
      button.setAttribute("aria-pressed", String(state.presetId === preset.id));
      button.textContent = preset.label;
      button.addEventListener("click", () => {
        options.onSelectPreset(preset);
        render();
      });
      presets.appendChild(button);
    }

    const hourRow = document.createElement("div");
    hourRow.className = "atmosphere-row";
    const hourTitle = document.createElement("div");
    hourTitle.className = "atmosphere-row__title";
    hourTitle.textContent = "Hour of day";
    const hourValue = document.createElement("span");
    hourValue.className = "atmosphere-row__value";
    hourValue.dataset.testid = "atmosphere-hour-label";
    hourValue.textContent = formatHour(state.hour ?? 18);
    hourTitle.appendChild(hourValue);

    const scrubber = document.createElement("input");
    scrubber.type = "range";
    scrubber.className = "atmosphere-scrubber";
    scrubber.dataset.testid = "atmosphere-hour";
    scrubber.min = "0";
    scrubber.max = "24";
    scrubber.step = "0.25";
    scrubber.value = String(state.hour ?? 18);
    scrubber.setAttribute("aria-label", "Hour of day");
    scrubber.addEventListener("input", () => {
      options.onHourChange(Number(scrubber.value));
      hourValue.textContent = formatHour(Number(scrubber.value));
      for (const button of presets.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", "false");
      }
    });
    hourRow.appendChild(hourTitle);
    hourRow.appendChild(scrubber);

    const glowRow = document.createElement("div");
    glowRow.className = "atmosphere-row";
    const glowTitle = document.createElement("div");
    glowTitle.className = "atmosphere-row__title";
    glowTitle.textContent = "Glow windows";
    const glows = document.createElement("div");
    glows.className = "atmosphere-toggles";

    const makeGlowToggle = (id: "suhoor" | "iftar", label: string): HTMLButtonElement => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "atmosphere-toggle";
      button.dataset.testid = `atmosphere-${id}`;
      const active = (state[id === "suhoor" ? "suhoorGlow" : "iftarGlow"] ?? 0) > 0.5;
      button.setAttribute("aria-pressed", String(active));
      button.textContent = label;
      button.addEventListener("click", () => {
        options.onGlowChange(id, active ? 0 : 1);
        render();
      });
      return button;
    };
    glows.appendChild(makeGlowToggle("suhoor", "Suhoor Glow"));
    glows.appendChild(makeGlowToggle("iftar", "Iftar Glow"));
    glowRow.appendChild(glowTitle);
    glowRow.appendChild(glows);

    const lunar = document.createElement("div");
    lunar.className = "atmosphere-row";
    const lunarTitle = document.createElement("div");
    lunarTitle.className = "atmosphere-row__title";
    lunarTitle.textContent = "Hijri lunar phase";
    const lunarButtons = document.createElement("div");
    lunarButtons.className = "atmosphere-phases";
    for (const phase of LUNAR_PHASE_PRESETS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "atmosphere-phase";
      button.dataset.testid = `atmosphere-lunar-${phase.id}`;
      const active = state.lunarAge !== null && Math.abs(state.lunarAge - phase.age) < 0.05;
      button.setAttribute("aria-pressed", String(active));
      button.textContent = phase.label;
      button.addEventListener("click", () => {
        options.onLunarPhase(phase);
        render();
      });
      lunarButtons.appendChild(button);
    }
    lunar.appendChild(lunarTitle);
    lunar.appendChild(lunarButtons);

    const audio = document.createElement("div");
    audio.className = "atmosphere-row atmosphere-row--audio";
    const audioTitle = document.createElement("div");
    audioTitle.className = "atmosphere-row__title";
    audioTitle.textContent = COPY.audioTitle;
    const audioHint = document.createElement("p");
    audioHint.className = "atmosphere-audio__hint";
    audioHint.textContent = COPY.audioHint;

    const audioGroups = document.createElement("div");
    audioGroups.className = "atmosphere-audio";
    const masterGroup = makeAudioGroup("audio-master", COPY.masterSound, [
      {
        testId: "audio-master-on",
        label: COPY.masterSoundOn,
        isPressed: (preferences) => preferences.masterSound === "on",
        select: (preferences) => ({ ...preferences, masterSound: "on" }),
      },
      {
        testId: "audio-master-muted",
        label: COPY.masterSoundMuted,
        isPressed: (preferences) => preferences.masterSound === "muted",
        select: (preferences) => ({ ...preferences, masterSound: "muted" }),
      },
    ]);
    const ambienceGroup = makeAudioGroup("audio-ambience", COPY.sceneAmbience, [
      {
        testId: "audio-ambience-on",
        label: COPY.sceneAmbienceOn,
        isPressed: (preferences) => preferences.sceneAmbience === "on",
        select: (preferences) => ({ ...preferences, sceneAmbience: "on" }),
      },
      {
        testId: "audio-ambience-off",
        label: COPY.sceneAmbienceOff,
        isPressed: (preferences) => preferences.sceneAmbience === "off",
        select: (preferences) => ({ ...preferences, sceneAmbience: "off" }),
      },
    ]);
    const resonanceGroup = makeAudioGroup("audio-resonance", COPY.socialResonance, [
      {
        testId: "audio-resonance-chimes",
        label: COPY.resonanceChimes,
        isPressed: (preferences) => preferences.socialResonance === "chimes",
        select: (preferences) => ({ ...preferences, socialResonance: "chimes" }),
      },
      {
        testId: "audio-resonance-hum",
        label: COPY.resonanceHum,
        isPressed: (preferences) => preferences.socialResonance === "hum",
        select: (preferences) => ({ ...preferences, socialResonance: "hum" }),
      },
      {
        testId: "audio-resonance-both",
        label: COPY.resonanceBoth,
        isPressed: (preferences) => preferences.socialResonance === "both",
        select: (preferences) => ({ ...preferences, socialResonance: "both" }),
      },
      {
        testId: "audio-resonance-off",
        label: COPY.resonanceOff,
        isPressed: (preferences) => preferences.socialResonance === "off",
        select: (preferences) => ({ ...preferences, socialResonance: "off" }),
      },
    ]);
    audioGroups.appendChild(masterGroup);
    audioGroups.appendChild(ambienceGroup);
    audioGroups.appendChild(resonanceGroup);
    audio.appendChild(audioTitle);
    audio.appendChild(audioHint);
    audio.appendChild(audioGroups);

    const footer = document.createElement("div");
    footer.className = "atmosphere-footer";
    const auto = document.createElement("button");
    auto.type = "button";
    auto.className = "atmosphere-auto";
    auto.dataset.testid = "atmosphere-auto";
    auto.textContent = "Auto · Local time";
    auto.addEventListener("click", () => {
      options.onAuto();
      render();
    });
    footer.appendChild(auto);

    sheet.appendChild(header);
    sheet.appendChild(hint);
    sheet.appendChild(presets);
    sheet.appendChild(hourRow);
    sheet.appendChild(glowRow);
    sheet.appendChild(lunar);
    sheet.appendChild(audio);
    sheet.appendChild(footer);
  };

  const show = (): void => {
    render();
    open = true;
    backdrop.hidden = false;
    sheet.hidden = false;
    document.body.classList.add("sheet-open");
    options.onOpenChange?.(true);
    sheet.querySelector<HTMLButtonElement>("[data-testid='atmosphere-sheet-close']")?.focus();
  };

  backdrop.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (open && event.key === "Escape") close();
  });

  return {
    open: show,
    close,
    toggle() {
      if (open) close();
      else show();
    },
    isOpen() {
      return open;
    },
    sync() {
      if (open) render();
    },
    destroy() {
      close();
      backdrop.remove();
      sheet.remove();
    },
  };
}
