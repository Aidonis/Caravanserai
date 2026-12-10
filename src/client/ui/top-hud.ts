import { AUTH_COPY, COPY } from "../../shared/copy";
import type { ModeId } from "../../shared/types";
import { loadHideUi, saveHideUi } from "../state/storage";

export type { ModeId };

export interface TopHudOptions {
  quietMode?: boolean;
  /** Below-avatar display names are ON by default in Caravan. */
  showNames?: boolean;
  onQuietToggle?(quietMode: boolean): void;
  onNamesToggle?(showNames: boolean): void;
  onHiddenChange?(hidden: boolean): void;
  /** Tapping the place pill opens the Station sheet. */
  onPlaceClick?: () => void;
  /** Corner entry into the always-available Atmosphere Preview. */
  onAtmosphereClick?: () => void;
  onAccount?(): void;
  onModeSelect?(mode: ModeId): void;
}

export interface TopHud {
  setPlace(label: string, sublabel: string): void;
  /** Mount a slim companion pill immediately after the place pill. */
  mountBesidePlace(element: HTMLElement): void;
  setHidden(hidden: boolean): void;
  isHidden(): boolean;
  setQuiet(quietMode: boolean): void;
  isQuiet(): boolean;
  setNamesVisible(showNames: boolean): void;
  namesVisible(): boolean;
  setAuth(signedIn: boolean): void;
  setMode(mode: ModeId): void;
  destroy(): void;
}

const EYE_OPEN = `<svg class="hud__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.2 12s3.6-6.4 9.8-6.4S21.8 12 21.8 12 18.2 18.4 12 18.4 2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="2.6"/></svg>`;

const MOON = `<svg class="hud__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.4A8.4 8.4 0 0 1 9.6 4a8.4 8.4 0 1 0 10.4 10.4Z"/><path d="M16.6 4.6v2.2M15.5 5.7h2.2" opacity=".7"/></svg>`;

const SUN = `<svg class="hud__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.5 5.5l1.6 1.6M16.9 16.9l1.6 1.6M18.5 5.5l-1.6 1.6M7.1 16.9l-1.6 1.6"/></svg>`;
const PERSON = `<svg class="hud__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.2" r="3.4"/><path d="M5.4 19.4c1.2-3.4 3.7-5 6.6-5s5.4 1.6 6.6 5"/></svg>`;

/**
 * Variant A slim translucent floating HUD: the place pill (also the Station
 * selector) with the [Caravan | Station] switcher, an optional companion pill
 * (the Horizon Pill), the account entry, the secondary Quiet Mode toggle and
 * the Hide UI control. Hiding collapses every overlay but leaves the canvas
 * live and every action diegetically reachable.
 */
