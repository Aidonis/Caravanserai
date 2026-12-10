import {
  formatHorizonPill,
  resolvePrayerClock,
  type HorizonPillMode,
  type PrayerClockState,
  type PrayerTimes,
} from "../../shared/prayer-clock";

export interface HorizonPillOptions {
  mode: HorizonPillMode;
  withinMinutes: number;
  timeZone: string;
}

export interface HorizonPill {
  /** The pill element, mounted beside the place pill by the top HUD. */
  element: HTMLElement;
  setTimes(times: PrayerTimes | null, now?: number): PrayerClockState | null;
  setOptions(options: Partial<HorizonPillOptions>): void;
  /** Shows the "Preview · Auto" cue and wires its 1-tap reset. */
  setPreview(active: boolean, onReset?: () => void): void;
  destroy(): void;
}

/**
 * A slim, calm minute-level pill beside the place pill. Glow copy takes
 * precedence; quiet next-prayer copy respects the persisted pill mode. It never
 * shows seconds and is never styled as urgent red.
 */
export function createHorizonPill(container: HTMLElement, initial: HorizonPillOptions): HorizonPill {
  let options: HorizonPillOptions = { ...initial };
  let lastTimes: PrayerTimes | null = null;
  let lastNow = Date.now();
  let currentState: PrayerClockState | null = null;
  let previewActive = false;
  let previewReset: (() => void) | null = null;

  const pill = document.createElement("div");
  pill.className = "horizon-pill";
  pill.dataset.testid = "horizon-pill";
  pill.setAttribute("role", "status");
  pill.setAttribute("aria-live", "polite");
  container.appendChild(pill);

  const cue = document.createElement("button");
  cue.type = "button";
  cue.className = "horizon-pill__cue";
  cue.dataset.testid = "preview-auto";
  cue.setAttribute("aria-label", "Reset Atmosphere Preview to live local time");
  cue.textContent = "Preview · Auto";
  cue.hidden = true;
  cue.addEventListener("click", (event) => {
    event.stopPropagation();
    previewReset?.();
  });

  const renderLabel = (label: string | null): void => {
    pill.replaceChildren();
    if (label === null) {
      pill.hidden = true;
      return;
    }
    pill.hidden = false;
    const text = document.createElement("span");
    text.className = "horizon-pill__label";
    text.textContent = label;
    pill.appendChild(text);
    if (previewActive) {
      cue.hidden = false;
      pill.appendChild(cue);
    } else {
      cue.hidden = true;
    }
  };

  const apply = (): void => {
    if (!lastTimes) {
      pill.hidden = true;
      pill.replaceChildren();
      document.body.dataset.horizonPill = "";
      return;
    }

    currentState = resolvePrayerClock(lastTimes, lastNow);
    const label = formatHorizonPill(currentState, options);
    renderLabel(label);

    pill.dataset.glow = currentState.glow ?? "none";
    document.body.dataset.horizonPill = label ?? "";
    document.body.dataset.glowWindow = currentState.glow ?? "none";
  };

  return {
    element: pill,
    setTimes(times, now = Date.now()) {
      lastTimes = times;
      lastNow = now;
      currentState = null;
      apply();
      return currentState;
    },
    setOptions(next) {
      options = { ...options, ...next };
      apply();
    },
    setPreview(active, onReset) {
      previewActive = active;
      if (onReset) previewReset = onReset;
      apply();
    },
    destroy() {
      pill.remove();
      document.body.dataset.horizonPill = "";
    },
  };
}
