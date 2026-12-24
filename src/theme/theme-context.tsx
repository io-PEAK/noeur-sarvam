import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "@/auth/AuthContext";
import { Colors, GlassColors, type ThemeColors, type ThemeMode } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";

export type ThemePreference = ThemeMode | "system";

interface AppThemeValue {
  /** Saved choice. "system" follows the OS until the user picks otherwise. */
  preference: ThemePreference;
  /** Draft being previewed by the Settings picker; null when nothing is previewing. */
  preview: ThemePreference | null;
  /** The theme the UI is actually painting: the preview when one is set, else the saved choice. */
  active: ThemePreference;
  /** Effective mode after resolving "system" against the OS scheme. */
  resolved: ThemeMode;
  /** The saved choice has been read. The first themed frame waits for this, so a dark
   *  system never paints for a beat before a saved light theme takes over. */
  hydrated: boolean;
  colors: ThemeColors;
  isLight: boolean;
  glassPreference: boolean;
  setPreference: (preference: ThemePreference, glass?: boolean) => void;
  /** Paint a theme without saving it. Settings calls this as the picker moves. */
  setPreview: (preference: ThemePreference | null, glass?: boolean) => void;
  /** Flip to the opposite of the current effective mode and persist it. */
  toggle: () => void;
}

const AppThemeContext = createContext<AppThemeValue | null>(null);

const GLASS_KEY = "noeur:glass";
const STORAGE_KEY = "noeur:theme-preference";

export function AppThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const { user, demoMode } = useAuth();
  /** Signed-out front door stays paper-light. Once an account exists the saved/system theme
   *  paints on the first frame — no lock that would flash light before switching to dark. */
  const themed = !!user && !demoMode;
  const [preference, setPreferenceState] = useState<ThemePreference>("system");
  const [glassPreference, setGlassPreference] = useState(false);
  const [glassPreview, setGlassPreview] = useState<boolean | null>(null);
  const [preview, setPreviewState] = useState<ThemePreference | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Restore the saved choice once. The app holds its splash until this lands, so the first
  // themed frame is already the saved one — no dark beat before a saved light theme.
  useEffect(() => {
    let alive = true;
    AsyncStorage.removeItem("noeur:sky-effects").catch(() => {});
    Promise.all([AsyncStorage.getItem(STORAGE_KEY), AsyncStorage.getItem(GLASS_KEY)])
      .then(([saved, glass]) => {
        if (!alive) return;
        setGlassPreference(glass === "on");
        if (saved === "light" || saved === "dark" || saved === "system") {
          setPreferenceState(saved);
        } else if (saved === "sky") {
          return AsyncStorage.setItem(STORAGE_KEY, "system");
        }
      })
      .catch(() => {
        // Storage unavailable (private mode, etc.) — fall back to system silently.
      })
      .finally(() => {
        if (alive) setHydrated(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference, glass?: boolean) => {
    if (glass !== undefined) {
      setGlassPreference(glass);
      AsyncStorage.setItem(GLASS_KEY, glass ? "on" : "off").catch(() => {});
    }
    setPreviewState(null);
    setGlassPreview(null);
    setPreferenceState(next);
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
  }, []);

  const setPreview = useCallback((next: ThemePreference | null, glass?: boolean) => {
    setGlassPreview(next === null ? null : glass ?? null);
    setPreviewState(next);
  }, []);

  // Before an account exists both the saved choice and the OS scheme are held back.
  const active: ThemePreference = themed ? preview ?? preference : "light";
  const resolved: ThemeMode =
    themed && (active === "dark" || (active === "system" && systemScheme === "dark"))
      ? "dark"
      : "light";

  const toggle = useCallback(() => {
    const next: ThemeMode = resolved === "light" ? "dark" : "light";
    setPreviewState(null);
    setGlassPreview(null);
    setPreferenceState(next);
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
  }, [resolved]);

  const glass = themed && (glassPreview ?? glassPreference);
  const colors = glass ? GlassColors[resolved] : Colors[resolved];

  const value = useMemo<AppThemeValue>(
    () => ({
      preference,
      glassPreference,
      preview,
      active,
      resolved,
      hydrated,
      colors,
      isLight: resolved === "light",
      setPreference,
      setPreview,
      toggle,
    }),
    [
      preference,
      glassPreference,
      preview,
      active,
      resolved,
      hydrated,
      colors,
      setPreference,
      setPreview,
      toggle,
    ]
  );

  return <AppThemeContext.Provider value={value}>{children}</AppThemeContext.Provider>;
}

/**
 * Paper-light override for onboarding. It keeps the questions and their dialogs on the
 * neutral onboarding surface even while the app's own theme is dark — without deferring
 * the theme itself, which made a signed-in app flash light before settling on dark.
 */
export function LightThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useAppTheme();
  const value = useMemo<AppThemeValue>(
    () => ({
      ...theme,
      preference: "light",
      active: "light",
      resolved: "light",
      colors: Colors.light,
      isLight: true,
    }),
    [theme],
  );
  return <AppThemeContext.Provider value={value}>{children}</AppThemeContext.Provider>;
}

export function useAppTheme(): AppThemeValue {
  const ctx = useContext(AppThemeContext);
  if (!ctx) {
    throw new Error("useAppTheme must be used within <AppThemeProvider>");
  }
  return ctx;
}
