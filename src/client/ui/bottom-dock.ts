import { AVATAR_STATE_META } from "../../shared/avatar";
import { COPY } from "../../shared/copy";
import type { AvatarState } from "../../shared/types";
import type { ModeId } from "./top-hud";

export interface BottomDockOptions {
  state: AvatarState;
  onAvatarState(): void;
  /** One-tap group-wide hospitality, also reachable on the diegetic tea tray. */
  onPassTea(): void;
  /** Opens the lower-middle intention wheel for a dock-chosen wall hook. */
  onLight?(): void;
  /** Opens the compact Station Lantern Board (also the diegetic Lantern Stand). */
  onBoard?(): void;
  /** Opens the calm Welcome Kettle preview (full hospitality arrives in #39). */
  onKettle?(): void;
}

export interface BottomDock {
  setState(state: AvatarState): void;
  /** The Board is a Station fixture; Caravan reaches the Kettle instead. */
  setMode(mode: ModeId): void;
  /** The Caravan Kettle action, for a visible focus fallback after a pour. */
  kettleButton(): HTMLButtonElement;
  destroy(): void;
}

interface DockButtonParts {
  button: HTMLButtonElement;
  glyph: HTMLSpanElement;
  label: HTMLSpanElement;
}

const LANTERN_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6"/><path d="M10 3v2h4V3"/><path d="M8 8l2-3h4l2 3"/><path d="M6 9h12l-1.2 9H7.2L6 9Z"/><path d="M12 11v5"/></svg>`;

const BOARD_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4.5h14v15H5z"/><path d="M8 8.5h8"/><path d="M8 12h8"/><path d="M8 15.5h5"/></svg>`;

const KETTLE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.2 9.5h10.2l-1 8.2a2 2 0 0 1-2 1.8h-4.2a2 2 0 0 1-2-1.8l-1-8.2Z"/><path d="M5.2 9.5h12.2"/><path d="M13.5 9.5l3.2-4.2"/><path d="M8 6.2c.6-.8.6-1.4 0-2.2"/><path d="M11.2 6.2c.6-.8.6-1.4 0-2.2"/></svg>`;

function createDockButton(testId: string, eyebrowCopy: string, glyphContent: string): DockButtonParts {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "dock-button";
  button.dataset.testid = testId;

  const glyph = document.createElement("span");
  glyph.className = "dock-button__glyph";
  glyph.innerHTML = glyphContent;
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
 * The thumb-zone action dock. Every action maps 1:1 to an in-world fixture:
 * Avatar State to the player's own silhouette, Pass Tea to the Majlis tea tray,
 * and Light to the hanging Dua Lantern wall.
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

  const light = createDockButton("dock-light", COPY.lightLanternTitle, "");
  light.glyph.classList.add("dock-button__glyph--lantern");
  light.glyph.innerHTML = LANTERN_ICON;
  light.label.textContent = COPY.lightLantern;
  light.button.setAttribute("aria-haspopup", "dialog");
  light.button.setAttribute("aria-label", COPY.lightLanternTitle);
  light.button.addEventListener("click", () => options.onLight?.());

  const board = createDockButton("dock-board", COPY.boardTitle, BOARD_ICON);
  board.label.textContent = COPY.board;
  board.button.setAttribute("aria-haspopup", "dialog");
  board.button.setAttribute("aria-label", COPY.boardTitle);
  board.button.addEventListener("click", () => options.onBoard?.());

  const kettle = createDockButton("dock-kettle", COPY.kettleTitle, KETTLE_ICON);
  kettle.label.textContent = COPY.kettle;
  kettle.button.setAttribute("aria-haspopup", "dialog");
  kettle.button.setAttribute("aria-label", COPY.kettleTitle);
  kettle.button.addEventListener("click", () => options.onKettle?.());

  dock.appendChild(state.button);
  dock.appendChild(tea.button);
  dock.appendChild(light.button);
  dock.appendChild(board.button);
  dock.appendChild(kettle.button);
  container.appendChild(dock);

  function setState(next: AvatarState): void {
    const meta = AVATAR_STATE_META[next];
    state.glyph.textContent = meta.glyph;
    state.label.textContent = meta.label;
    state.button.setAttribute("aria-label", `${COPY.avatarState}: ${meta.label}`);
  }

  function setMode(next: ModeId): void {
    // The 4th action mirrors the mode's fixtured hospitality: Station shows
    // the Lantern Board, Caravan shows the simmering Welcome Kettle.
    board.button.hidden = next !== "station";
    kettle.button.hidden = next !== "caravan";
  }

  setState(options.state);
  setMode("station");

  return {
    setState,
    setMode,
    kettleButton() {
      return kettle.button;
    },
    destroy() {
      dock.remove();
    },
  };
}
