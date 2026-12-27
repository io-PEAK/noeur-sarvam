import { searchIndianFoods, type IndianFood } from "@/data/indian-foods";
import {
  shapeAction,
  shapeAnswer,
  stripLogIds,
  type AgentAction,
  type AiItem,
  type AssistantAnswer,
} from "@/lib/assistant-contract";
import type { ParsedQuery } from "@/lib/portion";
import { SARVAM_MODELS } from "../../sarvam-models";

export { SARVAM_MODELS };

export { shapeAction, stripLogIds };
export type { AgentAction, AiItem };
export type AiAnswer = AssistantAnswer;

/** Public Worker URL; an update exported without env still reaches it. */
const DEFAULT_PROXY_URL = "https://noeur-ai.noeur.workers.dev";
const PROXY_URL = (process.env.EXPO_PUBLIC_PROXY_URL || DEFAULT_PROXY_URL).replace(/\/$/, "");
export const aiConfigured = () => PROXY_URL.length > 0;

/** The key itself never reaches the app; models live in sarvam-models.ts. */

export interface AiMessage {
  role: "user" | "assistant";
  text: string;
}

export const ACTION_LABEL: Record<AgentAction["type"], string> = {
  log_meal: "Log this meal",
  log_water: "Add water",
  log_weight: "Save weight",
  log_sleep: "Save sleep",
  set_profile: "Update profile",
  set_targets: "Update daily targets",
  plan: "Apply this plan",
  remove_meal: "Remove this meal",
  update_meal: "Update this meal",
  move_meal: "Move this meal",
  undo_last_meal: "Undo last meal",
};

/** Profile field names as a person reads them, not as the model names them. */
const PROFILE_LABEL: Record<string, string> = {
  weightKg: "Weight",
  heightCm: "Height",
  age: "Age",
  sex: "Sex",
  activity: "Activity",
  goal: "Goal",
  pace: "Pace",
  diet: "Diet",
  waterGoalMl: "Water goal",
  sleepGoalHours: "Sleep goal",
};

/** Numbers in a summary read like a person writes them: 3,000, never 3000. */
const count = (value: string | number) =>
  typeof value === "number" ? value.toLocaleString("en-IN") : value;

/** The unit a profile value needs when it is shown to a person. */
function profileValueText(field: string, value: string | number): string {
  switch (field) {
    case "weightKg":
      return `${count(value)} kg`;
    case "heightCm":
      return `${count(value)} cm`;
    case "waterGoalMl":
      return `${count(value)} ml`;
    case "sleepGoalHours":
      return `${count(value)} hours`;
    case "pace":
      return `${count(value)} kg a week`;
    case "goal":
      return value === "fatloss" ? "fat loss" : value === "recomp" ? "recomposition" : "muscle gain";
    case "diet":
      return value === "nonveg" ? "non-veg" : String(value);
    default:
      return String(value);
  }
}

/** One-line summary so the approval card says what will happen, not just what kind of thing. */
export function actionSummary(a: AgentAction): string {
  switch (a.type) {
    case "log_meal":
      return `${a.slot}: ${a.text}${a.kcal ? `, ${count(a.kcal)} kcal` : ""}`;
    case "log_water":
      return `Add ${count(a.ml)} ml`;
    case "log_weight":
      return `Save ${count(a.kg)} kg`;
    case "log_sleep":
      return `Save ${count(a.hours)} hrs`;
    case "set_profile":
      // The card title already names the field, so the summary is just the value and unit.
      return profileValueText(a.field, a.value);
    case "set_targets":
      return [
        a.calories != null && `${count(a.calories)} kcal`,
        a.protein != null && `${count(a.protein)} g protein`,
        a.carbs != null && `${count(a.carbs)} g carbs`,
        a.fat != null && `${count(a.fat)} g fat`,
      ]
        .filter(Boolean)
        .join(", ");
    case "plan":
      return "Replace your week with this plan";
    case "remove_meal":
      return "Remove this meal";
    case "update_meal":
      return `Update this meal${a.kcal != null ? `: ${a.kcal} kcal` : ""}`;
    case "move_meal":
      return `Move this meal${a.slot ? ` to ${a.slot}` : ""}${a.date ? `, ${a.date}` : ""}`;
    case "undo_last_meal":
      return "Remove the last meal logged today";
  }
}

