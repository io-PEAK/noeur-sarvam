import { handle, shapeWeeklySummary, weeklyReportPrompt, type Deps, type Env } from "../../worker/src/index";
import { dictateSarvam } from "../../worker/src/sarvam";
import { buildDictateContext } from "../../src/lib/dictate-context";
import { buildWeeklySummary } from "../../src/lib/weekly-report";
import { guidedAudioSourceFor } from "../../src/lib/guided-audio";
import assert from "node:assert";

// Dictate context: deduped, capped, and only the words the caller supplied.
const ctx = buildDictateContext({
  plannedFoods: ["Dal tadka", "dal tadka", "  Roti  "],
  recentFoods: ["Paneer butter masala"],
  exercises: ["Bench press"],
});
assert.match(ctx, /Dal tadka/);
assert.equal(ctx.toLowerCase().split("dal tadka").length - 1, 1);
assert.match(ctx, /Bench press/);
assert.equal(buildDictateContext({}).length, 0);
assert.ok(buildDictateContext({ plannedFoods: Array.from({ length: 60 }, (_, i) => `dish ${i}`) }).length <= 4000);

// Weekly summary: averages over logged days only; weights need two entries for a change.
const summary = buildWeeklySummary(
  [
    { kcal: 1800, proteinG: 90, waterMl: 2000, waterGoalMl: 2000, sleepHours: 7, workoutDone: true, workoutPlanned: true, logged: true },
    { kcal: 2200, proteinG: 110, waterMl: 1000, waterGoalMl: 2000, sleepHours: 9, workoutDone: false, workoutPlanned: true, logged: true },
    { kcal: 0, proteinG: 0, waterMl: 0, waterGoalMl: 2000, sleepHours: null, workoutDone: false, workoutPlanned: false, logged: false },
  ],
  [72.0, 71.4],
);
assert.equal(summary.daysLogged, 2);
assert.equal(summary.avgKcal, 2000);
assert.equal(summary.avgProteinG, 100);
assert.equal(summary.waterDaysHit, 1);
assert.equal(summary.workoutsCompleted, 1);
assert.equal(summary.sleepAvgHours, 8);
assert.equal(summary.weightChangeKg, -0.6);
assert.equal(buildWeeklySummary([], [70]).weightChangeKg, null);

// Worker-side validation rejects out-of-range numbers and missing counts.
assert.equal(shapeWeeklySummary({ daysLogged: 6, waterDaysHit: 4, workoutsCompleted: 3, workoutsPlanned: 4 })?.daysLogged, 6);
assert.equal(shapeWeeklySummary({ daysLogged: 8, waterDaysHit: 4, workoutsCompleted: 3, workoutsPlanned: 4 }), null);
assert.equal(shapeWeeklySummary({ daysLogged: 6, waterDaysHit: 4, workoutsCompleted: 3, workoutsPlanned: 4, avgKcal: "lots" })?.avgKcal, null);
assert.match(weeklyReportPrompt(summary), /Average calories per logged day: 2000 kcal/);
assert.match(weeklyReportPrompt(summary), /Workouts completed: 1 of 2 planned/);

// Guided audio resolution: voice code, full code, then English.
const assets = { "en-IN": 1, "hi-IN": 2, "ta-IN": 3 } as Record<string, number>;
assert.equal(guidedAudioSourceFor("ta", assets), 3);
assert.equal(guidedAudioSourceFor("hi-IN", assets), 2);
assert.equal(guidedAudioSourceFor("kn", assets), 1);
assert.equal(guidedAudioSourceFor(null, {}), null);

