import { StepGoalSheet } from "@/components/ui/step-goal-sheet";
import { GlassIconButton } from "@/components/ui/glass-icon-button";
import { GlassButton } from "@/components/ui/glass-button";
import { GlassFace } from "@/components/ui/card";
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Text, TextInput, type TextInputRef, type TextRef } from "@/components/ui/app-text";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Constants from "expo-constants";
import { Image } from "expo-image";
import { TimeWheelSheet } from "@/components/ui/time-sheet";
import Animated, {
  Easing,
  FadeInDown,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import {
  Bell,
  Camera,
  ChartNoAxesColumn,
  ChevronRight,
  CircleHelp,
  Download,
  Droplets,
  Footprints,
  Info,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  Moon,
  Palette,
  PersonStanding,
  RefreshCw,
  Sparkles,
  Target,
  Trash2,
  User,
  Utensils,
  Vibrate,
  X,
} from "lucide-react-native";
import { BackButton } from "@/components/ui/back-button";
import { useHapticsPreference } from "@/components/haptics-preference";
import { ThemeCards, ThemeDot, THEME_OPTIONS } from "@/components/ui/theme-cards";
import { AppIconCards } from "@/components/ui/app-icon-cards";
import { CloseButton } from "@/components/ui/close-button";
import { FoodImage } from "@/components/ui/food-image";
import { RingedCard } from "@/components/ui/ringed-card";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import { PasswordInput } from "@/components/ui/password-input";
import { EmailVerificationDialog } from "@/components/email-verification-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PhotoEditor, type EditedPhoto } from "@/components/ui/photo-editor";
import { SignInMethodsSheet } from "@/components/sign-in-methods-sheet";
import { useDialogMotion } from "@/components/ui/dialog-motion";
import { usePortal, useBackClose } from "@/components/ui/overlay-host";
import { dismissKeyboard } from "@/hooks/use-keyboard-height";
import { useUpdates } from "@/updates/update-context";
import { WHATS_NEW } from "@/data/whats-new";
import { TYPE } from "@/constants/typography";
import { openFeedback } from "@/lib/feedback";
import { isAdminEmail } from "@/lib/admin";
import { isWhatsNewFresh } from "@/lib/whats-new";
import { Toggle } from "@/components/ui/toggle";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast-provider";
import { withMinDelay } from "@/lib/min-delay";
import { loadImagePicker, photoPickerAvailable, shrinkAvatar } from "@/lib/photo";
import { useAuth } from "@/auth/AuthContext";
import { useNutrition } from "@/data/nutrition-context";
import { useDisplayName } from "@/hooks/use-display-name";
import { useAppIcon } from "@/hooks/use-app-icon";
import {
  DEFAULT_REMINDERS,
  GOAL_TARGETS,
  WATER_GOAL_DEFAULT_ML,
  mealTimesOf,
  type MealTimes,
  type ReminderSettings,
  type UserProfile,
} from "@/data/profile";
import { mealTimesError } from "@/lib/meal-windows";
import { sanitizeDecimal } from "@/lib/decimal";
import {
  SLEEP_GOAL_HOUR_OPTIONS,
  SLEEP_GOAL_MINUTE_OPTIONS,
  clockToSleepGoal,
  formatSleepGoal,
  normalizeSleepGoal,
  sleepGoalToClock,
} from "@/lib/sleep-time";
import { STEPS_GOAL_MAX, STEPS_GOAL_MIN, formatSteps, normalizeStepsGoal } from "@/lib/walk-energy";
import {
  LIMITS,
  computeTargets,
  type Activity,
  type Pace,
  type Sex,
} from "@/lib/targets";
import { useAppTheme, type ThemePreference } from "@/theme/theme-context";
import { ClipViewport, useClipInset } from "@/components/ui/clip-viewport";
import { TopGlow } from "@/components/ui/screen";
import { HEADER_BUTTON_SIZE, HEADER_ICON_SIZE } from "@/constants/theme";
import { haptics, systemHaptics } from "@/lib/haptics";
import { friendlyErrorMessage } from "@/lib/errors";
import { configureReminders } from "@/lib/reminders";
import {
  normalizeReminders,
  setEveryReminder,
  toggleReminder,
  type ReminderSlot,
} from "@/lib/reminder-settings";
import { accountHasPassword, signInMethodSummary } from "@/lib/sign-in-methods";

// Vegan stays hidden until the catalog has honest vegan dishes and photos.
const DIETS: {
  id: Exclude<UserProfile["diet"], "vegan">;
  title: string;
}[] = [
  { id: "veg", title: "Vegetarian" },
  { id: "eggetarian", title: "Eggetarian" },
  { id: "nonveg", title: "Non-veg" },
];

const CUISINES: { id: UserProfile["cuisine"]; title: string }[] = [
  { id: "indian", title: "Indian" },
  { id: "global", title: "Continental" },
];

const GOALS: { id: UserProfile["goal"]; title: string }[] = [
  { id: "muscle", title: "Build muscle" },
  { id: "fatloss", title: "Lose fat" },
  { id: "recomp", title: "Recomp" },
];

const PACES: { id: Pace; title: string }[] = [
  { id: 0.25, title: "Gentle" },
  { id: 0.5, title: "Steady" },
  { id: 0.75, title: "Faster" },
];

const SEXES: { id: Sex; title: string }[] = [
  { id: "male", title: "Male" },
  { id: "female", title: "Female" },
  { id: "other", title: "Other" },
];

const ACTIVITIES: { id: Activity; title: string }[] = [
  { id: "sedentary", title: "Mostly sitting" },
  { id: "light", title: "Light" },
  { id: "moderate", title: "Moderate" },
  { id: "active", title: "Very active" },
];

/** Anything with a native measure() — Views and TextInput refs both qualify. */
type Measurable = {
  measure: (callback: (x: number, y: number, width: number, height: number, pageX: number, pageY: number) => void) => void;
};

// Lets an expanding Row scroll itself into view without prop-drilling through Group.
// Inputs also report focus so the field stays above the keyboard.
const ScrollCtx = React.createContext<{
  scrollRef: React.RefObject<ScrollView | null>;
  scrollY: React.RefObject<number>;
  onFieldFocus: (target: Measurable) => void;
  /** Room the pinned footer takes at the bottom, so an opening row stops above it. */
  bottomInset: number;
} | null>(null);

/** Water is typed, not picked: goal 500-15000 ml, glass 100-10000 ml, matching onboarding's
 *  bands. The glass is logging granularity and may equal the goal. */
const WATER_RANGE = [500, 15000] as const;
const BOTTLE_RANGE = [100, 10000] as const;

/** "2250" reads "2.3 L" in the row's head, one decimal like the fold's hint reports. */
const litresShort = (ml: number) => `${Math.round(ml / 100) / 10} L`;
/** Thousands read as litres, small cup sizes stay in millilitres. */
const glassShort = (ml: number) => (ml >= 1000 ? litresShort(ml) : `${ml} ml`);

/** Reminder slots named for the four meal cards onboarding asks for; each fires at the profile's meal time. */
const REMINDER_DETAILS = {
  morning: { title: "Breakfast", detail: "Your first meal of the day", meal: "Breakfast", fallback: "09:00" },
  afternoon: { title: "Lunch", detail: "The midday plate", meal: "Lunch", fallback: "13:00" },
  snack: { title: "Snack", detail: "Somewhere between the meals", meal: "Snack", fallback: "16:00" },
  evening: { title: "Dinner", detail: "Dinner and the last log", meal: "Dinner", fallback: "19:00" },
} as const;

/** Each reminder fires at the meal time the person set — the reminder itself keeps no time. */
function reminderSettingsFor(current: ReminderSettings, times: MealTimes): ReminderSettings {
  return {
    ...current,
    morningTime: times[REMINDER_DETAILS.morning.meal],
    afternoonTime: times[REMINDER_DETAILS.afternoon.meal],
    snackTime: times[REMINDER_DETAILS.snack.meal],
    eveningTime: times[REMINDER_DETAILS.evening.meal],
  };
}

/** Owns the meal clock so a time tap does not re-render the rest of Settings. */
function MealTimeClock({
  openRef,
  mealTimes,
  onPick,
}: {
  openRef: { current: (slot: ReminderSlot) => void };
  mealTimes: MealTimes;
  onPick: (slot: ReminderSlot, time: string) => void;
}) {
  const { colors: c } = useAppTheme();
  const [slot, setSlot] = useState<ReminderSlot | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Drums mount after the reminders fold settles, clear of the open fade.
    const id = setTimeout(() => setReady(true), 460);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => {
    openRef.current = (next) => setSlot(next);
    return () => {
      openRef.current = () => {};
    };
  }, [openRef]);
  if (!ready && !slot) return null;
  const detail = slot ? REMINDER_DETAILS[slot] : null;
  return (
    <TimeWheelSheet
      presented={slot != null}
      title={detail ? `${detail.title} time` : "Time"}
      value={detail ? mealTimes[detail.meal] || detail.fallback : "09:00"}
      surface={c.sheet}
      ink={c.text}
      fade={c.sheet}
      accent={c.accent}
      onAccent={c.onAccentBlue}
      textFont="SchibstedGrotesk_600SemiBold"
      onPick={(next) => {
        if (!slot) return;
        onPick(slot, next);
      }}
      onClose={() => setSlot(null)}
    />
  );
}

/** Appearance is a draft until Save, so it is excluded; the footer tracks the theme separately. */
function profileFieldsChanged(before: UserProfile, after: UserProfile): boolean {
  const diet = (value: UserProfile["diet"]) => (value === "vegan" ? "veg" : value);
  const cuisine = (value: UserProfile["cuisine"]) => (value === "fusion" ? "indian" : value);
  const times = mealTimesOf(before);
  const reminders = reminderSettingsFor(
    normalizeReminders(before.reminders ?? DEFAULT_REMINDERS),
    times,
  );
  return (
    after.sex !== before.sex ||
    after.age !== before.age ||
    after.heightCm !== before.heightCm ||
    after.weightKg !== before.weightKg ||
    after.activity !== before.activity ||
    after.pace !== (before.pace ?? 0.5) ||
    after.goal !== before.goal ||
    after.diet !== diet(before.diet) ||
    after.cuisine !== cuisine(before.cuisine) ||
    after.waterGoalMl !== (before.waterGoalMl ?? WATER_GOAL_DEFAULT_ML) ||
    (after.glassMl ?? null) !== (before.glassMl ?? null) ||
    after.sleepGoalHours !== normalizeSleepGoal(before.sleepGoalHours) ||
    (after.stepsGoal ?? null) !== (before.stepsGoal ?? null) ||
    JSON.stringify(after.mealTimes) !== JSON.stringify(times) ||
    JSON.stringify(after.reminders) !== JSON.stringify(reminders) ||
    after.targetCalories !== before.targetCalories ||
    after.targetProtein !== before.targetProtein ||
    after.targetCarbs !== before.targetCarbs ||
    after.targetFat !== before.targetFat ||
    (after.name ?? "") !== (before.name ?? "")
  );
}

function reminderDate(value: string): Date {
  const [hours, minutes] = value.split(":").map(Number);
  const date = new Date();
  date.setHours(hours || 0, minutes || 0, 0, 0);
  return date;
}

