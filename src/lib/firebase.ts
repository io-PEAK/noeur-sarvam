import { Platform } from "react-native";
import { getApp, getApps, type FirebaseApp } from "@react-native-firebase/app";

/**
 * Guarded Firebase access.
 *
 * Returns null instead of throwing when the backend is not wired up: on web (no native module),
 * in Expo Go (native modules absent), or before GoogleService-Info.plist / google-services.json
 * exist. Null means demo mode: local data, same UI. Once native config exists, everything lights
 * up with no code changes.
 */

let cached: FirebaseApp | null | undefined;

export function getFirebaseApp(): FirebaseApp | null {
  if (cached !== undefined) return cached;
  if (Platform.OS === "web") {
    cached = null;
    return cached;
  }
  try {
    cached = getApps().length > 0 ? getApp() : null;
  } catch {
    cached = null;
  }
  return cached;
}

export function isFirebaseConfigured(): boolean {
  return getFirebaseApp() !== null;
}
