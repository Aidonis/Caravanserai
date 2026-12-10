import { COPY } from "../../shared/copy";
import {
  idleWelcomeKettleState,
  kettleTierCopy,
  warmHostsCopy,
  type WelcomeKettleState,
} from "../../shared/kettle";

/** Stable id so the Welcome Kettle pill can point aria-controls at the card. */
export const KETTLE_SHEET_ID = "kettle-sheet";

export interface KettleSheetOptions {
  /** Send pour_kettle and play the warm steam bloom. */
  onPour?(): void;
  onOpenChange?(open: boolean): void;
  /**
   * A visible, connected element to focus when the opener has gone away —
   * pouring from the pill hides it, so focus lands on the dock Kettle instead
   * of dropping onto <body>.
   */
  fallbackFocus?(): HTMLElement | null;
}

export interface KettleSheet {
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** Render this member's own coalesced warmth, or the calm idle waiting copy. */
  setKettle(state: WelcomeKettleState): void;
  destroy(): void;
}

/**
 * The zero-guilt Pour Card. It opens from the upper-middle pill, the Kettle dock
 * action or the in-world kettle fixture. It lists the coalesced recent hosts by
 * Display Name only — never a count or elapsed time — and closes without guilt
 * if the member simply wants to watch the fire.
 */
export function createKettleSheet(
  container: HTMLElement,
  options: KettleSheetOptions = {},
): KettleSheet {
  let open = false;
  let lastFocused: HTMLElement | null = null;
  let kettle: WelcomeKettleState = idleWelcomeKettleState();

  const backdrop = document.createElement("div");
  backdrop.className = "kettle-backdrop";
  backdrop.dataset.testid = "kettle-backdrop";
  backdrop.hidden = true;

  const sheet = document.createElement("section");
  sheet.className = "sheet kettle-sheet";
  sheet.id = KETTLE_SHEET_ID;
  sheet.dataset.testid = "kettle-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", COPY.kettleTitle);
  sheet.hidden = true;

  const header = document.createElement("div");
  header.className = "sheet__header";

  const titleWrap = document.createElement("div");
  titleWrap.className = "sheet-title-wrap";
  const title = document.createElement("h2");
  title.className = "sheet__title";
  title.textContent = COPY.kettleTitle;
  const hint = document.createElement("p");
  hint.className = "kettle-hint";
  hint.id = "kettle-hint";
  hint.textContent = COPY.kettleHint;
  titleWrap.appendChild(title);
  titleWrap.appendChild(hint);

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "sheet__close";
  closeButton.dataset.testid = "kettle-sheet-close";
  closeButton.setAttribute("aria-label", `Close ${COPY.kettleTitle}`);
  closeButton.textContent = "Close";

  header.appendChild(titleWrap);
  header.appendChild(closeButton);

  const status = document.createElement("p");
  status.className = "kettle-status";
  status.dataset.testid = "kettle-status";
  status.textContent = COPY.kettleIdle;

  const hosts = document.createElement("p");
  hosts.className = "kettle-hosts";
  hosts.dataset.testid = "kettle-hosts";
  hosts.hidden = true;

  const pour = document.createElement("button");
  pour.type = "button";
  pour.className = "kettle-pour";
  pour.dataset.testid = "kettle-pour";
  pour.textContent = COPY.pourCup;
  pour.setAttribute("aria-label", COPY.pourCup);
  pour.addEventListener("click", (event) => {
    event.stopPropagation();
    // This sheet is the single writer of both kettle state attributes: a fresh
    // pour marks the cup, the next open quietly clears it again.
    document.body.dataset.kettlePoured = "true";
    options.onPour?.();
    close();
  });

  sheet.appendChild(header);
  sheet.appendChild(status);
  sheet.appendChild(hosts);
  sheet.appendChild(pour);
  sheet.setAttribute("aria-describedby", hint.id);
  container.appendChild(backdrop);
  container.appendChild(sheet);

  const render = (): void => {
    status.textContent = kettleTierCopy(kettle.tier);
    const hostCopy = warmHostsCopy(kettle.senders.map((sender) => sender.displayName));
    hosts.textContent = hostCopy;
    hosts.hidden = hostCopy.length === 0;
  };

  const close = (): void => {
    if (!open) return;
    open = false;
    backdrop.hidden = true;
    sheet.hidden = true;
    document.body.dataset.kettleOpen = "false";
    options.onOpenChange?.(false);
    const restore = lastFocused;
    lastFocused = null;
    if (restore?.isConnected && !restore.hidden) {
      restore.focus({ preventScroll: true });
      return;
    }
    const fallback = options.fallbackFocus?.();
    if (fallback?.isConnected && !fallback.hidden) fallback.focus({ preventScroll: true });
  };

  const openSheet = (): void => {
    if (open) return;
    open = true;
    lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    render();
    backdrop.hidden = false;
    sheet.hidden = false;
    document.body.dataset.kettleOpen = "true";
    document.body.dataset.kettlePoured = "false";
    options.onOpenChange?.(true);
    closeButton.focus({ preventScroll: true });
  };

  const onKeydown = (event: KeyboardEvent): void => {
    if (open && event.key === "Escape") close();
  };

  closeButton.addEventListener("click", close);
  backdrop.addEventListener("click", close);
  document.addEventListener("keydown", onKeydown);

  document.body.dataset.kettleOpen = "false";
  document.body.dataset.kettlePoured = "false";
  render();

  return {
    open: openSheet,
    close,
    isOpen() {
      return open;
    },
    setKettle(next) {
      kettle = next;
      render();
    },
    destroy() {
      document.removeEventListener("keydown", onKeydown);
      close();
      backdrop.remove();
      sheet.remove();
    },
  };
}
