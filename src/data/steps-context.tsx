import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { LOCAL_KEYS } from "@/data/local-data";
import { todayKey, useNutrition } from "@/data/nutrition-context";
import { healthConnectHasSteps, healthConnectReady, readHealthConnectDays, requestHealthConnect, type HcDay } from "@/lib/health-connect-steps";
import {
  getBootSteps,
  getStepSensorPermission,
  isStepSensorAvailable,
  requestStepSensorPermission,
  stepCounterAvailable,
} from "@/lib/step-counter";
import { estimateWalk } from "@/lib/walk-energy";

export type WalkStatus = "loading" | "need-build" | "need-permission" | "ready" | "blocked";

export interface WalkDay {
  steps: number | null;
  km: number | null;
  burnedKcal: number | null;
  burnedEstimated: boolean;
}

interface SensorSnap {
  date: string;
  lastRaw: number | null;
  today: number;
  byDate: Record<string, number>;
}

const EMPTY_SNAP: SensorSnap = { date: "", lastRaw: null, today: 0, byDate: {} };

function applyRaw(snap: SensorSnap, date: string, raw: number): SensorSnap {
  const next: SensorSnap = { ...snap, byDate: { ...snap.byDate } };
  if (next.lastRaw == null) {
    next.date = date;
    next.lastRaw = raw;
    next.today = 0;
    next.byDate[date] = 0;
    return next;
  }
  const reboot = raw < next.lastRaw;
  const delta = reboot ? raw : raw - next.lastRaw;
  if (next.date !== date) {
    if (next.date) next.byDate[next.date] = next.today;
    next.date = date;
    next.today = Math.max(0, delta);
  } else {
    next.today = Math.max(0, next.today + delta);
  }
  next.lastRaw = raw;
  next.byDate[date] = next.today;
  return next;
}

function mergeDay(hc: HcDay | undefined, sensorSteps: number | undefined, heightCm?: number | null, weightKg?: number | null): WalkDay {
  const sensor = sensorSteps != null && sensorSteps > 0 ? sensorSteps : null;
  const hcSteps = hc?.steps != null && hc.steps > 0 ? hc.steps : null;
  const steps = hcSteps != null && sensor != null ? Math.max(hcSteps, sensor) : hcSteps ?? sensor;
  const estimated = steps != null ? estimateWalk(steps, heightCm, weightKg) : { km: null, burnedKcal: null };
  const km = hc?.km != null && hc.km > 0 ? hc.km : estimated.km;
  const fromHc = hc?.burnedKcal != null && hc.burnedKcal > 0;
  const burnedKcal = fromHc ? hc!.burnedKcal! : estimated.burnedKcal;
  return { steps, km, burnedKcal, burnedEstimated: !fromHc && burnedKcal != null };
}

interface StepsValue {
  status: WalkStatus;
  days: Record<string, WalkDay>;
  walkFor: (date: string) => WalkDay | null;
  connect: () => Promise<void>;
  refresh: () => Promise<void>;
}

const StepsContext = createContext<StepsValue | null>(null);

function warn(what: string) {
  return (e: unknown) => {
    if (__DEV__) console.warn(`[steps] ${what} failed`, e);
  };
}

export function StepsProvider({ children }: { children: React.ReactNode }) {
  const { profile, weights } = useNutrition();
  const heightCm = profile.heightCm;
  const weightKg = weights[0]?.kg ?? profile.weightKg;
  const [status, setStatus] = useState<WalkStatus>("loading");
  const [hcDays, setHcDays] = useState<Record<string, HcDay>>({});
  const [sensorDays, setSensorDays] = useState<Record<string, number>>({});
  const snapRef = useRef<SensorSnap>(EMPTY_SNAP);
  const persistReady = useRef(false);

  const days = useMemo(() => {
    const keys = new Set([...Object.keys(hcDays), ...Object.keys(sensorDays), todayKey()]);
    const next: Record<string, WalkDay> = {};
    for (const key of keys) next[key] = mergeDay(hcDays[key], sensorDays[key], heightCm, weightKg);
    return next;
  }, [hcDays, sensorDays, heightCm, weightKg]);

  const sampleSensor = useCallback(async () => {
    const raw = await getBootSteps();
    if (raw == null) return;
    snapRef.current = applyRaw(snapRef.current, todayKey(), raw);
    setSensorDays({ ...snapRef.current.byDate });
    if (persistReady.current) {
      AsyncStorage.setItem(LOCAL_KEYS.steps, JSON.stringify(snapRef.current)).catch(() => {});
    }
  }, []);

  const pullHealth = useCallback(async () => {
    const today = todayKey();
    const [y, m, d] = today.split("-").map(Number);
    const from = new Date(y, (m ?? 1) - 1, (d ?? 1) - 29, 0, 0, 0, 0);
    const to = new Date(y, (m ?? 1) - 1, d ?? 1, 23, 59, 59, 999);
    try {
      setHcDays(await readHealthConnectDays(from, to));
    } catch (e) {
      warn("health connect")(e);
    }
  }, []);

  const refresh = useCallback(async () => {
    await sampleSensor();
    await pullHealth();
  }, [pullHealth, sampleSensor]);

  const evaluateStatus = useCallback(async () => {
    if (!stepCounterAvailable) {
      const hc = await healthConnectReady().catch(() => false);
      setStatus(hc ? "need-permission" : "need-build");
      return;
    }
    const sensorOn = await isStepSensorAvailable();
    const sensorPerm = await getStepSensorPermission();
    const hcSteps = await healthConnectHasSteps();
    if (hcSteps || (sensorOn && sensorPerm.granted)) {
      setStatus("ready");
      return;
    }
    if (!sensorPerm.granted && !sensorPerm.canAskAgain && !hcSteps) {
      setStatus("blocked");
      return;
    }
    setStatus("need-permission");
  }, []);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(LOCAL_KEYS.steps)
      .then((raw) => {
        if (!alive || !raw) return;
        const parsed = JSON.parse(raw) as SensorSnap;
        if (parsed && typeof parsed === "object") {
          snapRef.current = { ...EMPTY_SNAP, ...parsed, byDate: parsed.byDate ?? {} };
          setSensorDays({ ...snapRef.current.byDate });
        }
      })
      .catch(() => {})
      .finally(() => {
        persistReady.current = true;
        if (!alive) return;
        void evaluateStatus();
        void refresh();
      });
    return () => {
      alive = false;
    };
  }, [evaluateStatus, refresh]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      void evaluateStatus().then(() => refresh());
    });
    return () => sub.remove();
  }, [evaluateStatus, refresh]);

  const connect = useCallback(async () => {
    await requestStepSensorPermission();
    await requestHealthConnect();
    await evaluateStatus();
    await refresh();
  }, [evaluateStatus, refresh]);

  const walkFor = useCallback((date: string) => days[date] ?? null, [days]);

  const value = useMemo<StepsValue>(
    () => ({ status, days, walkFor, connect, refresh }),
    [status, days, walkFor, connect, refresh],
  );
  return <StepsContext.Provider value={value}>{children}</StepsContext.Provider>;
}

export function useSteps(): StepsValue {
  const v = useContext(StepsContext);
  if (!v) throw new Error("useSteps must be used inside StepsProvider");
  return v;
}
