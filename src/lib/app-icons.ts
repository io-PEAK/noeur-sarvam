import { Platform, type ImageSourcePropType } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

type AlternateAppIconsModule = typeof import("expo-alternate-app-icons");

/** Defer the switcher require: `requireNativeModule` at import would crash older binaries. */
function load(): AlternateAppIconsModule | null {
  if (Platform.OS === "web") return null;
  try {
    if (!requireOptionalNativeModule("ExpoAlternateAppIcons")) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-alternate-app-icons") as AlternateAppIconsModule;
  } catch {
    return null;
  }
}

const native = load();

/** Whether this binary can actually hand a new icon to the launcher. */
export const APP_ICONS_SUPPORTED = native?.supportsAlternateIcons === true;

export type AppIconId =
  | "blue"
  | "charcoal"
  | "midnight"
  | "glass-light"
  | "glass-dark";

export interface AppIconOption {
  id: AppIconId;
  /** The name the native side switches to; null is the default (Blue) app icon. */
  nativeName: string | null;
  /** Copy for the picker and the Settings row. */
  title: string;
  /** Circular launcher-crop preview. */
  preview: ImageSourcePropType;
}

/** Every icon shipped in the app. The first one is the default in app.json. */
export const APP_ICON_OPTIONS: readonly AppIconOption[] = [
  {
    id: "blue",
    nativeName: null,
    title: "Blue",
    preview: require("@/assets/icon/previews/blue-circle.png"),
  },
  {
    id: "charcoal",
    nativeName: "Charcoal",
    title: "Charcoal",
    preview: require("@/assets/icon/previews/charcoal-circle.png"),
  },
  {
    id: "midnight",
    nativeName: "SkyNight",
    title: "Midnight",
    preview: require("@/assets/icon/previews/sky-night-circle.png"),
  },
  {
    id: "glass-light",
    nativeName: "GlassLight",
    title: "Glass",
    preview: require("@/assets/icon/previews/glass-light-circle.png"),
  },
  {
    id: "glass-dark",
    nativeName: "GlassDark",
    title: "Dark glass",
    preview: require("@/assets/icon/previews/glass-dark-circle.png"),
  },
];

export function appIconOption(id: AppIconId): AppIconOption {
  return APP_ICON_OPTIONS.find((option) => option.id === id) ?? APP_ICON_OPTIONS[0];
}

/** The icon the launcher is actually showing, straight from the native side. */
export function currentAppIconId(): AppIconId {
  if (!native) return "blue";
  try {
    const name = native.getAppIconName();
    return APP_ICON_OPTIONS.find((option) => option.nativeName === name)?.id ?? "blue";
  } catch {
    return "blue";
  }
}

/** Hand a new icon to Android's activity alias or iOS's alternate icon catalogue. */
export async function setAppIcon(id: AppIconId): Promise<void> {
  if (!native) throw new Error("App icon switching is not available in this build.");
  await native.setAlternateAppIcon(appIconOption(id).nativeName);
  // Read back the launcher icon; Android's setter can swallow unknown-alias failures.
  if (native.getAppIconName() !== appIconOption(id).nativeName) {
    throw new Error("The launcher didn’t accept that icon.");
  }
}
