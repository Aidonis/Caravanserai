import type { AvatarState } from "./types";

/** Six open-front hexagonal Majlis clusters of five seats each (Spec #22 §4). */
export const COURTYARD_MAJLIS_COUNT = 6;
export const MAJLIS_SEATS_PER_CLUSTER = 5;
export const COURTYARD_CAPACITY = COURTYARD_MAJLIS_COUNT * MAJLIS_SEATS_PER_CLUSTER;

/**
 * A full Courtyard refuses the connection instead of growing past its cap.
 * The client recognises this close code and re-routes through the Station.
 */
export const COURTYARD_FULL_CLOSE_CODE = 4001;
export const COURTYARD_FULL_CLOSE_REASON = "courtyard_full";

/**
 * Simultaneous Pass Tea & Dates pulses inside this window coalesce into a
 * single space-wide warmth ripple (Spec #22 §6 / ticket #28).
 */
export const TEA_COALESCE_MS = 120;

/**
 * Seat angles around an open-front hexagon (y-up world space).
 * The camera-facing edge at -PI/2 is deliberately left empty so the tea tray and
 * every avatar stay unoccluded. Seat 0 sits on the back edge, centred on PI/2.
 */
export const OPEN_FRONT_HEX_5_ANGLES: readonly number[] = [
  Math.PI / 2,
  Math.PI / 2 - 0.95,
  Math.PI / 2 + 0.95,
  Math.PI / 2 - 1.92,
  Math.PI / 2 + 1.92,
];

export const AVATAR_STATE_IDS: readonly AvatarState[] = [
  "travelling",
  "resting",
  "reading",
  "reflecting",
  "cooking",
  "working",
];

/** Exclusive upper bounds for each AvatarStyle facet. */
export const AVATAR_STYLE_RANGES = {
  headwearId: 7,
  garmentId: 4,
  scarfId: 4,
  paletteId: 8,
} as const;

/** Warm earth and jewel palettes shared by every silhouette. */
export const AVATAR_PALETTES = [
  { robe: "#1d1822", trim: "#f0b46a", scarf: "#4e3a3d" },
  { robe: "#191d24", trim: "#e9b873", scarf: "#37464a" },
  { robe: "#241c1a", trim: "#e7a35c", scarf: "#5a4030" },
  { robe: "#1b1d24", trim: "#edc27f", scarf: "#3a4356" },
  { robe: "#201a26", trim: "#f2c988", scarf: "#4a3c50" },
  { robe: "#18211f", trim: "#e6b06c", scarf: "#314740" },
  { robe: "#241a20", trim: "#f3c07a", scarf: "#5c3b42" },
  { robe: "#1d2027", trim: "#eab868", scarf: "#3d475c" },
] as const;

export const DEFAULT_STATION_ID = "global";
export const COURTYARD_WS_PARTY = "courtyard";

export const PROTOCOL_VERSION = 1;

/** One anonymous visitor may light one lantern every fifteen quiet minutes. */
export const LANTERN_COOLDOWN_MS = 15 * 60 * 1000;

/** A lit lantern warms from radiant to soft ember over three hours. */
export const LANTERN_EMBER_FADE_MS = 3 * 60 * 60 * 1000;

/** Lanterns persist on the rolling Station wall and board for a full day. */
export const LANTERN_ROLLING_TTL_MS = 24 * 60 * 60 * 1000;

/** The Station Lantern Board is capped internally at fifty rows. */
export const LANTERN_BOARD_CAP = 50;

/**
 * Gentle Breeze chain pendulum constants (Spec #22 §4). Kept in one place so
 * the client renderer and the tests share the exact tuned feel.
 */
export const LANTERN_PENDULUM_GENTLE = {
  gravity: 11.5,
  damping: 1.45,
  hangImpulse: 2.1,
  nudgeImpulse: 1.2,
  breezeAmp: 0.025,
} as const;

/**
 * A single live Ameen Window dims softly over nine seconds (Spec #22 §5).
 * It deliberately renders no ticking numeric countdown.
 */
export const AMEEN_WINDOW_MS = 9_000;

/** Tapping Say Ameen confirms "Intention held ✦" then dismisses promptly. */
export const AMEEN_HELD_DISMISS_MS = 650;

/** A calm pause between a closing window and the next FIFO-queued intention. */
export const AMEEN_BREATHING_GAP_MS = 4_200;

/** Busy bursts queue up to six intentions; overflow hangs silently on the wall. */
export const AMEEN_QUEUE_CAP = 6;

/** Simultaneous Say Ameen taps inside this window coalesce into one resonance. */
export const AMEEN_COALESCE_MS = 120;

/**
 * One local key for the once-per-lantern Say Ameen ledger, shared by the
 * generic ledger factory and the client storage map so the string exists once.
 */
export const AMEEN_GIVEN_STORAGE_KEY = "caravan:ameenGiven";

/** Private Caravan size and invite rules (Spec #22 §7). */
export const CARAVAN_MAX_MEMBERS = 8;
/** Creating or renaming accepts a trimmed 1–40 character Caravan name. */
export const CARAVAN_NAME_MAX_LENGTH = 40;
export const CARAVAN_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** A departing Keeper hands the Caravan to someone seen within this window. */
export const CARAVAN_SUCCESSION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const CARAVAN_WS_PARTY = "caravan";

/** The Caravan gently removed this member; the client returns to the Station. */
export const CARAVAN_REMOVED_CLOSE_CODE = 4006;
