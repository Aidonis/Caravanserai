import type { LanternTarget } from "../scene/courtyard-scene";

export interface LanternGlint {
  update(target: LanternTarget | null, active: boolean): void;
  destroy(): void;
}

export interface LanternGlintOptions {
  /** Stable test/id hook so the Station and Caravan fixtures do not collide. */
  testId?: string;
  label?: string;
}

/**
 * A subtle diegetic glint over a reachable unlit cage while the HUD is hidden.
 * Tapping it opens the intention wheel targeted at that exact hook, so the
 * Lantern wall stays 100% playable without any chrome.
 */
export function createLanternGlint(
  container: HTMLElement,
  onActivate: (hookIndex: number, event: MouseEvent) => void,
  options: LanternGlintOptions = {},
): LanternGlint {
  const glint = document.createElement("button");
  glint.type = "button";
  glint.className = "lantern-glint";
  glint.dataset.testid = options.testId ?? "lantern-glint";
  glint.setAttribute("aria-label", options.label ?? "Light a Dua Lantern");
  glint.hidden = true;

  const ring = document.createElement("span");
  ring.className = "lantern-glint__ring";
  ring.setAttribute("aria-hidden", "true");
  const core = document.createElement("span");
  core.className = "lantern-glint__core";
  core.setAttribute("aria-hidden", "true");
  glint.appendChild(ring);
  glint.appendChild(core);
  container.appendChild(glint);

  let hookIndex: number | null = null;
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  let lastSize = 0;

  glint.addEventListener("pointerdown", (event) => event.stopPropagation());
  glint.addEventListener("click", (event) => {
    event.stopPropagation();
    if (hookIndex !== null) onActivate(hookIndex, event);
  });

  return {
    update(target, active) {
      if (!active || !target) {
        if (!glint.hidden) glint.hidden = true;
        hookIndex = null;
        return;
      }
      if (glint.hidden) glint.hidden = false;
      hookIndex = target.hookIndex;
      glint.dataset.hookIndex = String(target.hookIndex);

      // A glint is one fixture's ring, never a wall: capping it keeps a
      // neighbouring fixture's ring tappable on a wide screen.
      const size = Math.min(56, Math.max(40, target.radius * 1.4));
      if (
        Math.abs(target.x - lastX) < 0.5 &&
        Math.abs(target.y - lastY) < 0.5 &&
        Math.abs(size - lastSize) < 0.5
      ) {
        return;
      }
      lastX = target.x;
      lastY = target.y;
      lastSize = size;
      glint.style.left = `${target.x}px`;
      glint.style.top = `${target.y}px`;
      glint.style.setProperty("--glint-size", `${size}px`);
    },
    destroy() {
      glint.remove();
    },
  };
}
