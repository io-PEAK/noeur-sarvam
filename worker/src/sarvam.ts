// Sarvam lanes behind the worker; the api key stays server-side only.
import { SARVAM_API_BASE, SARVAM_MODELS } from "../../sarvam-models";

export interface SarvamEnv {
  SARVAM_API_KEY?: string;
}

type FetchFn = typeof fetch;

const SARVAM_BASE = SARVAM_API_BASE;

// Dish words that bias Saaras recognition toward Indian food names.
export const SAARAS_KEYTERMS = [
  "dal tadka", "rajma", "chole", "paneer butter masala", "aloo paratha",
  "biryani", "idli", "dosa", "sambar", "rasam", "poha", "upma", "khichdi",
  "palak paneer", "butter chicken", "egg curry", "fish curry", "chicken curry",
  "mutton curry", "pav bhaji", "vada pav", "momos", "fried rice", "chapati",
  "roti", "naan", "paratha", "puri", "thepla", "dhokla", "masala dosa",
  "medu vada", "curd rice", "lemon rice", "bisibelebath", "pongal", "appam",
  "puttu", "uttapam", "sevai", "katori", "tandoori", "seekh kebab",
];

/** One Saaras transcription in the spoken language; downstream lanes handle translation. */
export async function transcribeSarvam(
  env: SarvamEnv,
  fetchFn: FetchFn,
  audio: File,
  languageCode?: string,
): Promise<string> {
  if (!env.SARVAM_API_KEY) throw new Error("no sarvam key");
  const form = new FormData();
  form.append("file", audio, audio.name || "noeur-voice.m4a");
  form.append("model", SARVAM_MODELS.stt);
  const lang = languageCode?.trim();
  form.append("mode", "codemix");
  if (lang) form.append("language_code", lang.includes("-") ? lang : `${lang}-IN`);
  form.append("keyterms", JSON.stringify(SAARAS_KEYTERMS));
  const res = await fetchFn(`${SARVAM_BASE}/speech-to-text`, {
    method: "POST",
    headers: { "api-subscription-key": env.SARVAM_API_KEY },
    body: form,
  });
  if (!res.ok) throw new Error(`sarvam stt ${res.status}`);
  const data = (await res.json()) as { transcript?: unknown };
  if (typeof data.transcript !== "string") throw new Error("sarvam stt shape");
  return data.transcript.trim();
}

// mayura:v1 covers these eleven; anything else rides auto-detection.
const MAYURA_LANGUAGES = new Set([
  "bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN", "ml-IN",
  "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN",
]);

/** One Mayura translation to English; caller keeps the source text on any failure. */
export async function translateSarvam(
  env: SarvamEnv,
  fetchFn: FetchFn,
  text: string,
  sourceCode?: string,
): Promise<string> {
  if (!env.SARVAM_API_KEY) throw new Error("no sarvam key");
  const raw = sourceCode?.trim() ?? "";
  const candidate = raw.includes("-") ? raw : raw ? `${raw}-IN` : "";
  const source = MAYURA_LANGUAGES.has(candidate) ? candidate : "auto";
  const res = await fetchFn(`${SARVAM_BASE}/translate`, {
    method: "POST",
    headers: {
      "api-subscription-key": env.SARVAM_API_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      input: text,
      source_language_code: source,
      target_language_code: "en-IN",
      model: SARVAM_MODELS.translate,
      mode: "modern-colloquial",
    }),
  });
  if (!res.ok) throw new Error(`sarvam translate ${res.status}`);
  const data = (await res.json()) as { translated_text?: unknown };
  if (typeof data.translated_text !== "string" || !data.translated_text.trim()) {
    throw new Error("sarvam translate shape");
  }
  return data.translated_text.trim();
}

export interface SarvamMessage {
  role: string;
  content: string;
}

