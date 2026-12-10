import "./styles.css";

import type { CourtyardJoin, VisitorSnapshot } from "../shared/types";
import { createCourtyardScene } from "./scene/courtyard-scene";
import { ensureAnonToken, loadAvatarStyle } from "./state/storage";
import { connectCourtyard, type CourtyardConnection } from "./state/ws-client";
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

const scene = createCourtyardScene(canvas, { avatarStyle });
const hud = createTopHud(hudRoot);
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

async function joinCourtyard(): Promise<CourtyardJoin> {
  const response = await fetch("/api/courtyard/join");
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
    document.body.dataset.courtyardState = "local";
  }
}

void startRealtime();

window.addEventListener("pagehide", () => {
  connection?.close();
  scene.stop();
  hud.destroy();
});
