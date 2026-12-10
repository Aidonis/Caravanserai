import { AUTH_COPY } from "../../shared/copy";
import type { AvatarStyle } from "../../shared/types";
import type { AuthClient, AuthUser } from "../state/auth-client";

export type AuthStep = "email" | "code" | "display-name" | "account";

export interface AuthSheetOptions {
  client: AuthClient;
  /** The visitor's local silhouette, copied on first sign-in. */
  getAvatarStyle(): AvatarStyle;
  onAuthChange?(user: AuthUser | null): void;
  onOpenChange?(open: boolean): void;
}

export interface AuthSheet {
  open(): void;
  close(): void;
  isOpen(): boolean;
  setAuth(user: AuthUser | null): void;
  destroy(): void;
}

function createInput(testid: string, type: string, autocomplete: string): HTMLInputElement {
  const input = document.createElement("input");
  input.className = "auth-input";
  input.type = type;
  input.setAttribute("autocomplete", autocomplete);
  input.dataset.testid = testid;
  return input;
}

function appendAll(parent: Element, ...children: Node[]): void {
  for (const child of children) parent.appendChild(child);
}

function createButton(testid: string, label: string, className = "auth-submit"): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.dataset.testid = testid;
  button.textContent = label;
  return button;
}

/**
 * The single passwordless account surface: email, six-digit code (with the
 * clearly labelled demo banner and one-tap fill), the one-time Display Name
 * prompt and sign-out. Anonymous visitors never see it until they ask for it.
 */