/** Card heading. Profile changes name the field, so three changes don't all say "Update profile". */
export function actionTitle(a: AgentAction): string {
  if (a.type === "set_profile") return PROFILE_LABEL[a.field] ?? ACTION_LABEL.set_profile;
  return ACTION_LABEL[a.type];
}

export class AiError extends Error {
  constructor(
    message: string,
    readonly kind: "off" | "auth" | "quota" | "busy" | "network" | "bad",
    /** Seconds until the daily allowance resets; set only when the worker says so. */
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

/** Shrinks a photo to ~768 px JPEG so it uploads fast and stays far under the Worker's size limit.
 *  A four-photo plate uses a smaller edge: vision tokens and upload size grow with every image. */
export async function prepareImage(uri: string, width = 768, compress = 0.6): Promise<string> {
  const ImageManipulator = await import("expo-image-manipulator");
  const ctx = ImageManipulator.ImageManipulator.manipulate(uri);
  ctx.resize({ width });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({
    format: ImageManipulator.SaveFormat.JPEG,
    compress,
    base64: true,
  });
  if (!out.base64) throw new AiError("Couldn’t read that photo.", "bad");
  return out.base64;
}

/** Reporting is injected by the app shell, which owns Sentry, so this module stays free of React
 *  Native for the node tests. Server-side AI failures ride the crash report; offline, 429 and 401
 *  stay quiet. */
type FailReporter = (route: string, status: number, note?: string) => void;
let reportAiFail: FailReporter = () => {};
export function setAiFailReporter(report: FailReporter | null) {
  reportAiFail = report ?? (() => {});
}

/** The worker answers 429 from two walls: the per-minute pace guard ("rate limit") and the daily
 *  allowance ("quota"). The body tells them apart; reads it, so the caller must not consume it. */
const ASSISTANT_BUSY = "The assistant is busy right now. Try again in a moment.";
const ASSISTANT_QUOTA = "You’ve used the 30 free chats for today. They reset every morning.";
const VOICE_BUSY = "Voice notes are busy right now. Try again shortly.";
const VOICE_QUOTA = "That’s all 30 voice notes for today. They reset every morning.";

async function quotaOrBusy(res: Response, quotaMsg: string, busyMsg: string): Promise<AiError> {
  let error: unknown;
  let retryAfter = 0;
  try {
    const body = (await res.json()) as { error?: unknown; retryAfter?: unknown };
    error = body.error;
    retryAfter = Number(body.retryAfter) || 0;
  } catch {
    /* an unreadable body says "busy": the safe default */
  }
  if (error === "quota") {
    return new AiError(quotaMsg, "quota", retryAfter > 0 ? retryAfter : undefined);
  }
  // The minute pace guard is not an outage; say how long the wait really is.
  if (error === "rate limit") {
    return new AiError(
      retryAfter > 0
        ? `Too many requests just now. Try again in ${Math.max(1, Math.ceil(retryAfter))}s.`
        : "Too many requests just now. Try again in a moment.",
      "busy",
    );
  }
  return new AiError(busyMsg, "busy");
}

/** The cap the worker enforces (2 MB there is about two minutes of speech). Checking before
 *  uploading states the real problem instead of a network-looking failure on a long note. */
const VOICE_MAX_BYTES = 2_000_000;

/** Build and send the transcription request. A recording saved to disk (file:// URI) rides
 *  Expo's fetch as a real File blob, since plain RN fetch can die mid-upload; web blobs keep the
 *  platform FormData path. Dynamic imports keep the node test runner off Expo's runtime. */
async function sendVoice(
  uri: string,
  token: string,
  languageCode?: string,
  path = "/v1/voice/transcribe",
  context?: string,
): Promise<Response> {
  const url = `${PROXY_URL}${path}`;
  const headers = { authorization: `Bearer ${token}` };
  const form = new FormData();
  if (languageCode) form.append("language_code", languageCode);
  if (context?.trim()) form.append("context", context.trim().slice(0, 4000));
  if (uri.startsWith("file:")) {
    const { File } = await import("expo-file-system");
    const note = new File(uri);
    if (!note.exists) throw new AiError("That recording didn’t save. Try again.", "bad");
    if (note.size > VOICE_MAX_BYTES) {
      throw new AiError("Voice notes can be up to two minutes. Try a shorter one.", "bad");
    }
    form.append("audio", note as unknown as Blob, note.name);
    const { fetch: expoFetch } = await import("expo/fetch");
    return expoFetch(url, { method: "POST", headers, body: form });
  }
  form.append("audio", { uri, name: "noeur-voice.m4a", type: "audio/mp4" } as unknown as Blob);
  return fetch(url, { method: "POST", headers, body: form });
}

async function transcribeVia(
  uri: string,
  getToken: () => Promise<string | null>,
  languageCode?: string,
  path = "/v1/voice/transcribe",
  context?: string,
): Promise<{ text: string; provider: string }> {
  if (!PROXY_URL) throw new AiError("Voice input isn’t available in this version.", "off");
  const token = await getToken();
  if (!token) throw new AiError("Sign in to use voice input.", "auth");

  let res: Response | undefined;
  let lastError: unknown;
  // One quiet retry: a mobile-network handoff can kill a single upload mid-flight, and a
  // clean retry is free for the user. Two dead attempts means reachability, not luck.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await sendVoice(uri, token, languageCode, path, context);
      break;
    } catch (error) {
      // The verifier's own verdicts (didn't save, too long, sign in) shouldn't be retried
      // or dressed up as network trouble.
      if (error instanceof AiError) throw error;
      lastError = error;
    }
  }
  if (!res) {
    reportAiFail("voice", 0, lastError instanceof Error ? lastError.message : "upload failed");
    throw new AiError("Couldn’t reach voice input. Check your connection.", "network");
  }
  if (res.status === 401) throw new AiError("Please sign in again.", "auth");
  if (res.status === 429) throw await quotaOrBusy(res, VOICE_QUOTA, VOICE_BUSY);
  if (!res.ok) {
    reportAiFail("voice", res.status);
    throw new AiError("Voice transcription failed. Try again.", "bad");
  }
  const body = (await res.json()) as { text?: unknown; provider?: unknown };
  if (typeof body.text !== "string") {
    throw new AiError("Voice transcription failed. Try again.", "bad");
  }
  // An empty string is the model saying the clip held no speech, not a failure: the composer
  // knows whether it has live words to fall back on.
  return { text: body.text.trim(), provider: typeof body.provider === "string" ? body.provider : "unknown" };
}

