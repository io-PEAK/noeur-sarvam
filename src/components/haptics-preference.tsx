import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { setHapticsEnabled } from "@/lib/haptics";

/**
 * The Settings haptics switch, saved on this device. Haptics are physical feedback, not an
 * account preference, so the choice stays local and survives sign-outs. Muting lives in
 * `@/lib/haptics` so call sites never read this context.
 */
interface HapticsPreferenceValue {
  enabled: boolean;
  setEnabled: (on: boolean) => void;
}

const HapticsPreferenceContext = createContext<HapticsPreferenceValue | null>(null);

const STORAGE_KEY = "noeur:haptics-enabled";

export function HapticsPreferenceProvider({ children }: { children: React.ReactNode }) {
  const [enabled, setEnabledState] = useState(true);

  // Hydrate once, while the boot splash still covers the app. Anything other than an
  // explicit "off" is on, so a storage hiccup never leaves a fresh install silent.
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (!alive) return;
        const on = saved !== "off";
        setEnabledState(on);
        setHapticsEnabled(on);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const setEnabled = useCallback((on: boolean) => {
    setEnabledState(on);
    setHapticsEnabled(on);
    AsyncStorage.setItem(STORAGE_KEY, on ? "on" : "off").catch(() => {});
  }, []);

  const value = useMemo(() => ({ enabled, setEnabled }), [enabled, setEnabled]);
  return (
    <HapticsPreferenceContext.Provider value={value}>
      {children}
    </HapticsPreferenceContext.Provider>
  );
}

export function useHapticsPreference(): HapticsPreferenceValue {
  const value = useContext(HapticsPreferenceContext);
  if (!value) throw new Error("useHapticsPreference must be used inside HapticsPreferenceProvider");
  return value;
}
