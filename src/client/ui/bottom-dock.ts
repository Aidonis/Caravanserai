import { AVATAR_STATE_META } from "../../shared/avatar";
import { COPY } from "../../shared/copy";
import type { AvatarState } from "../../shared/types";

export interface BottomDockOptions {
  state: AvatarState;
  onAvatarState(): void;
  /** Opens the lower-middle intention wheel for a dock-chosen wall hook. */
  onLight?(): void;
}

export interface BottomDock {
  setState(state: AvatarState): void;
  destroy(): void;
}

const LANTERN_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6"/><path d="M10 3v2h4V3"/><path d="M8 8l2-3h4l2 3"/><path d="M6 9h12l-1.2 9H7.2L6 9Z"/><path d="M12 11v5"/></svg>`;

/**
 * The thumb-zone action dock. Every action maps 1:1 to an in-world fixture:
 * Avatar State to the player's own silhouette, Light to the hanging Lantern
 * wall. Later hospitality actions can keep extending this dock.
 */
export function createBottomDock(container: HTMLElement, options: BottomDockOptions): BottomDock {
  const dock = document.createElement("div");
  dock.className = "bottom-dock";
  dock.dataset.testid = "bottom-dock";

  const stateButton = document.createElement("button");
  stateButton.type = "button";
  stateButton.className = "dock-button";
  stateButton.dataset.testid = "dock-avatar-state";
  stateButton.setAttribute("aria-haspopup", "dialog");

  const glyph = document.createElement("span");
  glyph.className = "dock-button__glyph";
  glyph.setAttribute("aria-hidden", "true");

  const labelWrap = document.createElement("span");
  labelWrap.className = "dock-button__copy";
  const eyebrow = document.createElement("span");
  eyebrow.className = "dock-button__eyebrow";
  eyebrow.textContent = COPY.avatarState;
  const label = document.createElement("span");
  label.className = "dock-button__label";
  labelWrap.appendChild(eyebrow);
  labelWrap.appendChild(label);

  stateButton.appendChild(glyph);
  stateButton.appendChild(labelWrap);
  stateButton.addEventListener("click", options.onAvatarState);
  dock.appendChild(stateButton);

  const lightButton = document.createElement("button");
  lightButton.type = "button";
  lightButton.className = "dock-button";
  lightButton.dataset.testid = "dock-light";
  lightButton.setAttribute("aria-haspopup", "dialog");
  lightButton.setAttribute("aria-label", COPY.lightLanternTitle);

  const lightGlyph = document.createElement("span");
  lightGlyph.className = "dock-button__glyph dock-button__glyph--lantern";
  lightGlyph.innerHTML = LANTERN_ICON;
  lightGlyph.setAttribute("aria-hidden", "true");

  const lightCopy = document.createElement("span");
  lightCopy.className = "dock-button__copy";
  const lightEyebrow = document.createElement("span");
  lightEyebrow.className = "dock-button__eyebrow";
  lightEyebrow.textContent = COPY.lightLanternTitle;
  const lightLabel = document.createElement("span");
  lightLabel.className = "dock-button__label";
  lightLabel.textContent = COPY.lightLantern;
  lightCopy.appendChild(lightEyebrow);
  lightCopy.appendChild(lightLabel);

  lightButton.appendChild(lightGlyph);
  lightButton.appendChild(lightCopy);
  lightButton.addEventListener("click", () => options.onLight?.());
  dock.appendChild(lightButton);

  container.appendChild(dock);

  function setState(state: AvatarState): void {
    const meta = AVATAR_STATE_META[state];
    glyph.textContent = meta.glyph;
    label.textContent = meta.label;
    stateButton.setAttribute("aria-label", `${COPY.avatarState}: ${meta.label}`);
  }

  setState(options.state);

  return {
    setState,
    destroy() {
      dock.remove();
    },
  };
}
