import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from "@react-native-firebase/firestore";
import {
  DEFAULT_PROFILE,
  MEAL_TIMES_DEFAULT,
  profileFromDoc,
  bodyToDoc,
  type ProfileDoc,
  type UserProfile,
} from "@/data/profile";
import { DISH_BY_ID, slotForNow, type Dish } from "@/data/meals";
import { getFirebaseApp } from "@/lib/firebase";
import type { AppUser } from "@/auth/AuthContext";
import { estimateMeal } from "@/lib/nutrition-estimator";
import { normalizeSleepGoal } from "@/lib/sleep-time";

export type { UserProfile } from "@/data/profile";

/** A dish for today. `logId` is set while it is logged — it is what "un-log" deletes. */
export type PlannedMeal = Dish & { done: boolean; logId?: string; /** Epoch ms the log was written, for "9:00 AM" style captions. */ loggedAt?: number };

export type LogSource = "catalog" | "barcode" | "search" | "manual";

export interface CustomFoodInput {
  title: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  slot?: string;
  photoURL?: string | null;
  source: Exclude<LogSource, "catalog">;
  date?: string;
  /** When it was eaten. Omitted for a log written now. */
  at?: number;
}

export interface WeightEntry {
  date: string;
  kg: number;
}

/** One water log. `at` is the epoch ms it was written — 0 for very old writes without one. */
export interface WaterEntry {
  date: string;
  ml: number;
  at: number;
}

export interface DayTotals {
  date: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** One logged food, exactly as stored in users/{uid}/mealLogs. */
interface LogRecord {
  id: string;
  date: string;
  createdAt: number;
  slot: string;
  dishId?: string;
  servings: number;
  title: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  photoURL: string | null;
  source: LogSource;
}

type NewLog = Omit<LogRecord, "id" | "date" | "createdAt">;

/**
 * A removed diary entry kept whole so Undo restores it under the same document id and clock; the
 * receipt does not invent a new time for a restored food.
 */
export type RemovedMeal = LogRecord;

/** The fields a person can correct on a food they already logged. */
export type LogEdit = Pick<LogRecord, "title" | "kcal" | "protein" | "carbs" | "fat">;

/** A log write may also carry the date and slot, which is how a moved entry changes pages. */
type LogPatch = Partial<LogEdit> & { date?: string; slot?: string };

interface NutritionValue {
  /** Local YYYY-MM-DD. Rolls over at midnight and when the app returns to the foreground. */
  today: string;
  meals: PlannedMeal[];
  profile: UserProfile;
  /** False until the saved profile has loaded, so returning users never flash the onboarding. */
  profileReady: boolean;
  toggleMeal: (id: string) => void;
  saveProfile: (p: UserProfile) => void;
  /** Log one catalog dish (optionally scaled). Logging a planned dish in its own slot ticks it on Home. */
  logDish: (dish: Dish, opts?: { slot?: string; servings?: number; date?: string; at?: number }) => void;
  /** Returns the new log's id so an assistant receipt can offer an exact undo. */
  logCustomFood: (input: CustomFoodInput) => string | null;
  /** Take a logged food out; it comes back whole so the receipt's Undo can put it back. */
  removeLoggedMeal: (id: string) => RemovedMeal | null;
  /** Write a removed food back exactly as it was — same id, same time, same plate. */
  restoreLoggedMeal: (meal: RemovedMeal) => void;
  /** Correct a logged food in place: name, calories and macros. */
  updateLoggedMeal: (id: string, patch: LogEdit) => void;
  /** Re-file entries under another day and/or meal of the diary, keeping their contents and times. */
  moveLoggedMeals: (ids: string[], date: string, slot?: string) => void;
  waterTodayMl: number;
  /** Water logged on any day inside the history window (ml). */
  waterFor: (date: string) => number;
  /** The individual water logs on a day, oldest first — timestamps place them on Analyze's ring. */
  waterEventsFor: (date: string) => WaterEntry[];
  /** What was logged on any day inside the history window, oldest first. */
  mealsFor: (date: string) => PlannedMeal[];
  logWater: (ml: number) => void;
  /** Take back the latest matching glass logged today. */
  removeWater: (ml: number) => void;
  /** Latest logged glass, for screens that animate a pour. Changes on every log. */
  lastWaterLog: { ml: number; at: number } | null;
  /** Newest first. */
  weights: WeightEntry[];
  logWeight: (kg: number) => void;
  /** Takes today's weigh-in back out entirely. */
  removeWeightToday: () => void;
  /** Days with at least one log inside the history window, ascending. Drives Analyze. */
  history: DayTotals[];
  /** Consecutive logged days. A day that isn't over yet never breaks the streak. */
  streak: number;
  /** Size of the history window in days — `streak` can't exceed it. */
  historyDays: number;
}

const NutritionContext = createContext<NutritionValue | null>(null);

/**
 * History window. Every cold start re-reads it, so this is a Firestore-quota decision: 30 days
 * is about 120 reads, inside the Spark plan.
 */
export const HISTORY_DAYS = 30;

/**
 * There is no built-in meal plan. A plan exists only if the user pastes or builds one (see
 * data/plan-context); `meals` is just what was logged today.
 */
const NO_PLAN: Dish[] = [];

export function todayKey(d = new Date()): string {
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Parse a YYYY-MM-DD key at local noon — immune to DST shifts. */
function fromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 12);
}

