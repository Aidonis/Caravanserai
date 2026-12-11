import "./styles.css";

import { ameenWindowDurationMs } from "../shared/ameen";
import { AVATAR_PALETTES } from "../shared/constants";
import { AVATAR_STATE_META } from "../shared/avatar";
import {
  IFTAR_GLOW_HOURS,
  SUHOOR_GLOW_HOURS,
  atmosphereUniforms,
  evaluateAtmosphereKeyframes,
  hourInTimeZone,
  lunarPhaseForAge,
  resolveAtmospherePreview,
} from "../shared/atmosphere";
import {
  DEFAULT_AUDIO_PREFERENCES,
  ambientBedForScene,
  ambientToneForAtmosphere,
  ameenPulseCountForTier,
  isAudioPreferences,
  resolveAudioRouting,
  type AmbientBedId,
  type AudioPreferences,
} from "../shared/audio";
import {
  CARAVAN_BIOMES,
  CARAVAN_TARGET_HORIZON,
  type BiomeId,
  type SceneMode,
} from "../shared/caravan-layout";
import { CARAVAN_COPY, COPY, caravanDepartureCopy } from "../shared/copy";
import {
  buildDemoAmeenWindow,
  demoVisitorDisplayName,
  isDirectorDrawerEnabled,
  type DemoCaravanSandbox,
} from "../shared/demo-caravan";
import { INTENTION_IDS } from "../shared/intentions";
import { idleWelcomeKettleState, type WelcomeKettleState } from "../shared/kettle";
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
  CaravanLantern,
  CaravanSnapshot,
  CourtyardJoin,
  IntentionId,
  LanternOnWall,
  StationLantern,
  VisitorSnapshot,
} from "../shared/types";
import {
  type AvatarArtMode,
  createCaravanRoadScene,
  type CaravanRoadMemberTarget,
  type CaravanRoadScene,
  type CaravanSceneLanternTarget,
} from "./scene/caravan-road-scene";
import { createCourtyardScene, type LanternTarget } from "./scene/courtyard-scene";
import { createSoundscape } from "./audio/soundscape";
import { createDiegeticGlint, isDiegeticHit, type DiegeticHitTarget, type DiegeticGlint } from "./scene/diegetic-hit";
import { createAuthClient, type AuthUser } from "./state/auth-client";
import { createCaravanClient } from "./state/caravan-client";
import {
  createDemoCaravanController,
  type DemoCaravanController,
} from "./state/demo-caravan-sandbox";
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
  loadAudioPreferences,
  loadAvatarState,
  loadAvatarStyle,
  loadBiomeId,
  loadHideUi,
  loadHorizonPillMode,
  loadHorizonPillWithinMinutes,
  loadPreferredStationId,
  loadSceneMode,
  loadShowCaravanNames,
  saveAudioPreferences,
  saveAvatarState,
  saveAvatarStyle,
  saveBiomeId,
  saveHorizonPillMode,
  saveHorizonPillWithinMinutes,
  savePreferredStationId,
  saveSceneMode,
  saveShowCaravanNames,
} from "./state/storage";
import { createWsClient } from "./state/ws-client";
import { createAmeenWindow, type AmeenWindow } from "./ui/ameen-window";
import { createAtmosphereSheet, type AtmosphereSheet } from "./ui/atmosphere-sheet";
import { createAuthSheet, type AuthSheet } from "./ui/auth-sheet";
import { createAvatarSheet, type AvatarSheet } from "./ui/avatar-sheet";
import { createBottomDock } from "./ui/bottom-dock";
import { createCaravanLabels, type CaravanLabels } from "./ui/caravan-labels";
import { createCaravanSheets, type CaravanSheets } from "./ui/caravan-sheets";
import {
  createDirectorDrawer,
  type DirectorDrawer,
  type DirectorHopTarget,
} from "./ui/director-drawer";
import { createHorizonPill } from "./ui/horizon-pill";
import { createIntentionWheel, type IntentionWheel } from "./ui/intention-wheel";
import { createKettleSheet, type KettleSheet } from "./ui/kettle-sheet";
import { createWelcomeKettlePill, type WelcomeKettlePill } from "./ui/welcome-kettle-pill";
import { createLanternBoard, type LanternBoard } from "./ui/lantern-board";
import { createLanternGlint, type LanternGlint } from "./ui/lantern-glint";
import { createLanternInspect, type LanternInspect } from "./ui/lantern-inspect";
import { createSceneSwitch, type SceneSwitch } from "./ui/scene-switch";
import { createStationSheet, type StationSheet } from "./ui/station-sheet";
import { createHospitalityToast } from "./ui/toast";
import { createTopHud, type ModeId, type TopHud } from "./ui/top-hud";

