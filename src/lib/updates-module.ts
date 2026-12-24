import { requireOptionalNativeModule } from "expo-modules-core";

type ExpoUpdatesModule = typeof import("expo-updates");

/**
 * Load expo-updates without taking the app down when the installed APK predates the native
 * module. A JS bundle can be newer than its binary, and `import "expo-updates"` throws when
 * `ExpoUpdates` is not registered. The update UI degrades to "unavailable" instead.
 */
function load(): ExpoUpdatesModule | null {
  try {
    if (!requireOptionalNativeModule("ExpoUpdates")) return null;
    // Deferred on purpose: a static import evaluates the package, which throws
    // before this guard can run on a binary without the native module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-updates") as ExpoUpdatesModule;
  } catch {
    return null;
  }
}

export const ExpoUpdates = load();
