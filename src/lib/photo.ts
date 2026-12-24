import { requireOptionalNativeModule } from "expo-modules-core";
import type * as ImagePickerTypes from "expo-image-picker";
import type * as ImageManipulatorTypes from "expo-image-manipulator";

/**
 * Whether this build contains the photo native modules.
 *
 * Check before importing `expo-image-picker`: it calls `requireNativeModule` at module scope, and
 * Expo's async-require preloader evaluates that outside any try/catch, so a stale dev build throws
 * uncaught. `requireOptionalNativeModule` returns null instead and keeps the module out of the
 * graph.
 */
export function photoPickerAvailable(): boolean {
  return (
    requireOptionalNativeModule("ExponentImagePicker") != null &&
    requireOptionalNativeModule("ExpoImageManipulator") != null
  );
}

/**
 * The photo stack is optional: older dev builds predate expo-image-picker and
 * expo-image-manipulator, and a static import would crash route load with a red screen. Dynamic
 * imports defer failure to first use, where the caller catches it. Type-only imports emit no
 * runtime requires.
 */
export async function loadImagePicker(): Promise<typeof ImagePickerTypes | null> {
  try {
    return await import("expo-image-picker");
  } catch {
    return null;
  }
}

/** Shrinks a photo to ~768 px JPEG so it uploads fast and stays far under the Worker's size limit. */
export async function shrinkPhoto(uri: string): Promise<string> {
  let Manipulator: typeof ImageManipulatorTypes;
  try {
    Manipulator = await import("expo-image-manipulator");
  } catch {
    throw new Error("Photo scan isn’t available in this version. Update the app and try again.");
  }
  const ctx = Manipulator.ImageManipulator.manipulate(uri);
  ctx.resize({ width: 768 });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({
    format: Manipulator.SaveFormat.JPEG,
    compress: 0.6,
    base64: true,
  });
  if (!out.base64) throw new Error("Couldn’t read that photo.");
  return out.base64;
}

/**
 * Avatar pipeline: 256 px square-cropped JPEG as a data URL, small enough for the profile doc
 * (Firestore rejects big strings; the auth photoURL field caps at about 2 KB).
 */
export async function shrinkAvatar(uri: string): Promise<string> {
  let Manipulator: typeof ImageManipulatorTypes;
  try {
    Manipulator = await import("expo-image-manipulator");
  } catch {
    throw new Error("Photo upload isn’t available in this version. Update the app and try again.");
  }
  const ctx = Manipulator.ImageManipulator.manipulate(uri);
  ctx.resize({ width: 256 });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({
    format: Manipulator.SaveFormat.JPEG,
    compress: 0.72,
    base64: true,
  });
  if (!out.base64) throw new Error("Couldn’t read that photo.");
  return `data:image/jpeg;base64,${out.base64}`;
}
