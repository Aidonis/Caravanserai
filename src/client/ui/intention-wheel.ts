import { COPY } from "../../shared/copy";
import { INTENTIONS, type IntentionMeta } from "../../shared/intentions";
import type { IntentionId } from "../../shared/types";
import { loadWheelLayout, saveWheelLayout, type WheelLayout } from "../state/storage";

export const WHEEL_HOLD_MS = 180;

/** Quarter-circle Thumb-Arc coordinates in a 256 x 220 right-handed box. */
const THUMB_ARC_RIGHT: readonly (readonly [number, number])[] = [
  [36, 184],
  [62, 118],
  [116, 62],
  [186, 30],
  [92, 188],
  [118, 134],
  [160, 92],
  [210, 74],
];

export interface IntentionWheelOptions {
  /** Receives the hook captured before the wheel closes and clears its target. */
  onLight(intentionId: IntentionId, targetHookIndex: number | null): void;
  onOpenChange?(open: boolean): void;
}

export interface IntentionWheel {
  open(targetHookIndex?: number | null): void;
  close(): void;
  isOpen(): boolean;
  getTargetHook(): number | null;
  destroy(): void;
}

function mirrorX(x: number): number {
  return 256 - x;
}

function petalIcon(meta: IntentionMeta): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${meta.icon}</svg>`;
}

/**
 * The lower-middle 8-petal Rub-el-Hizb wheel (default) and opt-in corner
 * Thumb-Arc (4 + 4) with a Left-Handed / Right-Handed toggle. A crisp tap
 * lights immediately; a ~180 ms hold reveals the intention label above the
 * wheel and releases without lighting; tapping away cancels.
 */
export function createIntentionWheel(
  container: HTMLElement,
  options: IntentionWheelOptions,
): IntentionWheel {
  let layout: WheelLayout = loadWheelLayout();
  let open = false;
  let targetHookIndex: number | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let holdPetal: HTMLButtonElement | null = null;

  const backdrop = document.createElement("div");
  backdrop.className = "wheel-backdrop";
  backdrop.dataset.testid = "intention-wheel-backdrop";
  backdrop.hidden = true;

  const layer = document.createElement("div");
  layer.className = "intention-wheel-layer";
  layer.dataset.testid = "intention-wheel-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", COPY.lightLanternTitle);
  layer.hidden = true;

  const tooltip = document.createElement("div");
  tooltip.className = "wheel-tooltip";
  tooltip.dataset.testid = "wheel-tooltip";
  tooltip.setAttribute("role", "status");
  tooltip.setAttribute("aria-live", "polite");
  const tooltipTitle = document.createElement("span");
  tooltipTitle.className = "wheel-tooltip__title";
  const tooltipSub = document.createElement("small");
  tooltipSub.className = "wheel-tooltip__sub";
  tooltip.appendChild(tooltipTitle);
  tooltip.appendChild(tooltipSub);

  const layouts = document.createElement("div");
  layouts.className = "wheel-layouts";
  layouts.dataset.testid = "wheel-layouts";

  const wheel = document.createElement("div");
  wheel.className = "intention-wheel";
  wheel.dataset.testid = "intention-wheel";

  const hint = document.createElement("p");
  hint.className = "wheel-hint";
  hint.textContent = `${COPY.wheelHint} · ${COPY.wheelHoldHint}`;

  layer.appendChild(tooltip);
  layer.appendChild(layouts);
  layer.appendChild(wheel);
  layer.appendChild(hint);
  container.appendChild(backdrop);
  container.appendChild(layer);

  const setLayout = (next: WheelLayout): void => {
    layout = next;
    saveWheelLayout(next);
    document.body.dataset.wheelLayout = next;
    render();
  };

  const layoutButtons: Array<{ id: WheelLayout; label: string; testid: string }> = [
    { id: "rub", label: "Rub-el-Hizb", testid: "wheel-layout-rub" },
    { id: "arc-r", label: "Arc · Right", testid: "wheel-layout-arc-r" },
    { id: "arc-l", label: "Arc · Left", testid: "wheel-layout-arc-l" },
  ];
  for (const entry of layoutButtons) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "wheel-layouts__option";
    button.dataset.testid = entry.testid;
    button.textContent = entry.label;
    button.addEventListener("pointerdown", (event) => event.stopPropagation());
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      setLayout(entry.id);
    });
    layouts.appendChild(button);
  }

  const hideTooltip = (): void => {
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    holdPetal?.classList.remove("is-holding");
    holdPetal = null;
    tooltip.classList.remove("is-visible");
    document.body.dataset.wheelTooltip = "";
  };

  const showTooltip = (meta: IntentionMeta, petal: HTMLButtonElement): void => {
    tooltipTitle.textContent = meta.label;
    tooltipSub.textContent = meta.subtitle ?? COPY.wheelHoldHint;
    tooltip.classList.add("is-visible");
    petal.classList.add("is-holding");
    holdPetal = petal;
    document.body.dataset.wheelTooltip = meta.label;
  };

  const light = (meta: IntentionMeta): void => {
    const target = targetHookIndex;
    close();
    options.onLight(meta.id, target);
  };

  const makePetal = (meta: IntentionMeta, x: number, y: number): HTMLButtonElement => {
    const petal = document.createElement("button");
    petal.type = "button";
    petal.className = "wheel-petal";
    petal.dataset.testid = `intention-petal-${meta.id}`;
    petal.dataset.intentionId = meta.id;
    petal.style.left = `${x}px`;
    petal.style.top = `${y}px`;
    petal.style.setProperty("--petal-tint", meta.tint);
    petal.style.setProperty("--petal-glow", meta.glow);
    petal.setAttribute("aria-label", meta.label);
    petal.innerHTML = petalIcon(meta);

    petal.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      hideTooltip();
      let held = false;
      holdTimer = setTimeout(() => {
        held = true;
        showTooltip(meta, petal);
      }, WHEEL_HOLD_MS);

      const release = (event: PointerEvent): void => {
        event.stopPropagation();
        petal.removeEventListener("pointerup", release);
        petal.removeEventListener("pointercancel", cancel);
        petal.removeEventListener("pointerleave", cancel);
        const wasHolding = held;
        hideTooltip();
        if (!wasHolding) light(meta);
      };
      const cancel = (event: PointerEvent): void => {
        event.stopPropagation();
        petal.removeEventListener("pointerup", release);
        petal.removeEventListener("pointercancel", cancel);
        petal.removeEventListener("pointerleave", cancel);
        hideTooltip();
      };

      petal.addEventListener("pointerup", release);
      petal.addEventListener("pointercancel", cancel);
      petal.addEventListener("pointerleave", cancel);
    });

    // Keyboard activation stays crisp and never holds.
    petal.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      event.stopPropagation();
      hideTooltip();
      light(meta);
    });

    return petal;
  };

  function render(): void {
    wheel.replaceChildren();
    hint.hidden = layout !== "rub";
    layer.classList.toggle("is-arc", layout !== "rub");
    wheel.classList.toggle("is-arc", layout !== "rub");
    wheel.classList.toggle("is-left-hand", layout === "arc-l");
    document.body.dataset.wheelLayout = layout;
    for (const button of layouts.querySelectorAll<HTMLButtonElement>("button")) {
      button.setAttribute(
        "aria-pressed",
        String(
          (button.dataset.testid === "wheel-layout-rub" && layout === "rub") ||
            (button.dataset.testid === "wheel-layout-arc-r" && layout === "arc-r") ||
            (button.dataset.testid === "wheel-layout-arc-l" && layout === "arc-l"),
        ),
      );
    }
    layouts.querySelector<HTMLButtonElement>("[aria-pressed='true']")?.classList.add("is-active");
    for (const button of layouts.querySelectorAll<HTMLButtonElement>("button")) {
      if (button.getAttribute("aria-pressed") !== "true") button.classList.remove("is-active");
    }

    if (layout === "rub") {
      const center = 132;
      const radius = 98;
      INTENTIONS.forEach((meta, index) => {
        const angle = (index / INTENTIONS.length) * Math.PI * 2 - Math.PI / 2;
        wheel.appendChild(
          makePetal(meta, center + Math.cos(angle) * radius, center + Math.sin(angle) * radius),
        );
      });
      const medallion = document.createElement("span");
      medallion.className = "rub-medallion";
      medallion.setAttribute("aria-hidden", "true");
      wheel.appendChild(medallion);
    } else {
      const isLeft = layout === "arc-l";
      const ornament = document.createElement("svg");
      ornament.className = "thumb-arc__ornament";
      ornament.setAttribute("viewBox", "0 0 256 220");
      ornament.setAttribute("aria-hidden", "true");
      ornament.innerHTML =
        '<path d="M 32 194 A 188 188 0 0 1 224 22" /><path class="thumb-arc__inner" d="M 78 202 A 136 136 0 0 1 228 72" />';
      if (isLeft) ornament.style.transform = "scaleX(-1)";
      wheel.appendChild(ornament);

      INTENTIONS.forEach((meta, index) => {
        const [rightX, y] = THUMB_ARC_RIGHT[index];
        const x = isLeft ? mirrorX(rightX) : rightX;
        wheel.appendChild(makePetal(meta, x, y));
      });
    }
  }

  const close = (): void => {
    if (!open) return;
    hideTooltip();
    open = false;
    targetHookIndex = null;
    backdrop.hidden = true;
    layer.hidden = true;
    document.body.classList.remove("wheel-open");
    document.body.dataset.wheelOpen = "false";
    document.body.dataset.wheelTargetHook = "";
    options.onOpenChange?.(false);
  };

  const show = (target: number | null): void => {
    targetHookIndex = target;
    open = true;
    render();
    backdrop.hidden = false;
    layer.hidden = false;
    document.body.classList.add("wheel-open");
    document.body.dataset.wheelOpen = "true";
    document.body.dataset.wheelTargetHook = target === null ? "dock" : String(target);
    options.onOpenChange?.(true);
    window.setTimeout(() => {
      if (!open) return;
      wheel.querySelector<HTMLButtonElement>(".wheel-petal")?.focus({ preventScroll: true });
    }, 0);
  };

  backdrop.addEventListener("pointerdown", (event) => {
    if (event.target === backdrop) close();
  });
  layer.addEventListener("pointerdown", (event) => {
    // A tap on empty wheel chrome also cancels, but never a petal or control.
    if (event.target === layer || event.target === wheel) close();
  });
  document.addEventListener("keydown", (event) => {
    if (open && event.key === "Escape") close();
  });

  document.body.dataset.wheelLayout = layout;
  document.body.dataset.wheelOpen = "false";

  return {
    open(target = null) {
      show(target);
    },
    close,
    isOpen() {
      return open;
    },
    getTargetHook() {
      return targetHookIndex;
    },
    destroy() {
      close();
      backdrop.remove();
      layer.remove();
    },
  };
}
