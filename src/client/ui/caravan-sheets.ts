import { AVATAR_STATE_META } from "../../shared/avatar";
import { CARAVAN_BIOME_LIST, type BiomeId } from "../../shared/caravan-layout";
import { CARAVAN_NAME_MAX_LENGTH } from "../../shared/constants";
import { CARAVAN_COPY } from "../../shared/copy";
import type { CaravanSnapshot } from "../../shared/types";
import type {
  CaravanClient,
  CaravanResult,
  InvitePreview,
  JoinOutcome,
} from "../state/caravan-client";
import { qrSvg } from "../state/qr-svg";

export interface CaravanSheetsOptions {
  client: CaravanClient;
  isSignedIn(): boolean;
  getSelfUserId(): string | null;
  onCaravanEntered(caravan: CaravanSnapshot): void;
  /** A Keeper action changed the shared Caravan snapshot. */
  onCaravanUpdated(caravan: CaravanSnapshot): void;
  onEnterStation(): void;
  onStartOwn(): void;
  onOpenAuth(code: string): void;
  /** Launch the zero-auth, per-visitor Demo Caravan immediately. */
  onDemoCaravan(): void;
  /** A create/join tap from a signed-out visitor asks for a sign-in first. */
  onRequireSignIn?(): void;
  /** Local-only scenery choice, never persisted in the Caravan Durable Object. */
  getBiomeId?(): BiomeId;
  onBiomeChange?(biomeId: BiomeId): void;
  /** Fired on open/close transitions so shared sheet chrome stays in sync. */
  onOpenChange?(open: boolean): void;
}

export interface CaravanSheets {
  openStartOrJoin(): void;
  openInvite(caravan: CaravanSnapshot): void;
  openPreview(code: string): Promise<void>;
  /** Re-render the open drawer when a live Caravan snapshot arrives. */
  refresh(caravan: CaravanSnapshot): void;
  close(): void;
  isOpen(): boolean;
  setSignedIn(signedIn: boolean): void;
  destroy(): void;
}

type View =
  | { kind: "start" }
  | { kind: "invite"; caravan: CaravanSnapshot }
  | { kind: "preview"; code: string; preview: InvitePreview }
  | { kind: "switch"; code: string; currentCaravanName: string; targetCaravanName: string };

function appendAll(parent: Node, ...children: Node[]): void {
  for (const child of children) parent.appendChild(child);
}

function button(testid: string, label: string, className = "caravan-submit"): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.dataset.testid = testid;
  element.textContent = label;
  return element;
}

function field(testid: string, labelText: string, placeholder: string): {
  label: HTMLLabelElement;
  input: HTMLInputElement;
} {
  const label = document.createElement("label");
  label.className = "caravan-label";
  const caption = document.createElement("span");
  caption.textContent = labelText;
  const input = document.createElement("input");
  input.className = "caravan-input";
  input.dataset.testid = testid;
  input.placeholder = placeholder;
  input.autocomplete = "off";
  input.spellcheck = false;
  appendAll(label, caption, input);
  return { label, input };
}

/** Accept a bare code, /join/<code>, or a full invite URL. */
export function parseInviteInput(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  if (value.includes("://")) {
    try {
      const url = new URL(value);
      const segments = url.pathname.split("/").filter(Boolean);
      return segments[segments.length - 1] ?? "";
    } catch {
      return "";
    }
  }
  if (value.startsWith("/join/")) return value.slice("/join/".length).split("/")[0] ?? "";
  const segments = value.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? "";
}

/**
 * The private Caravan surfaces: Start/Join, the QR invite drawer, the
 * privacy-first /join preview, and the one-step switch confirmation. All copy
 * stays present-tense and counter-free.
 */