function daysAgoKey(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return todayKey(d);
}

/** Current local day key, refreshed at midnight and whenever the app is foregrounded. */
function useToday(): string {
  const [key, setKey] = useState(() => todayKey());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2);
      timer = setTimeout(() => {
        setKey(todayKey());
        schedule();
      }, next.getTime() - now.getTime());
    };
    schedule();
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      setKey(todayKey());
      if (timer) clearTimeout(timer);
      schedule();
    });
    return () => {
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, []);
  return key;
}

export function computeStreak(loggedDates: ReadonlySet<string>, today: string): number {
  const cursor = fromKey(today);
  // Today may not have a log yet — that's "not over", not "broken".
  if (!loggedDates.has(today)) cursor.setDate(cursor.getDate() - 1);
  let n = 0;
  while (loggedDates.has(todayKey(cursor))) {
    n += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return n;
}

function logToMeal(l: LogRecord): PlannedMeal {
  const dish = l.dishId ? DISH_BY_ID.get(l.dishId) : undefined;
  return {
    id: l.id,
    label: l.slot,
    title: l.title,
    kcal: l.kcal,
    protein: l.protein,
    carbs: l.carbs,
    fat: l.fat,
    time: dish?.time,
    image: dish?.image ?? (l.photoURL ? { uri: l.photoURL } : undefined),
    tags: dish?.tags ?? [],
    done: true,
    logId: l.id,
    loggedAt: l.createdAt,
  };
}

function buildDerived(plan: Dish[], logs: LogRecord[], today: string) {
  const todays = logs.filter((l) => l.date === today).sort((a, b) => a.createdAt - b.createdAt);

  // A log "ticks" a planned dish only when it is that dish, in that slot, at one serving.
  const claimed = new Set<string>();
  const planned: PlannedMeal[] = plan.map((d) => {
    const hit = todays.find(
      (l) =>
        l.source === "catalog" &&
        l.dishId === d.id &&
        l.slot === d.label &&
        l.servings === 1 &&
        !claimed.has(l.id)
    );
    if (hit) claimed.add(hit.id);
    return { ...d, done: !!hit, logId: hit?.id };
  });

  // Everything else that was logged today still deserves to show up.
  const extras: PlannedMeal[] = todays.filter((l) => !claimed.has(l.id)).map(logToMeal);

  const byDate = new Map<string, DayTotals>();
  for (const l of logs) {
    const cur = byDate.get(l.date) ?? { date: l.date, kcal: 0, protein: 0, carbs: 0, fat: 0 };
    cur.kcal += l.kcal;
    cur.protein += l.protein;
    cur.carbs += l.carbs;
    cur.fat += l.fat;
    byDate.set(l.date, cur);
  }
  const history = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));

  return {
    meals: [...planned, ...extras],
    history,
    streak: computeStreak(new Set(byDate.keys()), today),
  };
}

