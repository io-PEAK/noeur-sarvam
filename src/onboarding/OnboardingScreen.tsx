import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/components/ui/app-text";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, {
  Easing,
  FadeInDown,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Bell, BellOff, Camera, Check, ChevronDown, ChevronLeft, ClipboardPaste, LogOut, Minus, Plus, Search } from "lucide-react-native";
import { AUTH_T as FG, BODY_MED, BODY_SEMI, BODY_BOLD, BODY_XB } from "@/auth/auth-tokens";
import { HEADER_BUTTON_SIZE } from "@/constants/theme";
import { useReduceMotion } from "@/components/ui/ai-status";
import { dismissKeyboard, useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { useNutrition } from "@/data/nutrition-context";
import { useAuth } from "@/auth/AuthContext";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { withMinDelay } from "@/lib/min-delay";
import { LOCAL_KEYS } from "@/data/local-data";
import { DEFAULT_REMINDERS, WATER_GOAL_DEFAULT_ML, type PlanTier, type ReminderSettings, type UserProfile } from "@/data/profile";
import {
  LIMITS,
  clamp,
  computeTargets,
  type Activity,
  type Goal,
  type Pace,
  type Sex,
} from "@/lib/targets";
import { haptics } from "@/lib/haptics";
import { sanitizeDecimal, feetInchesToInches } from "@/lib/decimal";
import { TimeWheelSheet } from "@/components/ui/time-sheet";
import type { PlanIntent } from "@/data/plan-intent";
import { configureReminders } from "@/lib/reminders";
import { normalizeReminders, setEveryReminder, toggleReminder } from "@/lib/reminder-settings";
import { PastePlanPopup } from "@/components/plan-paste";
import { usePlan } from "@/data/plan-context";
import { type SetupSummary } from "@/lib/setup-lines";
import {
  MAX_SLEEP_MINUTES,
  MIN_SLEEP_MINUTES,
  SLEEP_GOAL_HOUR_OPTIONS,
  SLEEP_GOAL_HOURS,
  SLEEP_GOAL_MINUTE_OPTIONS,
  clockToSleepGoal,
  formatSleepGoal,
  normalizeSleepGoal,
  sleepGoalToClock,
} from "@/lib/sleep-time";

const STEPS = ["intro", "body", "goal", "activity", "food", "hydration", "reminders", "target", "mealplan", "tier"] as const;
type Step = (typeof STEPS)[number];

/** The onboarding skin, minimal white: plain paper, bold ink headings, mono selection, black
 *  pill. Ink and slate match the signed-out screens so sign-up reads as part of the app. */
const ONB = {
  paper: "#FFFFFF",
  ink: FG.ink,
  slate: "#57606B",
  faint: "#9AA1AC",
  line: "#E8EAED",
  fill: "#F4F5F7",
  pillOff: "#E4E7EA",
  red: "#BF3B2B",
};

const GOALS: { id: Goal; title: string; sub: string }[] = [
  { id: "fatloss", title: "Lose fat", sub: "A steady calorie deficit with high protein" },
  { id: "muscle", title: "Build muscle", sub: "A small surplus to fuel training" },
  { id: "recomp", title: "Stay lean, get stronger", sub: "Eat at maintenance and train hard" },
];
const PACES: { id: Pace; label: string }[] = [
  { id: 0.25, label: "Gentle" },
  { id: 0.5, label: "Steady" },
  { id: 0.75, label: "Faster" },
];
const ACTIVITIES: { id: Activity; title: string; sub: string }[] = [
  { id: "sedentary", title: "Mostly sitting", sub: "Desk work, little exercise" },
  { id: "light", title: "Lightly active", sub: "Walks, or 1 to 2 workouts a week" },
  { id: "moderate", title: "Moderately active", sub: "3 to 5 workouts a week" },
  { id: "active", title: "Very active", sub: "Daily hard training or a physical job" },
];
const DIETS: { id: UserProfile["diet"]; label: string }[] = [
  { id: "veg", label: "Vegetarian" },
  { id: "eggetarian", label: "Eggetarian" },
  { id: "nonveg", label: "Non-veg" },
  { id: "vegan", label: "Vegan" },
];
/** Cuisine cards name their dishes: "Global" and "A mix" meant nothing without them. */
const CUISINE_CARDS: { id: UserProfile["cuisine"]; title: string; sub: string }[] = [
  { id: "indian", title: "Indian", sub: "Dal, roti, sabzi, poha and biryani" },
  { id: "global", title: "Global", sub: "Pasta, salads, bowls and sushi" },
  { id: "fusion", title: "A mix of both", sub: "Indian at home, global when out" },
];

/** Reminder slots, asked as meals with times the user sets here. Keys mirror ReminderSettings
 *  so nothing downstream changes shape. */
const REMINDER_SLOTS = [
  { key: "morning", title: "Breakfast", sub: "Your first meal of the day" },
  { key: "afternoon", title: "Lunch", sub: "The midday plate" },
  { key: "snack", title: "Snack", sub: "Somewhere between the meals" },
  { key: "evening", title: "Dinner", sub: "Dinner and the last log" },
] as const;
type ReminderSlotKey = (typeof REMINDER_SLOTS)[number]["key"];

const num = (v: string) => {
  const n = parseFloat(v.replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};

/** A value inside the range the calorie maths accepts. */
const inRange = (v: string, r: readonly [number, number]) => num(v) >= r[0] && num(v) <= r[1];

/** The two ways a height can be written. The app stores centimetres; the screen shows either
 *  without changing the value. */
type HeightUnit = "cm" | "in";
const HEIGHT_UNITS = [
  { value: "cm", label: "cm", name: "Centimetres" },
  { value: "in", label: "in", name: "Inches" },
] as const;
const CM_PER_IN = 2.54;
const cmToIn = (cm: number) => cm / CM_PER_IN;
const inToCm = (inches: number) => inches * CM_PER_IN;
/** One decimal for inches: five foot ten is 70.9 in, short enough for the box. */
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Height limits in the screen's unit. Inches roll whole and round outward, so nobody valid in
 *  centimetres is locked out. */
const heightRange = (unit: HeightUnit): readonly [number, number] =>
  unit === "cm" ? LIMITS.heightCm : [Math.floor(cmToIn(LIMITS.heightCm[0])), Math.ceil(cmToIn(LIMITS.heightCm[1]))];

/** A resumed draft can hold feet grammar ("5'10"); convert it once to the unit's plain number
 *  so validators and rulers read decimals. */
const plainHeight = (text: string, unit: HeightUnit): string => {
  const feet = feetInchesToInches(text);
  if (feet == null) return text;
  return String(unit === "cm" ? round1(feet * CM_PER_IN) : round1(feet));
};

/** Water is typed, not picked: goal 0.5–15 L, bottle 0.1–10 L. Typing refuses past the
 *  ceiling; committing settles into the band. */
const WATER_RANGE = [500, 15000] as const;
const BOTTLE_RANGE = [100, 10000] as const;

/** Ruler ranges match the calorie maths' limits; each opens on a mid-range start so ticks
 *  show on both sides of the needle. */
const RULER_FIELDS = {
  age: { min: LIMITS.age[0], max: LIMITS.age[1], suffix: "yrs", fallback: 35 },
  height: { min: LIMITS.heightCm[0], max: LIMITS.heightCm[1], suffix: "cm", fallback: 175 },
  weight: { min: LIMITS.weightKg[0], max: LIMITS.weightKg[1], suffix: "kg", fallback: 140 },
} as const;
type RulerField = keyof typeof RULER_FIELDS;
type BodyEditor = { field: RulerField };

/** The ruler in the screen's unit: the same tape counted in centimetres or inches. */
const rulerFor = (
  field: RulerField,
  heightUnit: HeightUnit,
): { min: number; max: number; suffix: string; fallback: number } => {
  if (field !== "height") return RULER_FIELDS[field];
  const [lo, hi] = heightRange(heightUnit);
  if (heightUnit === "cm") return { min: lo, max: hi, suffix: "cm", fallback: 175 };
  return { min: lo, max: hi, suffix: "in", fallback: round1(cmToIn(175)) };
};

/** Every choice list, kept at module level so the draft validator validates against the
 *  exact values the UI renders. */
const SEXES = ["male", "female", "other"] as const;
const GOAL_IDS = ["muscle", "fatloss", "recomp"] as const;
const ACTIVITY_IDS = ["sedentary", "light", "moderate", "active"] as const;
const DIET_IDS = ["veg", "eggetarian", "nonveg", "vegan"] as const;
const CUISINE_IDS = ["indian", "global", "fusion"] as const;

/** A kill mid-onboarding resumes on the same step with the same answers instead of
 *  playing the questions from zero. The whole draft lands here on every change and is
 *  cleared the moment the profile is saved for real. */
const DRAFT_KEY = LOCAL_KEYS.onboardingDraft;

type OnboardingDraft = {
  step: Step;
  sex: Sex | null;
  age: string;
  height: string;
  heightUnit: HeightUnit;
  weight: string;
  goal: Goal;
  pace: Pace;
  targetW: string;
  activity: Activity | null;
  diet: (typeof DIET_IDS)[number];
  cuisine: (typeof CUISINE_IDS)[number];
  waterGoal: number;
  glass: number | null;
  sleepGoal: number;
  reminders: ReminderSettings;
  kcalAdjust: number;
  proteinAdjust: number;
  fatAdjust: number;
  planChoice: PlanIntent | "later" | null;
};

const PACE_IDS: readonly Pace[] = [0.25, 0.5, 0.75];
const isPace = (v: number): v is Pace => (PACE_IDS as readonly number[]).includes(v);

const pickList = <T extends string>(value: unknown, list: readonly T[]): T | undefined =>
  typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : undefined;

const pickNumber = (value: unknown, lo: number, hi: number): number | undefined => {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return value >= lo && value <= hi ? value : undefined;
};

/** Stage-by-stage validation, because a torn write or an older shape must never crash
 *  the screen: anything unrecognised falls back to the seed the component already chose. */
const parseDraft = (raw: unknown): Partial<OnboardingDraft> & { step?: Step } | null => {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? sanitizeDecimal(v) : undefined);
  let reminders: ReminderSettings | undefined;
  if (d.reminders && typeof d.reminders === "object") {
    const r = d.reminders as Record<string, unknown>;
    const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
    const time = (v: unknown, fallback: string) => (typeof v === "string" && /^\d{2}:\d{2}$/.test(v) ? v : fallback);
    reminders = {
      enabled: bool(r.enabled, true),
      morning: bool(r.morning, true),
      afternoon: bool(r.afternoon, true),
      snack: bool(r.snack, true),
      evening: bool(r.evening, true),
      morningTime: time(r.morningTime, DEFAULT_REMINDERS.morningTime),
      afternoonTime: time(r.afternoonTime, DEFAULT_REMINDERS.afternoonTime),
      snackTime: time(r.snackTime, DEFAULT_REMINDERS.snackTime),
      eveningTime: time(r.eveningTime, DEFAULT_REMINDERS.eveningTime),
    };
  }
  const kcal = pickNumber(d.kcalAdjust, -900, 900);
  const protein = pickNumber(d.proteinAdjust, -500, 500);
  const fat = pickNumber(d.fatAdjust, -500, 500);
  const water = pickNumber(d.waterGoal, WATER_RANGE[0], WATER_RANGE[1]);
  const glass = pickNumber(d.glass, BOTTLE_RANGE[0], BOTTLE_RANGE[1]);
  const sleepRaw = pickNumber(d.sleepGoal, MIN_SLEEP_MINUTES / 60, MAX_SLEEP_MINUTES / 60);
  const sleepGoal = sleepRaw === undefined ? undefined : normalizeSleepGoal(sleepRaw);
  return {
    step: pickList(d.step, STEPS),
    sex: pickList(d.sex, SEXES),
    age: str(d.age),
    height: plainHeight(
      typeof d.height === "string" ? sanitizeDecimal(d.height, 3, true) : "",
      d.heightUnit === "in" ? "in" : "cm",
    ),
    heightUnit: d.heightUnit === "in" ? "in" : "cm",
    weight: str(d.weight),
    goal: pickList(d.goal, GOAL_IDS),
    pace: typeof d.pace === "number" && isPace(d.pace) ? d.pace : undefined,
    targetW: str(d.targetW),
    activity: pickList(d.activity, ACTIVITY_IDS),
    diet: pickList(d.diet, DIET_IDS),
    cuisine: pickList(d.cuisine, CUISINE_IDS),
    waterGoal: water,
    glass: glass,
    sleepGoal,
    reminders,
    kcalAdjust: kcal,
    proteinAdjust: protein,
    fatAdjust: fat,
    planChoice: pickList(d.planChoice, ["paste", "build"] as const) ?? (d.planChoice === "later" ? "later" : undefined),
  };
};

export function OnboardingScreen({ onComplete, onDone }: { onComplete?: () => void; onDone?: (summary: SetupSummary) => void }) {
  const kb = useKeyboardHeight();
  const reduce = useReduceMotion();
  const { profile, saveProfile, logWeight } = useNutrition();
  const { user, demoMode, signOut } = useAuth();
  // A signed-in person can leave the questions without finishing them. Settings puts the
  // same small control at the top of its bar; here it sits in the right-hand slot.
  const signedIn = !!user && !demoMode;
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signBusy, setSignBusy] = useState(false);
  const doSignOut = async () => {
    haptics.light();
    setSignBusy(true);
    await withMinDelay(signOut().catch(() => {}), 600);
    setSignBusy(false);
    setSignOutOpen(false);
  };
  const [stepIdx, setStepIdx] = useState(0);
  const step: Step = STEPS[stepIdx];

  const [sex, setSex] = useState<Sex | null>(profile.sex ?? null);
  const [age, setAge] = useState(profile.age ? String(profile.age) : "");
  const [height, setHeight] = useState(profile.heightCm ? String(profile.heightCm) : "");
  const [heightUnit, setHeightUnit] = useState<HeightUnit>("cm");
  const [weight, setWeight] = useState(profile.weightKg ? String(profile.weightKg) : "");
  const [goal, setGoal] = useState<Goal>(profile.goal);
  const [pace, setPace] = useState<Pace>(profile.pace ?? 0.5);
  const [targetW, setTargetW] = useState(profile.targetWeightKg ? String(profile.targetWeightKg) : "");
  const [activity, setActivity] = useState<Activity | null>(profile.activity ?? null);
  const [diet, setDiet] = useState(profile.diet);
  const [cuisine, setCuisine] = useState(profile.cuisine);
  const [waterGoal, setWaterGoal] = useState(profile.waterGoalMl ?? WATER_GOAL_DEFAULT_ML);
  const [glass, setGlass] = useState<number | null>(profile.glassMl ?? 750);
  /** The fields type as text and land as numbers: the committed value is what maths
   *  and the draft read, the text is only what the box is showing while it is held. */
  const [waterText, setWaterText] = useState(String(profile.waterGoalMl ?? WATER_GOAL_DEFAULT_ML));
  const [glassText, setGlassText] = useState(profile.glassMl ? String(profile.glassMl) : "750");
  const [sleepGoal, setSleepGoal] = useState(() => normalizeSleepGoal(profile.sleepGoalHours ?? SLEEP_GOAL_HOURS));
  const [sleepWheel, setSleepWheel] = useState(false);
  /** A fresh rhythm: every meal on, at the times the app ships with, and every time
   *  belongs to the user. A profile that already has reminders keeps its own. */
  const [reminders, setReminders] = useState(() =>
    normalizeReminders(profile.reminders ?? DEFAULT_REMINDERS),
  );
  /** The master switch is only a summary of the four meals. */
  const anyMealReminder = reminders.morning || reminders.afternoon || reminders.snack || reminders.evening;
  const [kcalAdjust, setKcalAdjust] = useState(0);
  /** Protein and fat are the two macros the user may override: tap the number, type the
   *  grams. Carbs is not editable — it absorbs every other choice so the macros still
   *  add up to the calorie target. Stored as offsets from the estimate, like kcalAdjust. */
  const [proteinAdjust, setProteinAdjust] = useState(0);
  const [fatAdjust, setFatAdjust] = useState(0);
  const [editMacro, setEditMacro] = useState<"protein" | "fat" | null>(null);
  const [planChoice, setPlanChoice] = useState<PlanIntent | "later" | null>(null);
  /** Free is the only tier that can actually be picked today; the state exists so the day
   *  payments land, Pro and Max just stop being dormant cards — nothing else moves. */
  const [planTier, setPlanTier] = useState<PlanTier>("free");
  // The draft save waits for the restore to finish reading. Both run on mount — the save is
  // synchronous with the first render, the restore is not — and an early save would overwrite
  // the saved draft with the fresh, empty state before the restore ever read it.
  const restored = useRef(false);
  // The paste sheet lives on this step so "Paste a plan" finishes here, in the flow. When a
  // plan has been read, the step no longer hands off to the Plans page at all.
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState(false);

  /** A choice away from a pasted plan has to leave the plan behind with it: the paste step
   *  saved the parsed week on the spot, so building fresh or logging bare has to undo it —
   *  device, cloud, and ticks alike — or the app opens with a plan nobody asked for. */
  const choosePlan = (choice: PlanIntent | "later") => {
    setPlanChoice(choice);
    if (choice !== "paste" && pasted) {
      clearPlan();
      setPasted(false);
      setPasteOpen(false);
    }
  };
  const { savePlan, clearPlan } = usePlan();
  const [error, setError] = useState<string | null>(null);

  /** The reminder slots are asked as meals: all of them on, and every time belongs to the
   *  user. Zero slots simply means reminders off (normalised at save). */
  const [timeSlot, setTimeSlot] = useState<ReminderSlotKey | null>(null);
  /** The keyboard eats the bottom of the page. Anything the person is meant to read while
   *  they type — the scale under the number row, the field itself — has to be brought up
   *  above it, so the step tracks what must stay on screen and scrolls itself there. */
  const [keepVisible, setKeepVisible] = useState<"ruler" | "target" | null>(null);
  const stepScrollRef = useRef<ScrollView>(null);
  const stepScrollY = useRef(0);
  const pagerBoxRef = useRef<View>(null);
  const rulerRef = useRef<View>(null);
  const targetFieldRef = useRef<View>(null);
  /** Times are stored "HH:MM" and shown the way Settings shows them, in the person's own clock. */
  const timeFor = (slot: ReminderSlotKey) => {
    const [hh, mm] = (reminders[`${slot}Time`] ?? "09:00").split(":").map(Number);
    const date = new Date();
    date.setHours(hh || 0, mm || 0, 0, 0);
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  };

  /** A kill mid-flight resumes: the draft is validated stage by stage and only the
   *  recognisable fields are applied, so an old shape also lands on the right step
   *  without clobbering the rest. */
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(DRAFT_KEY);
        if (!alive || !raw) return;
        const d = parseDraft(JSON.parse(raw));
        if (!d) return;
        if (d.sex) setSex(d.sex);
        if (d.age !== undefined) setAge(d.age);
        if (d.height !== undefined) setHeight(d.height);
        if (d.heightUnit !== undefined) setHeightUnit(d.heightUnit);
        if (d.weight !== undefined) setWeight(d.weight);
        if (d.goal) setGoal(d.goal);
        if (d.pace !== undefined) setPace(d.pace);
        if (d.targetW !== undefined) setTargetW(d.targetW);
        if (d.activity !== undefined) setActivity(d.activity);
        if (d.diet) setDiet(d.diet);
        if (d.cuisine) setCuisine(d.cuisine);
        if (d.waterGoal !== undefined) {
          setWaterGoal(d.waterGoal);
          setWaterText(String(d.waterGoal));
        }
        if (d.glass !== undefined) {
          setGlass(d.glass);
          setGlassText(d.glass === null ? "" : String(d.glass));
        }
        if (d.sleepGoal !== undefined) setSleepGoal(d.sleepGoal);
        if (d.reminders) setReminders(normalizeReminders(d.reminders));
        if (d.kcalAdjust !== undefined) setKcalAdjust(d.kcalAdjust);
        if (d.proteinAdjust !== undefined) setProteinAdjust(d.proteinAdjust);
        if (d.fatAdjust !== undefined) setFatAdjust(d.fatAdjust);
        if (d.planChoice !== undefined) setPlanChoice(d.planChoice);
        const idx = d.step ? STEPS.indexOf(d.step) : -1;
        if (idx >= 0) {
          // A draft can point at a step the answers cannot support — a target without a
          // body behind it. Land on the body step instead of on a blank one.
          const draftBodyOk =
            !!d.sex &&
            inRange(d.age ?? "", LIMITS.age) &&
            inRange(d.height ?? "", LIMITS.heightCm) &&
            inRange(d.weight ?? "", LIMITS.weightKg);
          setStepIdx(draftBodyOk ? idx : STEPS.indexOf("body"));
        }
      } catch {
        // A corrupt draft is simply a fresh start; nothing above has changed.
      } finally {
        // The first allowed write is next: either the restored state or the fresh one.
        restored.current = true;
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  /** Persist every change so the next launch opens on this step; cleared once the profile is
   *  saved. The first write waits for the restore, or it could erase the draft being read. */
  useEffect(() => {
    if (!restored.current) return;
    void AsyncStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        step,
        sex,
        age,
        height,
        heightUnit,
        weight,
        goal,
        pace,
        targetW,
        activity,
        diet,
        cuisine,
        waterGoal,
        glass,
        sleepGoal,
        reminders,
        kcalAdjust,
        proteinAdjust,
        fatAdjust,
        planChoice,
      } satisfies OnboardingDraft),
    ).catch(() => {});
  }, [step, sex, age, height, heightUnit, weight, goal, pace, targetW, activity, diet, cuisine, waterGoal, glass, sleepGoal, reminders, kcalAdjust, proteinAdjust, fatAdjust, planChoice]);

  /** The height as the maths wants it, even mid-feet-grammar: a tap on Continue does not
   *  blur the typing box, so every read canonicalises on the spot instead of trusting the
   *  raw text to have been settled by a keyboard dismiss. */
  const plainHeight = (() => {
    const feet = feetInchesToInches(height);
    if (feet == null) return height;
    return heightUnit === "in" ? String(round1(feet)) : String(round1(feet * CM_PER_IN));
  })();

  const bodyOk = sex !== null && num(age) > 0 && num(plainHeight) > 0 && num(weight) > 0;
  const stats =
    sex && activity && bodyOk
      ? {
          sex,
          age: clamp(num(age), LIMITS.age),
          /** The screen speaks the person's unit; the maths always reads centimetres. */
          heightCm: clamp(heightUnit === "in" ? round1(inToCm(num(plainHeight))) : num(plainHeight), LIMITS.heightCm),
          weightKg: clamp(num(weight), LIMITS.weightKg),
          activity,
          goal,
          pace,
        }
      : null;
  const targets = stats ? computeTargets(stats) : null;
  const finalKcal = targets ? Math.max(targets.calories + kcalAdjust, 1000) : 0;
  /** Protein and fat can be typed by the user; everything else keeps its own estimate.
   *  Carbs still rides only the calorie nudge, so one override never rewrites the rest
   *  of the card — the calorie target is the scientifically worked number, untouched. */
  const proteinShown = targets ? Math.min(400, Math.max(20, targets.protein + proteinAdjust)) : 0;
  const fatShown = targets ? Math.min(250, Math.max(10, targets.fat + fatAdjust)) : 0;
  const carbsAdj = targets ? Math.max(targets.carbs + Math.round((finalKcal - targets.calories) / 4), 0) : 0;
  /** Committing a typed macro: clamp into the same band the display clamps, and keep the
   *  difference from the estimate. An empty field just closes it, leaving things as they were. */
  const [macroText, setMacroText] = useState("");
  const commitMacro = (which: "protein" | "fat", raw: string) => {
    const n = Math.round(num(raw));
    if (!targets || n <= 0) {
      setEditMacro(null);
      return;
    }
    if (which === "protein") setProteinAdjust(Math.min(400, Math.max(20, n)) - targets.protein);
    else setFatAdjust(Math.min(250, Math.max(10, n)) - targets.fat);
    setEditMacro(null);
  };
  /** Opening one macro closes the other with a commit: the old field unmounts and its
   *  blur never fires, so the switch itself has to carry the value across. Opening an
   *  already open macro is just a tap back into the field. */
  const startEdit = (which: "protein" | "fat") => {
    if (editMacro === which) return;
    if (editMacro) commitMacro(editMacro, macroText);
    setMacroText(String(which === "protein" ? proteinShown : fatShown));
    setEditMacro(which);
  };
  /** The activity in words, for the sentence that says where the number came from. */
  const activityTitle = ACTIVITIES.find((a) => a.id === activity)?.title ?? "steady";

  /** Body fields share one editor slot. One tap on a field opens it: the box becomes a
   *  keyboard and that field's scale slides in under the row, so the number can be typed
   *  or rolled. The scale follows what is typed, but never writes over it. */
  const [editor, setEditor] = useState<BodyEditor | null>(null);
  /** Which field the keyboard belongs to, so a blur from the field we just left cannot
   *  close the one the person moved to. */
  const typingField = useRef<RulerField | null>(null);
  const openField = (field: RulerField) => {
    haptics.light();
    typingField.current = field;
    setEditor({ field });
    // The scale slides in under the row, and the keyboard takes the bottom of the page:
    // the step scrolls them both into view.
    setKeepVisible("ruler");
  };
  const endTyping = (field: RulerField) => {
    if (typingField.current !== field) return;
    if (field === "height") {
      // Settle the feet forms into the unit's plain number (5'10 → 70 in or 178 cm) so consumers
      // read ordinary decimals. Unparseable input falls back to digits.
      const feet = feetInchesToInches(height);
      if (feet != null) {
        setHeight(heightUnit === "in" ? String(round1(feet)) : String(round1(feet * CM_PER_IN)));
      } else if (/[^\d.]/.test(height)) {
        // An unreadable height form (9 11, or a stray mark) is dropped rather than
        // stripped into digits: sanitizing "9 11" would leave 911 cm and pretend the
        // person typed it. Empty is honest and ready for a real number.
        setHeight("");
      }
    }
    typingField.current = null;
    if (overField === field) setOverField(null);
    setEditor((current) => (current && current.field === field ? null : current));
    setKeepVisible(null);
  };

  /** Bring the bit that matters above the keyboard. Measured in window coordinates, so it
   *  holds whether the window resized for the keyboard or simply sits under it. */
  const revealKeepVisible = useCallback(() => {
    const scroll = stepScrollRef.current;
    const target = keepVisible === "ruler" ? rulerRef.current : targetFieldRef.current;
    if (!scroll || !target) return;
    target.measureInWindow((_x, y, _w, h) => {
      // The pager box is the step's own viewport: the scroller fills it exactly.
      pagerBoxRef.current?.measureInWindow((_sx, sy, _sw, sh) => {
        const hidden = y + h - (sy + sh);
        if (hidden > 4) scroll.scrollTo({ y: stepScrollY.current + hidden + 12, animated: true });
      });
    });
  }, [keepVisible]);

  useEffect(() => {
    stepScrollY.current = 0;
  }, [stepIdx]);

  /** The keyboard arrives after the field does, and the page shrinks when it lands, so the
   *  reveal runs on every change of the keyboard height and once more a beat later, in
   *  case the scale was still settling. */
  useEffect(() => {
    if (!keepVisible) return;
    const first = setTimeout(revealKeepVisible, 120);
    const second = setTimeout(revealKeepVisible, 420);
    return () => {
      clearTimeout(first);
      clearTimeout(second);
    };
  }, [keepVisible, kb, revealKeepVisible]);
  /** Keypad entry: sanitized up front, so what lives in the box is always typeable, and
   *  held at the field's own ceiling — a digit that would push the number past its limit
   *  is refused, and the box turns red to say so. */
  const [overField, setOverField] = useState<RulerField | null>(null);
  const setBodyText = (field: RulerField, raw: string) => {
    // Keep the feet grammar verbatim while typing so the state never rewrites under the caret;
    // endTyping settles it into the unit's number. Other fields keep decimal hygiene as they type.
    const feetMode = field === "height";
    const text = feetMode ? raw.slice(0, 12) : sanitizeDecimal(raw);
    // A feet form is compared in the unit on screen — 5 11 is 71 in, not NaN — so a
    // readable feet entry that lands past the tape still hits the ceiling.
    const parsedFeet = feetMode ? feetInchesToInches(text) : null;
    const n =
      parsedFeet != null ? (heightUnit === "cm" ? parsedFeet * CM_PER_IN : parsedFeet) : Number(text);
    if (text !== "" && Number.isFinite(n) && n > rulerFor(field, heightUnit).max) {
      // A refused keystroke clears the box: otherwise the native field keeps a value the state
      // never accepted, and the next keystroke is checked against that ghost.
      setOverField(field);
      if (field === "age") setAge("");
      else if (field === "height") setHeight("");
      else setWeight("");
      return;
    }
    if (overField === field) setOverField(null);
    if (field === "age") setAge(text);
    else if (field === "height") setHeight(text);
    else setWeight(text);
  };
  const bodyNumber = (field: RulerField) => {
    const spec = rulerFor(field, heightUnit);
    if (field === "height") {
      const feet = feetInchesToInches(height);
      if (feet != null) {
        return heightUnit === "cm" ? round1(feet * CM_PER_IN) : round1(feet);
      }
    }
    const raw = Number(field === "age" ? age : field === "height" ? height : weight);
    return Number.isFinite(raw) && raw >= spec.min ? raw : spec.fallback;
  };
  const setBodyNumber = (field: RulerField, n: number) => {
    const text = String(n);
    if (overField === field) setOverField(null);
    if (field === "age") setAge(text);
    else if (field === "height") setHeight(text);
    else setWeight(text);
  };

  /** The hint under the body row: an example grammar, or the live conversion once the
   *  box holds a readable feet form, so centimetre mode never leaves "5 11" looking like
   *  a centimetre count. */
  const typedFeet = feetInchesToInches(height);
  const heightHint = (() => {
    if (typedFeet == null) return "Type 5 11 for 5 ft 11 in";
    const ft = Math.floor(typedFeet / 12);
    const inch = round1(typedFeet % 12);
    const written = inch === 0 ? `${ft} ft` : `${ft} ft ${inch} in`;
    return heightUnit === "cm"
      ? `${written} = ${round1(typedFeet * CM_PER_IN)} cm`
      : `${written} = ${round1(typedFeet)} in`;
  })();

  /** Changing the height unit keeps the same body: 175 cm becomes 68.9 in and back, so a
   *  unit switch never turns the person into somebody else. */
  const switchHeightUnit = (next: HeightUnit) => {
    if (next === heightUnit) return;
    haptics.light();
    setHeightUnit(next);
    if (overField === "height") setOverField(null);
    // A unit switch mid-feet-entry still has to keep the same body: 5 11 is 180 cm in
    // either menu state, not five centimetres.
    const feet = feetInchesToInches(height);
    if (feet != null) {
      setHeight(next === "cm" ? String(round1(feet * CM_PER_IN)) : String(round1(feet)));
      return;
    }
    const n = num(height);
    if (height.trim() === "" || !Number.isFinite(n)) return;
    const cm = heightUnit === "cm" ? n : inToCm(n);
    setHeight(next === "cm" ? String(Math.round(cm)) : String(round1(cmToIn(cm))));
  };

  /** The two water fields type straight into their boxes: no scale under them, so the
   *  editor is only which box holds the keyboard. A cap keystroke keeps the box honest
   *  with the red edge; leaving the field settles the number into its band. */
  const [hydField, setHydField] = useState<"goal" | "bottle" | null>(null);
  const hydTyping = useRef<"goal" | "bottle" | null>(null);
  const [overHyd, setOverHyd] = useState<"goal" | "bottle" | null>(null);
  const openHyd = (field: "goal" | "bottle") => {
    haptics.light();
    hydTyping.current = field;
    setHydField(field);
  };
  const endHyd = (field: "goal" | "bottle") => {
    if (hydTyping.current !== field) return;
    hydTyping.current = null;
    if (overHyd === field) setOverHyd(null);
    setHydField((cur) => (cur === field ? null : cur));
    if (field === "goal") commitWater();
    else commitGlass();
  };
  const setWaterDraft = (raw: string) => {
    const text = sanitizeDecimal(raw, 5);
    const n = Number(text);
    if (text !== "" && Number.isFinite(n) && n > WATER_RANGE[1]) {
      setOverHyd("goal");
      setWaterText("");
      return;
    }
    if (overHyd === "goal") setOverHyd(null);
    setWaterText(text);
  };
  const setGlassDraft = (raw: string) => {
    const text = sanitizeDecimal(raw, 5);
    const n = Number(text);
    if (text !== "" && Number.isFinite(n) && n > BOTTLE_RANGE[1]) {
      setOverHyd("bottle");
      setGlassText("");
      return;
    }
    if (overHyd === "bottle") setOverHyd(null);
    setGlassText(text);
  };
  /** Leaving a water field lands the number: clamped into its band, or back to what it
   *  was when the box is left empty — an empty goal never silently zeroes the day. An
   *  empty bottle means ask how much each time, as in Settings. */
  const commitWater = () => {
    if (waterText.trim() === "") {
      setWaterText(String(waterGoal));
      return;
    }
    const n = num(waterText);
    const v = Number.isFinite(n) ? Math.round(clamp(n, WATER_RANGE)) : waterGoal;
    setWaterGoal(v);
    setWaterText(String(v));
  };
  const commitGlass = () => {
    if (glassText.trim() === "") {
      setGlass(null);
      return;
    }
    const n = num(glassText);
    if (!Number.isFinite(n)) {
      setGlassText(glass === null ? "" : String(glass));
      return;
    }
    const v = Math.round(clamp(n, BOTTLE_RANGE));
    setGlass(v);
    setGlassText(String(v));
  };
  const waterGoalHint = () => {
    const n = num(waterText);
    return Number.isFinite(n) && n >= WATER_RANGE[0] ? "" : "Tell us in millilitres. 2000 is two litres.";
  };
  const glassHint = () => {
    if (glassText.trim() === "") return "Empty. We ask how much each time.";
    const g = num(glassText);
    const goal = num(waterText);
    if (!Number.isFinite(g) || g < BOTTLE_RANGE[0]) return "How much your usual bottle holds.";
    if (!Number.isFinite(goal) || goal < WATER_RANGE[0]) return "How much your usual bottle holds.";
    return "";
  };

  const commitOpenMacro = () => {
    if (editMacro) commitMacro(editMacro, macroText);
  };

  const next = () => {
    commitOpenMacro();
    setError(null);
    if (step === "body") {
      if (!sex) return setError("Pick one so the calorie maths fits you.");
      if (!inRange(age, LIMITS.age)) return setError(`Age should be between ${LIMITS.age[0]} and ${LIMITS.age[1]}.`);
      const hRange = heightRange(heightUnit);
      if (!inRange(plainHeight, hRange)) {
        return setError(`Height should be between ${hRange[0]} and ${hRange[1]} ${heightUnit}.`);
      }
      if (!inRange(weight, LIMITS.weightKg)) return setError(`Weight should be between ${LIMITS.weightKg[0]} and ${LIMITS.weightKg[1]} kg.`);
    }
    if (step === "goal" && targetW.trim() && !inRange(targetW, LIMITS.weightKg)) {
      return setError("Target weight looks off. Leave it empty if you’re not sure.");
    }
    if (step === "activity" && !activity) return setError("Pick the one closest to your week.");
    if (step === "mealplan" && !planChoice) return setError("Pick one. You can change it any time.");
    haptics.light();
    dismissKeyboard();
    setStepIdx((i) => Math.min(i + 1, STEPS.length - 1));
  };

  const back = () => {
    setError(null);
    dismissKeyboard();
    setStepIdx((i) => Math.max(i - 1, 0));
  };

  const finish = () => {
    if (!stats || !targets) return;
    if (!planChoice) return setError("Pick one. You can change it any time.");
    haptics.success();
    dismissKeyboard();
    // The master is saved as the summary of the meals, so the two can never disagree.
    const remindersOut = normalizeReminders(reminders);
    saveProfile({
      ...profile,
      onboarded: true,
      sex: stats.sex,
      age: stats.age,
      heightCm: stats.heightCm,
      weightKg: stats.weightKg,
      targetWeightKg: targetW.trim() ? num(targetW) : undefined,
      activity: stats.activity,
      pace,
      goal,
      diet,
      cuisine,
      waterGoalMl: waterGoal,
      glassMl: glass,
      sleepGoalHours: sleepGoal,
      reminders: remindersOut,
      targetCalories: finalKcal,
      targetProtein: proteinShown,
      targetCarbs: carbsAdj,
      targetFat: fatShown,
      planTier,
    });
    void configureReminders(remindersOut);
    logWeight(stats.weightKg);
    void AsyncStorage.removeItem(DRAFT_KEY).catch(() => {});
    /** Nothing here asks a question, but the Setting up screen needs the whole truth of
     *  this run straight away: the reminder times read the exact values that were just
     *  saved, and the plan state says whether the week is already in hand. */
    if (onDone) {
      const onSlots = REMINDER_SLOTS.map((r) => r.key).filter((k) => remindersOut[k]);
      onDone({
        goal,
        targetCalories: finalKcal,
        waterGoalMl: waterGoal,
        plan: planChoice === "paste" && pasted ? "ready" : planChoice,
        reminders: {
          enabled: remindersOut.enabled,
          count: onSlots.length,
          times: onSlots.map((k) => remindersOut[`${k}Time`]),
        },
      });
    }
    onComplete?.();
  };

  const isLast = step === "tier";
  const showProgress = step !== "intro";
  /** The pill greys out while a step still lacks its answer, but stays pressable so
   *  pressing it can say what's missing instead of silence. */
  const stepReady: Record<Step, boolean> = {
    intro: true,
    body: bodyOk,
    goal: true,
    activity: activity !== null,
    food: true,
    hydration: true,
    reminders: true,
    target: true,
    mealplan: planChoice !== null,
    tier: true,
  };
  const pillReady = stepReady[step];
  /** One wording for the pill and its spoken label. Every choice finishes onboarding
   *  into the Setting up run; a chosen paste still needs its popup first, so the pill
   *  carries the person into it instead of pretending the step is done. */
  const ctaLabel = isLast
    ? "Start tracking"
    : step === "mealplan" && planChoice === "paste" && !pasted
      ? "Paste your plan"
      : step === "intro"
        ? "Get started"
        : "Continue";

  /** One pager: fixed chrome above and pill below while step pages push across as a single
   *  sheet. Navigation stays button-driven so no one can swipe past a question. */
  const [pagerW, setPagerW] = useState(0);
  const pagerRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (pagerW > 0) pagerRef.current?.scrollTo({ x: stepIdx * pagerW, animated: !reduce });
  }, [stepIdx, pagerW, reduce]);

  const renderStep = (s: Step) => (
    <View style={styles.stepBox}>
      {s === "intro" && <Intro />}

      {s === "body" && (
        <>
          <Heading title="Tell us about you" sub="We use this to work out how much you should eat. It stays private." />
          <Label text="Gender" />
          <View style={styles.chips}>
            {SEXES.map((v) => (
              <Chip key={v} label={v === "male" ? "Male" : v === "female" ? "Female" : "Other"} on={sex === v} onPress={() => setSex(v)} />
            ))}
          </View>
          <View style={styles.numRow}>
            <PickerBox
              label="Age"
              unit="yrs"
              value={age}
              active={editor?.field === "age"}
              typing={editor?.field === "age"}
              over={overField === "age"}
              onPress={() => openField("age")}
              onType={(raw) => setBodyText("age", raw)}
              onDone={() => endTyping("age")}
            />
            <PickerBox
              label="Height"
              unit={heightUnit}
              value={height}
              active={editor?.field === "height"}
              typing={editor?.field === "height"}
              over={overField === "height"}
              heightGrammar
              onPress={() => openField("height")}
              onType={(raw) => setBodyText("height", raw)}
              onDone={() => endTyping("height")}
              unitMenu={{
                value: heightUnit,
                options: HEIGHT_UNITS,
                onChange: (v) => switchHeightUnit(v as HeightUnit),
              }}
            />
            <PickerBox
              label="Weight"
              unit="kg"
              value={weight}
              active={editor?.field === "weight"}
              typing={editor?.field === "weight"}
              over={overField === "weight"}
              onPress={() => openField("weight")}
              onType={(raw) => setBodyText("weight", raw)}
              onDone={() => endTyping("weight")}
            />
          </View>
          {/* The scale belongs to the field: it slides in under the row while the number is
              being typed, follows every keystroke, and never writes over it. */}
          {editor && (
            <Animated.View
              key={`${editor.field}-${heightUnit}`}
              ref={rulerRef}
              entering={FadeInDown.duration(280)}
              style={styles.rulerWrap}
            >
              {editor.field === "height" && (
                <Text accessibilityLiveRegion="polite" style={styles.heightHint}>
                  {heightHint}
                </Text>
              )}
              <RulerPicker
                min={rulerFor(editor.field, heightUnit).min}
                max={rulerFor(editor.field, heightUnit).max}
                suffix={rulerFor(editor.field, heightUnit).suffix}
                value={bodyNumber(editor.field)}
                onChange={(n) => setBodyNumber(editor.field, n)}
              />
            </Animated.View>
          )}
        </>
      )}

      {s === "goal" && (
        <>
          <Heading title="What are you aiming for?" sub="You can change any of this in Settings." />
          {GOALS.map((g) => (
            <OptionCard key={g.id} title={g.title} sub={g.sub} on={goal === g.id} onPress={() => setGoal(g.id)} />
          ))}
          {goal !== "recomp" && (
            <View ref={targetFieldRef}>
              <NumField
                label="Target weight (optional)"
                unit="kg"
                value={targetW}
                onChange={setTargetW}
                onFocus={() => setKeepVisible("target")}
                onBlur={() => setKeepVisible(null)}
              />
            </View>
          )}
        </>
      )}

      {s === "activity" && (
        <>
          <Heading title="How active is your week?" sub="Think about a normal week, not your best one." />
          {ACTIVITIES.map((a) => (
            <OptionCard key={a.id} title={a.title} sub={a.sub} on={activity === a.id} onPress={() => setActivity(a.id)} />
          ))}
        </>
      )}

      {s === "food" && (
        <>
          <Heading title="How do you eat?" sub="This shapes the dishes and plans we suggest." />
          <Label text="Diet" />
          <View style={styles.chips}>
            {DIETS.map((d) => (
              <Chip key={d.id} label={d.label} on={diet === d.id} onPress={() => setDiet(d.id)} />
            ))}
          </View>
          <Label text="Mostly eating" />
          {CUISINE_CARDS.map((c) => (
            <OptionCard key={c.id} title={c.title} sub={c.sub} on={cuisine === c.id} onPress={() => setCuisine(c.id)} />
          ))}
        </>
      )}

      {s === "hydration" && (
        <>
          <Heading title="Make water easy to reach" sub="Set the goal that feels right for your usual day. Tap a number to type it." />
          <View style={styles.hydRow}>
            <View style={styles.hydField}>
              <PickerBox
                label="Daily goal"
                unit="ml"
                value={waterText}
                active={hydField === "goal"}
                typing={hydField === "goal"}
                over={overHyd === "goal"}
                onPress={() => openHyd("goal")}
                onType={setWaterDraft}
                onDone={() => endHyd("goal")}
                a11y={`Daily water goal, ${waterText ? waterText + " ml" : "not set"}. Tap to type.`}
              />
              {waterGoalHint() !== "" && <Text style={styles.hydHint}>{waterGoalHint()}</Text>}
            </View>
            <View style={styles.hydField}>
              <PickerBox
                label="Usual bottle"
                unit="ml"
                value={glassText}
                active={hydField === "bottle"}
                typing={hydField === "bottle"}
                over={overHyd === "bottle"}
                onPress={() => openHyd("bottle")}
                onType={setGlassDraft}
                onDone={() => endHyd("bottle")}
                a11y={`Usual bottle, ${glassText ? glassText + " ml" : "not set"}. Tap to type.`}
              />
              {glassHint() !== "" && <Text style={styles.hydHint}>{glassHint()}</Text>}
            </View>
          </View>
          <Pressable
            onPress={() => {
              haptics.light();
              setSleepWheel(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Sleep goal, currently ${formatSleepGoal(sleepGoal)}. Tap to change.`}
            style={styles.sleepGoal}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.optTitle}>Sleep goal</Text>
              <Text style={styles.optSub}>How long a night should be.</Text>
            </View>
            <View style={styles.timeChip}>
              <Text style={styles.timeChipText}>{formatSleepGoal(sleepGoal)}</Text>
            </View>
          </Pressable>
          {sleepWheel && (
            <TimeWheelSheet
              title="Sleep goal"
              value={sleepGoalToClock(sleepGoal)}
              hours={SLEEP_GOAL_HOUR_OPTIONS}
              minutes={SLEEP_GOAL_MINUTE_OPTIONS}
              surface={ONB.paper}
              ink={ONB.ink}
              fade={ONB.paper}
              muted={ONB.slate}
              band={ONB.fill}
              border={ONB.line}
              shadow="0 18px 40px -18px rgba(23, 25, 29, 0.32)"
              closeTint={ONB.fill}
              closeTintStrong={ONB.pillOff}
              accent={ONB.ink}
              onAccent={ONB.paper}
              textFont={BODY_SEMI}
              onPick={(v) => setSleepGoal(clockToSleepGoal(v))}
              onClose={() => setSleepWheel(false)}
            />
          )}
        </>
      )}

      {s === "reminders" && (
        <>
          <Heading title="When should we check in?" sub="A ping at the meals you pick. Set a time on any of them, and change them later in Settings." />
          <View style={styles.reminderIntro}>
            <Bell size={20} color={ONB.ink} />
            <Text style={[styles.reminderIntroText, { color: ONB.slate }]}>
              Every check in rings once.
            </Text>
          </View>
          {REMINDER_SLOTS.map((r) => (
            <MealCard
              key={r.key}
              title={r.title}
              sub={r.sub}
              time={timeFor(r.key)}
              on={reminders[r.key]}
              onToggle={() => setReminders((current) => toggleReminder(current, r.key))}
              onTime={() => {
                haptics.light();
                setTimeSlot(r.key);
              }}
            />
          ))}
          <ReminderSwitch
            label={anyMealReminder ? "Turn all reminders off" : "Turn all reminders on"}
            on={anyMealReminder}
            onPress={() => setReminders((current) => setEveryReminder(current, !anyMealReminder))}
          />
          {timeSlot && (
            <TimeWheelSheet
              title={`${REMINDER_SLOTS.find((r) => r.key === timeSlot)?.title ?? ""} time`}
              value={reminders[`${timeSlot}Time`] ?? "09:00"}
              surface={ONB.paper}
              ink={ONB.ink}
              fade={ONB.paper}
              muted={ONB.slate}
              band={ONB.fill}
              border={ONB.line}
              shadow="0 18px 40px -18px rgba(23, 25, 29, 0.32)"
              closeTint={ONB.fill}
              closeTintStrong={ONB.pillOff}
              accent={ONB.ink}
              onAccent={ONB.paper}
              textFont={BODY_SEMI}
              onPick={(v) => setReminders((current) => ({ ...current, [`${timeSlot}Time`]: v }))}
              onClose={() => setTimeSlot(null)}
            />
          )}
        </>
      )}

      {s === "target" && !targets && (
        <>
          <Heading
            title="Your daily target"
            sub="This one needs your age, height and weight. Go back a step and fill them in, and it will be waiting here."
          />
        </>
      )}

      {s === "target" && targets && (
        <>
          <Heading title="Here’s your daily target" sub="Worked out from your body and your week. Nudge the calories if it doesn’t feel right." />
          {goal !== "recomp" && (
            <>
              <Label text={goal === "fatloss" ? "How fast to lose" : "How fast to gain"} />
              <View style={styles.paceRow}>
                {PACES.map((p) => (
                  <PaceOption
                    key={p.id}
                    label={p.label}
                    rate={`${p.id} kg a week`}
                    on={pace === p.id}
                    onPress={() => setPace(p.id)}
                  />
                ))}
              </View>
            </>
          )}
          <View style={styles.summary}>
            <Text style={styles.sumLabel}>Calories per day</Text>
            <View style={styles.sumRow}>
              <StepBtn icon={<Minus size={18} color={ONB.ink} />} label="Eat 50 fewer calories" onPress={() => setKcalAdjust((a) => a - 50)} />
              <Text style={styles.sumNum}>{finalKcal.toLocaleString()}</Text>
              <StepBtn icon={<Plus size={18} color={ONB.ink} />} label="Eat 50 more calories" onPress={() => setKcalAdjust((a) => a + 50)} />
            </View>
            <View style={styles.macroRow}>
              <Macro
                label="Protein"
                v={`${proteinShown} g`}
                plain={String(proteinShown)}
                editing={editMacro === "protein"}
                text={macroText}
                onChangeText={(t) => setMacroText(t.replace(/[^\d]/g, "").slice(0, 3))}
                onStart={() => startEdit("protein")}
                onCommit={() => commitMacro("protein", macroText)}
              />
              <Macro label="Carbs" v={`${carbsAdj} g`} />
              <Macro
                label="Fat"
                v={`${fatShown} g`}
                plain={String(fatShown)}
                editing={editMacro === "fat"}
                text={macroText}
                onChangeText={(t) => setMacroText(t.replace(/[^\d]/g, "").slice(0, 3))}
                onStart={() => startEdit("fat")}
                onCommit={() => commitMacro("fat", macroText)}
              />
            </View>
          </View>
          <Text style={[styles.because, { color: ONB.slate }]}>
            {`Based on ${height} ${heightUnit}, ${weight} kg and a ${activityTitle.toLowerCase()} week${
              goal === "recomp" ? "." : `, ${pace} kg a week.`
            }`}
          </Text>
          {targets?.basis ? (
            <Text style={[styles.basis, { color: ONB.faint }]}>{targets.basis}</Text>
          ) : null}
          <Text style={[styles.fine, { color: ONB.faint }]}>
            {targets.note ? `${targets.note} ` : ""}These are estimates for healthy adults, not medical advice. If you have a health condition, check with a doctor or dietitian.
          </Text>
        </>
      )}

      {s === "mealplan" && (
        <>
          <Heading title="Do you follow a meal plan?" sub="Noeur doesn’t make one for you. Bring yours and we’ll track how well you stick to it." />
          <OptionCard
            title="Paste a plan"
            sub={pasted ? "Your plan is ready" : "From ChatGPT, a dietitian or a PDF. We’ll turn it into your week."}
            on={planChoice === "paste"}
            onPress={() => {
              setPlanChoice("paste");
              // Bring the plan in right here: the popup is the Plans page's paste body,
              // and saving it now means the app already opens with the week in hand.
              if (!pasted) setPasteOpen(true);
            }}
          />
          <OptionCard title="Build my own" sub="Start from a blank week. You pick the meals, day by day." on={planChoice === "build"} onPress={() => choosePlan("build")} />
          <OptionCard title="No plan, just log" sub="Track what you eat against your daily target. Add a plan later from Plans." on={planChoice === "later"} onPress={() => choosePlan("later")} />
          <PastePlanPopup
            visible={pasteOpen}
            onClose={() => setPasteOpen(false)}
            onRead={async (plan) => {
              await savePlan(plan);
              setPasted(true);
            }}
          />
        </>
      )}

      {s === "tier" && (
        <>
          <Heading title="Your tier" sub="Everything you see is free today. Pick what fits now." />
          <OptionCard
            title="Free"
            sub="30 AI chats and 30 voice notes a day, resetting every morning. Tracking and plans are unlimited."
            on={planTier === "free"}
            onPress={() => setPlanTier("free")}
          />
          <TierCard title="Pro" sub="More AI chats and longer memory, on top of everything in Free." />
          <TierCard title="Max" sub="Family sharing and the full toolkit, on top of everything in Pro." />
          <Text style={styles.tierNote}>{"Payments aren’t ready yet. Pro and Max will arrive later."}</Text>
        </>
      )}
    </View>
  );

  return (
    <View style={styles.root}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
        <View style={{ flex: 1, paddingBottom: kb }}>
          <View style={styles.top}>
            {stepIdx > 0 ? (
              <Pressable
                onPress={() => {
                  haptics.light();
                  back();
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Back"
                style={({ pressed }) => [
                  styles.back,
                  {
                    backgroundColor: pressed ? ONB.pillOff : ONB.fill,
                    transform: [{ scale: pressed ? 0.92 : 1 }],
                  },
                ]}
              >
                <ChevronLeft size={HEADER_BUTTON_SIZE / 2} color={ONB.ink} strokeWidth={2.6} />
              </Pressable>
            ) : (
              <View style={styles.back} />
            )}
            {showProgress ? (
              <View style={styles.segs}>
                {STEPS.slice(1).map((s, i) => (
                  <Segment key={s} filled={i < stepIdx} track={ONB.pillOff} fill={ONB.ink} />
                ))}
              </View>
            ) : (
              // The intro has no progress dashes; keep the same flex spacer so the right
              // slot stays pinned to the far edge instead of crowding the back placeholder.
              <View style={{ flex: 1 }} />
            )}
            {/* The right-hand slot mirrors the back button so the progress track stays
                centred; a signed-in person gets a small sign-out there instead. */}
            {signedIn ? (
              <Pressable
                onPress={() => {
                  haptics.light();
                  setSignOutOpen(true);
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Sign out"
                style={({ pressed }) => [
                  styles.back,
                  {
                    backgroundColor: pressed ? ONB.pillOff : ONB.fill,
                    transform: [{ scale: pressed ? 0.92 : 1 }],
                  },
                ]}
              >
                <LogOut size={18} color={ONB.red} strokeWidth={2.4} />
              </Pressable>
            ) : showProgress ? (
              <View style={styles.back} />
            ) : null}
          </View>

          <View ref={pagerBoxRef} style={{ flex: 1 }} onLayout={(e) => setPagerW(Math.floor(e.nativeEvent.layout.width))}>
            {pagerW > 0 && (
              <ScrollView
                ref={pagerRef}
                horizontal
                pagingEnabled
                scrollEnabled={false}
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {STEPS.map((s) => (
                  <ScrollView
                    key={s}
                    ref={s === step ? stepScrollRef : undefined}
                    style={{ width: pagerW }}
                    contentContainerStyle={[styles.scroll, keepVisible ? styles.scrollRoom : null]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                    scrollEventThrottle={16}
                    onScroll={
                      s === step
                        ? (e) => {
                            stepScrollY.current = e.nativeEvent.contentOffset.y;
                          }
                        : undefined
                    }
                  >
                    {renderStep(s)}
                  </ScrollView>
                ))}
              </ScrollView>
            )}
          </View>

          <View style={styles.footer}>
            {error && (
              <Text style={[styles.error, { color: ONB.red }]} accessibilityRole="alert">
                {error}
              </Text>
            )}
            <Pressable
              onPress={
                step === "mealplan" && planChoice === "paste" && !pasted
                  ? () => setPasteOpen(true)
                  : isLast
                    ? finish
                    : next
              }
              accessibilityRole="button"
              accessibilityLabel={ctaLabel}
              accessibilityState={{ disabled: !pillReady }}
              style={({ pressed }) => [
                styles.cta,
                { backgroundColor: pillReady ? ONB.ink : ONB.pillOff, transform: [{ scale: pressed ? 0.97 : 1 }] },
              ]}
            >
              <Text style={styles.ctaText}>{ctaLabel}</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
      <ConfirmDialog
        open={signOutOpen}
        title="Sign out?"
        body="You can sign back in anytime. Your data stays safe."
        confirmLabel="Sign out"
        busy={signBusy}
        onCancel={() => {
          if (signBusy) return;
          setSignOutOpen(false);
        }}
        onConfirm={doSignOut}
        accessibilityLabel="Sign out"
      />
    </View>
  );
}

function Intro() {
  const rows = [
    { Icon: Search, title: "Real Indian food", sub: "Dal, roti, biryani, chai. Pick a katori or a plate, get honest calories." },
    { Icon: ClipboardPaste, title: "Bring your plan", sub: "Paste a diet plan from ChatGPT or your dietitian and track how well you follow it." },
    { Icon: Camera, title: "Ask or snap", sub: "Type what you ate or send a photo. You confirm the portion." },
  ];
  // The proof is type on paper: one real log line with its kcal straight from noeur's
  // own databank (Veg biryani: 174.6 kcal/100g, 302 g plate), and the thin fill is that
  // share of a roughly 2,000 kcal day. No box.
  const fill = useAnimatedStyle(() => ({ width: withTiming("26%", { duration: 750 }) }));
  return (
    <>
      <Text style={styles.introTitle}>Calories for the food{"\n"}you actually eat</Text>
      <View style={styles.statBlock}>
        <Text style={styles.logFood}>Vegetable biryani, 1 medium plate</Text>
        <Text style={styles.statNum}>
          527<Text style={styles.statUnit}> kcal</Text>
        </Text>
        <View style={styles.statTrack}>
          <Animated.View style={[styles.statFill, fill]} />
        </View>
      </View>
      {rows.map(({ Icon, title, sub }) => (
        <View key={title} style={styles.introRow}>
          <View style={styles.introIcon}>
            <Icon size={18} color={ONB.ink} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.optTitle, { color: ONB.ink }]}>{title}</Text>
            <Text style={[styles.optSub, { color: ONB.slate }]}>{sub}</Text>
          </View>
        </View>
      ))}
    </>
  );
}

function Segment({ filled, track, fill }: { filled: boolean; track: string; fill: string }) {
  const style = useAnimatedStyle(() => ({ width: withTiming(filled ? "100%" : "0%", { duration: 380 }) }));
  return (
    <View style={[styles.seg, { backgroundColor: track }]}>
      <Animated.View style={[styles.segFill, { backgroundColor: fill }, style]} />
    </View>
  );
}

function Heading({ title, sub }: { title: string; sub: string }) {
  return (
    <View style={styles.heading}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.sub}>{sub}</Text>
    </View>
  );
}

const Label = ({ text }: { text: string }) => {
  return <Text style={styles.label}>{text}</Text>;
};

const AText = Animated.createAnimatedComponent(Text);

/** Selectable-control ink: eases in over `ms` when chosen and snaps back on leave, so two
 *  cards never sit in a grey in-between state. All parts ride the same 0..1 progress.
 *  Micro-motion ignores reduce-motion because Android reports it as always on; large moves
 *  still honour the flag. */
function useSelection(on: boolean, ms = 280) {
  const fill = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    fill.value = on ? withTiming(1, { duration: ms, easing: Easing.out(Easing.quad) }) : 0;
  }, [fill, ms, on]);
  return fill;
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const fill = useSelection(on);
  const chipStyle = useAnimatedStyle(() => ({
    borderColor: interpolateColor(fill.value, [0, 1], [ONB.line, ONB.ink]),
  }));
  const textStyle = useAnimatedStyle(() => ({
    color: interpolateColor(fill.value, [0, 1], [ONB.slate, ONB.ink]),
  }));
  return (
    <Pressable
      onPress={() => {
        haptics.select();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={({ pressed }) => [styles.chip, { transform: [{ scale: pressed ? 0.97 : 1 }] }]}
    >
      <Animated.View pointerEvents="none" style={[styles.chipFill, chipStyle]} />
      <AText style={[styles.chipText, textStyle]}>{label}</AText>
    </Pressable>
  );
}

/** The master switch for the reminders. It always has a body: red while the reminders are
 *  on, ink while they are off, and the label says what the press will do. */
function ReminderSwitch({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        haptics.select();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.reminderSwitch,
        { backgroundColor: on ? ONB.red : ONB.ink, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      {on ? <BellOff size={15} color="#FFFFFF" strokeWidth={2} /> : <Bell size={15} color="#FFFFFF" strokeWidth={2} />}
      <AText style={styles.reminderSwitchText}>{label}</AText>
    </Pressable>
  );
}

function OptionCard({ title, sub, on, onPress }: { title: string; sub: string; on: boolean; onPress: () => void }) {
  const fill = useSelection(on, 420);
  const washStyle = useAnimatedStyle(() => ({
    height: `${fill.value * 100}%`,
  }));
  const ringStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(fill.value, [0, 1], ["transparent", ONB.ink]),
    borderColor: interpolateColor(fill.value, [0, 1], [ONB.faint, ONB.ink]),
  }));
  // The tick forms only while being chosen: rotated and half-size it settles upright
  // while the ink arrives, and vanishes the instant the card is left.
  const tick = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    tick.value = on ? withTiming(1, { duration: 460, easing: Easing.out(Easing.quad) }) : 0;
  }, [on, tick]);
  const tickStyle = useAnimatedStyle(() => ({
    opacity: fill.value,
    transform: [{ rotate: `${-16 + 16 * tick.value}deg` }, { scale: 0.55 + 0.45 * tick.value }],
  }));
  return (
    <Pressable
      onPress={() => {
        haptics.select();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={({ pressed }) => [styles.opt, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}
    >
      <Animated.View pointerEvents="none" style={styles.optWashHost}>
        <Animated.View style={[styles.optWash, washStyle]} />
      </Animated.View>
      <View style={{ flex: 1 }}>
        <AText style={styles.optTitle}>{title}</AText>
        <AText style={styles.optSub}>{sub}</AText>
      </View>
      <Animated.View style={[styles.radio, ringStyle]}>
        <Animated.View style={tickStyle}>
          <Check size={13} color="#FFFFFF" strokeWidth={3.2} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

/** A tier that can't be opened yet. It reads like its siblings but sits dormant — the
 *  words dim to half, a small chip takes the radio's place, and nothing is pressable.
 *  Payments later turn these into plain OptionCards; nothing else on the screen moves. */
function TierCard({ title, sub }: { title: string; sub: string }) {
  return (
    <View style={styles.opt}>
      <View style={styles.tierOff}>
        <Text style={styles.optTitle}>{title}</Text>
        <Text style={styles.optSub}>{sub}</Text>
      </View>
      <View style={styles.tierChip}>
        <Text style={styles.tierChipText}>Coming soon</Text>
      </View>
    </View>
  );
}

/** Reminder meal card: tapping toggles the ping, the time chip opens the clock. The card stays
 *  paper; a small ink disc and a soft wash mark the choice. */
function MealCard({ title, sub, time, on, onToggle, onTime }: {
  title: string;
  sub: string;
  time: string;
  on: boolean;
  onToggle: () => void;
  onTime: () => void;
}) {
  const fill = useSelection(on, 420);
  const washStyle = useAnimatedStyle(() => ({
    height: `${fill.value * 100}%`,
  }));
  const ringStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(fill.value, [0, 1], ["transparent", ONB.ink]),
    borderColor: interpolateColor(fill.value, [0, 1], [ONB.faint, ONB.ink]),
  }));
  const tick = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    tick.value = on ? withTiming(1, { duration: 460, easing: Easing.out(Easing.quad) }) : 0;
  }, [on, tick]);
  const tickStyle = useAnimatedStyle(() => ({
    opacity: fill.value,
    transform: [{ rotate: `${-16 + 16 * tick.value}deg` }, { scale: 0.55 + 0.45 * tick.value }],
  }));
  return (
    <View style={styles.meal}>
      <Animated.View pointerEvents="none" style={styles.mealWashHost}>
        <Animated.View style={[styles.mealWash, washStyle]} />
      </Animated.View>
      <Pressable
        onPress={onToggle}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        accessibilityLabel={`${title} reminder, ${on ? "on" : "off"}`}
        style={{ marginRight: 12 }}
      >
        <Animated.View style={[styles.radio, ringStyle]}>
          <Animated.View style={tickStyle}>
            <Check size={13} color="#FFFFFF" strokeWidth={3.2} />
          </Animated.View>
        </Animated.View>
      </Pressable>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        accessibilityLabel={`${title} reminder, ${on ? "on" : "off"}`}
        style={{ flex: 1 }}
      >
        <AText style={styles.optTitle}>{title}</AText>
        <AText style={styles.optSub}>{sub}</AText>
      </Pressable>
      <Animated.View style={styles.timeChip}>
        <Pressable
          onPress={onTime}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Change the ${title} reminder time, currently ${time}`}
          style={({ pressed }: { pressed: boolean }) => [styles.timeChipInner, { opacity: pressed ? 0.7 : 1 }]}
        >
          <AText style={styles.timeChipText}>{time}</AText>
        </Pressable>
      </Animated.View>
    </View>
  );
}

/** A number you type, in a small box like the body fields. The unit is pinned to the
 *  number's own measured width, so it sits right against it however long the number is. */
function NumField({
  label,
  unit,
  value,
  onChange,
  onFocus,
  onBlur,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  const [textW, setTextW] = useState(0);
  /** Focused is the field's active state, the same ink outline the body fields wear. */
  const [focused, setFocused] = useState(false);
  const measureWidth = (w: number) => {
    if (w > 0 && Math.abs(w - textW) > 0.5) setTextW(w);
  };
  const numberW = textW > 0 ? textW : value ? value.length * 11 : 14;
  return (
    <View style={styles.numField}>
      <Text style={[styles.label, { marginTop: 0 }]}>{label}</Text>
      <View
        style={[
          styles.numBox,
          { borderColor: focused ? ONB.ink : ONB.line, borderWidth: focused ? 1.5 : 1 },
        ]}
      >
        {/* A hidden twin of the number, measured so the unit can sit against it. */}
        <Text
          pointerEvents="none"
          onTextLayout={(e) => measureWidth(e.nativeEvent.lines?.[0]?.width ?? 0)}
          style={[styles.numValue, styles.numGhost]}
        >
          {value || "68"}
        </Text>
        <TextInput
          value={value}
          onChangeText={onChange}
          onFocus={() => {
            setFocused(true);
            onFocus?.();
          }}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          keyboardType="decimal-pad"
          placeholder="68"
          placeholderTextColor={ONB.faint}
          selectionColor={ONB.ink}
          accessibilityLabel={label}
          style={[styles.numValue, { width: numberW + 11 }]}
        />
        <Text style={[styles.unit, { left: 12 + numberW + 7, top: 15 }]}>{unit}</Text>
      </View>
    </View>
  );
}

/** One pace, laid out as part of a set: the name, the rate under it, and a tick on the one
 *  that is chosen. Three of these side by side read as three options, where three loose
 *  pills read as three buttons. */
function PaceOption({ label, rate, on, onPress }: {
  label: string;
  rate: string;
  on: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={() => {
        haptics.select();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={`${label}, ${rate}`}
      style={({ pressed }) => [
        styles.pace,
        {
          borderColor: on ? ONB.ink : ONB.line,
          backgroundColor: on ? ONB.fill : ONB.paper,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        },
      ]}
    >
      <Text style={[styles.paceName, { color: on ? ONB.ink : ONB.slate }]}>{label}</Text>
      <Text style={[styles.paceRate, { color: on ? ONB.slate : ONB.faint }]}>{rate}</Text>
      {on && (
        <View style={styles.paceTick}>
          <Check size={11} color="#FFFFFF" strokeWidth={3} />
        </View>
      )}
    </Pressable>
  );
}

function StepBtn({ icon, label, onPress }: { icon: React.ReactNode; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        haptics.select();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.stepBtn, { transform: [{ scale: pressed ? 0.92 : 1 }] }]}
    >
      {icon}
    </Pressable>
  );
}

/** Editable macro readout on a fixed digits slot, so the trailing "g" never moves while a value
 *  is edited. Protein and fat swap in a field; carbs is a readout so the macros still add up. */
const MACRO_SLOT_W = 40;

function Macro({ label, v, plain, editing, text, onChangeText, onStart, onCommit }: {
  label: string;
  v: string;
  plain?: string;
  editing?: boolean;
  text?: string;
  onChangeText?: (t: string) => void;
  onStart?: () => void;
  onCommit?: () => void;
}) {
  const digits = editing ? (text ?? "") : (plain ?? v.replace(" g", ""));
  const box = (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <View style={{ width: MACRO_SLOT_W, alignItems: "flex-end" }}>
        {editing && onChangeText && onCommit ? (
          <TextInput
            value={text}
            autoFocus
            keyboardType="number-pad"
            returnKeyType="done"
            maxLength={3}
            onChangeText={onChangeText}
            onEndEditing={onCommit}
            onSubmitEditing={onCommit}
            onBlur={onCommit}
            accessibilityLabel={`Change ${label.toLowerCase()}, currently ${digits} grams`}
            style={[styles.macroV, { textAlign: "right", width: MACRO_SLOT_W, padding: 0, backgroundColor: "transparent" }]}
          />
        ) : (
          <Text style={styles.macroV}>{digits}</Text>
        )}
      </View>
      <Text style={styles.macroV}>{" g"}</Text>
    </View>
  );
  if (onStart) {
    return (
      <Pressable
        onPress={onStart}
        accessibilityRole="button"
        accessibilityLabel={`Change ${label.toLowerCase()}, currently ${digits} grams`}
        style={{ alignItems: "center", flex: 1 }}
      >
        {box}
        <Text style={styles.macroL}>{label}</Text>
      </Pressable>
    );
  }
  return (
    <View style={{ alignItems: "center", flex: 1 }}>
      {box}
      <Text style={styles.macroL}>{label}</Text>
    </View>
  );
}

const TICK_W = 10;

/** One body field: the label above a quiet box. One tap opens the field — the box becomes
 *  a keyboard and the scale slides in under the row. The value's slot is sized to the
 *  number itself, so the unit always sits right beside it. */
function PickerBox({ label, unit, value, active, typing, over, heightGrammar, onPress, onType, onDone, unitMenu, a11y }: {
  label: string;
  unit: string;
  value: string;
  active: boolean;
  typing: boolean;
  over: boolean;
  /** The height box also takes feet-and-inches shorthand ("5 11", "5'11"). */
  heightGrammar?: boolean;
  onPress: () => void;
  onType: (raw: string) => void;
  onDone: () => void;
  /** The unit opens a menu (the height's cm/in). */
  unitMenu?: { value: string; options: readonly { value: string; label: string; name: string }[]; onChange: (v: string) => void };
  /** Full label for screen readers, because the default mentions the scale. */
  a11y?: string;
}) {
  /** The menu's open state lives in the box, so a tap anywhere else in it — the body
   *  press that opens the keyboard — is also the tap that puts the menu away. */
  const [menuOpen, setMenuOpen] = useState(false);
  const pressBox = () => {
    if (menuOpen) {
      setMenuOpen(false);
      haptics.light();
      return;
    }
    onPress();
  };
  /** The number's true width, measured with a hidden twin of the text — an input reports
   *  its own box, not its text, so guessing leaves a gap that grows with every digit. The
   *  unit is pinned to that width, so it always sits right against the number. */
  const [textW, setTextW] = useState(0);
  const measureWidth = (w: number) => {
    if (w > 0 && Math.abs(w - textW) > 0.5) setTextW(w);
  };
  const numberW = textW > 0 ? textW : value ? value.length * 11 : 12;
  /** The breathing room between the number and its unit — close enough to read as one
   *  figure, far enough that the two do not run together. */
  const UNIT_GAP = 7;
  return (
    <View style={styles.pickerField}>
      <Text style={[styles.label, { marginTop: 0 }]}>{label}</Text>
      <Pressable
        onPress={pressBox}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={a11y ?? `${label}, ${value ? value + " " + unit : "not set yet"}. Tap to type, or roll the scale below.`}
        style={({ pressed }) => [
          styles.pickerBox,
          {
            borderColor: over ? ONB.red : active ? ONB.ink : ONB.line,
            borderWidth: active || over ? 1.5 : 1,
            transform: [{ scale: pressed && !typing ? 0.98 : 1 }],
          },
        ]}
      >
        <Text
          pointerEvents="none"
          onTextLayout={(e) => measureWidth(e.nativeEvent.lines?.[0]?.width ?? 0)}
          style={[styles.pickerValue, styles.pickerGhost]}
        >
          {value || (typing && heightGrammar ? "5 11" : "–")}
        </Text>
        {typing ? (
          <TextInput
            style={[styles.pickerValue, styles.pickerInput, { width: numberW + UNIT_GAP + 4 }]}
            value={value}
            onChangeText={onType}
            autoFocus
            keyboardType={heightGrammar ? "default" : "number-pad"}
            inputMode={heightGrammar ? "text" : "decimal"}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            maxLength={heightGrammar ? 12 : 9}
            numberOfLines={1}
            returnKeyType="done"
            onSubmitEditing={onDone}
            onBlur={onDone}
            placeholder={heightGrammar ? "5 11" : "–"}
            placeholderTextColor={ONB.faint}
            selectionColor={ONB.ink}
            underlineColorAndroid="transparent"
            accessibilityHint={
              heightGrammar ? "Type feet and inches like 5 11, or roll the scale below." : undefined
            }
          />
        ) : (
          <Text
            numberOfLines={1}
            style={[styles.pickerValue, { color: value ? ONB.ink : ONB.faint }]}
          >
            {value || "–"}
          </Text>
        )}
        {unitMenu ? (
          <View style={{ position: "absolute", left: 12 + numberW + UNIT_GAP, top: 0, height: 46, justifyContent: "center" }}>
            <UnitMenu
              value={unitMenu.value}
              options={unitMenu.options}
              open={menuOpen}
              onToggle={() => setMenuOpen((o) => !o)}
              onPick={(v) => { unitMenu.onChange(v); setMenuOpen(false); }}
            />
          </View>
        ) : (
          <Text style={[styles.unit, { left: 12 + numberW + UNIT_GAP, top: 15 }]}>{unit}</Text>
        )}
      </Pressable>
    </View>
  );
}

/** The unit as a small menu: the short form with a chevron, opening on the ways the
 *  number can be written, the current one ticked. It lives inside the field's own box,
 *  so changing the unit reads as part of the number, not as a separate control. */
function UnitMenu({ value, options, open, onToggle, onPick }: {
  value: string;
  options: readonly { value: string; label: string; name: string }[];
  /** Held by the enclosing box, so its taps can dismiss the menu too. */
  open: boolean;
  onToggle: () => void;
  onPick: (v: string) => void;
}) {
  const reduce = useReduceMotion();
  const spin = useSharedValue(0);
  useEffect(() => {
    spin.value = withTiming(open ? 1 : 0, { duration: reduce ? 0 : 180, easing: Easing.out(Easing.quad) });
  }, [open, reduce, spin]);
  const chev = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 180}deg` }] }));
  const current = options.find((o) => o.value === value);
  return (
    <View>
      <Pressable
        onPress={() => { haptics.light(); onToggle(); }}
        accessibilityRole="button"
        accessibilityLabel={`Unit, ${current?.name ?? current?.label ?? "unset"}. Tap to change.`}
        accessibilityState={{ expanded: open }}
        hitSlop={6}
        style={({ pressed }) => [styles.unitMenuBtn, pressed && { opacity: 0.55 }]}
      >
        <Text style={styles.unitText}>{current?.label ?? ""}</Text>
        <Animated.View style={[chev, styles.unitChev]}>
          <ChevronDown size={13} color={ONB.slate} strokeWidth={2.4} />
        </Animated.View>
      </Pressable>
      {open && (
        <View style={styles.unitMenuPop}>
          {options.map((o) => {
            const on = o.value === value;
            return (
              <Pressable
                key={o.value}
                onPress={() => { haptics.light(); onPick(o.value); }}
                accessibilityRole="menuitem"
                accessibilityState={{ selected: on }}
                style={({ pressed }) => [styles.unitMenuItem, pressed && { backgroundColor: ONB.fill }]}
              >
                <Text style={[styles.unitMenuName, on && styles.unitMenuNameOn]}>{o.label}</Text>
                {on && <Check size={14} color={ONB.ink} strokeWidth={2.6} />}
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

/** Tape-measure ruler: fine ticks, a label every ten, haptics per unit, and a needle fixed at
 *  the viewport centre. Scrolling and snapping are native; the readout is unit-granular state. */
function RulerPicker({ min, max, value, onChange, suffix }: { min: number; max: number; value: number; onChange: (n: number) => void; suffix: string }) {
  const [w, setW] = useState(0);
  const [readout, setReadout] = useState(value);
  const listRef = useRef<ScrollView>(null);
  const placed = useRef(false);
  const placedOk = useRef(false);
  const tries = useRef(0);
  const cleanups = useRef<(() => void)[]>([]);
  // Starts at the value's own tick, not the raw value: a typed 104.4 keeps its decimal in
  // the box, and the placement's first scroll event (which computes the nearest tick,
  // 104) must not round it away. From the first real roll the chain runs in integers.
  const shownRef = useRef(Math.round(value));
  const lastReported = useRef(value);
  // The run-in pad is a whole number of ticks, so snap positions and the needle's centre
  // line stay within half a tick of each other on any device width.
  const pad = useMemo(() => (w > 0 ? Math.round(w / 2 / TICK_W) * TICK_W : 0), [w]);
  const count = max - min + 1;

  useEffect(() => () => cleanups.current.forEach((fn) => fn()), []);

  /** Place the tape only after its tick columns exist; a scrollTo before layout is silently
   *  dropped. Android can also swallow the jump during the slide-in, so retry until a scroll
   *  event confirms the move. */
  const place = () => {
    if (placed.current) return;
    placed.current = true;
    const jump = () => listRef.current?.scrollTo({ x: (value - min) * TICK_W, animated: false });
    requestAnimationFrame(() => requestAnimationFrame(jump));
    const poll = setInterval(() => {
      if (placedOk.current || tries.current >= 8) {
        clearInterval(poll);
        return;
      }
      tries.current += 1;
      jump();
    }, 140);
    cleanups.current.push(() => clearInterval(poll));
  };

  const nearest = (x: number) => Math.min(Math.max(min + Math.round(x / TICK_W), min), max);
  // The tape only writes to the field while a finger is on it: the placement that opens the
  // ruler, and the jump that follows a keystroke, must never rewrite the number.
  const touched = useRef(false);
  // Every unit the needle crosses runs the whole chain live: read-out, tick haptic and
  // the tapped field above, so the box never waits for the scroll to stop.
  const readNearest = (x: number) => {
    if (w <= 0 || !touched.current) return;
    const n = nearest(x);
    if (n !== shownRef.current) {
      shownRef.current = n;
      setReadout(n);
      haptics.select();
      lastReported.current = n;
      onChange(n);
    }
  };

  /** Typing outside the ruler jumps the needle to the value and shows its exact decimals.
   *  Drags report the number they landed on, so this only handles external changes. */
  useEffect(() => {
    if (!placed.current || w <= 0) return;
    if (value === lastReported.current) return;
    const shown = Math.max(min, Math.min(max, value));
    shownRef.current = Math.round(shown);
    setReadout(value < min || value > max ? Math.round(shown) : value);
    listRef.current?.scrollTo({ x: Math.max(0, (value - min) * TICK_W), animated: false });
    // The tape now sits on this value, so a later keystroke back to a number the ruler
    // reported earlier (71 → cleared → 71) still counts as a fresh external change and
    // the read-out follows it instead of keeping the fallback.
    lastReported.current = value;
  }, [value, w, min, max]);

  return (
    <View>
      <View style={styles.rulerViewport} onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}>
        <ScrollView
          ref={listRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={TICK_W}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onContentSizeChange={(cw) => {
            if (cw > 0) place();
          }}
          onScrollBeginDrag={() => {
            touched.current = true;
          }}
          onScrollEndDrag={(e) => {
            // A flick keeps coasting, so the tape stays live until the coast ends.
            if (!e.nativeEvent.velocity?.x) touched.current = false;
          }}
          onMomentumScrollEnd={() => {
            touched.current = false;
          }}
          onScroll={(e) => {
            if (placed.current) placedOk.current = true;
            readNearest(e.nativeEvent.contentOffset.x + w / 2 - pad - TICK_W / 2);
          }}
        >
          {w > 0 && (
            <View style={styles.rulerRow}>
              <View style={{ width: pad }} />
              {Array.from({ length: count }, (_, i) => {
                const v = min + i;
                const major = v % 10 === 0;
                const mid = !major && v % 5 === 0;
                return (
                  <View key={v} style={styles.tickCol}>
                    {major && <Text style={styles.tickLabel}>{v}</Text>}
                    <View
                      style={[
                        styles.tick,
                        major ? styles.tickMajor : mid ? styles.tickMid : styles.tickMinor,
                      ]}
                    />
                  </View>
                );
              })}
              <View style={{ width: pad }} />
            </View>
          )}
        </ScrollView>
        <View pointerEvents="none" style={styles.needle} />
      </View>
      <View style={styles.readout}>
        <Text style={styles.readoutNum}>{readout}</Text>
        <Text style={styles.readoutUnit}>{suffix}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: ONB.paper },
  top: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingTop: 8, height: 54, width: "100%", maxWidth: 560, alignSelf: "center" },
  back: {
    width: HEADER_BUTTON_SIZE,
    height: HEADER_BUTTON_SIZE,
    borderRadius: HEADER_BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  segs: { flex: 1, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  seg: { height: 3, width: 22, borderRadius: 2, overflow: "hidden" },
  segFill: { height: 3, borderRadius: 2 },
  scroll: { flexGrow: 1, paddingHorizontal: 22, paddingBottom: 16, width: "100%", maxWidth: 560, alignSelf: "center" },
  /** While a field is open the page needs somewhere to scroll to: the scale and the
   *  keyboard both want the same strip of screen. */
  scrollRoom: { paddingBottom: 104 },
  stepBox: { gap: 10, paddingTop: 22 },
  heading: { alignItems: "flex-start", gap: 10, marginBottom: 14, paddingTop: 6 },
  title: { fontFamily: BODY_BOLD, fontSize: 26, letterSpacing: -0.6, textAlign: "left", lineHeight: 31, color: ONB.ink },
  sub: { fontFamily: BODY_MED, fontSize: 14.5, textAlign: "left", lineHeight: 21, maxWidth: 340, color: ONB.slate },
  label: { fontFamily: BODY_SEMI, fontSize: 12.5, letterSpacing: 0, marginTop: 14, marginBottom: 6, color: ONB.slate },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  chip: { flexDirection: "row", alignItems: "center", paddingHorizontal: 18, height: 44, borderRadius: 22, backgroundColor: ONB.paper },
  chipText: { fontFamily: BODY_SEMI, fontSize: 14 },
  chipFill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1, borderRadius: 22 },
  opt: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: ONB.line, backgroundColor: ONB.paper, overflow: "hidden" },
  optWashHost: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  optWash: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#17191D0A" },
  optTitle: { fontFamily: BODY_SEMI, fontSize: 15.5, color: ONB.ink },
  optSub: { fontFamily: BODY_MED, fontSize: 13, marginTop: 3, lineHeight: 18, color: ONB.slate },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  tierOff: { flex: 1, opacity: 0.45 },
  tierChip: { paddingHorizontal: 10, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: ONB.fill },
  tierChipText: { fontFamily: BODY_SEMI, fontSize: 11.5, color: ONB.slate },
  tierNote: { fontFamily: BODY_MED, fontSize: 12.5, lineHeight: 17, color: ONB.slate, marginTop: 2 },
  numRow: { flexDirection: "row", justifyContent: "space-between", gap: 8, marginTop: 22 },
  pickerField: { width: 96 },
  pickerBox: { flexDirection: "row", alignItems: "center", justifyContent: "flex-start", gap: 0, height: 46, borderRadius: 12, backgroundColor: ONB.paper, paddingHorizontal: 12, marginTop: 6, borderWidth: 1, borderColor: ONB.line },
  pickerValue: { fontFamily: BODY_SEMI, fontSize: 19, textAlign: "left" },
  pickerGhost: { position: "absolute", left: 0, top: 0, opacity: 0 },
  pickerInput: { padding: 0, includeFontPadding: false },
  rulerWrap: { marginTop: 52, alignSelf: "stretch" },
  heightHint: {
    fontFamily: BODY_MED,
    fontSize: 12.5,
    lineHeight: 17,
    color: ONB.slate,
    marginBottom: 6,
    marginLeft: 2,
  },
  rulerViewport: { height: 78, overflow: "hidden" },
  rulerRow: { flexDirection: "row", alignItems: "flex-end", height: 78 },
  tickCol: { width: TICK_W, alignItems: "center", height: 78, justifyContent: "flex-end" },
  tick: { borderRadius: 1, marginBottom: 6 },
  tickMinor: { width: 1.5, height: 18, backgroundColor: "#DCDFE4" },
  tickMid: { width: 1.5, height: 26, backgroundColor: "#ADB3BC" },
  tickMajor: { width: 2, height: 32, backgroundColor: "#8A909A" },
  tickLabel: {
    fontFamily: BODY_MED,
    fontSize: 12,
    color: ONB.slate,
    // Floats centred over its tick, wider than the 10pt column, so "20" never wraps.
    position: "absolute",
    bottom: 42,
    left: TICK_W / 2,
    width: 44,
    marginLeft: -22,
    textAlign: "center",
  },
  needle: { position: "absolute", left: "50%", top: 6, bottom: 0, width: 2.5, marginLeft: -1.25, borderRadius: 2, backgroundColor: ONB.ink },
  readout: { flexDirection: "row", alignItems: "flex-end", justifyContent: "center", gap: 4, marginTop: 8 },
  readoutNum: { fontFamily: BODY_XB, fontSize: 34, letterSpacing: -1, color: ONB.ink },
  readoutUnit: { fontFamily: BODY_SEMI, fontSize: 15, color: ONB.slate, paddingBottom: 4 },
  timeChip: { borderRadius: 12, borderWidth: 1.5, borderColor: ONB.line },
  timeChipInner: { paddingHorizontal: 12, paddingVertical: 7 },
  timeChipText: { fontFamily: BODY_SEMI, fontSize: 15, color: ONB.ink, includeFontPadding: false },
  reminderSwitch: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "flex-start",
    marginTop: 18,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 999,
  },
  reminderSwitchText: { fontFamily: BODY_SEMI, fontSize: 13.5, color: "#FFFFFF" },
  meal: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: ONB.line,
    backgroundColor: ONB.paper,
    overflow: "hidden",
  },
  mealWashHost: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  mealWash: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#17191D0A" },
  numField: { marginTop: 18 },
  numBox: { width: 96, height: 46, borderRadius: 12, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: ONB.line, backgroundColor: ONB.paper, paddingHorizontal: 12 },
  numValue: { fontFamily: BODY_SEMI, fontSize: 19, padding: 0, includeFontPadding: false, textAlign: "left" },
  numGhost: { position: "absolute", left: 0, top: 0, opacity: 0 },
  unit: { position: "absolute", fontFamily: BODY_SEMI, fontSize: 12.5, color: ONB.slate },
  /** The unit inside the menu's own pill — same look, but it sits in the flow. */
  unitText: { fontFamily: BODY_SEMI, fontSize: 12.5, color: ONB.slate },
  unitMenuBtn: { flexDirection: "row", alignItems: "center", gap: 5, paddingRight: 2, paddingLeft: 1 },
  unitChev: { position: "relative", top: 2 },
  unitMenuPop: {
    position: "absolute",
    top: 30,
    right: -14,
    minWidth: 100,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: ONB.line,
    backgroundColor: ONB.paper,
    shadowColor: "#17191D",
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  unitMenuItem: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, paddingHorizontal: 14, height: 34 },
  unitMenuName: { fontFamily: BODY_MED, fontSize: 14, lineHeight: 19, color: ONB.slate, flex: 1 },
  unitMenuNameOn: { color: ONB.ink, fontFamily: BODY_SEMI },
  hydRow: { flexDirection: "row", gap: 12, marginTop: 36 },
  sleepGoal: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 28,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: ONB.line,
    backgroundColor: ONB.paper,
  },
  hydField: { flex: 1 },
  hydHint: { fontFamily: BODY_MED, fontSize: 12.5, lineHeight: 17, color: ONB.slate, marginTop: 7 },

  paceRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  pace: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: "center",
  },
  paceName: { fontFamily: BODY_SEMI, fontSize: 15 },
  paceRate: { fontFamily: BODY_MED, fontSize: 11.5, marginTop: 3 },
  paceTick: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: ONB.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  because: { fontFamily: BODY_MED, fontSize: 13.5, lineHeight: 20, marginTop: 14 },
  basis: { fontFamily: BODY_MED, fontSize: 12.5, lineHeight: 18, marginTop: 4 },
  summary: { borderRadius: 24, padding: 22, gap: 14, marginTop: 14, backgroundColor: ONB.ink },
  sumLabel: { fontFamily: BODY_MED, fontSize: 13, textAlign: "center", color: "rgba(255,255,255,0.66)" },
  sumRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sumNum: { fontFamily: BODY_XB, fontSize: 44, letterSpacing: -1.5, color: "#FFFFFF" },
  stepBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" },
  macroRow: { flexDirection: "row", marginTop: 4 },
  macroV: { fontFamily: BODY_XB, fontSize: 18, color: "#FFFFFF" },
  macroL: { fontFamily: BODY_SEMI, fontSize: 12, marginTop: 2, color: "rgba(255,255,255,0.6)" },
  fine: { fontFamily: BODY_MED, fontSize: 12.5, lineHeight: 18, textAlign: "center", marginTop: 18 },
  footer: { paddingHorizontal: 22, paddingTop: 8, paddingBottom: 14, gap: 8, width: "100%", maxWidth: 560, alignSelf: "center" },
  error: { fontFamily: BODY_SEMI, fontSize: 13, textAlign: "center" },
  cta: { height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  ctaText: { fontFamily: BODY_SEMI, fontSize: 16, color: "#FFFFFF", letterSpacing: 0.1 },
  introTitle: { fontFamily: BODY_BOLD, fontSize: 27, letterSpacing: -0.7, textAlign: "left", marginTop: 16, marginBottom: 18, lineHeight: 32, color: ONB.ink },
  statBlock: { gap: 7, marginBottom: 16 },
  logFood: { fontFamily: BODY_MED, fontSize: 14, color: ONB.slate },
  statNum: { fontFamily: BODY_XB, fontSize: 40, letterSpacing: -1.5, color: ONB.ink },
  statUnit: { fontFamily: BODY_SEMI, fontSize: 16, letterSpacing: 0, color: ONB.slate },
  statTrack: { height: 3.5, borderRadius: 2, backgroundColor: ONB.line, overflow: "hidden", marginTop: 3 },
  statFill: { height: 3.5, borderRadius: 2, backgroundColor: ONB.ink },
  introRow: { flexDirection: "row", gap: 14, alignItems: "flex-start", paddingVertical: 8 },
  introIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: ONB.fill },
  reminderIntro: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  reminderIntroText: { fontFamily: BODY_MED, fontSize: 13 },
});
