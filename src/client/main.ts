import "./styles.css";

import { AVATAR_PALETTES } from "../shared/constants";
import { AVATAR_STATE_META } from "../shared/avatar";
import {
  IFTAR_GLOW_HOURS,
  SUHOOR_GLOW_HOURS,
  atmosphereUniforms,
  hourInTimeZone,
  lunarPhaseForAge,
  resolveAtmospherePreview,
} from "../shared/atmosphere";
import { CARAVAN_BIOMES, CARAVAN_TARGET_HORIZON } from "../shared/caravan-layout";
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
  AvatarState,
  AvatarStyle,
  BiomeId,
  CaravanSnapshot,
  CourtyardJoin,
  IntentionId,
  LanternOnWall,
  VisitorSnapshot,
} from "../shared/types";
import {
  createCaravanRoadScene,
  type CaravanRoadMemberTarget,
  type CaravanRoadScene,
} from "./scene/caravan-road-scene";
import { createCourtyardScene, type LanternTarget } from "./scene/courtyard-scene";
import { createDiegeticGlint, isDiegeticHit, type DiegeticHitTarget, type DiegeticGlint } from "./scene/diegetic-hit";
import { createAuthClient, type AuthUser } from "./state/auth-client";
import { createCaravanClient } from "./state/caravan-client";
import { QuietBuffer, type HospitalityEvent } from "./state/quiet-buffer";
import {
  getSessionPreview,
  resetSessionPreview,
  setSessionPreview,
} from "./state/session-preview";
import { loadStationPrayerDay, resolveDisplayTimeZone } from "./state/station-clock";
import {
  ensureAnonToken,
  loadAvatarState,
  loadAvatarStyle,
  loadBiomeId,
  loadHideUi,
  loadHorizonPillMode,
  loadHorizonPillWithinMinutes,
  loadPreferredStationId,
  loadShowCaravanNames,
  saveAvatarState,
  saveAvatarStyle,
  saveBiomeId,
  saveHorizonPillMode,
  saveHorizonPillWithinMinutes,
  savePreferredStationId,
  saveShowCaravanNames,
} from "./state/storage";
import { createWsClient } from "./state/ws-client";
import { createAtmosphereSheet, type AtmosphereSheet } from "./ui/atmosphere-sheet";
import { createAuthSheet, type AuthSheet } from "./ui/auth-sheet";
import { createAvatarSheet, type AvatarSheet } from "./ui/avatar-sheet";
import { createBottomDock } from "./ui/bottom-dock";
import { createCaravanLabels, type CaravanLabels } from "./ui/caravan-labels";
import { createCaravanSheets, type CaravanSheets } from "./ui/caravan-sheets";
import { createHorizonPill } from "./ui/horizon-pill";
import { createIntentionWheel, type IntentionWheel } from "./ui/intention-wheel";
import { createLanternGlint, type LanternGlint } from "./ui/lantern-glint";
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
const diegeticRoot = requireElement<HTMLElement>("#diegetic-root");
const ripple = requireElement<HTMLElement>('[data-testid="warmth-ripple"]');

let avatarStyle = loadAvatarStyle();
let avatarState = loadAvatarState();
let quietMode = false;
let biomeId: BiomeId = loadBiomeId();
let showCaravanNames = loadShowCaravanNames();
const anonToken = ensureAnonToken();

const hospitality = new QuietBuffer(() => quietMode);
const toast = createHospitalityToast(hudRoot);
let lastSelfTarget: DiegeticHitTarget | null = null;
let lastTeaTrayTarget: DiegeticHitTarget | null = null;
let lastRoadSelfTarget: DiegeticHitTarget | null = null;
let lastRoadTeaTarget: DiegeticHitTarget | null = null;
let lastRoadLanternTarget: DiegeticHitTarget | null = null;
let lastRoadHowdahTarget: DiegeticHitTarget | null = null;
let roadMemberTargets: CaravanRoadMemberTarget[] = [];
let roadScene: CaravanRoadScene | null = null;
let caravanLabels: CaravanLabels | null = null;
let caravanLanternGlint: LanternGlint | null = null;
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
let teaGlint: DiegeticGlint | null = null;
let overflowReroutes = 0;
let lanternTargets: LanternTarget[] = [];
let lanternHooks: (LanternOnWall | null)[] = [];
let currentPrayerWindow = "Iftar Glow";
let pendingLanternSource: { x: number; y: number } | null = null;
let lastPointer: { x: number; y: number } | null = null;
let lanternLitEvents = 0;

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

const wsClient = createWsClient();
const caravanClient = createCaravanClient();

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