export async function transcribeVoice(
  uri: string,
  getToken: () => Promise<string | null>,
  languageCode?: string,
): Promise<string> {
  return (await transcribeVia(uri, getToken, languageCode)).text;
}

/** Dictate-first transcription: finished text with fillers removed; the worker falls back to Saaras. */
export async function dictateVoice(
  uri: string,
  getToken: () => Promise<string | null>,
  languageCode?: string,
  context?: string,
): Promise<{ text: string; provider: string }> {
  return transcribeVia(uri, getToken, languageCode, "/v1/voice/dictate", context);
}

export interface WorkerFeatures {
  dictate: boolean;
  coworkReport: boolean;
  voiceAgent: boolean;
  /** Session-scoped editor voice bridge (Durable Object + shared tool secret) is configured. */
  editorVoice: boolean;
}

let featuresPromise: Promise<WorkerFeatures> | null = null;

/** Public capability flags from the worker health route; probed once per app session. */
export function fetchWorkerFeatures(): Promise<WorkerFeatures> {
  featuresPromise ??= (async () => {
    const off: WorkerFeatures = { dictate: false, coworkReport: false, voiceAgent: false, editorVoice: false };
    if (!PROXY_URL) return off;
    try {
      const res = await fetch(`${PROXY_URL}/health`);
      if (!res.ok) return off;
      const body = (await res.json()) as { features?: Partial<WorkerFeatures> };
      return {
        dictate: body.features?.dictate === true,
        coworkReport: body.features?.coworkReport === true,
        voiceAgent: body.features?.voiceAgent === true,
        editorVoice: body.features?.editorVoice === true,
      };
    } catch {
      return off;
    }
  })();
  return featuresPromise;
}

/** Base URL the Voice Agents SDK fetches signed session URLs from; the worker holds the agent key. */
export const voiceAgentProxyBase = (): string => `${PROXY_URL}/v1/voice-agent/`;

