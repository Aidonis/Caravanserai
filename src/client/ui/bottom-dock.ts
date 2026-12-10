import { AVATAR_STATE_META } from "../../shared/avatar";
import { COPY } from "../../shared/copy";
import type { AvatarState } from "../../shared/types";

export interface BottomDockOptions {
  state: AvatarState;
  onAvatarState(): void;
  onPassTea(): void;
}

export interface BottomDock {
  setState(state: AvatarState): void;
  destroy(): void;
}

interface DockButtonParts {
  button: HTMLButtonElement;
  glyph: HTMLSpanElement;
  label: HTMLSpanElement;
}

function createDockButton(testId: string, eyebrowCopy: string, glyphText: string): DockButtonParts {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "dock-button";
  button.dataset.testid = testId;

  const glyph = document.createElement("span");
  glyph.className = "dock-button__glyph";
  glyph.textContent = glyphText;
  glyph.setAttribute("aria-hidden", "true");

  const labelWrap = document.createElement("span");
  labelWrap.className = "dock-button__copy";
  const eyebrow = document.createElement("span");
  eyebrow.className = "dock-button__eyebrow";
  eyebrow.textContent = eyebrowCopy;
  const label = document.createElement("span");
  label.className = "dock-button__label";
  labelWrap.appendChild(eyebrow);
  labelWrap.appendChild(label);

  button.appendChild(glyph);
  button.appendChild(labelWrap);
  return { button, glyph, label };
}

/**
 * The thumb-zone action dock. The Avatar State button and Pass Tea & Dates
 * share their entry points with the diegetic avatars and tea tray fixture, so
 * both paths trigger exactly the same one-tap actions.
 */
export function createBottomDock(container: HTMLElement, options: BottomDockOptions): BottomDock {
  const dock = document.createElement("div");
  dock.className = "bottom-dock";
  dock.dataset.testid = "bottom-dock";

  const state = createDockButton("dock-avatar-state", COPY.avatarState, "✦");
  state.button.setAttribute("aria-haspopup", "dialog");
  state.button.addEventListener("click", options.onAvatarState);

  const tea = createDockButton("dock-pass-tea", COPY.hospitality, "🫖");
  tea.label.textContent = COPY.passTea;
  tea.button.setAttribute("aria-label", COPY.passTea);
  tea.button.addEventListener("click", options.onPassTea);

  dock.appendChild(state.button);
  dock.appendChild(tea.button);
  container.appendChild(dock);

  function setState(next: AvatarState): void {
    const meta = AVATAR_STATE_META[next];
    state.glyph.textContent = meta.glyph;
    state.label.textContent = meta.label;
    state.button.setAttribute("aria-label", `${COPY.avatarState}: ${meta.label}`);
  }

  setState(options.state);

  return {
    setState,
    destroy() {
      dock.remove();
    },
  };
}