function applyLanternSync(hooks: (LanternOnWall | null)[], litHookIndex: number | null): void {
  lanternHooks = hooks;
  stationScene.applyLanterns(hooks, litHookIndex, pendingLanternSource);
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
    hud?.isHidden() === true &&
    avatarSheet?.isOpen() !== true &&
    authSheet?.isOpen() !== true &&
    caravans?.isOpen() !== true &&
    atmosphereSheet?.isOpen() !== true;

  const inCaravan = mode === "caravan";
  glint?.update(inCaravan ? lastRoadSelfTarget : lastSelfTarget, show);
  teaGlint?.update(inCaravan ? lastRoadTeaTarget : lastTeaTrayTarget, show);
  lanternGlint?.update(
    inCaravan ? null : chooseLanternGlintTarget(lanternTargets),
    !inCaravan && show,
  );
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
}

function updateHospitalityDataset(): void {
  document.body.dataset.quietBuffered = String(hospitality.size());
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

function passTea(): void {
  // One tap, no target-picking: fire-and-forget to the Courtyard or Caravan.
  lastLocalTeaAt = performance.now();
  wsClient.send({ type: "pass_tea" });
  pulseWarmth(COPY.teaShared);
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
    updateHospitalityDataset();
  } else {
    releaseHospitality();
  }
  updateGlint();
}

function openAvatarSheet(): void {
  avatarSheet?.open();
}

function ensureRoadScene(): CaravanRoadScene {
  if (roadScene) return roadScene;
  roadScene = createCaravanRoadScene(caravanCanvas, {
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
    onMemberTargets(targets) {
      roadMemberTargets = targets;
      updateCaravanMemberDatasets();
      updateCaravanLabels();
    },
  });
  roadScene.setBiome(biomeId);
  return roadScene;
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
});

const authClient = createAuthClient();

const presenceRoot = document.createElement("aside");
presenceRoot.className = "caravan-presence";
presenceRoot.dataset.testid = "caravan-presence";
presenceRoot.hidden = true;
stageRoot.insertBefore(presenceRoot, hudRoot);

function renderCaravanPresence(snapshot: CaravanSnapshot): void {
  presenceRoot.replaceChildren();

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

  const invite = document.createElement("button");
  invite.type = "button";
  invite.className = "caravan-presence__invite";
  invite.dataset.testid = "caravan-invite-open";
  invite.textContent = "Invite companions";
  invite.addEventListener("click", () => void openInviteDrawer());

  appendNodes(presenceRoot, badge, list, invite);

  document.body.dataset.caravanId = snapshot.caravanId;
  document.body.dataset.caravanName = snapshot.name;
  document.body.dataset.caravanMembers = snapshot.members.map((member) => member.displayName).join("|");
  document.body.dataset.caravanSelf = caravanSelfId ?? "";
}

function applyModeChrome(next: ModeId): void {
  mode = next;
  document.body.dataset.mode = next;
  document.body.dataset.caravanScene = next === "caravan" ? "on_the_road" : "none";
  hud?.setMode(next);
  if (next === "caravan" && caravan) {
    hud?.setPlace(caravan.name, COPY.caravanMode);
  }
  presenceRoot.hidden = next !== "caravan";
  if (next !== "caravan") {
    document.body.dataset.caravanState = "none";
    document.body.dataset.caravanOnlineCount = "0";
    document.body.dataset.caravanAwayCount = "0";
    document.body.dataset.caravanLayering = "[]";
    document.body.dataset.caravanMemberPoints = "[]";
    caravanLabels?.update([], { showNames: false, hideUi: true });
  } else {
    updateCaravanLabels();
  }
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
    updateGlint();
    updateCaravanLabels();
  },
  onPlaceClick() {
    if (mode === "caravan") {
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
    updateGlint();
  },
});

wheel = createIntentionWheel(sheetRoot, {
  onLight(intentionId, targetHookIndex) {
    lightLantern(intentionId, targetHookIndex);
  },
  onOpenChange(open) {
    document.body.dataset.wheelOpen = String(open);
    updateGlint();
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
    updateGlint();
    if (!open && pendingJoinCode && caravans?.isOpen() !== true) {
      void caravans?.openPreview(pendingJoinCode);
    }
  },
});