interface Source {
  profile: UserProfile;
  profileReady: boolean;
  logs: LogRecord[];
  waterLogs: WaterEntry[];
  weights: WeightEntry[];
  saveProfile: (p: UserProfile) => void;
  addLog: (l: NewLog, date?: string, restore?: { id: string; createdAt: number }, at?: number) => string | null;
  removeLog: (id: string) => void;
  updateLog: (id: string, patch: LogPatch) => void;
  addWater: (ml: number) => void;
  removeWater: (ml: number) => void;
  addWeight: (kg: number) => void;
  removeWeightToday: () => void;
}

/** Shared derivation + API surface. Local and cloud modes only differ in where `Source` comes from. */
function Provide({
  today,
  source,
  children,
}: {
  today: string;
  source: Source;
  children: React.ReactNode;
}) {
  const plan = NO_PLAN;
  const derived = buildDerived(plan, source.logs, today);

  // Publish each pour so any screen can show "+N ml" without reading the water log.
  const [lastWaterLog, setLastWaterLog] = useState<{ ml: number; at: number } | null>(null);
  const logWater = (ml: number) => {
    source.addWater(ml);
    setLastWaterLog({ ml, at: Date.now() });
  };

  // Totals stay the public shape; the ring also wants when each glass was logged.
  const waterByDate = source.waterLogs.reduce<Record<string, number>>((acc, w) => {
    acc[w.date] = (acc[w.date] ?? 0) + w.ml;
    return acc;
  }, {});

  const toggleMeal = (id: string) => {
    const meal = derived.meals.find((m) => m.id === id);
    if (!meal) return;
    if (meal.logId) {
      source.removeLog(meal.logId);
      return;
    }
    const dish = plan.find((d) => d.id === id);
    if (dish) {
      source.addLog({
        slot: dish.label,
        dishId: dish.id,
        servings: 1,
        title: dish.title,
        kcal: dish.kcal,
        protein: dish.protein,
        carbs: dish.carbs,
        fat: dish.fat,
        photoURL: null,
        source: "catalog",
      });
    }
  };

  const logDish: NutritionValue["logDish"] = (dish, opts) => {
    const servings = opts?.servings ?? 1;
    source.addLog(
      {
        slot: opts?.slot ?? dish.label,
        dishId: dish.id,
        servings,
        title: servings === 1 ? dish.title : `${dish.title} ×${servings}`,
        kcal: Math.round(dish.kcal * servings),
        protein: Math.round(dish.protein * servings),
        carbs: Math.round(dish.carbs * servings),
        fat: Math.round(dish.fat * servings),
        photoURL: null,
        source: "catalog",
      },
      opts?.date,
      undefined,
      opts?.at,
    );
  };

  const value: NutritionValue = {
    today,
    meals: derived.meals,
    profile: source.profile,
    profileReady: source.profileReady,
    toggleMeal,
    saveProfile: source.saveProfile,
    logDish,
    logCustomFood: (input) => {
      const fallback = input.kcal > 0 ? null : estimateMeal(input.title.replace(/^(Breakfast|Lunch|Snack|Dinner)\s*:\s*/i, ""));
      return source.addLog({
        slot: input.slot ?? slotForNow(),
        servings: 1,
        title: input.title,
        kcal: Math.round(input.kcal > 0 ? input.kcal : fallback?.kcal ?? 0),
        protein: input.kcal > 0 ? input.protein : fallback?.protein ?? input.protein,
        carbs: input.kcal > 0 ? input.carbs : fallback?.carbs ?? input.carbs,
        fat: input.kcal > 0 ? input.fat : fallback?.fat ?? input.fat,
        photoURL: input.photoURL ?? null,
        source: input.source,
      }, input.date, undefined, input.at);
    },
    removeLoggedMeal: (id) => {
      const removed = source.logs.find((l) => l.id === id) ?? null;
      source.removeLog(id);
      return removed;
    },
    restoreLoggedMeal: (meal) => {
      const { id, date, createdAt, ...fields } = meal;
      source.addLog(fields, date, { id, createdAt });
    },
    updateLoggedMeal: source.updateLog,
    moveLoggedMeals: (ids, date, slot) => {
      // One patch per entry: local and cloud sources both merge it into the stored log.
      for (const id of ids) source.updateLog(id, slot ? { date, slot } : { date });
    },
    waterTodayMl: waterByDate[today] ?? 0,
    /** Water logged on any day inside the history window (ml). */
    waterFor: (date) => waterByDate[date] ?? 0,
    waterEventsFor: (date) =>
      source.waterLogs
        .filter((w) => w.date === date && w.at > 0)
        .sort((a, b) => a.at - b.at),
    mealsFor: (date) =>
      source.logs
        .filter((l) => l.date === date)
        .sort((a, b) => a.createdAt - b.createdAt)
        .map(logToMeal),
    logWater,
    removeWater: (ml) => {
      source.removeWater(ml);
      setLastWaterLog((v) => (v?.ml === ml ? null : v));
    },
    lastWaterLog,
    weights: source.weights,
    logWeight: source.addWeight,
    removeWeightToday: source.removeWeightToday,
    history: derived.history,
    streak: derived.streak,
    historyDays: HISTORY_DAYS,
  };

  return <NutritionContext.Provider value={value}>{children}</NutritionContext.Provider>;
}

