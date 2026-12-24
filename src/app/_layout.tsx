import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router";
import Head from "expo-router/head";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useFonts } from "expo-font";
import {
  BricolageGrotesque_400Regular,
  BricolageGrotesque_500Medium,
  BricolageGrotesque_600SemiBold,
  BricolageGrotesque_700Bold,
} from "@expo-google-fonts/bricolage-grotesque";
import {
  SchibstedGrotesk_400Regular,
  SchibstedGrotesk_500Medium,
  SchibstedGrotesk_600SemiBold,
  SchibstedGrotesk_700Bold,
} from "@expo-google-fonts/schibsted-grotesk";
import { Pacifico_400Regular } from "@expo-google-fonts/pacifico";
import { InstrumentSerif_400Regular, InstrumentSerif_400Regular_Italic } from "@expo-google-fonts/instrument-serif";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from "@expo-google-fonts/inter";
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import React, { Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import AppTabs from "@/components/app-tabs";
import { AppThemeProvider, LightThemeProvider, useAppTheme } from "@/theme/theme-context";
import { AuthProvider, useAuth, type SignedOutNotice } from "@/auth/AuthContext";
import { GetStartedScreen } from "@/auth/GetStartedScreen";
import { SignUpFlow } from "@/auth/SignUpFlow";
import { LoginFlow } from "@/auth/LoginFlow";
import { ResetPasswordFlow } from "@/auth/ResetPasswordFlow";
import { NutritionProvider, useNutrition } from "@/data/nutrition-context";
import { PlanProvider, usePlan } from "@/data/plan-context";
import { SleepProvider } from "@/data/sleep-context";
import { StepsProvider } from "@/data/steps-context";
import { OverlayProvider } from "@/components/ui/overlay-host";
import { ToastProvider } from "@/components/ui/toast-provider";
import { UpdateExperience } from "@/components/update-experience";
import { UpdatesProvider } from "@/updates/update-context";
import { OnboardingScreen } from "@/onboarding/OnboardingScreen";
import { SetupScreen } from "@/onboarding/SetupScreen";
import { BrandScreen } from "@/components/brand-screen";
import { revealApp, SPLASH_FADE_MS } from "@/components/ui/page-visible";
import { HapticsPreferenceProvider } from "@/components/haptics-preference";
import type { SetupSummary } from "@/lib/setup-lines";
import { configureReminders } from "@/lib/reminders";
import { setAiFailReporter } from "@/lib/ai";
import { ExpoUpdates } from "@/lib/updates-module";
import * as Sentry from "@sentry/react-native";

/** Temporary design-preview switch. Never set in a release build. */
const PREVIEW_UPDATES =
  __DEV__ && process.env.EXPO_PUBLIC_UPDATE_PREVIEW === "1";

/** Registered only when the preview switch is on; release builds never render it. */
const UpdatePreviewScreen = PREVIEW_UPDATES
  ? React.lazy(async () => ({
      default: (await import("@/preview/update-preview")).UpdatePreviewScreen,
    }))
  : null;

SplashScreen.preventAutoHideAsync();
// Pins the native fade that the reveal clock waits on.
SplashScreen.setOptions({ duration: SPLASH_FADE_MS, fade: true });

/** Crash-only reporting. The DSN comes from EXPO_PUBLIC_SENTRY_DSN; without it the SDK stays
 *  dormant. Payloads carry stack traces, device and app versions, and a one-way account hash;
 *  keep sendDefaultPii off and the scrubber below on. */
const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN as string | undefined;
const SENTRY_UP = !!SENTRY_DSN;

/** A deep size budget: error reports never need a whole pasted plan or an AI reply that
 *  happened to be in a message, so long strings lose their tails wherever they ride. */
function scrub(value: unknown, budget = 240): unknown {
  if (typeof value === "string") return value.length <= budget ? value : value.slice(0, budget);
  if (Array.isArray(value)) return value.slice(0, 32).map((v) => scrub(v, budget));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = scrub(v, budget);
    return out;
  }
  return value;
}

