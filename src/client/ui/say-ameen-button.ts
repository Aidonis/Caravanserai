import { COPY } from "../../shared/copy";

/**
 * One shared treatment for the once-per-lantern Say Ameen action, whether it
 * lives on a Station Lantern Board row or the compact inspect card. Once the
 * visitor's intention is held the button becomes inert and keeps the quiet
 * confirmation label; it never opens a new Ameen Window.
 */
export function applySayAmeenButtonState(button: HTMLButtonElement, given: boolean): void {
  button.textContent = given ? COPY.intentionHeld : COPY.sayAmeen;
  button.setAttribute("aria-disabled", String(given));
  button.disabled = given;
}
