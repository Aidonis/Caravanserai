/**
 * Zero-guilt copy (Spec #22 §8): present-tense hospitality, no absence, no
 * elapsed time, and no numeric counters anywhere rendered.
 */
export const COPY = {
  /** Stored fallback when a Display Name has not been chosen yet. */
  travellerFallback: "Traveller",
  placeCourtyard: "Courtyard",
  placeStation: "Station",
  stationMode: "Station",
  caravanMode: "Caravan",
  quietMode: "Quiet Mode",
  audioTitle: "Soundscape",
  audioHint: "Tune the world softly. Every choice rests on this device.",
  masterSound: "Master Sound",
  masterSoundOn: "On",
  masterSoundMuted: "Muted",
  sceneAmbience: "Scene Ambience",
  sceneAmbienceOn: "On",
  sceneAmbienceOff: "Off",
  socialResonance: "Social Resonance",
  resonanceChimes: "Chimes",
  resonanceHum: "Hum",
  resonanceBoth: "Both",
  resonanceOff: "Off",
  avatarState: "Avatar State",
  customizeSilhouette: "Customize Silhouette",
  hideUi: "Hide UI",
  showUi: "Show UI",
  settings: "Settings",
  atmosphereSettingsTitle: "Atmosphere & Settings",
  closeSettings: "Close Settings",
  atmospherePreviewActiveHint:
    "Preview holds while you move between scenes. Auto returns to your local time.",
  atmospherePreviewIdleHint:
    "Preview the prayer day and the Hijri moon, and tune the soundscape. Auto stays synced to your local time.",
  hideUiHint: "Let the Courtyard fill the screen",
  showUiHint: "Bring the gentle controls back",
  courtyardPresence: "Quiet company gathers",
  passTea: "Pass Tea",
  hospitality: "Hospitality",
  teaShared: "Tea is shared",
  lanternGlow: "A lantern glows softly",
  lightLantern: "Light",
  lightLanternTitle: "Dua Lantern",
  board: "Board",
  boardTitle: "Station Lantern Board",
  boardHint: "Anonymous lanterns resting across the Station",
  boardLightCta: "Light a Lantern",
  boardEmpty: "The board is quiet right now — light the first Dua Lantern to hang here.",
  boardLink: "Open the Lantern Board",
  lanternStand: "Lantern Stand",
  glowRadiant: "Radiant glow",
  glowWarm: "Warm glow",
  glowEmber: "Soft ember",
  glowUnlit: "Unlit",
  wheelHint: "Tap an intention to light",
  wheelHoldHint: "Hold to read",
  lanternCooldown: "Your lantern is already glowing on the wall",
  lanternWallWarming: "The lantern wall is still warming",
  kettle: "Kettle",
  kettleTitle: "Welcome Kettle",
  kettleHint: "Tea shared in the Caravan gathers here.",
  kettleIdle: "The kettle is waiting softly by the fire.",
  kettleWarm: "The kettle is gently warm",
  kettleSteaming: "The kettle is steaming warmly",
  kettleBrimming: "The kettle is brimming with warmth",
  kettleHostsPrefix: "Warmth left by",
  pourCup: "Pour a cup",
  pouredCup: "A cup is poured",
  fountainWhisper: "The fountain whispers",
  modeSwitchLabel: "Where to be",
  // Avoids colliding with the "Resting" Avatar State term.
  sceneSwitchLabel: "Where to be",
  ameenLanternLit: "A lantern is lit",
  ameenInvitation: "Make dua together",
  sayAmeen: "Say Ameen",
  intentionHeld: "Intention held ✦",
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

/** Private Caravan lifecycle copy (zero-guilt: present tense, no counters). */
export const CARAVAN_COPY = {
  startJoinTitle: "Start or Join a Caravan",
  startJoinHint: "A private Caravan for its members, yours from the very first step.",
  demoCaravanName: "Demo Caravan",
  demoLaunch: "1-Tap Demo Caravan",
  demoHint: "Step into a warm Demo Caravan with companions and lanterns already glowing.",
  demoInviteHint: "Step into a Demo Caravan to preview every moment; your own Caravan waits untouched.",
  demoVisitorName: "You",
  scenery: "Scenery",
  createLabel: "Caravan name",
  createPlaceholder: "Lantern Caravan",
  createAction: "Create Caravan",
  joinLabel: "Invite code or link",
  joinPlaceholder: "Paste an invite",
  joinAction: "Join Caravan",
  inviteTitle: "Invite members",
  inviteHint: "Share this link, or let a friend scan the code.",
  inviteRenewNote: "The link renews gently after it has rested for a week.",
  inviteRevokedHint: "The invite link is closed. Open a fresh one whenever you are ready.",
  copyLink: "Copy link",
  copiedLink: "Link copied",
  previewTitle: "Caravan Invitation",
  previewOpen: "A spot is open",
  previewFull: "This Caravan is full",
  previewExpired: "This invite link has expired",
  previewFullHint: "The Caravan is complete. The Station is warm and open.",
  previewExpiredHint: "This link has softly expired. You can still start your own Caravan.",
  joinThisCaravan: "Join this Caravan",
  signInToJoin: "Sign in to join",
  enterStation: "Enter the Station",
  startOwnCaravan: "Start your own Caravan",
  switchTitle: "Leave and join?",
  switchConfirm: "Leave and join",
  switchStay: "Stay",
  creatingFailed: "That Caravan could not be started. Try again.",
  joiningFailed: "That invite could not be opened. Try again.",
  nameMissing: "Give your Caravan a name first.",
  codeMissing: "Paste an invite code or link first.",
  governanceTitle: "Keeper care",
  renameLabel: "Caravan name",
  renameAction: "Rename Caravan",
  renameHint: "A name of 1–40 characters keeps the Caravan feeling like home.",
  renameFailed: "That name could not be saved. Try again.",
  rotateInviteAction: "Rotate invite link",
  rotateInviteHint: "The old link stops working and a fresh week begins.",
  rotateInviteFailed: "The invite link could not be renewed. Try again.",
  createInviteLink: "Create new link",
  createInviteHint: "A fresh link opens for the next week.",
  revokeInviteAction: "Revoke link",
  revokeInviteHint: "The current link stops working. Everyone already in the Caravan stays.",
  revokeInviteFailed: "That link could not be closed just now. Try again.",
  membersTitle: "Members",
  offerKeeper: "Offer Keeper role",
  cancelOffer: "Cancel offer",
  removeMember: "Remove",
  rotateOnRemove: "Rotate invite link",
  governanceFailed: "That care could not be offered just now. Try again.",
  keeperOfferTitle: "The Keeper role is offered to you",
  keeperOfferHint: "Accept and the Caravan travels with you as Keeper, or stay as you are.",
  keeperOfferAccept: "Accept",
  keeperOfferDecline: "Not now",
  keeperOfferFailed: "That answer could not be shared. Try again.",
  /**
   * Caravan-specific cooldown copy: the named lantern already glows warmly in
   * the private circle, never "on the wall" (that is the Station's phrase).
   */
  lanternCooldown: "Your lantern is already glowing warmly in the Caravan.",
} as const;

/**
 * Calm prayer-window context for older lanterns: "Lit during Iftar Glow".
 * Never a timestamp and never elapsed time (Spec #22 §8 rule 2).
 */
export function litDuringCopy(prayerWindow: string): string {
  const label = prayerWindow.trim();
  return label.length === 0 ? "Lit softly" : `Lit during ${label}`;
}

/** The calm, zero-guilt words shown to a member who has been gently removed. */
export function caravanDepartureCopy(caravanName: string): string {
  return `You're no longer travelling with ${caravanName} — you can start or join another Caravan anytime`;
}

/** The hidden ?demo=1 Director Drawer: a calm cue board, never a counter. */
export const DIRECTOR_COPY = {
  trigger: "Director",
  openLabel: "Open Director Drawer",
  closeLabel: "Close Director Drawer",
  title: "Director",
  hint: "Cue the signature moments.",
  ameen: "Ameen Window",
  tea: "Pass Tea & Dates",
  kettle: "Refill the Welcome Kettle",
  hopsLabel: "Go to",
  station: "Station",
  road: "On the Road",
  campsite: "Campsite",
} as const;
