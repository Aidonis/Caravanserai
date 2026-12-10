/**
 * Zero-guilt copy (Spec #22 §8): present-tense hospitality, no absence, no
 * elapsed time, and no numeric counters anywhere rendered.
 */
export const COPY = {
  placeCourtyard: "Courtyard",
  placeStation: "Station",
  stationMode: "Station",
  caravanMode: "Caravan",
  quietMode: "Quiet Mode",
  avatarState: "Avatar State",
  customizeSilhouette: "Customize Silhouette",
  hideUi: "Hide UI",
  showUi: "Show UI",
  hideUiHint: "Let the Courtyard fill the screen",
  showUiHint: "Bring the gentle controls back",
  courtyardPresence: "Quiet company gathers",
  passTea: "Pass Tea",
  hospitality: "Hospitality",
  teaShared: "Tea is shared",
  lanternGlow: "A lantern glows softly",
  lightLantern: "Light",
  lightLanternTitle: "Dua Lantern",
  wheelHint: "Tap an intention to light",
  wheelHoldHint: "Hold to read",
  lanternCooldown: "Your lantern is already glowing on the wall",
  lanternWallWarming: "The lantern wall is still warming",
  fountainWhisper: "The fountain whispers",
  modeSwitchLabel: "Where to be",
} as const;

/**
 * Account copy is deliberately separate from COPY: the Display Name prompt
 * names its own 1–20 character bounds (a form constraint, not a game counter).
 */
export const AUTH_COPY = {
  authTitle: "Account",
  authSubtitle: "Private warmth, public anonymity",
  authEmailLabel: "Email",
  authEmailPlaceholder: "you@example.com",
  authEmailHint: "We will send a six-digit code to this address.",
  authSendCode: "Send code",
  authCodeLabel: "Six-digit code",
  authCodeHint: "Enter the code from your email.",
  authVerifyCode: "Verify code",
  authDemoPrefix: "Demo mode — your sign-in code is",
  authUseCode: "Use code",
  authChangeEmail: "Change email",
  authDisplayNameTitle: "Choose a Display Name",
  authDisplayNameHint: "Shown only inside your Caravan · 1–20 characters",
  authDisplayNamePlaceholder: "Display Name",
  authDisplayNameSave: "Save name",
  authDisplayNameLater: "Later",
  authSignedIn: "You are signed in on this device.",
  authAccountNameLabel: "Display Name",
  authNotChosen: "Not chosen yet",
  authEditName: "Edit name",
  authSignOut: "Sign out",
  authSignOutFailed: "Could not sign out right now. Try again.",
  authEmailMissing: "Enter your email first.",
  authEmailFailed: "That email could not be reached. Try again.",
  authCodeFailed: "That code has faded. Ask for a fresh one.",
  authCodeMissing: "Enter the six-digit code.",
  authNameMissing: "Choose a name between 1 and 20 characters.",
  authNameFailed: "That name could not be saved. Try again.",
} as const;
