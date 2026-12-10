import {
  AUTO_PREVIEW_STATE,
  type AtmospherePreviewState,
} from "../../shared/atmosphere";

/**
 * Session-scoped Atmosphere Preview override.
 *
 * Deliberately in-memory: it survives Station <-> Courtyard scene switches for
 * the lifetime of the page but is re-created empty on reload, exactly as the
 * spec asks. Never mirror this to localStorage.
 */
let sessionState: AtmospherePreviewState = { ...AUTO_PREVIEW_STATE };

export interface SessionPreviewPatch {
  hour?: number | null;
  lunarAge?: number | null;
  suhoorGlow?: number | null;
  iftarGlow?: number | null;
  presetId?: string | null;
}

export function getSessionPreview(): AtmospherePreviewState {
  return { ...sessionState };
}

/** Apply a preview control; any explicit value activates the override. */
export function setSessionPreview(patch: SessionPreviewPatch): AtmospherePreviewState {
  sessionState = {
    active: true,
    hour: patch.hour !== undefined ? patch.hour : sessionState.hour,
    lunarAge: patch.lunarAge !== undefined ? patch.lunarAge : sessionState.lunarAge,
    suhoorGlow: patch.suhoorGlow !== undefined ? patch.suhoorGlow : sessionState.suhoorGlow,
    iftarGlow: patch.iftarGlow !== undefined ? patch.iftarGlow : sessionState.iftarGlow,
    presetId: patch.presetId !== undefined ? patch.presetId : sessionState.presetId,
  };
  return getSessionPreview();
}

/** The 1-tap Auto reset: back to live local time immediately. */
export function resetSessionPreview(): AtmospherePreviewState {
  sessionState = { ...AUTO_PREVIEW_STATE };
  return getSessionPreview();
}