if (SENTRY_UP) {
  Sentry.init({
    dsn: SENTRY_DSN,
    environment:
      process.env.EXPO_PUBLIC_SENTRY_ENV ??
      (__DEV__ ? "development" : "production"),
    sendDefaultPii: false,
    // OTA tags separate a bad bundle from the installed APK in Sentry.
    initialScope: {
      tags: {
        ota_update: ExpoUpdates?.updateId ?? "embedded",
        ota_channel: ExpoUpdates?.channel ?? "none",
      },
    },
    beforeSend: (event) => scrub(event) as typeof event,
  });
}

/** The AI module's server failures land in the crash report: with no DSN the captures
 *  are dormant, and the node test runner never wires this (no SDK import there). */
setAiFailReporter((route, status, note) => {
  if (status < 500) return;
  const e = new Error(`${route} ${status}${note ? ` ${note}` : ""}`);
  e.name = "AiRouteFail";
  Sentry.captureException(e);
});

/** One-way hash of the account id: Sentry can count people at any error, and the number
 *  cannot be turned back into anyone's uid. */
const uidHash = (uid: string) => {
  let h = 0x9e3779b9;
  for (let i = 0; i < uid.length; i++) h = Math.imul(h ^ uid.charCodeAt(i), 0x85ebca6b) >>> 0;
  return (h ^ (h >>> 13)).toString(16).padStart(8, "0");
};

/** Shared across a dev reload so the blocker does not reappear after launch. */
const splashShared = globalThis as typeof globalThis & {
  __noeurSplashRevealed?: boolean;
  __noeurSplashListeners?: Set<() => void>;
  __noeurSplashHideRequested?: boolean;
  __noeurSplashLaidOut?: boolean;
  __noeurSplashExitArmed?: boolean;
};

function splashListeners() {
  return (splashShared.__noeurSplashListeners ??= new Set());
}