export function createAuthSheet(container: HTMLElement, options: AuthSheetOptions): AuthSheet {
  let user: AuthUser | null = null;
  let email = "";
  let open = false;
  let restoreFocus: HTMLElement | null = null;

  const layer = document.createElement("div");
  layer.className = "sheet-layer";
  layer.hidden = true;

  const backdrop = document.createElement("div");
  backdrop.className = "sheet-backdrop";
  backdrop.dataset.testid = "auth-backdrop";
  backdrop.setAttribute("aria-hidden", "true");

  const sheet = document.createElement("section");
  sheet.className = "avatar-sheet auth-sheet";
  sheet.dataset.testid = "auth-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-labelledby", "auth-sheet-title");

  const handle = document.createElement("div");
  handle.className = "sheet-handle";
  handle.setAttribute("aria-hidden", "true");

  const header = document.createElement("div");
  header.className = "sheet-header";
  const titleWrap = document.createElement("div");
  titleWrap.className = "sheet-title-wrap";
  const title = document.createElement("h2");
  title.id = "auth-sheet-title";
  title.textContent = AUTH_COPY.authTitle;
  const subtitle = document.createElement("p");
  subtitle.textContent = AUTH_COPY.authSubtitle;
  appendAll(titleWrap, title, subtitle);

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "sheet-close";
  closeButton.dataset.testid = "auth-close";
  closeButton.setAttribute("aria-label", "Close Account");
  closeButton.textContent = "✕";
  appendAll(header, titleWrap, closeButton);

  const body = document.createElement("div");
  body.className = "auth-body";

  // ---------- Email step ----------
  const emailStep = document.createElement("div");
  emailStep.className = "auth-step";
  emailStep.dataset.testid = "auth-step-email";

  const emailForm = document.createElement("form");
  emailForm.className = "auth-form";
  emailForm.noValidate = true;

  const emailLabel = document.createElement("label");
  emailLabel.className = "auth-label";
  emailLabel.textContent = AUTH_COPY.authEmailLabel;
  emailLabel.htmlFor = "auth-email";

  const emailInput = createInput("auth-email-input", "email", "email");
  emailInput.id = "auth-email";
  emailInput.placeholder = AUTH_COPY.authEmailPlaceholder;
  emailInput.inputMode = "email";
  emailLabel.appendChild(emailInput);

  const emailHint = document.createElement("p");
  emailHint.className = "auth-hint";
  emailHint.textContent = AUTH_COPY.authEmailHint;

  const emailError = document.createElement("p");
  emailError.className = "auth-error";
  emailError.dataset.testid = "auth-email-error";
  emailError.setAttribute("role", "alert");

  const emailSubmit = createButton("auth-email-submit", AUTH_COPY.authSendCode);
  emailSubmit.type = "submit";

  appendAll(emailForm, emailLabel, emailHint, emailError, emailSubmit);
  emailStep.appendChild(emailForm);

  // ---------- Code step ----------
  const codeStep = document.createElement("div");
  codeStep.className = "auth-step";
  codeStep.dataset.testid = "auth-step-code";

  const codeForm = document.createElement("form");
  codeForm.className = "auth-form";
  codeForm.noValidate = true;

  const demoBanner = document.createElement("div");
  demoBanner.className = "auth-demo";
  demoBanner.dataset.testid = "auth-demo-banner";
  demoBanner.hidden = true;

  const demoCopy = document.createElement("p");
  demoCopy.className = "auth-demo__copy";
  const demoPrefix = document.createElement("span");
  demoPrefix.textContent = `${AUTH_COPY.authDemoPrefix} `;
  const demoCode = document.createElement("strong");
  demoCode.className = "auth-demo__code";
  demoCode.dataset.testid = "auth-demo-code";
  appendAll(demoCopy, demoPrefix, demoCode);

  const demoFill = createButton("auth-demo-fill", AUTH_COPY.authUseCode, "auth-secondary auth-demo__fill");
  appendAll(demoBanner, demoCopy, demoFill);

  const codeLabel = document.createElement("label");
  codeLabel.className = "auth-label";
  codeLabel.textContent = AUTH_COPY.authCodeLabel;
  codeLabel.htmlFor = "auth-code";

  const codeInput = createInput("auth-code-input", "text", "one-time-code");
  codeInput.id = "auth-code";
  codeInput.inputMode = "numeric";
  codeInput.maxLength = 6;
  codeInput.pattern = "[0-9]*";
  codeInput.placeholder = "000000";
  codeLabel.appendChild(codeInput);

  const codeHint = document.createElement("p");
  codeHint.className = "auth-hint";
  codeHint.textContent = AUTH_COPY.authCodeHint;

  const codeError = document.createElement("p");
  codeError.className = "auth-error";
  codeError.dataset.testid = "auth-code-error";
  codeError.setAttribute("role", "alert");

  const verifyButton = createButton("auth-verify-submit", AUTH_COPY.authVerifyCode);
  verifyButton.type = "submit";

  const changeEmail = createButton("auth-change-email", AUTH_COPY.authChangeEmail, "auth-link");

  appendAll(codeForm, demoBanner, codeLabel, codeHint, codeError, verifyButton, changeEmail);
  codeStep.appendChild(codeForm);

  // ---------- Display Name step ----------
  const nameStep = document.createElement("div");
  nameStep.className = "auth-step";
  nameStep.dataset.testid = "auth-step-display-name";

  const nameHeading = document.createElement("h3");
  nameHeading.className = "auth-step__title";
  nameHeading.textContent = AUTH_COPY.authDisplayNameTitle;

  const nameForm = document.createElement("form");
  nameForm.className = "auth-form";
  nameForm.noValidate = true;

  const nameLabel = document.createElement("label");
  nameLabel.className = "auth-label";
  nameLabel.textContent = AUTH_COPY.authAccountNameLabel;
  nameLabel.htmlFor = "auth-display-name";

  const nameInput = createInput("auth-display-name-input", "text", "nickname");
  nameInput.id = "auth-display-name";
  nameInput.maxLength = 20;
  nameInput.placeholder = AUTH_COPY.authDisplayNamePlaceholder;
  nameLabel.appendChild(nameInput);

  const nameHint = document.createElement("p");
  nameHint.className = "auth-hint";
  nameHint.textContent = AUTH_COPY.authDisplayNameHint;

  const nameError = document.createElement("p");
  nameError.className = "auth-error";
  nameError.dataset.testid = "auth-display-name-error";
  nameError.setAttribute("role", "alert");

  const nameSave = createButton("auth-display-name-save", AUTH_COPY.authDisplayNameSave);
  nameSave.type = "submit";

  const nameLater = createButton("auth-display-name-later", AUTH_COPY.authDisplayNameLater, "auth-link");

  appendAll(nameForm, nameLabel, nameHint, nameError, nameSave, nameLater);
  appendAll(nameStep, nameHeading, nameForm);

  // ---------- Signed-in step ----------
  const accountStep = document.createElement("div");
  accountStep.className = "auth-step";
  accountStep.dataset.testid = "auth-step-account";

  const signedInCopy = document.createElement("p");
  signedInCopy.className = "auth-signed-in";
  signedInCopy.textContent = AUTH_COPY.authSignedIn;

  const accountRow = document.createElement("div");
  accountRow.className = "auth-account-row";
  const accountLabel = document.createElement("span");
  accountLabel.className = "auth-account-row__label";
  accountLabel.textContent = AUTH_COPY.authAccountNameLabel;
  const accountName = document.createElement("span");
  accountName.className = "auth-account-row__name";
  accountName.dataset.testid = "auth-account-name";
  accountName.textContent = AUTH_COPY.authNotChosen;
  appendAll(accountRow, accountLabel, accountName);

  const accountActions = document.createElement("div");
  accountActions.className = "auth-actions";
  const editName = createButton("auth-edit-name", AUTH_COPY.authEditName, "auth-secondary");
  const signOut = createButton("auth-sign-out", AUTH_COPY.authSignOut, "auth-secondary auth-secondary--quiet");
  appendAll(accountActions, editName, signOut);

  const accountError = document.createElement("p");
  accountError.className = "auth-error";
  accountError.dataset.testid = "auth-account-error";
  accountError.setAttribute("role", "alert");

  appendAll(accountStep, signedInCopy, accountRow, accountActions, accountError);

  appendAll(body, emailStep, codeStep, nameStep, accountStep);
  appendAll(sheet, handle, header, body);
  appendAll(layer, backdrop, sheet);
  container.appendChild(layer);

  const steps: Record<AuthStep, HTMLElement> = {
    email: emailStep,
    code: codeStep,
    "display-name": nameStep,
    account: accountStep,
  };

  function showStep(next: AuthStep): void {
    sheet.dataset.step = next;
    for (const [key, element] of Object.entries(steps)) {
      element.hidden = key !== next;
    }
  }

  function setBusy(button: HTMLButtonElement, busy: boolean): void {
    button.disabled = busy;
  }

  function renderAccount(): void {
    accountName.textContent = user?.displayName ?? AUTH_COPY.authNotChosen;
  }

  async function sendCode(): Promise<void> {
    const candidate = emailInput.value.trim();
    emailError.textContent = "";
    if (candidate.length === 0) {
      emailError.textContent = AUTH_COPY.authEmailMissing;
      emailInput.focus();
      return;
    }

    setBusy(emailSubmit, true);
    const result = await options.client.requestCode(candidate);
    setBusy(emailSubmit, false);

    if (!result.ok) {
      emailError.textContent = AUTH_COPY.authEmailFailed;
      return;
    }

    email = candidate;
    codeInput.value = "";
    codeError.textContent = "";
    demoCode.textContent = result.value.demoCode ?? "";
    demoBanner.hidden = result.value.demoCode === undefined;
    showStep("code");
    codeInput.focus();
  }

  async function verifyCode(): Promise<void> {
    const code = codeInput.value.trim();
    codeError.textContent = "";
    if (!/^\d{6}$/.test(code)) {
      codeError.textContent = AUTH_COPY.authCodeMissing;
      codeInput.focus();
      return;
    }

    setBusy(verifyButton, true);
    const result = await options.client.verifyCode(email, code, options.getAvatarStyle());
    setBusy(verifyButton, false);

    if (!result.ok) {
      codeError.textContent = AUTH_COPY.authCodeFailed;
      return;
    }

    user = result.value;
    renderAccount();
    options.onAuthChange?.(user);
    nameInput.value = user.displayName ?? "";
    showStep(user.displayName ? "account" : "display-name");
    if (!user.displayName) nameInput.focus();
  }

  async function saveDisplayName(): Promise<void> {
    const candidate = nameInput.value.trim();
    nameError.textContent = "";
    const length = [...candidate].length;
    if (length < 1 || length > 20) {
      nameError.textContent = AUTH_COPY.authNameMissing;
      nameInput.focus();
      return;
    }

    setBusy(nameSave, true);
    const result = await options.client.updateDisplayName(candidate);
    setBusy(nameSave, false);

    if (!result.ok) {
      nameError.textContent = AUTH_COPY.authNameFailed;
      return;
    }

    user = result.value;
    renderAccount();
    options.onAuthChange?.(user);
    showStep("account");
  }

  async function signOutUser(): Promise<void> {
    accountError.textContent = "";
    setBusy(signOut, true);
    const result = await options.client.signOut();
    setBusy(signOut, false);
    if (!result.ok) {
      accountError.textContent = AUTH_COPY.authSignOutFailed;
      return;
    }

    user = null;
    email = "";
    emailInput.value = "";
    codeInput.value = "";
    nameInput.value = "";
    demoBanner.hidden = true;
    renderAccount();
    options.onAuthChange?.(null);
    showStep("email");
    closeSheet();
  }

  emailForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void sendCode();
  });
  codeForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void verifyCode();
  });
  nameForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void saveDisplayName();
  });
  demoFill.addEventListener("click", () => {
    codeInput.value = demoCode.textContent ?? "";
    codeInput.focus();
  });
  changeEmail.addEventListener("click", () => {
    codeError.textContent = "";
    showStep("email");
    emailInput.focus();
  });
  nameLater.addEventListener("click", () => {
    nameError.textContent = "";
    showStep("account");
  });
  editName.addEventListener("click", () => {
    nameInput.value = user?.displayName ?? "";
    nameError.textContent = "";
    showStep("display-name");
    nameInput.focus();
  });
  signOut.addEventListener("click", () => {
    void signOutUser();
  });

  function openSheet(): void {
    if (open) return;
    open = true;
    restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    layer.hidden = false;
    sheet.classList.add("is-open");

    if (user) {
      renderAccount();
      nameInput.value = user.displayName ?? "";
      showStep(user.displayName ? "account" : "display-name");
    } else {
      showStep("email");
      emailInput.focus();
    }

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

  showStep("email");
  renderAccount();

  return {
    open: openSheet,
    close: closeSheet,
    isOpen() {
      return open;
    },
    setAuth(next) {
      user = next;
      renderAccount();
    },
    destroy() {
      document.removeEventListener("keydown", onKeyDown);
      layer.remove();
    },
  };
}
