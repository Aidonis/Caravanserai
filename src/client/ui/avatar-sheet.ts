import { AVATAR_STATE_LIST } from "../../shared/avatar";
import { AVATAR_PALETTES } from "../../shared/constants";
import { COPY } from "../../shared/copy";
import type { AvatarState, AvatarStyle } from "../../shared/types";

export interface AvatarSheetOptions {
  style: AvatarStyle;
  state: AvatarState;
  quietMode: boolean;
  onStateChange(state: AvatarState): void;
  onStyleChange(style: AvatarStyle): void;
  onQuietChange(quietMode: boolean): void;
  onOpenChange?(open: boolean): void;
}

export interface AvatarSheet {
  open(): void;
  close(): void;
  isOpen(): boolean;
  setState(state: AvatarState): void;
  setStyle(style: AvatarStyle): void;
  setQuiet(quietMode: boolean): void;
  destroy(): void;
}

const HEADWEAR_LABELS = ["Bare", "Cap", "Turban", "Hood", "Wrap", "Kufi", "Circlet"] as const;
const GARMENT_LABELS = ["Robe", "Cloak", "Tunic", "Mantle"] as const;
const SCARF_LABELS = ["No Scarf", "Band", "Sash", "Drape"] as const;
const PALETTE_LABELS = ["Ember", "Dusk", "Cedar", "Indigo", "Plum", "Sage", "Rose", "Slate"] as const;

type StyleFacet = keyof AvatarStyle;

const FACETS: ReadonlyArray<{
  key: StyleFacet;
  label: string;
  prefix: string;
  names: readonly string[];
}> = [
  { key: "headwearId", label: "Headwear", prefix: "headwear", names: HEADWEAR_LABELS },
  { key: "garmentId", label: "Garment", prefix: "garment", names: GARMENT_LABELS },
  { key: "scarfId", label: "Scarf", prefix: "scarf", names: SCARF_LABELS },
  { key: "paletteId", label: "Palette", prefix: "palette", names: PALETTE_LABELS },
];

function button(label: string, testid: string): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "state-card";
  element.dataset.testid = testid;
  element.setAttribute("aria-label", label);
  return element;
}

/**
 * The Avatar State bottom sheet: six 1-tap states plus the 7 x 4 x 4 x 8
 * silhouette picker and the secondary Quiet Mode switch. Every selection fires
 * immediately with no confirmation step, no cooldown and no closing modal.
 */