function subscribeSplash(listener: () => void) {
  const listeners = splashListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSplashRevealed() {
  return splashShared.__noeurSplashRevealed === true;
}

function useSplashRevealed() {
  return useSyncExternalStore(subscribeSplash, getSplashRevealed, getSplashRevealed);
}

/** Native splash ignores touches, so taps pass through to the mounted app until it lifts. */
function SplashTouchBlocker() {
  return (
    <View
      style={[StyleSheet.absoluteFill, styles.splashBlocker]}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      collapsable={false}
    />
  );
}

function markSplashRevealed() {
  if (splashShared.__noeurSplashRevealed) return;
  splashShared.__noeurSplashRevealed = true;
  splashListeners().forEach((listener) => listener());
}

/** Arms the reveal once the splash exit has started and the first screen has laid out. */
function maybeRevealApp() {
  const s = splashShared;
  if (s.__noeurSplashExitArmed) return;
  if (!s.__noeurSplashHideRequested || !s.__noeurSplashLaidOut) return;
  s.__noeurSplashExitArmed = true;
  revealApp(markSplashRevealed);
}

/** The first real screen is laid out; the native splash fade begins on the next pre-draw. */
function markScreenLaidOut() {
  splashShared.__noeurSplashLaidOut = true;
  maybeRevealApp();
}

/** Lift the splash, then release the counters that wait for the first real screen. */
function hideSplash() {
  const done = () => {
    splashShared.__noeurSplashHideRequested = true;
    maybeRevealApp();
  };
  void SplashScreen.hideAsync().then(done, done);
}

/** After sign-in: wait for the saved profile, ask the first-run questions once, let the
 *  Setting up screen speak about what was just saved, then show the app. */
function OnboardingGate() {
  const { profile, profileReady } = useNutrition();
  // The plan is a local read that lands in a few milliseconds; waiting for it means the first
  // Home frame already has its cards instead of growing them in after the splash.
  const { ready: planReady } = usePlan();
  // The Setting up run: null in every other case (returning people never see it here).
  const [setup, setSetup] = useState<SetupSummary | null>(null);
  /** The black brand moment between the setup and the app. */
  const [brand, setBrand] = useState(false);
  /** This run is over: once onboarding finishes, nothing re-opens the questions — not a
   *  late read of the stored profile, not the router mounting. The app is simply next. */
  const [finished, setFinished] = useState(false);
  const startSetup = useCallback((summary: SetupSummary) => setSetup(summary), []);
  const completeSetup = useCallback(() => {
    setSetup(null);
    setFinished(true);
    setBrand(true);
  }, []);
  const finishBrand = useCallback(() => setBrand(false), []);
  useEffect(() => {
    if (profileReady && profile.onboarded) void configureReminders(profile.reminders);
  }, [profile.onboarded, profile.reminders, profileReady]);

  const bootReady = profileReady && planReady;

  // One splash only, and it is Android's own: hold it until the first real screen's data is
  // in, let that frame commit, then lift it. Nothing of ours draws a loading surface.
  useEffect(() => {
    if (!bootReady) return;
    const t = setTimeout(() => {
      hideSplash();
    }, 60);
    return () => clearTimeout(t);
  }, [bootReady]);

  // The app (or the questions, for a new account) is decided only once its first data is in.
  let screen: React.ReactNode = null;
  if (bootReady) {
    if (setup) {
      // The Setting up run owns the screen between onboarding and the app. Profile save and
      // startSetup fire in the same finish(), so this branch takes over before AppTabs can
      // flash through.
      screen = <SetupScreen summary={setup} onDone={completeSetup} />;
    } else if (brand) {
      // The brand moment: the mark in white on black, then a plain fade into the app.
      screen = <BrandScreen onDone={finishBrand} />;
    } else if (!finished && !profile.onboarded) {
      // "onboarded" means a returning person; anything else gets the questions, whether a new
      // sign-up or a sign-in after deleting the account. Onboarding opens its own sheets, so it
      // needs an overlay host inside the app's providers.
      screen = (
        <OverlayProvider>
          <LightThemeProvider>
            <OnboardingScreen onDone={startSetup} />
          </LightThemeProvider>
        </OverlayProvider>
      );
    } else {
      screen = (
        <SleepProvider>
          <StepsProvider>
            <OverlayProvider>
              <UpdatesProvider>
                <UpdateExperience>
                  <AppTabs />
                </UpdateExperience>
              </UpdatesProvider>
            </OverlayProvider>
          </StepsProvider>
        </SleepProvider>
      );
    }
  }

  return screen ? (
    <View style={styles.gate} onLayout={markScreenLaidOut}>
      {screen}
    </View>
  ) : null;
}

function RootLayoutNav() {
  const splashRevealed = useSplashRevealed();
  const { colors, resolved, hydrated } = useAppTheme();
  const { user, loading, demoMode, signedOutNotice } = useAuth();
  const signedIn = !!(user || demoMode);
  // Sentry gets only the one-way account hash; name, email and personal data are never attached.
  const uid = user?.uid;
  useEffect(() => {
    if (!SENTRY_UP) return;
    Sentry.setUser(uid ? { id: uidHash(uid) } : null);
  }, [uid]);
  // The signed-out front door owns its own state, so a finished session discards the form it
  // left behind; see SignedOutFlow.
  // Four cuts per face, all loaded before the first frame; 800/900 are never requested.
  const [fontsLoaded] = useFonts({
    BricolageGrotesque_400Regular,
    BricolageGrotesque_500Medium,
    BricolageGrotesque_600SemiBold,
    BricolageGrotesque_700Bold,
    SchibstedGrotesk_400Regular,
    SchibstedGrotesk_500Medium,
    SchibstedGrotesk_600SemiBold,
    SchibstedGrotesk_700Bold,
    Pacifico_400Regular,
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  // The first themed frame waits for the saved theme as well: otherwise a phone in dark mode
  // paints dark for a beat before a saved light theme takes over.
  const ready = !loading && fontsLoaded && hydrated;

  // Keep router headers and back-gesture tint in the app's palette instead of stock iOS blue.
  const navTheme = useMemo(() => {
    const base = resolved === "dark" ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.accent,
        background: colors.background,
        card: colors.surface,
        text: colors.text,
        border: colors.separator,
        notification: colors.red,
      },
    };
  }, [colors, resolved]);

  useEffect(() => {
    if (!ready) return;
    // SignedOutFlow is a single screen, so it drops the splash once ready; the signed-in app
    // waits for OnboardingGate's first data.
    if (!signedIn || PREVIEW_UPDATES) hideSplash();
  }, [ready, signedIn]);

  if (!ready) return null;

  if (PREVIEW_UPDATES && UpdatePreviewScreen) {
    return (
      <ThemeProvider value={navTheme}>
        <StatusBar style={resolved === "dark" ? "light" : "dark"} />
        <View style={styles.appRoot}>
          <Suspense fallback={null}>
            <View style={styles.gate} onLayout={markScreenLaidOut}>
              <UpdatePreviewScreen />
            </View>
          </Suspense>
          {!splashRevealed ? <SplashTouchBlocker /> : null}
        </View>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider value={navTheme}>
      {/* A themed ground under every branch: a transparent frame between screens must show
          the world colour, never the raw window (white on Android, black in dark mode). */}
      <View style={[styles.appRoot, { backgroundColor: colors.background }]}>
        {/* Shared links, search results and tab previews read this title. expo-router always emits
            a <title>; without a value, shares go out untitled. */}
        <Head>
          <title>Noeur</title>
        </Head>
        <StatusBar style={resolved === "dark" ? "light" : "dark"} />
        {signedIn ? (
          <NutritionProvider user={user}>
            {/* The plan lives above the gate so onboarding's paste step can save a plan into
                the very context the app will read: the week pasted during onboarding is
                waiting when AppTabs mounts, with no second store and no hand off to carry. */}
            <PlanProvider>
              <OnboardingGate />
            </PlanProvider>
          </NutritionProvider>
        ) : (
          <View style={styles.gate} onLayout={markScreenLaidOut}>
            <SignedOutFlow signedOutNotice={signedOutNotice} />
          </View>
        )}
        {!splashRevealed ? <SplashTouchBlocker /> : null}
      </View>
    </ThemeProvider>
  );
}

/**
 * Signed-out flow: marketing front door, then sign-up, login, or email recovery. Owned outside
 * the root so a session start unmounts it, and signing out returns to the front door.
 */
function SignedOutFlow({ signedOutNotice }: { signedOutNotice: SignedOutNotice | null }) {
  const [authScreen, setAuthScreen] = useState<"start" | "signup" | "login" | "reset">("start");
  // The address recovery is working with, held above the auth screens so the code page and
  // login form agree and neither flashes an empty field.
  const [recoveryEmail, setRecoveryEmail] = useState<string | null>(null);

  if (authScreen === "signup") return <SignUpFlow onExit={() => setAuthScreen("start")} />;

  if (authScreen === "reset") {
    return (
      <ResetPasswordFlow
        email={recoveryEmail ?? ""}
        onExit={(email) => {
          // Back to the login form with the address still there, whether the
          // reset finished or was abandoned.
          if (email) setRecoveryEmail(email);
          setAuthScreen("login");
        }}
      />
    );
  }

  if (authScreen === "login") {
    return (
      <LoginFlow
        initialEmail={recoveryEmail ?? signedOutNotice?.email}
        onExit={() => {
          setRecoveryEmail(null);
          setAuthScreen("start");
        }}
        onForgotPassword={(email) => {
          setRecoveryEmail(email);
          setAuthScreen("reset");
        }}
      />
    );
  }

  return (
    <GetStartedScreen
      signedOutNotice={signedOutNotice}
      onOpenForm={(tab) => setAuthScreen(tab === "up" ? "signup" : "login")}
    />
  );
}

function TabLayout() {
  return (
    // The gesture-handler root has to sit above everything that pans — the sheets' wheels
    // are the first gestures in the app that aren't part of a navigator.
    <GestureHandlerRootView style={styles.root}>
      {/* Explicit provider with initial metrics: on Android 15+ the window is
          edge-to-edge, so anything anchored to the bottom must offset by the
          system bar inset or it renders underneath the navigation bar. */}
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        {/* No <ReducedMotionConfig> here on purpose: System is reanimated's default mode,
            and rendering the component just logs "overwritten with mode 'system'" on every
            mount. Components that loop forever still gate themselves via useReduceMotion. */}
        {/* Auth sits above the theme: the front door and onboarding are always paper-light,
            and the saved or system theme only takes over once there is an account. */}
        <AuthProvider>
          <AppThemeProvider>
            <HapticsPreferenceProvider>
              <ToastProvider>
                <RootLayoutNav />
              </ToastProvider>
            </HapticsPreferenceProvider>
          </AppThemeProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

// Sentry.wrap grafts the global crash handlers onto the root; with no DSN it wraps a
// dormant SDK, which costs nothing.
export default Sentry.wrap(TabLayout);

const styles = StyleSheet.create({
  root: { flex: 1 },
  appRoot: { flex: 1 },
  gate: { flex: 1 },
  splashBlocker: { zIndex: 100 },
});
