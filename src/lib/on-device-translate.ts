import { requireOptionalNativeModule } from "expo-modules-core";

/** The local Expo module in `modules/mlkit-translate`. Absent in a build made before it was
 *  added, so every call has a caller-side fallback instead of crashing. */
interface MlkitTranslateNative {
  prepare(source: string): Promise<boolean>;
  translate(text: string, source: string): Promise<string>;
  isDownloaded(source: string): Promise<boolean>;
  close(): Promise<void>;
}

const native = requireOptionalNativeModule<MlkitTranslateNative>("MlkitTranslate");

export const onDeviceTranslateAvailable = native !== null;

/** ML Kit tasks are cheap but the module holds one Translator; calls are serialised so a second
 *  language can never close the translator another phrase is still using. */
let queue: Promise<unknown> = Promise.resolve();

function serialized<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

export function prepareOnDevice(source: string): Promise<boolean> {
  if (!native) return Promise.resolve(false);
  return serialized(() => native.prepare(source));
}

export function translateOnDevice(text: string, source: string): Promise<string> {
  if (!native) return Promise.reject(new Error("ML Kit translation is not installed"));
  return serialized(() => native.translate(text, source));
}

export function isLanguageDownloaded(source: string): Promise<boolean> {
  if (!native) return Promise.resolve(false);
  return native.isDownloaded(source).catch(() => false);
}

/** Frees the loaded model; the next phrase loads it again. Queued after any translation still
 *  in flight, so closing a finished session never cuts a phrase off mid-answer. */
export function closeOnDeviceTranslator(): void {
  if (!native) return;
  void serialized(() => native.close()).catch(() => undefined);
}