function appendNodes(parent: Node, ...children: Node[]): void {
  for (const child of children) parent.appendChild(child);
}

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required element: ${selector}`);
  return element;
}

const canvas = requireElement<HTMLCanvasElement>('[data-testid="scene-canvas"]');
const caravanCanvas = requireElement<HTMLCanvasElement>('[data-testid="caravan-canvas"]');
const stageRoot = requireElement<HTMLElement>(".stage");
const hudRoot = requireElement<HTMLElement>("#hud-root");
const dockRoot = requireElement<HTMLElement>("#dock-root");
const sheetRoot = requireElement<HTMLElement>("#sheet-root");
const ameenRoot = requireElement<HTMLElement>("#ameen-root");
const diegeticRoot = requireElement<HTMLElement>("#diegetic-root");
const ripple = requireElement<HTMLElement>('[data-testid="warmth-ripple"]');

let avatarStyle = loadAvatarStyle();
let avatarState = loadAvatarState();
let quietMode = false;
let biomeId: BiomeId = loadBiomeId();
let sceneMode: SceneMode = loadSceneMode();
let showCaravanNames = loadShowCaravanNames();
let audioPreferences: AudioPreferences = loadAudioPreferences();
let audioCueEvents = 0;
const anonToken = ensureAnonToken();
// A fresh identity suffix for this page session: the visual demo seed stays
// stable, but every Demo and Director id is new, so the localStorage Ameen
// ledger can never suppress a repeat visit's lantern or window.
const demoSessionNonce = crypto.randomUUID().slice(0, 8);

const soundscape = createSoundscape({
  preferences: audioPreferences,
  quietMode,
  onCue() {
    audioCueEvents += 1;
    syncAudioChrome();
  },
  onStateChange() {
    syncAudioChrome();
  },
});

const hospitality = new QuietBuffer(() => quietMode);
const toast = createHospitalityToast(hudRoot);
let lastSelfTarget: DiegeticHitTarget | null = null;
let lastTeaTrayTarget: DiegeticHitTarget | null = null;
let lastRoadSelfTarget: DiegeticHitTarget | null = null;
let lastRoadTeaTarget: DiegeticHitTarget | null = null;
let lastRoadLanternTarget: DiegeticHitTarget | null = null;
let lastRoadHowdahTarget: DiegeticHitTarget | null = null;
let lastKettleTarget: DiegeticHitTarget | null = null;
let lastTentTarget: DiegeticHitTarget | null = null;
let roadMemberTargets: CaravanRoadMemberTarget[] = [];
let roadScene: CaravanRoadScene | null = null;
let caravanLabels: CaravanLabels | null = null;
let caravanLanternGlint: LanternGlint | null = null;
let kettleGlint: DiegeticGlint | null = null;
let sceneSwitch: SceneSwitch | null = null;
let kettleSheet: KettleSheet | null = null;
let kettlePill: WelcomeKettlePill | null = null;
let welcomeKettle: WelcomeKettleState = idleWelcomeKettleState();
let kettleBloomEvents = 0;
let hud: TopHud | null = null;
let avatarSheet: AvatarSheet | null = null;
let stationSheet: StationSheet | null = null;
let atmosphereSheet: AtmosphereSheet | null = null;
let authSheet: AuthSheet | null = null;
let caravans: CaravanSheets | null = null;
let glint: DiegeticGlint | null = null;
let lanternGlint: LanternGlint | null = null;
let wheel: IntentionWheel | null = null;
let calmNotice: HTMLElement | null = null;
let noticeTimer: number | null = null;
let departureNotice: HTMLElement | null = null;
let departureTimer: number | null = null;
let teaGlint: DiegeticGlint | null = null;
let howdahGlint: DiegeticGlint | null = null;
let overflowReroutes = 0;
let lanternTargets: LanternTarget[] = [];
let lanternHooks: (LanternOnWall | null)[] = [];
let boardUi: LanternBoard | null = null;
let inspectUi: LanternInspect | null = null;
let lanternStandGlint: DiegeticGlint | null = null;
let lastLanternStandTarget: DiegeticHitTarget | null = null;
let rekindledEvents = 0;
let currentPrayerWindow = "Iftar Glow";
let pendingLanternSource: { x: number; y: number } | null = null;
/** The visitor's own fresh lantern id, so its Ameen Window never doubles its cue. */
let selfLitLanternId: string | null = null;
let lastPointer: { x: number; y: number } | null = null;
let lanternLitEvents = 0;
let caravanLanternLitEvents = 0;
let ameen: AmeenWindow | null = null;
const ameenLedger = createAmeenLedger();
let activeAmeenWindow: AmeenWindowState | null = null;
let activeAmeenReceivedAt = 0;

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

let mode: ModeId = "station";
let signedInUser: AuthUser | null = null;
let caravan: CaravanSnapshot | null = null;
let caravanSelfId: string | null = null;
let pendingJoinCode: string | null = null;
let pendingStartOrJoin = false;

// The Demo Caravan is one in-memory sandbox per visitor. While it is active,
// no WebSocket exists; leaving it restores the real Caravan untouched.
let demoMode = false;
let demoController: DemoCaravanController | null = null;
let realCaravanBeforeDemo: CaravanSnapshot | null = null;
let realCaravanSelfIdBeforeDemo: string | null = null;
let directorDrawer: DirectorDrawer | null = null;
let directorCueSequence = 0;

const wsClient = createWsClient();
const caravanClient = createCaravanClient();

const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const autoResolution = resolveStationFromTimeZone(browserTimeZone);
/** BuildGood judges may append ?bots=0 for a completely clean Courtyard. */
const ambientBotsParam = new URLSearchParams(window.location.search).get("bots");

/**
 * ?art=sprites swaps the faceted silhouettes for Paper Mario style cutout
 * sheets. It is an art-direction experiment, so the mesh look stays the
 * default and every existing scene keeps its current behaviour.
 */
const avatarArtParam: AvatarArtMode =
  new URLSearchParams(window.location.search).get("art") === "sprites" ? "sprite" : "mesh";
document.body.dataset.avatarArt = avatarArtParam;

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

function showCaravanDeparture(caravanName: string): void {
  if (!departureNotice) {
    departureNotice = document.createElement("div");
    departureNotice.className = "caravan-departure";
    departureNotice.dataset.testid = "caravan-departure";
    departureNotice.setAttribute("role", "status");
    departureNotice.setAttribute("aria-live", "polite");
    sheetRoot.appendChild(departureNotice);
  }
  departureNotice.textContent = caravanDepartureCopy(caravanName);
  departureNotice.hidden = false;
  document.body.dataset.caravanDeparture = caravanName;
  if (departureTimer !== null) window.clearTimeout(departureTimer);
  departureTimer = window.setTimeout(() => {
    if (departureNotice) departureNotice.hidden = true;
    departureTimer = null;
  }, 15_000);
}

function lightLantern(intentionId: IntentionId, targetHook: number | null): void {
  if (demoMode && demoController) {
    // The Demo Caravan lights the visitor's own named lantern locally and
    // opens its live Ameen Window with no server round-trip.
    pendingLanternSource = lastPointer;
    const transition = demoController.lightLantern(intentionId, currentPrayerWindow, Date.now());
    applyDemoSandbox(transition.sandbox, transition.window.lanternId);
    applyAmeenWindow(transition.window);
    return;
  }
  pendingLanternSource = lastPointer;
  if (wsClient.connectionCount() === 0) {
    pendingLanternSource = null;
    showCalmNotice(COPY.lanternWallWarming);
    return;
  }
  wsClient.send({
    type: "light_lantern",
    intentionId,
    avatarStyle,
    prayerWindow: currentPrayerWindow,
    anonToken,
    ...(targetHook === null ? {} : { hookIndex: targetHook }),
  });
}

function applyLanternSync(
  hooks: (LanternOnWall | null)[],
  litHookIndex: number | null,
  board?: StationLantern[],
): void {
  lanternHooks = hooks;
  if (board) boardUi?.setLanterns(board);
  const wasLocalLight = pendingLanternSource !== null;
  stationScene.applyLanterns(hooks, litHookIndex, pendingLanternSource);
  pendingLanternSource = null;
  if (litHookIndex !== null) {
    lanternLitEvents += 1;
    document.body.dataset.lanternLitEvents = String(lanternLitEvents);
    document.body.dataset.lastLitHook = String(litHookIndex);
    document.body.dataset.lastLitLanternId = hooks[litHookIndex]?.id ?? "";
    // The visitor's own Light Lantern action sings one key-locked note. A
    // companion's light arrives as an Ameen Window instead, so it never doubles.
    if (wasLocalLight) {
      const lantern = hooks[litHookIndex];
      selfLitLanternId = lantern?.id ?? null;
      if (lantern?.intentionId) soundscape.playLanternLit(lantern.intentionId);
    }
  }
}

/**
 * Replace the active named Caravan lanterns and mirror them into the scene.
 * A lighting broadcast carries litLanternId so only the fresh lantern sparks.
 */
function syncCaravanLanterns(
  lanterns: CaravanLantern[],
  litLanternId: string | null = null,
): void {
  if (caravan) caravan = { ...caravan, lanterns };
  roadScene?.setLanterns(lanterns, litLanternId);
  document.body.dataset.caravanLanternCount = String(lanterns.length);
  document.body.dataset.caravanLanternIds = lanterns.map((lantern) => lantern.id).join(" ");
  const wasLocalLight = pendingLanternSource !== null;
  if (litLanternId !== null) {
    pendingLanternSource = null;
    caravanLanternLitEvents += 1;
    document.body.dataset.caravanLanternLitEvents = String(caravanLanternLitEvents);
    document.body.dataset.caravanLastLitLanternId = litLanternId;
    if (wasLocalLight) {
      const lantern = lanterns.find((entry) => entry.id === litLanternId);
      selfLitLanternId = lantern?.id ?? null;
      if (lantern) soundscape.playLanternLit(lantern.intentionId);
    }
  }
}

/** One writer for the projected in-scene lantern tap points. */
function syncCaravanLanternTargets(targets: CaravanSceneLanternTarget[]): void {
  document.body.dataset.caravanLanternPoints = JSON.stringify(
    targets.map((target) => ({
      id: target.id,
      x: Math.round(target.x * 10) / 10,
      y: Math.round(target.y * 10) / 10,
      radius: Math.round(target.radius * 10) / 10,
    })),
  );
}

/** The wall hook index of a lantern, or null when it already rests off the wall. */
function hookIndexForLantern(lanternId: string): number | null {
  const index = lanternHooks.findIndex((lantern) => lantern?.id === lanternId);
  return index >= 0 ? index : null;
}

/** One writer for the local re-kindling ledger and its calm state attributes. */
function recordRekindle(lanternId: string): void {
  rekindledEvents += 1;
  document.body.dataset.rekindledEvents = String(rekindledEvents);
  document.body.dataset.rekindledLanternId = lanternId;
}

/**
 * A quiet once-per-lantern Say Ameen from the inspect card or a board row.
 * It marks the local ledger, plays one re-kindling shimmer and never opens a
 * new Ameen Window (Spec #22 §29).
 */
function rekindleLantern(lantern: StationLantern): void {
  if (!ameenLedger.mark(lantern.id)) return;
  soundscape.playOlderLanternNote(lantern.intentionId);
  if (demoMode && demoController) {
    const reflow = demoController.rekindleLantern(lantern.id, Date.now());
    if (reflow) applyDemoSandbox(reflow.sandbox);
  } else if (wsClient.connectionCount() > 0) {
    wsClient.send({ type: "rekindle_lantern", lanternId: lantern.id });
  }
  if (mode === "caravan") {
    roadScene?.rekindleLantern(lantern.id);
  } else {
    stationScene.rekindleLantern(hookIndexForLantern(lantern.id));
  }
  recordRekindle(lantern.id);
  inspectUi?.markGiven(lantern.id);
  boardUi?.markGiven(lantern.id);
}

function applyRemoteRekindle(lanternId: string): void {
  if (mode === "caravan") {
    roadScene?.rekindleLantern(lanternId);
  } else {
    stationScene.rekindleLantern(hookIndexForLantern(lanternId));
  }
  inspectUi?.pulseRekindle(lanternId);
  recordRekindle(lanternId);
}

function openLanternBoard(): void {
  // The Station Lantern Board is a Station fixture only; the Caravan uses the
  // Kettle in its own flow and must never surface the Station board.
  if (mode !== "station") return;
  boardUi?.open();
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

function currentAmbientBed(): AmbientBedId {
  return ambientBedForScene(mode, sceneMode);
}

/**
 * The single writer for every observable audio state attribute. E2E asserts
 * these instead of reaching into Web Audio internals.
 */
function syncAudioChrome(): void {
  const audioState = soundscape.getState();
  const routing = resolveAudioRouting(audioState.preferences, {
    quietMode: audioState.quietMode,
    hideUi: hud?.isHidden() === true,
  });
  document.body.dataset.audioUnlocked = String(audioState.unlocked);
  document.body.dataset.audioContext = audioState.contextState ?? "none";
  document.body.dataset.audioBed = audioState.bed;
  document.body.dataset.audioTone = audioState.tone;
  document.body.dataset.audioMaster = audioState.preferences.masterSound;
  document.body.dataset.audioAmbience = audioState.preferences.sceneAmbience;
  document.body.dataset.audioResonance = audioState.preferences.socialResonance;
  document.body.dataset.audioChimes = String(routing.chimes);
  document.body.dataset.audioHum = String(routing.hum);
  document.body.dataset.audioAmbient = String(routing.ambient);
  document.body.dataset.audioCues = String(audioCueEvents);
}

/** Push the current preferences/scene into the engine, then repaint. */
function applyAudioSettings(): void {
  soundscape.setPreferences(audioPreferences);
  soundscape.setQuietMode(quietMode);
  soundscape.setHidden(hud?.isHidden() === true);
  soundscape.setScene(currentAmbientBed());
  syncAudioChrome();
}

function applyAtmosphereView(): void {
  const preview = getSessionPreview();
  const resolved = resolveAtmospherePreview(preview, currentLocalHour(), currentLunarAge());
  const uniforms = atmosphereUniforms(resolved.hour, resolved.lunarAge, {
    suhoorGlow: resolved.suhoorGlow,
    iftarGlow: resolved.iftarGlow,
  });

  stationScene.setAtmosphere(uniforms);
  roadScene?.setAtmosphere(uniforms);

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

  // The shared atmosphere keyframes classify the diurnal phase; audio never
  // carries its own hour-threshold table that could drift from the sky.
  soundscape.setTone(
    ambientToneForAtmosphere(
      evaluateAtmosphereKeyframes(uniforms.hour).name,
      uniforms.suhoorGlow,
      uniforms.iftarGlow,
    ),
  );
  syncAudioChrome();

  horizonPill.setPreview(resolved.preview, resetPreview);
}

function resetPreview(): void {
  resetSessionPreview();
  applyAtmosphereView();
}

let warmthPulses = 0;
let lastLocalTeaAt = Number.NEGATIVE_INFINITY;

/** Ignore our own server echo: the tap already rippled optimistically. */
const TEA_ECHO_GUARD_MS = 200;

/**
 * The upper-middle pill is a HUD layer: Hide UI hides it, while the diegetic
 * kettle fixture and its glint stay reachable. The Pour Card is a sheet, so it
 * never depends on the pill being on screen.
 */
function updateWelcomeKettlePillVisibility(): void {
  const visible =
    mode === "caravan" && welcomeKettle.tier !== "idle" && hud?.isHidden() !== true;
  kettlePill?.setVisible(visible);
  syncAmeenLayout();
}

/** One writer for the member's own qualitative warmth across pill, card and VFX. */
function applyWelcomeKettle(next: WelcomeKettleState): void {
  welcomeKettle = next;
  document.body.dataset.kettleTier = next.tier;
  kettlePill?.render(next);
  kettleSheet?.setKettle(next);
  roadScene?.setKettleTier(next.tier);
  updateWelcomeKettlePillVisibility();
}

function updateGlint(): void {
  const show = hud?.isHidden() === true && !isAnySheetOpen();

  const inCaravan = mode === "caravan";
  const inCampsite = inCaravan && sceneMode === "campsite";
  glint?.update(inCaravan ? lastRoadSelfTarget : lastSelfTarget, show);
  teaGlint?.update(inCaravan ? lastRoadTeaTarget : lastTeaTrayTarget, show);
  const selfResting = roadMemberTargets.some((target) => target.isSelf && target.resting);
  howdahGlint?.update(
    inCaravan && !inCampsite && !selfResting ? lastRoadHowdahTarget : null,
    inCaravan && !inCampsite && show,
  );
  lanternGlint?.update(
    inCaravan ? null : chooseLanternGlintTarget(lanternTargets),
    !inCaravan && show,
  );
  lanternStandGlint?.update(inCaravan ? null : lastLanternStandTarget, !inCaravan && show);
  caravanLanternGlint?.update(
    inCaravan && lastRoadLanternTarget
      ? {
          hookIndex: -1,
          x: lastRoadLanternTarget.x,
          y: lastRoadLanternTarget.y,
          radius: lastRoadLanternTarget.radius,
          lit: false,
          kind: "alcove",
        }
      : null,
    inCaravan && show,
  );
  // The Welcome Kettle has a fixture in both scenes: the Campsite tripod and
  // the brass travel kettle slung from the road Howdah.
  kettleGlint?.update(inCaravan ? lastKettleTarget : null, inCaravan && show);
}

function updateHospitalityDataset(): void {
  document.body.dataset.quietBuffered = String(hospitality.size());
}

/** Any bottom sheet, the Lantern Board or the inspect card is up. */
function isAnySheetOpen(): boolean {
  return (
    avatarSheet?.isOpen() === true ||
    stationSheet?.isOpen() === true ||
    atmosphereSheet?.isOpen() === true ||
    authSheet?.isOpen() === true ||
    caravans?.isOpen() === true ||
    boardUi?.isOpen() === true ||
    inspectUi?.isOpen() === true ||
    kettleSheet?.isOpen() === true
  );
}

/**
 * Single source of truth for sheet chrome. It writes `data-sheet-open` once for
 * every sheet callback and keeps the Ameen Window clear of all open bottom
 * sheets (Caravan sheets included) and of the 8-icon wheel. Sheets lift their
 * bottom edge; the wheel gets the window stacked above it.
 */
function syncAmeenLayout(): void {
  const sheetOpen = isAnySheetOpen();
  const wheelOpen = wheel?.isOpen() === true;
  const inspectOpen = inspectUi?.isOpen() === true;
  document.body.dataset.sheetOpen = String(sheetOpen);
  document.body.dataset.wheelOpen = String(wheelOpen);
  document.body.classList.toggle("ameen-sheet-open", sheetOpen);
  document.body.classList.toggle("ameen-wheel-open", wheelOpen);
  document.body.classList.toggle("inspect-open", inspectOpen);
  // The scene pill and dock are one thumb-zone unit and recede together.
  document.body.classList.toggle("dock-receded", sheetOpen || wheelOpen);
  syncDirectorVisibility();
}

/**
 * The Director is a recording instrument, not part of the app: it folds away
 * with the HUD and whenever a sheet or the wheel owns the screen, because its
 * corner would otherwise sit on a sheet's own close button.
 */
function syncDirectorVisibility(): void {
  directorDrawer?.setHidden(
    hud?.isHidden() === true || isAnySheetOpen() || wheel?.isOpen() === true,
  );
}

/**
 * Remaining time from the worker-authored span minus locally elapsed monotonic
 * time, so client/server clock skew cannot shorten or stretch the ~9 s window.
 */
function remainingAmeenMs(active: AmeenWindowState): number {
  return Math.max(0, ameenWindowDurationMs(active) - (performance.now() - activeAmeenReceivedAt));
}

/**
 * Show the live collective pause, or hide it in Quiet Mode or for a lantern
 * this visitor already answered. Suppression is silent and carries zero guilt.
 * This is the only writer of `data-ameen-suppressed`.
 */
function applyAmeenWindow(next: AmeenWindowState | null): void {
  if (next === null) {
    activeAmeenWindow = null;
    document.body.dataset.ameenSuppressed = "false";
    ameen?.dismiss();
    return;
  }

  if (activeAmeenWindow?.id !== next.id) {
    activeAmeenWindow = next;
    activeAmeenReceivedAt = performance.now();
    // A live Ameen Window sings in one fixed key-locked scale. The engine
    // coalesces neighbouring pulses inside ~120 ms into one swelling chord.
    // The visitor's own fresh lantern already sang its one note above, so its
    // own window stays visually warm without stacking a second cue.
    if (next.lanternId !== selfLitLanternId) {
      soundscape.playAmeenWave(next.intentionId, ameenPulseCountForTier(next.resonanceTier));
    }
  }

  if (quietMode) {
    ameen?.dismiss();
    document.body.dataset.ameenSuppressed = "true";
    return;
  }

  document.body.dataset.ameenSuppressed = "false";
  if (ameenLedger.has(next.lanternId)) {
    ameen?.dismiss();
    return;
  }
  ameen?.show(next, remainingAmeenMs(next));
}

type AmeenSocketMessage =
  | { type: "ameen_window"; window: AmeenWindowState | null }
  | { type: "ameen_resonance"; resonanceTier: number };

/**
 * One shared handler for the collective pause in both rooms: the Courtyard and
 * the Caravan differ only in which scene pulses its warmth.
 */
function applyAmeenMessage(
  message: AmeenSocketMessage,
  pulse: (resonanceTier: number) => void,
): void {
  if (message.type === "ameen_window") {
    applyAmeenWindow(message.window);
    return;
  }

  // Collective taps swell the same chord; the engine coalesces bursts.
  if (activeAmeenWindow !== null) {
    soundscape.playAmeenWave(
      activeAmeenWindow.intentionId,
      ameenPulseCountForTier(message.resonanceTier),
    );
  }
  // Quiet Mode already recorded the window as suppressed when it arrived; a
  // later resonance simply stays silent rather than touching that attribute.
  if (quietMode || activeAmeenWindow === null) return;
  ameen?.updateResonance(message.resonanceTier);
  pulse(message.resonanceTier);
}

function showHospitality(label: string): void {
  document.body.dataset.hospitality = label;
  toast.show(label);
}

function pulseWarmth(label?: string): void {
  (mode === "caravan" && roadScene ? roadScene : stationScene).pulseWarmth();
  warmthPulses += 1;
  document.body.dataset.warmthPulses = String(warmthPulses);
  ripple.classList.remove("is-active");
  void ripple.offsetWidth;
  ripple.classList.add("is-active");
  if (label) showHospitality(label);
}

/** The purely local tea moment: chime and warmth, no room broadcast. */
function passTeaLocally(): void {
  lastLocalTeaAt = performance.now();
  soundscape.playTeaTriad("local");
  pulseWarmth(COPY.teaShared);
}

function passTea(): void {
  // One tap, no target-picking: fire-and-forget to the Courtyard or Caravan.
  passTeaLocally();
  wsClient.send({ type: "pass_tea" });
}

/**
 * A companion's Pass Tea & Dates. Our own optimistic tap already rippled; only
 * companions' pulses need fresh feedback. Quiet Mode holds theirs silently.
 */
function receiveTeaRipple(): void {
  if (performance.now() - lastLocalTeaAt < TEA_ECHO_GUARD_MS) return;
  soundscape.playTeaTriad("incoming");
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

/** Pour this member's own waiting cup: clear it calmly and bloom the steam. */
function pourKettle(): void {
  if (demoMode && demoController) {
    demoController.pourKettle();
  } else if (wsClient.connectionCount() > 0) {
    wsClient.send({ type: "pour_kettle" });
  }
  applyWelcomeKettle(idleWelcomeKettleState());
  soundscape.playPourCup();
  roadScene?.pulseKettleBloom();
  kettleBloomEvents += 1;
  document.body.dataset.kettleBlooms = String(kettleBloomEvents);
  pulseWarmth(COPY.pouredCup);
}

function releaseHospitality(): void {
  const events = hospitality.release();
  events.forEach((event: HospitalityEvent, index) => {
    window.setTimeout(() => pulseWarmth(event.label), index * 450);
  });
  updateHospitalityDataset();
}

function updateWsDataset(): void {
  document.body.dataset.wsMode = wsClient.mode() ?? "none";
  document.body.dataset.wsConnections = String(wsClient.connectionCount());
}

function updateSelfAppearanceEverywhere(): void {
  stationScene.updateSelfAppearance(avatarStyle, avatarState, quietMode);
  roadScene?.updateSelfAppearance(avatarStyle, avatarState, quietMode);
}

function applySelfCaravanAppearance(): void {
  if (mode !== "caravan" || !caravan || !caravanSelfId) return;
  if (demoMode && demoController) {
    const sandbox = demoController.updateSelf(
      avatarStyle,
      avatarState,
      quietMode,
      demoVisitorDisplayName(signedInUser?.displayName),
    );
    applyDemoSandbox(sandbox);
    return;
  }
  caravan = {
    ...caravan,
    members: caravan.members.map((member) =>
      member.userId === caravanSelfId
        ? { ...member, avatarState, avatarStyle, quietMode }
        : member,
    ),
  };
  renderCaravanPresence(caravan);
  roadScene?.applyCaravan(caravan, caravanSelfId);
  caravans?.refresh(caravan);
}

function updateCaravanLabels(): void {
  caravanLabels?.update(roadMemberTargets, {
    showNames: showCaravanNames,
    hideUi: hud?.isHidden() === true,
  });
}

function updateCaravanMemberDatasets(): void {
  const online = roadMemberTargets.filter((target) => target.online).length;
  const away = roadMemberTargets.length - online;
  document.body.dataset.caravanOnlineCount = String(online);
  document.body.dataset.caravanAwayCount = String(away);
  document.body.dataset.caravanLayering = JSON.stringify(
    roadMemberTargets.map((target) => ({
      name: target.displayName,
      online: target.online,
      lane: target.lane,
      resting: target.resting,
      avatarState: target.avatarState,
    })),
  );
  document.body.dataset.caravanMemberPoints = JSON.stringify(
    roadMemberTargets.map((target) => ({
      name: target.displayName,
      x: Math.round(target.x * 10) / 10,
      y: Math.round(target.y * 10) / 10,
      online: target.online,
      lane: target.lane,
      resting: target.resting,
    })),
  );
}

function applyBiomeChrome(): void {
  document.body.dataset.biomeId = biomeId;
  document.body.dataset.biomeName = CARAVAN_BIOMES[biomeId].name;
  document.body.dataset.caravanTargetHorizon = CARAVAN_TARGET_HORIZON.toFixed(2);
  document.body.dataset.showCaravanNames = String(showCaravanNames);
}

/** Scene chrome is local only; it never travels to CaravanDO or other members. */
function applySceneChrome(): void {
  document.body.dataset.sceneMode = sceneMode;
  document.body.dataset.caravanScene = mode === "caravan" ? sceneMode : "none";
  sceneSwitch?.setVisible(mode === "caravan");
}

function setSceneMode(next: SceneMode): void {
  if (next === sceneMode) {
    sceneSwitch?.setMode(next);
    applySceneChrome();
    return;
  }
  sceneMode = next;
  saveSceneMode(next);
  sceneSwitch?.setMode(next);
  applySceneChrome();
  roadScene?.setSceneMode(next);
  if (mode === "caravan") updateCaravanLabels();
  applyAudioSettings();
}

function setBiomeId(next: BiomeId): void {
  biomeId = next;
  saveBiomeId(next);
  applyBiomeChrome();
  if (mode === "caravan") ensureRoadScene().setBiome(next);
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
  updateSelfAppearanceEverywhere();
  wsClient.send({ type: "update_state", avatarState: next });
  applySelfCaravanAppearance();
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
  updateSelfAppearanceEverywhere();
  wsClient.send({ type: "update_style", avatarStyle: next });
  applySelfCaravanAppearance();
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
  updateSelfAppearanceEverywhere();
  wsClient.send({ type: "update_quiet", quietMode: next });
  applySelfCaravanAppearance();

  if (quietMode) {
    toast.hide();
    // Funnel the state change through the one writer so suppression stays in
    // step with the active window instead of drifting between handlers.
    applyAmeenWindow(activeAmeenWindow);
    updateHospitalityDataset();
  } else {
    releaseHospitality();
    // Leave Quiet Mode cleanly: a window that arrived while quiet resurfaces
    // with its true remaining span, one already elapsed stays calmly gone.
    if (activeAmeenWindow && remainingAmeenMs(activeAmeenWindow) > 1_000) {
      applyAmeenWindow(activeAmeenWindow);
    } else {
      applyAmeenWindow(null);
    }
  }
  updateGlint();
  applyAudioSettings();
}

function openAvatarSheet(): void {
  avatarSheet?.open();
}

/** Screen-space distance from a point to a tap target, or Infinity. */
function distanceToTarget(target: DiegeticHitTarget | null, clientX: number, clientY: number): number {
  return target ? Math.hypot(clientX - target.x, clientY - target.y) : Number.POSITIVE_INFINITY;
}

/**
 * A diegetic glint may sit near a named Caravan lantern. Resolve by nearest
 * centre: whichever target owns the tap wins, so a lantern only intercepts a
 * glint tap when the lantern itself is the closer thing under the thumb.
 */
function openCaravanLanternAt(
  clientX: number,
  clientY: number,
  fixtureTarget: DiegeticHitTarget | null = null,
): boolean {
  if (mode !== "caravan") return false;
  const hit = roadScene?.lanternHitAt(clientX, clientY) ?? null;
  if (!hit) return false;
  if (hit.distance >= distanceToTarget(fixtureTarget, clientX, clientY)) return false;
  inspectUi?.open(hit.lantern, { board: false, caravan: true });
  return true;
}

function ensureRoadScene(): CaravanRoadScene {
  if (roadScene) return roadScene;
  roadScene = createCaravanRoadScene(caravanCanvas, {
    artMode: avatarArtParam,
    onSelfTarget(target) {
      lastRoadSelfTarget = target;
      updateGlint();
    },
    onTeaTarget(target) {
      lastRoadTeaTarget = target;
      updateGlint();
    },
    onLanternTarget(target) {
      lastRoadLanternTarget = target;
      updateGlint();
    },
    onHowdahTarget(target) {
      lastRoadHowdahTarget = target;
    },
    onKettleTarget(target) {
      lastKettleTarget = target;
      updateGlint();
    },
    onTentTarget(target) {
      lastTentTarget = target;
      updateGlint();
    },
    onMemberTargets(targets) {
      roadMemberTargets = targets;
      updateCaravanMemberDatasets();
      updateCaravanLabels();
    },
    onLanternTargets(targets) {
      syncCaravanLanternTargets(targets);
    },
  });
  roadScene.setBiome(biomeId);
  return roadScene;
}

function activeTentTarget(): DiegeticHitTarget | null {
  return sceneMode === "campsite" ? lastTentTarget : null;
}

const stationScene = createCourtyardScene(canvas, {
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
  onLanternStandTarget(target) {
    lastLanternStandTarget = target;
    document.body.dataset.lanternStandPoint = target
      ? JSON.stringify({
          x: Math.round(target.x * 10) / 10,
          y: Math.round(target.y * 10) / 10,
          radius: Math.round(target.radius * 10) / 10,
        })
      : "";
    updateGlint();
  },
});

const authClient = createAuthClient();

const presenceRoot = document.createElement("aside");
presenceRoot.className = "caravan-presence";
presenceRoot.dataset.testid = "caravan-presence";
presenceRoot.hidden = true;
stageRoot.insertBefore(presenceRoot, hudRoot);

function renderCaravanPresence(snapshot: CaravanSnapshot): void {
  const badge = document.createElement("div");
  badge.className = "caravan-presence__badge";
  const eyebrow = document.createElement("span");
  eyebrow.className = "caravan-presence__eyebrow";
  eyebrow.textContent = COPY.caravanMode;
  const title = document.createElement("span");
  title.className = "caravan-presence__title";
  title.dataset.testid = "caravan-place-name";
  title.textContent = snapshot.name;
  appendNodes(badge, eyebrow, title);

  const list = document.createElement("div");
  list.className = "caravan-presence__members";
  list.dataset.testid = "caravan-member-list";

  for (const member of snapshot.members) {
    const chip = document.createElement("div");
    chip.className = "caravan-member";
    chip.dataset.testid = "caravan-member";
    chip.dataset.online = String(member.online);
    chip.dataset.keeper = String(member.isKeeper);
    chip.dataset.self = String(member.userId === caravanSelfId);

    const silhouette = document.createElement("span");
    silhouette.className = "caravan-member__silhouette";
    silhouette.setAttribute("aria-hidden", "true");
    silhouette.style.background = AVATAR_PALETTES[member.avatarStyle.paletteId].trim;

    const copy = document.createElement("span");
    copy.className = "caravan-member__copy";
    const name = document.createElement("span");
    name.className = "caravan-member__name";
    name.textContent = member.isKeeper ? `${member.displayName} · Keeper` : member.displayName;
    const state = document.createElement("span");
    state.className = "caravan-member__state";
    state.textContent = AVATAR_STATE_META[member.avatarState].label;
    appendNodes(copy, name, state);

    appendNodes(chip, silhouette, copy);
    list.appendChild(chip);
  }

  const children: Node[] = [badge, list];

  const handoff = snapshot.pendingKeeperHandoff;
  if (handoff && handoff.targetUserId === caravanSelfId) {
    const card = document.createElement("section");
    card.className = "caravan-handoff";
    card.dataset.testid = "caravan-handoff";
    const heading = document.createElement("p");
    heading.className = "caravan-handoff__title";
    heading.textContent = CARAVAN_COPY.keeperOfferTitle;
    const copy = document.createElement("p");
    copy.className = "caravan-handoff__hint";
    copy.textContent = CARAVAN_COPY.keeperOfferHint;
    const actions = document.createElement("div");
    actions.className = "caravan-handoff__actions";
    const accept = document.createElement("button");
    accept.type = "button";
    accept.className = "caravan-submit";
    accept.dataset.testid = "caravan-handoff-accept";
    accept.textContent = CARAVAN_COPY.keeperOfferAccept;
    const decline = document.createElement("button");
    decline.type = "button";
    decline.className = "caravan-submit caravan-submit--quiet";
    decline.dataset.testid = "caravan-handoff-decline";
    decline.textContent = CARAVAN_COPY.keeperOfferDecline;
    const error = document.createElement("p");
    error.className = "caravan-error";
    error.dataset.testid = "caravan-handoff-error";

    const answer = async (acceptOffer: boolean): Promise<void> => {
      error.textContent = "";
      accept.disabled = true;
      decline.disabled = true;
      const result = await caravanClient.respondHandoff(acceptOffer);
      accept.disabled = false;
      decline.disabled = false;
      if (!result.ok) {
        error.textContent = CARAVAN_COPY.keeperOfferFailed;
        return;
      }
      setCaravanSnapshot(result.value);
    };
    accept.addEventListener("click", () => void answer(true));
    decline.addEventListener("click", () => void answer(false));

    appendNodes(actions, accept, decline);
    appendNodes(card, heading, copy, actions, error);
    children.push(card);
  }

  const invite = document.createElement("button");
  invite.type = "button";
  invite.className = "caravan-presence__invite";
  if (demoMode) {
    // A Demo Caravan has no real invite; offer the Start or Join sheet instead.
    invite.dataset.testid = "caravan-demo-open-start";
    invite.textContent = CARAVAN_COPY.startJoinTitle;
    invite.addEventListener("click", () => caravans?.openStartOrJoin());
  } else {
    invite.dataset.testid = "caravan-invite-open";
    invite.textContent = CARAVAN_COPY.inviteTitle;
    invite.addEventListener("click", () => void openInviteDrawer());
  }

  children.push(invite);
  presenceRoot.replaceChildren(...children);

  document.body.dataset.caravanId = snapshot.caravanId;
  document.body.dataset.caravanName = snapshot.name;
  document.body.dataset.caravanMembers = snapshot.members.map((member) => member.displayName).join("|");
  document.body.dataset.caravanSelf = caravanSelfId ?? "";
}

/** Commit a snapshot that the drawer already rendered itself. */
function commitCaravanSnapshot(next: CaravanSnapshot, litLanternId: string | null = null): void {
  caravan = next;
  if (mode === "caravan") hud?.setPlace(next.name, COPY.caravanMode);
  renderCaravanPresence(next);
  syncCaravanLanterns(next.lanterns, litLanternId);
}

/** Live snapshot: update the scene chrome and any open drawer together. */
function setCaravanSnapshot(next: CaravanSnapshot): void {
  commitCaravanSnapshot(next);
  caravans?.refresh(next);
}

function handleCaravanDeparture(caravanName: string): void {
  if (signedInUser) {
    signedInUser = { ...signedInUser, caravanId: null };
    authSheet?.setAuth(signedInUser);
  }
  showCaravanDeparture(caravanName);
}

type CaravanStateId = "none" | "connecting" | "connected" | "reconnecting" | "demo";

/** The single writer for the Caravan socket/scene state attribute. */
function setCaravanState(next: CaravanStateId): void {
  document.body.dataset.caravanState = next;
}

function applyModeChrome(next: ModeId): void {
  if (mode !== next) {
    // A collective pause belongs to the room that opened it.
    activeAmeenWindow = null;
    ameen?.dismiss();
  }
  mode = next;
  document.body.dataset.mode = next;
  applySceneChrome();
  dock.setMode(next);
  // The Station never carries another room's waiting kettle. A later Caravan
  // welcome restores only that member's own pending warmth.
  if (next !== "caravan") applyWelcomeKettle(idleWelcomeKettleState());
  // Caravan never carries the Station Lantern Board or its inspect card.
  if (next === "caravan") {
    boardUi?.close();
    inspectUi?.close();
  } else {
    kettleSheet?.close();
  }
  hud?.setMode(next);
  updateWelcomeKettlePillVisibility();
  if (next === "caravan" && caravan) {
    hud?.setPlace(caravan.name, COPY.caravanMode);
  }
  presenceRoot.hidden = next !== "caravan";
  if (next !== "caravan") {
    setCaravanState("none");
    document.body.dataset.caravanOnlineCount = "0";
    document.body.dataset.caravanAwayCount = "0";
    document.body.dataset.caravanLayering = "[]";
    document.body.dataset.caravanMemberPoints = "[]";
    document.body.dataset.caravanLanternCount = "0";
    document.body.dataset.caravanLanternIds = "";
    document.body.dataset.caravanLanternPoints = "[]";
    document.body.dataset.caravanLanternLitEvents = "0";
    document.body.dataset.caravanLastLitLanternId = "";
    caravanLabels?.update([], { showNames: false, hideUi: true });
    caravanLabels?.clearHint();
  } else {
    updateCaravanLabels();
  }
  applyAudioSettings();
}

function applyAuth(next: AuthUser | null): void {
  signedInUser = next;
  document.body.dataset.authState = next ? "signed-in" : "anonymous";
  document.body.dataset.displayNameSet = String(next?.displayName != null);
  hud?.setAuth(next !== null);
  authSheet?.setAuth(next);
  caravans?.setSignedIn(next !== null);

  if (!next) {
    caravans?.close();
    pendingStartOrJoin = false;
    caravan = null;
    caravanSelfId = null;
    // An explicit sign-out drops the invite the visitor arrived with; the
    // /join flow only keeps it across the sign-in it asks for.
    pendingJoinCode = null;
    if (mode === "caravan") enterStation();
    return;
  }

  if (pendingJoinCode && authSheet?.isOpen() !== true && caravans?.isOpen() !== true) {
    void caravans?.openPreview(pendingJoinCode);
  }
}

document.body.dataset.authState = "anonymous";
document.body.dataset.displayNameSet = "false";
document.body.dataset.mode = "station";

hud = createTopHud(hudRoot, {
  quietMode,
  showNames: showCaravanNames,
  onQuietToggle(next) {
    setQuietMode(next);
  },
  onNamesToggle(next) {
    showCaravanNames = next;
    saveShowCaravanNames(next);
    document.body.dataset.showCaravanNames = String(next);
    hud?.setNamesVisible(next);
    updateCaravanLabels();
  },
  onHiddenChange(hidden) {
    document.body.dataset.hideUi = String(hidden);
    soundscape.setHidden(hidden);
    syncAudioChrome();
    updateGlint();
    updateCaravanLabels();
    updateWelcomeKettlePillVisibility();
    syncDirectorVisibility();
  },
  onPlaceClick() {
    if (mode === "caravan") {
      if (demoMode) {
        caravans?.openStartOrJoin();
        return;
      }
      void openInviteDrawer();
      return;
    }
    stationSheet?.toggle();
  },
  onAtmosphereClick() {
    atmosphereSheet?.toggle();
  },
  onAccount() {
    authSheet?.open();
  },
  onModeSelect(next) {
    switchMode(next);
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
  onHorizonModeChange(modeValue, withinMinutes) {
    horizonPillMode = modeValue;
    horizonPillWithinMinutes = withinMinutes;
    saveHorizonPillMode(modeValue);
    saveHorizonPillWithinMinutes(withinMinutes);
    horizonPill.setOptions({ mode: modeValue, withinMinutes });
    document.body.dataset.horizonMode = modeValue;
    document.body.dataset.horizonWithin = String(withinMinutes);
    refreshClockView();
  },
  onOpenChange() {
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
  onOpenChange() {
    syncAmeenLayout();
    updateGlint();
  },
});

wheel = createIntentionWheel(sheetRoot, {
  onLight(intentionId, targetHookIndex) {
    lightLantern(intentionId, targetHookIndex);
  },
  onOpenChange() {
    syncAmeenLayout();
    updateGlint();
  },
});

boardUi = createLanternBoard(sheetRoot, {
  onLightLantern() {
    wheel?.open(null);
  },
  onInspect(lantern) {
    boardUi?.close();
    inspectUi?.open(lantern);
  },
  onSayAmeen(lantern) {
    rekindleLantern(lantern);
  },
  hasGivenAmeen(lanternId) {
    return ameenLedger.has(lanternId);
  },
  onOpenChange() {
    if (boardUi?.isOpen()) inspectUi?.close();
    syncAmeenLayout();
    updateGlint();
  },
});

inspectUi = createLanternInspect(sheetRoot, {
  onOpenBoard() {
    openLanternBoard();
  },
  onSayAmeen(lantern) {
    rekindleLantern(lantern);
  },
  hasGivenAmeen(lanternId) {
    return ameenLedger.has(lanternId);
  },
  onOpenChange() {
    syncAmeenLayout();
    updateGlint();
  },
});

ameen = createAmeenWindow(ameenRoot, {
  onSayAmeen(next) {
    // One visitor answers each lantern once; the local ledger survives reloads.
    if (!ameenLedger.mark(next.lanternId)) return;
    if (demoMode) {
      // A Demo Caravan has no socket, so the collective response is simulated
      // locally: warmth, a re-kindling shimmer and the same key-locked wave.
      roadScene?.pulseAmeen(2);
      roadScene?.rekindleLantern(next.lanternId);
      soundscape.playAmeenWave(next.intentionId, 2);
      recordRekindle(next.lanternId);
      inspectUi?.markGiven(next.lanternId);
      return;
    }
    wsClient.send({ type: "say_ameen", windowId: next.id, lanternId: next.lanternId });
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
    if (!open && caravans?.isOpen() !== true) {
      if (pendingStartOrJoin) {
        pendingStartOrJoin = false;
        caravans?.openStartOrJoin();
      } else if (pendingJoinCode) {
        void caravans?.openPreview(pendingJoinCode);
      }
    }
  },
});

caravans = createCaravanSheets(sheetRoot, {
  client: caravanClient,
  isSignedIn: () => signedInUser !== null,
  getSelfUserId: () => caravanSelfId,
  onCaravanUpdated(next) {
    if (!caravan) return;
    commitCaravanSnapshot(next);
  },
  onCaravanEntered(next) {
    pendingJoinCode = null;
    pendingStartOrJoin = false;
    if (window.location.pathname.startsWith("/join/")) {
      window.history.replaceState({}, "", "/");
    }
    if (signedInUser) {
      signedInUser = { ...signedInUser, caravanId: next.caravanId };
      authSheet?.setAuth(signedInUser);
    }
    enterCaravan(next);
  },
  onEnterStation() {
    pendingJoinCode = null;
    pendingStartOrJoin = false;
    if (window.location.pathname.startsWith("/join/")) {
      window.history.replaceState({}, "", "/");
    }
    enterStation();
  },
  onStartOwn() {
    pendingJoinCode = null;
    if (window.location.pathname.startsWith("/join/")) {
      window.history.replaceState({}, "", "/");
    }
    if (signedInUser) caravans?.openStartOrJoin();
    else authSheet?.open();
  },
  onOpenAuth(code) {
    pendingJoinCode = code;
    authSheet?.open();
  },
  onDemoCaravan() {
    pendingJoinCode = null;
    if (window.location.pathname.startsWith("/join/")) {
      window.history.replaceState({}, "", "/");
    }
    enterDemoCaravan();
  },
  onRequireSignIn() {
    pendingStartOrJoin = true;
    authSheet?.open();
  },
  getBiomeId() {
    return biomeId;
  },
  onBiomeChange(next) {
    setBiomeId(next);
  },
  onOpenChange() {
    syncAmeenLayout();
    updateGlint();
  },
});

sceneSwitch = createSceneSwitch(dockRoot, {
  mode: sceneMode,
  onChange(next) {
    setSceneMode(next);
  },
});

kettleSheet = createKettleSheet(sheetRoot, {
  onPour() {
    pourKettle();
  },
  onOpenChange(open) {
    kettlePill?.setExpanded(open);
    syncAmeenLayout();
    updateGlint();
  },
  fallbackFocus() {
    return dock.kettleButton();
  },
});

kettlePill = createWelcomeKettlePill(hudRoot, {
  onOpen() {
    kettleSheet?.open();
  },
});
kettlePill.render(welcomeKettle);

const dock = createBottomDock(dockRoot, {
  state: avatarState,
  onAvatarState: openAvatarSheet,
  onPassTea: passTea,
  onLight() {
    wheel?.open(null);
  },
  onBoard: openLanternBoard,
  onKettle() {
    kettleSheet?.open();
  },
});

atmosphereSheet = createAtmosphereSheet(sheetRoot, {
  getState: getSessionPreview,
  getAudioPreferences() {
    return audioPreferences;
  },
  onAudioPreferencesChange(next) {
    audioPreferences = isAudioPreferences(next) ? next : { ...DEFAULT_AUDIO_PREFERENCES };
    saveAudioPreferences(audioPreferences);
    applyAudioSettings();
  },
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
  onOpenChange() {
    syncAmeenLayout();
    updateGlint();
  },
});

glint = createDiegeticGlint(
  diegeticRoot,
  (event) => {
    if (
      openCaravanLanternAt(
        event.clientX,
        event.clientY,
        mode === "caravan" ? lastRoadSelfTarget : lastSelfTarget,
      )
    ) {
      return;
    }
    openAvatarSheet();
  },
);
lanternGlint = createLanternGlint(diegeticRoot, (hookIndex) => wheel?.open(hookIndex));
lanternStandGlint = createDiegeticGlint(diegeticRoot, openLanternBoard, {
  testId: "lantern-stand-glint",
  label: COPY.lanternStand,
  className: "diegetic-glint--board",
});
caravanLanternGlint = createLanternGlint(
  diegeticRoot,
  (_hookIndex, event) => {
    if (openCaravanLanternAt(event.clientX, event.clientY, lastRoadLanternTarget)) return;
    wheel?.open(null);
  },
  {
    testId: "caravan-lantern-glint",
    label: "Light a Dua Lantern for the Caravan",
  },
);
teaGlint = createDiegeticGlint(
  diegeticRoot,
  (event) => {
    if (
      openCaravanLanternAt(
        event.clientX,
        event.clientY,
        mode === "caravan" ? lastRoadTeaTarget : lastTeaTrayTarget,
      )
    ) {
      return;
    }
    passTea();
  },
  {
    testId: "tea-tray-glint",
    label: "Pass Tea & Dates",
    className: "diegetic-glint--tea",
  },
);
howdahGlint = createDiegeticGlint(
  diegeticRoot,
  (event) => {
    if (openCaravanLanternAt(event.clientX, event.clientY, lastRoadHowdahTarget)) return;
    openAvatarSheet();
  },
  {
    testId: "howdah-glint",
    label: "Open Avatar State",
  },
);
kettleGlint = createDiegeticGlint(
  diegeticRoot,
  (event) => {
    if (openCaravanLanternAt(event.clientX, event.clientY, lastKettleTarget)) return;
    kettleSheet?.open();
  },
  {
    testId: "kettle-glint",
    label: COPY.kettleTitle,
    className: "diegetic-glint--kettle",
  },
);
caravanLabels = createCaravanLabels(stageRoot);
updateGlint();

// The Director Drawer is mounted only for ?demo=1, so an ordinary visit has no
// trigger, no panel and no DOM leak whatsoever.
if (isDirectorDrawerEnabled(window.location.search)) {
  directorDrawer = createDirectorDrawer(document.body, {
    onAmeen() {
      directorCueAmeen();
    },
    onPassTea() {
      // The Director is a recording instrument: cue the local warmth ripple
      // without broadcasting tea or warming real members' kettles.
      passTeaLocally();
    },
    onRefillKettle() {
      directorRefillKettle();
    },
    onHop(target) {
      directorHop(target);
    },
    onOpenChange() {
      syncAmeenLayout();
      updateGlint();
    },
  });
  directorDrawer.setHidden(hud?.isHidden() === true);
}

syncDemoChrome();
document.body.dataset.avatarState = avatarState;
document.body.dataset.avatarStyle = JSON.stringify(avatarStyle);
document.body.dataset.quietMode = String(quietMode);
applyBiomeChrome();
applySceneChrome();
document.body.dataset.quietBuffered = "0";
document.body.dataset.sheetOpen = "false";
document.body.dataset.wheelOpen = "false";
document.body.dataset.hideUi = String(loadHideUi());
document.body.dataset.lanternHookPoints = "[]";
document.body.dataset.lanternStandPoint = "";
document.body.dataset.litLanterns = "0";
document.body.dataset.lanternLitEvents = "0";
document.body.dataset.lastLitHook = "";
document.body.dataset.lastLitLanternId = "";
document.body.dataset.boardOpen = "false";
document.body.dataset.boardRows = "0";
document.body.dataset.boardCount = "0";
document.body.dataset.inspectOpen = "false";
document.body.dataset.inspectLanternId = "";
document.body.dataset.rekindledEvents = "0";
document.body.dataset.rekindledLanternId = "";
document.body.dataset.kettleTier = "idle";
document.body.dataset.kettleBlooms = "0";
document.body.dataset.caravanLanternCount = "0";
document.body.dataset.caravanLanternIds = "";
document.body.dataset.caravanLanternPoints = "[]";
document.body.dataset.caravanLanternLitEvents = "0";
document.body.dataset.caravanLastLitLanternId = "";
document.body.dataset.warmthPulses = "0";
document.body.dataset.ameenVisible = "false";
document.body.dataset.ameenHeld = "false";
document.body.dataset.ameenWindowId = "";
document.body.dataset.ameenLanternId = "";
document.body.dataset.ameenResonanceTier = "0";
document.body.dataset.ameenSuppressed = "false";
syncAudioChrome();

// The first pointerdown or keydown anywhere is the unlock gesture. It is
// deliberately silent: the ambient beds fade in over ~1.8 s with no modal,
// banner, gate or console warning if the browser kept the context suspended.
const removeUnlockGesture = (): void => {
  document.removeEventListener("pointerdown", unlockAudio, true);
  document.removeEventListener("keydown", unlockAudio, true);
};
const unlockAudio = (): void => {
  void soundscape.unlock().then((unlocked) => {
    // Both gesture listeners go away together once audio truly runs.
    if (unlocked) removeUnlockGesture();
    applyAudioSettings();
  });
};

// A later mobile sleep can suspend the context again; the next interaction or
// a return to the visible tab resumes it without any prompt or banner.
const resumeAudio = (): void => {
  const state = soundscape.getState();
  // Only revive a context that already exists: never create one before the
  // visitor's first gesture, or the browser opens it suspended.
  if (state.unlocked || state.contextState === null || state.contextState === "closed") return;
  void soundscape.unlock().then(() => applyAudioSettings());
};
const resumeAudioWhenVisible = (): void => {
  if (document.visibilityState === "visible") resumeAudio();
};
const resumeAudioAfterRestore = (event: PageTransitionEvent): void => {
  // A normal load also fires pageshow; only a bfcache restore needs a resume.
  if (event.persisted) resumeAudio();
};

const teardownAudioListeners = (): void => {
  removeUnlockGesture();
  document.removeEventListener("pointerdown", resumeAudio, true);
  document.removeEventListener("keydown", resumeAudio, true);
  document.removeEventListener("visibilitychange", resumeAudioWhenVisible);
  window.removeEventListener("pageshow", resumeAudioAfterRestore);
};

document.addEventListener("pointerdown", unlockAudio, { capture: true, passive: true });
document.addEventListener("keydown", unlockAudio, { capture: true });
document.addEventListener("pointerdown", resumeAudio, { capture: true, passive: true });
document.addEventListener("keydown", resumeAudio, { capture: true });
document.addEventListener("visibilitychange", resumeAudioWhenVisible);
window.addEventListener("pageshow", resumeAudioAfterRestore);

stationScene.start();

canvas.addEventListener("pointerdown", (event) => {
  const lanternIndex = stationScene.lanternTargetAt(event.clientX, event.clientY);
  if (lanternIndex !== null) {
    const target = lanternTargets.find((candidate) => candidate.hookIndex === lanternIndex);
    const lantern = lanternHooks[lanternIndex];
    if (target?.lit && lantern) {
      // A lit hanging lantern opens its calm inspect card (Spec #29).
      stationScene.nudgeLantern(lanternIndex);
      inspectUi?.open(lantern);
    } else {
      inspectUi?.close();
      wheel?.open(lanternIndex);
    }
    return;
  }

  inspectUi?.close();
  if (isDiegeticHit(lastSelfTarget, event.clientX, event.clientY)) {
    openAvatarSheet();
    return;
  }
  if (isDiegeticHit(lastTeaTrayTarget, event.clientX, event.clientY)) {
    passTea();
    return;
  }
  if (isDiegeticHit(lastLanternStandTarget, event.clientX, event.clientY)) {
    openLanternBoard();
    return;
  }
  pulseWarmth();
});

caravanCanvas.addEventListener("pointerdown", (event) => {
  const targetDistance = (target: DiegeticHitTarget | null): number =>
    distanceToTarget(target, event.clientX, event.clientY);

  // A named lantern and its companion can overlap on a crowded road. Resolve
  // by nearest centre so the torso opens Avatar State and the lantern opens
  // its inspect card, never the other way round.
  const lanternHit = roadScene?.lanternHitAt(event.clientX, event.clientY) ?? null;
  const member = roadScene?.memberAt(event.clientX, event.clientY) ?? null;
  const competingDistance = Math.min(
    targetDistance(member),
    targetDistance(lastKettleTarget),
    targetDistance(lastRoadLanternTarget),
    targetDistance(lastRoadTeaTarget),
  );
  if (lanternHit && lanternHit.distance <= competingDistance) {
    inspectUi?.open(lanternHit.lantern, { board: false, caravan: true });
    return;
  }
  inspectUi?.close();

  if (isDiegeticHit(lastKettleTarget, event.clientX, event.clientY)) {
    kettleSheet?.open();
    return;
  }
  if (isDiegeticHit(lastRoadLanternTarget, event.clientX, event.clientY)) {
    wheel?.open(null);
    return;
  }
  if (isDiegeticHit(lastRoadTeaTarget, event.clientX, event.clientY)) {
    passTea();
    return;
  }

  if (member) {
    caravanLabels?.showHint(member);
    if (member.isSelf) openAvatarSheet();
    return;
  }

  if (isDiegeticHit(lastRoadHowdahTarget, event.clientX, event.clientY)) {
    openAvatarSheet();
    return;
  }
  if (isDiegeticHit(lastRoadSelfTarget, event.clientX, event.clientY)) {
    openAvatarSheet();
    return;
  }
  if (isDiegeticHit(activeTentTarget(), event.clientX, event.clientY)) {
    openAvatarSheet();
    return;
  }
  pulseWarmth();
});

ripple.addEventListener("animationend", () => ripple.classList.remove("is-active"));

function applyStationChrome(): void {
  const station = currentStation();
  if (mode === "station") hud?.setPlace(COPY.placeCourtyard, station.anchorCity);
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
  if (mode === "station") void startRealtime();
}

async function joinCourtyard(stationId: string): Promise<CourtyardJoin> {
  const botsQuery =
    ambientBotsParam === null ? "" : `&bots=${encodeURIComponent(ambientBotsParam)}`;
  const response = await fetch(
    `/api/courtyard/join?stationId=${encodeURIComponent(stationId)}${botsQuery}`,
  );
  if (!response.ok) throw new Error(`Courtyard join failed: ${response.status}`);
  return (await response.json()) as CourtyardJoin;
}

function applyPresence(snapshot: VisitorSnapshot[]): void {
  stationScene.applySnapshot(snapshot);
  document.body.dataset.presenceCount = String(snapshot.length);
  document.body.dataset.presenceIds = snapshot.map((visitor) => visitor.connectionId).join(" ");
}

async function startRealtime(): Promise<void> {
  if (mode !== "station") return;
  wsClient.close();
  updateWsDataset();
  const token = ++realtimeToken;
  const stationId = currentStation().id;

  document.body.dataset.courtyardState = "connecting";

  try {
    const join = await joinCourtyard(stationId);
    if (token !== realtimeToken || mode !== "station") return;

    document.body.dataset.ambientBots = String(join.ambientBots);
    wsClient.connectCourtyard({
      courtyardId: join.courtyardId,
      stationId: join.stationId,
      bots: join.ambientBots ? "1" : "0",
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
          stationScene.setSelf(message.connectionId, message.majlisIndex);
          applyPresence(message.snapshot);
          applyLanternSync(message.lanterns, null, message.lanternBoard);
          stationScene.markConnected();
          applyAmeenWindow(message.ameenWindow);
          document.body.dataset.courtyardState = "connected";
          document.body.dataset.connectionId = message.connectionId;
          document.body.dataset.majlisIndex = String(message.majlisIndex);
          document.body.dataset.seatIndex = String(message.seatIndex);
          document.body.dataset.courtyardId = message.courtyardId;
          document.body.dataset.stationId = message.stationId;
        } else if (message.type === "snapshot") {
          applyPresence(message.snapshot);
        } else if (message.type === "lanterns") {
          applyLanternSync(message.hooks, message.litHookIndex, message.board);
        } else if (message.type === "lantern_rekindled") {
          applyRemoteRekindle(message.lanternId);
        } else if (message.type === "lantern_cooldown") {
          pendingLanternSource = null;
          showCalmNotice(message.message);
        } else if (message.type === "ameen_window" || message.type === "ameen_resonance") {
          applyAmeenMessage(message, (tier) => stationScene.pulseAmeen(tier));
        } else if (message.type === "tea_ripple") {
          receiveTeaRipple();
        }
      },
      onState(state) {
        if (state === "closed" && document.body.dataset.courtyardState === "connected") {
          document.body.dataset.courtyardState = "reconnecting";
        }
        updateWsDataset();
      },
      onOverflow() {
        if (overflowReroutes >= 3) {
          document.body.dataset.courtyardState = "full";
          return;
        }
        overflowReroutes += 1;
        document.body.dataset.courtyardState = "rerouting";
        void startRealtime();
      },
    });
    updateWsDataset();
  } catch {
    // The Courtyard still renders its painted twilight, then quietly retries a
    // few times so a cold Worker or a transient network blip self-heals.
    if (token !== realtimeToken) return;
    document.body.dataset.courtyardState = "local";
    if (realtimeRetries >= 6) return;
    const delay = Math.min(8_000, 500 * 2 ** realtimeRetries);
    realtimeRetries += 1;
    window.setTimeout(() => {
      if (token === realtimeToken && wsClient.connectionCount() === 0) {
        document.body.dataset.courtyardState = "retrying";
        void startRealtime();
      }
    }, delay);
  }
}

/**
 * One writer for the Demo Caravan state attribute. Every enter/leave path funnels
 * through here so a single module owns data-caravan-demo.
 */
function syncDemoChrome(): void {
  document.body.dataset.caravanDemo = String(demoMode);
}

/**
 * Commit an in-memory Demo Caravan transition to the live scene. Nothing here
 * touches the Worker: the snapshot, lanterns and kettle stay on this device.
 */
function applyDemoSandbox(sandbox: DemoCaravanSandbox, litLanternId: string | null = null): void {
  if (mode !== "caravan") return;
  commitCaravanSnapshot(sandbox.snapshot, litLanternId);
  roadScene?.applyCaravan(sandbox.snapshot, caravanSelfId);
  caravans?.refresh(sandbox.snapshot);
  applyWelcomeKettle(sandbox.kettle);
}

/** Release Demo mode, restoring the real Caravan snapshot untouched. */
function exitDemoMode(): void {
  if (!demoMode) return;
  demoMode = false;
  syncDemoChrome();
  caravan = signedInUser ? realCaravanBeforeDemo : null;
  caravanSelfId = signedInUser ? realCaravanSelfIdBeforeDemo : null;
  realCaravanBeforeDemo = null;
  realCaravanSelfIdBeforeDemo = null;
  applyAmeenWindow(null);
  applyWelcomeKettle(idleWelcomeKettleState());
  setCaravanState("none");
}

/**
 * Launch the 1-Tap Demo Caravan: a warm, isolated, zero-auth circle with named
 * companions, active lanterns and a pre-warmed Welcome Kettle. It closes the
 * realtime socket first, so a Demo session never holds an orphan WebSocket.
 */
function enterDemoCaravan(): void {
  if (demoMode) return;
  if (!demoController) {
    demoController = createDemoCaravanController({
      visitorSeed: anonToken,
      identityNonce: demoSessionNonce,
      now: Date.now(),
      selfDisplayName: demoVisitorDisplayName(signedInUser?.displayName),
      selfStyle: avatarStyle,
      selfState: avatarState,
      quietMode,
    });
  } else {
    demoController.updateSelf(
      avatarStyle,
      avatarState,
      quietMode,
      demoVisitorDisplayName(signedInUser?.displayName),
    );
  }

  realCaravanBeforeDemo = caravan;
  realCaravanSelfIdBeforeDemo = caravanSelfId;
  wsClient.close();
  updateWsDataset();

  demoMode = true;
  syncDemoChrome();
  const sandbox = demoController.state();
  caravanSelfId = sandbox.selfUserId;

  applyModeChrome("caravan");
  applyStationChrome();
  stationScene.stop();
  canvas.hidden = true;
  caravanCanvas.hidden = false;
  const road = ensureRoadScene();
  road.setSceneMode(sceneMode);
  road.setBiome(biomeId);
  road.updateSelfAppearance(avatarStyle, avatarState, quietMode);
  applyDemoSandbox(sandbox);
  road.start();
  applyAmeenWindow(null);
  setCaravanState("demo");
  if (!prayerTimes) void loadClock();
  applyAudioSettings();
}

/** A live Ameen cue in whichever room is active, with chimes and warm hum. */
function directorCueAmeen(): void {
  const now = Date.now();
  if (demoMode && demoController) {
    const transition = demoController.cueLantern(now);
    selfLitLanternId = null;
    applyDemoSandbox(transition.sandbox, transition.window.lanternId);
    applyAmeenWindow(transition.window);
    soundscape.playWarmHum();
    return;
  }
  directorCueSequence += 1;
  const intentionId = INTENTION_IDS[(directorCueSequence - 1) % INTENTION_IDS.length]!;
  const ameenWindow = buildDemoAmeenWindow({
    seed: "director",
    sequence: directorCueSequence,
    lanternId: `director-lantern-${demoSessionNonce}-${directorCueSequence}`,
    intentionId,
    now,
    identityNonce: demoSessionNonce,
  });
  selfLitLanternId = null;
  applyAmeenWindow(ameenWindow);
  soundscape.playWarmHum();
}

/**
 * The Director's refill warms the Demo kettle. From Station, or from a real
 * signed-in Caravan, it hops cleanly into the isolated Demo sandbox (stashing
 * the real Caravan) rather than injecting synthetic hosts into live members.
 */
function directorRefillKettle(): void {
  const now = Date.now();
  if (!demoMode) enterDemoCaravan();
  if (demoMode && demoController) {
    applyDemoSandbox(demoController.refillKettle(now));
  }
}

/** Instant hops: Station leaves Demo cleanly; the two Caravan scenes enter it. */
function directorHop(target: DirectorHopTarget): void {
  if (target === "station") {
    enterStation();
    return;
  }
  if (mode !== "caravan" || !caravan) enterDemoCaravan();
  setSceneMode(target);
}

function enterStation(): void {
  if (demoMode) exitDemoMode();
  caravanSelfId = null;
  applyModeChrome("station");
  applyStationChrome();
  roadScene?.stop();
  caravanCanvas.hidden = true;
  canvas.hidden = false;
  stationScene.setCaravanActive(false);
  stationScene.start();
  if (!prayerTimes) void loadClock();
  void startRealtime();
}

function enterCaravan(next: CaravanSnapshot): void {
  if (demoMode) exitDemoMode();
  caravan = next;
  applyModeChrome("caravan");
  applyStationChrome();
  stationScene.stop();
  canvas.hidden = true;
  caravanCanvas.hidden = false;
  const road = ensureRoadScene();
  road.setSceneMode(sceneMode);
  road.setBiome(biomeId);
  road.applyCaravan(next, caravanSelfId);
  syncCaravanLanterns(next.lanterns);
  road.start();
  renderCaravanPresence(next);
  if (!prayerTimes) void loadClock();
  setCaravanState("connecting");

  let removedFromCaravan = false;
  let removedCaravanName = "";

  wsClient.connectCaravan({
    caravanId: next.caravanId,
    identify: {
      type: "identify",
      avatarStyle,
      avatarState,
      quietMode,
    },
    onMessage(message) {
      if (message.type === "caravan_welcome") {
        caravanSelfId = message.selfUserId;
        caravan = message.caravan;
        renderCaravanPresence(message.caravan);
        roadScene?.applyCaravan(message.caravan, caravanSelfId);
        syncCaravanLanterns(message.caravan.lanterns);
        applyAmeenWindow(message.ameenWindow);
        applyWelcomeKettle(message.welcomeKettle);
        setCaravanState("connected");
      } else if (message.type === "caravan_snapshot") {
        setCaravanSnapshot(message.caravan);
        roadScene?.applyCaravan(message.caravan, caravanSelfId);
      } else if (message.type === "caravan_lanterns") {
        syncCaravanLanterns(message.lanterns, message.litLanternId);
      } else if (message.type === "lantern_cooldown") {
        pendingLanternSource = null;
        showCalmNotice(message.message);
      } else if (message.type === "lantern_rekindled") {
        applyRemoteRekindle(message.lanternId);
      } else if (message.type === "ameen_window" || message.type === "ameen_resonance") {
        applyAmeenMessage(message, (tier) => roadScene?.pulseAmeen(tier));
      } else if (message.type === "tea_ripple") {
        receiveTeaRipple();
      } else if (message.type === "welcome_kettle" || message.type === "kettle_poured") {
        applyWelcomeKettle(message.kettle);
      } else if (message.type === "caravan_removed") {
        // Gently removed: keep the account, leave D1 membership to the Worker,
        // and return to the regional Station with calm copy.
        removedFromCaravan = true;
        removedCaravanName = message.caravanName;
        caravans?.close();
        caravan = null;
        caravanSelfId = null;
        enterStation();
        handleCaravanDeparture(removedCaravanName);
      }
    },
    onState(state) {
      if (state === "closed" && document.body.dataset.caravanState === "connected") {
        setCaravanState("reconnecting");
      }
      updateWsDataset();
    },
    onRefused() {
      // The Caravan refused the socket (signed out, dissolved, or no longer a
      // member): fall back to the regional Station instead of stranding them.
      if (removedFromCaravan) return;
      caravan = null;
      caravanSelfId = null;
      caravans?.close();
      enterStation();
    },
  });
  updateWsDataset();
}

async function openInviteDrawer(): Promise<void> {
  if (demoMode) {
    caravans?.openStartOrJoin();
    return;
  }
  if (!caravan) return;
  const current = await caravanClient.current();
  if (current.ok && current.value.removedCaravanName) {
    handleCaravanDeparture(current.value.removedCaravanName);
  }
  const fresh = current.ok ? (current.value.caravan ?? caravan) : caravan;
  caravan = fresh;
  renderCaravanPresence(fresh);
  caravans?.openInvite(fresh);
}

async function loadCurrentCaravan(retries = 2): Promise<CaravanSnapshot | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const current = await caravanClient.current();
    if (current.ok) {
      if (current.value.removedCaravanName) {
        handleCaravanDeparture(current.value.removedCaravanName);
      }
      return current.value.caravan;
    }
    if (attempt === retries) break;
    await new Promise<void>((resolve) => window.setTimeout(resolve, 300 * (attempt + 1)));
  }
  return null;
}

async function loadCaravanAndEnter(): Promise<void> {
  const current = await loadCurrentCaravan();
  if (current) {
    enterCaravan(current);
    return;
  }
  caravans?.openStartOrJoin();
}

function switchMode(next: ModeId): void {
  if (next === "station") {
    enterStation();
    return;
  }

  // Inside an active Demo session the Caravan switcher simply returns to it.
  if (demoMode) return;

  if (!signedInUser) {
    // Never trap a visitor inside Demo: the switcher opens Start or Join, whose
    // 1-Tap Demo option returns to the warm in-memory sandbox when they want it.
    caravans?.openStartOrJoin();
    return;
  }

  if (!caravan) {
    if (signedInUser.caravanId) {
      void loadCaravanAndEnter();
      return;
    }
    caravans?.openStartOrJoin();
    return;
  }

  enterCaravan(caravan);
}

function parseJoinRoute(): string | null {
  const match = /^\/join\/([^/]+)\/?$/.exec(window.location.pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

async function bootstrap(): Promise<void> {
  const joinCode = parseJoinRoute();

  const restored = await authClient.me();
  if (restored.ok) applyAuth(restored.value);

  pendingJoinCode = joinCode;
  if (pendingJoinCode) {
    enterStation();
    await caravans?.openPreview(pendingJoinCode);
    return;
  }

  // Always ask for the current Caravan so an away member who was gently
  // removed receives the calm one-shot departure notice here.
  if (restored.ok && restored.value) {
    const current = await loadCurrentCaravan();
    if (current) {
      enterCaravan(current);
      return;
    }
  }

  enterStation();
}

void bootstrap();

window.addEventListener("pagehide", (event) => {
  window.clearInterval(clockTicker);
  // bfcache keeps the page alive; disposing the context there would leave a
  // restored page permanently silent. Only a real teardown closes audio.
  if (!event.persisted) {
    teardownAudioListeners();
    soundscape.dispose();
  }
  if (noticeTimer !== null) window.clearTimeout(noticeTimer);
  wsClient.close();
  stationScene.stop();
  roadScene?.stop();
  roadScene?.dispose();
  glint?.destroy();
  lanternGlint?.destroy();
  lanternStandGlint?.destroy();
  caravanLanternGlint?.destroy();
  boardUi?.destroy();
  inspectUi?.destroy();
  teaGlint?.destroy();
  howdahGlint?.destroy();
  kettleGlint?.destroy();
  caravanLabels?.destroy();
  wheel?.destroy();
  ameen?.destroy();
  calmNotice?.remove();
  toast.destroy();
  kettleSheet?.destroy();
  sceneSwitch?.destroy();
  dock.destroy();
  avatarSheet?.destroy();
  stationSheet?.destroy();
  atmosphereSheet?.destroy();
  authSheet?.destroy();
  caravans?.destroy();
  directorDrawer?.destroy();
  horizonPill.destroy();
  hud?.destroy();
});
