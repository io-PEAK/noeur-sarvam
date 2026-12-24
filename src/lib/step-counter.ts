import { requireOptionalNativeModule } from "expo-modules-core";

/** Local Expo module in `modules/step-counter`. Missing on binaries built before it shipped. */
interface StepCounterNative {
  isAvailable(): Promise<boolean>;
  getBootSteps(): Promise<number | null>;
  getPermissionsAsync(): Promise<{ granted: boolean; canAskAgain: boolean; status: string }>;
  requestPermissionsAsync(): Promise<{ granted: boolean; canAskAgain: boolean; status: string }>;
}

const native = requireOptionalNativeModule<StepCounterNative>("StepCounter");

export const stepCounterAvailable = native !== null;

export async function isStepSensorAvailable(): Promise<boolean> {
  if (!native) return false;
  try {
    return await native.isAvailable();
  } catch {
    return false;
  }
}

/** Cumulative steps since last boot, or null when the sensor never answered. */
export async function getBootSteps(): Promise<number | null> {
  if (!native) return null;
  try {
    const n = await native.getBootSteps();
    return typeof n === "number" && Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export async function getStepSensorPermission(): Promise<{ granted: boolean; canAskAgain: boolean }> {
  if (!native) return { granted: false, canAskAgain: false };
  try {
    const r = await native.getPermissionsAsync();
    return { granted: !!r.granted, canAskAgain: r.canAskAgain !== false };
  } catch {
    return { granted: false, canAskAgain: false };
  }
}

export async function requestStepSensorPermission(): Promise<{ granted: boolean; canAskAgain: boolean }> {
  if (!native) return { granted: false, canAskAgain: false };
  try {
    const r = await native.requestPermissionsAsync();
    return { granted: !!r.granted, canAskAgain: r.canAskAgain !== false };
  } catch {
    return { granted: false, canAskAgain: false };
  }
}
