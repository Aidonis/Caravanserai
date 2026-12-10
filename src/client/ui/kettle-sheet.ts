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
 * present-tense status card that the diegetic tripod and Kettle dock action
 * can open; #39 will replace its preview body with live away-member hosts.
 */
export function createKettleSheet(
  container: HTMLElement,
  options: KettleSheetOptions = {},
): KettleSheet {
  let open = false;

  const backdrop = document.createElement("div");
  backdrop.className = "kettle-backdrop";
  backdrop.dataset.testid = "kettle-backdrop";
  backdrop.hidden = true;

  const sheet = document.createElement("section");
  sheet.className = "sheet kettle-sheet";
  sheet.dataset.testid = "kettle-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "false");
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
    document.body.classList.remove("kettle-open");
    document.body.dataset.kettleOpen = "false";
    options.onOpenChange?.(false);
  };

  const openSheet = (): void => {
    if (open) return;
    open = true;
    backdrop.hidden = false;
    sheet.hidden = false;
    document.body.classList.add("kettle-open");
    document.body.dataset.kettleOpen = "true";
    options.onOpenChange?.(true);
    closeButton.focus({ preventScroll: true });
  };

  closeButton.addEventListener("click", close);
  backdrop.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (open && event.key === "Escape") close();
  });

  document.body.dataset.kettleOpen = "false";
  return {
    open: openSheet,
    close,
    isOpen() {
      return open;
    },
    destroy() {
      close();
      backdrop.remove();
      sheet.remove();
    },
  };
}
