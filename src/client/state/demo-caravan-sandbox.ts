import {
  createDemoCaravanSandbox,
  cueDemoCompanionLantern,
  lightDemoSelfLantern,
  pourDemoKettle,
  refillDemoKettle,
  rekindleDemoLantern,
  updateDemoSelf,
  type DemoCaravanSandbox,
  type DemoLanternTransition,
} from "../../shared/demo-caravan";
import type { AvatarState, AvatarStyle, CaravanLantern, IntentionId } from "../../shared/types";

export interface DemoCaravanControllerInit {
  visitorSeed: string;
  /** Fresh per-session suffix so ledgable ids never repeat across reloads. */
  identityNonce?: string;
  now: number;
  selfDisplayName: string;
  selfStyle: AvatarStyle;
  selfState: AvatarState;
  quietMode: boolean;
}

export interface DemoCaravanReflow {
  sandbox: DemoCaravanSandbox;
  lantern: CaravanLantern;
}

/**
 * The client-side sandbox controller. It owns the one in-memory Demo Caravan
 * for this visitor and delegates every rule to the pure shared transitions, so
 * no demo state ever reaches the Worker, a Durable Object or another browser.
 */
export interface DemoCaravanController {
  state(): DemoCaravanSandbox;
  updateSelf(
    style: AvatarStyle,
    avatarState: AvatarState,
    quietMode: boolean,
    displayName?: string,
  ): DemoCaravanSandbox;
  lightLantern(
    intentionId: IntentionId,
    prayerWindow: string,
    now: number,
  ): DemoLanternTransition;
  cueLantern(now: number, intentionId?: IntentionId): DemoLanternTransition;
  pourKettle(): DemoCaravanSandbox;
  refillKettle(now: number): DemoCaravanSandbox;
  rekindleLantern(lanternId: string, now: number): DemoCaravanReflow | null;
}

export function createDemoCaravanController(
  init: DemoCaravanControllerInit,
): DemoCaravanController {
  let sandbox = createDemoCaravanSandbox({
    visitorSeed: init.visitorSeed,
    identityNonce: init.identityNonce,
    now: init.now,
    selfDisplayName: init.selfDisplayName,
    selfStyle: init.selfStyle,
    selfState: init.selfState,
    quietMode: init.quietMode,
  });

  return {
    state() {
      return sandbox;
    },
    updateSelf(style, avatarState, quietMode, displayName) {
      sandbox = updateDemoSelf(sandbox, style, avatarState, quietMode, displayName);
      return sandbox;
    },
    lightLantern(intentionId, prayerWindow, now) {
      const transition = lightDemoSelfLantern(sandbox, intentionId, prayerWindow, now);
      sandbox = transition.sandbox;
      return transition;
    },
    cueLantern(now, intentionId) {
      const transition = cueDemoCompanionLantern(sandbox, now, intentionId);
      sandbox = transition.sandbox;
      return transition;
    },
    pourKettle() {
      sandbox = pourDemoKettle(sandbox);
      return sandbox;
    },
    refillKettle(now) {
      sandbox = refillDemoKettle(sandbox, now);
      return sandbox;
    },
    rekindleLantern(lanternId, now) {
      const reflow = rekindleDemoLantern(sandbox, lanternId, now);
      if (!reflow) return null;
      sandbox = reflow.sandbox;
      return reflow;
    },
  };
}
