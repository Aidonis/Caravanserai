import { avatarBustSvg } from "../../shared/avatar-bust";
import { COPY, litDuringCopy } from "../../shared/copy";
import { intentionById } from "../../shared/intentions";
import { rollLanternBoard } from "../../shared/lanterns";
import type { StationLantern } from "../../shared/types";

export interface LanternBoardOptions {
  /** Opens the lower-middle intention wheel from inside the board. */
  onLightLantern(): void;
  /** A row opens the compact inspect card. */
  onInspect(lantern: StationLantern): void;
  /** A quiet once-per-lantern answer, never a new Ameen Window. */
  onSayAmeen(lantern: StationLantern): void;
  hasGivenAmeen(lanternId: string): boolean;
  onOpenChange?(open: boolean): void;
}

export interface LanternBoard {
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** Replace the synced rolling board rows. */
  setLanterns(lanterns: StationLantern[]): void;
  /** Reflect a lantern already answered, without re-rendering the list. */
  markGiven(lanternId: string): void;
  destroy(): void;
}

function intentionIcon(tint: string, icon: string): string {
  return `<svg class="board-row__icon" viewBox="0 0 24 24" fill="none" stroke="${tint}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>`;
}

/**
 * The compact, bottom-fitted Station Lantern Board (Spec #22 §2 / §8).
 *
 * It never fills the screen: the live Courtyard stays visible above it, and
 * the shared Ameen layout keeps any active Ameen Window stacked clear of its
 * top edge. Rows carry zero numeric counters, zero timestamps and no identity:
 * only a nameless bust, the intention, a calm prayer-window label and a quiet
 * Say Ameen action.
 */
