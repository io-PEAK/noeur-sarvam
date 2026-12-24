import { StandardColors } from "./standard-colors";

/**
 * Colour is information: neutrals by default, ink for primary actions, one accent blue for
 * on-states and progress, data colours and destructive red only where they carry meaning.
 */
/** Dark mode's one light tone for pills, active tabs and primary fills. */
const INK_SOFT = "#F2F2F5";
const INK_SOFT_WASH = "rgba(242, 242, 245, 0.10)";
const INK_SOFT_TINT = "rgba(242, 242, 245, 0.08)";

export const glassMetrics = { calories: "#FF8248", water: "#24B8F5", sleep: "#9475FF", steps: "#3AA88A" };

/** Matte segmented-control tracks stay distinct from both page and card surfaces. */
export const analyzeTracks = {
  light: {
    range: "#CCD1D9", rangePill: "#555B66", rangeInk: "#FFFFFF",
    card: "#CFD8E6", cardPill: "#FAFAFA", meals: "#DCE1EAAD",
    mealPill: { Breakfast: "#FFEBC7", Lunch: "#D6F3E7", Snack: "#DFEAFF", Dinner: "#E9E4FF" },
  },
  dark: {
    range: "#27282D", rangePill: "#606269", rangeInk: "#FFFFFF",
    card: "#3E3F47", cardPill: "#606064", meals: "#34353B",
    mealPill: { Breakfast: "#795529", Lunch: "#396450", Snack: "#3A5684", Dinner: "#574B80" },
  },
} as const;

