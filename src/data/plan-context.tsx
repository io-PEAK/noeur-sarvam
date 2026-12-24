import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { deleteDoc, doc, getFirestore, onSnapshot, setDoc } from "@react-native-firebase/firestore";
import { todayKey } from "@/data/nutrition-context";
import { useAuth } from "@/auth/AuthContext";
import { getFirebaseApp } from "@/lib/firebase";
import {
  repairPlan,
  dayWorkoutItems,
  migrateTicks,
  planDayOn,
  weekdayIndex,
  type DayTicks,
  type Plan,
  type StoredDayTicks,
  type TicksByDate,
} from "@/data/plan";
import { LOCAL_KEYS } from "@/data/local-data";
import { mealAllItemIds, mealIdOfItem } from "@/lib/meal-items";

const PLAN_KEY = LOCAL_KEYS.plan;
const TICKS_KEY = LOCAL_KEYS.ticks;
const OWNER_KEY = LOCAL_KEYS.planOwner;

/**
 * The plan and its ticks live under the account, so they follow the person across devices and go
 * with the account. The device keeps a copy for first render and offline fallback. Rules already
 * allow `users/{uid}/plans`, and the account wipe clears that collection.
 */
const PLAN_DOC = "current";
const TICKS_DOC = "ticks";

/** Firestore rejects undefined values; a JSON round trip drops them on the way out. */
function firestorable<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function warn(what: string) {
  return (e: unknown) => {
    if (__DEV__) console.warn(`[plan] ${what} failed`, e);
  };
}

interface PlanValue {
  ready: boolean;
  plan: Plan | null;
  ticks: TicksByDate;
  /** Resolves once the new plan is on disk, so "saved" can mean saved. */
  savePlan: (p: Plan) => Promise<void>;
  clearPlan: () => void;
  toggleMeal: (dateKey: string, mealId: string) => void;
  /** One meal item, by its stable id (see lib/meal-items). */
  toggleMealItem: (dateKey: string, itemId: string) => void;
  /** One exercise, by its stable id (see lib/workout-items). */
  toggleExercise: (dateKey: string, exerciseId: string) => void;
  /** A finished workout's card leaves the day; the ticks stay. */
  clearWorkout: (dateKey: string) => void;
  /** Bring the cleared workout card back. */
  restoreWorkout: (dateKey: string) => void;
  /**
   * The day's front card when the person swiped the workout in front, or `null` for the meal.
   * Stored with the day's ticks; logging or unlogging a meal clears it.
   */
  setWorkoutFront: (dateKey: string, pin: { mealId: string | null; due: boolean } | null) => void;
}

const PlanContext = createContext<PlanValue | null>(null);

/**
 * Ticks name meal and exercise ids from the plan they were made against. A new plan has new ids
 * and workouts, so drop anything from today forward that the new week does not contain; otherwise
 * a fresh plan opens partly ticked.
 */
function pruneTicks(ticks: TicksByDate, plan: Plan, today: string): TicksByDate {
  // Every week the plan has held, not just the newest one: a tick names a meal from the week it
  // was made in, and a plan that starts next Monday must not drop this week's ticks.
  const held = [...plan.days, ...(plan.versions ?? []).flatMap((v) => v.days)];
  const mealIds = new Set(held.flatMap((d) => d.meals.map((m) => m.id)));
  // Item ids carry their meal inside them, so one set built from the plan prunes every date —
  // an item's words changed and the tick crossed nothing that is still on any plate.
  const mealItemIds = new Set(held.flatMap((d) => d.meals.flatMap((m) => mealAllItemIds(m))));
  let changed = false;
  const next: TicksByDate = {};
  for (const [key, t] of Object.entries(ticks)) {
    const meals = t.meals.filter((id) => mealIds.has(id));
    const mealItems = (t.mealItems ?? []).filter((id) => mealItemIds.has(id));
    // Past days are history: leave their exercise ticks and a cleared card alone.
    const ahead = key >= today;
    const index = weekdayIndex(key);
    const ids = new Set(dayWorkoutItems(planDayOn(plan, key), index).map((i) => i.id));
    const exercises = ahead ? t.exercises.filter((id) => ids.has(id)) : t.exercises;
    const workoutCleared = ahead ? undefined : t.workoutCleared;
    if (
      meals.length !== t.meals.length ||
      mealItems.length !== (t.mealItems ?? []).length ||
      exercises.length !== t.exercises.length ||
      workoutCleared !== t.workoutCleared
    ) {
      changed = true;
    }
    if (meals.length || mealItems.length || exercises.length || workoutCleared || t.workoutFront) {
      next[key] = {
        meals,
        exercises,
        ...(mealItems.length ? { mealItems } : {}),
        ...(workoutCleared ? { workoutCleared: true } : {}),
        ...(t.workoutFront ? { workoutFront: t.workoutFront } : {}),
      };
    }
  }
  return changed ? next : ticks;
}

