import { COPY } from "../../shared/copy";
import { loadHideUi, saveHideUi } from "../state/storage";

export interface TopHudOptions {
  /** Tapping the place pill opens the Station sheet. */
  onPlaceClick?: () => void;
}

export interface TopHud {
  setPlace(label: string, sublabel: string): void;
  /** Mount a slim companion pill immediately after the place pill. */
  mountBesidePlace(element: HTMLElement): void;
  setHidden(hidden: boolean): void;
  isHidden(): boolean;
  destroy(): void;
}

const EYE_OPEN = `<svg class="hud__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.2 12s3.6-6.4 9.8-6.4S21.8 12 21.8 12 18.2 18.4 12 18.4 2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="2.6"/></svg>`;

/**
 * Variant A slim translucent floating HUD: one place identity pill, an optional
 * companion pill and one Hide UI control. Hiding collapses every overlay but
 * leaves the canvas live.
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

  const hideButton = document.createElement("button");
  hideButton.type = "button";
  hideButton.className = "hud__button";
  hideButton.dataset.testid = "hide-ui";
  hideButton.setAttribute("aria-label", COPY.hideUi);
  hideButton.innerHTML = `${EYE_OPEN}<span>${COPY.hideUi}</span>`;

  top.appendChild(place);
  top.appendChild(hideButton);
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

  const apply = (next: boolean) => {
    hidden = next;
    document.body.classList.toggle("hud-hidden", hidden);
    restore.hidden = !hidden;
    hideButton.tabIndex = hidden ? -1 : 0;
    saveHideUi(hidden);
  };

  hideButton.addEventListener("click", () => apply(true));
  restore.addEventListener("click", () => apply(false));

  apply(hidden);

  return {
    setPlace(label, sublabel) {
      name.textContent = label;
      sub.textContent = sublabel;
    },
    mountBesidePlace(element) {
      top.insertBefore(element, hideButton);
    },
    setHidden(next) {
      apply(next);
    },
    isHidden() {
      return hidden;
    },
    destroy() {
      hud.remove();
      restore.remove();
      document.body.classList.remove("hud-hidden");
    },
  };
}
