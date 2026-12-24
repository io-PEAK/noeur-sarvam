import Constants from "expo-constants";
import { ExpoUpdates } from "@/lib/updates-module";
import {
  fallbackWhatsNew,
  normalizeWhatsNew,
  whatsNewFromManifest,
  type WhatsNewNotes,
} from "@/lib/whats-new";

/**
 * Notes shown in the "What's new" sheet.
 *
 * Source of truth is `expo.extra.whatsNew` in app.json. EAS Update carries the app config into
 * the update manifest, so `whatsNewFromManifest` can read an incoming update's notes before
 * download; reading the running manifest uses the same copy after it applies.
 */
const version = Constants.expoConfig?.version ?? "1.2.0";
const configExtra = Constants.expoConfig?.extra as Record<string, unknown> | undefined;

const runningNotes = ExpoUpdates
  ? whatsNewFromManifest(ExpoUpdates.manifest)
  : null;
const configNotes = normalizeWhatsNew(configExtra?.whatsNew);

export const WHATS_NEW: WhatsNewNotes =
  runningNotes ?? configNotes ?? fallbackWhatsNew(version);

/** Where "See the full changelog" points. */
export const CHANGELOG_URL = "https://noeur.pages.dev/changelog";

export type {
  WhatsNewIcon,
  WhatsNewItem,
  WhatsNewNotes,
} from "@/lib/whats-new";