function displayTime(value: string): string {
  return reminderDate(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** "just now" / "8 min ago" / "3 h ago" / "yesterday" for the pending email card. */
function requestedAgo(ts: number): string {
  const minutes = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}


interface Custom {
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
}

const toCustom = (calories: number, protein: number, carbs: number, fat: number): Custom => ({
  calories: String(Math.round(calories)),
  protein: String(Math.round(protein)),
  carbs: String(Math.round(carbs)),
  fat: String(Math.round(fat)),
});

const num = (v: string) => parseFloat(v.replace(",", "."));

export default function SettingsScreen() {
  const { colors: c, preference, glassPreference, setPreference, setPreview } = useAppTheme();
  const { enabled: hapticsOn, setEnabled: setHapticsOn } = useHapticsPreference();
  const appIcon = useAppIcon();
  const rule = cardRule(c.mode, c.separator);
  const toast = useToast();
  const {
    phase,
    checking,
    lastCheckOutcome,
    autoCheckEnabled,
    setAutoCheckEnabled,
    openUpdateCenter,
    openLocalNotes,
  } = useUpdates();
  const {
    user,
    demoMode,
    updateDisplayName,
    changeEmail,
    changePassword,
    pendingEmail,
    pendingEmailRequestedAt,
    justVerifiedEmail,
    refreshUser,
    clearPendingEmail,
    dismissVerifiedEmail,
    signOut,
    deleteAccount,
  } = useAuth();
  const { profile, saveProfile, weights, logWeight } = useNutrition();
  const { full, initial, photo } = useDisplayName();
  const params = useLocalSearchParams<{ open?: string }>();
  const insets = useSafeAreaInsets();
  // The pinned Save button floats over the end of the scroll. Rows that open near the
  // bottom must stop above it, and the page must end with exactly that much room.
  const dockHeight = 56 + Math.max(insets.bottom, 12) + 8;
  const scrollRef = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  const clipInset = useClipInset();
  const focusRef = useRef<Measurable | null>(null);
  const kbRef = useRef(0);
  const nameInputRef = useRef<TextInputRef>(null);
  const emailInputRef = useRef<TextInputRef>(null);
  const pwInputRef = useRef<TextInputRef>(null);

  // Keep the focused field above the keyboard and pinned footer; RN doesn't do this
  // here, and the edit fields sit low on the page.
  const ensureFieldVisible = useCallback(() => {
    const target = focusRef.current;
    if (!target) return;
    target.measure((_x, _y, _w, h, _px, py) => {
      const footerReserve = 92;
      const overflow =
        py + h + 16 + footerReserve - (Dimensions.get("window").height - kbRef.current);
      if (overflow > 0) scrollRef.current?.scrollTo({ y: scrollY.current + overflow, animated: true });
    });
  }, []);

  const onFieldFocus = useCallback(
    (target: Measurable) => {
      focusRef.current = target;
      // By the time this fires the keyboard has finished animating in.
      setTimeout(ensureFieldVisible, 320);
    },
    [ensureFieldVisible],
  );

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (e) => {
      kbRef.current = e.endCoordinates.height;
      setTimeout(ensureFieldVisible, 80);
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      kbRef.current = 0;
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [ensureFieldVisible]);

  // Both faces load at the app root before the first frame.

  // Deep link from the Home avatar: /settings?open=profile lands with the section already open.
  const [open, setOpen] = useState<string | null>(
    typeof params.open === "string" ? params.open : null,
  );
  const [photoOpen, setPhotoOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [emailConfirmOpen, setEmailConfirmOpen] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const [sex, setSex] = useState<Sex | undefined>(profile.sex);
  const [age, setAge] = useState(profile.age ? String(profile.age) : "");
  const [height, setHeight] = useState(
    profile.heightCm ? String(profile.heightCm) : "",
  );
  const [weight, setWeight] = useState(
    profile.weightKg ? String(profile.weightKg) : "",
  );
  const [activity, setActivity] = useState<Activity | undefined>(
    profile.activity,
  );
  const [goal, setGoal] = useState(profile.goal);
  const [pace, setPace] = useState<Pace>(profile.pace ?? 0.5);
  const [diet, setDiet] = useState<UserProfile["diet"]>(
    profile.diet === "vegan" ? "veg" : profile.diet,
  );
  const [cuisine, setCuisine] = useState<UserProfile["cuisine"]>(
    profile.cuisine === "fusion" ? "indian" : profile.cuisine,
  );
  /** Water and glass are text fields parsed on save; an empty glass means ask every time. */
  const [waterText, setWaterText] = useState(String(profile.waterGoalMl ?? WATER_GOAL_DEFAULT_ML));
  const [glassText, setGlassText] = useState(profile.glassMl ? String(profile.glassMl) : "");
  const [sleepGoal, setSleepGoal] = useState(() => normalizeSleepGoal(profile.sleepGoalHours));
  const [sleepWheel, setSleepWheel] = useState(false);
  const [stepsWheel, setStepsWheel] = useState(false);
  const [stepsText, setStepsText] = useState(profile.stepsGoal ? String(profile.stepsGoal) : "");
  // null = ask in the log sheet every time.
  const [reminders, setReminders] = useState(() => normalizeReminders(profile.reminders ?? DEFAULT_REMINDERS));
  const anyMealReminder = reminders.morning || reminders.afternoon || reminders.snack || reminders.evening;
  // Meal times used by the Home reminder card; saved with the rest of the profile.
  const [mealTimes, setMealTimes] = useState<MealTimes>(() => mealTimesOf(profile));
  /** Opens the preloaded meal clock without re-rendering this screen. */
  const openMealClock = useRef<(slot: ReminderSlot) => void>(() => {});
  const mealTimeIssue = mealTimesError(mealTimes);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Appearance is a draft until Save: the cards preview the page, the footer writes it. */
  const [themeDraft, setThemeDraft] = useState<ThemePreference>(preference);
  const [glassDraft, setGlassDraft] = useState(glassPreference);
  const themeDirty = themeDraft !== preference || glassDraft !== glassPreference;
  // null = use the suggested numbers; otherwise the person's own, as text while they type.
  const [custom, setCustom] = useState<Custom | null>(() => {
    const p = profile;
    if (!p.sex || !p.age || !p.heightCm || !p.weightKg || !p.activity) return null;
    const t = computeTargets({ sex: p.sex, age: p.age, heightCm: p.heightCm, weightKg: p.weightKg, activity: p.activity, goal: p.goal, pace: p.pace ?? 0.5 });
    const same = t.calories === p.targetCalories && t.protein === p.targetProtein && t.carbs === p.targetCarbs && t.fat === p.targetFat;
    return same ? null : toCustom(p.targetCalories, p.targetProtein, p.targetCarbs, p.targetFat);
  });

  const [name, setName] = useState(full === "Guest" || full === "there" ? "" : full);
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  /** The status card for a link that is out; kept here so the row can reopen it later. */
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState<string | null>(null);
  const [, forceClockTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [updateNote, setUpdateNote] = useState<{
    text: string;
    bad?: boolean;
  } | null>(null);
  const updateNoteRef = useRef<TextRef>(null);

  // Tab screens stay mounted, so a revisit keeps old state: on every focus
  // reset the transient bits and re-apply the Home deep link (?open=profile).
  useFocusEffect(
    useCallback(() => {
      setSaving(false);
      setBusy(false);
      setPwBusy(false);
      setPwError(null);
      // Success/error notes are for the action just taken, not for the next visit.
      setNotice(null);
      setError(null);
      setUpdateNote(null);
      // A preview is for the visit that made it: leaving the page drops it, and the
      // picker re-seeds from the saved choice.
      setPreview(null);
      setThemeDraft(preference);
      setGlassDraft(glassPreference);
      if (typeof params.open === "string") setOpen(params.open);
      // Returning from the verification link is exactly when the account changes.
      void refreshUser();
      return () => setPreview(null);
    }, [params.open, preference, glassPreference, setGlassDraft, refreshUser, setPreview, setNotice, setError, setUpdateNote]),
  );

  // "Requested 8 min ago" has to age even when nothing else on the page changes.
  useEffect(() => {
    if (!pendingEmail) return;
    const id = setInterval(() => forceClockTick((n) => n + 1), 30000);
    return () => clearInterval(id);
  }, [pendingEmail]);

  // The inline result of "Check for updates" sits below the About card. Bring
  // it into view as soon as it appears instead of leaving it folded at the edge.
  useEffect(() => {
    if (!updateNote) return;
    const t = setTimeout(() => {
      updateNoteRef.current?.measure((_x, _y, _w, h, _px, py) => {
        const overflow = py + h + 24 - Dimensions.get("window").height;
        if (overflow > 0) {
          scrollRef.current?.scrollTo({
            y: scrollY.current + overflow,
            animated: true,
          });
        }
      });
    }, 60);
    return () => clearTimeout(t);
  }, [updateNote]);

  const email = user?.email ?? (demoMode ? "Saved on this device" : "");
  const signedIn = !!user && !demoMode;
  const hasPassword = accountHasPassword(user?.providers ?? []);
  // Fields sit on white cards, so they carry an inset fill instead of a hairline.
  const input = [
    styles.input,
    { backgroundColor: c.background, borderColor: "transparent", color: c.text },
  ];
  /** Shown under the field as soon as the typed password is too short, not on submit. */
  const newPasswordTooShort = newPassword.length > 0 && newPassword.length < 6;
  /** The status card's address is verified and matches the account. */
  const verifySucceeded =
    verifyOpen &&
    !!verifyEmail &&
    !!user?.emailVerified &&
    user.email?.toLowerCase() === verifyEmail.toLowerCase();
  const methodsSummary = signInMethodSummary(user?.signInMethods ?? []);
  const nameChanged = name.trim() !== "" && name.trim() !== full;

  const appVersion = Constants.expoConfig?.version ?? "1.2.0";
  const showWhatsNew = isWhatsNewFresh(WHATS_NEW);
  const updateValue = checking
    ? "Checking..."
    : phase === "downloading"
      ? "Downloading..."
      : phase === "ready"
        ? "Ready to restart"
        : phase === "available"
          ? "Update available"
          : lastCheckOutcome === "up-to-date"
            ? "Up to date"
            : undefined;

  const checkForUpdates = async () => {
    systemHaptics.light();
    setUpdateNote(null);
    const outcome = await openUpdateCenter();
    if (outcome === "up-to-date") {
      setUpdateNote({ text: "You’re on the latest version." });
    } else if (outcome === "error") {
      setUpdateNote({
        text: "Couldn’t check for updates. Try again.",
        bad: true,
      });
    } else if (outcome === "unavailable") {
      setUpdateNote({ text: "Updates aren’t available in this version." });
    }
  };

  const close = () => {
    // Leaving the page drops any preview; the saved choice takes over.
    dismissKeyboard();
    setPreview(null);
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  // The sign-out dialog stays open with its spinner until the session actually ends.
  const [signBusy, setSignBusy] = useState(false);
  const doSignOut = async () => {
    haptics.light();
    setSignBusy(true);
    await withMinDelay(signOut().catch(() => {}), 600);
    setSignBusy(false);
    setSignOutOpen(false);
  };

  const openPhoto = () => {
    haptics.light();
    setPhotoOpen(true);
  };

  /** The status card owns a sent link; the row shows only a summary. */
  const openVerification = (address: string) => {
    setVerifyEmail(address);
    setVerifyOpen(true);
  };

  const closeVerification = () => {
    haptics.light();
    setVerifyOpen(false);
    // The card already reports success; skip the duplicate notice.
    if (verifySucceeded) dismissVerifiedEmail();
  };

  /** The dialog is the confirmation: only after it says so does Firebase send the link.
   *  Only password accounts can change their email — Google's address belongs to Google. */
  const confirmEmailChange = async () => {
    const target = newEmail.trim();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await withMinDelay(changeEmail(target, password), 600);
      systemHaptics.success();
      dismissKeyboard();
      setEmailConfirmOpen(false);
      setNewEmail("");
      setPassword("");
      // The card names the address and tracks verification from here.
      openVerification(target);
    } catch (e) {
      setError(friendlyErrorMessage(e, "Something went wrong. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const updatePasswordPress = async () => {
    if (pwBusy) return;
    // The field already shows this error.
    if (newPasswordTooShort) return;
    if (newPassword === currentPassword) {
      setPwError("Choose a password different from your current one.");
      return;
    }
    if (confirmPassword !== newPassword) {
      setPwError("The new passwords don’t match.");
      return;
    }
    setPwBusy(true);
    setPwError(null);
    setError(null);
    setNotice(null);
    try {
      await withMinDelay(changePassword(currentPassword, newPassword), 600);
      systemHaptics.success();
      dismissKeyboard();
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice("Password updated.");
    } catch (e) {
      setPwError(friendlyErrorMessage(e, "Couldn’t change your password. Try again."));
    } finally {
      setPwBusy(false);
    }
  };

  const cancelPendingEmail = async () => {
    haptics.light();
    setVerifyOpen(false);
    await clearPendingEmail();
    setNewEmail("");
    setPassword("");
  };

  const closeDelete = () => {
    setDeleteOpen(false);
    setDeleteError(null);
    setPassword("");
  };

  // Deletion only runs from the confirm dialog, which owns the password field and its errors.
  const confirmDelete = async () => {
    setBusy(true);
    setDeleteError(null);
    setNotice(null);
    try {
      await withMinDelay(deleteAccount(hasPassword ? password : undefined), 600);
      systemHaptics.success();
      toast.success({
        title: "Account deleted",
        body: "Your data has been erased.",
      });
      setDeleteOpen(false);
      setPassword("");
      close();
    } catch (e) {
      setDeleteError(friendlyErrorMessage(e, "Couldn’t delete your account. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const ageN = num(age);
  const heightN = num(height);
  const weightN = num(weight);
  const bodyOk =
    !!sex &&
    !!activity &&
    ageN >= LIMITS.age[0] &&
    ageN <= LIMITS.age[1] &&
    heightN >= LIMITS.heightCm[0] &&
    heightN <= LIMITS.heightCm[1] &&
    weightN >= LIMITS.weightKg[0] &&
    weightN <= LIMITS.weightKg[1];
  /** Any body field typed at all — an incomplete one must still light the save button. */
  const anyBody = !!(age || height || weight);

  /** Water parses into its range on save; empty keeps the saved goal, empty glass means ask each time.
   *  Invalid text falls back to the saved value. */
  const waterN = num(waterText);
  const waterGoalMl =
    Number.isFinite(waterN) && waterN >= WATER_RANGE[0] && waterN <= WATER_RANGE[1]
      ? Math.round(waterN)
      : profile.waterGoalMl ?? WATER_GOAL_DEFAULT_ML;
  const glassN = num(glassText);
  const glassMl =
    glassText.trim() === ""
      ? null
      : Number.isFinite(glassN) && glassN >= BOTTLE_RANGE[0] && glassN <= BOTTLE_RANGE[1]
        ? Math.round(glassN)
        : profile.glassMl ?? null;
  const stepsN = num(stepsText);
  const stepsGoal =
    stepsText.trim() === ""
      ? null
      : Number.isFinite(stepsN) && normalizeStepsGoal(stepsN) != null
        ? Math.round(stepsN)
        : profile.stepsGoal ?? null;

  const targets = useMemo(() => {
    if (bodyOk && sex && activity) {
      const t = computeTargets({
        sex,
        age: ageN,
        heightCm: heightN,
        weightKg: weightN,
        activity,
        goal,
        pace,
      });
      return {
        calories: t.calories,
        protein: t.protein,
        carbs: t.carbs,
        fat: t.fat,
        estimated: true,
      };
    }
    const g = GOAL_TARGETS[goal];
    return {
      calories: g.targetCalories,
      protein: g.targetProtein,
      carbs: g.targetCarbs,
      fat: g.targetFat,
      estimated: false,
    };
  }, [bodyOk, sex, activity, ageN, heightN, weightN, goal, pace]);

  const customN = custom && {
    calories: num(custom.calories),
    protein: num(custom.protein),
    carbs: num(custom.carbs),
    fat: num(custom.fat),
  };
  const customOk =
    !customN ||
    (customN.calories >= 800 && customN.calories <= 6000 && customN.protein >= 10 && customN.protein <= 400 && customN.carbs >= 10 && customN.carbs <= 900 && customN.fat >= 10 && customN.fat <= 300);
  const shown = customN ?? targets;

  // Changing body, goal or pace means the suggestion is stale, so drop back to it.
  const retarget = () => setCustom(null);

  /** Everything the footer's Save would write, built from the form as it stands. */
  const draftProfile = useMemo<UserProfile>(
    () => ({
      ...profile,
      ...(nameChanged ? { name: name.trim() } : {}),
      ...(bodyOk && sex && activity
        ? { sex, age: ageN, heightCm: heightN, weightKg: weightN, activity }
        : {}),
      pace,
      goal,
      diet,
      cuisine,
      waterGoalMl,
      glassMl,
      sleepGoalHours: sleepGoal,
      stepsGoal,
      reminders: reminderSettingsFor(reminders, mealTimes),
      mealTimes,
      targetCalories: Math.round(shown.calories),
      targetProtein: Math.round(shown.protein),
      targetCarbs: Math.round(shown.carbs),
      targetFat: Math.round(shown.fat),
    }),
    [
      profile,
      nameChanged,
      name,
      bodyOk,
      sex,
      activity,
      ageN,
      heightN,
      weightN,
      pace,
      goal,
      diet,
      cuisine,
      waterGoalMl,
      glassMl,
      sleepGoal,
      stepsGoal,
      reminders,
      mealTimes,
      shown,
    ],
  );

  /** Footer state: any pending edit, including an invalid target, incomplete body, or picked theme. */
  const dirty = useMemo(
    () =>
      profileFieldsChanged(profile, draftProfile) ||
      (anyBody && !bodyOk) ||
      !customOk ||
      !!mealTimeIssue ||
      themeDirty,
    [profile, draftProfile, anyBody, bodyOk, customOk, mealTimeIssue, themeDirty],
  );

  // Not memoised: the scroll values stay mutable for onScroll writes, which the compiler only
  // allows when they aren't hook arguments. Footer reserve is zero until Save is docked.
  const scrollCtx = {
    scrollRef,
    scrollY,
    onFieldFocus,
    bottomInset: dirty ? dockHeight : 0,
  };

  // 0 = offscreen, 1 = docked; both directions animate.
  const saveActive = useSharedValue(0);
  useEffect(() => {
    saveActive.value = withTiming(dirty ? 1 : 0, {
      duration: 320,
      easing: Easing.inOut(Easing.cubic),
    });
  }, [dirty, saveActive]);
  const saveDockStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - saveActive.value) * (dockHeight + 24) }],
  }));
  const saveSpacerStyle = useAnimatedStyle(() => ({
    height: insets.bottom + saveActive.value * (dockHeight + 24 - insets.bottom),
  }));

  const touched = (fn: () => void) => () => {
    haptics.select();
    setError(null);
    fn();
  };

  // Draft and palette change in the same frame, so content and backdrop turn together.
  const previewTheme = (id: ThemePreference) => {
    setThemeDraft(id);
    setPreview(id, glassDraft);
  };

  // Selected options borrow the app's primary language: accent fill, onAccent text.
  const optionStyle = (active: boolean) => ({
    backgroundColor: active ? c.accent : c.background,
    borderColor: active ? c.accent : "transparent",
  });

  const save = async () => {
    if (!customOk) {
      setError("Check your daily target: calories 800 to 6000, and sensible grams for each macro.");
      return;
    }
    if (mealTimeIssue) {
      setError(mealTimeIssue);
      return;
    }
    if (anyBody && !bodyOk) {
      setError("Check your age, height, weight, gender and activity.");
      return;
    }
    if (stepsText.trim() !== "" && normalizeStepsGoal(stepsN) == null) {
      setError(
        `Check your step goal: ${STEPS_GOAL_MIN.toLocaleString("en-US")} to ${STEPS_GOAL_MAX.toLocaleString("en-US")}, or leave it empty.`,
      );
      return;
    }
    dismissKeyboard();
    setError(null);
    // Reminders have no times of their own — they inherit whatever the person set as meal times,
    // so the two can never disagree once saved.
    const reminderSettings = reminderSettingsFor(reminders, mealTimes);
    const nextProfile = draftProfile;
    const otherSettingsChanged = profileFieldsChanged(profile, nextProfile);
    // A theme-only change already applied as a preview, so confirm it without saving the form.
    if (themeDirty) setPreference(themeDraft, glassDraft);
    if (!otherSettingsChanged) {
      if (themeDirty) haptics.success();
      return;
    }
    setSaving(true);
    try {
      saveProfile(nextProfile);
      if (nameChanged && !demoMode && user) await updateDisplayName(name.trim());
      // The spinner holds at least 600 ms even if scheduling returns in one frame.
      await withMinDelay(configureReminders(reminderSettings), 600);
      if (bodyOk && weightN !== weights[0]?.kg && weightN !== profile.weightKg)
        logWeight(Math.round(weightN * 10) / 10);
      haptics.success();
      toast.success({
        title: "Settings saved",
        body: "Your targets and reminders are up to date.",
        // Top placement: the save form covers the bottom dock.
        placement: "top",
      });
      setSaving(false);
    } catch (e) {
      setError(friendlyErrorMessage(e, "Couldn’t save. Try again."));
      setSaving(false);
    }
  };

  const goalTitle = GOALS.find((g) => g.id === goal)?.title ?? "";
  const paceTitle = PACES.find((p) => p.id === pace)?.title ?? "";
  const objectiveValue = goal === "recomp" ? goalTitle : `${goalTitle}, ${paceTitle}`;
  const bodyValue =
    height && weight
      ? `${height} cm, ${weight} kg`
      : height
        ? `${height} cm, weight not set`
        : weight
          ? `height not set, ${weight} kg`
          : "Not set";
  const dietTitle = DIETS.find((d) => d.id === diet)?.title ?? "";
  const cuisineTitle = CUISINES.find((x) => x.id === cuisine)?.title ?? "";
  const themeTitle = (THEME_OPTIONS.find((t) => t.id === themeDraft)?.title ?? "") + (glassDraft ? " + Glass" : "");

  const flip = (key: string) => () => {
    haptics.light();
    dismissKeyboard();
    setOpen((cur) => (cur === key ? null : key));
  };

  const accountDialogs = (
    <>
      <AvatarDialog
        open={photoOpen}
        photo={photo}
        initial={initial}
        onClose={() => setPhotoOpen(false)}
        onApply={(p) => {
          saveProfile({ ...profile, photoURL: p });
          toast.success({
            title: p ? "Photo updated" : "Photo removed",
            body: p ? "Your new photo is in." : "Your initials are back.",
          });
        }}
      />
      <ConfirmDialog
        open={deleteOpen}
        title="Delete account?"
        body="This erases all your data and can’t be undone."
        confirmLabel="Delete account"
        cancelLabel={null}
        busy={busy}
        confirmDisabled={hasPassword && !password}
        error={deleteError}
        onCancel={() => {
          if (busy) return;
          closeDelete();
        }}
        onConfirm={confirmDelete}
        accessibilityLabel="Delete account and all data"
      >
        {hasPassword ? (
          <PasswordInput
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              setDeleteError(null);
            }}
            placeholder="Your password"
            placeholderTextColor={c.textTertiary}
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            accessibilityLabel="Password"
            style={input}
          />
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={signOutOpen}
        title="Sign out?"
        body="You can sign back in anytime. Your data stays safe."
        confirmLabel="Sign out"
        busy={signBusy}
        onCancel={() => setSignOutOpen(false)}
        onConfirm={doSignOut}
        accessibilityLabel="Sign out"
      />
      <ConfirmDialog
        open={emailConfirmOpen}
        title="Change email?"
        body={`A verification email will be sent to ${newEmail.trim()}. Your email address changes after you open the link.`}
        confirmLabel="Send email"
        tone="accent"
        busy={busy}
        error={error}
        onCancel={() => {
          if (busy) return;
          setEmailConfirmOpen(false);
          setError(null);
        }}
        onConfirm={confirmEmailChange}
        accessibilityLabel={`Send a confirmation email to ${newEmail.trim()}`}
      />
    </>
  );

  // Renders in a portal; the row has no status surface of its own.
  const verificationCard = (
    <EmailVerificationDialog
      open={verifyOpen}
      email={verifyEmail ?? ""}
      verified={verifySucceeded}
      onCheck={refreshUser}
      onClose={closeVerification}
    />
  );

  const signInSheet = (
    <SignInMethodsSheet
      visible={signInOpen}
      onClose={() => setSignInOpen(false)}
      onDone={() => {
        setSignInOpen(false);
        setError(null);
      }}
    />
  );

  // The dialog shows its own error; suppress the duplicate on the page.
  const screenError = emailConfirmOpen ? null : error;

  // Transparent footer; the button itself is opaque (an old 42% ink scrim let rows show through).

  return (
    <View style={[styles.root, { backgroundColor: c.background }]}>
      <PageBackdrop wash={c.wash} background={c.background} />
      <View style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={["top", "left", "right"]}>
        <View style={styles.topBar}>
          {/* The blue wash behind this bar turns the usual fill white. The page gray is
              the color the day-page back button actually reads as. */}
          <BackButton
            onPress={close}
          />
          <Text style={[styles.topTitle, { color: c.text }]} accessibilityRole="header">
            Settings
          </Text>
          {signedIn ? (
            <GlassIconButton
              onPress={() => {
                haptics.light();
                setSignOutOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Sign out"
              hitSlop={10}
            >
              <LogOut size={HEADER_ICON_SIZE} color={c.red} strokeWidth={2.4} />
            </GlassIconButton>
          ) : (
            <View style={styles.circle} />
          )}
        </View>

        <ScrollCtx.Provider value={scrollCtx}>
          <ClipViewport
            style={[styles.flex, { marginHorizontal: clipInset }]}
          >
            <ScrollView
            ref={scrollRef}
            style={styles.flex}
            onScroll={(e) => {
              const next = e.nativeEvent.contentOffset.y;
              scrollY.current = next;
            }}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scroll}
          >
          <View style={styles.profileHead}>
            <Pressable
              onPress={openPhoto}
              accessibilityRole="button"
              accessibilityLabel="Change profile photo"
              hitSlop={6}
              style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.95 : 1 }] })}
            >
              {photo ? (
                <FoodImage source={{ uri: photo }} size={72} radius={36} />
              ) : (
                <View style={[styles.avatar, { backgroundColor: c.lime, boxShadow: c.shadow }]}>
                  <Text style={[styles.avatarText, { color: c.onLime }]}>{initial}</Text>
                </View>
              )}
              <View style={[styles.avatarBadge, { backgroundColor: c.accent, borderColor: c.background }]}>
                <Camera size={11} color={c.onAccent} strokeWidth={2.4} />
              </View>
            </Pressable>
            <Pressable
              onPress={flip("profile")}
              accessibilityRole="button"
              accessibilityLabel="Edit name"
              style={({ pressed }) => [styles.nameBlock, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
                {full}
              </Text>
              {!!email && (
                <View style={styles.emailLine}>
                  <Text style={[styles.email, { color: c.textSecondary }]} numberOfLines={1}>
                    {email}
                  </Text>
                  {signedIn && user?.emailVerified && !pendingEmail ? (
                    <VerifiedBadge size={16} color={c.green} />
                  ) : null}
                </View>
              )}
              {pendingEmail ? (
                <Text style={[styles.emailPending, { color: c.blue }]} numberOfLines={1}>
                  Pending: {pendingEmail}
                </Text>
              ) : null}
            </Pressable>
          </View>

          <Group label="Account">
            <Row
              icon={<User size={19} color={c.text} />}
              label="Profile"
              open={open === "profile"}
              onPress={flip("profile")}
            >
              <Text style={[styles.miniLabel, { color: c.textTertiary }]}>Name</Text>
              <TextInput
                ref={nameInputRef}
                value={name}
                onChangeText={(v) => {
                  setName(v);
                  setError(null);
                  setNotice(null);
                }}
                onFocus={() => {
                  if (nameInputRef.current) onFieldFocus(nameInputRef.current);
                }}
                placeholder="What should we call you?"
                placeholderTextColor={c.textTertiary}
                autoCapitalize="words"
                maxLength={40}
                accessibilityLabel="Your name"
                style={input}
              />
            </Row>

            {signedIn && (
              <Row
                icon={<KeyRound size={19} color={c.text} />}
                label="Sign-in methods"
                value={methodsSummary}
                onPress={() => {
                  haptics.light();
                  setSignInOpen(true);
                }}
              />
            )}

            {signedIn && hasPassword && (
              <Row
                icon={<Mail size={19} color={c.text} />}
                label="Change email"
                value={pendingEmail ? "Pending" : undefined}
                open={open === "email"}
                onPress={flip("email")}
              >
                {pendingEmail ? (
                  <View>
                    <Text style={[styles.pendingBody, { color: c.textSecondary }]}>
                      Waiting for{" "}
                      <Text style={{ color: c.text, fontWeight: "600" }}>
                        {pendingEmail}
                      </Text>
                      .
                    </Text>
                    <Text style={[styles.pendingMeta, { color: c.textTertiary }]}>
                      {pendingEmailRequestedAt
                        ? `Sent ${requestedAgo(pendingEmailRequestedAt)}. `
                        : ""}
                      Your current address keeps working until you open the link.
                    </Text>
                    <View style={styles.pendingActions}>
                      <Pressable
                        onPress={() => openVerification(pendingEmail)}
                        accessibilityRole="button"
                        accessibilityLabel="Check email verification status"
                        hitSlop={8}
                        style={({ pressed }) => [
                          styles.pendingAction,
                          { opacity: pressed ? 0.55 : 1 },
                        ]}
                      >
                        <RefreshCw size={14} color={c.blue} strokeWidth={2.4} />
                        <Text style={[styles.pendingActionText, { color: c.blue }]}>
                          Check status
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={cancelPendingEmail}
                        accessibilityRole="button"
                        accessibilityLabel="Cancel email change request"
                        hitSlop={8}
                        style={({ pressed }) => [
                          styles.pendingCancel,
                          { opacity: pressed ? 0.55 : 1 },
                        ]}
                      >
                        <Text style={[styles.pendingCancelText, { color: c.textTertiary }]}>
                          Cancel request
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <>
                    <Text style={[styles.miniLabel, { color: c.textTertiary }]}>
                      NEW EMAIL
                    </Text>
                    <TextInput
                      ref={emailInputRef}
                      value={newEmail}
                      onChangeText={(v) => {
                        setNewEmail(v);
                        setError(null);
                      }}
                      onFocus={() => {
                        if (emailInputRef.current) onFieldFocus(emailInputRef.current);
                      }}
                      placeholder="you@example.com"
                      placeholderTextColor={c.textTertiary}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      accessibilityLabel="New email"
                      style={input}
                    />
                    <Text
                      style={[styles.miniLabel, styles.miniLabelGap, { color: c.textTertiary }]}
                    >
                      CURRENT PASSWORD
                    </Text>
                    <PasswordInput
                      ref={pwInputRef}
                      value={password}
                      onChangeText={(v) => {
                        setPassword(v);
                        setError(null);
                      }}
                      onFocus={() => {
                        if (pwInputRef.current) onFieldFocus(pwInputRef.current);
                      }}
                      placeholder="Your Noeur password"
                      placeholderTextColor={c.textTertiary}
                      autoCapitalize="none"
                      accessibilityLabel="Current password"
                      style={input}
                    />
                    <GlassButton
                      onPress={() => {
                        setError(null);
                        setNotice(null);
                        setEmailConfirmOpen(true);
                      }}
                      disabled={busy || !newEmail.trim() || !password}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.nameSave,
                        styles.accountAction,
                        {
                          backgroundColor: c.accent,
                          opacity:
                            busy || !newEmail.trim() || !password ? 0.5 : pressed ? 0.85 : 1,
                        },
                      ]}
                    >
                      <Text style={[styles.primaryText, { color: c.onAccentBlue }]}>
                        Send verification link
                      </Text>
                    </GlassButton>
                  </>
                )}
              </Row>
            )}

            {signedIn && hasPassword && (
              <Row
                icon={<Lock size={19} color={c.text} />}
                label="Change password"
                open={open === "password"}
                onPress={flip("password")}
              >
                <Text style={[styles.miniLabel, { color: c.textTertiary }]}>
                  CURRENT PASSWORD
                </Text>
                <PasswordInput
                  value={currentPassword}
                  onChangeText={(v) => {
                    setCurrentPassword(v);
                    setPwError(null);
                  }}
                  placeholder="Your current password"
                  placeholderTextColor={c.textTertiary}
                  autoCapitalize="none"
                  accessibilityLabel="Current password"
                  style={input}
                />
                <Text
                  style={[styles.miniLabel, styles.miniLabelGap, { color: c.textTertiary }]}
                >
                  NEW PASSWORD
                </Text>
                <PasswordInput
                  value={newPassword}
                  onChangeText={(v) => {
                    setNewPassword(v);
                    setPwError(null);
                  }}
                  placeholder="At least 6 characters"
                  placeholderTextColor={c.textTertiary}
                  autoCapitalize="none"
                  accessibilityLabel="New password"
                  style={input}
                />
                {newPasswordTooShort ? (
                  <Text style={[styles.fieldError, { color: c.red }]} accessibilityRole="alert">
                    Password must be at least 6 characters.
                  </Text>
                ) : null}
                <Text
                  style={[styles.miniLabel, styles.miniLabelGap, { color: c.textTertiary }]}
                >
                  CONFIRM NEW PASSWORD
                </Text>
                <PasswordInput
                  value={confirmPassword}
                  onChangeText={(v) => {
                    setConfirmPassword(v);
                    setPwError(null);
                  }}
                  autoCapitalize="none"
                  accessibilityLabel="Confirm new password"
                  style={input}
                />
                {!!pwError && (
                  <Text style={[styles.fieldError, { color: c.red }]} accessibilityRole="alert">
                    {pwError}
                  </Text>
                )}
                <GlassButton
                  onPress={updatePasswordPress}
                  disabled={
                    pwBusy || !currentPassword || !newPassword || !confirmPassword
                  }
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.nameSave,
                    styles.accountAction,
                    {
                      backgroundColor: c.accent,
                      opacity:
                        pwBusy || !currentPassword || !newPassword || !confirmPassword
                          ? 0.5
                          : pressed
                            ? 0.85
                            : 1,
                    },
                  ]}
                >
                  {pwBusy ? (
                    <Spinner size="md" color={c.onAccentBlue} />
                  ) : (
                    <Text style={[styles.primaryText, { color: c.onAccentBlue }]}>
                      Update password
                    </Text>
                  )}
                </GlassButton>
              </Row>
            )}
          </Group>

          {justVerifiedEmail ? (
            <View style={styles.noteRow}>
              <Text
                style={[styles.noteText, { color: c.green }]}
                accessibilityRole="alert"
              >
                {justVerifiedEmail} is verified.
              </Text>
              <Pressable
                onPress={() => {
                  haptics.light();
                  dismissVerifiedEmail();
                }}
                accessibilityRole="button"
                accessibilityLabel="Dismiss verified message"
                hitSlop={10}
                style={({ pressed }) => [{ opacity: pressed ? 0.55 : 1 }]}
              >
                <X size={14} color={c.greenText} strokeWidth={2.4} />
              </Pressable>
            </View>
          ) : (notice || screenError) ? (
            <Text
              style={[styles.accountNote, { color: screenError ? c.red : c.green }]}
              accessibilityRole={screenError ? "alert" : undefined}
            >
              {screenError ?? notice}
            </Text>
          ) : null}

          <Group label="Food">
            <Row
              icon={<Target size={19} color={c.text} />}
              label="Objective"
              value={objectiveValue}
              open={open === "objective"}
              onPress={flip("objective")}
            >
              <View style={styles.row}>
                {GOALS.map((g) => {
                  const active = goal === g.id;
                  return (
                    <Choice
                      key={g.id}
                      title={g.title}
                      active={active}
                      small
                      style={optionStyle(active)}
                      onPress={touched(() => {
                        setGoal(g.id);
                        retarget();
                      })}
                    />
                  );
                })}
              </View>
              {goal !== "recomp" && (
                <>
                  <Text style={[styles.miniLabel, styles.rowGap, { color: c.textTertiary }]}>Pace</Text>
                  <View style={styles.row}>
                    {PACES.map((p) => {
                      const active = pace === p.id;
                      return (
                        <Choice
                          key={p.id}
                          title={p.title}
                          active={active}
                          small
                          style={optionStyle(active)}
                          onPress={touched(() => {
                            setPace(p.id);
                            retarget();
                          })}
                        />
                      );
                    })}
                  </View>
                </>
              )}
            </Row>

            <Row
              icon={<PersonStanding size={19} color={c.text} />}
              label="Body"
              value={bodyValue}
              open={open === "body"}
              onPress={flip("body")}
            >
              <View style={styles.row}>
                <NumBox
                  label="Age"
                  unit="yrs"
                  value={age}
                  onChange={(v) => {
                    setAge(v);
                    retarget();
                    setError(null);
                  }}
                />
                <NumBox
                  label="Height"
                  unit="cm"
                  value={height}
                  onChange={(v) => {
                    setHeight(v);
                    retarget();
                    setError(null);
                  }}
                />
                <NumBox
                  label="Weight"
                  unit="kg"
                  value={weight}
                  onChange={(v) => {
                    setWeight(v);
                    retarget();
                    setError(null);
                  }}
                  decimal
                />
              </View>
              <Text style={[styles.miniLabel, styles.rowGap, { color: c.textTertiary }]}>Gender</Text>
              <View style={styles.row}>
                {SEXES.map((s) => {
                  const active = sex === s.id;
                  return (
                    <Choice
                      key={s.id}
                      title={s.title}
                      active={active}
                      small
                      style={optionStyle(active)}
                      onPress={touched(() => {
                        setSex(s.id);
                        retarget();
                      })}
                    />
                  );
                })}
              </View>
              <Text style={[styles.miniLabel, styles.rowGap, { color: c.textTertiary }]}>Activity</Text>
              <View style={styles.wrapRow}>
                {ACTIVITIES.map((a) => {
                  const active = activity === a.id;
                  return (
                    <Choice
                      key={a.id}
                      title={a.title}
                      active={active}
                      grow={false}
                      small
                      style={optionStyle(active)}
                      onPress={touched(() => {
                        setActivity(a.id);
                        retarget();
                      })}
                    />
                  );
                })}
              </View>
            </Row>

            <Row
              icon={<Utensils size={19} color={c.text} />}
              label="Nutrition"
              value={`${dietTitle} · ${cuisineTitle}`}
              open={open === "nutrition"}
              onPress={flip("nutrition")}
            >
              <Text style={[styles.miniLabel, { color: c.textTertiary }]}>Diet</Text>
              <View style={styles.row}>
                {DIETS.map((d) => {
                  const active = diet === d.id;
                  return (
                    <Choice
                      key={d.id}
                      title={d.title}
                      active={active}
                      small
                      style={optionStyle(active)}
                      onPress={touched(() => setDiet(d.id))}
                    />
                  );
                })}
              </View>
              <Text style={[styles.miniLabel, styles.rowGap, { color: c.textTertiary }]}>Cuisine</Text>
              <View style={styles.row}>
                {CUISINES.map((x) => {
                  const active = cuisine === x.id;
                  return (
                    <Choice
                      key={x.id}
                      title={x.title}
                      active={active}
                      small
                      style={optionStyle(active)}
                      onPress={touched(() => setCuisine(x.id))}
                    />
                  );
                })}
              </View>
            </Row>

            <Row
              icon={<Droplets size={19} color={c.text} />}
              label="Water goal"
              value={`${litresShort(waterGoalMl)}${glassMl ? `, ${glassShort(glassMl)} a glass` : ""}`}
              open={open === "water"}
              onPress={flip("water")}
            >
              <View style={[styles.row, styles.waterRow]}>
                <NumBox
                  label="Water goal"
                  unit="ml"
                  value={waterText}
                  style={styles.waterNum}
                  onChange={(v) => {
                    setWaterText(sanitizeDecimal(v, 5));
                    setError(null);
                  }}
                />
                <NumBox
                  label="Usual glass"
                  unit="ml"
                  value={glassText}
                  style={styles.waterNum}
                  onChange={(v) => {
                    setGlassText(sanitizeDecimal(v, 5));
                    setError(null);
                  }}
                />
              </View>
            </Row>
          </Group>

          <Group label="Daily rhythm">
            <Row
              icon={<Moon size={19} color={c.text} />}
              label="Sleep goal"
              value={formatSleepGoal(sleepGoal)}
              plain
              onPress={() => {
                haptics.select();
                setSleepWheel(true);
              }}
            />
            {sleepWheel && (
              <TimeWheelSheet
                title="Sleep goal"
                value={sleepGoalToClock(sleepGoal)}
                hours={SLEEP_GOAL_HOUR_OPTIONS}
                minutes={SLEEP_GOAL_MINUTE_OPTIONS}
                surface={c.sheet}
                ink={c.text}
                fade={c.sheet}
                accent={c.accent}
                onAccent={c.onAccentBlue}
                textFont="SchibstedGrotesk_600SemiBold"
                onPick={(next) => {
                  setError(null);
                  setSleepGoal(clockToSleepGoal(next));
                }}
                onClose={() => setSleepWheel(false)}
              />
            )}
            <Row
              icon={<Footprints size={19} color={c.text} />}
              label="Step goal"
              value={stepsGoal != null ? formatSteps(stepsGoal) : "Off"}
              plain
              onPress={() => {
                haptics.select();
                setStepsWheel(true);
              }}
            />
            {stepsWheel && (
              <StepGoalSheet
                value={stepsGoal}
                onPick={(goal) => {
                  setStepsText(goal == null ? "" : String(goal));
                  setError(null);
                }}
                onClose={() => setStepsWheel(false)}
              />
            )}
            <Row
              icon={<Bell size={19} color={c.text} />}
              label="Meal reminders"
              value={anyMealReminder ? "On" : "Off"}
              open={open === "reminders"}
              onPress={flip("reminders")}
            >
              <Text style={[styles.hint, { color: c.textSecondary }]}>
                A ping at each meal you tick. Tap a time to move it, and Home follows the same schedule.
              </Text>
              <View style={styles.reminderList}>
                {(Object.keys(REMINDER_DETAILS) as ReminderSlot[]).map((slot) => {
                  const detail = REMINDER_DETAILS[slot];
                  const active = reminders[slot];
                  const value = mealTimes[detail.meal] || detail.fallback;
                  return (
                    <View key={slot} style={[styles.reminderItem, { borderBottomColor: rule }]}>
                      <Pressable
                        onPress={touched(() => setReminders((current) => toggleReminder(current, slot)))}
                        accessibilityRole="switch"
                        accessibilityState={{ checked: active }}
                        accessibilityLabel={`Turn the ${detail.title.toLowerCase()} reminder ${active ? "off" : "on"}`}
                        style={styles.reminderToggle}
                      >
                        <Toggle
                          value={active}
                          onChange={touched(() => setReminders((current) => toggleReminder(current, slot)))}
                          accessibilityLabel={`Turn the ${detail.title.toLowerCase()} reminder ${active ? "off" : "on"}`}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.reminderTitle, { color: c.text }]}>{detail.title}</Text>
                          <Text style={[styles.reminderDetail, { color: c.textSecondary }]}>{detail.detail}</Text>
                        </View>
                      </Pressable>
                      <Pressable
                        onPress={() => openMealClock.current(slot)}
                        accessibilityRole="button"
                        accessibilityLabel={`Change the ${detail.title.toLowerCase()} time, currently ${displayTime(value)}`}
                        style={({ pressed }) => [
                          styles.reminderTimeChip,
                          { opacity: pressed ? 0.6 : 1, borderColor: active ? c.text : c.textTertiary },
                        ]}
                      >
                        <Text style={[styles.reminderTime, { color: active ? c.text : c.textTertiary }]}>
                          {displayTime(value)}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
              <Pressable
                onPress={touched(() => setReminders((current) => setEveryReminder(current, !anyMealReminder)))}
                accessibilityRole="switch"
                accessibilityState={{ checked: anyMealReminder }}
                style={({ pressed }) => [
                  styles.reminderOff,
                  {
                    backgroundColor: anyMealReminder ? c.danger : c.green,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}
              >
                <Bell size={15} color={anyMealReminder ? c.onDanger : c.onAccent} />
                <Text style={[styles.reminderOffText, { color: anyMealReminder ? c.onDanger : c.onAccent }]}>
                  {anyMealReminder ? "Turn all reminders off" : "Turn all reminders on"}
                </Text>
              </Pressable>
              {mealTimeIssue ? (
                <Text style={[styles.mealTimeIssue, { color: c.red }]}>{mealTimeIssue}</Text>
              ) : null}
            </Row>
          </Group>
          {open === "reminders" && (
            <MealTimeClock
              openRef={openMealClock}
              mealTimes={mealTimes}
              onPick={(slot, next) => {
                setError(null);
                setMealTimes((current) => ({ ...current, [REMINDER_DETAILS[slot].meal]: next }));
              }}
            />
          )}

          <Animated.View entering={FadeInDown.duration(320)} style={styles.targetsWrap}>
            <LinearGradient
              colors={[c.targetFrom, c.targetTo]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.targets}
            >
              <GlassFace radius={30} />
              <View style={styles.targetsTop}>
                <Text style={{ fontSize: c.glass ? 17 : 12, fontWeight: "600", color: c.glass ? c.text : "#FFFFFF" }}>Daily target</Text>
                <GlassButton
                  onPress={() => {
                    haptics.select();
                    setError(null);
                    setCustom(custom ? null : toCustom(targets.calories, targets.protein, targets.carbs, targets.fat));
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={custom ? "Use suggested target" : "Edit daily target"}
                  hitSlop={8}
                  style={({ pressed }) => [
                    styles.targetsBtn,
                    {
                      backgroundColor: c.glass ? c.accent : "#FFFFFF",
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text
                    key={custom ? "suggested" : "edit"}
                    style={[styles.targetsBtnText, { color: c.glass ? c.onAccentBlue : c.mode === "light" ? c.lime : c.onAccent }]}
                  >
                    {custom ? "Use suggested" : "Edit"}
                  </Text>
                </GlassButton>
              </View>
              <Text style={[styles.targetsBig, { color: c.glass ? c.text : "#FFFFFF" }]} digits>
                {Math.round(shown.calories || 0).toLocaleString()}
                <Text style={[styles.targetsUnit, { color: c.glass ? c.textSecondary : "rgba(255,255,255,0.72)" }]}> kcal</Text>
              </Text>
              <View style={styles.macroCols}>
                {[
                  ["Protein", shown.protein],
                  ["Carbs", shown.carbs],
                  ["Fat", shown.fat],
                ].map(([k, v], i) => (
                  <React.Fragment key={k as string}>
                    {i > 0 && (
                      <View style={[styles.macroDivider, { backgroundColor: c.glass ? c.separator : "rgba(255,255,255,0.20)" }]} />
                    )}
                    <View style={styles.macroCol}>
                      <Text style={[styles.macroColLabel, { color: c.glass ? c.textSecondary : "rgba(255,255,255,0.72)" }]}>{k}</Text>
                      <Text style={[styles.macroColVal, { color: c.glass ? c.text : "#FFFFFF" }]}>{Math.round((v as number) || 0)} g</Text>
                    </View>
                  </React.Fragment>
                ))}
              </View>
              {!custom && !targets.estimated && (
                <Text style={[styles.targetsNote, { color: c.glass ? c.textSecondary : "rgba(255,255,255,0.72)" }]}>Add your body details for a personal estimate.</Text>
              )}
              {custom && (
                <Animated.View entering={FadeInDown.duration(260)} style={[styles.targetsFields, { borderTopColor: c.separator }]}>
                  <View style={styles.row}>
                    <NumBox onCard label="Calories" unit="kcal" value={custom.calories} onChange={(v) => { setCustom({ ...custom, calories: v }); setError(null); }} />
                    <NumBox onCard label="Protein" unit="g" value={custom.protein} onChange={(v) => { setCustom({ ...custom, protein: v }); setError(null); }} />
                  </View>
                  <View style={[styles.row, styles.rowGap]}>
                    <NumBox onCard label="Carbs" unit="g" value={custom.carbs} onChange={(v) => { setCustom({ ...custom, carbs: v }); setError(null); }} />
                    <NumBox onCard label="Fat" unit="g" value={custom.fat} onChange={(v) => { setCustom({ ...custom, fat: v }); setError(null); }} />
                  </View>
                </Animated.View>
              )}
            </LinearGradient>
          </Animated.View>

          <Group label="App">
            <Row
              icon={<Palette size={19} color={c.text} />}
              label="Appearance"
              value={themeTitle}
              valueAccessory={<ThemeDot id={themeDraft} size={14} />}
              hideValue
              open={open === "appearance"}
              onPress={flip("appearance")}
            >
              <ThemeCards
                value={themeDraft}
                onSelect={(id) => {
                  haptics.select();
                  previewTheme(id);
                }}
                glass={glassDraft}
                onGlassSelect={(enabled) => {
                  haptics.select();
                  setGlassDraft(enabled);
                  setPreview(themeDraft, enabled);
                }}
              />
            </Row>
            {appIcon.supported ? (
              <Row
                icon={<LayoutGrid size={19} color={c.text} strokeWidth={2} />}
                label="App icon"
                value={appIcon.currentOption.title}
                valueAccessory={
                  <Image
                    source={appIcon.currentOption.preview}
                    style={[styles.appIconChip, { borderColor: c.separator }]}
                    contentFit="cover"
                    accessible={false}
                  />
                }
                hideValue
                open={open === "appIcon"}
                onPress={flip("appIcon")}
              >
                <AppIconCards
                  value={appIcon.current}
                  pending={appIcon.pending}
                  onSelect={(id) => {
                    haptics.select();
                    void appIcon.choose(id);
                  }}
                />
              </Row>
            ) : null}
            <ToggleRow
              icon={<Vibrate size={19} color={c.text} strokeWidth={2} />}
              label="Haptic feedback"
              value={hapticsOn}
              onChange={(next) => {
                setHapticsOn(next);
                // Haptics are silent when off, so only confirm when enabling.
                if (next) systemHaptics.select();
              }}
            />
          </Group>

          <Group label="Feedback & Support">
            <AboutRow
              icon={<MessageCircle size={19} color={c.text} strokeWidth={2} />}
              label="Send feedback"
              chevron
              onPress={() => {
                haptics.light();
                openFeedback();
              }}
            />
            <AboutRow
              icon={<CircleHelp size={19} color={c.text} strokeWidth={2} />}
              label="Contact support"
              chevron
              onPress={() => {
                haptics.light();
                router.push("/support");
              }}
            />
            {isAdminEmail(user?.email) ? (
              <AboutRow
                icon={<ChartNoAxesColumn size={19} color={c.text} strokeWidth={2} />}
                label="FAQ votes"
                chevron
                onPress={() => {
                  haptics.light();
                  router.push("/admin-votes");
                }}
              />
            ) : null}
          </Group>

          <Group label="About">
            <AboutRow
              icon={<Info size={19} color={c.text} strokeWidth={2} />}
              label="Version"
              value={appVersion}
            />
            {showWhatsNew ? (
              <AboutRow
                icon={<Sparkles size={19} color={c.text} strokeWidth={2} />}
                label="What’s new"
                value={WHATS_NEW.date || "Notes"}
                chevron
                onPress={() => {
                  haptics.light();
                  setUpdateNote(null);
                  openLocalNotes();
                }}
              />
            ) : null}
            <ToggleRow
              icon={<Download size={19} color={c.text} strokeWidth={2} />}
              label="Check automatically"
              value={autoCheckEnabled}
              onChange={(next) => {
                haptics.light();
                setUpdateNote(null);
                setAutoCheckEnabled(next);
              }}
            />
            <AboutRow
              icon={<RefreshCw size={19} color={c.text} strokeWidth={2} />}
              label="Check for updates"
              value={updateValue}
              chevron
              onPress={checkForUpdates}
            />
          </Group>

          {updateNote ? (
            <Text
              ref={updateNoteRef}
              style={[
                styles.accountNote,
                { color: updateNote.bad ? c.red : c.textSecondary },
              ]}
              accessibilityRole={updateNote.bad ? "alert" : undefined}
            >
              {updateNote.text}
            </Text>
          ) : null}

          {signedIn && (
            <RingedCard
              radius={30}
              color="transparent"
              style={[styles.groupCard, { backgroundColor: c.surface, borderColor: c.hairline, borderWidth: StyleSheet.hairlineWidth }]}
              containerStyle={styles.dangerZone}
            >
              <GlassFace radius={30} />
              <Row
                icon={<Trash2 size={19} color={c.red} />}
                label="Delete account"
                danger
                open={open === "delete"}
                onPress={flip("delete")}
              >
                <Text style={[styles.hint, { color: c.textSecondary }]}>
                  This erases all your data and can’t be undone.
                  {hasPassword ? " You’ll confirm with your password." : " You may need to sign in again."}
                </Text>
                <GlassButton tone="clear"
                  onPress={() => {
                    haptics.light();
                    setError(null);
                    setNotice(null);
                    setDeleteError(null);
                    setPassword("");
                    setDeleteOpen(true);
                  }}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Delete account"
                  style={({ pressed }) => [
                    styles.nameSave,
                    { backgroundColor: c.backgroundElement, opacity: busy ? 0.5 : pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={[styles.primaryText, { color: c.red }]}>Delete everything</Text>
                </GlassButton>
              </Row>
            </RingedCard>
          )}

          <Animated.View style={saveSpacerStyle} />
            </ScrollView>
          </ClipViewport>
        </ScrollCtx.Provider>
      </SafeAreaView>
      <Animated.View
        pointerEvents={dirty ? "box-none" : "none"}
        style={[styles.saveDock, saveDockStyle]}
        accessibilityElementsHidden={!dirty}
        importantForAccessibility={dirty ? "auto" : "no-hide-descendants"}
      >
        <View
          style={[
            styles.saveDockBar,
            { paddingBottom: Math.max(insets.bottom, 12) + 8 },
          ]}
        >
          <View style={styles.saveDockInner}>
            <GlassButton
              onPress={save}
              disabled={saving || !dirty}
              accessibilityRole="button"
              accessibilityLabel="Save settings"
              accessibilityState={{ disabled: saving || !dirty }}
              style={[
                styles.save,
                // Keep the accent solid while pressed and saving; a translucent fill would
                // let the page show through.
                { backgroundColor: c.accent },
              ]}
            >
              {saving ? (
                <Spinner size="md" color={c.onAccentBlue} />
              ) : (
                <Text style={[styles.saveText, { color: c.onAccentBlue }]}>Save changes</Text>
              )}
            </GlassButton>
          </View>
        </View>
      </Animated.View>
      </View>
      {signInSheet}
      {accountDialogs}
      {verificationCard}
    </View>
  );
}

/** The page behind Settings: one wash for the active theme, repainted with it. */
function PageBackdrop({
  wash,
  background,
}: {
  wash: string;
  background: string;
}) {
  const { colors } = useAppTheme();
  if (!colors.glass && colors.mode === "light") return null;
  const glass = colors.glass;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={glass ? [colors.heroFrom, colors.heroTo, colors.heroTo] : [wash, background, background]}
        locations={cGlassStops(glass)}
        style={StyleSheet.absoluteFill}
      />
      {glass && <TopGlow />}
    </View>
  );
}

const cGlassStops = (glass: boolean) => glass ? ([0, 1, 1] as const) : ([0, 0.45, 1] as const);

/** Hairline between settings rows. */
function cardRule(mode: "light" | "dark", separator: string): string {
  return mode === "light" ? "rgba(30, 32, 48, 0.08)" : separator;
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  const { colors: c } = useAppTheme();
  /** Inset hairline between grouped rows. */
  const rule = c.mode === "light" ? "rgba(30, 32, 48, 0.08)" : "rgba(255, 255, 255, 0.08)";
  return (
    <View style={styles.group}>
      <Text style={[styles.groupLabel, { color: c.textSecondary }]}>{label}</Text>
      <RingedCard
        radius={c.glass ? 30 : 24}
        color={c.glass ? "transparent" : c.separator}
        style={[styles.groupCard, { backgroundColor: c.surface, borderRadius: c.glass ? 30 : 24, boxShadow: c.glass ? undefined : c.shadow }]}
      >
        <GlassFace radius={30} />
        {React.Children.toArray(children).map((child, i) => (
          <View key={i}>
            {i > 0 ? <View style={[styles.groupDivider, { backgroundColor: rule }]} /> : null}
            {child}
          </View>
        ))}
      </RingedCard>
    </View>
  );
}

function SettingsRowIcon({ children }: { children: React.ReactNode }) {
  const { colors: c } = useAppTheme();
  if (!c.glass) {
    return <View style={[styles.rowIconCircle, { backgroundColor: c.backgroundElement }]}>{children}</View>;
  }

  const dark = c.mode === "dark";
  return (
    <LinearGradient
      colors={dark
        ? ["rgba(255,255,255,0.16)", "rgba(255,255,255,0.075)", "rgba(255,255,255,0.045)"]
        : ["rgba(255,255,255,0.86)", "rgba(225,232,244,0.48)", "rgba(187,199,219,0.32)"]}
      locations={[0, 0.44, 1]}
      style={[styles.rowIconCircle, {
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: dark ? "rgba(255,255,255,0.07)" : "rgba(56,74,100,0.09)",
        borderTopColor: dark ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.95)",
      }]}
    >
      {children}
    </LinearGradient>
  );
}

/** A direct-action row, unlike `Row` which unfolds into a body. */
function AboutRow({
  icon,
  label,
  value,
  chevron,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string;
  chevron?: boolean;
  onPress?: () => void;
}) {
  const { colors: c } = useAppTheme();
  const content = (
    <>
      <SettingsRowIcon>{icon}</SettingsRowIcon>
      <Text style={[styles.rowLabel, { color: c.text }]}>{label}</Text>
      {value ? (
        <Text style={[styles.rowValue, { color: c.textSecondary }]}>{value}</Text>
      ) : null}
      {chevron ? (
        <ChevronRight size={16} color={c.textSecondary} strokeWidth={1.8} />
      ) : null}
    </>
  );

  if (!onPress) {
    return <View style={styles.rowHead}>{content}</View>;
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      style={({ pressed }) => [
        styles.rowHead,
        { opacity: pressed ? 0.6 : 1 },
      ]}
    >
      {content}
    </Pressable>
  );
}

/** A settings row whose whole line is the tap target; the switch is the state. */
function ToggleRow({
  icon,
  label,
  value,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  const { colors: c } = useAppTheme();
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.rowHead,
        { opacity: pressed ? 0.6 : 1 },
      ]}
    >
      <SettingsRowIcon>{icon}</SettingsRowIcon>
      <Text style={[styles.rowLabel, { color: c.text }]}>{label}</Text>
      <View
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
      >
        <Toggle value={value} onChange={onChange} />
      </View>
    </Pressable>
  );
}

/** Page travel uses the same ease-out quad as the fold. */
function foldEase(t: number) {
  return 1 - (1 - t) ** 2;
}

/**
 * Measure how far the page must travel to show an opened fold. The probe reports the body's
 * final height; the travel is returned rather than applied because the scroll view clamps to
 * the current content height while the fold is still growing.
 */
function measureFoldTravel(
  bodyRef: React.RefObject<View | null>,
  ctx: {
    scrollRef: React.RefObject<ScrollView | null>;
    scrollY: React.RefObject<number>;
    bottomInset: number;
  },
  height: number,
  onTravel: (startY: number, delta: number) => void,
) {
  // RN's ScrollView ref types omit measure(), though the native view has it — the same
  // native method the body's View ref uses.
  const viewport = ctx.scrollRef.current as unknown as Measurable | null;
  viewport?.measure((_sx, _sy, _sw, viewportH, _spx, viewportY) => {
    bodyRef.current?.measure((_bx, _by, _bw, bh, _bpx, bodyY) => {
      const ownHeight = height > 0 ? height : bh;
      const visibleTop = viewportY;
      // The dock (when up) covers the foot of the window; the body must clear it as well
      // as the screen edge or its last control opens beneath Save.
      const visibleBottom =
        Math.min(viewportY + viewportH, Dimensions.get("window").height) - ctx.bottomInset;
      // A row is normally tapped while its header is already on screen. A deep link can
      // open one that isn't, so recover that case first.
      const headerTop = bodyY - 56; // styles.rowHead
      let delta = 0;
      if (headerTop < visibleTop + 8) {
        delta = headerTop - visibleTop - 8;
      } else {
        const overflow = bodyY + ownHeight + 16 - visibleBottom;
        if (overflow > 0) delta = overflow;
      }
      if (Math.abs(delta) > 1) onTravel(ctx.scrollY.current, delta);
    });
  });
}

/**
 * Shared open/close fold for settings rows, Delete account included. The page scrolls just
 * enough to bring an opened body into view; with Save docked, the travel also clears the footer.
 */
function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  const clipRef = useRef<View>(null);
  const bodyRef = useRef<View>(null);
  const scrollCtx = useContext(ScrollCtx);
  // Starts closed even when mounted open, so the first ease waits for a real height.
  const progress = useSharedValue(0);
  // 0 on close, holding the body opaque while the clip shrinks.
  const openSv = useSharedValue(0);
  const [report, setReport] = useState(0);
  // Mirrors `report` for the scroll effect, which must not re-fire when the
  // body reports a later pass. Written only from layout callbacks, never render.
  const reportRef = useRef(0);
  // Trust a shrink only after the fold settles: a half-laid-out pass during the opening
  // animation can report a shorter body and leave empty space.
  const settledRef = useRef(false);

  const FOLD_OPEN_MS = 420;
  const FOLD_CLOSE_MS = 400;
  useEffect(() => {
    openSv.value = open ? 1 : 0;
    // No height yet: stay shut so the open does not grow from the padding sliver.
    if (open && report <= 0) return;
    progress.value = withTiming(open ? 1 : 0, {
      duration: open ? FOLD_OPEN_MS : FOLD_CLOSE_MS,
      easing: open ? Easing.out(Easing.quad) : Easing.inOut(Easing.cubic),
    });
  }, [open, report, progress, openSv]);

  // Ignore the closed clip's padding sliver and any layout equal to the revealed height.
  const commitHeight = useCallback(
    (bh: number, source: "probe" | "live") => {
      if (bh <= 1) return;
      // The in-clip body is not laid out while shut; only the probe height is real then.
      if (source === "live" && progress.value < 0.04) return;
      // A live pass while opening is the growing clip, and taking it pauses the fold halfway.
      if (source === "live" && open && !settledRef.current) return;
      // Closing keeps the measured height and ignores the shrinking clip.
      if (!open && progress.value > 0.02) return;
      const known = reportRef.current;
      if (bh < 36 && known > 48) return;
      const revealed = known * progress.value;
      if (
        known > 0 &&
        progress.value > 0.05 &&
        progress.value < 0.985 &&
        Math.abs(bh - revealed) < 8
      ) {
        return;
      }
      if (known > 0 && Math.abs(bh - known) <= 1) return;
      reportRef.current = bh;
      setReport((prev) => (Math.abs(prev - bh) <= 1 ? prev : bh));
    },
    [open, progress],
  );

  useEffect(() => {
    settledRef.current = false;
    if (!open) return;
    const id = setTimeout(() => {
      settledRef.current = true;
      bodyRef.current?.measure((_x, _y, _w, bh) => {
        commitHeight(bh, "live");
      });
    }, 500);
    return () => clearTimeout(id);
  }, [open, commitHeight]);

  /**
   * Bring an opening panel fully into view, docked Save included. Travel is measured before the
   * first frame and driven with the fold's curve, since one animated scrollTo would clamp at the
   * pre-open content height.
   */
  const scrolledOpenRef = useRef(false);
  // The context object is rebuilt on every render; the frame loop below must still read
  // the live one when it runs.
  const scrollCtxRef = useRef(scrollCtx);
  useEffect(() => {
    scrollCtxRef.current = scrollCtx;
  });
  // The loop lives in a ref, not the effect's cleanup: this effect re-runs whenever a
  // render hands it a new context object, and a cleanup must not cancel the travel.
  const scrollAnimRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (scrollAnimRef.current !== null) cancelAnimationFrame(scrollAnimRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!open) {
      scrolledOpenRef.current = false;
      if (scrollAnimRef.current !== null) {
        cancelAnimationFrame(scrollAnimRef.current);
        scrollAnimRef.current = null;
      }
      return;
    }
    if (!scrollCtx || scrolledOpenRef.current) return;
    if (reportRef.current <= 0 && report <= 0) return;
    const frame = requestAnimationFrame(() => {
      // A render between scheduling and this frame cancels and re-schedules the effect;
      // the guard is set here, where the scroll really starts, so that never loses it.
      if (scrolledOpenRef.current) return;
      scrolledOpenRef.current = true;
      const ctx = scrollCtxRef.current ?? scrollCtx;
      measureFoldTravel(clipRef, ctx, reportRef.current, (startY, delta) => {
        if (scrollAnimRef.current !== null) cancelAnimationFrame(scrollAnimRef.current);
        const started = Date.now();
        // Runs slightly past the fold so the last frames finish after the content grows.
        const duration = FOLD_OPEN_MS + 80;
        const tick = () => {
          const t = Math.min(1, (Date.now() - started) / duration);
          scrollCtxRef.current?.scrollRef.current?.scrollTo({
            y: startY + delta * foldEase(t),
            animated: false,
          });
          if (t < 1) {
            scrollAnimRef.current = requestAnimationFrame(tick);
          } else {
            scrollAnimRef.current = null;
          }
        };
        tick();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, report, scrollCtx]);

  const clipStyle = useAnimatedStyle(() => ({
    height: report * progress.value,
    // Close stays fully opaque, and open fades in across the first part of the growth.
    opacity: openSv.value ? interpolate(progress.value, [0, 0.35, 1], [0, 1, 1]) : 1,
  }));

  return (
    <>
      {report === 0 && (
        // Natural-size twin of the body, invisible and out of flow. Android will not lay out a
        // clipped body's children while the fold is shut, so this is the only source of the true
        // height before the first open; it unmounts after reporting.
        <View
          style={[styles.rowBody, styles.rowProbe]}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onLayout={(e) => commitHeight(e.nativeEvent.layout.height, "probe")}
        >
          {children}
        </View>
      )}
      <Animated.View
        ref={clipRef}
        style={[styles.rowClip, clipStyle]}
        pointerEvents={open ? "auto" : "none"}
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      >
        {/* An animated height here lays the rows out at 0 and stacks them under the action. */}
        <View
          ref={bodyRef}
          collapsable={false}
          style={[styles.rowBody, styles.rowFill]}
          onLayout={(e) => commitHeight(e.nativeEvent.layout.height, "live")}
        >
          {children}
        </View>
      </Animated.View>
    </>
  );
}

function Row({
  icon,
  label,
  value,
  valueAccessory,
  hideValue,
  open,
  plain,
  danger,
  onPress,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string;
  /** A small mark before the value, like the theme sphere beside Appearance. */
  valueAccessory?: React.ReactNode;
  /** Keep `value` for the spoken label but show only the mark on screen. */
  hideValue?: boolean;
  open?: boolean;
  plain?: boolean;
  danger?: boolean;
  onPress: () => void;
  children?: React.ReactNode;
}) {
  const { colors: c } = useAppTheme();
  const expandable = children !== undefined;
  // Closed rows keep their body unmounted, so the first Settings paint is only the heads.
  const [held, setHeld] = useState(!!open);
  if (open && !held) setHeld(true);

  return (
    <View>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={value ? `${label}, ${value}` : label}
        accessibilityState={expandable ? { expanded: !!open } : undefined}
        style={({ pressed }) => [styles.rowHead, { opacity: pressed ? 0.6 : 1 }]}
      >
        <SettingsRowIcon>{icon}</SettingsRowIcon>
        <Text style={[styles.rowLabel, { color: danger ? c.red : c.text }]}>{label}</Text>
        {!!value && (
          <View style={styles.rowValueWrap}>
            {valueAccessory}
            {hideValue ? null : (
              <Text style={[styles.rowValue, { color: c.textSecondary }]}>
                {value}
              </Text>
            )}
          </View>
        )}
        {!plain && <Chevron open={expandable && !!open} color={c.textSecondary} />}
      </Pressable>
      {expandable && held ? <Fold open={!!open}>{children}</Fold> : null}
    </View>
  );
}

function Chevron({ open, color }: { open: boolean; color: string }) {
  const p = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    p.value = withTiming(open ? 1 : 0, {
      duration: 280,
      easing: Easing.inOut(Easing.cubic),
    });
  }, [open, p]);
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${p.value * 90}deg` }],
  }));
  return (
    <Animated.View style={style}>
      <ChevronRight size={17} color={color} strokeWidth={1.8} />
    </Animated.View>
  );
}

function Choice({
  title,
  active,
  onPress,
  style,
  grow = true,
  small,
}: {
  title: string;
  active: boolean;
  onPress: () => void;
  style: { backgroundColor: string; borderColor: string };
  grow?: boolean;
  small?: boolean;
}) {
  const { colors: c } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [
        styles.pillChoice,
        small && styles.pillChoiceSmall,
        grow && styles.pillGrow,
        style,
        { transform: [{ scale: pressed ? 0.97 : 1 }] },
      ]}
    >
      {active && c.glass ? <GlassFace kind="ink" radius={small ? 20 : 23} /> : null}
      <Text
        numberOfLines={1}
        style={[small ? styles.pillSmall : styles.pillText, { color: active ? c.onAccent : c.text }]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

function NumBox({
  label,
  unit,
  value,
  onChange,
  decimal,
  onCard,
  style,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  decimal?: boolean;
  /** Inside the target card the field takes the deeper tint. */
  onCard?: boolean;
  /** Room for the caller to shape the box, like capping the water pair's length. */
  style?: StyleProp<ViewStyle>;
}) {
  const { colors: c } = useAppTheme();
  const scrollCtx = useContext(ScrollCtx);
  const boxRef = useRef<View>(null);
  return (
    <View ref={boxRef} style={[styles.numBox, style]}>
      <Text style={[styles.numLabel, { color: c.textSecondary }]}>{label}</Text>
      <View
        style={[
          styles.numInputWrap,
          { backgroundColor: onCard ? c.backgroundSelected : c.fieldFill, borderColor: "transparent" },
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChange}
          onFocus={() => {
            if (boxRef.current) scrollCtx?.onFieldFocus(boxRef.current);
          }}
          keyboardType={decimal ? "decimal-pad" : "number-pad"}
          maxLength={5}
          accessibilityLabel={`${label} in ${unit}`}
          placeholder="–"
          placeholderTextColor={c.textTertiary}
          selectionColor={c.blue}
          style={[styles.numInput, { color: c.text }]}
        />
        <Text style={[styles.numUnit, { color: c.textTertiary }]}>{unit}</Text>
      </View>
    </View>
  );
}

/** Profile-photo dialog: picking and removing preview locally; Save commits, X discards. */
function AvatarDialog({
  open,
  photo,
  initial,
  onClose,
  onApply,
}: {
  open: boolean;
  photo: string | null;
  initial: string;
  onClose: () => void;
  onApply: (photoURL: string | null) => void;
}) {
  useBackClose(onClose, open);
  const { colors: c } = useAppTheme();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // undefined = untouched, null = remove on save, string = new photo on save.
  const [pending, setPending] = useState<string | null | undefined>(undefined);
  /** Picked photo open in the in-app editor; the native picker crop cannot be relabelled. */
  const [editing, setEditing] = useState<string | null>(null);

  const preview = pending !== undefined ? pending : photo;
  const dirty = pending !== undefined;
  const motion = useDialogMotion(open, () => {
    setPending(undefined);
    setErr(null);
    setEditing(null);
    setBusy(false);
  });

  const choose = async () => {
    setErr(null);
    setBusy(true);
    try {
      if (!photoPickerAvailable()) throw new Error("Photo upload isn’t available in this version. Update the app and try again.");
      const Picker = await loadImagePicker();
      if (!Picker) throw new Error("Photo upload isn’t available in this version. Update the app and try again.");
      const perm = await Picker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) throw new Error("Photo access is off. Allow it in your device settings and try again.");
      const res = await Picker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.9,
      });
      if (res.canceled || !res.assets?.[0]) return;
      // The app's own editor crops and saves the avatar; image-picker's native cropper labels its
      // confirm action "Crop", which this dialog cannot rename.
      setEditing(res.assets[0].uri);
    } catch (e) {
      setErr(friendlyErrorMessage(e, "Couldn’t update your photo. Try again."));
    } finally {
      setBusy(false);
    }
  };

  /** Takes the square crop from the in-app editor and stages it for Save changes. */
  const applyEdit = async (photo: EditedPhoto) => {
    setEditing(null);
    setBusy(true);
    setErr(null);
    try {
      setPending(await shrinkAvatar(photo.uri));
      haptics.light();
    } catch (e) {
      setErr(friendlyErrorMessage(e, "Couldn’t update your photo. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    haptics.success();
    if (dirty) onApply(pending as string | null);
    onClose();
  };

  usePortal(
    motion.mounted ? (
    <View style={styles.dialogOverlay} pointerEvents={open ? "auto" : "none"} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, motion.scrimStyle]}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]}
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={onClose}
        />
      </Animated.View>
      <Animated.View
        style={[styles.dialogCard, { backgroundColor: c.surfaceElevated, borderColor: c.separator, boxShadow: c.shadow }, motion.cardStyle]}
      >
        <View style={styles.dialogHead}>
          <Text style={[styles.dialogTitle, { color: c.text }]}>Profile photo</Text>
          <CloseButton onPress={onClose} label="Close profile photo dialog" />
        </View>

        <Pressable
          onPress={choose}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Choose photo"
          style={({ pressed }) => [styles.dialogAvatarWrap, { opacity: pressed ? 0.85 : 1 }]}
        >
          {preview ? (
            <FoodImage source={{ uri: preview }} size={104} radius={52} />
          ) : (
            <View style={[styles.dialogAvatar, { backgroundColor: c.lime }]}>
              <Text style={[styles.dialogAvatarText, { color: c.onLime }]}>{initial}</Text>
            </View>
          )}
          <View
            style={[
              styles.dialogBadge,
              { backgroundColor: c.accent, borderColor: c.surfaceElevated },
            ]}
          >
            <Camera size={15} color={c.onAccent} strokeWidth={2.2} />
          </View>
          {busy && (
            <View style={[styles.dialogBusy, { backgroundColor: c.surfaceElevated + "CC" }]}>
              <ActivityIndicator color={c.blue} />
            </View>
          )}
        </Pressable>

        {!!err && (
          <Text style={[styles.dialogNote, { color: c.red }]} accessibilityRole="alert">
            {err}
          </Text>
        )}

        {(!!preview || dirty) && (
          <View style={styles.dialogBtns}>
            {/* Remove stays available whenever there is a photo to delete; Save only appears
                once a new photo is picked or a removal is staged. */}
            {!!preview && (
              <Pressable
                onPress={() => {
                  haptics.light();
                  setErr(null);
                  setPending(null);
                }}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="Remove photo"
                style={({ pressed }) => [
                  styles.dialogRemove,
                  { backgroundColor: c.redSoft, opacity: busy ? 0.5 : pressed ? 0.75 : 1 },
                ]}
              >
                <Text style={[styles.dialogRemoveText, { color: c.red }]}>Remove photo</Text>
              </Pressable>
            )}
            {dirty && (
              <GlassButton
                onPress={save}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="Save changes"
                style={({ pressed }) => [
                  styles.dialogPrimary,
                  { backgroundColor: c.accent, opacity: busy ? 0.5 : pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={[styles.dialogPrimaryText, { color: c.onAccentBlue }]}>Save changes</Text>
              </GlassButton>
            )}
          </View>
        )}
      </Animated.View>

      {editing ? (
        <PhotoEditor
          uri={editing}
          title="Profile photo"
          confirmLabel="Save"
          initialRatio={1}
          lockRatio
          onCancel={() => setEditing(null)}
          onDone={(photo) => void applyEdit(photo)}
        />
      ) : null}
    </View>
    ) : null,
  );
  return null;
}


const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 12,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  circle: {
    width: HEADER_BUTTON_SIZE,
    height: HEADER_BUTTON_SIZE,
    borderRadius: HEADER_BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: { flex: 1, textAlign: "center", fontSize: 20, fontWeight: "600", letterSpacing: -0.2 },
  scroll: {
    paddingTop: 4,
    width: "100%",
    // The old 560 box less its 20pt side padding, so the cards keep their width on wide
    // screens now that the viewport owns the horizontal inset.
    maxWidth: 520,
    alignSelf: "center",
  },
  profileHead: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 18 },
  nameBlock: { flex: 1, minWidth: 0 },
  avatar: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 30, fontWeight: "600" },
  avatarBadge: {
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { fontSize: 20, fontWeight: "600", letterSpacing: -0.2 },
  emailLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
    minWidth: 0,
  },
  email: { fontSize: 13.5, fontWeight: "500", letterSpacing: 0.05, flexShrink: 1 },
  emailPending: { fontSize: 12, fontWeight: "500", letterSpacing: 0.15, marginTop: 3 },
  group: { marginTop: 22 },
  groupLabel: { ...TYPE.sectionLabel, marginBottom: 8, marginLeft: 4 },
  groupCard: { borderRadius: 30, overflow: "hidden" },
  groupDivider: { height: 1, marginLeft: 70, marginRight: 18 },
  rowHead: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, height: 58 },
  rowIconCircle: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  rowLabel: { ...TYPE.rowTitle, flex: 1 },
  rowValue: { ...TYPE.rowValue, flexShrink: 0, paddingRight: 2 },
  rowValueWrap: { flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 0 },
  appIconChip: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowClip: { overflow: "hidden" },
  // Out of flow and content-sized: a fixed height collapses the meal rows under the action.
  rowFill: { position: "absolute", left: 0, right: 0, top: 0 },
  // Invisible full-size copy used to measure a closed fold's height.
  rowProbe: { position: "absolute", left: 0, right: 0, top: 0, opacity: 0 },
  rowBody: { padding: 16, paddingTop: 12 },
  miniLabel: { fontSize: 12, fontWeight: "600", letterSpacing: 0.4, marginBottom: 8 },
  miniLabelGap: { marginTop: 14 },
  row: { flexDirection: "row", gap: 8 },
  rowGap: { marginTop: 14 },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  reminderList: { marginTop: 2 },
  reminderItem: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  reminderToggle: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  reminderCheck: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  reminderTitle: { fontSize: 14.5, fontWeight: "600" },
  reminderDetail: { fontSize: 12, fontWeight: "400", marginTop: 2 },
  reminderTime: { fontSize: 15, fontWeight: "600", letterSpacing: 0.08 },
  reminderTimeChip: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  mealTimeIssue: { marginTop: 10, fontSize: 12.5, fontWeight: "500", lineHeight: 18 },
  timeEditor: { marginTop: 12, padding: 12, borderRadius: 16 },
  timeEditorLabel: { fontSize: 11.5, fontWeight: "600", textAlign: "center", marginBottom: 8 },
  timeColumns: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  timeColumn: { alignItems: "center", gap: 6 },
  timeArrow: { width: 42, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  timeArrowText: { fontSize: 20, lineHeight: 22, fontWeight: "500" },
  timeValue: { fontSize: 25, fontWeight: "600", letterSpacing: -0.5, minWidth: 44, textAlign: "center" },
  timeInput: {
    height: 48,
    paddingHorizontal: 4,
    paddingVertical: 0,
    borderWidth: 1,
    borderRadius: 10,
    lineHeight: 30,
    includeFontPadding: false,
  },
  timeColon: { fontSize: 24, fontWeight: "600", marginBottom: 2 },
  timeEditorHint: { fontSize: 11, fontWeight: "400", textAlign: "center", marginTop: 10 },
  reminderOff: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 20,
    marginTop: 14,
  },
  reminderOffText: { ...TYPE.label },
  input: {
    ...TYPE.field,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    height: 50,
  },
  inputGap: { marginTop: 10 },
  nameSave: {
    marginTop: 10,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  /** Account-form actions sit a little further from the field above them. */
  accountAction: { marginTop: 16 },
  primaryText: { fontSize: 15, fontWeight: "600", textAlign: "center", alignSelf: "stretch" },
  hint: { fontSize: 12.5, fontWeight: "400", lineHeight: 18, marginBottom: 10 },
  pendingBody: { fontSize: 13, fontWeight: "400", lineHeight: 19 },
  pendingMeta: { fontSize: 12, fontWeight: "400", lineHeight: 17, marginTop: 8 },
  pendingActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    marginTop: 8,
  },
  pendingAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 44,
  },
  pendingActionText: { fontSize: 13.5, fontWeight: "600" },
  pendingCancel: { minHeight: 44, justifyContent: "center" },
  pendingCancelText: { fontSize: 13, fontWeight: "500" },
  fieldError: { fontSize: 12.5, fontWeight: "500", lineHeight: 18, marginTop: 10 },
  accountNote: { fontSize: 13, fontWeight: "500", lineHeight: 18, marginTop: 10, marginLeft: 4 },
  noteRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginTop: 10,
    marginLeft: 4,
  },
  noteText: { flex: 1, fontSize: 13, fontWeight: "500", lineHeight: 18 },
  pillChoice: {
    height: 46,
    paddingHorizontal: 12,
    // Stadium shape like the other choice chips; half the height keeps it in proportion.
    borderRadius: 23,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  pillChoiceSmall: { height: 40, borderRadius: 20 },
  // minWidth 0 lets a pill shrink below its label's width: without it the widest label sets a
  // floor for the whole row and the last choice gets clipped off the card.
  pillGrow: { flex: 1, minWidth: 0 },
  pillText: { fontSize: 14, fontWeight: "600", textAlign: "center", paddingHorizontal: 2 },
  pillSmall: { fontSize: 12, fontWeight: "600", textAlign: "center", paddingHorizontal: 2 },
  numBox: { flex: 1, minWidth: 0 },
  numLabel: { fontSize: 12, fontWeight: "500", marginBottom: 6, marginLeft: 4 },
  numInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    height: 50,
  },
  numInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 17,
    fontWeight: "600",
    paddingVertical: 0,
  },
  numUnit: { fontSize: 12, fontWeight: "500", marginLeft: 4 },
  /** Water pair keeps its flex so narrow screens don't clip numbers, capped and spread
   *  to the row's corners: goal left, glass right. */
  waterNum: { maxWidth: 144 },
  waterRow: { justifyContent: "space-between" },
  targetsWrap: { marginTop: 22, borderRadius: 30, overflow: "hidden" },
  targets: { padding: 20, gap: 4 },
  targetsBig: { fontSize: 40, fontWeight: "600", letterSpacing: -0.8, marginTop: 2, fontVariant: ["tabular-nums"] },
  targetsUnit: { fontSize: 17, fontWeight: "600", letterSpacing: 0 },
  targetsTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  targetsBtn: {
    paddingHorizontal: 16,
    minWidth: 84,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  targetsBtnText: { ...TYPE.label, textAlign: "center", flexShrink: 0, paddingHorizontal: 2 },
  macroCols: { flexDirection: "row", marginTop: 14, gap: 16 },
  macroCol: { flex: 1, gap: 3 },
  /** Standalone so both dividers render identically (hairline borders antialias unevenly). */
  macroDivider: { width: 1 },
  macroColLabel: { fontSize: 12, fontWeight: "500" },
  macroColVal: { fontSize: 18, fontWeight: "600", letterSpacing: -0.18, fontVariant: ["tabular-nums"] },
  targetsFields: {
    marginTop: 18,
    paddingTop: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  targetsNote: {
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 17,
    marginTop: 12,
  },
  saveDock: { position: "absolute", left: 0, right: 0, bottom: 0 },
  saveDockBar: { paddingHorizontal: 20 },
  saveDockInner: { width: "100%", maxWidth: 560, alignSelf: "center" },
  save: {
    height: 56,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  saveAccent: { borderRadius: 24, alignItems: "center", justifyContent: "center" },
  saveRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  saveText: { fontSize: 16, fontWeight: "600" },
  dangerZone: { marginTop: 28 },
  dialogOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  dialogCard: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
  },
  dialogHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 18 },
  dialogTitle: { fontSize: 18, fontWeight: "600", letterSpacing: -0.2 },
  dialogAvatarWrap: { width: 104, height: 104, alignSelf: "center" },
  dialogAvatar: { width: 104, height: 104, borderRadius: 52, alignItems: "center", justifyContent: "center" },
  dialogAvatarText: { fontSize: 40, fontWeight: "700" },
  dialogBadge: {
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogBusy: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogNote: { fontSize: 13, fontWeight: "500", textAlign: "center", marginTop: 10 },
  dialogBody: { fontSize: 14, fontWeight: "400", lineHeight: 20 },
  dialogBtns: { flexDirection: "row", gap: 16, marginTop: 34, justifyContent: "center" },
  dialogPrimary: {
    minWidth: 88,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogPrimaryText: { fontSize: 13.5, fontWeight: "600", textAlign: "center" },
  dialogRemove: {
    minWidth: 78,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogRemoveText: { fontSize: 13.5, fontWeight: "600", textAlign: "center" },
});
