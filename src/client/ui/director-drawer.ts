import { DIRECTOR_COPY } from "../../shared/copy";

export type DirectorHopTarget = "station" | "on_the_road" | "campsite";

export interface DirectorDrawerOptions {
  /** Open a live collective pause in whichever room is active. */
  onAmeen(): void;
  /** One warmth ripple plus the gentle ceramic triad. */
  onPassTea(): void;
  /** Refill / warm the Welcome Kettle and surface its pill and steam. */
  onRefillKettle(): void;
  /** Hop straight to Station, On the Road or Campsite. */
  onHop(target: DirectorHopTarget): void;
  onOpenChange?(open: boolean): void;
}

export interface DirectorDrawer {
  /** Hide UI folds the Director away with every other overlay. */
  setHidden(hidden: boolean): void;
  isOpen(): boolean;
  destroy(): void;
}

const PANEL_ID = "director-drawer";

function cueButton(testid: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "director-drawer__cue";
  button.dataset.testid = testid;
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

/**
 * The hidden ?demo=1 Director Drawer (Spec #22 §10, ticket #41).
 *
 * It is only constructed when the URL asked for ?demo=1, so an ordinary visit
 * has no DOM leak and no visible trigger. The collapsible corner panel sits
 * clear of the top HUD, dock and Ameen Window, and every cue is a plain button
 * with keyboard focus and Escape-to-close.
 */
export function createDirectorDrawer(
  container: HTMLElement,
  options: DirectorDrawerOptions,
): DirectorDrawer {
  let open = false;
  let hidden = false;
  let restoreFocus: HTMLElement | null = null;

  const root = document.createElement("div");
  root.className = "director-drawer-root";
  root.dataset.testid = "director-drawer-root";

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "director-drawer__trigger";
  trigger.dataset.testid = "director-drawer-trigger";
  trigger.textContent = DIRECTOR_COPY.trigger;
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-controls", PANEL_ID);
  trigger.setAttribute("aria-label", DIRECTOR_COPY.openLabel);

  const panel = document.createElement("section");
  panel.id = PANEL_ID;
  panel.className = "director-drawer";
  panel.dataset.testid = "director-drawer";
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", DIRECTOR_COPY.title);
  panel.hidden = true;

  const header = document.createElement("div");
  header.className = "director-drawer__header";
  const title = document.createElement("span");
  title.className = "director-drawer__title";
  title.textContent = DIRECTOR_COPY.title;
  const hint = document.createElement("span");
  hint.className = "director-drawer__hint";
  hint.textContent = DIRECTOR_COPY.hint;
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "director-drawer__close";
  closeButton.dataset.testid = "director-drawer-close";
  closeButton.setAttribute("aria-label", DIRECTOR_COPY.closeLabel);
  closeButton.textContent = "\u2715";
  header.appendChild(title);
  header.appendChild(closeButton);

  const cues = document.createElement("div");
  cues.className = "director-drawer__cues";
  cues.appendChild(cueButton("director-ameen", DIRECTOR_COPY.ameen, options.onAmeen));
  cues.appendChild(cueButton("director-tea", DIRECTOR_COPY.tea, options.onPassTea));
  cues.appendChild(cueButton("director-kettle", DIRECTOR_COPY.kettle, options.onRefillKettle));

  const hopsLabel = document.createElement("span");
  hopsLabel.className = "director-drawer__label";
  hopsLabel.textContent = DIRECTOR_COPY.hopsLabel;

  const hops = document.createElement("div");
  hops.className = "director-drawer__hops";
  hops.appendChild(
    cueButton("director-hop-station", DIRECTOR_COPY.station, () => options.onHop("station")),
  );
  hops.appendChild(
    cueButton("director-hop-road", DIRECTOR_COPY.road, () => options.onHop("on_the_road")),
  );
  hops.appendChild(
    cueButton("director-hop-campsite", DIRECTOR_COPY.campsite, () => options.onHop("campsite")),
  );

  panel.appendChild(header);
  panel.appendChild(hint);
  panel.appendChild(cues);
  panel.appendChild(hopsLabel);
  panel.appendChild(hops);
  root.appendChild(trigger);
  root.appendChild(panel);
  container.appendChild(root);

  const syncChrome = (): void => {
    trigger.setAttribute("aria-expanded", open ? "true" : "false");
    trigger.setAttribute("aria-label", open ? DIRECTOR_COPY.closeLabel : DIRECTOR_COPY.openLabel);
    document.body.dataset.directorOpen = open ? "true" : "false";
  };

  const setOpen = (next: boolean, focusPanel: boolean): void => {
    if (next === open) return;
    open = next;
    panel.hidden = !open;
    root.classList.toggle("is-open", open);
    if (open) {
      restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (focusPanel) panel.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    } else {
      restoreFocus?.focus({ preventScroll: true });
      restoreFocus = null;
    }
    syncChrome();
    options.onOpenChange?.(open);
  };

  trigger.addEventListener("click", () => setOpen(!open, true));
  closeButton.addEventListener("click", () => setOpen(false, false));
  // Every cue folds the panel away after it fires, so the moment it triggered
  // stays unobstructed while recording or judging.
  panel.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest(".director-drawer__cue") !== null) setOpen(false, false);
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && open) setOpen(false, false);
  };
  // Clicking anywhere outside the panel dismisses it, so the open drawer never
  // blocks Campsite or Road fixtures during a recording session.
  const onPointerDown = (event: PointerEvent): void => {
    if (!open) return;
    if (event.target instanceof Node && root.contains(event.target)) return;
    setOpen(false, false);
  };
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("pointerdown", onPointerDown, true);

  syncChrome();

  return {
    setHidden(next) {
      // Close before hiding so focus restoration and onOpenChange still run.
      if (next && open) setOpen(false, false);
      hidden = next;
      root.hidden = hidden;
    },
    isOpen() {
      return open;
    },
    destroy() {
      if (open) setOpen(false, false);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
      root.remove();
    },
  };
}
