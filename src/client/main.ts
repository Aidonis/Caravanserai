import "./styles.css";

import { COPY } from "../shared/copy";
import type { AvatarState, AvatarStyle, CourtyardJoin, VisitorSnapshot } from "../shared/types";
import { createCourtyardScene } from "./scene/courtyard-scene";
import { createDiegeticGlint, isDiegeticHit, type DiegeticHitTarget, type DiegeticGlint } from "./scene/diegetic-hit";
import { createAuthClient, type AuthUser } from "./state/auth-client";
import { QuietBuffer, type HospitalityEvent } from "./state/quiet-buffer";
import {
  ensureAnonToken,
  loadAvatarState,
  loadAvatarStyle,
  loadHideUi,
  saveAvatarState,
  saveAvatarStyle,
} from "./state/storage";
import { connectCourtyard, type CourtyardConnection } from "./state/ws-client";
import { createAuthSheet, type AuthSheet } from "./ui/auth-sheet";
import { createAvatarSheet, type AvatarSheet } from "./ui/avatar-sheet";
import { createBottomDock } from "./ui/bottom-dock";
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
const diegeticRoot = requireElement<HTMLElement>("#diegetic-root");
const ripple = requireElement<HTMLElement>('[data-testid="warmth-ripple"]');

let avatarStyle = loadAvatarStyle();
let avatarState = loadAvatarState();
let quietMode = false;
ensureAnonToken();

const hospitality = new QuietBuffer(() => quietMode);
let lastSelfTarget: DiegeticHitTarget | null = null;
let hud: TopHud | null = null;
let sheet: AvatarSheet | null = null;
let authSheet: AuthSheet | null = null;
let glint: DiegeticGlint | null = null;
let connection: CourtyardConnection | null = null;
let overflowReroutes = 0;
let warmthPulses = 0;

function updateGlint(): void {
  const show = hud?.isHidden() === true && sheet?.isOpen() !== true;
  glint?.update(lastSelfTarget, show);
}

function updateHospitalityDataset(): void {
  document.body.dataset.quietBuffered = String(hospitality.size());
}

function pulseWarmth(): void {
  scene.pulseWarmth();
  warmthPulses += 1;
  document.body.dataset.warmthPulses = String(warmthPulses);
  ripple.classList.remove("is-active");
  void ripple.offsetWidth;
  ripple.classList.add("is-active");
}

function releaseHospitality(): void {
  const events = hospitality.release();
  events.forEach((event: HospitalityEvent, index) => {
    window.setTimeout(() => {
      document.body.dataset.hospitality = event.label;
      pulseWarmth();
    }, index * 450);
  });
  updateHospitalityDataset();
}

function setAvatarState(next: AvatarState): void {
  if (next === avatarState) {
    sheet?.setState(next);
    return;
  }
  avatarState = next;
  saveAvatarState(next);
  document.body.dataset.avatarState = next;
  sheet?.setState(next);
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
    sheet?.setStyle(next);
    return;
  }
  avatarStyle = next;
  saveAvatarStyle(next);
  document.body.dataset.avatarStyle = JSON.stringify(next);
  sheet?.setStyle(next);
  scene.updateSelfAppearance(avatarStyle, avatarState, quietMode);
  connection?.send({ type: "update_style", avatarStyle: next });
}

function setQuietMode(next: boolean): void {
  if (next === quietMode) {
    hud?.setQuiet(next);
    sheet?.setQuiet(next);
    return;
  }
  quietMode = next;
  document.body.dataset.quietMode = String(next);
  hud?.setQuiet(next);
  sheet?.setQuiet(next);
  scene.updateSelfAppearance(avatarStyle, avatarState, quietMode);
  connection?.send({ type: "update_quiet", quietMode: next });

  if (quietMode) {
    updateHospitalityDataset();
  } else {
    releaseHospitality();
  }
  updateGlint();
}

function openAvatarSheet(): void {
  sheet?.open();
}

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
  onAccount() {
    authSheet?.open();
  },
  // Ticket #34 owns full Caravan creation; for now both modes open the account sheet.
  onModeSelect() {
    authSheet?.open();
  },
});

sheet = createAvatarSheet(sheetRoot, {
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

authSheet = createAuthSheet(sheetRoot, {
  client: authClient,
  getAvatarStyle: () => avatarStyle,
  onAuthChange(next) {
    applyAuth(next);
  },
  onOpenChange(open) {
    document.body.dataset.authOpen = String(open);
    updateGlint();
  },
});

const dock = createBottomDock(dockRoot, {
  state: avatarState,
  onAvatarState: openAvatarSheet,
});

glint = createDiegeticGlint(diegeticRoot, openAvatarSheet);

const scene = createCourtyardScene(canvas, {
  avatarStyle,
  avatarState,
  quietMode,
  onSelfTarget(target) {
    lastSelfTarget = target;
    updateGlint();
  },
});

document.body.dataset.avatarState = avatarState;
document.body.dataset.avatarStyle = JSON.stringify(avatarStyle);
document.body.dataset.quietMode = String(quietMode);
document.body.dataset.quietBuffered = "0";
document.body.dataset.sheetOpen = "false";
document.body.dataset.hideUi = String(loadHideUi());

scene.start();

canvas.addEventListener("pointerdown", (event) => {
  if (isDiegeticHit(lastSelfTarget, event.clientX, event.clientY)) {
    openAvatarSheet();
    return;
  }
  pulseWarmth();
});

ripple.addEventListener("animationend", () => ripple.classList.remove("is-active"));

async function joinCourtyard(): Promise<CourtyardJoin> {
  const response = await fetch("/api/courtyard/join");
  if (!response.ok) throw new Error(`Courtyard join failed: ${response.status}`);
  return (await response.json()) as CourtyardJoin;
}

function applyPresence(snapshot: VisitorSnapshot[]): void {
  scene.applySnapshot(snapshot);
  document.body.dataset.presenceCount = String(snapshot.length);
  document.body.dataset.presenceIds = snapshot.map((visitor) => visitor.connectionId).join(" ");
}

async function startRealtime(): Promise<void> {
  document.body.dataset.courtyardState = "connecting";
  try {
    const join = await joinCourtyard();
    connection?.close();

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
          const event: HospitalityEvent = {
            id: crypto.randomUUID(),
            kind: "tea",
            label: COPY.teaShared,
          };
          if (hospitality.receive(event)) {
            updateHospitalityDataset();
          } else {
            pulseWarmth();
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
    // The Courtyard still renders its painted twilight without the live socket.
    document.body.dataset.courtyardState = "local";
  }
}

void startRealtime();

void (async () => {
  const restored = await authClient.me();
  if (restored.ok) applyAuth(restored.value);
})();

window.addEventListener("pagehide", () => {
  connection?.close();
  scene.stop();
  glint?.destroy();
  dock.destroy();
  sheet?.destroy();
  authSheet?.destroy();
  hud?.destroy();
});