export const GlassColors = {
  light: {
    glass: true,

    mode: "light" as const,
    iconGlass: "rgba(255,255,255,0.30)",
    background: "#ECEDEF",
    /** Gradient top stop; `background` is the bottom stop. */
    wash: "#B4B6BB",
    /** Leading-icon circle fill. */
    backgroundElement: "rgba(255,255,255,0.42)",
    /** Lighter wells for fields and chips inside a card. */
    backgroundSelected: "rgba(255,255,255,0.74)",
    /** The one tinted surface for cards, tiles, lists and fields. */
    surface: "#DCE1EAAD",
    surfaceElevated: "#F0F0EF",
    text: "#151517",
    textSecondary: "#515155",
    textTertiary: "#65656B",
    /** Ink: the primary action colour and the active pill. */
    accent: "#171719",
    onAccent: "#FFFFFF",
    /** Accent blue: on-states and progress only, never a filled button. */
    accentBlue: "#315BDA",
    accentPressed: "#3D54C4",
    onAccentBlue: "#FFFFFF",
    accentSoft: "rgba(30, 32, 48, 0.06)",
    accentLight: "rgba(255, 255, 255, 0.55)",
    /** Accent tint for banners and selected washes. */
    accentTint: "rgba(30, 32, 48, 0.06)",
    /** Empty space in every bar, ring and chart. */
    track: "rgba(20,20,25,0.10)",
    /** The same role where the track needs more presence, including off toggles. */
    trackStrong: "rgba(30, 32, 48, 0.16)",
    /** Tracks on a tinted card: translucency adapts to any card fill. */
    tintTrack: "rgba(20,20,25,0.10)",
    /** Accent blue in light; the light tone in dark. */
    lime: "#15161A",
    onLime: "#FFFFFF",
    /** The Analyze pager's active tab: a solid ink pill. */
    navPill: { fill: "#15161A", rim: "#15161A", ink: "#FFFFFF" },
    /** The dark statement card. Text on it uses onEmphasis*. */
    emphasis: "#15161A",
    onEmphasis: "#F5F5F6",
    onEmphasisMuted: "rgba(255, 255, 255, 0.66)",
    ring: "#15161A",
    /** Wash behind a control that uses `ring`. */
    ringSoft: "rgba(49,91,218,0.14)",
    /** Done states read as ink, not a green. */
    green: "#15161A",
    greenSoft: "rgba(30, 32, 48, 0.06)",
    greenText: "#15161A",
    amber: "#EDC46A",
    amberSoft: "rgba(237, 196, 106, 0.25)",
    blue: "#15161A",
    blueSoft: "rgba(30, 32, 48, 0.06)",
    /** Chat bubble for user messages; `onChatUser` is the ink on that fill. */
    chatUser: "#5FBBF0",
    onChatUser: "#FFFFFF",
    chatAssistant: "rgba(30, 32, 48, 0.04)",
    chatBackground: "#E7E8EC",
    chatComposer: "rgba(255, 255, 255, 0.55)",
    /** The assistant cloud, in the standard blues. */
    cloud: {
      rim: "#F4FCFF",
      halo: "rgba(30, 150, 255, 0.22)",
      body: ["#06A3FF", "#18B2FF", "#58CDFF"],
      eye: ["#FFFFFF", "#CDEEFF"],
    },
    water: "#3555B5",
    waterSoft: "rgba(53,85,181,0.14)",
    /** Petal wheel (Energy · Daily), in greys. */
    petalGhost: "rgba(30, 32, 48, 0.06)",
    petalFill: { base: "#E3E3E8", tip: "#C2C2CA", selected: null },
    petalInk: {
      range: "#17181C",
      mer: "rgba(23, 24, 28, 0.62)",
      ghost: "#62646C",
      ghostMer: "rgba(98, 100, 108, 0.62)",
    },
    /** The statement card: ink in both modes. */
    inkCard: "#15161A",
    onInk: "#F5F5F6",
    onInkMuted: "rgba(255, 255, 255, 0.60)",
    /** Tinted card fills all take the one surface. */
    tintNeutral: "rgba(30, 32, 48, 0.04)",
    tintPeach: "rgba(30, 32, 48, 0.04)",
    tintSun: "rgba(30, 32, 48, 0.04)",
    tintSleep: "rgba(30, 32, 48, 0.04)",
    /** Analyze page washes take a pale grey. */
    washEnergy: "#EDEEF2",
    washFood: "#EDEEF2",
    washBody: "#EDEEF2",
    washHabits: "#EDEEF2",
    red: "#CF4A3C",
    redSoft: "rgba(207, 74, 60, 0.10)",
    /** Opaque soft red for a chip on a selected grey. */
    redWash: "#E9D8D5",
    /** Destructive colour, used as icon and text only. */
    danger: "#CF4A3C",
    onDanger: "#FFFFFF",
    /** Macro data colours at full strength. */
    macroCarbs: "#FF719A",
    macroFat: "#FFB83E",
    macroProtein: "#5285FF",
    sourceBlue: "#15161A",
    /** Text-weight macro hues with AA contrast on the tinted surface. */
    macroProteinInk: "#3555B5",
    macroCarbsInk: "#A83E57",
    macroFatInk: "#7A5C14",
    sleep: "#6E64C8",
    sleepSoft: "rgba(110,100,200,0.14)",
    steps: "#2F8F78",
    stepsSoft: "rgba(47,143,120,0.14)",
    /** Home gradient: `heroFrom` fades into `heroTo` (the page background). */
    heroFrom: "#DCE1E9",
    heroTo: "#F5F6F8",
    /** Setting up screen stops, grey top to bottom. */
    setup: { stops: ["#F1F2F5", "#ECEEF1", "#E7E8EC", "#E0E1E7"] },
    /** Daily Target card takes the tinted surface. */
    targetFrom: "#EFF2F7",
    targetTo: "#DDE4EF",
    /** Opaque equivalent of the tint over the page, for floating chrome. */
    tabBar: "#DCE1EAAD",
    tabBarBorder: "rgba(255,255,255,0.88)",
    separator: "rgba(20,20,25,0.11)",
    fieldBorder: "rgba(30, 32, 48, 0.08)",
    fieldFill: "rgba(255,255,255,0.31)",
    sheet: "#F5F5F6",
    scrim: "rgba(0, 0, 0, 0.22)",
    /** Floating surfaces cast a soft shadow. */
    shadow: "0 8px 28px rgba(0,0,0,0.14)",
    /** Card sheen: a white overlay fading down the face. */
    cardGradient: ["rgba(255,255,255,0.38)", "rgba(255,255,255,0.09)", "rgba(30,30,36,0.025)"],
    glassFill: "rgba(236,236,239,0.87)",
    sheetFill: "#F5F5F6",
    cardShadow: "inset 0 1px 2px rgba(255,255,255,0.75), inset 0 -1px 2px rgba(42,54,80,0.055)",
    floatShadow: "0 7px 18px rgba(14,20,35,0.14), 0 1px 4px rgba(14,20,35,0.10)",
    pillShadow: "0 2px 5px rgba(0,0,0,0.13)",
    sheetShadow: "0 -6px 22px rgba(0,0,0,0.09)",
    /** Inner top highlight line on raised surfaces. */
    highlight: "rgba(255,255,255,0.76)",
    /** Hairline outer edge on cards. */
    hairline: "rgba(20,20,25,0.085)",
  },
  dark: {
    glass: true,

    mode: "dark" as const,
    iconGlass: "rgba(255,255,255,0.085)",
    background: "#14151A",
    wash: "#18191F",
    backgroundElement: "rgba(255, 255, 255, 0.06)",
    backgroundSelected: "rgba(255, 255, 255, 0.12)",
    surface: "#34353B",
    surfaceElevated: "#34353B",
    text: "#F2F2F5",
    textSecondary: "#C3C4CB",
    textTertiary: "#A0A1A9",
    accent: INK_SOFT,
    onAccent: "#15161A",
    accentBlue: "#315BDA",
    accentPressed: "#294AB8",
    onAccentBlue: "#FFFFFF",
    accentSoft: "rgba(255, 255, 255, 0.07)",
    accentLight: INK_SOFT_TINT,
    accentTint: "rgba(255, 255, 255, 0.08)",
    track: "rgba(255, 255, 255, 0.10)",
    trackStrong: "rgba(255, 255, 255, 0.16)",
    tintTrack: "rgba(255, 255, 255, 0.10)",
    lime: INK_SOFT,
    onLime: "#15161A",
    /** The Analyze pager's active tab: a quiet light pill in dark. */
    navPill: { fill: INK_SOFT_WASH, rim: "rgba(242, 242, 245, 0.28)", ink: INK_SOFT },
    emphasis: "#26262A",
    onEmphasis: "#F5F5F6",
    onEmphasisMuted: "rgba(255, 255, 255, 0.62)",
    ring: INK_SOFT,
    ringSoft: "rgba(255, 255, 255, 0.10)",
    green: INK_SOFT,
    greenSoft: INK_SOFT_WASH,
    greenText: INK_SOFT,
    amber: "#EDC46A",
    amberSoft: "rgba(237, 196, 106, 0.22)",
    blue: INK_SOFT,
    blueSoft: "rgba(255, 255, 255, 0.08)",
    chatUser: INK_SOFT,
    onChatUser: "#15161A",
    chatAssistant: "rgba(255, 255, 255, 0.07)",
    chatBackground: "#14151A",
    chatComposer: "rgba(255, 255, 255, 0.12)",
    cloud: {
      rim: "#DCD8EE",
      halo: "rgba(126, 137, 181, 0.28)",
      body: ["#4F596F", "#66718B", "#8893AE"],
      eye: ["#FFFDF8", "#D8D6E5"],
    },
    water: "#7C9BF2",
    waterSoft: "rgba(124,156,242,0.18)",
    petalGhost: "#3A3A3E",
    petalFill: { base: "#E4E4E6", tip: "#C6C6CC", selected: "#C6C6CC" },
    petalInk: {
      range: "#111111",
      mer: "#111111",
      ghost: "#F5F5F6",
      ghostMer: "rgba(245, 245, 246, 0.70)",
    },
    inkCard: "#232428",
    onInk: "#F5F5F6",
    onInkMuted: "rgba(255, 255, 255, 0.58)",
    tintNeutral: "rgba(255, 255, 255, 0.07)",
    tintPeach: "rgba(255, 255, 255, 0.07)",
    tintSun: "rgba(255, 255, 255, 0.07)",
    tintSleep: "rgba(255, 255, 255, 0.07)",
    washEnergy: "#18191F",
    washFood: "#18191F",
    washBody: "#18191F",
    washHabits: "#18191F",
    red: "#FF7A6B",
    redSoft: "rgba(255, 122, 107, 0.14)",
    redWash: "#3E3331",
    danger: "#E5534B",
    onDanger: "#FFFFFF",
    macroCarbs: "#FF719A",
    macroFat: "#FFB83E",
    macroProtein: "#5285FF",
    sourceBlue: INK_SOFT,
    macroProteinInk: "#7C9BF2",
    macroCarbsInk: "#F09BAF",
    macroFatInk: "#EDC46A",
    sleep: "#B0A3FF",
    sleepSoft: "rgba(176,163,255,0.18)",
    steps: "#5EC4A8",
    stepsSoft: "rgba(94,196,168,0.18)",
    heroFrom: "#1A1B22",
    heroTo: "#14151A",
    setup: { stops: ["#1A1B22", "#18191F", "#16171C", "#14151A"] },
    targetFrom: "rgba(255, 255, 255, 0.10)",
    targetTo: "rgba(255, 255, 255, 0.06)",
    tabBar: "#34353B",
    tabBarBorder: "rgba(255, 255, 255, 0.08)",
    separator: "rgba(255, 255, 255, 0.10)",
    fieldBorder: "rgba(255, 255, 255, 0.10)",
    fieldFill: "rgba(255,255,255,0.08)",
    sheet: "#23242A",
    scrim: "rgba(0,0,0,0.48)",
    shadow: "0 9px 26px rgba(0,0,0,0.42)",
    cardGradient: ["rgba(255, 255, 255, 0.08)", "rgba(255, 255, 255, 0)"],
    glassFill: "rgba(255, 255, 255, 0.07)",
    sheetFill: "#23242A",
    cardShadow: "inset 0 1px 2px rgba(255,255,255,0.10), inset 0 -1px 2px rgba(0,0,0,0.14)",
    floatShadow: "0 7px 18px rgba(0,0,0,0.36)",
    pillShadow: "0 2px 6px rgba(0,0,0,0.28)",
    sheetShadow: "0 -5px 20px rgba(0,0,0,0.28)",
    highlight: "rgba(255, 255, 255, 0.14)",
    hairline: "rgba(255,255,255,0.12)",
  },
} as const;

export const Colors = StandardColors;

export type ThemeMode = "light" | "dark";
export type ThemeColors = (typeof Colors)[ThemeMode] | (typeof GlassColors)[ThemeMode];
export type ThemeColor = keyof ThemeColors;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

/** Squircle radii: containers, tiles, and fully rounded pills. */
export const Radius = {
  group: 30,
  tile: 26,
  pill: 999,
} as const;

/** Bottom padding every scrolling screen needs so content clears the floating tab bar. */
export const TAB_BAR_CLEARANCE = 92;

/** No drop shadows anywhere; separation is tonal only. */
export const POPOVER_SHADOW = "0 0 0 rgba(0, 0, 0, 0)";

/** Diameter of the round controls in a page's top bar. */
export const HEADER_BUTTON_SIZE = 48;

/** Glyph size for the icons inside those buttons. */
export const HEADER_ICON_SIZE = Math.round(HEADER_BUTTON_SIZE * 0.44);

/** Extra bottom padding for Home only: the chat cloud rides above the dock's + button and pokes
 *  about 50pt past the dock, so the last card needs the room. */
export const MASCOT_CLEARANCE = 56;
