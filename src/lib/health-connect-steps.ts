import { Platform, TurboModuleRegistry } from "react-native";

type HcModule = typeof import("react-native-health-connect");

let cached: HcModule | null | undefined;

function loadHc(): HcModule | null {
  if (Platform.OS !== "android") return null;
  if (cached !== undefined) return cached;
  // getEnforcing inside the package throws on a binary that was built without it.
  if (TurboModuleRegistry.get("HealthConnect") == null) {
    cached = null;
    return cached;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require("react-native-health-connect") as HcModule;
  } catch {
    cached = null;
  }
  return cached;
}

const PERMS = [
  { accessType: "read" as const, recordType: "Steps" as const },
  { accessType: "read" as const, recordType: "Distance" as const },
  { accessType: "read" as const, recordType: "ActiveCaloriesBurned" as const },
];

export type HcDay = { steps?: number; km?: number; burnedKcal?: number };

function dayKey(iso: string): string {
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function put(map: Record<string, HcDay>, iso: string, patch: HcDay) {
  const key = dayKey(iso);
  map[key] = { ...map[key], ...patch };
}

export async function healthConnectReady(): Promise<boolean> {
  const hc = loadHc();
  if (!hc) return false;
  try {
    const status = await hc.getSdkStatus();
    if (status !== hc.SdkAvailabilityStatus.SDK_AVAILABLE) return false;
    return await hc.initialize();
  } catch {
    return false;
  }
}

export async function requestHealthConnect(): Promise<boolean> {
  const hc = loadHc();
  if (!hc) return false;
  try {
    if (!(await healthConnectReady())) return false;
    const granted = await hc.requestPermission(PERMS);
    return granted.some((p) => "recordType" in p && p.recordType === "Steps" && p.accessType === "read");
  } catch {
    return false;
  }
}

export async function healthConnectHasSteps(): Promise<boolean> {
  const hc = loadHc();
  if (!hc) return false;
  try {
    if (!(await healthConnectReady())) return false;
    const granted = await hc.getGrantedPermissions();
    return granted.some((p) => "recordType" in p && p.recordType === "Steps" && p.accessType === "read");
  } catch {
    return false;
  }
}

/** Daily buckets from local midnight `from` up to `to`. Missing types are skipped. */
export async function readHealthConnectDays(from: Date, to: Date): Promise<Record<string, HcDay>> {
  const hc = loadHc();
  const out: Record<string, HcDay> = {};
  if (!hc) return out;
  try {
    if (!(await healthConnectReady())) return out;
    const granted = await hc.getGrantedPermissions();
    const can = (type: string) =>
      granted.some((p) => "recordType" in p && p.recordType === type && p.accessType === "read");
    const filter = { operator: "between" as const, startTime: from.toISOString(), endTime: to.toISOString() };
    const slicer = { period: "DAYS" as const, length: 1 };
    if (can("Steps")) {
      const groups = await hc.aggregateGroupByPeriod({ recordType: "Steps", timeRangeFilter: filter, timeRangeSlicer: slicer });
      for (const g of groups) {
        const n = g.result.COUNT_TOTAL;
        if (n > 0) put(out, g.startTime, { steps: n });
      }
    }
    if (can("Distance")) {
      const groups = await hc.aggregateGroupByPeriod({ recordType: "Distance", timeRangeFilter: filter, timeRangeSlicer: slicer });
      for (const g of groups) {
        const km = g.result.DISTANCE.inKilometers;
        if (km > 0) put(out, g.startTime, { km });
      }
    }
    if (can("ActiveCaloriesBurned")) {
      const groups = await hc.aggregateGroupByPeriod({
        recordType: "ActiveCaloriesBurned",
        timeRangeFilter: filter,
        timeRangeSlicer: slicer,
      });
      for (const g of groups) {
        const kcal = g.result.ACTIVE_CALORIES_TOTAL.inKilocalories;
        if (kcal > 0) put(out, g.startTime, { burnedKcal: kcal });
      }
    }
  } catch {
    return out;
  }
  return out;
}
