import { AVATAR_STATE_META } from "../../shared/avatar";
import type { CaravanSceneLane } from "../../shared/caravan-layout";
import type { AvatarState } from "../../shared/types";

export interface CaravanLabelTarget {
  userId: string;
  displayName: string;
  avatarState: AvatarState;
  online: boolean;
  resting: boolean;
  isSelf: boolean;
  lane: CaravanSceneLane;
  x: number;
  y: number;
  /** Screen-space foot line for the below-avatar pill. */
  labelY: number;
  radius: number;
  scale: number;
}

export interface CaravanLabelOptions {
  showNames: boolean;
  hideUi: boolean;
}

export interface CaravanLabels {
  update(targets: CaravanLabelTarget[], options: CaravanLabelOptions): void;
  /** A calm ~3 s "<Name> · <Avatar State>" hint that works under Hide UI too. */
  showHint(target: CaravanLabelTarget, durationMs?: number): void;
  clearHint(): void;
  destroy(): void;
}

interface LabelEntry {
  element: HTMLSpanElement;
  target: CaravanLabelTarget;
}

const HINT_DURATION_MS = 3_000;

/**
 * Translucent below-avatar display-name pills (ON by default in Caravan) plus
 * the tap-to-view identity hint. Labels vanish with the HUD, but the tapped
 * hint deliberately remains.
 */
export function createCaravanLabels(container: HTMLElement): CaravanLabels {
  const layer = document.createElement("div");
  layer.className = "caravan-labels";
  layer.dataset.testid = "caravan-labels";
  layer.setAttribute("aria-hidden", "true");
  container.appendChild(layer);

  const entries = new Map<string, LabelEntry>();

  const hint = document.createElement("div");
  hint.className = "caravan-tap-hint";
  hint.dataset.testid = "caravan-tap-hint";
  hint.setAttribute("role", "status");
  hint.setAttribute("aria-live", "polite");
  hint.hidden = true;
  layer.appendChild(hint);

  let hintTimer = 0;

  const removeEntry = (userId: string): void => {
    const entry = entries.get(userId);
    if (!entry) return;
    entry.element.remove();
    entries.delete(userId);
  };

  const positionHint = (target: CaravanLabelTarget): void => {
    hint.style.left = `${target.x}px`;
    hint.style.top = `${target.y - target.radius * 0.95}px`;
  };

  return {
    update(targets, options) {
      const visible = options.showNames && !options.hideUi;
      if (!visible) {
        for (const userId of [...entries.keys()]) removeEntry(userId);
        return;
      }

      const seen = new Set<string>();
      for (const target of targets) {
        seen.add(target.userId);
        let entry = entries.get(target.userId);
        if (!entry) {
          const element = document.createElement("span");
          element.className = "caravan-name-pill";
          element.dataset.testid = "caravan-name-pill";
          layer.appendChild(element);
          entry = { element, target };
          entries.set(target.userId, entry);
        }
        entry.target = target;
        const element = entry.element;
        element.textContent = target.isSelf ? `${target.displayName} · You` : target.displayName;
        element.dataset.displayName = target.displayName;
        element.dataset.online = String(target.online);
        element.dataset.lane = target.lane;
        element.dataset.avatarState = target.avatarState;
        element.dataset.resting = String(target.resting);
        element.dataset.self = String(target.isSelf);
        element.style.left = `${target.x}px`;
        element.style.top = `${target.labelY + 5}px`;
        element.style.setProperty("--name-scale", String(Math.max(0.82, Math.min(1.08, target.scale))));
      }

      for (const userId of [...entries.keys()]) {
        if (!seen.has(userId)) removeEntry(userId);
      }

      if (!hint.hidden && hint.dataset.userId) {
        const target = targets.find((candidate) => candidate.userId === hint.dataset.userId);
        if (target) positionHint(target);
      }
    },

    showHint(target, durationMs = HINT_DURATION_MS) {
      window.clearTimeout(hintTimer);
      const stateLabel = AVATAR_STATE_META[target.avatarState]?.label ?? "Travelling";
      hint.textContent = `${target.displayName} · ${stateLabel}`;
      hint.dataset.userId = target.userId;
      hint.dataset.avatarState = target.avatarState;
      hint.dataset.online = String(target.online);
      hint.hidden = false;
      positionHint(target);
      hintTimer = window.setTimeout(() => {
        hint.hidden = true;
        hint.dataset.userId = "";
      }, durationMs);
    },

    clearHint() {
      window.clearTimeout(hintTimer);
      hint.hidden = true;
      hint.dataset.userId = "";
    },

    destroy() {
      window.clearTimeout(hintTimer);
      for (const userId of [...entries.keys()]) removeEntry(userId);
      layer.remove();
    },
  };
}
