import { ameenWindowDurationMs } from "../../shared/ameen";
import { AMEEN_HELD_DISMISS_MS } from "../../shared/constants";
import { COPY } from "../../shared/copy";
import { intentionById } from "../../shared/intentions";
import type { AmeenWindowState } from "../../shared/types";

export interface AmeenWindowOptions {
  /** Fires once per lantern; the caller records local once-per-lantern memory. */
  onSayAmeen(window: AmeenWindowState): void;
}

export interface AmeenWindow {
  /**
   * `remainingMs` is measured from the worker-authored window span minus the
   * local time already elapsed, never from `expiresAt - Date.now()`, so a
   * skewed device clock cannot cut the pause short or stretch it.
   */
  show(window: AmeenWindowState, remainingMs?: number): void;
  updateResonance(resonanceTier: number): void;
  dismiss(): void;
  destroy(): void;
}

const LANTERN_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6"/><path d="M10 3v2h4V3"/><path d="M8 8l2-3h4l2 3"/><path d="M6 9h12l-1.2 9H7.2L6 9Z"/><path d="M12 11v5"/></svg>`;

/**
 * The collective Ameen Window: a calm bottom thumb-zone prompt above the dock.
 * It dims softly over the live window with no ticking numeric countdown, and
 * every tap confirms with "Intention held ✦" before dismissing promptly.
 */
export function createAmeenWindow(
  container: HTMLElement,
  options: AmeenWindowOptions,
): AmeenWindow {
  let currentWindow: AmeenWindowState | null = null;
  let held = false;
  let expireTimer: ReturnType<typeof setTimeout> | null = null;
  let heldTimer: ReturnType<typeof setTimeout> | null = null;

  const root = document.createElement("aside");
  root.className = "ameen-window";
  root.dataset.testid = "ameen-window";
  root.hidden = true;
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", COPY.ameenLanternLit);
  root.setAttribute("aria-live", "polite");

  const icon = document.createElement("span");
  icon.className = "ameen-window__icon";
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML = LANTERN_ICON;

  const copy = document.createElement("span");
  copy.className = "ameen-window__copy";

  const eyebrow = document.createElement("span");
  eyebrow.className = "ameen-window__eyebrow";
  eyebrow.textContent = COPY.ameenLanternLit;

  const intention = document.createElement("span");
  intention.className = "ameen-window__intention";
  intention.dataset.testid = "ameen-intention";

  const invitation = document.createElement("span");
  invitation.className = "ameen-window__invitation";
  invitation.textContent = COPY.ameenInvitation;

  copy.appendChild(eyebrow);
  copy.appendChild(intention);
  copy.appendChild(invitation);

  const button = document.createElement("button");
  button.type = "button";
  button.className = "ameen-window__button";
  button.dataset.testid = "say-ameen";
  button.textContent = COPY.sayAmeen;

  root.appendChild(icon);
  root.appendChild(copy);
  root.appendChild(button);
  container.appendChild(root);

  const syncChrome = (): void => {
    document.body.classList.toggle("ameen-active", currentWindow !== null);
    document.body.dataset.ameenVisible = String(currentWindow !== null);
    document.body.dataset.ameenHeld = String(held);
    document.body.dataset.ameenWindowId = currentWindow?.id ?? "";
    document.body.dataset.ameenLanternId = currentWindow?.lanternId ?? "";
    document.body.dataset.ameenResonanceTier = String(currentWindow?.resonanceTier ?? 0);
  };

  const clearTimers = (): void => {
    if (expireTimer !== null) {
      clearTimeout(expireTimer);
      expireTimer = null;
    }
    if (heldTimer !== null) {
      clearTimeout(heldTimer);
      heldTimer = null;
    }
  };

  const hide = (): void => {
    clearTimers();
    currentWindow = null;
    held = false;
    root.hidden = true;
    root.classList.remove("is-dimming", "is-resonating", "is-held");
    button.textContent = COPY.sayAmeen;
    button.removeAttribute("aria-disabled");
    syncChrome();
  };

  const show = (next: AmeenWindowState, remainingMs?: number): void => {
    clearTimers();
    currentWindow = next;
    held = false;

    const meta = intentionById(next.intentionId);
    intention.textContent = meta.label;
    root.hidden = false;
    root.classList.remove("is-resonating", "is-held");
    button.textContent = COPY.sayAmeen;
    button.removeAttribute("aria-disabled");

    // Soft dim across the remaining window; there are never ticking numerals.
    const span = remainingMs ?? ameenWindowDurationMs(next);
    const remaining = Math.max(350, Math.round(span));
    root.style.setProperty("--ameen-dim-ms", `${remaining}ms`);
    root.classList.remove("is-dimming");
    void root.offsetWidth;
    root.classList.add("is-dimming");

    expireTimer = setTimeout(() => {
      expireTimer = null;
      if (currentWindow?.id === next.id && !held) hide();
    }, remaining);

    syncChrome();
  };

  const sayAmeen = (): void => {
    const active = currentWindow;
    if (!active || held) return;
    held = true;
    root.classList.add("is-held");
    button.textContent = COPY.intentionHeld;
    button.setAttribute("aria-disabled", "true");
    document.body.dataset.ameenHeld = "true";
    options.onSayAmeen(active);

    heldTimer = setTimeout(() => {
      heldTimer = null;
      if (currentWindow?.id === active.id) hide();
    }, AMEEN_HELD_DISMISS_MS);
  };

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    sayAmeen();
  });

  return {
    show,
    updateResonance(resonanceTier) {
      if (!currentWindow) return;
      currentWindow = { ...currentWindow, resonanceTier };
      document.body.dataset.ameenResonanceTier = String(resonanceTier);
      root.classList.remove("is-resonating");
      void root.offsetWidth;
      root.classList.add("is-resonating");
    },
    dismiss() {
      if (currentWindow === null && root.hidden) return;
      hide();
    },
    destroy() {
      clearTimers();
      currentWindow = null;
      root.remove();
      document.body.classList.remove("ameen-active");
      document.body.dataset.ameenVisible = "false";
    },
  };
}
