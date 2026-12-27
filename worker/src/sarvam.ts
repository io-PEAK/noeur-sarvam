// Sarvam lanes behind the worker; the api key stays server-side only.
import { SARVAM_API_BASE, SARVAM_COWORK_BASE, SARVAM_MODELS, SARVAM_VOICE_AGENT_RUNTIME_BASE } from "../../sarvam-models";

export interface SarvamEnv {
  SARVAM_API_KEY?: string;
  /** Voice Agents key (dashboard-issued, different format); falls back to SARVAM_API_KEY. */
  SARVAM_VOICE_AGENT_API_KEY?: string;
}

const fetchWithTimeout = (fetchFn: FetchFn, ms: number): typeof fetch =>
  ((url: string | URL | Request, init?: RequestInit) =>
    fetchFn(url as string, { ...init, signal: AbortSignal.timeout(ms) })) as typeof fetch;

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

// Portion words users say aloud; biased alongside the dish keyterms above.
export const DICTATE_PORTION_TERMS = [
  "katori", "roti", "chapati", "idli", "paratha", "plate", "bowl", "glass", "cup", "piece", "serving",
];

// Exercise names users dictate; selected from the on-device exercise library.
export const DICTATE_EXERCISE_TERMS = [
  "squat", "deadlift", "bench press", "shoulder press", "bicep curl", "tricep extension",
  "plank", "push-up", "pull-up", "lunges", "leg press", "lat pulldown", "barbell row",
  "hip thrust", "surya namaskar", "pranayama", "treadmill", "cycling", "skipping",
];

const DICTATE_LANGUAGES = new Set([
  "as-IN", "bn-IN", "brx-IN", "doi-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN", "ks-IN", "kok-IN",
  "mai-IN", "ml-IN", "mni-IN", "mr-IN", "ne-IN", "or-IN", "pa-IN", "sa-IN", "sat-IN", "sd-IN",
  "ta-IN", "te-IN", "ur-IN",
]);

export interface DictateResult {
  text: string;
  transcript: string;
  degraded: string | null;
  model: string | null;
  languageCode: string | null;
  corrections: { heard: string; wrote: string; source: string }[];
}

/** One Dictate clip (30 s max): fillers and self-corrections removed, names biased by vocabulary. */
export async function dictateSarvam(
  env: SarvamEnv,
  fetchFn: FetchFn,
  audio: File,
  opts: { languageCode?: string; reference?: string } = {},
): Promise<DictateResult> {
  if (!env.SARVAM_API_KEY) throw new Error("no sarvam key");
  const raw = opts.languageCode?.trim() ?? "";
  const candidate = raw === "od-IN" || raw === "od" ? "or-IN" : raw.includes("-") ? raw : raw ? `${raw}-IN` : "";
  const form = new FormData();
  form.append("file", audio, audio.name || "noeur-voice.m4a");
  if (DICTATE_LANGUAGES.has(candidate)) form.append("language_code", candidate);
  form.append("mode", "codemix");
  form.append("style", JSON.stringify({
    preset: "clean",
    rules: "Write every number as digits. Keep Indian portion words such as katori, roti and plate exactly as spoken.",
  }));
  const vocabulary = [...new Set([...SAARAS_KEYTERMS, ...DICTATE_PORTION_TERMS, ...DICTATE_EXERCISE_TERMS])];
  form.append("vocabulary", JSON.stringify(vocabulary.map((word) => ({ word }))));
  const reference = opts.reference?.trim().slice(0, 50_000);
  if (reference) form.append("context", JSON.stringify({ reference }));
  const res = await fetchWithTimeout(fetchFn, 45_000)(`${SARVAM_BASE}/v2/dictate`, {
    method: "POST",
    headers: { "api-subscription-key": env.SARVAM_API_KEY },
    body: form,
  });
  if (!res.ok) throw new Error(`sarvam dictate ${res.status}`);
  const data = (await res.json()) as Partial<DictateResult> & { language_code?: unknown };
  if (typeof data.text !== "string") throw new Error("sarvam dictate shape");
  return {
    text: data.text.trim(),
    transcript: typeof data.transcript === "string" ? data.transcript : "",
    degraded: typeof data.degraded === "string" ? data.degraded : null,
    model: typeof data.model === "string" ? data.model : null,
    languageCode: typeof data.language_code === "string" ? data.language_code : null,
    corrections: Array.isArray(data.corrections)
      ? data.corrections.flatMap((c) => {
          const o = c as { heard?: unknown; wrote?: unknown; source?: unknown };
          return typeof o.heard === "string" && typeof o.wrote === "string"
            ? [{ heard: o.heard, wrote: o.wrote, source: typeof o.source === "string" ? o.source : "vocabulary" }]
            : [];
        })
      : [],
  };
}

