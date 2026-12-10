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

  const pill = document.createElement("div");
  pill.className = "horizon-pill";
  pill.dataset.testid = "horizon-pill";
  pill.setAttribute("role", "status");
  pill.setAttribute("aria-live", "polite");
  container.appendChild(pill);

  const apply = (): void => {
    if (!lastTimes) {
      pill.hidden = true;
      pill.textContent = "";
      document.body.dataset.horizonPill = "";
      return;
    }

    currentState = resolvePrayerClock(lastTimes, lastNow);
    const label = formatHorizonPill(currentState, options);

    if (label === null) {
      pill.hidden = true;
      pill.textContent = "";
    } else {
      pill.hidden = false;
      pill.textContent = label;
    }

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
    destroy() {
      pill.remove();
      document.body.dataset.horizonPill = "";
    },
  };
}
