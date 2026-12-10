import { avatarBustSvg } from "../../shared/avatar-bust";
import { COPY, litDuringCopy } from "../../shared/copy";
import { intentionById } from "../../shared/intentions";
import { lanternGlowStage } from "../../shared/lanterns";
import { LANTERN_EMBER_FADE_MS } from "../../shared/constants";
import type { StationLantern } from "../../shared/types";

export interface LanternInspectOptions {
  /** The secondary link opens the full Station Lantern Board. */
  onOpenBoard(): void;
  /** A quiet once-per-lantern answer: shimmer only, never a new Ameen Window. */
  onSayAmeen(lantern: StationLantern): void;
  hasGivenAmeen(lanternId: string): boolean;
  onOpenChange?(open: boolean): void;
}

export interface LanternInspect {
  open(lantern: StationLantern): void;
  close(): void;
  isOpen(): boolean;
  /** Reflect an answered lantern on the open card. */
  markGiven(lanternId: string): void;
  /** A soft shimmer when someone else re-kindles the inspected lantern. */
  pulseRekindle(lanternId: string): void;
  destroy(): void;
}

const GLOW_COPY = {
  radiant: COPY.glowRadiant,
  warm: COPY.glowWarm,
  ember: COPY.glowEmber,
  unlit: COPY.glowUnlit,
} as const;

/**
 * The compact inspect card for a wall lantern or a Station Lantern Board row
 * (Spec #22 §2 / §5). It shows a nameless headwear + palette bust, the
 * intention, the calm prayer-window label ("Lit during Iftar Glow") and a
 * once-per-lantern Say Ameen that only sends a quiet re-kindling shimmer.
 */
export function createLanternInspect(
  container: HTMLElement,
  options: LanternInspectOptions,
): LanternInspect {
  let current: StationLantern | null = null;

  const card = document.createElement("aside");
  card.className = "lantern-inspect";
  card.dataset.testid = "lantern-inspect";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", COPY.lightLanternTitle);
  card.hidden = true;

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "lantern-inspect__close";
  closeButton.dataset.testid = "lantern-inspect-close";
  closeButton.setAttribute("aria-label", "Close lantern");
  closeButton.textContent = "×";

  const header = document.createElement("div");
  header.className = "lantern-inspect__header";

  const bust = document.createElement("span");
  bust.className = "lantern-inspect__bust";
  bust.dataset.testid = "lantern-inspect-bust";

  const meta = document.createElement("div");
  meta.className = "lantern-inspect__meta";

  const intention = document.createElement("span");
  intention.className = "lantern-inspect__intention";
  intention.dataset.testid = "lantern-inspect-intention";

  const windowLabel = document.createElement("span");
  windowLabel.className = "lantern-inspect__window";
  windowLabel.dataset.testid = "lantern-inspect-window";

  meta.appendChild(intention);
  meta.appendChild(windowLabel);
  header.appendChild(bust);
  header.appendChild(meta);
  header.appendChild(closeButton);

  const actions = document.createElement("div");
  actions.className = "lantern-inspect__actions";

  const glow = document.createElement("span");
  glow.className = "lantern-inspect__glow";
  glow.dataset.testid = "lantern-inspect-glow";

  const boardLink = document.createElement("button");
  boardLink.type = "button";
  boardLink.className = "lantern-inspect__board";
  boardLink.dataset.testid = "lantern-inspect-board-link";
  boardLink.textContent = COPY.boardLink;
  boardLink.addEventListener("click", (event) => {
    event.stopPropagation();
    close();
    options.onOpenBoard();
  });

  const ameen = document.createElement("button");
  ameen.type = "button";
  ameen.className = "lantern-inspect__ameen";
  ameen.dataset.testid = "lantern-inspect-say-ameen";

  const applyGivenState = (lanternId: string): void => {
    const given = options.hasGivenAmeen(lanternId);
    ameen.textContent = given ? COPY.intentionHeld : COPY.sayAmeen;
    ameen.setAttribute("aria-disabled", String(given));
    ameen.disabled = given;
  };

  ameen.addEventListener("click", (event) => {
    event.stopPropagation();
    const lantern = current;
    if (!lantern || options.hasGivenAmeen(lantern.id)) return;
    options.onSayAmeen(lantern);
    applyGivenState(lantern.id);
    card.classList.add("is-rekindled");
    window.setTimeout(() => card.classList.remove("is-rekindled"), 900);
  });

  actions.appendChild(glow);
  actions.appendChild(boardLink);
  actions.appendChild(ameen);
  card.appendChild(header);
  card.appendChild(actions);
  container.appendChild(card);

  const close = (): void => {
    if (card.hidden) return;
    card.hidden = true;
    current = null;
    document.body.classList.remove("inspect-open");
    document.body.dataset.inspectOpen = "false";
    options.onOpenChange?.(false);
  };

  const open = (lantern: StationLantern): void => {
    current = lantern;
    const metaInfo = intentionById(lantern.intentionId);
    bust.innerHTML = avatarBustSvg(lantern.avatarStyle);
    intention.innerHTML = `<svg class="lantern-inspect__icon" viewBox="0 0 24 24" fill="none" stroke="${metaInfo.tint}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${metaInfo.icon}</svg><span>${metaInfo.label}</span>`;
    windowLabel.textContent = litDuringCopy(lantern.prayerWindow);
    glow.textContent = GLOW_COPY[lanternGlowStage(lantern.litAt, Date.now(), LANTERN_EMBER_FADE_MS)];
    glow.dataset.glowStage = lanternGlowStage(lantern.litAt, Date.now(), LANTERN_EMBER_FADE_MS);
    applyGivenState(lantern.id);
    card.dataset.lanternId = lantern.id;
    card.dataset.intentionId = lantern.intentionId;
    card.hidden = false;
    document.body.classList.add("inspect-open");
    document.body.dataset.inspectOpen = "true";
    document.body.dataset.inspectLanternId = lantern.id;
    options.onOpenChange?.(true);
    ameen.focus({ preventScroll: true });
  };

  closeButton.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (!card.hidden && event.key === "Escape") close();
  });

  document.body.dataset.inspectOpen = "false";
  return {
    open,
    close,
    isOpen() {
      return !card.hidden;
    },
    markGiven(lanternId) {
      if (current?.id === lanternId) applyGivenState(lanternId);
    },
    pulseRekindle(lanternId) {
      if (card.hidden || current?.id !== lanternId) return;
      card.classList.remove("is-rekindled");
      void card.offsetWidth;
      card.classList.add("is-rekindled");
      window.setTimeout(() => card.classList.remove("is-rekindled"), 900);
    },
    destroy() {
      card.remove();
      document.body.classList.remove("inspect-open");
      document.body.dataset.inspectOpen = "false";
    },
  };
}