export function createCaravanSheets(
  container: HTMLElement,
  options: CaravanSheetsOptions,
): CaravanSheets {
  let open = false;
  let view: View | null = null;
  let signedIn = options.isSignedIn();
  let restoreFocus: HTMLElement | null = null;
  let focusInviteOnRender = false;

  const layer = document.createElement("div");
  layer.className = "sheet-layer";
  layer.hidden = true;

  const backdrop = document.createElement("div");
  backdrop.className = "sheet-backdrop";
  backdrop.dataset.testid = "caravan-backdrop";
  backdrop.setAttribute("aria-hidden", "true");

  const sheet = document.createElement("section");
  sheet.className = "avatar-sheet caravan-sheet";
  sheet.dataset.testid = "caravan-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-labelledby", "caravan-sheet-title");

  appendAll(layer, backdrop, sheet);
  container.appendChild(layer);

  const close = (): void => {
    if (!open) return;
    open = false;
    view = null;
    layer.hidden = true;
    sheet.classList.remove("is-open");
    restoreFocus?.focus({ preventScroll: true });
    restoreFocus = null;
    document.body.dataset.caravanSheet = "closed";
    options.onOpenChange?.(false);
  };

  const show = (): void => {
    if (!open) {
      open = true;
      restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      layer.hidden = false;
      sheet.classList.add("is-open");
      document.body.dataset.caravanSheet = "open";
      options.onOpenChange?.(true);
    }
    render();
  };

  function header(titleText: string): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "sheet-header";
    const titleWrap = document.createElement("div");
    titleWrap.className = "sheet-title-wrap";
    const title = document.createElement("h2");
    title.id = "caravan-sheet-title";
    title.textContent = titleText;
    titleWrap.appendChild(title);

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "sheet-close";
    closeButton.dataset.testid = "caravan-sheet-close";
    closeButton.setAttribute("aria-label", "Close Caravan");
    closeButton.textContent = "✕";
    closeButton.addEventListener("click", close);

    appendAll(wrapper, titleWrap, closeButton);
    return wrapper;
  }

  function hint(text: string): HTMLParagraphElement {
    const element = document.createElement("p");
    element.className = "caravan-hint";
    element.textContent = text;
    return element;
  }

  function errorLine(testid: string): HTMLParagraphElement {
    const element = document.createElement("p");
    element.className = "caravan-error";
    element.dataset.testid = testid;
    element.setAttribute("role", "alert");
    return element;
  }

  /**
   * The 1-Tap Demo Caravan sits alongside Create and Join. It needs no account,
   * closes the sheet and hands straight to the isolated local sandbox.
   */
  function demoEntry(hintText: string): HTMLElement {
    const section = document.createElement("section");
    section.className = "caravan-demo";
    const launch = button(
      "caravan-demo-start",
      CARAVAN_COPY.demoLaunch,
      "caravan-submit caravan-demo__launch",
    );
    launch.addEventListener("click", () => {
      close();
      options.onDemoCaravan();
    });
    appendAll(section, hint(hintText), launch);
    return section;
  }

  /** The local Scenery picker, shared by Start or Join and the invite drawer. */
  function sceneryPicker(): HTMLElement {
    const scenery = document.createElement("div");
    scenery.className = "caravan-scenery";
    const label = document.createElement("span");
    label.className = "caravan-scenery__label";
    label.textContent = CARAVAN_COPY.scenery;
    const choices = document.createElement("div");
    choices.className = "caravan-scenery__choices";
    const buttons: HTMLButtonElement[] = [];
    const currentBiome = options.getBiomeId?.() ?? "dunes";
    for (const biome of CARAVAN_BIOME_LIST) {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.className = "caravan-biome";
      choice.dataset.testid = `caravan-biome-${biome.id}`;
      choice.textContent = biome.name;
      choice.setAttribute("aria-pressed", String(biome.id === currentBiome));
      choice.classList.toggle("is-active", biome.id === currentBiome);
      choice.addEventListener("click", () => {
        options.onBiomeChange?.(biome.id);
        for (const button of buttons) {
          const active = button.dataset.testid === `caravan-biome-${biome.id}`;
          button.setAttribute("aria-pressed", String(active));
          button.classList.toggle("is-active", active);
        }
      });
      buttons.push(choice);
      choices.appendChild(choice);
    }
    appendAll(scenery, label, choices);
    return scenery;
  }

  /** A signed-out create/join asks for a sign-in before touching the network. */
  function requireSignIn(): boolean {
    if (signedIn) return false;
    close();
    options.onRequireSignIn?.();
    return true;
  }

  /** Route a join result into the one shared set of sheet views. */
  function applyJoinOutcome(
    outcome: JoinOutcome,
    code: string,
    fallbackCaravanName: string | null,
    onError: () => void,
  ): void {
    if (outcome.status === "joined") {
      close();
      options.onCaravanEntered(outcome.caravan);
      return;
    }
    if (outcome.status === "confirm_switch") {
      view = {
        kind: "switch",
        code,
        currentCaravanName: outcome.currentCaravanName,
        targetCaravanName: outcome.targetCaravanName,
      };
      render();
      return;
    }
    if (outcome.status === "full" || outcome.status === "expired") {
      view = {
        kind: "preview",
        code,
        preview: {
          caravanName: outcome.caravanName ?? fallbackCaravanName,
          status: outcome.status,
        },
      };
      render();
      return;
    }
    onError();
  }

  function renderStart(): void {
    const fragment = document.createDocumentFragment();
    fragment.appendChild(header(CARAVAN_COPY.startJoinTitle));
    fragment.appendChild(hint(CARAVAN_COPY.startJoinHint));
    fragment.appendChild(demoEntry(CARAVAN_COPY.demoHint));
    fragment.appendChild(sceneryPicker());

    const createForm = document.createElement("form");
    createForm.className = "caravan-form";
    createForm.noValidate = true;
    const create = field("caravan-create-name", CARAVAN_COPY.createLabel, CARAVAN_COPY.createPlaceholder);
    create.input.maxLength = CARAVAN_NAME_MAX_LENGTH;
    const createError = errorLine("caravan-create-error");
    const createSubmit = button("caravan-create-submit", CARAVAN_COPY.createAction);
    createSubmit.type = "submit";
    createSubmit.addEventListener("click", async () => {
      if (requireSignIn()) return;
      createError.textContent = "";
      const name = create.input.value.trim();
      if (!name) {
        createError.textContent = CARAVAN_COPY.nameMissing;
        create.input.focus();
        return;
      }
      createSubmit.disabled = true;
      const result = await options.client.create(name);
      createSubmit.disabled = false;
      if (!result.ok) {
        createError.textContent = CARAVAN_COPY.creatingFailed;
        return;
      }
      close();
      options.onCaravanEntered(result.value);
    });
    appendAll(createForm, create.label, createError, createSubmit);

    const joinForm = document.createElement("form");
    joinForm.className = "caravan-form";
    joinForm.noValidate = true;
    const join = field("caravan-join-code", CARAVAN_COPY.joinLabel, CARAVAN_COPY.joinPlaceholder);
    const joinError = errorLine("caravan-join-error");
    const joinSubmit = button("caravan-join-submit", CARAVAN_COPY.joinAction, "caravan-submit caravan-submit--quiet");
    joinSubmit.type = "submit";
    joinSubmit.addEventListener("click", async () => {
      if (requireSignIn()) return;
      joinError.textContent = "";
      const code = parseInviteInput(join.input.value);
      if (!code) {
        joinError.textContent = CARAVAN_COPY.codeMissing;
        join.input.focus();
        return;
      }
      joinSubmit.disabled = true;
      const outcome = await options.client.join(code);
      joinSubmit.disabled = false;
      applyJoinOutcome(outcome, code, null, () => {
        joinError.textContent = CARAVAN_COPY.joiningFailed;
      });
    });
    appendAll(joinForm, join.label, joinError, joinSubmit);

    appendAll(fragment, createForm, joinForm);
    sheet.replaceChildren(fragment);
    // A signed-out visitor's primary action is the 1-Tap Demo Caravan; only a
    // signed-in visitor is ready to type a Caravan name first.
    if (signedIn) {
      create.input.focus();
    } else {
      sheet
        .querySelector<HTMLButtonElement>('[data-testid="caravan-demo-start"]')
        ?.focus({ preventScroll: true });
    }
  }

  function applySnapshot(next: CaravanSnapshot): void {
    if (view?.kind === "invite") {
      view = { kind: "invite", caravan: next };
      render();
    }
    options.onCaravanUpdated(next);
  }

  /** One place for the Keeper action lifecycle: clear, busy, refresh or error. */
  async function runKeeperAction(
    submit: HTMLButtonElement,
    errorText: HTMLElement,
    failureCopy: string,
    action: () => Promise<CaravanResult<CaravanSnapshot>>,
  ): Promise<void> {
    errorText.textContent = "";
    submit.disabled = true;
    const result = await action();
    submit.disabled = false;
    if (!result.ok) {
      errorText.textContent = failureCopy;
      return;
    }
    applySnapshot(result.value);
  }

  function refresh(next: CaravanSnapshot): void {
    if (!open || view?.kind !== "invite") return;
    view = { kind: "invite", caravan: next };
    render();
  }

  /**
   * Keeper-only governance: rename, early invite rotation, one cancellable
   * handoff offer, and gentle removal with a default-checked rotate toggle.
   */
  function renderGovernance(caravan: CaravanSnapshot): HTMLElement {
    const selfUserId = options.getSelfUserId();
    const section = document.createElement("section");
    section.className = "caravan-governance";
    section.dataset.testid = "caravan-governance";

    const errorText = errorLine("caravan-governance-error");

    const title = document.createElement("h3");
    title.className = "caravan-governance__title";
    title.textContent = CARAVAN_COPY.governanceTitle;
    section.appendChild(title);

    const renameForm = document.createElement("form");
    renameForm.className = "caravan-form";
    renameForm.noValidate = true;
    const rename = field("caravan-rename-input", CARAVAN_COPY.renameLabel, caravan.name);
    rename.input.value = caravan.name;
    rename.input.maxLength = CARAVAN_NAME_MAX_LENGTH;
    const renameSubmit = button("caravan-rename-submit", CARAVAN_COPY.renameAction);
    renameSubmit.type = "submit";
    renameSubmit.addEventListener("click", async (event) => {
      event.preventDefault();
      const nextName = rename.input.value.trim();
      if (!nextName) {
        errorText.textContent = CARAVAN_COPY.nameMissing;
        rename.input.focus();
        return;
      }
      await runKeeperAction(renameSubmit, errorText, CARAVAN_COPY.renameFailed, () =>
        options.client.rename(nextName),
      );
    });
    appendAll(renameForm, rename.label, renameSubmit);
    section.appendChild(renameForm);
    section.appendChild(hint(CARAVAN_COPY.renameHint));

    const revoked = caravan.inviteCode.length === 0;
    const rotate = button(
      "caravan-rotate-invite",
      revoked ? CARAVAN_COPY.createInviteLink : CARAVAN_COPY.rotateInviteAction,
      "caravan-submit caravan-submit--quiet",
    );
    rotate.addEventListener("click", async () => {
      await runKeeperAction(rotate, errorText, CARAVAN_COPY.rotateInviteFailed, () =>
        options.client.rotateInvite(),
      );
    });
    const rotateRow = document.createElement("div");
    rotateRow.className = "caravan-actions";
    rotateRow.appendChild(rotate);
    if (!revoked) {
      const revoke = button(
        "caravan-revoke-invite",
        CARAVAN_COPY.revokeInviteAction,
        "caravan-submit caravan-submit--quiet",
      );
      revoke.addEventListener("click", async () => {
        await runKeeperAction(revoke, errorText, CARAVAN_COPY.revokeInviteFailed, () =>
          options.client.revokeInvite(),
        );
      });
      rotateRow.appendChild(revoke);
    }
    section.appendChild(rotateRow);
    section.appendChild(hint(revoked ? CARAVAN_COPY.createInviteHint : CARAVAN_COPY.rotateInviteHint));

    const membersTitle = document.createElement("h4");
    membersTitle.className = "caravan-governance__subtitle";
    membersTitle.textContent = CARAVAN_COPY.membersTitle;
    section.appendChild(membersTitle);

    const rotateWrapper = document.createElement("label");
    rotateWrapper.className = "caravan-checkbox";
    const rotateOnRemove = document.createElement("input");
    rotateOnRemove.type = "checkbox";
    rotateOnRemove.checked = true;
    rotateOnRemove.dataset.testid = "caravan-rotate-on-remove";
    const rotateText = document.createElement("span");
    rotateText.textContent = CARAVAN_COPY.rotateOnRemove;
    appendAll(rotateWrapper, rotateOnRemove, rotateText);
    section.appendChild(rotateWrapper);

    const memberList = document.createElement("div");
    memberList.className = "caravan-governance__members";
    memberList.dataset.testid = "caravan-governance-members";

    const pending = caravan.pendingKeeperHandoff;
    for (const member of caravan.members) {
      const row = document.createElement("div");
      row.className = "caravan-governance__member";
      row.dataset.testid = "caravan-governance-member";
      row.dataset.userId = member.userId;
      row.dataset.self = String(member.userId === selfUserId);

      const copy = document.createElement("div");
      copy.className = "caravan-governance__member-copy";
      const memberName = document.createElement("span");
      memberName.className = "caravan-governance__member-name";
      memberName.textContent = member.isKeeper ? `${member.displayName} · Keeper` : member.displayName;
      const state = document.createElement("span");
      state.className = "caravan-governance__member-state";
      state.textContent =
        member.userId === selfUserId
          ? "You"
          : AVATAR_STATE_META[member.avatarState].label;
      appendAll(copy, memberName, state);
      row.appendChild(copy);

      if (member.userId !== selfUserId) {
        const actions = document.createElement("div");
        actions.className = "caravan-governance__member-actions";

        if (pending?.targetUserId === member.userId) {
          const cancel = button(
            "caravan-cancel-handoff",
            CARAVAN_COPY.cancelOffer,
            "caravan-submit caravan-submit--quiet caravan-submit--small",
          );
          cancel.addEventListener("click", async () => {
            await runKeeperAction(cancel, errorText, CARAVAN_COPY.governanceFailed, () =>
              options.client.cancelHandoff(),
            );
          });
          actions.appendChild(cancel);
        } else {
          const offer = button(
            "caravan-offer-keeper",
            CARAVAN_COPY.offerKeeper,
            "caravan-submit caravan-submit--quiet caravan-submit--small",
          );
          offer.dataset.targetUserId = member.userId;
          offer.addEventListener("click", async () => {
            await runKeeperAction(offer, errorText, CARAVAN_COPY.governanceFailed, () =>
              options.client.offerHandoff(member.userId),
            );
          });
          actions.appendChild(offer);
        }

        const remove = button(
          "caravan-remove-member",
          CARAVAN_COPY.removeMember,
          "caravan-submit caravan-submit--quiet caravan-submit--small",
        );
        remove.dataset.targetUserId = member.userId;
        remove.addEventListener("click", async () => {
          await runKeeperAction(remove, errorText, CARAVAN_COPY.governanceFailed, () =>
            options.client.removeMember(member.userId, rotateOnRemove.checked),
          );
        });
        actions.appendChild(remove);
        row.appendChild(actions);
      }

      memberList.appendChild(row);
    }

    appendAll(section, memberList, errorText);
    return section;
  }

  function renderInvite(caravan: CaravanSnapshot): void {
    const fragment = document.createDocumentFragment();
    fragment.appendChild(header(CARAVAN_COPY.inviteTitle));
    fragment.appendChild(hint(CARAVAN_COPY.inviteHint));

    const name = document.createElement("p");
    name.className = "caravan-name";
    name.dataset.testid = "caravan-invite-name";
    name.textContent = caravan.name;
    fragment.appendChild(name);

    const revoked = caravan.inviteCode.length === 0;
    let linkInput: HTMLInputElement | null = null;

    if (revoked) {
      // Explicit revoke stays closed; the Keeper reopens it from governance.
      fragment.appendChild(hint(CARAVAN_COPY.inviteRevokedHint));
    } else {
      const link = `${window.location.origin}/join/${caravan.inviteCode}`;
      const linkRow = document.createElement("div");
      linkRow.className = "caravan-link-row";
      const input = document.createElement("input");
      input.className = "caravan-input caravan-input--link";
      input.dataset.testid = "caravan-invite-link";
      input.readOnly = true;
      input.value = link;
      const copy = button("caravan-invite-copy", CARAVAN_COPY.copyLink, "caravan-submit caravan-submit--quiet");
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(link);
          copy.textContent = CARAVAN_COPY.copiedLink;
        } catch {
          input.select();
          copy.textContent = CARAVAN_COPY.copiedLink;
        }
      });
      appendAll(linkRow, input, copy);

      const qr = document.createElement("div");
      qr.className = "caravan-qr";
      qr.dataset.testid = "caravan-invite-qr";
      qr.innerHTML = qrSvg(link, { size: 220, margin: 4 });

      const renew = hint(CARAVAN_COPY.inviteRenewNote);

      appendAll(fragment, linkRow, qr, renew);
      linkInput = input;
    }

    const selfUserId = options.getSelfUserId();
    if (selfUserId !== null && caravan.keeperUserId === selfUserId) {
      fragment.appendChild(renderGovernance(caravan));
    }

    fragment.appendChild(sceneryPicker());
    fragment.appendChild(demoEntry(CARAVAN_COPY.demoInviteHint));
    sheet.replaceChildren(fragment);
    if (focusInviteOnRender) {
      focusInviteOnRender = false;
      linkInput?.focus();
      linkInput?.select();
    }
  }

  function goToStationAndClose(): void {
    close();
    options.onEnterStation();
  }

  function startOwnAndClose(): void {
    close();
    options.onStartOwn();
  }

  function renderPreview(code: string, preview: InvitePreview): void {
    const fragment = document.createDocumentFragment();
    fragment.appendChild(header(CARAVAN_COPY.previewTitle));

    const name = document.createElement("p");
    name.className = "caravan-name";
    name.dataset.testid = "caravan-preview-name";
    name.textContent = preview.caravanName ?? "Caravan";
    fragment.appendChild(name);

    const availability = document.createElement("p");
    availability.className = "caravan-availability";
    availability.dataset.testid = "caravan-preview-status";
    availability.dataset.status = preview.status;
    availability.textContent =
      preview.status === "open"
        ? CARAVAN_COPY.previewOpen
        : preview.status === "full"
          ? CARAVAN_COPY.previewFull
          : CARAVAN_COPY.previewExpired;
    fragment.appendChild(availability);

    if (preview.status === "open") {
      const join = button(
        "caravan-preview-join",
        signedIn ? CARAVAN_COPY.joinThisCaravan : CARAVAN_COPY.signInToJoin,
      );
      join.addEventListener("click", async () => {
        if (!signedIn) {
          close();
          options.onOpenAuth(code);
          return;
        }
        join.disabled = true;
        const outcome = await options.client.join(code);
        join.disabled = false;
        applyJoinOutcome(outcome, code, preview.caravanName, () => {
          availability.textContent = CARAVAN_COPY.joiningFailed;
          availability.dataset.status = "error";
        });
      });
      fragment.appendChild(join);
    } else {
      fragment.appendChild(
        hint(preview.status === "full" ? CARAVAN_COPY.previewFullHint : CARAVAN_COPY.previewExpiredHint),
      );
    }

    if (preview.status !== "open") {
      const actions = document.createElement("div");
      actions.className = "caravan-actions";
      const station = button(
        "caravan-enter-station",
        CARAVAN_COPY.enterStation,
        "caravan-submit caravan-submit--quiet",
      );
      station.addEventListener("click", goToStationAndClose);
      const own = button("caravan-start-own", CARAVAN_COPY.startOwnCaravan);
      own.addEventListener("click", startOwnAndClose);
      appendAll(actions, station, own);
      fragment.appendChild(actions);
    }

    sheet.replaceChildren(fragment);
  }

  function renderSwitch(code: string, currentName: string, targetName: string): void {
    const fragment = document.createDocumentFragment();
    fragment.appendChild(header(CARAVAN_COPY.switchTitle));

    const copy = document.createElement("p");
    copy.className = "caravan-hint";
    copy.dataset.testid = "caravan-switch-copy";
    copy.textContent = `Leave ${currentName} and join ${targetName}?`;
    fragment.appendChild(copy);

    const actions = document.createElement("div");
    actions.className = "caravan-actions";
    const stay = button(
      "caravan-switch-stay",
      CARAVAN_COPY.switchStay,
      "caravan-submit caravan-submit--quiet",
    );
    stay.addEventListener("click", close);
    const confirm = button("caravan-switch-confirm", CARAVAN_COPY.switchConfirm);
    confirm.addEventListener("click", async () => {
      confirm.disabled = true;
      const outcome = await options.client.join(code, true);
      confirm.disabled = false;
      applyJoinOutcome(outcome, code, targetName, () => {
        copy.textContent = CARAVAN_COPY.joiningFailed;
      });
    });
    appendAll(actions, stay, confirm);
    fragment.appendChild(actions);
    sheet.replaceChildren(fragment);
    confirm.focus();
  }

  function render(): void {
    if (!view) return;
    if (view.kind === "start") renderStart();
    else if (view.kind === "invite") renderInvite(view.caravan);
    else if (view.kind === "preview") renderPreview(view.code, view.preview);
    else renderSwitch(view.code, view.currentCaravanName, view.targetCaravanName);
  }

  backdrop.addEventListener("click", close);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && open) close();
  };
  document.addEventListener("keydown", onKeyDown);

  return {
    openStartOrJoin() {
      view = { kind: "start" };
      show();
    },
    openInvite(caravan) {
      focusInviteOnRender = true;
      view = { kind: "invite", caravan };
      show();
    },
    async openPreview(code) {
      const result = await options.client.preview(code);
      view = {
        kind: "preview",
        code,
        preview: result.ok ? result.value : { caravanName: null, status: "expired" },
      };
      show();
    },
    refresh,
    close,
    isOpen() {
      return open;
    },
    setSignedIn(next) {
      signedIn = next;
      if (open && view?.kind === "preview") render();
    },
    destroy() {
      document.removeEventListener("keydown", onKeyDown);
      layer.remove();
    },
  };
}
