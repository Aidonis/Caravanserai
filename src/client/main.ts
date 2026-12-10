import "./styles.css";

import { COPY } from "../shared/copy";
import { describePrayerWindow, formatDateKey, type PrayerTimes } from "../shared/prayer-clock";
import { resolveStationFromTimeZone, STATIONS, type Station, type StationId } from "../shared/stations";
import type { CourtyardJoin, VisitorSnapshot } from "../shared/types";
import { createCourtyardScene } from "./scene/courtyard-scene";
import { loadStationPrayerDay, resolveDisplayTimeZone } from "./state/station-clock";
import {
  ensureAnonToken,
  loadAvatarStyle,
  loadHorizonPillMode,
  loadHorizonPillWithinMinutes,
  loadPreferredStationId,
  saveHorizonPillMode,
  saveHorizonPillWithinMinutes,
  savePreferredStationId,
} from "./state/storage";
import { connectCourtyard, type CourtyardConnection } from "./state/ws-client";
import { createHorizonPill } from "./ui/horizon-pill";
import { createStationSheet } from "./ui/station-sheet";
import { createTopHud } from "./ui/top-hud";

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required element: ${selector}`);
  return element;
}

const canvas = requireElement<HTMLCanvasElement>('[data-testid="scene-canvas"]');
const hudRoot = requireElement<HTMLElement>("#hud-root");
const ripple = requireElement<HTMLElement>('[data-testid="warmth-ripple"]');

const avatarStyle = loadAvatarStyle();
ensureAnonToken();

const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const autoResolution = resolveStationFromTimeZone(browserTimeZone);

let preferredStationId: StationId | null = loadPreferredStationId();
let horizonPillMode = loadHorizonPillMode();
let horizonPillWithinMinutes = loadHorizonPillWithinMinutes();

let prayerTimes: PrayerTimes | null = null;
let prayerDateKey: string | null = null;
let clockLoadToken = 0;
let realtimeToken = 0;

function currentStation(): Station {
  return preferredStationId ? STATIONS[preferredStationId] : autoResolution.station;
}

function isManualStation(): boolean {
  return preferredStationId !== null;
}

function displayTimeZone(): string {
  return resolveDisplayTimeZone(currentStation(), isManualStation(), browserTimeZone);
}

const scene = createCourtyardScene(canvas, { avatarStyle });

const hud = createTopHud(hudRoot, { onPlaceClick: () => sheet.toggle() });
const horizonPill = createHorizonPill(hudRoot, {
  mode: horizonPillMode,
  withinMinutes: horizonPillWithinMinutes,
  timeZone: displayTimeZone(),
});
hud.mountBesidePlace(horizonPill.element);

const sheet = createStationSheet(hudRoot, {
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
});

scene.start();

let warmthPulses = 0;
canvas.addEventListener("pointerdown", () => {
  scene.pulseWarmth();
  warmthPulses += 1;
  document.body.dataset.warmthPulses = String(warmthPulses);
  ripple.classList.remove("is-active");
  void ripple.offsetWidth;
  ripple.classList.add("is-active");
});

ripple.addEventListener("animationend", () => ripple.classList.remove("is-active"));

function applyStationChrome(): void {
  const station = currentStation();
  hud.setPlace(COPY.placeCourtyard, station.anchorCity);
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
}

function refreshClockView(): void {
  if (!prayerTimes) return;
  const state = horizonPill.setTimes(prayerTimes, Date.now());
  if (!state) return;
  document.body.dataset.lunarIllumination = state.lunar.illumination.toFixed(3);
  document.body.dataset.lunarWaxing = String(state.lunar.waxing);
  document.body.dataset.prayerWindow = describePrayerWindow(state);
  document.body.dataset.diurnalPhase = state.phase;
  document.body.dataset.glowWindow = state.glow ?? "none";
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

let connection: CourtyardConnection | null = null;
let overflowReroutes = 0;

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
        avatarState: "travelling",
        quietMode: false,
      },
      onMessage(message) {
        if (message.type === "welcome") {
          overflowReroutes = 0;
          scene.setSelf(message.connectionId, message.majlisIndex);
          applyPresence(message.snapshot);
          scene.markConnected();
          document.body.dataset.courtyardState = "connected";
          document.body.dataset.connectionId = message.connectionId;
          document.body.dataset.majlisIndex = String(message.majlisIndex);
          document.body.dataset.seatIndex = String(message.seatIndex);
          document.body.dataset.courtyardId = message.courtyardId;
          document.body.dataset.stationId = message.stationId;
        } else if (message.type === "snapshot") {
          applyPresence(message.snapshot);
        } else if (message.type === "tea_shared") {
          scene.pulseWarmth();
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
    // The Courtyard still renders its painted twilight without the live socket.
    if (token === realtimeToken) document.body.dataset.courtyardState = "local";
  }
}

applyStationChrome();
void loadClock();
void startRealtime();

window.addEventListener("pagehide", () => {
  window.clearInterval(clockTicker);
  connection?.close();
  scene.stop();
  horizonPill.destroy();
  sheet.destroy();
  hud.destroy();
});