/** One sarvam-105b JSON answer; text-only, the caller keeps photos on the vision lane. */
export async function callSarvam105b(
  env: SarvamEnv,
  fetchFn: FetchFn,
  messages: SarvamMessage[],
): Promise<string> {
  if (!env.SARVAM_API_KEY) throw new Error("no sarvam key");
  const res = await fetchFn(`${SARVAM_BASE}/v2/chat/completions`, {
    method: "POST",
    headers: {
      "api-subscription-key": env.SARVAM_API_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: SARVAM_MODELS.text,
      messages,
      response_format: { type: "json_object" },
      temperature: 0.2,
      max_tokens: 700,
    }),
  });
  if (!res.ok) throw new Error(`sarvam chat ${res.status}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("sarvam chat empty");
  return content;
}

// bulbul:v4-flash personas by language; unlisted languages ride the model default.
const BULBUL_SPEAKERS: Record<string, string> = {
  "en-IN": "simran_en_narration",
  "hi-IN": "rahul_hi_conversational",
  "bn-IN": "arnab_bn_conversation",
  "gu-IN": "bhavik_gu_conversation",
  "kn-IN": "chaitra_kn_conversation",
  "mr-IN": "ishita_mr_conversational",
  "pa-IN": "anand_pa_conversation",
  "ta-IN": "gokul_ta_narration",
  "te-IN": "kavitha_te_conversation",
};

/** Normalizes a base or region code to a Bulbul language, or null when unsupported. */
export function bulbulLanguage(code: string | undefined): string | null {
  const raw = (code ?? "").trim();
  const full = raw.includes("-") ? raw : raw ? `${raw}-IN` : "";
  if (full === "ml-IN" || full === "od-IN") return full;
  return BULBUL_SPEAKERS[full] ? full : null;
}

/** One Bulbul spoken reply as base64 mp3; the app writes it to a cache file to play. */
export async function speakSarvam(
  env: SarvamEnv,
  fetchFn: FetchFn,
  text: string,
  languageCode: string,
): Promise<string> {
  if (!env.SARVAM_API_KEY) throw new Error("no sarvam key");
  const speaker = BULBUL_SPEAKERS[languageCode];
  const res = await fetchFn(`${SARVAM_BASE}/text-to-speech`, {
    method: "POST",
    headers: {
      "api-subscription-key": env.SARVAM_API_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      text,
      language_code: languageCode,
      model: SARVAM_MODELS.tts,
      ...(speaker ? { speaker } : {}),
      output_audio_codec: "mp3",
      enable_preprocessing: true,
    }),
  });
  if (!res.ok) throw new Error(`sarvam tts ${res.status}`);
  const data = (await res.json()) as { audios?: unknown };
  const audio = Array.isArray(data.audios) ? data.audios[0] : null;
  if (typeof audio !== "string" || !audio) throw new Error("sarvam tts shape");
  return audio;
}

/** One Token Factory open-weight model JSON answer; secondary lane behind sarvam-105b. */
export async function callTokenFactory(
  env: SarvamEnv,
  fetchFn: FetchFn,
  messages: SarvamMessage[],
  model: string = SARVAM_MODELS.tokenFactory,
): Promise<string> {
  if (!env.SARVAM_API_KEY) throw new Error("no sarvam key");
  const res = await fetchFn(`${SARVAM_BASE}/v2/chat/completions`, {
    method: "POST",
    headers: {
      "api-subscription-key": env.SARVAM_API_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      response_format: { type: "json_object" },
      temperature: 0.2,
      max_tokens: 700,
    }),
  });
  if (!res.ok) throw new Error(`sarvam token-factory ${res.status}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("sarvam token-factory empty");
  return content;
}

export interface PrismDecision {
  choice?: string;
  probabilities?: Record<string, number>;
  yes?: number;
  score?: number;
}