export function createAvatarSheet(container: HTMLElement, options: AvatarSheetOptions): AvatarSheet {
  let currentState = options.state;
  let currentStyle: AvatarStyle = { ...options.style };
  let currentQuiet = options.quietMode;
  let open = false;
  let restoreFocus: HTMLElement | null = null;

  const layer = document.createElement("div");
  layer.className = "sheet-layer";
  layer.hidden = true;

  const backdrop = document.createElement("div");
  backdrop.className = "sheet-backdrop";
  backdrop.dataset.testid = "avatar-sheet-backdrop";
  backdrop.setAttribute("aria-hidden", "true");

  const sheet = document.createElement("section");
  sheet.className = "avatar-sheet";
  sheet.dataset.testid = "avatar-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-labelledby", "avatar-sheet-title");

  const handle = document.createElement("div");
  handle.className = "sheet-handle";
  handle.setAttribute("aria-hidden", "true");

  const header = document.createElement("div");
  header.className = "sheet-header";

  const titleWrap = document.createElement("div");
  titleWrap.className = "sheet-title-wrap";
  const title = document.createElement("h2");
  title.id = "avatar-sheet-title";
  title.textContent = COPY.avatarState;
  const subtitle = document.createElement("p");
  subtitle.textContent = "A cozy in-world activity in your Majlis";
  titleWrap.appendChild(title);
  titleWrap.appendChild(subtitle);

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "sheet-close";
  closeButton.dataset.testid = "avatar-sheet-close";
  closeButton.setAttribute("aria-label", "Close Avatar State");
  closeButton.textContent = "✕";

  header.appendChild(titleWrap);
  header.appendChild(closeButton);

  const stateGrid = document.createElement("div");
  stateGrid.className = "state-grid";
  stateGrid.setAttribute("role", "group");
  stateGrid.setAttribute("aria-label", "Avatar States");

  const stateButtons = new Map<AvatarState, HTMLButtonElement>();
  for (const meta of AVATAR_STATE_LIST) {
    const card = button(`${meta.label}: ${meta.copy}`, `avatar-state-${meta.id}`);
    const glyph = document.createElement("span");
    glyph.className = "state-card__glyph";
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = meta.glyph;
    const label = document.createElement("span");
    label.className = "state-card__label";
    label.textContent = meta.label;
    const copy = document.createElement("span");
    copy.className = "state-card__copy";
    copy.textContent = meta.copy;
    card.appendChild(glyph);
    card.appendChild(label);
    card.appendChild(copy);
    card.addEventListener("click", () => {
      applyState(meta.id);
    });
    stateButtons.set(meta.id, card);
    stateGrid.appendChild(card);
  }

  const customize = document.createElement("div");
  customize.className = "customize";
  const customizeTitle = document.createElement("div");
  customizeTitle.className = "customize__title";
  customizeTitle.textContent = COPY.customizeSilhouette;
  customize.appendChild(customizeTitle);

  const chipRows = new Map<StyleFacet, HTMLElement>();
  for (const facet of FACETS) {
    const row = document.createElement("div");
    row.className = "customize__row";
    const label = document.createElement("div");
    label.className = "customize__label";
    label.textContent = facet.label;
    const chips = document.createElement("div");
    chips.className = "customize__chips";
    chips.dataset.testid = `avatar-${facet.prefix}-chips`;
    row.appendChild(label);
    row.appendChild(chips);
    customize.appendChild(row);
    chipRows.set(facet.key, chips);
  }

  const quietRow = document.createElement("div");
  quietRow.className = "quiet-row";
  const quietCopy = document.createElement("div");
  quietCopy.className = "quiet-row__copy";
  const quietTitle = document.createElement("span");
  quietTitle.className = "quiet-row__title";
  quietTitle.textContent = COPY.quietMode;
  const quietHint = document.createElement("span");
  quietHint.className = "quiet-row__hint";
  quietHint.textContent = "Moonlit halo, gentle silence, held hospitality";
  quietCopy.appendChild(quietTitle);
  quietCopy.appendChild(quietHint);

  const quietToggle = document.createElement("button");
  quietToggle.type = "button";
  quietToggle.className = "quiet-toggle";
  quietToggle.dataset.testid = "sheet-quiet-toggle";
  quietToggle.addEventListener("click", () => {
    currentQuiet = !currentQuiet;
    renderQuiet();
    options.onQuietChange(currentQuiet);
  });
  quietRow.appendChild(quietCopy);
  quietRow.appendChild(quietToggle);

  sheet.appendChild(handle);
  sheet.appendChild(header);
  sheet.appendChild(stateGrid);
  sheet.appendChild(customize);
  sheet.appendChild(quietRow);
  layer.appendChild(backdrop);
  layer.appendChild(sheet);
  container.appendChild(layer);

  function renderState(): void {
    for (const [state, element] of stateButtons) {
      const active = state === currentState;
      element.classList.toggle("is-active", active);
      element.setAttribute("aria-pressed", String(active));
    }
  }

  function renderChips(): void {
    for (const facet of FACETS) {
      const chips = chipRows.get(facet.key);
      if (!chips) continue;
      chips.replaceChildren();
      for (let index = 0; index < facet.names.length; index++) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "cust-chip";
        chip.dataset.testid = `avatar-${facet.prefix}-${index}`;
        const active = currentStyle[facet.key] === index;
        chip.classList.toggle("is-active", active);
        chip.setAttribute("aria-pressed", String(active));
        chip.setAttribute("aria-label", facet.names[index]);

        if (facet.key === "paletteId") {
          const swatch = document.createElement("span");
          swatch.className = "cust-chip__swatch";
          const palette = AVATAR_PALETTES[index] ?? AVATAR_PALETTES[0];
          swatch.style.background = palette.trim;
          chip.appendChild(swatch);
          const name = document.createElement("span");
          name.textContent = facet.names[index];
          chip.appendChild(name);
        } else {
          chip.textContent = facet.names[index];
        }

        chip.addEventListener("click", () => {
          applyStyle(facet.key, index);
        });
        chips.appendChild(chip);
      }
    }
  }

  function renderQuiet(): void {
    quietToggle.setAttribute("aria-pressed", String(currentQuiet));
    quietToggle.classList.toggle("is-active", currentQuiet);
    quietToggle.textContent = currentQuiet ? "Quiet On" : "Quiet Off";
  }

  function applyState(next: AvatarState): void {
    if (currentState === next) {
      renderState();
      return;
    }
    currentState = next;
    renderState();
    options.onStateChange(next);
  }

  function applyStyle(facet: StyleFacet, index: number): void {
    if (currentStyle[facet] === index) {
      renderChips();
      return;
    }
    currentStyle = {
      ...currentStyle,
      [facet]: index,
    } as AvatarStyle;
    renderChips();
    options.onStyleChange({ ...currentStyle });
  }

  function openSheet(): void {
    if (open) return;
    open = true;
    restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    layer.hidden = false;
    sheet.classList.add("is-open");
    closeButton.focus({ preventScroll: true });
    options.onOpenChange?.(true);
  }

  function closeSheet(): void {
    if (!open) return;
    open = false;
    sheet.classList.remove("is-open");
    layer.hidden = true;
    restoreFocus?.focus({ preventScroll: true });
    restoreFocus = null;
    options.onOpenChange?.(false);
  }

  backdrop.addEventListener("click", closeSheet);
  closeButton.addEventListener("click", closeSheet);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && open) closeSheet();
  };
  document.addEventListener("keydown", onKeyDown);

  renderState();
  renderChips();
  renderQuiet();

  return {
    open: openSheet,
    close: closeSheet,
    isOpen() {
      return open;
    },
    setState(state) {
      currentState = state;
      renderState();
    },
    setStyle(style) {
      currentStyle = { ...style };
      renderChips();
    },
    setQuiet(quietMode) {
      currentQuiet = quietMode;
      renderQuiet();
    },
    destroy() {
      document.removeEventListener("keydown", onKeyDown);
      layer.remove();
    },
  };
}