// Dictate shaping: form fields carry vocabulary, clean style, codemix and the Odia code mapping.
let dictateForm: FormData | null = null;
const dictateFetch = (async (_url: string, init?: RequestInit) => {
  dictateForm = init?.body as FormData;
  return new Response(JSON.stringify({
    text: "I had 2 roti and dal tadka.",
    transcript: "um, I had two roti and dal tadka",
    degraded: null,
    model: "dictate-v1-test",
    language_code: "en-IN",
    corrections: [{ heard: "row tea", wrote: "roti", source: "vocabulary" }],
  }));
}) as typeof fetch;
const finished = await dictateSarvam(
  { SARVAM_API_KEY: "k" },
  dictateFetch,
  new File(["x"], "note.m4a", { type: "audio/mp4" }),
  { languageCode: "od", reference: "Planned foods: dal tadka" },
);
assert.equal(finished.text, "I had 2 roti and dal tadka.");
assert.equal(finished.corrections[0].wrote, "roti");
const form = dictateForm as unknown as FormData;
assert.equal(form.get("language_code"), "or-IN");
assert.equal(form.get("mode"), "codemix");
assert.match(String(form.get("style")), /clean/);
assert.match(String(form.get("vocabulary")), /dal tadka/);
assert.match(String(form.get("vocabulary")), /bench press/);
assert.match(String(form.get("context")), /Planned foods/);
await assert.rejects(
  dictateSarvam({ SARVAM_API_KEY: "k" }, (async () => new Response("x", { status: 500 })) as typeof fetch, new File(["x"], "n.m4a")),
  /sarvam dictate 500/,
);

// Worker routes with the same RS256 harness as worker.test.mts.
const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", kp.publicKey)), kid: "k1" } as JsonWebKey;
const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
async function token(sub: string) {
  const h = enc({ alg: "RS256", kid: "k1" });
  const p = enc({ aud: "proj", iss: "https://securetoken.google.com/proj", sub, exp: Math.floor(Date.now() / 1000) + 600 });
  const sig = Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", kp.privateKey, new TextEncoder().encode(`${h}.${p}`))).toString("base64url");
  return `${h}.${p}.${sig}`;
}
const baseEnv: Env = { SARVAM_API_KEY: "k", FIREBASE_PROJECT_ID: "proj", GROQ_API_KEY: "g", GROQ_VISION_MODEL: "v", GROQ_TEXT_MODEL: "t", CF_VISION_MODEL: "cv", CF_TEXT_MODEL: "ct" };
let n = 0;
const uid = () => `u${++n}`;

// Dictate route: Dictate answer wins; a Dictate failure falls back to Saaras transcription.
const voiceDeps: Deps = {
  getKeys: async () => [jwk],
  now: () => Date.now(),
  fetch: (async (url: string) => {
    const u = String(url);
    if (u.includes("/v2/dictate")) {
      return new Response(JSON.stringify({ text: "2 roti and dal", transcript: "2 roti and dal", degraded: null, model: "m", corrections: [] }));
    }
    return new Response(JSON.stringify({ transcript: "saaras words" }));
  }) as typeof fetch,
};
const voiceForm = () => {
  const f = new FormData();
  f.append("audio", new File(["audio"], "n.m4a", { type: "audio/mp4" }));
  f.append("language_code", "en-IN");
  f.append("context", "Planned foods: dal tadka");
  return f;
};
let r = await handle(new Request("https://x/v1/voice/dictate", { method: "POST", headers: { authorization: `Bearer ${await token(uid())}` }, body: voiceForm() }), baseEnv, voiceDeps);
assert.equal(r.status, 200);
assert.equal(((await r.json()) as any).provider, "dictate");

const fallbackDeps: Deps = {
  ...voiceDeps,
  fetch: (async (url: string) => {
    const u = String(url);
    if (u.includes("/v2/dictate")) return new Response("err", { status: 503 });
    return new Response(JSON.stringify({ transcript: "saaras words" }));
  }) as typeof fetch,
};
r = await handle(new Request("https://x/v1/voice/dictate", { method: "POST", headers: { authorization: `Bearer ${await token(uid())}` }, body: voiceForm() }), baseEnv, fallbackDeps);
assert.equal(r.status, 200);
const fellBack = (await r.json()) as any;
assert.equal(fellBack.provider, "saaras");
assert.equal(fellBack.text, "saaras words");