export function createLanternBoard(
  container: HTMLElement,
  options: LanternBoardOptions,
): LanternBoard {
  let lanterns: StationLantern[] = [];
  let open = false;

  const backdrop = document.createElement("div");
  backdrop.className = "board-backdrop";
  backdrop.dataset.testid = "lantern-board-backdrop";
  backdrop.hidden = true;

  const sheet = document.createElement("section");
  sheet.className = "sheet lantern-board";
  sheet.dataset.testid = "lantern-board";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "false");
  sheet.setAttribute("aria-label", COPY.boardTitle);
  sheet.hidden = true;

  const header = document.createElement("div");
  header.className = "sheet__header";

  const titleWrap = document.createElement("div");
  titleWrap.className = "sheet-title-wrap";
  const title = document.createElement("h2");
  title.className = "sheet__title";
  title.textContent = COPY.boardTitle;
  const hint = document.createElement("p");
  hint.className = "board-hint";
  hint.textContent = COPY.boardHint;
  titleWrap.appendChild(title);
  titleWrap.appendChild(hint);

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "sheet__close";
  closeButton.dataset.testid = "lantern-board-close";
  closeButton.setAttribute("aria-label", `Close ${COPY.boardTitle}`);
  closeButton.textContent = "Close";

  header.appendChild(titleWrap);
  header.appendChild(closeButton);

  const light = document.createElement("button");
  light.type = "button";
  light.className = "board-light";
  light.dataset.testid = "lantern-board-light";
  light.textContent = COPY.boardLightCta;
  light.addEventListener("click", (event) => {
    event.stopPropagation();
    close();
    options.onLightLantern();
  });

  const list = document.createElement("div");
  list.className = "board-list";
  list.dataset.testid = "lantern-board-list";

  const empty = document.createElement("p");
  empty.className = "board-empty";
  empty.dataset.testid = "lantern-board-empty";
  empty.textContent = COPY.boardEmpty;

  sheet.appendChild(header);
  sheet.appendChild(light);
  sheet.appendChild(list);
  sheet.appendChild(empty);
  container.appendChild(backdrop);
  container.appendChild(sheet);

  const applyGivenState = (button: HTMLButtonElement, lanternId: string): void => {
    const given = options.hasGivenAmeen(lanternId);
    button.textContent = given ? COPY.intentionHeld : COPY.sayAmeen;
    button.disabled = given;
  };

  const buildRow = (lantern: StationLantern): HTMLElement => {
    const meta = intentionById(lantern.intentionId);
    const row = document.createElement("div");
    row.className = "board-row";
    row.dataset.testid = "lantern-board-row";
    row.dataset.lanternId = lantern.id;
    row.dataset.intentionId = lantern.intentionId;
    row.setAttribute("role", "button");
    row.setAttribute("tabindex", "0");
    row.setAttribute("aria-label", `${meta.label} · ${litDuringCopy(lantern.prayerWindow)}`);

    const bust = document.createElement("span");
    bust.className = "board-row__bust";
    bust.dataset.testid = "lantern-board-bust";
    bust.innerHTML = avatarBustSvg(lantern.avatarStyle);

    const copy = document.createElement("span");
    copy.className = "board-row__copy";

    const intention = document.createElement("span");
    intention.className = "board-row__intention";
    intention.innerHTML = `${intentionIcon(meta.tint, meta.icon)}<span>${meta.label}</span>`;

    const windowLabel = document.createElement("span");
    windowLabel.className = "board-row__window";
    windowLabel.textContent = litDuringCopy(lantern.prayerWindow);

    copy.appendChild(intention);
    copy.appendChild(windowLabel);

    const ameen = document.createElement("button");
    ameen.type = "button";
    ameen.className = "board-row__ameen";
    ameen.dataset.testid = "lantern-board-ameen";
    ameen.setAttribute("aria-label", `${COPY.sayAmeen} · ${meta.label}`);
    applyGivenState(ameen, lantern.id);

    const give = (event: Event): void => {
      event.stopPropagation();
      if (options.hasGivenAmeen(lantern.id)) return;
      options.onSayAmeen(lantern);
      applyGivenState(ameen, lantern.id);
      row.classList.add("is-rekindled");
      window.setTimeout(() => row.classList.remove("is-rekindled"), 900);
    };

    ameen.addEventListener("click", give);
    ameen.addEventListener("pointerdown", (event) => event.stopPropagation());

    row.appendChild(bust);
    row.appendChild(copy);
    row.appendChild(ameen);

    const inspect = (): void => options.onInspect(lantern);
    row.addEventListener("click", inspect);
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      inspect();
    });

    return row;
  };

  const render = (): void => {
    const rolled = rollLanternBoard(lanterns, Date.now());
    list.replaceChildren(...rolled.map(buildRow));
    empty.hidden = rolled.length > 0;
  };

  const close = (): void => {
    if (!open) return;
    open = false;
    backdrop.hidden = true;
    sheet.hidden = true;
    document.body.classList.remove("board-open");
    document.body.dataset.boardOpen = "false";
    options.onOpenChange?.(false);
  };

  const openBoard = (): void => {
    render();
    open = true;
    backdrop.hidden = false;
    sheet.hidden = false;
    document.body.classList.add("board-open");
    document.body.dataset.boardOpen = "true";
    document.body.dataset.boardRows = String(list.childElementCount);
    options.onOpenChange?.(true);
    closeButton.focus({ preventScroll: true });
  };

  closeButton.addEventListener("click", close);
  backdrop.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (open && event.key === "Escape") close();
  });

  document.body.dataset.boardOpen = "false";
  return {
    open: openBoard,
    close,
    isOpen() {
      return open;
    },
    setLanterns(next) {
      lanterns = next;
      document.body.dataset.boardCount = String(next.length);
      if (open) render();
    },
    markGiven(lanternId) {
      for (const row of list.querySelectorAll<HTMLElement>("[data-lantern-id]")) {
        if (row.dataset.lanternId !== lanternId) continue;
        const button = row.querySelector<HTMLButtonElement>("[data-testid='lantern-board-ameen']");
        if (button) applyGivenState(button, lanternId);
      }
    },
    destroy() {
      close();
      backdrop.remove();
      sheet.remove();
    },
  };
}