/**
 * The plan belongs to the account; the device keeps a copy for first render and offline fallback.
 * Signed in, Firestore is the truth and every change is written back. Signed out, the device is
 * all there is.
 */
export function PlanProvider({ children }: { children: React.ReactNode }) {
  const { user, demoMode } = useAuth();
  const uid = demoMode ? null : user?.uid ?? null;
  const [ready, setReady] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [ticks, setTicks] = useState<TicksByDate>({});
  /** The in-flight read; writes wait on it so a plan applied seconds after launch isn't lost. */
  const loading = useRef<Promise<void> | null>(null);
  /** A write that beat the read must win: the stored copy is older than what's on screen. */
  const dirty = useRef(false);
  /** The plan as it stands, for the cloud listeners that need it without re-subscribing. */
  const planRef = useRef<Plan | null>(null);
  /** The account has answered about the plan, and whether it has one. */
  const cloudAnswered = useRef(false);
  const cloudHasPlan = useRef(false);

  const persist = useCallback(async (key: string, value: unknown) => {
    await loading.current;
    try {
      await AsyncStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage full or unavailable: the value stays in memory for this session.
    }
  }, []);

  /** Writes the plan to the account, so another phone finds it there. */
  const pushPlan = useCallback(
    (p: Plan) => {
      if (!uid || !getFirebaseApp()) return;
      setDoc(doc(getFirestore(), "users", uid, "plans", PLAN_DOC), { plan: firestorable(p) }, { merge: true }).catch(
        warn("plan write")
      );
    },
    [uid]
  );

  /** Writes the ticks to the account. The document holds nothing but `ticks`, so it replaces
   *  the whole field: a merge would leave a deleted key (an untick, a cleared pin) alive in the
   *  cloud, and the next snapshot would put it back on screen. */
  const pushTicks = useCallback(
    (t: TicksByDate) => {
      if (!uid || !getFirebaseApp()) return;
      const account: TicksByDate = {};
      for (const [dateKey, day] of Object.entries(t)) {
        // The deck's front is a device preference, not account data: it lives in local storage.
        const rest = { ...day };
        delete rest.workoutFront;
        account[dateKey] = rest;
      }
      setDoc(doc(getFirestore(), "users", uid, "plans", TICKS_DOC), { ticks: firestorable(account) }).catch(
        warn("ticks write")
      );
    },
    [uid]
  );

  useEffect(() => {
    let alive = true;
    const load = (async () => {
      try {
        const [p, t, owner] = await Promise.all([
          AsyncStorage.getItem(PLAN_KEY),
          AsyncStorage.getItem(TICKS_KEY),
          AsyncStorage.getItem(OWNER_KEY),
        ]);
        if (!alive || dirty.current) return;
        // A plan stored for another account isn't this person's. Leave it where it is — that
        // account may sign back in — and let the cloud say what this one has.
        const mine = !uid || !owner || owner === uid;
        // Read legacy shapes forward: a plan written as one meal per bullet, a workout as one
        // boolean per day, and imported text with empty annotations. Rows fold back into slots,
        // names are tidied, and a ticked session hands its tick to every exercise.
        const stored = p && mine ? repairPlan(JSON.parse(p) as Plan) : null;
        const localTicks = t && mine ? migrateTicks(JSON.parse(t) as Record<string, StoredDayTicks>, stored) : null;
        if (stored && !cloudHasPlan.current) {
          planRef.current = stored;
          setPlan(stored);
        }
        if (localTicks && !cloudHasPlan.current) {
          setTicks(localTicks);
        }
        // The account may have answered "no plan" before this read finished. A plan that only
        // exists here belongs to the account, so it goes up now rather than waiting for a
        // second look.
        if (stored && uid && cloudAnswered.current && !cloudHasPlan.current) {
          pushPlan(stored);
          if (localTicks) pushTicks(localTicks);
          void persist(OWNER_KEY, uid);
        }
      } catch {
        // Corrupt or unavailable storage: start empty rather than crash.
      } finally {
        if (alive) setReady(true);
      }
    })();
    loading.current = load;
    return () => {
      alive = false;
    };
    // The account is part of the read: a different account means a different plan.
  }, [uid, persist, pushPlan, pushTicks]);

  /**
   * The account's copy of the plan, read once and kept in step. The first cloud answer wins; an
   * offline plan is pushed up the first time the cloud reports none, so nothing is lost or
   * duplicated.
   */
  useEffect(() => {
    if (!uid || !getFirebaseApp()) return;
    let alive = true;
    const db = getFirestore();
    const unsubPlan = onSnapshot(
      doc(db, "users", uid, "plans", PLAN_DOC),
      (snap) => {
        if (!alive) return;
        cloudAnswered.current = true;
        const d = snap.data() as { plan?: Plan } | undefined;
        if (!d?.plan) {
          // The account has no plan: a plan made on this device belongs to it.
          const local = planRef.current;
          if (local) {
            pushPlan(local);
            void persist(OWNER_KEY, uid);
          }
          return;
        }        cloudHasPlan.current = true;
        const stored = repairPlan(d.plan);
        planRef.current = stored;
        setPlan(stored);
        void persist(PLAN_KEY, stored);
        void persist(OWNER_KEY, uid);
      },
      warn("plan read")
    );
    const unsubTicks = onSnapshot(
      doc(db, "users", uid, "plans", TICKS_DOC),
      (snap) => {
        if (!alive) return;
        // A local write is already on screen; its own snapshot would only repeat it.
        if (snap.metadata.hasPendingWrites) return;
        const d = snap.data() as { ticks?: Record<string, StoredDayTicks> } | undefined;
        if (!d?.ticks) return;
        const next = migrateTicks(d.ticks, planRef.current);
        // The deck's front is a device preference, never account data: an old pin in the
        // document must not move the cards here. Keep only the pins this device already holds.
        for (const day of Object.values(next)) delete day.workoutFront;
        setTicks((prev) => {
          const merged = { ...next };
          for (const [dateKey, day] of Object.entries(prev)) {
            const remote = merged[dateKey];
            if (remote && day.workoutFront) {
              merged[dateKey] = { ...remote, workoutFront: day.workoutFront };
            }
          }
          void persist(TICKS_KEY, merged);
          return merged;
        });
      },
      warn("ticks read")
    );
    return () => {
      alive = false;
      unsubPlan();
      unsubTicks();
    };
  }, [uid, persist, pushPlan]);

  const savePlan = useCallback(
    (p: Plan) => {
      dirty.current = true;
      planRef.current = p;
      setPlan(p);
      setTicks((prev) => {
        const next = pruneTicks(prev, p, todayKey());
        if (next !== prev) {
          void persist(TICKS_KEY, next);
          pushTicks(next);
        }
        return next;
      });
      void persist(OWNER_KEY, uid ?? "local");
      pushPlan(p);
      return persist(PLAN_KEY, p);
    },
    [persist, pushPlan, pushTicks, uid]
  );

  const clearPlan = useCallback(() => {
    dirty.current = true;
    planRef.current = null;
    setPlan(null);
    setTicks({});
    AsyncStorage.multiRemove([PLAN_KEY, TICKS_KEY, OWNER_KEY]).catch(() => {});
    if (!uid || !getFirebaseApp()) return;
    const db = getFirestore();
    deleteDoc(doc(db, "users", uid, "plans", PLAN_DOC)).catch(warn("plan delete"));
    deleteDoc(doc(db, "users", uid, "plans", TICKS_DOC)).catch(warn("ticks delete"));
  }, [uid]);

  const updateTicks = useCallback(
    (fn: (prev: TicksByDate) => TicksByDate) => {
      setTicks((prev) => {
        const next = fn(prev);
        void persist(TICKS_KEY, next);
        pushTicks(next);
        return next;
      });
    },
    [persist, pushTicks]
  );

  /** The day's ticks, filled in from whatever shape the last write left behind. */
  const dayTicks = (prev: TicksByDate, dateKey: string) =>
    prev[dateKey] ?? { meals: [], exercises: [] };

  /**
   * Tick or untick a whole plate. Ticking writes the meal id (the mark counts and other screens
   * read) plus every item id; unticking clears both. If the plan is gone by write time, only the
   * meal id flips.
   */
  const toggleMeal = useCallback(
    (dateKey: string, mealId: string) =>
      updateTicks((prev) => {
        const cur = dayTicks(prev, dateKey);
        const meal = planDayOn(planRef.current, dateKey)?.meals.find((m) => m.id === mealId);
        const ids = meal ? mealAllItemIds(meal) : [];
        const logged = cur.meals.includes(mealId);
        const meals = logged ? cur.meals.filter((id) => id !== mealId) : [...cur.meals, mealId];
        const mealItems = logged
          ? (cur.mealItems ?? []).filter((id) => mealIdOfItem(id) !== mealId)
          : [...new Set([...(cur.mealItems ?? []), ...ids])];
        const next = { ...cur, meals, mealItems };
        // Logging or unlogging a meal hands the deck back to the meal card. The workout only
        // leads again once every meal is ticked — a fact frontCard reads from the ticks.
        delete next.workoutFront;
        return { ...prev, [dateKey]: next };
      }),
    [updateTicks]
  );

  /**
   * Tick one item. Crossing the last completes the meal and writes the meal id; un-crossing any
   * item clears it. A meal ticked whole by an older build has no item ids, so the first un-cross
   * hands the tick to the other items before clearing one.
   */
  const toggleMealItem = useCallback(
    (dateKey: string, itemId: string) =>
      updateTicks((prev) => {
        const cur = dayTicks(prev, dateKey);
        const items = cur.mealItems ?? [];
        const mealId = mealIdOfItem(itemId);
        const meal = planDayOn(planRef.current, dateKey)?.meals.find((m) => m.id === mealId);
        let next: DayTicks;
        if (!meal) {
          // The id survives without its meal: flip the mark itself and let pruning have the rest.
          const mealItems = items.includes(itemId) ? items.filter((id) => id !== itemId) : [...items, itemId];
          next = { ...cur, mealItems };
        } else {
          const all = mealAllItemIds(meal);
          if (items.includes(itemId)) {
            const mealItems = items.filter((id) => id !== itemId);
            next = { ...cur, meals: cur.meals.filter((id) => id !== mealId), mealItems };
          } else {
            // An older build's whole-plate tick: the plate was ticked as it stood, so every other
            // item is marked, then this one is cleared from a properly counted plate.
            const wasLegacy = cur.meals.includes(mealId) && !all.some((id) => items.includes(id));
            const mealItems = wasLegacy
              ? all.filter((id) => id !== itemId)
              : [...items, itemId];
            const complete = all.length > 0 && all.every((id) => mealItems.includes(id));
            const meals = complete
              ? cur.meals.includes(mealId)
                ? cur.meals
                : [...cur.meals, mealId]
              : cur.meals.filter((id) => id !== mealId);
            next = { ...cur, meals, mealItems };
          }
        }
        // A plate tap logs (or unlogs) part of a meal, so it too hands the deck back to the meal
        // card — the same rule as the whole-plate Log meal button.
        delete next.workoutFront;
        return { ...prev, [dateKey]: next };
      }),
    [updateTicks]
  );

  const toggleExercise = useCallback(
    (dateKey: string, exerciseId: string) =>
      updateTicks((prev) => {
        const cur = dayTicks(prev, dateKey);
        const removing = cur.exercises.includes(exerciseId);
        const exercises = removing
          ? cur.exercises.filter((i) => i !== exerciseId)
          : [...cur.exercises, exerciseId];
        const next = { ...cur, exercises };
        // Unticking means the session is open again, so Home can show the card it cleared.
        if (removing) delete next.workoutCleared;
        return { ...prev, [dateKey]: next };
      }),
    [updateTicks]
  );

  const clearWorkout = useCallback(
    (dateKey: string) =>
      updateTicks((prev) => {
        const cur = dayTicks(prev, dateKey);
        const next = { ...cur, workoutCleared: true };
        delete next.workoutFront;
        return { ...prev, [dateKey]: next };
      }),
    [updateTicks]
  );

  const restoreWorkout = useCallback(
    (dateKey: string) =>
      updateTicks((prev) => {
        const cur = dayTicks(prev, dateKey);
        const next = { ...cur };
        delete next.workoutCleared;
        return { ...prev, [dateKey]: next };
      }),
    [updateTicks]
  );

  const setWorkoutFront = useCallback(
    (dateKey: string, pin: { mealId: string | null; due: boolean } | null) =>
      updateTicks((prev) => {
        const cur = dayTicks(prev, dateKey);
        const next = { ...cur };
        if (pin) next.workoutFront = pin;
        else delete next.workoutFront;
        return { ...prev, [dateKey]: next };
      }),
    [updateTicks]
  );

  const value = useMemo(
    () => ({
      ready,
      plan,
      ticks,
      savePlan,
      clearPlan,
      toggleMeal,
      toggleMealItem,
      toggleExercise,
      clearWorkout,
      restoreWorkout,
      setWorkoutFront,
    }),
    [ready, plan, ticks, savePlan, clearPlan, toggleMeal, toggleMealItem, toggleExercise, clearWorkout, restoreWorkout, setWorkoutFront]
  );
  return <PlanContext.Provider value={value}>{children}</PlanContext.Provider>;
}

export function usePlan(): PlanValue {
  const v = useContext(PlanContext);
  if (!v) throw new Error("usePlan must be used inside PlanProvider");
  return v;
}