// Cowork agents run on this base; the same key as the model APIs authenticates it.
const coworkHeaders = (env: SarvamEnv) => ({
  authorization: `Bearer ${env.SARVAM_API_KEY}`,
  "x-panja-origin": "managed_agents",
  "content-type": "application/json",
});

/** One Cowork (Managed Agents) session for a deployed agent; reports never share a session. */
export async function coworkCreateSession(
  env: SarvamEnv,
  fetchFn: FetchFn,
  agentId: string,
): Promise<string> {
  if (!env.SARVAM_API_KEY) throw new Error("no sarvam key");
  const res = await fetchWithTimeout(fetchFn, 30_000)(`${SARVAM_COWORK_BASE}/v1/conversations`, {
    method: "POST",
    headers: coworkHeaders(env),
    body: JSON.stringify({ agentId }),
  });
  if (!res.ok) throw new Error(`cowork session ${res.status}`);
  const data = (await res.json()) as { id?: unknown };
  if (typeof data.id !== "string" || !data.id) throw new Error("cowork session shape");
  return data.id;
}

/** One Cowork turn; collects streaming text-delta events until the stream ends. */
export async function coworkSendMessage(
  env: SarvamEnv,
  fetchFn: FetchFn,
  agentId: string,
  sessionId: string,
  text: string,
  newId: () => string,
): Promise<string> {
  if (!env.SARVAM_API_KEY) throw new Error("no sarvam key");
  const res = await fetchWithTimeout(fetchFn, 90_000)(`${SARVAM_COWORK_BASE}/v1/responses`, {
    method: "POST",
    headers: coworkHeaders(env),
    body: JSON.stringify({
      id: sessionId,
      agentId,
      message: { id: newId(), role: "user", parts: [{ type: "text", text }] },
    }),
  });
  if (!res.ok || !res.body) throw new Error(`cowork turn ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const frames = buf.split("\n\n");
    buf = frames.pop() ?? "";
    for (const frame of frames) {
      for (const line of frame.split("\n")) {
        if (!line.startsWith("data:")) continue;
        try {
          const ev = JSON.parse(line.slice(5).trim()) as { type?: string; delta?: unknown; error?: unknown };
          if (ev.type === "text-delta" && typeof ev.delta === "string") out += ev.delta;
          if (ev.type === "error" || ev.type === "response.failed") throw new Error("cowork turn failed");
        } catch (e) {
          if (e instanceof Error && e.message === "cowork turn failed") throw e;
          /* partial frame */ 
        }
      }
    }
  }
  return out.trim();
}

/** Signed WebSocket URL for one Voice Agents (Samvaad) app; the key never leaves the worker. */
export async function fetchVoiceAgentSignedUrl(
  env: SarvamEnv,
  fetchFn: FetchFn,
  ids: { orgId: string; workspaceId: string; appId: string },
  interactionType: string,
): Promise<{ url: string; referenceId: string }> {
  const key = env.SARVAM_VOICE_AGENT_API_KEY ?? env.SARVAM_API_KEY;
  if (!key) throw new Error("no voice agent key");
  const path = `orgs/${ids.orgId}/workspaces/${ids.workspaceId}/apps/${ids.appId}/url?interaction_type=${encodeURIComponent(interactionType)}`;
  const res = await fetchWithTimeout(fetchFn, 30_000)(`${SARVAM_VOICE_AGENT_RUNTIME_BASE}/${path}`, {
    method: "GET",
    headers: { "x-api-key": key },
  });
  if (!res.ok) throw new Error(`voice agent url ${res.status}`);
  const data = (await res.json()) as { url?: unknown; reference_id?: unknown };
  if (typeof data.url !== "string" || !data.url || typeof data.reference_id !== "string") {
    throw new Error("voice agent url shape");
  }
  return { url: data.url, referenceId: data.reference_id };
}