caravans = createCaravanSheets(sheetRoot, {
  client: caravanClient,
  isSignedIn: () => signedInUser !== null,
  onCaravanEntered(next) {
    pendingJoinCode = null;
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
  getBiomeId() {
    return biomeId;
  },
  onBiomeChange(next) {
    setBiomeId(next);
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
    updateGlint();
  },
});

glint = createDiegeticGlint(diegeticRoot, openAvatarSheet);
lanternGlint = createLanternGlint(diegeticRoot, (hookIndex) => wheel?.open(hookIndex));
caravanLanternGlint = createLanternGlint(diegeticRoot, () => wheel?.open(null), {
  testId: "caravan-lantern-glint",
  label: "Light a Dua Lantern for the Caravan",
});
teaGlint = createDiegeticGlint(diegeticRoot, passTea, {
  testId: "tea-tray-glint",
  label: "Pass Tea & Dates",
  className: "diegetic-glint--tea",
});
caravanLabels = createCaravanLabels(stageRoot);
updateGlint();

document.body.dataset.avatarState = avatarState;
document.body.dataset.avatarStyle = JSON.stringify(avatarStyle);
document.body.dataset.quietMode = String(quietMode);
applyBiomeChrome();
document.body.dataset.quietBuffered = "0";
document.body.dataset.sheetOpen = "false";
document.body.dataset.hideUi = String(loadHideUi());
document.body.dataset.lanternHookPoints = "[]";
document.body.dataset.litLanterns = "0";
document.body.dataset.lanternLitEvents = "0";
document.body.dataset.lastLitHook = "";
document.body.dataset.warmthPulses = "0";

stationScene.start();

canvas.addEventListener("pointerdown", (event) => {
  const lanternIndex = stationScene.lanternTargetAt(event.clientX, event.clientY);
  if (lanternIndex !== null) {
    const target = lanternTargets.find((candidate) => candidate.hookIndex === lanternIndex);
    if (target?.lit) stationScene.nudgeLantern(lanternIndex);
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

caravanCanvas.addEventListener("pointerdown", (event) => {
  if (isDiegeticHit(lastRoadLanternTarget, event.clientX, event.clientY)) {
    wheel?.open(null);
    return;
  }
  if (isDiegeticHit(lastRoadTeaTarget, event.clientX, event.clientY)) {
    passTea();
    return;
  }

  const member = roadScene?.memberAt(event.clientX, event.clientY) ?? null;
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
  const response = await fetch(`/api/courtyard/join?stationId=${encodeURIComponent(stationId)}`);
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

    wsClient.connectCourtyard({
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
          stationScene.setSelf(message.connectionId, message.majlisIndex);
          applyPresence(message.snapshot);
          applyLanternSync(message.lanterns, null);
          stationScene.markConnected();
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

function enterStation(): void {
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
  caravan = next;
  applyModeChrome("caravan");
  applyStationChrome();
  stationScene.stop();
  canvas.hidden = true;
  caravanCanvas.hidden = false;
  const road = ensureRoadScene();
  road.setBiome(biomeId);
  road.applyCaravan(next, caravanSelfId);
  road.start();
  renderCaravanPresence(next);
  if (!prayerTimes) void loadClock();
  document.body.dataset.caravanState = "connecting";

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
        document.body.dataset.caravanState = "connected";
      } else if (message.type === "caravan_snapshot") {
        caravan = message.caravan;
        renderCaravanPresence(message.caravan);
        roadScene?.applyCaravan(message.caravan, caravanSelfId);
      } else if (message.type === "caravan_tea_shared") {
        pulseWarmth(COPY.teaShared);
      }
    },
    onState(state) {
      if (state === "closed" && document.body.dataset.caravanState === "connected") {
        document.body.dataset.caravanState = "reconnecting";
      }
      updateWsDataset();
    },
    onRefused() {
      // The Caravan refused the socket (signed out, dissolved, or no longer a
      // member): fall back to the regional Station instead of stranding them.
      caravan = null;
      caravanSelfId = null;
      caravans?.close();
      enterStation();
    },
  });
  updateWsDataset();
}

async function openInviteDrawer(): Promise<void> {
  if (!caravan) return;
  const current = await caravanClient.current();
  const fresh = current.ok && current.value ? current.value : caravan;
  caravan = fresh;
  renderCaravanPresence(fresh);
  caravans?.openInvite(fresh);
}

async function loadCurrentCaravan(retries = 2): Promise<CaravanSnapshot | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const current = await caravanClient.current();
    if (current.ok) return current.value;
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

  if (!signedInUser) {
    authSheet?.open();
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

  if (restored.ok && restored.value?.caravanId) {
    const current = await loadCurrentCaravan();
    if (current) {
      enterCaravan(current);
      return;
    }
  }

  enterStation();
}

void bootstrap();

window.addEventListener("pagehide", () => {
  window.clearInterval(clockTicker);
  if (noticeTimer !== null) window.clearTimeout(noticeTimer);
  wsClient.close();
  stationScene.stop();
  roadScene?.stop();
  roadScene?.dispose();
  glint?.destroy();
  lanternGlint?.destroy();
  caravanLanternGlint?.destroy();
  teaGlint?.destroy();
  caravanLabels?.destroy();
  wheel?.destroy();
  calmNotice?.remove();
  toast.destroy();
  dock.destroy();
  avatarSheet?.destroy();
  stationSheet?.destroy();
  atmosphereSheet?.destroy();
  authSheet?.destroy();
  caravans?.destroy();
  horizonPill.destroy();
  hud?.destroy();
});
