/**
 * Diegetic hit-testing for the player's own foreground silhouette/cushion
 * (Spec #22 §7 / #27). The scene projects the live avatar to screen space and
 * this module decides whether a tap landed on it, plus renders the subtle
 * mobile glint that keeps the Avatar State reachable while the HUD is hidden.
 */
export interface DiegeticHitTarget {
  /** Screen-space centre in CSS pixels, including the viewport offset. */
  x: number;
  y: number;
  /** Generous thumb-friendly radius in CSS pixels. */
  radius: number;
}

export function isDiegeticHit(
  target: DiegeticHitTarget | null,
  clientX: number,
  clientY: number,
): boolean {
  if (!target) return false;
  return Math.hypot(clientX - target.x, clientY - target.y) <= target.radius;
}

export interface DiegeticGlint {
  update(target: DiegeticHitTarget | null, active: boolean): void;
  destroy(): void;
}

export interface DiegeticGlintOptions {
  /** Stable test/id hook so several fixtures can carry their own glint. */
  testId?: string;
  /** Thumb-friendly accessible name for the fixture. */
  label?: string;
  /** Extra modifier class for fixture-specific warmth treatment. */
  className?: string;
}

/**
 * A soft pulsing point over the player's own avatar. It stays in the DOM only
 * while the HUD is collapsed, so it never competes with the dock.
 */
export function createDiegeticGlint(
  container: HTMLElement,
  onActivate: (event: MouseEvent) => void,
  options: DiegeticGlintOptions = {},
): DiegeticGlint {
  const glint = document.createElement("button");
  glint.type = "button";
  glint.className = options.className ? `diegetic-glint ${options.className}` : "diegetic-glint";
  glint.dataset.testid = options.testId ?? "diegetic-glint";
  glint.setAttribute("aria-label", options.label ?? "Open Avatar State");
  glint.hidden = true;

  const ring = document.createElement("span");
  ring.className = "diegetic-glint__ring";
  ring.setAttribute("aria-hidden", "true");
  const core = document.createElement("span");
  core.className = "diegetic-glint__core";
  core.setAttribute("aria-hidden", "true");
  glint.appendChild(ring);
  glint.appendChild(core);

  glint.addEventListener("pointerdown", (event) => event.stopPropagation());
  glint.addEventListener("click", (event) => {
    event.stopPropagation();
    onActivate(event);
  });
  container.appendChild(glint);

  let lastX = Number.NaN;
  let lastY = Number.NaN;
  let lastSize = 0;

  return {
    update(target, active) {
      if (!active || !target) {
        if (!glint.hidden) glint.hidden = true;
        return;
      }
      if (glint.hidden) glint.hidden = false;

      const size = Math.max(48, target.radius * 1.1);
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
