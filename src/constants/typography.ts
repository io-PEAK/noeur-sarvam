import type { TextStyle } from "react-native";

/** The four shipped weights; anything heavier or lighter snaps onto one of them. */
export const FONT_WEIGHT = {
  regular: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
} as const;

export type FontWeightToken = (typeof FONT_WEIGHT)[keyof typeof FONT_WEIGHT];

/** Resolves any requested weight onto a shipped cut; extra-bold and light both snap inward. */
export function resolveWeight(weight: TextStyle["fontWeight"] | undefined): FontWeightToken {
  if (weight == null) return FONT_WEIGHT.regular;
  const value =
    typeof weight === "number"
      ? weight
      : weight === "bold"
        ? 700
        : weight === "normal"
          ? 400
          : Number(weight);
  if (!Number.isFinite(value) || value <= 400) return FONT_WEIGHT.regular;
  if (value < 600) return FONT_WEIGHT.medium;
  if (value < 700) return FONT_WEIGHT.semibold;
  return FONT_WEIGHT.bold;
}

const UPPER_ROLE = /^[A-Z0-9][A-Z0-9 ·&/’'.,:+-]*$/;

/** Small labels take positive tracking; big numerals tighten by role. */
export function resolveTracking(
  fontSize: number | undefined,
  letterSpacing: number | undefined,
  uppercase: boolean,
  mode: "light" | "dark",
): number {
  const size = typeof fontSize === "number" ? fontSize : 14;
  if (uppercase && size <= 14) return Math.max(letterSpacing ?? 0, round(size * 0.065));
  if (size < 16) {
    if (letterSpacing != null && letterSpacing > 0) return letterSpacing;
    // Negative tracking on small text is the cramped setting: replace it with air.
    return mode === "light" ? 0.2 : 0.15;
  }
  if (letterSpacing != null) return letterSpacing;
  if (size >= 48) return round(size * -0.02);
  if (size >= 28) return round(size * (mode === "light" ? -0.005 : -0.01));
  if (size >= 16) return round(size * (mode === "light" ? 0.005 : 0));
  return 0;
}

/** True for a style that asks for uppercase or a string that already is. */
export function readsUppercase(style: TextStyle, text: string | null): boolean {
  if (style.textTransform === "uppercase") return true;
  if (!text || text.length < 3) return false;
  return UPPER_ROLE.test(text) && !/[a-z]/.test(text);
}

/** Role tokens for screen typography; components compose these for weight and tracking. */
export const TYPE = {
  /** Largest screen heading: Plans, Food, Analyze, Help. */
  pageTitle: { fontSize: 28, fontWeight: "600", letterSpacing: -0.56, lineHeight: 34 },
  /** One-line summary under a page title. */
  pageSub: { fontSize: 14, fontWeight: "500" },
  /** Centred title in the stack-screen top bar. */
  topBarTitle: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "600", letterSpacing: -0.3 },
  /** Heading inside confirmations and dialogs. */
  dialogTitle: { fontSize: 18, fontWeight: "600", letterSpacing: -0.2 },
  /** Empty-state heading. */
  emptyTitle: { fontSize: 18, fontWeight: "600", letterSpacing: -0.3, textAlign: "center" },
  /** Empty-state supporting copy. */
  emptyBody: { fontSize: 14, fontWeight: "400", lineHeight: 20, textAlign: "center" },
  /** Heading above a section or inside a card. */
  sectionTitle: { fontSize: 16, fontWeight: "600", letterSpacing: -0.2 },
  /** Small strong labels and inline controls. */
  label: { fontSize: 13, fontWeight: "500" },
  /** Inline actions and dialog buttons. */
  action: { fontSize: 14, fontWeight: "600" },
  /** Metadata and count lines beside labels. */
  meta: { fontSize: 12.5, fontWeight: "500" },
  /** Text inside search and form fields. */
  field: { fontSize: 15, fontWeight: "500" },
  /** Section labels: Settings' Account/Food/Daily rhythm, grouped headings. */
  sectionLabel: { fontSize: 13, fontWeight: "500", letterSpacing: 0.52 },
  /** PLANNED / LOGGED and other all-caps labels. */
  uppercaseLabel: { fontSize: 12, fontWeight: "500", letterSpacing: 0.48, textTransform: "uppercase" },
  /** Right-side row values, captions, email, inactive tabs. */
  rowValue: { fontSize: 13, fontWeight: "500", letterSpacing: 0.05 },
  /** List row titles. */
  rowTitle: { fontSize: 16, fontWeight: "500", letterSpacing: 0 },
  /** Meal and pager tabs. */
  tabLabel: { fontSize: 13.5, fontWeight: "600", letterSpacing: 0.2 },
  /** Bottom dock label. */
  navLabel: { fontSize: 13, fontWeight: "600", letterSpacing: 0.13 },
  /** Card and tile titles. */
  cardTitle: { fontSize: 17, fontWeight: "500", letterSpacing: -0.17 },
  /** Body copy. */
  body: { fontSize: 15, fontWeight: "400", letterSpacing: 0 },
} as const satisfies Record<string, TextStyle>;

/** One size and weight for a food name everywhere it appears in a list. */
export const LIST_ITEM_NAME: TextStyle = {
  fontSize: 15,
  fontWeight: "500",
  lineHeight: 20,
  letterSpacing: 0.08,
};

/**
 * The headline figure of a card or tile: fixed weight, tabular digits and optical tracking across
 * calories, water and sleep.
 */
export function statNumber(fontSize: number): TextStyle {
  return {
    fontSize,
    // Large figures take the 700 weight; small ones stay semibold.
    fontWeight: fontSize >= 22 ? "700" : "600",
    // Tracking in em (-0.03 × size): large figures tighten, small ones keep their air.
    letterSpacing: round(fontSize * -0.03),
    fontVariant: ["tabular-nums"],
  };
}

function round(value: number) {
  return Math.round(value * 100) / 100;
}
