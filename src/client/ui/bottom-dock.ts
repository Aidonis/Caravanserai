import { AVATAR_STATE_META } from "../../shared/avatar";
import { COPY } from "../../shared/copy";
import type { AvatarState } from "../../shared/types";

export interface BottomDockOptions {
  state: AvatarState;
  onAvatarState(): void;
}

export interface BottomDock {
  setState(state: AvatarState): void;
  destroy(): void;
}

/**
 * The thumb-zone action dock. The Avatar State button is the single shared
 * entry point for both the HUD and the diegetic avatar/cushion tap; later
 * hospitality actions can extend this dock without touching either path.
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
