import { CARAVAN_SCENE_MODES, type SceneMode } from "../../shared/caravan-layout";
import { COPY } from "../../shared/copy";

export interface SceneSwitchOptions {
  mode: SceneMode;
  onChange(mode: SceneMode): void;
}

export interface SceneSwitch {
  setMode(mode: SceneMode): void;
  setVisible(visible: boolean): void;
  isVisible(): boolean;
  destroy(): void;
}

const TEST_IDS: Record<SceneMode, string> = {
  on_the_road: "scene-switch-road",
  campsite: "scene-switch-campsite",
};

/**
 * The bottom thumb-zone [On the Road | Campsite] segmented pill. It sits
 * directly above the 4-action Caravan dock and only ever changes this member's
 * own local ambience (Spec #22 §41 / #37).
 */
export function createSceneSwitch(
  container: HTMLElement,
  options: SceneSwitchOptions,
): SceneSwitch {
  const root = document.createElement("div");
  root.className = "scene-switch";
  root.dataset.testid = "scene-switch";
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", COPY.sceneSwitchLabel);
  root.hidden = true;

  let mode = options.mode;
  const buttons = new Map<SceneMode, HTMLButtonElement>();

  for (const entry of CARAVAN_SCENE_MODES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "scene-switch__button";
    button.dataset.testid = TEST_IDS[entry.id];
    button.textContent = entry.label;
    button.setAttribute("aria-pressed", String(entry.id === mode));
    button.classList.toggle("is-active", entry.id === mode);
    button.addEventListener("click", () => {
      if (entry.id === mode) return;
      mode = entry.id;
      paint();
      options.onChange(entry.id);
    });
    buttons.set(entry.id, button);
    root.appendChild(button);
  }

  container.appendChild(root);

  const paint = (): void => {
    for (const [id, button] of buttons) {
      const active = id === mode;
      button.setAttribute("aria-pressed", String(active));
      button.classList.toggle("is-active", active);
    }
  };

  return {
    setMode(next) {
      if (next === mode) return;
      mode = next;
      paint();
    },
    setVisible(visible) {
      root.hidden = !visible;
    },
    isVisible() {
      return !root.hidden;
    },
    destroy() {
      root.remove();
    },
  };
}
