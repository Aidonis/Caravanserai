import { COPY } from "../../shared/copy";

export interface KettleSheetOptions {
  /** A calm preview pour; #39 wires the full away-member hospitality flow. */
  onPour?(): void;
  onOpenChange?(open: boolean): void;
}

export interface KettleSheet {
  open(): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

/**
 * The calm Welcome Kettle preview. For #37 it deliberately stays a quiet,
 * present-tense status card that the diegetic kettle fixture (the Campsite
 * tripod or the road travel kettle) and the Kettle dock action can open; #39
 * will replace its preview body with live away-member hosts.
 */
export function createKettleSheet(
  container: HTMLElement,
  options: KettleSheetOptions = {},
): KettleSheet {
  let open = false;
  let lastFocused: HTMLElement | null = null;

  const backdrop = document.createElement("div");
  backdrop.className = "kettle-backdrop";
  backdrop.dataset.testid = "kettle-backdrop";
  backdrop.hidden = true;

  const sheet = document.createElement("section");
  sheet.className = "sheet kettle-sheet";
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
  status.textContent = COPY.kettleWarm;

  const pour = document.createElement("button");
  pour.type = "button";
  pour.className = "kettle-pour";
  pour.dataset.testid = "kettle-pour";
  pour.textContent = COPY.pourCup;
  pour.addEventListener("click", (event) => {
    event.stopPropagation();
    // This sheet is the single writer of both kettle state attributes: a fresh
    // pour marks the cup, the next open quietly clears it again.
    document.body.dataset.kettlePoured = "true";
    close();
    options.onPour?.();
  });

  sheet.appendChild(header);
  sheet.appendChild(status);
  sheet.appendChild(pour);
  container.appendChild(backdrop);
  container.appendChild(sheet);

  const close = (): void => {
    if (!open) return;
    open = false;
    backdrop.hidden = true;
    sheet.hidden = true;
    document.body.dataset.kettleOpen = "false";
    options.onOpenChange?.(false);
    const restore = lastFocused;
    lastFocused = null;
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  };

  const openSheet = (): void => {
    if (open) return;
    open = true;
    lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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

  return {
    open: openSheet,
    close,
    isOpen() {
      return open;
    },
    destroy() {
      document.removeEventListener("keydown", onKeydown);
      close();
      backdrop.remove();
      sheet.remove();
    },
  };
}
