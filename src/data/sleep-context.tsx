import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { doc, getFirestore, onSnapshot, setDoc } from "@react-native-firebase/firestore";
import { useAuth } from "@/auth/AuthContext";
import { getFirebaseApp } from "@/lib/firebase";
import { LOCAL_KEYS } from "@/data/local-data";

const KEY = LOCAL_KEYS.sleep;

/** Hours slept, keyed by the local date you woke up (YYYY-MM-DD). */
export type SleepByDate = Record<string, number>;

interface SleepValue {
  sleep: SleepByDate;
  /** Hours for one day, or null when nothing was logged. */
  sleepFor: (date: string) => number | null;
  /** Logging a day again replaces it. */
  logSleep: (date: string, hours: number) => void;
  /** Takes a night back out entirely. */
  removeSleep: (date: string) => void;
}

const SleepContext = createContext<SleepValue | null>(null);

function warn(what: string) {
  return (e: unknown) => {
    if (__DEV__) console.warn(`[sleep] ${what} failed`, e);
  };
}

/**
 * One document per night, so logging a night replaces it. A device copy keeps the wheel
 * usable offline.
 */
export function SleepProvider({ children }: { children: React.ReactNode }) {
  const { user, demoMode } = useAuth();
  const uid = demoMode ? null : user?.uid ?? null;
  const [sleep, setSleep] = useState<SleepByDate>({});
  const loaded = useRef(false);
  /** The account's copy, once it has answered: the device copy no longer decides it. */
  const cloudHasSleep = useRef(false);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (alive && raw && !cloudHasSleep.current) setSleep(JSON.parse(raw) as SleepByDate);
      })
      .catch(() => {})
      .finally(() => {
        loaded.current = true;
      });
    return () => {
      alive = false;
    };
  }, []);

  // The account's nights, read live.
  useEffect(() => {
    if (!uid || !getFirebaseApp()) return;
    let alive = true;
    const db = getFirestore();
    const unsub = onSnapshot(
      doc(db, "users", uid, "sleep", "nights"),
      (snap) => {
        if (!alive) return;
        const d = snap.data() as { byDate?: SleepByDate } | undefined;
        if (!d?.byDate) return;
        cloudHasSleep.current = true;
        setSleep(d.byDate);
        AsyncStorage.setItem(KEY, JSON.stringify(d.byDate)).catch(() => {});
      },
      warn("sleep read")
    );
    return () => {
      alive = false;
      unsub();
    };
  }, [uid]);

  const logSleep = useCallback(
    (date: string, hours: number) => {
      setSleep((prev) => {
        const next = { ...prev, [date]: hours };
        if (loaded.current) AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
        if (uid && getFirebaseApp()) {
          // The whole map in one document: a year of nights is a few hundred numbers.
          setDoc(doc(getFirestore(), "users", uid, "sleep", "nights"), { byDate: next }, { merge: true }).catch(
            warn("sleep write")
          );
        }
        return next;
      });
    },
    [uid]
  );

  const removeSleep = useCallback(
    (date: string) => {
      setSleep((prev) => {
        if (!(date in prev)) return prev;
        const next = { ...prev };
        delete next[date];
        if (loaded.current) AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
        if (uid && getFirebaseApp()) {
          setDoc(doc(getFirestore(), "users", uid, "sleep", "nights"), { byDate: next }, { merge: true }).catch(
            warn("sleep remove")
          );
        }
        return next;
      });
    },
    [uid]
  );

  const value = useMemo<SleepValue>(
    () => ({ sleep, sleepFor: (d) => sleep[d] ?? null, logSleep, removeSleep }),
    [sleep, logSleep, removeSleep]
  );
  return <SleepContext.Provider value={value}>{children}</SleepContext.Provider>;
}

export function useSleep(): SleepValue {
  const v = useContext(SleepContext);
  if (!v) throw new Error("useSleep must be used inside SleepProvider");
  return v;
}

/** 7.5 → "7h 30m". */
export function formatSleep(hours: number): string {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