// Weekly report route: off without an agent id, consent required, then a streamed Cowork answer.
r = await handle(new Request("https://x/v1/analyze/weekly-report", { method: "POST", headers: { authorization: `Bearer ${await token(uid())}` }, body: JSON.stringify({ consent: true, summary }) }), baseEnv, voiceDeps);
assert.equal(r.status, 503);

const reportEnv: Env = { ...baseEnv, COWORK_AGENT_ID: "agent-1" };
const clawDeps: Deps = {
  getKeys: async () => [jwk],
  now: () => Date.now(),
  fetch: (async (url: string) => {
    const u = String(url);
    if (u.includes("/v1/conversations")) return new Response(JSON.stringify({ id: "sess-1" }));
    if (u.includes("/v1/responses")) {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"type":"text-delta","delta":"You logged 6 days."}\n\n'));
          controller.enqueue(new TextEncoder().encode('data: {"type":"response.completed"}\n\n'));
          controller.close();
        },
      });
      return new Response(stream);
    }
    return new Response("x", { status: 404 });
  }) as typeof fetch,
};
const reportBody = (extra: object) => JSON.stringify({ summary, ...extra });
r = await handle(new Request("https://x/v1/analyze/weekly-report", { method: "POST", headers: { authorization: `Bearer ${await token(uid())}` }, body: reportBody({}) }), reportEnv, clawDeps);
assert.equal(r.status, 400, "consent is required");
r = await handle(new Request("https://x/v1/analyze/weekly-report", { method: "POST", headers: { authorization: `Bearer ${await token(uid())}` }, body: reportBody({ consent: true }) }), reportEnv, clawDeps);
assert.equal(r.status, 200);
const reportJson = (await r.json()) as any;
assert.equal(reportJson.provider, "sarvam-cowork");
assert.match(reportJson.report, /You logged 6 days/);

// Voice agent proxy: off without ids, then the worker substitutes its configured app ids.
r = await handle(new Request("https://x/v1/voice-agent/orgs/a/workspaces/b/apps/c/url?interaction_type=call", { headers: { authorization: `Bearer ${await token(uid())}` } }), baseEnv, clawDeps);
assert.equal(r.status, 503);
r = await handle(new Request("https://x/v1/voice-agent/orgs/a/workspaces/b/apps/c/url?interaction_type=call"), baseEnv, clawDeps);
assert.equal(r.status, 401);

let upstreamUrl = "";
const vaEnv: Env = { ...baseEnv, VOICE_AGENT_ORG_ID: "org9", VOICE_AGENT_WORKSPACE_ID: "ws9", VOICE_AGENT_APP_ID: "app9", SARVAM_VOICE_AGENT_API_KEY: "va-key" };
const vaDeps: Deps = {
  getKeys: async () => [jwk],
  now: () => Date.now(),
  fetch: (async (url: string, init?: RequestInit) => {
    upstreamUrl = String(url);
    assert.equal((init?.headers as Record<string, string>)["x-api-key"], "va-key");
    return new Response(JSON.stringify({ url: "wss://signed.example/ws", reference_id: "ref-1" }));
  }) as typeof fetch,
};
r = await handle(new Request("https://x/v1/voice-agent/orgs/noeur/workspaces/noeur/apps/noeur/url?interaction_type=call", { headers: { authorization: `Bearer ${await token(uid())}` } }), vaEnv, vaDeps);
assert.equal(r.status, 200);
assert.match(upstreamUrl, /orgs\/org9\/workspaces\/ws9\/apps\/app9\/url/);
assert.equal(((await r.json()) as any).reference_id, "ref-1");

// Health advertises the flags the app gates buttons on.
r = await handle(new Request("https://x/health"), vaEnv, vaDeps);
const health = (await r.json()) as any;
assert.equal(health.features.dictate, true);
assert.equal(health.features.voiceAgent, true);
assert.equal(health.features.coworkReport, false);
