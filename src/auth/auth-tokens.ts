/** Shared signed-out palette: powder wash, near-black ink, serif × sans type. Get-started and
 *  sign-up both pull from here so the two never drift apart. */
export const AUTH_T = {
  sky: "#9FBCE8",
  haze: "#DEE8F3",
  pale: "#F7F8F5",
  ink: "#17191D",
  inkHover: "#24282E",
  brand: "#101828",
  slate: "#57606B",
  soft: "#69727D",
  red: "#B3261E",
  /** A completed address change: the same green the app's verified seal uses. */
  green: "#2E9E6B",
  greenText: "#1F7A52",
  greenLine: "rgba(46, 158, 107, 0.26)",
  /** Translucent white notice card that lifts off the wash without cutting it. */
  noticeCard: "rgba(255, 255, 255, 0.74)",
  pressedFill: "#FAFBFD",
  /** Hairline field borders, at rest and while focused. */
  border: "rgba(23, 25, 29, 0.14)",
  borderFocus: "rgba(23, 25, 29, 0.55)",
  /** Quiet inactive progress-dots. */
  dotMuted: "rgba(23, 25, 29, 0.24)",
  fieldFill: "#FFFFFF",
};

export const AUTH_WASH = {
  colors: [AUTH_T.sky, AUTH_T.haze, AUTH_T.pale] as [string, string, string],
  locations: [0, 0.55, 1] as [number, number, number],
};

/** Per-step washes drawn from each illustration's palette. The final stop is always the shared
 *  pale so fields and buttons keep their contrast on every step. */
export const STEP_WASH: Record<keyof Values, {
  colors: [string, string, string];
  locations: [number, number, number];
}> = {
  name: {
    colors: ["#F5D3C1", "#F8E7DD", "#F7F8F5"],
    locations: [0, 0.55, 1],
  },
  email: {
    colors: ["#C3D5D8", "#E0E9E9", "#F7F8F5"],
    locations: [0, 0.55, 1],
  },
  password: {
    colors: ["#B0C4C9", "#D9E2E4", "#F7F8F6"],
    locations: [0, 0.55, 1],
  },
};

export type Values = { name: string; email: string; password: string };

/** Login wash from the Lavender illustration; one palette for both steps, ending on the shared pale. */
export const LOGIN_WASH: {
  colors: [string, string, string];
  locations: [number, number, number];
} = {
  colors: ["#CFC4E4", "#E6DFF0", "#F7F7F6"],
  locations: [0, 0.55, 1],
};

/** Recovery washes from each page's artwork: gold for the code, login lavender for the new
 *  password. Both end on the shared pale to keep login's field and button contrast. */
export const RESET_WASH = {
  code: {
    colors: ["#EBD3A0", "#F7EBD2", "#F7F8F5"] as [string, string, string],
    locations: [0, 0.55, 1] as [number, number, number],
  },
  password: LOGIN_WASH,
};

export const SERIF = "InstrumentSerif_400Regular";
export const SERIF_ITALIC = "InstrumentSerif_400Regular_Italic";
export const BODY = "Inter_400Regular";
export const BODY_MED = "Inter_500Medium";
export const BODY_SEMI = "Inter_600SemiBold";
/** The onboarding step headings and big numbers run heavier than the signed-out text. */
export const BODY_BOLD = "Inter_700Bold";
/** Summary numerals use the 600 cut; the 800 cut is not loaded. */
export const BODY_XB = "Inter_600SemiBold";
