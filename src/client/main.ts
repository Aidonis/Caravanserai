import "./styles.css";

import { COPY } from "../shared/copy";
import type { AvatarState, AvatarStyle, CourtyardJoin, VisitorSnapshot } from "../shared/types";
import { createCourtyardScene } from "./scene/courtyard-scene";
import { createDiegeticGlint, isDiegeticHit, type DiegeticHitTarget, type DiegeticGlint } from "./scene/diegetic-hit";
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
import { createAvatarSheet, type AvatarSheet } from "./ui/avatar-sheet";
import { createBottomDock } from "./ui/bottom-dock";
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
const diegeticRoot = requireElement<HTMLElement>("#diegetic-root");
const ripple = requireElement<HTMLElement>('[data-testid="warmth-ripple"]');

let avatarStyle = loadAvatarStyle();
let avatarState = loadAvatarState();
let quietMode = false;
ensureAnonToken();

const hospitality = new QuietBuffer(() => quietMode);
const toast = createHospitalityToast(hudRoot);
let lastSelfTarget: DiegeticHitTarget | null = null;
let lastTeaTrayTarget: DiegeticHitTarget | null = null;
let hud: TopHud | null = null;
let sheet: AvatarSheet | null = null;
let glint: DiegeticGlint | null = null;
let teaGlint: DiegeticGlint | null = null;
let connection: CourtyardConnection | null = null;
let overflowReroutes = 0;
let warmthPulses = 0;
let lastLocalTeaAt = Number.NEGATIVE_INFINITY;

/** Ignore our own server echo: the tap already rippled optimistically. */
const TEA_ECHO_GUARD_MS = 600;

function updateGlint(): void {
  const show = hud?.isHidden() === true && sheet?.isOpen() !== true;
  glint?.update(lastSelfTarget, show);
  teaGlint?.update(lastTeaTrayTarget, show);
}

function updateHospitalityDataset(): void {
  document.body.dataset.quietBuffered = String(hospitality.size());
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
    toast.hide();
    updateHospitalityDataset();
  } else {
    releaseHospitality();
  }
  updateGlint();
}

function openAvatarSheet(): void {
  sheet?.open();
}

hud = createTopHud(hudRoot, {
  quietMode,
  onQuietToggle(next) {
    setQuietMode(next);
  },
  onHiddenChange(hidden) {
    document.body.dataset.hideUi = String(hidden);
    updateGlint();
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

const dock = createBottomDock(dockRoot, {
  state: avatarState,
  onAvatarState: openAvatarSheet,
  onPassTea: passTea,
});

glint = createDiegeticGlint(diegeticRoot, openAvatarSheet);
teaGlint = createDiegeticGlint(diegeticRoot, passTea, {
  testId: "tea-tray-glint",
  label: "Pass Tea & Dates",
  className: "diegetic-glint--tea",
});

const scene = createCourtyardScene(canvas, {
  avatarStyle,
  avatarState,
  quietMode,
  onSelfTarget(target) {
    lastSelfTarget = target;
    updateGlint();
  },
  onTeaTrayTarget(target) {
    lastTeaTrayTarget = target;
    updateGlint();
  },
});

document.body.dataset.avatarState = avatarState;
document.body.dataset.avatarStyle = JSON.stringify(avatarStyle);
document.body.dataset.quietMode = String(quietMode);
document.body.dataset.quietBuffered = "0";
document.body.dataset.sheetOpen = "false";
document.body.dataset.hideUi = String(loadHideUi());
document.body.dataset.warmthPulses = "0";

scene.start();

canvas.addEventListener("pointerdown", (event) => {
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
    // The Courtyard still renders its painted twilight without the live socket.
    document.body.dataset.courtyardState = "local";
  }
}

void startRealtime();

window.addEventListener("pagehide", () => {
  connection?.close();
  scene.stop();
  glint?.destroy();
  teaGlint?.destroy();
  toast.destroy();
  dock.destroy();
  sheet?.destroy();
  hud?.destroy();
});
