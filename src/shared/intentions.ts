import type { IntentionId } from "./types";

/**
 * The eight locked Dua Lantern intentions (Spec #22 §5). Every intention maps
 * to a distinct consonant note in one shared D major-pentatonic-ish scale from
 * D4 (293.66 Hz) to E5 (659.25 Hz), so simultaneous lantern lights always stack
 * into a warm chord instead of a cluster.
 */
export interface IntentionMeta {
  id: IntentionId;
  /** Tooltip / inspect-card title. */
  label: string;
  /** Compact label for tight layouts. */
  shortLabel: string;
  /** Optional quiet-dua subtitle shown under the hold tooltip. */
  subtitle?: string;
  tint: string;
  glow: string;
  noteHz: number;
  note: string;
  /** Inline SVG inner markup (paths only, no scripts or event handlers). */
  icon: string;
}

export const INTENTION_IDS: readonly IntentionId[] = [
  "healing",
  "guidance",
  "peace",
  "family",
  "hardship",
  "gratitude",
  "knowledge",
  "quiet",
];

export const INTENTIONS: readonly IntentionMeta[] = [
  {
    id: "healing",
    label: "For Health & Healing",
    shortLabel: "Health & Healing",
    tint: "#f7a072",
    glow: "rgba(247, 160, 114, 0.92)",
    noteHz: 293.66,
    note: "D4",
    icon: '<path d="M12 20s-7-4.4-8.8-8.6C2 8.6 3.7 5.5 6.8 5.5c1.9 0 3.3 1 5.2 2.9 1.9-1.9 3.3-2.9 5.2-2.9 3.1 0 4.8 3.1 3.6 5.9C19 15.6 12 20 12 20Z"/>',
  },
  {
    id: "guidance",
    label: "For Guidance & Clarity",
    shortLabel: "Guidance & Clarity",
    tint: "#f8cc70",
    glow: "rgba(248, 204, 112, 0.92)",
    noteHz: 329.63,
    note: "E4",
    icon: '<polygon points="12 2.8 14.4 9.6 21.2 12 14.4 14.4 12 21.2 9.6 14.4 2.8 12 9.6 9.6 12 2.8"/><circle cx="12" cy="12" r="1.5"/>',
  },
  {
    id: "peace",
    label: "For Peace & Ease",
    shortLabel: "Peace & Ease",
    tint: "#8cd6c7",
    glow: "rgba(140, 214, 199, 0.88)",
    noteHz: 392.0,
    note: "G4",
    icon: '<path d="M5 19c2-6 7-11 14-13-1 7-6 12-13 13Z"/><path d="M5 19c3-3 7-6 11-9"/>',
  },
  {
    id: "family",
    label: "For Family & Loved Ones",
    shortLabel: "Family & Loved Ones",
    tint: "#f5b963",
    glow: "rgba(245, 185, 99, 0.94)",
    noteHz: 440.0,
    note: "A4",
    icon: '<path d="M4 11.5 12 5l8 6.5"/><path d="M6.5 10v8.5h11V10"/><path d="M10.2 18.5v-4.2a1.8 1.8 0 0 1 3.6 0v4.2"/>',
  },
  {
    id: "hardship",
    label: "For Those in Hardship",
    shortLabel: "Those in Hardship",
    tint: "#d9b5f2",
    glow: "rgba(217, 181, 242, 0.88)",
    noteHz: 493.88,
    note: "B4",
    icon: '<path d="M15.8 4.8a7.4 7.4 0 1 0 3.4 12.8 6 6 0 1 1-3.4-12.8Z"/><path d="M16.5 9.5l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8.8-1.7Z"/>',
  },
  {
    id: "gratitude",
    label: "For Gratitude & Barakah",
    shortLabel: "Gratitude & Barakah",
    tint: "#ffd77a",
    glow: "rgba(255, 215, 122, 0.95)",
    noteHz: 523.25,
    note: "C5",
    icon: '<circle cx="12" cy="12" r="3.6"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M18.5 5.5l-1.9 1.9M7.4 16.6l-1.9 1.9"/>',
  },
  {
    id: "knowledge",
    label: "For Knowledge & Growth",
    shortLabel: "Knowledge & Growth",
    tint: "#94c5f8",
    glow: "rgba(148, 197, 248, 0.88)",
    noteHz: 587.33,
    note: "D5",
    icon: '<path d="M4 6.5c2.8-.8 5.6-.4 8 1.5 2.4-1.9 5.2-2.3 8-1.5v11.8c-2.8-.8-5.6-.4-8 1.5-2.4-1.9-5.2-2.3-8-1.5V6.5Z"/><path d="M12 8v11.8"/>',
  },
  {
    id: "quiet",
    label: "A Quiet Dua",
    shortLabel: "A Quiet Dua",
    subtitle: "Unspoken, in the heart",
    tint: "#ffe6b8",
    glow: "rgba(255, 230, 184, 0.94)",
    noteHz: 659.25,
    note: "E5",
    icon: '<path d="M12 3.5c2.8 3.6 5.2 6.5 5.2 10a5.2 5.2 0 1 1-10.4 0c0-3.5 2.4-6.4 5.2-10Z"/><path d="M12 11.2c1.1 1.4 1.8 2.4 1.8 3.5a1.8 1.8 0 1 1-3.6 0c0-1.1.7-2.1 1.8-3.5Z"/>',
  },
] as const;

export const INTENTION_BY_ID: Record<IntentionId, IntentionMeta> = Object.fromEntries(
  INTENTIONS.map((intention) => [intention.id, intention]),
) as Record<IntentionId, IntentionMeta>;

export function isIntentionId(value: unknown): value is IntentionId {
  return typeof value === "string" && (INTENTION_IDS as readonly string[]).includes(value);
}

export function intentionById(id: IntentionId): IntentionMeta {
  return INTENTION_BY_ID[id];
}