export function createTopHud(container: HTMLElement, options: TopHudOptions = {}): TopHud {
  const hud = document.createElement("div");
  hud.className = "hud";
  hud.dataset.testid = "hud";

  const top = document.createElement("div");
  top.className = "hud__top";

  const place = document.createElement("button");
  place.type = "button";
  place.className = "place-pill";
  place.dataset.testid = "place-pill";
  place.setAttribute("aria-label", `${COPY.placeCourtyard} · ${COPY.placeStation}`);

  const dot = document.createElement("span");
  dot.className = "place-pill__dot";
  dot.setAttribute("aria-hidden", "true");

  const name = document.createElement("span");
  name.className = "place-pill__name";
  name.textContent = COPY.placeCourtyard;

  const sub = document.createElement("span");
  sub.className = "place-pill__sub";
  sub.textContent = COPY.placeStation;

  place.appendChild(dot);
  place.appendChild(name);
  place.appendChild(sub);
  if (options.onPlaceClick) place.addEventListener("click", options.onPlaceClick);

  const modeSwitcher = document.createElement("div");
  modeSwitcher.className = "mode-switcher";
  modeSwitcher.dataset.testid = "mode-switcher";
  modeSwitcher.setAttribute("role", "group");
  modeSwitcher.setAttribute("aria-label", COPY.modeSwitchLabel);

  const stationMode = document.createElement("button");
  stationMode.type = "button";
  stationMode.className = "mode-switcher__button";
  stationMode.dataset.testid = "mode-station";
  stationMode.textContent = COPY.stationMode;
  stationMode.setAttribute("aria-pressed", "true");

  const caravanMode = document.createElement("button");
  caravanMode.type = "button";
  caravanMode.className = "mode-switcher__button";
  caravanMode.dataset.testid = "mode-caravan";
  caravanMode.textContent = COPY.caravanMode;
  caravanMode.setAttribute("aria-pressed", "false");

  modeSwitcher.appendChild(stationMode);
  modeSwitcher.appendChild(caravanMode);

  const left = document.createElement("div");
  left.className = "hud__left";
  left.appendChild(place);

  const actions = document.createElement("div");
  actions.className = "hud__actions";

  // The identical [Caravan | Station] switcher sits in the top-right stack,
  // directly above the account / Quiet Mode / Hide UI actions.
  const right = document.createElement("div");
  right.className = "hud__right";
  right.appendChild(modeSwitcher);
  right.appendChild(actions);

  let quietMode = options.quietMode === true;
  let showNames = options.showNames !== false;

  const namesButton = document.createElement("button");
  namesButton.type = "button";
  namesButton.className = "hud__button hud__button--names";
  namesButton.dataset.testid = "caravan-names-toggle";
  namesButton.setAttribute("aria-label", "Below-avatar display names");
  namesButton.innerHTML = `<span class="hud__aa">Aa</span>`;
  namesButton.hidden = true;

  const accountButton = document.createElement("button");
  accountButton.type = "button";
  accountButton.className = "hud__button hud__button--account";
  accountButton.dataset.testid = "account-button";
  accountButton.setAttribute("aria-label", AUTH_COPY.authTitle);
  accountButton.innerHTML = `${PERSON}<span class="hud__label">${AUTH_COPY.authTitle}</span><span class="hud__account-dot" aria-hidden="true"></span>`;

  const quietButton = document.createElement("button");
  quietButton.type = "button";
  quietButton.className = "hud__button hud__button--quiet";
  quietButton.dataset.testid = "quiet-mode";
  quietButton.setAttribute("aria-label", COPY.quietMode);
  quietButton.setAttribute("aria-pressed", String(quietMode));
  quietButton.innerHTML = `${MOON}<span class="hud__label">${COPY.quietMode}</span>`;

  const atmosphereButton = document.createElement("button");
  atmosphereButton.type = "button";
  atmosphereButton.className = "hud__button hud__button--atmosphere";
  atmosphereButton.dataset.testid = "atmosphere-open";
  atmosphereButton.setAttribute("aria-label", COPY.atmosphereSettingsTitle);
  atmosphereButton.title = COPY.atmosphereSettingsTitle;
  atmosphereButton.innerHTML = `${SUN}<span>${COPY.settings}</span>`;
  if (options.onAtmosphereClick) {
    atmosphereButton.addEventListener("click", options.onAtmosphereClick);
  }

  const hideButton = document.createElement("button");
  hideButton.type = "button";
  hideButton.className = "hud__button";
  hideButton.dataset.testid = "hide-ui";
  hideButton.setAttribute("aria-label", COPY.hideUi);
  hideButton.innerHTML = `${EYE_OPEN}<span class="hud__label">${COPY.hideUi}</span>`;

  actions.appendChild(namesButton);
  actions.appendChild(accountButton);
  actions.appendChild(atmosphereButton);
  actions.appendChild(quietButton);
  actions.appendChild(hideButton);
  top.appendChild(left);
  top.appendChild(right);
  hud.appendChild(top);
  container.appendChild(hud);

  const restore = document.createElement("button");
  restore.type = "button";
  restore.className = "hud-restore";
  restore.dataset.testid = "show-ui";
  restore.setAttribute("aria-label", COPY.showUi);
  restore.title = COPY.showUiHint;
  restore.innerHTML = EYE_OPEN;
  restore.hidden = true;
  container.appendChild(restore);

  let hidden = loadHideUi();

  const applyQuiet = (next: boolean) => {
    quietMode = next;
    quietButton.setAttribute("aria-pressed", String(quietMode));
    quietButton.classList.toggle("is-active", quietMode);
    quietButton.setAttribute("aria-label", quietMode ? `${COPY.quietMode}: on` : `${COPY.quietMode}: off`);
  };

  const applyNames = (next: boolean) => {
    showNames = next;
    namesButton.setAttribute("aria-pressed", String(showNames));
    namesButton.classList.toggle("is-active", showNames);
    namesButton.setAttribute(
      "aria-label",
      showNames ? "Hide below-avatar display names" : "Show below-avatar display names",
    );
  };

  const applyAuth = (signedIn: boolean) => {
    accountButton.classList.toggle("is-signed-in", signedIn);
    accountButton.setAttribute(
      "aria-label",
      signedIn ? `${AUTH_COPY.authTitle}: ${AUTH_COPY.authSignedIn}` : AUTH_COPY.authTitle,
    );
  };

  const applyMode = (mode: ModeId) => {
    stationMode.setAttribute("aria-pressed", String(mode === "station"));
    caravanMode.setAttribute("aria-pressed", String(mode === "caravan"));
    stationMode.classList.toggle("is-active", mode === "station");
    caravanMode.classList.toggle("is-active", mode === "caravan");
    // The Aa toggle only exists in Caravan.
    namesButton.hidden = mode !== "caravan";
  };

  const applyHidden = (next: boolean) => {
    hidden = next;
    document.body.classList.toggle("hud-hidden", hidden);
    restore.hidden = !hidden;
    hideButton.tabIndex = hidden ? -1 : 0;
    quietButton.tabIndex = hidden ? -1 : 0;
    namesButton.tabIndex = hidden ? -1 : 0;
    accountButton.tabIndex = hidden ? -1 : 0;
    atmosphereButton.tabIndex = hidden ? -1 : 0;
    stationMode.tabIndex = hidden ? -1 : 0;
    caravanMode.tabIndex = hidden ? -1 : 0;
    saveHideUi(hidden);
    options.onHiddenChange?.(hidden);
  };

  accountButton.addEventListener("click", () => options.onAccount?.());
  stationMode.addEventListener("click", () => options.onModeSelect?.("station"));
  caravanMode.addEventListener("click", () => options.onModeSelect?.("caravan"));
  namesButton.addEventListener("click", () => {
    applyNames(!showNames);
    options.onNamesToggle?.(showNames);
  });
  quietButton.addEventListener("click", () => {
    applyQuiet(!quietMode);
    options.onQuietToggle?.(quietMode);
  });
  hideButton.addEventListener("click", () => applyHidden(true));
  restore.addEventListener("click", () => applyHidden(false));

  applyQuiet(quietMode);
  applyNames(showNames);
  applyHidden(hidden);
  applyAuth(false);
  applyMode("station");

  return {
    setPlace(label, sublabel) {
      name.textContent = label;
      sub.textContent = sublabel;
    },
    mountBesidePlace(element) {
      top.insertBefore(element, right);
    },
    setHidden(next) {
      applyHidden(next);
    },
    isHidden() {
      return hidden;
    },
    setQuiet(next) {
      applyQuiet(next);
    },
    isQuiet() {
      return quietMode;
    },
    setNamesVisible(next) {
      applyNames(next);
    },
    namesVisible() {
      return showNames;
    },
    setAuth(signedIn) {
      applyAuth(signedIn);
    },
    setMode(mode) {
      applyMode(mode);
    },
    destroy() {
      hud.remove();
      restore.remove();
      document.body.classList.remove("hud-hidden");
    },
  };
}