const LOCAL_PROFILE_KEY = "noeur.profile.v1";

function newLocalId(): string {
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Demo mode (no backend): same UI, state lives in memory and starts empty — no invented numbers. */
function LocalNutrition({ children }: { children: React.ReactNode }) {
  const today = useToday();
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [profileReady, setProfileReady] = useState(false);
  const [logs, setLogs] = useState<LogRecord[]>([]);
  const [water, setWater] = useState<WaterEntry[]>([]);
  const [weights, setWeights] = useState<WeightEntry[]>([]);

  // Demo mode keeps the profile on this device so onboarding is asked once, not every launch.
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(LOCAL_PROFILE_KEY)
      .then((raw) => {
        if (alive && raw) setProfile({ ...DEFAULT_PROFILE, ...(JSON.parse(raw) as Partial<UserProfile>) });
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setProfileReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const source: Source = {
    profile,
    profileReady,
    logs,
    waterLogs: water,
    weights,
    saveProfile: (p) => {
      setProfile(p);
      AsyncStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(p)).catch(() => {});
    },
    addLog: (l, date, restore, at) => {
      // The id is minted here so the caller (and an assistant receipt) can act on the new row
      // before a state update has flushed.
      const id = restore?.id ?? newLocalId();
      setLogs((prev) => [
        ...prev,
        {
          ...l,
          id,
          date: date ?? todayKey(),
          createdAt: restore?.createdAt ?? at ?? Date.now(),
        },
      ]);
      return id;
    },
    removeLog: (id) => setLogs((prev) => prev.filter((l) => l.id !== id)),
    updateLog: (id, patch) => setLogs((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l))),
    addWater: (ml) => setWater((prev) => [...prev, { date: todayKey(), ml, at: Date.now() }]),
    removeWater: (ml) =>
      setWater((prev) => {
        const at = prev.findLastIndex((w) => w.date === todayKey() && w.ml === ml);
        return at < 0 ? prev : [...prev.slice(0, at), ...prev.slice(at + 1)];
      }),
    addWeight: (kg) =>
      setWeights((prev) =>
        [{ date: todayKey(), kg }, ...prev.filter((w) => w.date !== todayKey())].sort((a, b) =>
          a.date < b.date ? 1 : -1
        )
      ),
    removeWeightToday: () => setWeights((prev) => prev.filter((w) => w.date !== todayKey())),
  };

  return (
    <Provide today={today} source={source}>
      {children}
    </Provide>
  );
}

interface LogDoc {
  date?: string;
  slot?: string;
  dishId?: string;
  servings?: number;
  title?: string;
  kcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  photoURL?: string | null;
  source?: LogSource;
  /** A server timestamp, or the epoch ms an undo put back. */
  createdAt?: number | { toMillis?: () => number } | null;
}

function warn(what: string) {
  return (e: unknown) => {
    // Offline writes queue and never reject; a rejection means rules/permission trouble.
    if (__DEV__) console.warn(`[nutrition] ${what} failed`, e);
  };
}

/**
 * Cloud mode: one live window over mealLogs (the last HISTORY_DAYS days) feeds today's meals,
 * history and the streak from a single listener. Logs are append-only; un-logging deletes the doc.
 */
function CloudNutrition({ user, children }: { user: AppUser; children: React.ReactNode }) {
  const today = useToday();
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [profileReady, setProfileReady] = useState(false);
  const [logs, setLogs] = useState<LogRecord[]>([]);
  // Mirror writes in state at once: snapshots can lag behind adds and still carry removed docs.
  // A removal drops out here, an add arrives with its pre-minted id and retires its stand-in.
  // Without this, un-logging a ticked meal flashed a ghost entry for a snapshot's roundtrip.
  const pendingRemovals = useRef<Set<string>>(new Set());
  const pendingAdds = useRef<Map<string, LogRecord>>(new Map());
  const pendingEdits = useRef<Map<string, LogPatch>>(new Map());
  const [waterLogs, setWaterLogs] = useState<WaterEntry[]>([]);
  const [weights, setWeights] = useState<WeightEntry[]>([]);

  useEffect(() => {
    if (!getFirebaseApp()) return;
    return onSnapshot(
      doc(getFirestore(), "users", user.uid),
      (snap) => {
        const d = snap.data() as ProfileDoc | undefined;
        if (d) setProfile((prev) => profileFromDoc(prev, d));
        setProfileReady(true);
      },
      (e) => {
        warn("profile listener")(e);
        setProfileReady(true);
      }
    );
  }, [user.uid]);

  useEffect(() => {
    if (!getFirebaseApp()) return;
    const db = getFirestore();
    const unsubLogs = onSnapshot(
      query(
        collection(db, "users", user.uid, "mealLogs"),
        where("date", ">=", daysAgoKey(HISTORY_DAYS - 1))
      ),
      (snap) => {
        const here = new Set<string>();
        const list: LogRecord[] = [];
        snap.forEach((docSnap) => {
          here.add(docSnap.id);
          // A removal that hasn't reached the server yet keeps the doc out of the list.
          if (pendingRemovals.current.has(docSnap.id)) return;
          const d = docSnap.data({ serverTimestamps: "estimate" }) as LogDoc;
          if (!d.date) return;
          const edit = pendingEdits.current.get(docSnap.id);
          const created =
            typeof d.createdAt === "number" ? d.createdAt : d.createdAt?.toMillis?.();
          const record: LogRecord = {
            id: docSnap.id,
            date: d.date,
            createdAt: created ?? Date.now(),
            slot: d.slot ?? slotForNow(),
            dishId: d.dishId,
            servings: d.servings ?? 1,
            title: d.title ?? "Logged food",
            kcal: d.kcal ?? 0,
            protein: d.protein ?? 0,
            carbs: d.carbs ?? 0,
            fat: d.fat ?? 0,
            photoURL: d.photoURL ?? null,
            source: d.source ?? "manual",
          };
          // The write hasn't landed yet, so the snapshot still has the old numbers. Keep the edit.
          if (edit) {
            const landed =
              (edit.title === undefined || record.title === edit.title) &&
              (edit.kcal === undefined || record.kcal === edit.kcal) &&
              (edit.protein === undefined || record.protein === edit.protein) &&
              (edit.carbs === undefined || record.carbs === edit.carbs) &&
              (edit.fat === undefined || record.fat === edit.fat) &&
              (edit.date === undefined || record.date === edit.date) &&
              (edit.slot === undefined || record.slot === edit.slot);
            if (landed) {
              pendingEdits.current.delete(docSnap.id);
            } else {
              Object.assign(record, edit);
            }
          }
          list.push(record);
        });
        // An add the snapshot now carries retires the local stand-in; one the server hasn't
        // taken yet keeps standing in. Removals the snapshot no longer shows are confirmed done.
        for (const [id, rec] of [...pendingAdds.current]) {
          if (here.has(id)) pendingAdds.current.delete(id);
          else list.push(rec);
        }
        for (const id of [...pendingRemovals.current]) {
          if (!here.has(id)) pendingRemovals.current.delete(id);
        }
        setLogs(list);
      },
      warn("mealLogs listener")
    );
    const unsubWater = onSnapshot(
      query(collection(db, "users", user.uid, "water"), where("date", ">=", daysAgoKey(13))),
      (snap) => {
        const entries: WaterEntry[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data({ serverTimestamps: "estimate" }) as {
            date?: string;
            ml?: number;
            createdAt?: { toMillis?: () => number } | null;
          };
          if (d.date) entries.push({ date: d.date, ml: d.ml ?? 0, at: d.createdAt?.toMillis?.() ?? 0 });
        });
        setWaterLogs(entries);
      },
      warn("water listener")
    );
    return () => {
      unsubLogs();
      unsubWater();
    };
  }, [user.uid, today]);

  useEffect(() => {
    if (!getFirebaseApp()) return;
    return onSnapshot(
      query(collection(getFirestore(), "users", user.uid, "weights"), orderBy("date", "desc"), limit(30)),
      (snap) => {
        const list: WeightEntry[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data() as { date?: string; kg?: number };
          if (d.date && typeof d.kg === "number") list.push({ date: d.date, kg: d.kg });
        });
        setWeights(list);
      },
      warn("weights listener")
    );
  }, [user.uid]);

  const source: Source = {
    profile,
    profileReady,
    logs,
    waterLogs,
    weights,
    saveProfile: (p) => {
      setProfile(p);
      if (!getFirebaseApp()) return;
      const data: Record<string, unknown> = {
        diet: p.diet,
        cuisine: p.cuisine,
        goal: p.goal,
        onboarded: p.onboarded ?? false,
        waterGoalMl: p.waterGoalMl ?? 2000,
        sleepGoalHours: normalizeSleepGoal(p.sleepGoalHours),
        stepsGoal: p.stepsGoal ?? null,
        reminders: p.reminders,
        mealTimes: p.mealTimes ?? MEAL_TIMES_DEFAULT,
        body: bodyToDoc(p),
        targets: {
          calories: p.targetCalories,
          protein: p.targetProtein,
          carbs: p.targetCarbs,
          fat: p.targetFat,
        },
        lastActiveAt: serverTimestamp(),
      };
      if (typeof p.photoURL === "string") data.photoURL = p.photoURL;
      // null persists "removed" so the Google photo doesn't come back on restart;
      // undefined leaves the field alone, keeping that fallback for people who never chose one.
      else if (p.photoURL === null) data.photoURL = null;
      if (typeof p.glassMl === "number") data.glassMl = p.glassMl;
      // null persists "no usual glass" so clearing it in Settings sticks.
      else if (p.glassMl === null) data.glassMl = null;
      setDoc(doc(getFirestore(), "users", user.uid), data, { merge: true }).catch(
        warn("saveProfile")
      );
    },
    addLog: (l, date, restore, at) => {
      if (!getFirebaseApp()) return null;
      // Mint the id on this device so the entry can stand in before the server answers; the
      // snapshot with the same id retires the stand-in. Undo reuses the id for the same document.
      const ref = restore
        ? doc(getFirestore(), "users", user.uid, "mealLogs", restore.id)
        : doc(collection(getFirestore(), "users", user.uid, "mealLogs"));
      const rec: LogRecord = {
        ...l,
        id: ref.id,
        date: date ?? todayKey(),
        createdAt: restore?.createdAt ?? at ?? Date.now(),
      };
      // The delete may still be in flight. The rewrite wins, and the removal flag must not keep
      // the returning entry hidden from the snapshots that arrive in between.
      pendingRemovals.current.delete(ref.id);
      pendingAdds.current.set(ref.id, rec);
      setLogs((prev) => [...prev, rec]);
      setDoc(ref, {
        date: rec.date,
        slot: l.slot,
        servings: l.servings,
        title: l.title,
        kcal: l.kcal,
        protein: l.protein,
        carbs: l.carbs,
        fat: l.fat,
        photoURL: l.photoURL,
        source: l.source,
        // Firestore rejects `undefined`, so dishId is only present for catalog dishes.
        ...(l.dishId ? { dishId: l.dishId } : {}),
        // Undo and a back-dated log keep their own clock; everything else stamps the server's.
        createdAt: restore
          ? Timestamp.fromMillis(restore.createdAt)
          : at != null
            ? Timestamp.fromMillis(at)
            : serverTimestamp(),
      }).catch((e) => {
        // A rejection is rules trouble, not offline queuing — the stand-in retires with it.
        warn("addLog")(e);
        pendingAdds.current.delete(ref.id);
        setLogs((prev) => prev.filter((l) => l.id !== ref.id));
      });
      return ref.id;
    },
    removeLog: (id) => {
      if (!getFirebaseApp()) return;
      // The entry leaves the list at once, and the id stays flagged until a snapshot no longer
      // carries it — an in-flight snapshot can never put a removed doc back.
      pendingRemovals.current.add(id);
      pendingAdds.current.delete(id);
      setLogs((prev) => prev.filter((l) => l.id !== id));
      deleteDoc(doc(getFirestore(), "users", user.uid, "mealLogs", id)).catch(warn("removeLog"));
    },
    updateLog: (id, patch) => {
      if (!getFirebaseApp()) return;
      pendingEdits.current.set(id, patch);
      const added = pendingAdds.current.get(id);
      if (added) pendingAdds.current.set(id, { ...added, ...patch });
      setLogs((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
      updateDoc(doc(getFirestore(), "users", user.uid, "mealLogs", id), patch).catch((e) => {
        warn("updateLog")(e);
        pendingEdits.current.delete(id);
      });
    },
    addWater: (ml) => {
      if (!getFirebaseApp()) return;
      addDoc(collection(getFirestore(), "users", user.uid, "water"), {
        date: todayKey(),
        ml,
        createdAt: serverTimestamp(),
      }).catch(warn("addWater"));
    },
    removeWater: (ml) => {
      if (!getFirebaseApp()) return;
      const db = getFirestore();
      getDocs(query(collection(db, "users", user.uid, "water"), where("date", "==", todayKey())))
        .then((snap) => {
          const matches: { id: string; at: number }[] = [];
          snap.forEach((d) => {
            const data = d.data() as { ml?: number; createdAt?: { toMillis?: () => number } | null };
            if (data.ml === ml) matches.push({ id: d.id, at: data.createdAt?.toMillis?.() ?? 0 });
          });
          const target = matches.sort((a, b) => b.at - a.at)[0];
          if (target) return deleteDoc(doc(db, "users", user.uid, "water", target.id));
          return undefined;
        })
        .catch(warn("removeWater"));
    },
    addWeight: (kg) => {
      if (!getFirebaseApp()) return;
      // Doc id = the day, so weighing in twice replaces instead of duplicating.
      setDoc(doc(getFirestore(), "users", user.uid, "weights", todayKey()), {
        date: todayKey(),
        kg,
        createdAt: serverTimestamp(),
      }).catch(warn("addWeight"));
    },
    removeWeightToday: () => {
      if (!getFirebaseApp()) return;
      deleteDoc(doc(getFirestore(), "users", user.uid, "weights", todayKey())).catch(warn("removeWeightToday"));
    },
  };

  return (
    <Provide today={today} source={source}>
      {children}
    </Provide>
  );
}

export function NutritionProvider({
  user,
  children,
}: {
  user: AppUser | null;
  children: React.ReactNode;
}) {
  // Branch on components, never on hooks: each path owns its subscriptions.
  if (user && getFirebaseApp()) {
    return <CloudNutrition user={user}>{children}</CloudNutrition>;
  }
  return <LocalNutrition>{children}</LocalNutrition>;
}

export function useNutrition(): NutritionValue {
  const ctx = useContext(NutritionContext);
  if (!ctx) throw new Error("useNutrition must be used within <NutritionProvider>");
  return ctx;
}