/** One Sarvam Prism Decisions API call for structured intent triage or scoring. */
export async function callSarvamPrism(
  env: SarvamEnv,
  fetchFn: FetchFn,
  input: string,
  question: string,
  options?: string[],
): Promise<PrismDecision> {
  if (!env.SARVAM_API_KEY) throw new Error("no sarvam key");
  const body = {
    model: SARVAM_MODELS.prism,
    state: input,
    questions: {
      decision: options?.length
        ? { type: "choice", instructions: question, options }
        : { type: "noul", instructions: question },
    },
  };
  const res = await fetchFn(`${SARVAM_BASE}/v2/systemone`, {
    method: "POST",
    headers: {
      "api-subscription-key": env.SARVAM_API_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`sarvam prism ${res.status}`);
  const data = (await res.json()) as {
    answers?: { decision?: { type?: string; noul?: number; choice?: string; probabilities?: Record<string, number>; score?: number } };
  };
  const ans = data.answers?.decision;
  return {
    choice: ans?.choice,
    probabilities: ans?.probabilities,
    yes: ans?.noul,
    score: ans?.score,
  };
}

export interface NutritionLabelExtraction {
  productName?: string;
  servingSize?: string;
  servingsPerPack?: number;
  calories?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  fiberG?: number;
  sugarG?: number;
  sodiumMg?: number;
  rawText?: string;
}

/** One Sarvam Document AI (Vision/Extract) call for nutrition labels or PDF diet plans. */
export async function extractDocumentSarvam(
  env: SarvamEnv,
  fetchFn: FetchFn,
  file: File,
  mode: "nutrition_label" | "diet_plan" = "nutrition_label",
): Promise<NutritionLabelExtraction> {
  if (!env.SARVAM_API_KEY) throw new Error("no sarvam key");
  const form = new FormData();
  form.append("file", file, file.name || "label.jpg");
  form.append("language", "en-IN");
  form.append(
    "schema",
    mode === "nutrition_label"
      ? JSON.stringify({
          type: "object",
          properties: {
            productName: { type: "string", description: "Product name on the nutrition label" },
            servingSize: { type: "string", description: "Serving size text" },
            servingsPerPack: { type: "number", description: "Number of servings per pack" },
            calories: { type: "number", description: "Calories (kcal) per serving" },
            proteinG: { type: "number", description: "Protein in grams per serving" },
            carbsG: { type: "number", description: "Carbohydrates in grams per serving" },
            fatG: { type: "number", description: "Total fat in grams per serving" },
            fiberG: { type: "number", description: "Dietary fiber in grams per serving" },
            sugarG: { type: "number", description: "Total sugars in grams per serving" },
            sodiumMg: { type: "number", description: "Sodium in milligrams per serving" },
          },
        })
      : JSON.stringify({
          type: "object",
          properties: {
            rawText: { type: "string", description: "Extracted daily meal plan and macros text" },
          },
        }),
  );
  const res = await fetchFn(`${SARVAM_BASE}/doc-ai/v1/job/extract`, {
    method: "POST",
    headers: { "api-subscription-key": env.SARVAM_API_KEY },
    body: form,
  });
  if (!res.ok) throw new Error(`sarvam document ${res.status}`);
  const start = (await res.json()) as {
    job_id?: string;
    status?: string;
    result?: NutritionLabelExtraction;
    extracted?: NutritionLabelExtraction;
  };
  if (start.result) return start.result;
  if (start.extracted) return start.extracted;
  if (!start.job_id) throw new Error("sarvam document missing job_id");

  // Async job: poll status briefly until completed, then fetch /results.
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise((r) => setTimeout(r, 750));
    const stRes = await fetchFn(`${SARVAM_BASE}/doc-ai/v1/job/${start.job_id}/status`, {
      headers: { "api-subscription-key": env.SARVAM_API_KEY },
    });
    if (!stRes.ok) continue;
    const st = (await stRes.json()) as { status?: string };
    if (st.status === "failed" || st.status === "rejected") {
      throw new Error(`sarvam document job ${st.status}`);
    }
    if (st.status === "completed" || st.status === "partially_completed") {
      const rRes = await fetchFn(`${SARVAM_BASE}/doc-ai/v1/job/${start.job_id}/results`, {
        headers: { "api-subscription-key": env.SARVAM_API_KEY },
      });
      if (!rRes.ok) throw new Error(`sarvam document results ${rRes.status}`);
      const rData = (await rRes.json()) as { result?: NutritionLabelExtraction };
      return rData.result ?? {};
    }
  }
  throw new Error("sarvam document timeout");
}
