import { translateTextRemote } from "@/lib/ai";
import {
  onDeviceTranslateAvailable,
  prepareOnDevice,
  translateOnDevice,
} from "@/lib/on-device-translate";

/** Where a language's English comes from. `null` means the text is already English-ish
 *  (English and Hinglish) and must not be translated. */
export type TranslationEngine = "on-device" | "server" | null;

export interface VoiceLanguage {
  /** BCP-47 base code, also the ML Kit language tag. */
  code: string;
  /** Native-script name, used in the picker. */
  label: string;
  /** English name, the second line in the picker. */
  hint: string;
  /** Short form for the header menu's Language row: first two characters of the label. */
  chip: string;
  /** Recognition locale. */
  locale: string;
  engine: TranslationEngine;
}

/** Major Indian languages the Google recogniser handles. Punjabi and Malayalam are absent from
 *  ML Kit Translate's 59-language list, so those two translate through the worker instead. */
export const VOICE_LANGUAGES: VoiceLanguage[] = [
  { code: "en", label: "English", hint: "Hinglish included", chip: "EN", locale: "en-IN", engine: null },
  { code: "hi", label: "हिन्दी", hint: "Hindi", chip: "हि", locale: "hi-IN", engine: "on-device" },
  { code: "bn", label: "বাংলা", hint: "Bengali", chip: "বা", locale: "bn-IN", engine: "on-device" },
  { code: "ta", label: "தமிழ்", hint: "Tamil", chip: "தம", locale: "ta-IN", engine: "on-device" },
  { code: "te", label: "తెలుగు", hint: "Telugu", chip: "తె", locale: "te-IN", engine: "on-device" },
  { code: "mr", label: "मराठी", hint: "Marathi", chip: "मर", locale: "mr-IN", engine: "on-device" },
  { code: "gu", label: "ગુજરાતી", hint: "Gujarati", chip: "ગુ", locale: "gu-IN", engine: "on-device" },
  { code: "kn", label: "ಕನ್ನಡ", hint: "Kannada", chip: "ಕನ", locale: "kn-IN", engine: "on-device" },
  { code: "ur", label: "اردو", hint: "Urdu", chip: "ار", locale: "ur-IN", engine: "on-device" },
  { code: "ml", label: "മലയാളം", hint: "Malayalam", chip: "മല", locale: "ml-IN", engine: "server" },
  { code: "pa", label: "ਪੰਜਾਬੀ", hint: "Punjabi", chip: "ਪੰ", locale: "pa-IN", engine: "server" },
];

export const DEFAULT_VOICE_LANGUAGE = "en";

/** The header menu remembers the last language the user dictated in. */
export const VOICE_LANGUAGE_KEY = "noeur.voice-language";

export function voiceLanguage(code: string): VoiceLanguage {
  return VOICE_LANGUAGES.find((l) => l.code === code) ?? VOICE_LANGUAGES[0];
}

/** Recognition locales, best first. English keeps the Hinglish pair; Urdu also exists as ur-PK
 *  on services that do not list an India model. */
export function localesForLanguage(code: string): string[] {
  if (code === "en") return ["en-IN", "hi-IN", "en-US"];
  const language = voiceLanguage(code);
  if (language.code === "ur") return ["ur-IN", "ur-PK"];
  return [language.locale];
}

/** True when English has to be produced for this language. */
export function translates(code: string): boolean {
  return voiceLanguage(code).engine !== null;
}

/** Downloads a language's ~30 MB model. No-op for English and the two server languages. */
export async function prepareLanguage(code: string): Promise<boolean> {
  const language = voiceLanguage(code);
  if (language.engine !== "on-device" || !onDeviceTranslateAvailable) return false;
  return prepareOnDevice(language.code).catch(() => false);
}

/** English for one finalised phrase, or null when no engine could produce it. The caller keeps
 *  the source text on null, so a translation failure never loses what the user said. */
export async function translateToEnglish(
  text: string,
  code: string,
  getToken: () => Promise<string | null>,
): Promise<string | null> {
  const language = voiceLanguage(code);
  if (language.engine === null) return text;
  const source = text.trim();
  if (!source) return source;

  // ML Kit first: on-device, ~50 ms, no quota. If the model is missing (a build without the
  // module, or a failed download) the worker still answers for all ten languages.
  if (language.engine === "on-device" && onDeviceTranslateAvailable) {
    try {
      const translated = (await translateOnDevice(source, language.code)).trim();
      if (translated) return translated;
    } catch {
      /* fall through to the worker */
    }
  }

  try {
    return (await translateTextRemote(source, getToken, language.code)).trim();
  } catch {
    return null;
  }
}
