import type { HorizonPillMode } from "../../shared/prayer-clock";
import { STATIONS, STATION_IDS, type StationId } from "../../shared/stations";

export interface StationSheetState {
  autoStationId: StationId;
  currentStationId: StationId;
  preferredStationId: StationId | null;
  horizonPillMode: HorizonPillMode;
  horizonPillWithinMinutes: number;
}

export interface StationSheetOptions {
  getState(): StationSheetState;
  onSelectStation(stationId: StationId | null): void;
  onHorizonModeChange(mode: HorizonPillMode, withinMinutes: number): void;
  onOpenChange?(open: boolean): void;
}

export interface StationSheet {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  destroy(): void;
}

const WITHIN_CHOICES = [15, 30, 45, 60] as const;

/**
 * Calm Station selector plus horizon-pill preference sheet, opened from the
 * place pill. "Auto" returns to the browser-detected Station; every curated
 * macro-region can be visited and adopts its anchor-city clock.
 */
export function createStationSheet(container: HTMLElement, options: StationSheetOptions): StationSheet {
  const backdrop = document.createElement("div");
  backdrop.className = "sheet-backdrop";
  backdrop.dataset.testid = "station-sheet-backdrop";
  backdrop.hidden = true;

  const sheet = document.createElement("section");
  sheet.className = "sheet";
  sheet.dataset.testid = "station-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Stations");
  sheet.hidden = true;

  container.appendChild(backdrop);
  container.appendChild(sheet);

  let open = false;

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
    sheet.replaceChildren();

    const header = document.createElement("div");
    header.className = "sheet__header";

    const title = document.createElement("h2");
    title.className = "sheet__title";
    title.textContent = "Stations";

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "sheet__close";
    closeButton.dataset.testid = "station-sheet-close";
    closeButton.setAttribute("aria-label", "Close Stations");
    closeButton.textContent = "Close";
    closeButton.addEventListener("click", close);

    header.appendChild(title);
    header.appendChild(closeButton);

    const hint = document.createElement("p");
    hint.className = "sheet__hint";
    hint.textContent = "Gather with another part of the day, or return to your own.";

    const list = document.createElement("div");
    list.className = "station-list";

    const auto = document.createElement("button");
    auto.type = "button";
    auto.className = "station-option station-option--auto";
    auto.dataset.testid = "station-auto";
    auto.setAttribute("aria-pressed", String(state.preferredStationId === null));
    auto.textContent = `Auto · ${STATIONS[state.autoStationId].name}`;
    auto.addEventListener("click", () => {
      options.onSelectStation(null);
      close();
    });
    list.appendChild(auto);

    for (const id of STATION_IDS) {
      const station = STATIONS[id];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "station-option";
      button.dataset.testid = `station-option-${id}`;
      button.setAttribute("aria-pressed", String(state.currentStationId === id));
      button.textContent = `${station.name} · ${station.anchorCity}`;
      button.addEventListener("click", () => {
        options.onSelectStation(id);
        close();
      });
      list.appendChild(button);
    }

    const setting = document.createElement("div");
    setting.className = "sheet__setting";

    const settingTitle = document.createElement("h3");
    settingTitle.className = "sheet__setting-title";
    settingTitle.textContent = "Horizon pill";

    const modes = document.createElement("div");
    modes.className = "segmented";

    const always = document.createElement("button");
    always.type = "button";
    always.dataset.testid = "horizon-mode-always";
    always.className = "segmented__option";
    always.setAttribute("aria-pressed", String(state.horizonPillMode === "always"));
    always.textContent = "Always";
    always.addEventListener("click", () => {
      options.onHorizonModeChange("always", state.horizonPillWithinMinutes);
      render();
    });

    const within = document.createElement("button");
    within.type = "button";
    within.dataset.testid = "horizon-mode-within";
    within.className = "segmented__option";
    within.setAttribute("aria-pressed", String(state.horizonPillMode === "within-minutes"));
    within.textContent = "Only within";
    within.addEventListener("click", () => {
      options.onHorizonModeChange("within-minutes", state.horizonPillWithinMinutes);
      render();
    });

    modes.appendChild(always);
    modes.appendChild(within);

    const minutesLabel = document.createElement("label");
    minutesLabel.className = "sheet__minutes";
    minutesLabel.textContent = "minutes of prayer";

    const minutes = document.createElement("select");
    minutes.className = "sheet__select";
    minutes.dataset.testid = "horizon-within";
    for (const value of WITHIN_CHOICES) {
      const choice = document.createElement("option");
      choice.value = String(value);
      choice.textContent = `${value} minutes`;
      if (value === state.horizonPillWithinMinutes) choice.selected = true;
      minutes.appendChild(choice);
    }
    minutes.addEventListener("change", () => {
      options.onHorizonModeChange("within-minutes", Number(minutes.value));
      render();
    });

    minutesLabel.appendChild(minutes);
    setting.appendChild(settingTitle);
    setting.appendChild(modes);
    setting.appendChild(minutesLabel);

    sheet.appendChild(header);
    sheet.appendChild(hint);
    sheet.appendChild(list);
    sheet.appendChild(setting);
  };

  const show = (): void => {
    render();
    open = true;
    backdrop.hidden = false;
    sheet.hidden = false;
    document.body.classList.add("sheet-open");
    options.onOpenChange?.(true);
    const closeButton = sheet.querySelector<HTMLButtonElement>("[data-testid='station-sheet-close']");
    closeButton?.focus();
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
    destroy() {
      close();
      backdrop.remove();
      sheet.remove();
    },
  };
}
