import { COPY } from "../../shared/copy";
import { kettleTierCopy, type WelcomeKettleState } from "../../shared/kettle";
import { KETTLE_SHEET_ID } from "./kettle-sheet";

export interface WelcomeKettlePillOptions {
  onOpen(): void;
}

export interface WelcomeKettlePill {
  render(state: WelcomeKettleState): void;
  setVisible(visible: boolean): void;
  /** Reflect the Pour Card's open state for assistive technology. */
  setExpanded(expanded: boolean): void;
  destroy(): void;
}

const STEAM_GLYPH = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.4 7.2c.8-1.1.8-2.1 0-3.2"/><path d="M12 7.2c.8-1.1.8-2.1 0-3.2"/><path d="M15.6 7.2c.8-1.1.8-2.1 0-3.2"/><path d="M6.5 10h11l-1 7.2a2 2 0 0 1-2 1.8h-5a2 2 0 0 1-2-1.8L6.5 10Z"/><path d="M5.5 10h13"/></svg>`;

/**
 * The upper-middle Welcome Kettle pill. It sits below the top HUD and only
 * appears for a returning member whose kettle is warmer than idle. It is a
 * single button: tapping it opens the Pour Card. Hide UI hides the pill, while
 * the in-world kettle fixture and its glint stay tappable.
 */
export function createWelcomeKettlePill(
  container: HTMLElement,
  options: WelcomeKettlePillOptions,
): WelcomeKettlePill {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "welcome-kettle-pill";
  button.dataset.testid = "welcome-kettle-pill";
  button.dataset.tier = "idle";
  button.hidden = true;
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-controls", KETTLE_SHEET_ID);
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", COPY.kettleTitle);

  const glyph = document.createElement("span");
  glyph.className = "welcome-kettle-pill__glyph";
  glyph.innerHTML = STEAM_GLYPH;
  glyph.setAttribute("aria-hidden", "true");

  const label = document.createElement("span");
  label.className = "welcome-kettle-pill__label";
  label.textContent = COPY.kettleIdle;

  button.appendChild(glyph);
  button.appendChild(label);
  button.addEventListener("click", () => options.onOpen());
  container.appendChild(button);

  return {
    render(state) {
      const copy = kettleTierCopy(state.tier);
      button.dataset.tier = state.tier;
      label.textContent = copy;
      button.setAttribute("aria-label", `${COPY.kettleTitle}: ${copy}. ${COPY.pourCup}`);
    },
    setVisible(visible) {
      button.hidden = !visible;
    },
    setExpanded(expanded) {
      button.setAttribute("aria-expanded", expanded ? "true" : "false");
    },
    destroy() {
      button.remove();
    },
  };
}