/** Creates a bridge session bound to this account and editor draft; the agent never sees the uid. */
export async function createEditorBridgeSession(
  mode: "diet" | "workout",
  draftBinding: string,
  getToken: () => Promise<string | null>,
): Promise<string> {
  if (!PROXY_URL) throw new AiError("Live editing isn’t available in this version.", "off");
  const token = await getToken();
  if (!token) throw new AiError("Sign in to edit by voice.", "auth");
  let res: Response;
  try {
    res = await fetch(`${PROXY_URL}/v1/voice-agent/session`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ mode, draftBinding }),
    });
  } catch {
    throw new AiError("Couldn’t reach live editing. Check your connection.", "network");
  }
  if (res.status === 401) throw new AiError("Please sign in again.", "auth");
  if (!res.ok) throw new AiError("Live editing isn’t switched on yet.", "bad");
  const body = (await res.json()) as { sessionId?: unknown };
  if (typeof body.sessionId !== "string" || !body.sessionId) throw new AiError("Live editing couldn’t start. Try again.", "bad");
  return body.sessionId;
}

export interface BridgePendingAction {
  actionId: string;
  tool: string;
  args: Record<string, unknown>;
}

/** The oldest queued editor action for this session, or null when the agent is idle. */
export async function pollEditorActions(
  sessionId: string,
  getToken: () => Promise<string | null>,
): Promise<BridgePendingAction | null> {
  const token = await getToken();
  if (!token) return null;
  try {
    const res = await fetch(`${PROXY_URL}/v1/voice-agent/actions?sessionId=${encodeURIComponent(sessionId)}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { action?: BridgePendingAction | null };
    const a = body.action;
    if (!a || typeof a.actionId !== "string" || typeof a.tool !== "string" || !a.args || typeof a.args !== "object") return null;
    return a;
  } catch {
    return null;
  }
}

/** Reports one executed (or refused) editor action back to the waiting agent tool call. */
export async function postEditorActionResult(
  sessionId: string,
  actionId: string,
  result: { ok: boolean; message: string; needsConfirmation?: boolean; confirmationId?: string; preview?: string },
  getToken: () => Promise<string | null>,
): Promise<void> {
  const token = await getToken();
  if (!token) return;
  try {
    await fetch(`${PROXY_URL}/v1/voice-agent/actions/result`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ sessionId, actionId, result }),
    });
  } catch {
    /* the agent tool call times out and reports failure; the draft stays untouched */
  }
}

/** Ends a bridge session; called when the editor closes so permissions die with it. */
export async function endEditorBridgeSession(
  sessionId: string,
  getToken: () => Promise<string | null>,
): Promise<void> {
  const token = await getToken();
  if (!token) return;
  try {
    await fetch(`${PROXY_URL}/v1/voice-agent/session/end`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
  } catch {
    /* expiry clears it server-side */
  }
}

/** One Cowork weekly report from validated aggregates; consent must be explicit for every call. */
export async function fetchWeeklyReport(
  summary: import("@/lib/weekly-report").WeeklySummary,
  getToken: () => Promise<string | null>,
  signal?: AbortSignal,
): Promise<string> {
  if (!PROXY_URL) throw new AiError("Weekly reports aren’t available in this version.", "off");
  const token = await getToken();
  if (!token) throw new AiError("Sign in to make a weekly report.", "auth");
  let res: Response;
  try {
    res = await fetch(`${PROXY_URL}/v1/analyze/weekly-report`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ consent: true, summary }),
      signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new AiError("Couldn’t reach weekly reports. Check your connection.", "network");
  }
  if (res.status === 401) throw new AiError("Please sign in again.", "auth");
  if (res.status === 429) throw await quotaOrBusy(res, "That’s all 10 weekly reports for today.", "Weekly reports are busy right now.");
  if (!res.ok) throw new AiError("Weekly reports aren’t switched on yet.", "bad");
  const body = (await res.json()) as { report?: unknown };
  if (typeof body.report !== "string" || !body.report.trim()) {
    throw new AiError("The weekly report came back empty. Try again.", "bad");
  }
  return body.report.trim();
}

/** One finished phrase of dictation, translated to English by the worker. Separate from the
 *  assistant call so it never spends the chat allowance. The caller keeps the source text when
 *  this throws, so a failed translation is never lost speech. */
export async function translateTextRemote(
  text: string,
  getToken: () => Promise<string | null>,
  sourceCode?: string,
): Promise<string> {
  if (!PROXY_URL) throw new AiError("Translation isn’t available in this version.", "off");
  const token = await getToken();
  if (!token) throw new AiError("Sign in to translate.", "auth");
  const res = await fetch(`${PROXY_URL}/v1/translate`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ text, source: sourceCode, model: SARVAM_MODELS.translate }),
  });
  if (res.status === 401) throw new AiError("Please sign in again.", "auth");
  if (res.status === 429) throw new AiError("Translation is busy right now.", "busy");
  if (!res.ok) throw new AiError("Translation failed. Try again.", "bad");
  const body = (await res.json()) as { text?: unknown };
  if (typeof body.text !== "string") throw new AiError("Translation failed. Try again.", "bad");
  return body.text.trim();
}

/** Strips chat markdown so a spoken reply never reads asterisks or list markers aloud. */
export function speechText(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
}

/** Short speakable summary of a reply plus what its proposals would do. */
export function spokenSummary(text: string, actionLines: string[]): string {
  const base = speechText(text).slice(0, 280);
  const tail = actionLines.map((line) => speechText(line)).filter(Boolean).join(". ");
  return [base, tail].filter(Boolean).join(" ").slice(0, 600);
}

/** One Bulbul spoken reply as base64 mp3; the caller writes it to a cache file to play. */
export async function speakText(
  text: string,
  getToken: () => Promise<string | null>,
  languageCode: string,
): Promise<string> {
  if (!PROXY_URL) throw new AiError("Spoken replies aren’t available in this version.", "off");
  const token = await getToken();
  if (!token) throw new AiError("Sign in to hear replies.", "auth");
  const phrase = speechText(text);
  if (!phrase) throw new AiError("Nothing to say yet.", "bad");
  let res: Response;
  try {
    res = await fetch(`${PROXY_URL}/v1/voice/speak`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ text: phrase, language: languageCode, model: SARVAM_MODELS.tts }),
    });
  } catch {
    throw new AiError("Couldn’t reach spoken replies. Check your connection.", "network");
  }
  if (res.status === 401) throw new AiError("Please sign in again.", "auth");
  if (res.status === 429) throw await quotaOrBusy(res, VOICE_QUOTA, VOICE_BUSY);
  if (!res.ok) throw new AiError("Spoken reply failed. Try again.", "bad");
  const body = (await res.json()) as { audio?: unknown };
  if (typeof body.audio !== "string" || !body.audio) throw new AiError("Spoken reply failed. Try again.", "bad");
  return body.audio;
}

/** What the worker read off a nutrition label, already normalized to per-100 g values. */
export interface LabelProduct {
  title: string;
  brand: string | null;
  serving: string | null;
  kcal100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
}

const LABEL_BUSY = "Label reading is busy right now. Try again in a moment.";
const LABEL_QUOTA = "That’s all 15 label photos for today. They reset every morning.";

/** Sends one label close-up to the worker and returns per-100 g values; a non-label photo is refused. */
export async function readNutritionLabel(
  image: string,
  getToken: () => Promise<string | null>,
): Promise<LabelProduct> {
  if (!PROXY_URL) throw new AiError("Label reading isn’t available in this version.", "off");
  const token = await getToken();
  if (!token) throw new AiError("Sign in to read a label.", "auth");
  let res: Response;
  try {
    res = await fetch(`${PROXY_URL}/v1/label`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ image }),
    });
  } catch {
    throw new AiError("Couldn’t reach label reading. Check your connection.", "network");
  }
  if (res.status === 401) throw new AiError("Please sign in again.", "auth");
  if (res.status === 429) throw await quotaOrBusy(res, LABEL_QUOTA, LABEL_BUSY);
  if (res.status === 422) {
    throw new AiError(
      "Couldn’t read the label clearly. Fill the frame and try again.",
      "bad",
    );
  }
  if (!res.ok) {
    reportAiFail("label", res.status);
    throw new AiError("Couldn’t read that label. Try again.", "bad");
  }
  const body = (await res.json()) as { product?: Partial<LabelProduct> | null };
  const p = body.product;
  const num = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
  const kcal = num(p?.kcal100g);
  const protein = num(p?.protein100g);
  const carbs = num(p?.carbs100g);
  const fat = num(p?.fat100g);
  if (!p || typeof p.title !== "string" || !p.title.trim() || kcal === null || protein === null || carbs === null || fat === null) {
    reportAiFail("label", res.status, "bad shape");
    throw new AiError("Couldn’t read that label. Try again.", "bad");
  }
  return {
    title: p.title.trim(),
    brand: typeof p.brand === "string" && p.brand.trim() ? p.brand.trim() : null,
    serving: typeof p.serving === "string" && p.serving.trim() ? p.serving.trim() : null,
    kcal100g: kcal,
    protein100g: protein,
    carbs100g: carbs,
    fat100g: fat,
  };
}

/**
 * Pull the `"reply"` string out of a JSON body while it streams. Only the first string value is
 * needed, so this walks the characters once and unescapes as it goes; each call is O(new text).
 */
export function extractReply(raw: string): string {
  const key = raw.match(/"reply"\s*:\s*"/);
  if (!key || key.index === undefined) return "";
  let out = "";
  let i = key.index + key[0].length;
  for (; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "\\") {
      const next = raw[++i];
      if (next === "n") out += "\n";
      else if (next === "t") out += "\t";
      else if (next === "r") out += "\r";
      else if (next === "b" || next === "f") out += " ";
      else if (next === "u") {
        out += String.fromCharCode(parseInt(raw.slice(i + 1, i + 5), 16) || 0);
        i += 4;
      } else out += next ?? "";
      continue;
    }
    if (ch === '"') break;
    out += ch;
  }
  return out;
}

/** Set once the Worker answers the stream route with 404 (not redeployed), so later messages do
 *  not pay an extra doomed round-trip. */
let streamUnavailable = false;

/** The v2 tool route is opt-in; an older Worker answers 404 and v1 keeps working. */
let toolsRouteUnavailable = false;

export interface AskHandlers {
  /** Fires as soon as readable text exists. Cheap enough to call per chunk. */
  onText?: (partial: string) => void;
  onAbort?: (abort: () => void) => void;
  signal?: AbortSignal;
}

/**
 * Bound the token fetch: Firebase re-fetches an expired ID token with internal retries that can
 * drag on for seconds, and a dead link should fail as "check your connection" instead.
 */
function getTokenWithin(
  ms: number,
  getToken: () => Promise<string | null>,
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(
      () =>
        reject(
          new AiError("Couldn’t reach the assistant. Check your connection.", "network"),
        ),
      ms,
    );
    getToken().then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e) => {
        clearTimeout(id);
        reject(e);
      },
    );
  });
}

const TOKEN_WAIT_MS = 6000;

/** The Worker rejects an explicit empty `images` array, so callers that always pass a list
 *  (the chat sends `shotsToImages([])` for a text-only message) must omit the field instead. */
export function assistantBody(args: {
  messages: AiMessage[];
  imageBase64?: string;
  images?: string[];
}) {
  const images = args.images?.length ? args.images : undefined;
  return {
    messages: args.messages.slice(-10),
    imageBase64: images?.[0] ?? args.imageBase64,
    images,
  };
}

/** The v2 route returns plain text chunks plus one done frame with the shaped answer; null means no route. */
async function askAssistantV2Streamed(
  args: {
    messages: AiMessage[];
    imageBase64?: string;
    images?: string[];
    getToken: () => Promise<string | null>;
  } & AskHandlers,
): Promise<AiAnswer | null> {
  if (!aiConfigured()) return null;
  const token = await getTokenWithin(TOKEN_WAIT_MS, args.getToken);
  if (!token) throw new AiError("Sign in to use the assistant.", "auth");
  const controller = new AbortController();
  args.onAbort?.(() => controller.abort());
  args.signal?.addEventListener("abort", () => controller.abort(), { once: true });

  let res: Response;
  try {
    res = await fetch(`${PROXY_URL}/v2/assistant/stream`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(assistantBody(args)),
      signal: controller.signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    return null;
  }
  if (res.status === 404 || res.status === 405) {
    toolsRouteUnavailable = true;
    return null;
  }
  if (res.status === 401) throw new AiError("Please sign in again.", "auth");
  if (res.status === 429) throw await quotaOrBusy(res, ASSISTANT_QUOTA, ASSISTANT_BUSY);
  if (res.status === 413) {
    throw new AiError("Those photos are too large to send together. Try fewer photos.", "bad");
  }
  if (res.status === 503) {
    reportAiFail("assistant v2 stream", res.status);
    throw new AiError(ASSISTANT_BUSY, "busy");
  }
  if (!res.ok || !res.body) {
    reportAiFail("assistant v2 stream", res.status);
    throw new AiError("The assistant couldn’t read that. Try rephrasing.", "bad");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let text = "";
  let done: Record<string, unknown> | null = null;
  try {
    for (;;) {
      const { done: ended, value } = await reader.read();
      if (ended) break;
      buf += decoder.decode(value, { stream: true });
      const frames = buf.split("\n\n");
      buf = frames.pop() ?? "";
      for (const frame of frames) {
        for (const line of frame.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const d = JSON.parse(payload) as { t?: string; done?: boolean } & Record<string, unknown>;
            if (typeof d.t === "string" && d.t) {
              text += d.t;
              args.onText?.(text);
            }
            if (d.done) done = d;
          } catch {
            /* partial frame */
          }
        }
      }
    }
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
  }

  const shaped = done ? shapeAnswer(JSON.stringify(done)) : null;
  if (shaped && (shaped.reply || shaped.actions.length || shaped.items.length)) {
    args.onText?.(shaped.reply);
    return shaped;
  }
  // A cut stream with live words still gives the user the text; no action card is invented.
  if (text) return { reply: text, items: [], action: null, actions: [], notes: "" };
  return null;
}

/**
 * Ask the assistant, streaming when the Worker offers it. `onText` receives the reply as it
 * arrives; the promise resolves with the full structured answer. Falls back to one non-streaming
 * request when the stream route is missing or fails.
 */
export async function askAssistantStreamed(
  args: {
    messages: AiMessage[];
    /** A single photo kept for older callers; newer ones pass `images`. */
    imageBase64?: string;
    /** Up to four JPEGs, base64 without the data: prefix. */
    images?: string[];
    getToken: () => Promise<string | null>;
  } & AskHandlers,
): Promise<AiAnswer> {
  if (!toolsRouteUnavailable) {
    const answer = await askAssistantV2Streamed(args);
    if (answer) return answer;
  }
  const token = await getTokenWithin(TOKEN_WAIT_MS, args.getToken);
  if (!token) throw new AiError("Sign in to use the assistant.", "auth");
  const plain = async () => {
    const answer = await askAssistant(args);
    args.onText?.(answer.reply);
    return answer;
  };
  // The first photo also rides the old field so a Worker deployed before multi-image still
  // answers with one photo instead of ignoring the attachment entirely.
  const body = JSON.stringify(assistantBody(args));
  const headers = {
    "content-type": "application/json",
    authorization: `Bearer ${token}`,
  };

  if (streamUnavailable) return plain();

  // The controller must exist before the request: aborting the reader alone never cancels the
  // underlying fetch, so the stop button would only stop updating the text, not the request.
  const controller = new AbortController();
  args.onAbort?.(() => controller.abort());
  args.signal?.addEventListener("abort", () => controller.abort(), { once: true });

  let res: Response;
  try {
    res = await fetch(`${PROXY_URL}/v1/assistant/stream`, {
      method: "POST",
      headers,
      body,
      signal: controller.signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    return plain();
  }
  // Auth and rate-limit answers must not be retried on the plain route: surface them directly.
  if (res.status === 401) throw new AiError("Please sign in again.", "auth");
  if (res.status === 429) throw await quotaOrBusy(res, ASSISTANT_QUOTA, ASSISTANT_BUSY);
  if (res.status === 413) {
    throw new AiError("Those photos are too large to send together. Try fewer photos.", "bad");
  }
  if (res.status === 503) {
    reportAiFail("assistant stream", res.status);
    throw new AiError(ASSISTANT_BUSY, "busy");
  }
  // Worker not redeployed yet, or upstream refused: the plain route still answers, and the stream
  // route is not probed again for the rest of the session.
  if (!res.ok || !res.body) {
    if (res.status === 404) streamUnavailable = true;
    return plain();
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let raw = "";
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const frames = buf.split("\n\n");
      buf = frames.pop() ?? "";
      let added = false;
      for (const frame of frames) {
        for (const line of frame.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const d = JSON.parse(payload) as { t?: string };
            if (d.t) {
              raw += d.t;
              added = true;
            }
          } catch {
            /* partial frame */
          }
        }
      }
      if (added) args.onText?.(stripLogIds(extractReply(raw)));
    }
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    if (!raw) return plain();
  }

  const shaped = shapeAnswer(raw);
  if (!shaped) {
    // Stream worked but produced nothing usable; try once more the simple way.
    const retry = await askAssistant(args);
    args.onText?.(retry.reply);
    return retry;
  }
  args.onText?.(shaped.reply);
  return shaped;
}

export async function askAssistant(args: {
  messages: AiMessage[];
  /** A single photo kept for older callers; newer ones pass `images`. */
  imageBase64?: string;
  /** Up to four JPEGs, base64 without the data: prefix. */
  images?: string[];
  getToken: () => Promise<string | null>;
}): Promise<AiAnswer> {
  if (!aiConfigured())
    throw new AiError("The assistant isn’t available in this version.", "off");
  const token = await getTokenWithin(TOKEN_WAIT_MS, args.getToken);
  if (!token) throw new AiError("Sign in to use the assistant.", "auth");
  let res: Response;
  try {
    res = await fetch(`${PROXY_URL}/v1/assistant`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(assistantBody(args)),
    });
  } catch {
    throw new AiError(
      "Couldn’t reach the assistant. Check your connection.",
      "network",
    );
  }
  if (res.status === 401) throw new AiError("Please sign in again.", "auth");
  if (res.status === 429) throw await quotaOrBusy(res, ASSISTANT_QUOTA, ASSISTANT_BUSY);
  if (res.status === 413) {
    throw new AiError("Those photos are too large to send together. Try fewer photos.", "bad");
  }
  if (res.status === 503) {
    reportAiFail("assistant", res.status);
    throw new AiError(ASSISTANT_BUSY, "busy");
  }
  if (!res.ok) {
    reportAiFail("assistant", res.status);
    throw new AiError(
      "The assistant couldn’t read that. Try rephrasing.",
      "bad",
    );
  }
  // Same shaping as the streamed path: the worker checks the action, but items ride through
  // loosely, so clamp units/quantities here too before they reach the portion cards.
  const shaped = shapeAnswer(JSON.stringify(await res.json()));
  if (!shaped) {
    reportAiFail("assistant", 502, "unreadable answer");
    throw new AiError("The assistant couldn’t read that. Try rephrasing.", "bad");
  }
  return shaped;
}

/** Maps what the model said to the portion sheet's starting state. The user always confirms the grams. */
export function hintFor(
  item: Pick<AiItem, "unit" | "qty">,
): Pick<ParsedQuery, "qty" | "unit"> {
  switch (item.unit) {
    case "g":
      return { qty: item.qty, unit: "g" };
    case "katori":
      return { qty: item.qty, unit: "katori" };
    case "cup":
      return { qty: Math.round(item.qty * 240), unit: "g" };
    case "glass":
      return { qty: Math.round(item.qty * 250), unit: "g" };
    default:
      return { qty: item.qty, unit: "serving" };
  }
}

export interface MatchedItem {
  item: AiItem;
  /** Best table matches, closest first. Empty = not in the table, so only the AI's rough guess exists. */
  matches: IndianFood[];
}

export const matchItems = (items: AiItem[]): MatchedItem[] =>
  items.map((item) => ({ item, matches: searchIndianFoods(item.name, 3) }));

export interface NutritionLabelResult {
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

/** Extracts packaged food nutrition labels or PDF diet plans via Worker /v1/document/extract (Sarvam Document AI). */
export async function extractNutritionDocument(
  file: Blob,
  filename: string,
  mode: "nutrition_label" | "diet_plan" = "nutrition_label",
  idToken?: string,
): Promise<NutritionLabelResult> {
  const form = new FormData();
  form.append("file", file, filename);
  form.append("mode", mode);
  const res = await fetch(`${PROXY_URL}/v1/document/extract`, {
    method: "POST",
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
    body: form,
  });
  if (!res.ok) {
    reportAiFail("document_extract", res.status, "worker error");
    throw new AiError("Couldn’t read that label or PDF. Try a clearer photo.", "bad");
  }
  const data = (await res.json()) as { extracted?: NutritionLabelResult };
  return data.extracted ?? {};
}

export interface PrismDecisionResult {
  choice?: string;
  probabilities?: Record<string, number>;
  yes?: number;
  score?: number;
}

/** Structured intent triage or scoring via Worker /v1/decisions (Sarvam Prism Decisions API). */
export async function askSarvamPrism(
  input: string,
  question: string,
  options?: string[],
  idToken?: string,
): Promise<PrismDecisionResult> {
  const res = await fetch(`${PROXY_URL}/v1/decisions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify({ input, question, ...(options?.length ? { options } : {}) }),
  });
  if (!res.ok) {
    reportAiFail("prism_decision", res.status, "worker error");
    throw new AiError("Couldn’t classify that right now.", "bad");
  }
  const data = (await res.json()) as { decision?: PrismDecisionResult };
  return data.decision ?? {};
}
