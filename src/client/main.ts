import "./styles.css";

import {
  IFTAR_GLOW_HOURS,
  SUHOOR_GLOW_HOURS,
  atmosphereUniforms,
  hourInTimeZone,
  lunarPhaseForAge,
  resolveAtmospherePreview,
} from "../shared/atmosphere";
import { COPY } from "../shared/copy";
import { oldestLitHook } from "../shared/lanterns";
import {
  describePrayerWindow,
  formatDateKey,
  lunarIllumination,
  type PrayerTimes,
} from "../shared/prayer-clock";
import { resolveStationFromTimeZone, STATIONS, type Station, type StationId } from "../shared/stations";
import type {
  AmeenWindowState,
  AvatarState,
  AvatarStyle,
  CourtyardJoin,
  IntentionId,
  LanternOnWall,
  VisitorSnapshot,
} from "../shared/types";
import { createCourtyardScene, type LanternTarget } from "./scene/courtyard-scene";
import { createDiegeticGlint, isDiegeticHit, type DiegeticHitTarget, type DiegeticGlint } from "./scene/diegetic-hit";
import { createAuthClient, type AuthUser } from "./state/auth-client";
import { QuietBuffer, type HospitalityEvent } from "./state/quiet-buffer";
import {
  getSessionPreview,
  resetSessionPreview,
  setSessionPreview,
} from "./state/session-preview";
import { loadStationPrayerDay, resolveDisplayTimeZone } from "./state/station-clock";
import {
  createAmeenLedger,
  ensureAnonToken,
  loadAvatarState,
  loadAvatarStyle,
  loadHideUi,
  loadHorizonPillMode,
  loadHorizonPillWithinMinutes,
  loadPreferredStationId,
  saveAvatarState,
  saveAvatarStyle,
  saveHorizonPillMode,
  saveHorizonPillWithinMinutes,
  savePreferredStationId,
} from "./state/storage";
import { connectCourtyard, type CourtyardConnection } from "./state/ws-client";
import { createAmeenWindow, type AmeenWindow } from "./ui/ameen-window";
import { createAtmosphereSheet, type AtmosphereSheet } from "./ui/atmosphere-sheet";
import { createAuthSheet, type AuthSheet } from "./ui/auth-sheet";
import { createAvatarSheet, type AvatarSheet } from "./ui/avatar-sheet";
import { createBottomDock } from "./ui/bottom-dock";
import { createHorizonPill } from "./ui/horizon-pill";
import { createIntentionWheel, type IntentionWheel } from "./ui/intention-wheel";
import { createLanternGlint, type LanternGlint } from "./ui/lantern-glint";
import { createStationSheet, type StationSheet } from "./ui/station-sheet";
import { createHospitalityToast } from "./ui/toast";
import { createTopHud, type TopHud } from "./ui/top-hud";

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required element: ${selector}`);
  return element;
}

const canvas = requireElement<HTMLCanvasElement>('[data-testid="scene-canvas"]');
const hudRoot = requireElement<HTMLElement>("#hud-root");
const dockRoot = requireElement<HTMLElement>("#dock-root");
const sheetRoot = requireElement<HTMLElement>("#sheet-root");
const ameenRoot = requireElement<HTMLElement>("#ameen-root");
const diegeticRoot = requireElement<HTMLElement>("#diegetic-root");
const ripple = requireElement<HTMLElement>('[data-testid="warmth-ripple"]');

let avatarStyle = loadAvatarStyle();
let avatarState = loadAvatarState();
let quietMode = false;
const anonToken = ensureAnonToken();

const hospitality = new QuietBuffer(() => quietMode);
const toast = createHospitalityToast(hudRoot);
let lastSelfTarget: DiegeticHitTarget | null = null;
let lastTeaTrayTarget: DiegeticHitTarget | null = null;
let hud: TopHud | null = null;
let avatarSheet: AvatarSheet | null = null;
let stationSheet: StationSheet | null = null;
let atmosphereSheet: AtmosphereSheet | null = null;
let authSheet: AuthSheet | null = null;
let glint: DiegeticGlint | null = null;
let lanternGlint: LanternGlint | null = null;
let wheel: IntentionWheel | null = null;
let calmNotice: HTMLElement | null = null;
let noticeTimer: number | null = null;
let teaGlint: DiegeticGlint | null = null;
let connection: CourtyardConnection | null = null;
let overflowReroutes = 0;
let lanternTargets: LanternTarget[] = [];
let lanternHooks: (LanternOnWall | null)[] = [];
let currentPrayerWindow = "Iftar Glow";
let pendingLanternSource: { x: number; y: number } | null = null;
let lastPointer: { x: number; y: number } | null = null;
let lanternLitEvents = 0;
let ameen: AmeenWindow | null = null;
const ameenLedger = createAmeenLedger();
let ameenResonances = 0;

// Any tap can be the origin of a lantern's ember flight, including the dock and
// the wheel petals themselves.
document.addEventListener(
  "pointerdown",
  (event) => {
    lastPointer = { x: event.clientX, y: event.clientY };
  },
  { capture: true, passive: true },
);
let realtimeRetries = 0;

const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const autoResolution = resolveStationFromTimeZone(browserTimeZone);

let preferredStationId: StationId | null = loadPreferredStationId();
let horizonPillMode = loadHorizonPillMode();
let horizonPillWithinMinutes = loadHorizonPillWithinMinutes();

let prayerTimes: PrayerTimes | null = null;
let prayerDateKey: string | null = null;
let clockLoadToken = 0;
let realtimeToken = 0;

function chooseLanternGlintTarget(targets: LanternTarget[]): LanternTarget | null {
  // Prefer an unlit cage so the glint always advertises a fresh lantern.
  const unlit = targets.filter((target) => !target.lit);
  if (unlit.length > 0) {
    return unlit.find((target) => target.kind === "alcove") ?? unlit[0] ?? null;
  }

  // Every cage is lit: point at the oldest lantern, the exact hook the Station
  // will gently replace, instead of an arbitrary cage.
  const oldestHookIndex = oldestLitHook(lanternHooks);
  if (oldestHookIndex === null) return targets[0] ?? null;
  return targets.find((target) => target.hookIndex === oldestHookIndex) ?? null;
}

function showCalmNotice(message: string): void {
  if (!calmNotice) {
    calmNotice = document.createElement("div");
    calmNotice.className = "calm-notice";
    calmNotice.dataset.testid = "calm-notice";
    calmNotice.setAttribute("role", "status");
    calmNotice.setAttribute("aria-live", "polite");
    calmNotice.hidden = true;
    sheetRoot.appendChild(calmNotice);
  }
  calmNotice.textContent = message;
  calmNotice.hidden = false;
  if (noticeTimer !== null) window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => {
    if (calmNotice) calmNotice.hidden = true;
    noticeTimer = null;
  }, 4_200);
}

function lightLantern(intentionId: IntentionId, targetHook: number | null): void {
  pendingLanternSource = lastPointer;
  if (!connection) {
    pendingLanternSource = null;
    showCalmNotice(COPY.lanternWallWarming);
    return;
  }
  connection.send({
    type: "light_lantern",
    intentionId,
    avatarStyle,
    prayerWindow: currentPrayerWindow,
    anonToken,
    ...(targetHook === null ? {} : { hookIndex: targetHook }),
  });
}

function applyLanternSync(hooks: (LanternOnWall | null)[], litHookIndex: number | null): void {
  lanternHooks = hooks;
  scene.applyLanterns(hooks, litHookIndex, pendingLanternSource);
  pendingLanternSource = null;
  if (litHookIndex !== null) {
    lanternLitEvents += 1;
    document.body.dataset.lanternLitEvents = String(lanternLitEvents);
    document.body.dataset.lastLitHook = String(litHookIndex);
  }
}

function currentStation(): Station {
  return preferredStationId ? STATIONS[preferredStationId] : autoResolution.station;
}

function isManualStation(): boolean {
  return preferredStationId !== null;
}

function displayTimeZone(): string {
  return resolveDisplayTimeZone(currentStation(), isManualStation(), browserTimeZone);
}

function currentLocalHour(): number {
  return hourInTimeZone(Date.now(), displayTimeZone());
}

function currentLunarAge(): number {
  return lunarIllumination(Date.now()).synodicAge;
}

function diurnalPhaseForHour(hour: number): string {
  if (hour < 6.3) return "night";
  if (hour < 12.5) return "duha";
  if (hour < 16) return "dhuhr";
  if (hour < 18.92) return "asr";
  if (hour < 20.42) return "maghrib";
  return "isha";
}

function applyAtmosphereView(): void {
  const preview = getSessionPreview();
  const resolved = resolveAtmospherePreview(preview, currentLocalHour(), currentLunarAge());
  const uniforms = atmosphereUniforms(resolved.hour, resolved.lunarAge, {
    suhoorGlow: resolved.suhoorGlow,
    iftarGlow: resolved.iftarGlow,
  });

  scene.setAtmosphere(uniforms);

  document.body.dataset.atmospherePreview = resolved.preview ? "active" : "auto";
  document.body.dataset.atmosphereHour = String(Number(resolved.hour.toFixed(2)));
  document.body.dataset.atmospherePreset = resolved.presetId ?? "";
  document.body.dataset.suhoorGlow = uniforms.suhoorGlow.toFixed(3);
  document.body.dataset.iftarGlow = uniforms.iftarGlow.toFixed(3);
  document.body.dataset.lunarIllumination = uniforms.moonIllum.toFixed(3);
  document.body.dataset.lunarWaxing = String(lunarPhaseForAge(resolved.lunarAge).waxing);
  document.body.dataset.lunarPhaseLabel = uniforms.phaseLabel;
  document.body.dataset.lunarAge = resolved.lunarAge.toFixed(2);
  document.body.dataset.lunarAmbient = uniforms.lunarAmbient.toFixed(3);
  document.body.dataset.diurnalPhase = diurnalPhaseForHour(uniforms.hour);

  horizonPill.setPreview(resolved.preview, resetPreview);
}

function resetPreview(): void {
  resetSessionPreview();
  applyAtmosphereView();
}

let warmthPulses = 0;
let lastLocalTeaAt = Number.NEGATIVE_INFINITY;

/** Ignore our own server echo: the tap already rippled optimistically. */
const TEA_ECHO_GUARD_MS = 600;

function updateGlint(): void {
  const show =
    hud?.isHidden() === true && avatarSheet?.isOpen() !== true && authSheet?.isOpen() !== true;
  glint?.update(lastSelfTarget, show);
  lanternGlint?.update(chooseLanternGlintTarget(lanternTargets), show);
  teaGlint?.update(lastTeaTrayTarget, show);
}

function updateHospitalityDataset(): void {
  document.body.dataset.quietBuffered = String(hospitality.size());
}

/**
 * Keep the Ameen Window clear of open bottom sheets and the 8-icon wheel.
 * Sheets lift their bottom edge; the wheel gets the window stacked above it.
 */
function syncAmeenLayout(): void {
  const sheetOpen =
    avatarSheet?.isOpen() === true ||
    stationSheet?.isOpen() === true ||
    atmosphereSheet?.isOpen() === true ||
    authSheet?.isOpen() === true;
  const wheelOpen = wheel?.isOpen() === true;
  document.body.classList.toggle("ameen-sheet-open", sheetOpen);
  document.body.classList.toggle("ameen-wheel-open", wheelOpen);
}

/**
 * Show the live collective pause, or hide it in Quiet Mode or for a lantern
 * this visitor already answered. Suppression is silent and carries zero guilt.
 */
function applyAmeenWindow(next: AmeenWindowState | null): void {
  if (next === null) {
    ameen?.dismiss();
    return;
  }
  if (quietMode || ameenLedger.has(next.lanternId)) {
    ameen?.dismiss();
    document.body.dataset.ameenSuppressed = "true";
    return;
  }
  document.body.dataset.ameenSuppressed = "false";
  ameen?.show(next);
}

function showHospitality(label: string): void {
  document.body.dataset.hospitality = label;
  toast.show(label);
}

function pulseWarmth(label?: string): void {
  scene.pulseWarmth();
  warmthPulses += 1;
  document.body.dataset.warmthPulses = String(warmthPulses);
  ripple.classList.remove("is-active");
  void ripple.offsetWidth;
  ripple.classList.add("is-active");
  if (label) showHospitality(label);
}

function passTea(): void {
  // One tap, no target-picking: fire-and-forget to the Courtyard.
  lastLocalTeaAt = performance.now();
  connection?.send({ type: "pass_tea" });
  pulseWarmth(COPY.teaShared);
}

function releaseHospitality(): void {
  const events = hospitality.release();
  events.forEach((event: HospitalityEvent, index) => {
    window.setTimeout(() => pulseWarmth(event.label), index * 450);
  });
  updateHospitalityDataset();
}

function setAvatarState(next: AvatarState): void {
  if (next === avatarState) {
    avatarSheet?.setState(next);
    return;
  }
  avatarState = next;
  saveAvatarState(next);
  document.body.dataset.avatarState = next;
  avatarSheet?.setState(next);
  dock?.setState(next);
  scene.updateSelfAppearance(avatarStyle, avatarState, quietMode);
  connection?.send({ type: "update_state", avatarState: next });
}

function setAvatarStyle(next: AvatarStyle): void {
  const unchanged =
    next.headwearId === avatarStyle.headwearId &&
    next.garmentId === avatarStyle.garmentId &&
    next.scarfId === avatarStyle.scarfId &&
    next.paletteId === avatarStyle.paletteId;
  if (unchanged) {
    avatarSheet?.setStyle(next);
    return;
  }
  avatarStyle = next;
  saveAvatarStyle(next);
  document.body.dataset.avatarStyle = JSON.stringify(next);
  avatarSheet?.setStyle(next);
  scene.updateSelfAppearance(avatarStyle, avatarState, quietMode);
  connection?.send({ type: "update_style", avatarStyle: next });
}

function setQuietMode(next: boolean): void {
  if (next === quietMode) {
    hud?.setQuiet(next);
    avatarSheet?.setQuiet(next);
    return;
  }
  quietMode = next;
  document.body.dataset.quietMode = String(next);
  hud?.setQuiet(next);
  avatarSheet?.setQuiet(next);
  scene.updateSelfAppearance(avatarStyle, avatarState, quietMode);
  connection?.send({ type: "update_quiet", quietMode: next });

  if (quietMode) {
    toast.hide();
    ameen?.dismiss();
    document.body.dataset.ameenSuppressed = "true";
    updateHospitalityDataset();
  } else {
    releaseHospitality();
  }
  updateGlint();
}

function openAvatarSheet(): void {
  avatarSheet?.open();
}

const scene = createCourtyardScene(canvas, {
  avatarStyle,
  avatarState,
  quietMode,
  onSelfTarget(target) {
    lastSelfTarget = target;
    updateGlint();
  },
  onLanternTargets(targets) {
    lanternTargets = targets;
    document.body.dataset.lanternHookPoints = JSON.stringify(
      targets.map((target) => ({
        hookIndex: target.hookIndex,
        x: Math.round(target.x * 10) / 10,
        y: Math.round(target.y * 10) / 10,
        radius: Math.round(target.radius * 10) / 10,
        lit: target.lit,
        kind: target.kind,
      })),
    );
    document.body.dataset.litLanterns = String(targets.filter((target) => target.lit).length);
    updateGlint();
  },
  onTeaTrayTarget(target) {
    lastTeaTrayTarget = target;
    updateGlint();
  },
});

const authClient = createAuthClient();

function applyAuth(next: AuthUser | null): void {
  document.body.dataset.authState = next ? "signed-in" : "anonymous";
  document.body.dataset.displayNameSet = String(next?.displayName != null);
  hud?.setAuth(next !== null);
  authSheet?.setAuth(next);
}

document.body.dataset.authState = "anonymous";
document.body.dataset.displayNameSet = "false";

hud = createTopHud(hudRoot, {
  quietMode,
  onQuietToggle(next) {
    setQuietMode(next);
  },
  onHiddenChange(hidden) {
    document.body.dataset.hideUi = String(hidden);
    updateGlint();
  },
  onPlaceClick() {
    stationSheet?.toggle();
  },
  onAtmosphereClick() {
    atmosphereSheet?.toggle();
  },
  onAccount() {
    authSheet?.open();
  },
  // Station is home, so re-tapping it is a no-op. Ticket #34 owns full Caravan
  // creation; until then only the Caravan entry opens the account sheet.
  onModeSelect(mode) {
    if (mode === "caravan") authSheet?.open();
  },
});

const horizonPill = createHorizonPill(hudRoot, {
  mode: horizonPillMode,
  withinMinutes: horizonPillWithinMinutes,
  timeZone: displayTimeZone(),
});
hud.mountBesidePlace(horizonPill.element);

stationSheet = createStationSheet(hudRoot, {
  getState() {
    return {
      autoStationId: autoResolution.stationId,
      currentStationId: currentStation().id,
      preferredStationId,
      horizonPillMode,
      horizonPillWithinMinutes,
    };
  },
  onSelectStation(stationId) {
    selectStation(stationId);
  },
  onHorizonModeChange(mode, withinMinutes) {
    horizonPillMode = mode;
    horizonPillWithinMinutes = withinMinutes;
    saveHorizonPillMode(mode);
    saveHorizonPillWithinMinutes(withinMinutes);
    horizonPill.setOptions({ mode, withinMinutes });
    document.body.dataset.horizonMode = mode;
    document.body.dataset.horizonWithin = String(withinMinutes);
    refreshClockView();
  },
  onOpenChange(open) {
    document.body.dataset.sheetOpen = String(open || avatarSheet?.isOpen() === true);
    syncAmeenLayout();
    updateGlint();
  },
});

avatarSheet = createAvatarSheet(sheetRoot, {
  style: avatarStyle,
  state: avatarState,
  quietMode,
  onStateChange(state) {
    setAvatarState(state);
  },
  onStyleChange(style) {
    setAvatarStyle(style);
  },
  onQuietChange(quiet) {
    setQuietMode(quiet);
  },
  onOpenChange(open) {
    document.body.dataset.sheetOpen = String(open);
    syncAmeenLayout();
    updateGlint();
  },
});

wheel = createIntentionWheel(sheetRoot, {
  onLight(intentionId, targetHookIndex) {
    lightLantern(intentionId, targetHookIndex);
  },
  onOpenChange(open) {
    document.body.dataset.wheelOpen = String(open);
    syncAmeenLayout();
    updateGlint();
  },
});

ameen = createAmeenWindow(ameenRoot, {
  onSayAmeen(next) {
    // One visitor answers each lantern once; the local ledger survives reloads.
    if (!ameenLedger.mark(next.lanternId)) return;
    connection?.send({ type: "say_ameen", windowId: next.id, lanternId: next.lanternId });
  },
  onVisibilityChange() {
    syncAmeenLayout();
  },
});

authSheet = createAuthSheet(sheetRoot, {
  client: authClient,
  getAvatarStyle: () => avatarStyle,
  onAuthChange(next) {
    applyAuth(next);
  },
  onOpenChange(open) {
    document.body.dataset.authOpen = String(open);
    syncAmeenLayout();
    updateGlint();
  },
});

const dock = createBottomDock(dockRoot, {
  state: avatarState,
  onAvatarState: openAvatarSheet,
  onPassTea: passTea,
  onLight() {
    wheel?.open(null);
  },
});

atmosphereSheet = createAtmosphereSheet(sheetRoot, {
  getState: getSessionPreview,
  onSelectPreset(preset) {
    setSessionPreview({
      presetId: preset.id,
      hour: preset.hour,
      suhoorGlow: preset.suhoorGlow ?? null,
      iftarGlow: preset.iftarGlow ?? null,
    });
    applyAtmosphereView();
  },
  onHourChange(hour) {
    setSessionPreview({ hour, presetId: null, suhoorGlow: null, iftarGlow: null });
    applyAtmosphereView();
  },
  onGlowChange(window, intensity) {
    if (intensity > 0) {
      const peak = window === "suhoor" ? SUHOOR_GLOW_HOURS.peak : IFTAR_GLOW_HOURS.peak;
      setSessionPreview({
        hour: peak,
        presetId: window === "suhoor" ? "suhoor" : "iftar",
        suhoorGlow: window === "suhoor" ? 1 : 0,
        iftarGlow: window === "iftar" ? 1 : 0,
      });
    } else {
      setSessionPreview({ presetId: null, [window === "suhoor" ? "suhoorGlow" : "iftarGlow"]: 0 });
    }
    applyAtmosphereView();
  },
  onLunarPhase(phase) {
    setSessionPreview({ lunarAge: phase.age });
    applyAtmosphereView();
  },
  onAuto() {
    resetPreview();
  },
  onOpenChange(open) {
    document.body.dataset.sheetOpen = String(open || avatarSheet?.isOpen() === true);
    syncAmeenLayout();
    updateGlint();
  },
});

glint = createDiegeticGlint(diegeticRoot, openAvatarSheet);
lanternGlint = createLanternGlint(diegeticRoot, (hookIndex) => wheel?.open(hookIndex));
teaGlint = createDiegeticGlint(diegeticRoot, passTea, {
  testId: "tea-tray-glint",
  label: "Pass Tea & Dates",
  className: "diegetic-glint--tea",
});
updateGlint();

document.body.dataset.avatarState = avatarState;
document.body.dataset.avatarStyle = JSON.stringify(avatarStyle);
document.body.dataset.quietMode = String(quietMode);
document.body.dataset.quietBuffered = "0";
document.body.dataset.sheetOpen = "false";
document.body.dataset.hideUi = String(loadHideUi());
document.body.dataset.lanternHookPoints = "[]";
document.body.dataset.litLanterns = "0";
document.body.dataset.lanternLitEvents = "0";
document.body.dataset.lastLitHook = "";
document.body.dataset.warmthPulses = "0";
document.body.dataset.ameenVisible = "false";
document.body.dataset.ameenHeld = "false";
document.body.dataset.ameenWindowId = "";
document.body.dataset.ameenLanternId = "";
document.body.dataset.ameenResonanceTier = "0";
document.body.dataset.ameenResonanceCount = "0";
document.body.dataset.ameenSuppressed = "false";

scene.start();

canvas.addEventListener("pointerdown", (event) => {
  const lanternIndex = scene.lanternTargetAt(event.clientX, event.clientY);
  if (lanternIndex !== null) {
    const target = lanternTargets.find((candidate) => candidate.hookIndex === lanternIndex);
    if (target?.lit) scene.nudgeLantern(lanternIndex);
    else wheel?.open(lanternIndex);
    return;
  }

  if (isDiegeticHit(lastSelfTarget, event.clientX, event.clientY)) {
    openAvatarSheet();
    return;
  }
  if (isDiegeticHit(lastTeaTrayTarget, event.clientX, event.clientY)) {
    passTea();
    return;
  }
  pulseWarmth();
});

ripple.addEventListener("animationend", () => ripple.classList.remove("is-active"));

function applyStationChrome(): void {
  const station = currentStation();
  hud?.setPlace(COPY.placeCourtyard, station.anchorCity);
  horizonPill.setOptions({
    mode: horizonPillMode,
    withinMinutes: horizonPillWithinMinutes,
    timeZone: displayTimeZone(),
  });
  document.body.dataset.stationId = station.id;
  document.body.dataset.stationAnchor = station.anchorCity;
  document.body.dataset.stationMode = isManualStation() ? "manual" : "auto";
  document.body.dataset.horizonMode = horizonPillMode;
  document.body.dataset.horizonWithin = String(horizonPillWithinMinutes);
  applyAtmosphereView();
}

function refreshClockView(): void {
  if (!prayerTimes) return;
  const state = horizonPill.setTimes(prayerTimes, Date.now());
  if (!state) return;
  document.body.dataset.lunarIllumination = state.lunar.illumination.toFixed(3);
  document.body.dataset.lunarWaxing = String(state.lunar.waxing);
  currentPrayerWindow = describePrayerWindow(state);
  document.body.dataset.prayerWindow = currentPrayerWindow;
  document.body.dataset.diurnalPhase = state.phase;
  document.body.dataset.glowWindow = state.glow ?? "none";
  applyAtmosphereView();
}

async function loadClock(): Promise<void> {
  const station = currentStation();
  const token = ++clockLoadToken;
  const loaded = await loadStationPrayerDay(station);
  if (token !== clockLoadToken) return;

  prayerTimes = loaded.times;
  prayerDateKey = loaded.dateKey;
  document.body.dataset.prayerSource = loaded.source;
  refreshClockView();
}

const clockTicker = window.setInterval(() => {
  const station = currentStation();
  const dateKey = formatDateKey(new Date(), station.timeZone);
  if (prayerDateKey !== null && dateKey !== prayerDateKey) {
    void loadClock();
    return;
  }
  refreshClockView();
}, 15_000);

function selectStation(stationId: StationId | null): void {
  preferredStationId = stationId;
  savePreferredStationId(stationId);
  prayerTimes = null;
  prayerDateKey = null;
  realtimeRetries = 0;
  horizonPill.setTimes(null);
  applyStationChrome();
  void loadClock();
  void startRealtime();
}

async function joinCourtyard(stationId: string): Promise<CourtyardJoin> {
  const response = await fetch(`/api/courtyard/join?stationId=${encodeURIComponent(stationId)}`);
  if (!response.ok) throw new Error(`Courtyard join failed: ${response.status}`);
  return (await response.json()) as CourtyardJoin;
}

function applyPresence(snapshot: VisitorSnapshot[]): void {
  scene.applySnapshot(snapshot);
  document.body.dataset.presenceCount = String(snapshot.length);
  document.body.dataset.presenceIds = snapshot.map((visitor) => visitor.connectionId).join(" ");
}

async function startRealtime(): Promise<void> {
  const token = ++realtimeToken;
  const stationId = currentStation().id;

  connection?.close();
  connection = null;
  document.body.dataset.courtyardState = "connecting";

  try {
    const join = await joinCourtyard(stationId);
    if (token !== realtimeToken) return;

    connection = connectCourtyard({
      courtyardId: join.courtyardId,
      stationId: join.stationId,
      identify: {
        type: "identify",
        avatarStyle,
        avatarState,
        quietMode,
      },
      onMessage(message) {
        if (message.type === "welcome") {
          overflowReroutes = 0;
          realtimeRetries = 0;
          scene.setSelf(message.connectionId, message.majlisIndex);
          applyPresence(message.snapshot);
          applyLanternSync(message.lanterns, null);
          applyAmeenWindow(message.ameenWindow);
          scene.markConnected();
          document.body.dataset.courtyardState = "connected";
          document.body.dataset.connectionId = message.connectionId;
          document.body.dataset.majlisIndex = String(message.majlisIndex);
          document.body.dataset.seatIndex = String(message.seatIndex);
          document.body.dataset.courtyardId = message.courtyardId;
          document.body.dataset.stationId = message.stationId;
        } else if (message.type === "snapshot") {
          applyPresence(message.snapshot);
        } else if (message.type === "lanterns") {
          applyLanternSync(message.hooks, message.litHookIndex);
        } else if (message.type === "lantern_cooldown") {
          pendingLanternSource = null;
          showCalmNotice(message.message);
        } else if (message.type === "ameen_window") {
          applyAmeenWindow(message.window);
        } else if (message.type === "ameen_resonance") {
          ameenResonances += 1;
          document.body.dataset.ameenResonanceCount = String(ameenResonances);
          if (quietMode) {
            document.body.dataset.ameenSuppressed = "true";
            return;
          }
          ameen?.updateResonance(message.resonanceTier);
          scene.pulseAmeen(message.resonanceTier);
        } else if (message.type === "tea_ripple") {
          // Our own optimistic tap already rippled; only companions' pulses
          // need fresh feedback. Quiet Mode holds theirs silently.
          if (performance.now() - lastLocalTeaAt < TEA_ECHO_GUARD_MS) return;
          const event: HospitalityEvent = {
            id: crypto.randomUUID(),
            kind: "tea",
            label: COPY.teaShared,
          };
          if (hospitality.receive(event)) {
            updateHospitalityDataset();
          } else {
            pulseWarmth(event.label);
          }
        }
      },
      onState(state) {
        if (state === "closed" && document.body.dataset.courtyardState === "connected") {
          document.body.dataset.courtyardState = "reconnecting";
        }
      },
      onOverflow() {
        connection = null;
        if (overflowReroutes >= 3) {
          document.body.dataset.courtyardState = "full";
          return;
        }
        overflowReroutes += 1;
        document.body.dataset.courtyardState = "rerouting";
        void startRealtime();
      },
    });
  } catch {
    // The Courtyard still renders its painted twilight, then quietly retries a
    // few times so a cold Worker or a transient network blip self-heals.
    if (token !== realtimeToken) return;
    document.body.dataset.courtyardState = "local";
    if (realtimeRetries >= 6) return;
    const delay = Math.min(8_000, 500 * 2 ** realtimeRetries);
    realtimeRetries += 1;
    window.setTimeout(() => {
      if (token === realtimeToken && connection === null) {
        document.body.dataset.courtyardState = "retrying";
        void startRealtime();
      }
    }, delay);
  }
}

applyStationChrome();
applyAtmosphereView();
void loadClock();
void startRealtime();

void (async () => {
  const restored = await authClient.me();
  if (restored.ok) applyAuth(restored.value);
})();

window.addEventListener("pagehide", () => {
  window.clearInterval(clockTicker);
  if (noticeTimer !== null) window.clearTimeout(noticeTimer);
  connection?.close();
  scene.stop();
  glint?.destroy();
  lanternGlint?.destroy();
  teaGlint?.destroy();
  wheel?.destroy();
  ameen?.destroy();
  calmNotice?.remove();
  toast.destroy();
  dock.destroy();
  avatarSheet?.destroy();
  stationSheet?.destroy();
  atmosphereSheet?.destroy();
  authSheet?.destroy();
  horizonPill.destroy();
  hud?.destroy();
});
