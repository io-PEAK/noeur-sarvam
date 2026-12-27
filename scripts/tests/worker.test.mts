import { handle, replyLanguage, shapeAction, shapeAnswer, shapeToolAnswer, shapeLabel, stripLogIds, dayLimits, takeIpToken, type Env, type Deps } from "../../worker/src/index";
import assert from "node:assert";
const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: "SHA-256" }, true, ["sign","verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", kp.publicKey)), kid: "k1" } as JsonWebKey;
const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
async function token(over: Record<string, unknown> = {}) {
  const h = enc({ alg: "RS256", kid: "k1" });
  const p = enc({ aud: "proj", iss: "https://securetoken.google.com/proj", sub: "u1", exp: Math.floor(Date.now()/1000)+600, ...over });
  const sig = Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", kp.privateKey, new TextEncoder().encode(`${h}.${p}`))).toString("base64url");
  return `${h}.${p}.${sig}`;
}
let groqCalls = 0, groqStatus = 200;
const answer = JSON.stringify({ reply: "Looks like dal and roti.", items: [{ name: "dal tadka", unit: "katori", qty: 1, confidence: 0.8, est_kcal: 180 }, { name: "roti", unit: "piece", qty: 2, confidence: 0.9 }], notes: "oil unknown" });
const deps: Deps = { getKeys: async () => [jwk], now: () => Date.now(), fetch: (async () => { groqCalls++; return groqStatus === 200 ? new Response(JSON.stringify({ choices: [{ message: { content: "```json\n" + answer + "\n```" } }] })) : new Response("x", { status: groqStatus }); }) as typeof fetch };
const env: Env = { GROQ_API_KEY: "k", FIREBASE_PROJECT_ID: "proj", GROQ_VISION_MODEL: "v", GROQ_TEXT_MODEL: "t", CF_VISION_MODEL: "cv", CF_TEXT_MODEL: "ct" };
const post = async (body: unknown, tok?: string, e = env) => handle(new Request("https://x/v1/assistant", { method: "POST", headers: tok ? { authorization: `Bearer ${tok}` } : {}, body: JSON.stringify(body) }), e, deps);
const ok = { messages: [{ role: "user", text: "had dal and 2 roti" }] };

let r = await post(ok, await token()); assert.equal(r.status, 200); const j = await r.json() as any; assert.equal(j.items.length, 2); assert.equal(j.items[1].est_kcal, null); assert.equal(j.via, "groq");
assert.equal((await post(ok)).status, 401);
assert.equal((await post(ok, await token({ exp: 1 }))).status, 401);
assert.equal((await post(ok, await token({ aud: "other" }))).status, 401);
assert.equal((await post(ok, (await token()).slice(0, -3) + "AAA")).status, 401);
assert.equal((await post({ messages: [{ role: "assistant", text: "hi" }] }, await token())).status, 400);
assert.equal((await post({ messages: [{ role: "user", text: "x" }], imageBase64: "<script>" }, await token())).status, 400);
assert.equal((await post({ messages: [{ role: "user", text: "x" }], imageBase64: "A".repeat(2_600_000) }, await token())).status, 413);
// Groq down -> Workers AI fallback; both down -> 503
groqStatus = 429;
const withAi: Env = { ...env, AI: { run: async () => ({ response: answer }) } };
r = await post(ok, await token(), withAi); assert.equal(r.status, 200); assert.equal((await r.json() as any).via, "workers-ai");
r = await post(ok, await token()); assert.equal(r.status, 503);
assert.equal(shapeAnswer("no json here"), null);
assert.equal(shapeAnswer('{"reply":"hi","items":[{"name":"x","unit":"bogus","qty":-5,"confidence":9}]}')!.items[0].unit, "piece");

// v2 tool route: schemas ride the request, tool calls become proposals, unknown tools drop.
const toolReply = {
  choices: [
    {
      message: {
        content: "Logged 500 ml.",
        tool_calls: [
          { id: "a", function: { name: "log_water", arguments: '{"ml":500}' } },
          {
            id: "b",
            function: {
              name: "report_items",
              arguments: JSON.stringify({
                items: [{ name: "water", unit: "glass", qty: 1, confidence: 0.9 }],
              }),
            },
          },
          { id: "c", function: { name: "drop_table", arguments: "{}" } },
          { id: "d", function: { name: "log_weight", arguments: "not json" } },
        ],
      },
    },
  ],
};
let v2Body: { tools?: { function?: { name?: string } }[]; response_format?: unknown } | null = null;
const v2Deps: Deps = {
  ...deps,
  fetch: (async (_url: string, init?: RequestInit) => {
    v2Body = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify(toolReply));
  }) as typeof fetch,
};
const v2Post = (body: unknown, tok: string, e = env, d = v2Deps) =>
  handle(
    new Request("https://x/v2/assistant", {
      method: "POST",
      headers: { authorization: `Bearer ${tok}` },
      body: JSON.stringify(body),
    }),
    e,
    d,
  );
r = await v2Post(ok, await token({ sub: "v2-tools" }));
assert.equal(r.status, 200);
const v2 = (await r.json()) as any;
assert.equal(v2.reply, "Tap Apply to add 500 ml of water.", "a proposal replies as a proposal");
assert.deepEqual(v2.actions, [{ type: "log_water", ml: 500 }], "unknown and malformed calls drop");
assert.equal(v2.items.length, 1, "report_items fills the portion cards");
assert.equal(v2.items[0].unit, "glass");
assert.equal(v2.via, "groq-tools");
assert.equal(Array.isArray(v2Body?.tools), true, "tool schemas ride the request");
assert.equal(v2Body?.tools?.some((t) => t.function?.name === "log_water"), true);
assert.equal("response_format" in (v2Body ?? {}), false, "tool mode does not ask for a JSON object");

// Tools off, or a model that refuses them: the v2 contract is served from the JSON route.
const legacyDeps: Deps = {
  ...deps,
  fetch: (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }))) as typeof fetch,
};
const offEnv: Env = { ...env, ASSISTANT_TOOLS: "off" };
r = await v2Post(ok, await token({ sub: "v2-off" }), offEnv, legacyDeps);
assert.equal(r.status, 200);
const off = (await r.json()) as any;
assert.equal(off.via, "groq-json");
assert.equal(off.items.length, 2, "the legacy JSON shape reaches a v2 client");

let fallbackCalls = 0;
const unsupportedDeps: Deps = {
  ...deps,
  fetch: (async (_url: string, init?: RequestInit) => {
    fallbackCalls++;
    const body = JSON.parse(String(init?.body ?? "{}")) as { tools?: unknown };
    if (body.tools) return new Response("tools unsupported", { status: 400 });
    return new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }));
  }) as typeof fetch,
};
r = await v2Post(ok, await token({ sub: "v2-fallback" }), env, unsupportedDeps);
assert.equal(r.status, 200);
assert.equal(((await r.json()) as any).via, "groq-json");
assert.equal(fallbackCalls, 2, "one refused tool call, one JSON answer");

// Workers AI tool calls can omit the OpenAI wrapper; arguments may arrive as an object.
const cfToolEnv: Env = {
  ...env,
  AI: {
    run: (async () => ({
      response: "Added water.",
      tool_calls: [{ name: "log_water", arguments: { ml: 300 } }],
    })) as unknown as NonNullable<Env["AI"]>["run"],
  },
};
const noGroqDeps: Deps = {
  ...deps,
  fetch: (async () => new Response("down", { status: 429 })) as typeof fetch,
};
r = await v2Post(ok, await token({ sub: "v2-cf" }), cfToolEnv, noGroqDeps);
assert.equal(r.status, 200);
const cfTools = (await r.json()) as any;
assert.equal(cfTools.via, "workers-ai-tools");
assert.deepEqual(cfTools.actions, [{ type: "log_water", ml: 300 }]);
assert.equal(cfTools.reply, "Tap Apply to add 300 ml of water.");

// A streamed tool answer: plain text chunks, then one done frame with the shaped answer.
const ev = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const toolStreamDeps: Deps = {
  ...deps,
  fetch: (async () =>
    new Response(
      ev({ choices: [{ delta: { content: "Drink " } }] }) +
        ev({
          choices: [
            {
              delta: {
                tool_calls: [{ index: 0, function: { name: "log_water", arguments: '{"ml":' } }],
              },
            },
          ],
        }) +
        ev({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "600}" } }] } }] }) +
        "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } },
    )) as typeof fetch,
};
const toolSres = await handle(
  new Request("https://x/v2/assistant/stream", {
    method: "POST",
    headers: { authorization: `Bearer ${await token({ sub: "v2-stream" })}` },
    body: JSON.stringify(ok),
  }),
  env,
  toolStreamDeps,
);
assert.equal(toolSres.status, 200);
const toolFrames = (await toolSres.text()).split("\n\n").filter(Boolean).map((l) => l.slice(5));
assert.equal(toolFrames.length, 2, "one text frame + done");
assert.deepEqual(JSON.parse(toolFrames[0]), { t: "Drink " });
const toolDone = JSON.parse(toolFrames[1]) as any;
assert.equal(toolDone.done, true);
assert.equal(toolDone.reply, "Tap Apply to add 600 ml of water.", "the done reply names the proposal, not the streamed claim");
assert.deepEqual(toolDone.actions, [{ type: "log_water", ml: 600 }]);
assert.equal(toolDone.via, "groq-tools");

// A model that refuses tools still streams a usable v2 answer from the JSON route.
const toolRefusedDeps: Deps = {
  ...deps,
  fetch: (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { tools?: unknown };
    if (body.tools) return new Response("tools unsupported", { status: 400 });
    return new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }));
  }) as typeof fetch,
};
const refusedSres = await handle(
  new Request("https://x/v2/assistant/stream", {
    method: "POST",
    headers: { authorization: `Bearer ${await token({ sub: "v2-stream-fallback" })}` },
    body: JSON.stringify(ok),
  }),
  env,
  toolRefusedDeps,
);
assert.equal(refusedSres.status, 200);
const refusedFrames = (await refusedSres.text()).split("\n\n").filter(Boolean).map((l) => l.slice(5));
const refusedDone = JSON.parse(refusedFrames.at(-1) ?? "{}") as any;
assert.equal(refusedDone.via, "groq-json");
assert.equal(refusedDone.items.length, 2, "legacy JSON normalized into the v2 done frame");

// A tool call with unusable arguments is dropped without losing the reply text.
assert.equal(shapeToolAnswer("", [{ name: "drop_table", arguments: "{}" }]), null);
assert.equal(shapeToolAnswer("Hi", [{ name: "log_water", arguments: "nope" }])!.actions.length, 0);


// Actions: only known verbs with valid payloads survive, so a bad model reply cannot act.
assert.deepEqual(shapeAction({ type: "log_water", ml: 500 })?.ml, 500);
assert.equal(shapeAction({ type: "log_water", ml: "lots" }), null);
assert.equal(shapeAction({ type: "log_weight", kg: 900 })?.kg, 400, "out of range clamps");
assert.equal(shapeAction({ type: "log_weight", kg: "heavy" }), null);
assert.equal(shapeAction({ type: "log_meal", slot: "Brunch", text: "x" }), null);
assert.equal(shapeAction({ type: "log_meal", slot: "Lunch", text: "" }), null);
assert.equal(stripLogIds("Updated dal (id: Ab12Cd34)."), "Updated dal.", "paren id form stripped");
assert.equal(shapeAction({ type: "set_profile", field: "password", value: "x" }), null);
assert.equal(shapeAction({ type: "set_profile", field: "waterGoalMl", value: 2500 })?.value, 2500);
assert.equal(shapeAction({ type: "set_profile", field: "sleepGoalHours", value: "8" })?.value, 8);
assert.equal(shapeAction({ type: "delete_everything" }), null);
assert.equal(shapeAction(null), null);

// Corrections need a log id; a missing id, bad date or unknown slot drops the action.
assert.deepEqual(shapeAction({ type: "remove_meal", id: "abc" }), { type: "remove_meal", id: "abc" });
assert.equal(shapeAction({ type: "remove_meal" }), null);
assert.deepEqual(shapeAction({ type: "update_meal", id: "abc", kcal: "300" }), {
  type: "update_meal",
  id: "abc",
  title: null,
  kcal: 300,
  protein: null,
  carbs: null,
  fat: null,
});
assert.equal(shapeAction({ type: "update_meal", id: "abc" }), null, "an update needs one field");
assert.deepEqual(shapeAction({ type: "move_meal", id: "abc", date: "2026-12-09" }), {
  type: "move_meal",
  id: "abc",
  date: "2026-12-09",
  slot: null,
});
assert.equal(shapeAction({ type: "move_meal", id: "abc", date: "2026-02-31" }), null);
assert.equal(shapeAction({ type: "move_meal", id: "abc", slot: "Brunch" }), null);
assert.equal(shapeAction({ type: "move_meal", id: "abc" }), null, "a move needs a date or slot");
assert.deepEqual(shapeAction({ type: "undo_last_meal" }), { type: "undo_last_meal" });
assert.equal(shapeAnswer('{"reply":"ok","items":[],"action":{"type":"log_water","ml":250}}')!.action!.type, "log_water");
assert.equal(shapeAnswer('{"reply":"ok","items":[],"action":{"type":"drop_table"}}')!.action, null);

// Several requested changes survive as several actions, in order, deduped and capped.
const multi = shapeAnswer(
  JSON.stringify({
    reply: "Set all three.",
    items: [],
    actions: [
      { type: "set_profile", field: "waterGoalMl", value: 3000 },
      { type: "set_profile", field: "sleepGoalHours", value: 7.5 },
      { type: "set_profile", field: "waterGoalMl", value: 3000 },
      { type: "set_profile", field: "waterGoalMl", value: 3500 },
      { type: "set_profile", field: "weightKg", value: 72 },
      { type: "set_profile", field: "age", value: 30 },
    ],
    action: { type: "drop_table" },
  }),
)!;
assert.equal(multi.actions.length, 4, "cap at four actions");
assert.deepEqual(multi.actions[0], { type: "set_profile", field: "waterGoalMl", value: 3000 });
assert.equal(multi.actions[1].type, "set_profile");
assert.deepEqual(multi.action, multi.actions[0], "legacy field points at the first action");

// A proposal's reply is built from the action, never the model's wording: no pre-Apply claims.
const proposalOf = (actions: unknown[], reply = "Got it, 2 ml water logged.") =>
  shapeAnswer(JSON.stringify({ reply, items: [], actions }))!.reply;
assert.equal(proposalOf([{ type: "log_water", ml: 2 }]), "Tap Apply to add 2 ml of water.");
assert.equal(proposalOf([{ type: "log_weight", kg: 70 }]), "Tap Apply to save 70 kg.");
assert.equal(proposalOf([{ type: "log_sleep", hours: 8 }]), "Tap Apply to save 8 hrs of sleep.");
assert.equal(
  proposalOf([{ type: "log_meal", slot: "Lunch", text: "dal and rice", kcal: 400 }]),
  "Tap Apply to log lunch: dal and rice (400 kcal).",
);
assert.equal(
  proposalOf([{ type: "set_profile", field: "waterGoalMl", value: 3000 }]),
  "Tap Apply to update your water goal to 3000 ml.",
);
assert.equal(
  proposalOf([{ type: "set_profile", field: "goal", value: "fatloss" }]),
  "Tap Apply to update your goal to fat loss.",
);
assert.equal(
  proposalOf([{ type: "set_targets", calories: 2000, protein: 120, carbs: null, fat: null }]),
  "Tap Apply to update your targets to 2000 kcal, 120 g protein.",
);
assert.equal(proposalOf([{ type: "undo_last_meal" }]), "Tap Apply to undo the last meal.");
assert.equal(proposalOf([{ type: "plan", text: "Breakfast: oats" }]), "Tap Apply to replace your week with this plan.");
assert.equal(
  proposalOf([{ type: "update_meal", id: "abc", kcal: 350 }]),
  "Tap Apply to update that meal to 350 kcal.",
);
assert.equal(
  proposalOf([{ type: "move_meal", id: "abc", date: null, slot: "Dinner" }]),
  "Tap Apply to move that meal to Dinner.",
);
assert.equal(
  proposalOf([{ type: "log_water", ml: 200 }, { type: "log_weight", kg: 70 }]),
  "Tap Apply to add 200 ml of water and save 70 kg.",
);
assert.equal(
  proposalOf([
    { type: "remove_meal", id: "abc" },
    { type: "log_water", ml: 200 },
    { type: "undo_last_meal" },
  ]),
  "Tap Apply to remove that meal, add 200 ml of water and undo the last meal.",
);
assert.equal(
  shapeAnswer('{"reply":"Looks like dal and roti.","items":[]}')!.reply,
  "Looks like dal and roti.",
  "a plain answer keeps the model's words",
);

// The bracketed log id is an action handle, never reply text.
assert.equal(
  shapeAnswer('{"reply":"Removed dal [Ab12Cd34Ef56Gh78].","items":[],"actions":[]}')!.reply,
  "Removed dal.",
);

// Language is judged from the user's words after the app data block, not from the block itself.
assert.equal(replyLanguage("What should I eat for lunch?"), "English");
assert.equal(replyLanguage("Aaj lunch mein kya khaun?"), "Hinglish");
assert.equal(replyLanguage("आज खाने में क्या खाऊं?"), "Hindi");
assert.equal(
  replyLanguage("Tuesday, 9 December: dal, roti. End of app data.\nWhat should I eat for lunch?"),
  "English",
  "English app data must not switch the reply language",
);
assert.equal(
  replyLanguage(
    "App data. End of app data.\nPlease import this plan.\n\nAttached file: week.txt\n\nSomvaar: dal aur roti",
  ),
  "English",
  "the pasted plan is data, not the prompt's language",
);

// Streaming route: SSE frames carrying text deltas, then a done frame.
const sseDeps: Deps = {
  getKeys: async () => [jwk],
  now: () => Date.now(),
  fetch: (async () =>
    new Response(
      `data: ${JSON.stringify({ choices: [{ delta: { content: '{"reply":"Dal ' } }] })}\n\n` +
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'and roti."}' } }] })}\n\n` +
        "data: [DONE]\\n\\n",
      { headers: { "content-type": "text/event-stream" } },
    )) as typeof fetch,
};
const sres = await handle(
  new Request("https://x/v1/assistant/stream", {
    method: "POST",
    headers: { authorization: `Bearer ${await token()}` },
    body: JSON.stringify(ok),
  }),
  env,
  sseDeps,
);
assert.equal(sres.status, 200);
assert.match(sres.headers.get("content-type") ?? "", /text\/event-stream/);
const frames = (await sres.text()).split("\n\n").filter(Boolean).map((l) => l.slice(5));
assert.equal(frames.length, 3, "two text frames + done");
assert.match(frames[0], /Dal /);
assert.match(frames[1], /roti/);
assert.match(frames[2], /"done":true/);
assert.equal((await handle(new Request("https://x/v1/assistant/stream", { method: "POST", body: "{}" }), env, sseDeps)).status, 401);

// Pace limit: ten text turns a minute, the eleventh refused; lanes tally separately. Each test
// uses a fresh uid because the Map is module-level.
groqStatus = 200; // the fallback tests above left Groq "down"; the pace tests need it up
const tokFor = async (sub: string) => token({ sub });
const textStatus = async (sub: string) => (await post(ok, await tokFor(sub))).status;
for (let i = 0; i < 10; i++) assert.equal(await textStatus("rl-text"), 200, `text turn ${i + 1} fits the minute`);
const refused = await post(ok, await tokFor("rl-text"));
assert.equal(refused.status, 429);
assert.equal(JSON.parse(await refused.text()).retryAfter > 0, true, "refusal says how long to wait");
assert.equal(await textStatus("rl-other"), 200, "another account is untouched by rl-text's tally");

// The window refills with the clock: past deps.now()'s window edge, the same uid is allowed again.
let clock = 30_000;
const clockDeps: Deps = { getKeys: async () => [jwk], now: () => clock, fetch: deps.fetch as typeof fetch };
const clockStatus = async () =>
  (
    await handle(
      new Request("https://x/v1/assistant", {
        method: "POST",
        headers: { authorization: `Bearer ${await tokFor("rl-clock")}` },
        body: JSON.stringify(ok),
      }),
      env,
      clockDeps,
    )
  ).status;
for (let i = 0; i < 10; i++) await clockStatus();
assert.equal(await clockStatus(), 429, "the tally ran dry within the minute");
clock = 90_000; // past the 60 s window that opened at 30 s
assert.equal(await clockStatus(), 200, "a new minute refills the bucket");

// The IP wall: forty text turns a minute from one address, then a 429 that names the wait.
const ipNow = Date.now();
const ipDeps: Deps = { getKeys: async () => [jwk], now: () => ipNow, fetch: deps.fetch as typeof fetch };
for (let i = 0; i < 40; i++) assert.equal(takeIpToken("198.51.100.7", "assistant", ipNow), 0, `IP turn ${i + 1} fits the minute`);
assert.equal(takeIpToken("198.51.100.7", "assistant", ipNow) > 0, true, "the 41st turn from one IP waits");
const ipRefused = await handle(
  new Request("https://x/v1/assistant", {
    method: "POST",
    headers: { authorization: `Bearer ${await tokFor("rl-ip")}`, "cf-connecting-ip": "198.51.100.7" },
    body: JSON.stringify(ok),
  }),
  env,
  ipDeps,
);
assert.equal(ipRefused.status, 429, "the handler reads cf-connecting-ip");
assert.equal(JSON.parse(await ipRefused.text()).retryAfter > 0, true);
assert.equal(takeIpToken("198.51.100.8", "assistant", ipNow), 0, "another IP keeps its own bucket");

// Voice lane: five notes a minute, separate from text. The mock's chat-shaped reply fails audio
// parsing, so an allowed note returns 503 and a refused one 429.
const voiceStatus = async (uid: string, size: number) =>
  (
    await handle(
      new Request("https://x/v1/voice/transcribe", {
        method: "POST",
        headers: { authorization: `Bearer ${await tokFor(uid)}` },
        body: (() => {
          const f = new FormData();
          f.append("audio", new File([new Uint8Array(size)], "note.m4a", { type: "audio/mp4" }));
          return f;
        })(),
      }),
      env,
      deps,
    )
  ).status;
assert.equal(await voiceStatus("rl-voice", 100), 503);
assert.equal(await voiceStatus("rl-voice", 100), 503);
assert.equal(await voiceStatus("rl-voice", 100), 503);
assert.equal(await voiceStatus("rl-voice", 100), 503);
assert.equal(await voiceStatus("rl-voice", 100), 503);
assert.equal(await voiceStatus("rl-voice", 100), 429, "a sixth voice note waits for the next minute");
// Oversized audio is refused after the pace check but before any upstream call.
assert.equal(await voiceStatus("rl-size", 2_000_001), 413);
assert.equal(await voiceStatus("rl-size2", 2_000_000), 503, "exactly 2 MB still passes the cap");

// Translation lane: one short phrase per call, paced and metered separately. Groq answers first;
// Workers AI finishes when Groq is down.
let translateBody: { messages?: { role?: string; content?: string }[] } | null = null;
const translateDeps: Deps = {
  getKeys: async () => [jwk],
  now: () => Date.now(),
  fetch: (async (_url: string, init?: RequestInit) => {
    translateBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ choices: [{ message: { content: '  "I ate two rotis"  ' } }] }));
  }) as typeof fetch,
};
const translate = (body: unknown, tok: string, e = env, d = translateDeps) =>
  handle(
    new Request("https://x/v1/translate", {
      method: "POST",
      headers: { authorization: `Bearer ${tok}` },
      body: JSON.stringify(body),
    }),
    e,
    d,
  );
r = await translate({ text: "maine do roti khayi" }, await token({ sub: "tr-ok" }));
assert.equal(r.status, 200);
assert.equal((await r.json() as any).text, "I ate two rotis", "wrapping quotes are trimmed");
assert.equal(translateBody?.messages?.at(-1)?.content, "maine do roti khayi", "the phrase is sent as data");
assert.equal((await translate({ text: "" }, await token({ sub: "tr-empty" }))).status, 400);
assert.equal((await translate({ text: "x".repeat(801) }, await token({ sub: "tr-long" }))).status, 400);
assert.equal((await translate({ nope: 1 }, await token({ sub: "tr-bad" }))).status, 400);
assert.equal(
  (await handle(new Request("https://x/v1/translate", { method: "POST", body: '{"text":"hi"}' }), env, translateDeps)).status,
  401,
  "an unsigned request never reaches a model",
);
const translateStatus = async (sub: string) => (await translate({ text: "dal" }, await tokFor(sub))).status;
for (let i = 0; i < 20; i++) {
  assert.equal(await translateStatus("rl-tr"), 200, `phrase ${i + 1} fits the minute`);
}
assert.equal(await translateStatus("rl-tr"), 429, "the 21st phrase waits for the next minute");
assert.equal(await textStatus("rl-tr"), 200, "translation spending never touched the chat lane");
// Groq down -> Workers AI; both down -> 503, so the composer keeps the source text.
groqStatus = 429;
const trAi: Env = { ...env, AI: { run: async () => ({ response: "I ate dal" }) } };
r = await translate({ text: "maine dal khaya" }, await token({ sub: "tr-ai" }), trAi, deps);
assert.equal(r.status, 200);
assert.equal((await r.json() as any).text, "I ate dal");
assert.equal((await translate({ text: "x" }, await token({ sub: "tr-down" }), env, deps)).status, 503);
groqStatus = 200;

// Label lane: one close-up per call, read with the label prompt and paced separately.
let labelBody: { messages?: { role?: string; content?: unknown }[] } | null = null;
const labelAnswer = JSON.stringify({
  title: "Peanut Chikki",
  brand: "Nutri",
  serving: "25 g",
  kcal100g: 480,
  protein100g: 12.4,
  carbs100g: 60.2,
  fat100g: 21.1,
});
const labelDeps: Deps = {
  getKeys: async () => [jwk],
  now: () => Date.now(),
  fetch: (async (_url: string, init?: RequestInit) => {
    labelBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(
      JSON.stringify({ choices: [{ message: { content: "```json\n" + labelAnswer + "\n```" } }] }),
    );
  }) as typeof fetch,
};
const labelPost = (body: unknown, tok: string, e = env, d = labelDeps) =>
  handle(
    new Request("https://x/v1/label", {
      method: "POST",
      headers: { authorization: `Bearer ${tok}` },
      body: JSON.stringify(body),
    }),
    e,
    d,
  );
r = await labelPost({ image: "A".repeat(64) }, await token({ sub: "lb-ok" }));
assert.equal(r.status, 200);
const label = (await r.json() as any).product;
assert.equal(label.title, "Peanut Chikki");
assert.equal(label.brand, "Nutri");
assert.equal(label.kcal100g, 480);
assert.equal(label.protein100g, 12.4);
assert.equal(labelBody?.messages?.[0]?.role, "system", "the label prompt, not the chat prompt");
assert.match(JSON.stringify(labelBody), /image_url/, "the photo rides the user turn");
assert.equal((await labelPost({}, await token({ sub: "lb-noimg" }))).status, 400);
assert.equal((await labelPost({ image: "<script>" }, await token({ sub: "lb-bad" }))).status, 400);
assert.equal(
  (await handle(new Request("https://x/v1/label", { method: "POST", body: '{"image":"AAAA"}' }), env, labelDeps)).status,
  401,
  "an unsigned label photo never reaches a model",
);
const notLabelDeps: Deps = {
  ...labelDeps,
  fetch: (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: '{"error":"not a label"}' } }] }))) as typeof fetch,
};
assert.equal((await labelPost({ image: "A".repeat(64) }, await token({ sub: "lb-no" }), env, notLabelDeps)).status, 422);
const labelAi: Env = { ...env, AI: { run: async () => ({ response: labelAnswer }) } };
const labelDownDeps: Deps = {
  ...labelDeps,
  fetch: (async () => new Response("nope", { status: 429 })) as typeof fetch,
};
assert.equal(
  (await labelPost({ image: "A".repeat(64) }, await token({ sub: "lb-ai" }), labelAi, labelDownDeps)).status,
  200,
  "Workers AI reads the label when Groq fails",
);
for (let i = 0; i < 4; i++) {
  assert.equal((await labelPost({ image: "A".repeat(64) }, await token({ sub: "rl-label" }))).status, 200, `label ${i + 1} fits the minute`);
}
assert.equal(
  (await labelPost({ image: "A".repeat(64) }, await token({ sub: "rl-label" }))).status,
  429,
  "the 5th label photo waits for the next minute",
);
assert.equal(shapeLabel("no json here"), null);
assert.equal(shapeLabel(JSON.stringify({ title: "x", kcal100g: 2000, protein100g: 1, carbs100g: 1, fat100g: 1 })), null, "an impossible kcal value is refused");
assert.equal(shapeLabel(JSON.stringify({ title: "Paneer", kcal100g: 265, protein100g: 18.3, carbs100g: 3.4, fat100g: 20.8 }))?.title, "Paneer");
assert.equal(dayLimits({}).label, 15, "label reading has its own daily allowance");
assert.equal(dayLimits({ DAY_LIMIT_LABEL: "2" }).label, 2, "the label wall is a var too");

// Daily free meter: 30 text turns and 30 voice notes per account per UTC day, stored in KV so
// limits survive isolates. The clock advances a minute per turn to bypass pacing; both lanes
// answer 200, and only a meter refusal returns 429.
const kvStore = new Map<string, string>();
const meterEnv: Env = {
  ...env,
  USAGE: {
    get: async (k) => kvStore.get(k) ?? null,
    put: async (k, v) => void kvStore.set(k, v),
  },
};
const DAY = 86_400_000;
let dayClock = Date.UTC(2026, 9, 22, 12); // fixed noon UTC, far from every midnight edge
const dayDeps: Deps = {
  getKeys: async () => [jwk],
  now: () => dayClock,
  fetch: (async (url: string, init?: RequestInit) => {
    // The meter tests need successful voice turns, not just the chat mock's JSON.
    if (String(url).includes("/audio/transcriptions")) {
      return new Response(JSON.stringify({ text: "dal" }));
    }
    return (deps.fetch as typeof fetch)(url, init);
  }) as typeof fetch,
};
const meterText = async (sub: string) =>
  handle(
    new Request("https://x/v1/assistant", {
      method: "POST",
      headers: { authorization: `Bearer ${await tokFor(sub)}` },
      body: JSON.stringify(ok),
    }),
    meterEnv,
    dayDeps,
  );
const meterStatus = async (sub: string) => (await meterText(sub)).status;
const meterVoice = async (sub: string) =>
  handle(
    new Request("https://x/v1/voice/transcribe", {
      method: "POST",
      headers: { authorization: `Bearer ${await tokFor(sub)}` },
      body: (() => {
        const f = new FormData();
        f.append("audio", new File([new Uint8Array(100)], "note.m4a", { type: "audio/mp4" }));
        return f;
      })(),
    }),
    meterEnv,
    dayDeps,
  );
const meterVoiceStatus = async (sub: string) => (await meterVoice(sub)).status;

const day = new Date(dayClock).toISOString().slice(0, 10);
for (let i = 0; i < 30; i++) {
  assert.equal(await meterStatus("quota-a"), 200, `free turn ${i + 1} fits the day`);
  dayClock += 61_000; // a fresh minute each turn, so the pace wall never mixes into the meter
}
const over = await meterText("quota-a");
assert.equal(over.status, 429, "the 31st turn of the day is refused");
assert.equal(JSON.parse(await over.text()).error, "quota", "the daily wall says quota, not the pace wall");
assert.equal(kvStore.get(`d/quota-a/${day}/assistant`), "30", "the count rides the key's own day");
for (let i = 0; i < 30; i++) {
  assert.equal(await meterVoiceStatus("quota-v"), 200, `voice note ${i + 1} fits the day`);
  dayClock += 61_000;
}
assert.equal(await meterVoiceStatus("quota-v"), 429, "the 31st voice note waits for tomorrow");
for (let i = 0; i < 30; i++) {
  await meterVoiceStatus("quota-v2");
  dayClock += 61_000;
}
assert.equal(await meterStatus("quota-v2"), 200, "voice spending never touched the text allowance");
dayClock += DAY; // tomorrow: a fresh key for the same account, no state carried over
// The token's exp now needs the fake clock's date: exp from the host is a day behind the jump.
const fresh = await token({ sub: "quota-a", exp: Math.floor(dayClock / 1000) + 600 });
const r24 = await handle(
  new Request("https://x/v1/assistant", {
    method: "POST",
    headers: { authorization: `Bearer ${fresh}` },
    body: JSON.stringify(ok),
  }),
  meterEnv,
  dayDeps,
);
assert.equal(r24.status, 200, "midnight UTC refills the allowance");

// A failed turn is free: the count is written only after an answer exists, so a bad body, an
// upstream outage or an unreadable reply cannot burn the day's allowance.
const meterKey = (sub: string, lane = "assistant") =>
  `d/${sub}/${new Date(dayClock).toISOString().slice(0, 10)}/${lane}`;
const meterReq = async (sub: string, body: unknown, d = dayDeps) =>
  handle(
    new Request("https://x/v1/assistant", {
      method: "POST",
      headers: { authorization: `Bearer ${await token({ sub })}` },
      body: JSON.stringify(body),
    }),
    meterEnv,
    d,
  );
assert.equal((await meterReq("quota-bad", { messages: [] })).status, 400);
assert.equal(kvStore.has(meterKey("quota-bad")), false, "a rejected body spends nothing");
groqStatus = 429;
assert.equal((await meterReq("quota-down", ok)).status, 503);
assert.equal(kvStore.has(meterKey("quota-down")), false, "an upstream outage spends nothing");
groqStatus = 200;
const garbledDeps: Deps = {
  getKeys: async () => [jwk],
  now: () => dayClock,
  fetch: (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: "sorry, no json" } }] }))) as typeof fetch,
};
assert.equal((await meterReq("quota-garbled", ok, garbledDeps)).status, 502);
assert.equal(kvStore.has(meterKey("quota-garbled")), false, "an unreadable answer spends nothing");

// Allowlisted accounts skip the daily meter and the per-minute pace gate, and spend no KV count.
for (const email of ["support.unihaul@gmail.com", "shivamnagar3931@gmail.com"]) {
  const tok = await token({ sub: `unlimited-${email}`, email });
  for (let i = 0; i < 25; i++) {
    const r = await handle(
      new Request("https://x/v1/assistant", {
        method: "POST",
        headers: { authorization: `Bearer ${tok}` },
        body: JSON.stringify(ok),
      }),
      meterEnv,
      { getKeys: async () => [jwk], now: () => dayClock, fetch: deps.fetch },
    );
    assert.equal(r.status, 200, `${email} turn ${i + 1} has no quota or pace wall`);
  }
  assert.equal(kvStore.has(meterKey(`unlimited-${email}`)), false, "allowlisted turns are not metered");
}

// Streams charge once when the answer completes, and stay free when the stream never answers.
const sseMeterDeps: Deps = { getKeys: async () => [jwk], now: () => dayClock, fetch: sseDeps.fetch };
const streamReq = async (sub: string, d: Deps = sseMeterDeps) =>
  handle(
    new Request("https://x/v1/assistant/stream", {
      method: "POST",
      headers: { authorization: `Bearer ${await token({ sub })}` },
      body: JSON.stringify(ok),
    }),
    meterEnv,
    d,
  );
const goodStream = await streamReq("quota-stream");
assert.equal(goodStream.status, 200);
await goodStream.text();
assert.equal(kvStore.get(meterKey("quota-stream")), "1", "a finished stream spends one turn");
// The v2 tool stream charges the same single turn on its done frame.
const v2MeterDeps: Deps = {
  ...sseMeterDeps,
  fetch: (async () =>
    new Response(
      ev({ choices: [{ delta: { content: "Hi" } }] }) +
        ev({ done: true, reply: "Hi", items: [], actions: [], via: "groq-tools" }) +
        "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } },
    )) as typeof fetch,
};
const v2Meter = await handle(
  new Request("https://x/v2/assistant/stream", {
    method: "POST",
    headers: { authorization: `Bearer ${await token({ sub: "quota-v2-stream" })}` },
    body: JSON.stringify(ok),
  }),
  meterEnv,
  v2MeterDeps,
);
assert.equal(v2Meter.status, 200);
await v2Meter.text();
assert.equal(kvStore.get(meterKey("quota-v2-stream")), "1", "a finished tool stream spends one turn");
const deadStreamDeps: Deps = {
  getKeys: async () => [jwk],
  now: () => dayClock,
  fetch: (async () => new Response("nope", { status: 429 })) as typeof fetch,
};
assert.equal((await streamReq("quota-stream-down", deadStreamDeps)).status, 503);
assert.equal(kvStore.has(meterKey("quota-stream-down")), false, "a dead stream spends nothing");

// Translation failures are free too; the lane wall only moves on a returned phrase.
groqStatus = 429;
assert.equal((await translate({ text: "dal" }, await token({ sub: "quota-tr-down" }), meterEnv, deps)).status, 503);
assert.equal(kvStore.has(meterKey("quota-tr-down", "translate")), false);
groqStatus = 200;

// The allowance is a Worker var; 3 refuses the 4th turn and an unreadable var falls back.
const varEnv: Env = { ...meterEnv, DAY_LIMIT_ASSISTANT: "3" };
const varStatus = async () =>
  handle(
    new Request("https://x/v1/assistant", {
      method: "POST",
      headers: { authorization: `Bearer ${await token({ sub: "quota-var", exp: Math.floor(dayClock / 1000) + 600 })}` },
      body: JSON.stringify(ok),
    }),
    varEnv,
    dayDeps,
  ).then((r) => r.status);
for (let i = 0; i < 3; i++) await varStatus();
assert.equal(await varStatus(), 429, "the var moves the wall: the 4th turn waits for tomorrow");
const junkEnv: Env = { ...meterEnv, DAY_LIMIT_ASSISTANT: "banana" };
assert.equal(
  dayLimits(junkEnv).assistant,
  30,
  "an unreadable var falls back to the written default",
);
assert.equal(dayLimits({}).translate, 80, "a phrase translates without spending a chat turn");
assert.equal(dayLimits({ DAY_LIMIT_TRANSLATE: "3" }).translate, 3, "the translate wall is a var too");

// Up to four photos ride the last user turn; more than four or invalid base64 is refused before
// any provider call.
let lastGroqBody: { messages?: { role?: string; content?: unknown }[] } | null = null;
const multiDeps: Deps = {
  ...deps,
  fetch: (async (_url: string, init?: RequestInit) => {
    lastGroqBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }));
  }) as typeof fetch,
};
const multiPost = (body: unknown, tok: string) =>
  handle(
    new Request("https://x/v1/assistant", {
      method: "POST",
      headers: { authorization: `Bearer ${tok}` },
      body: JSON.stringify(body),
    }),
    env,
    multiDeps,
  );
r = await multiPost(
  { messages: [{ role: "user", text: "two photos of one thali" }], images: ["A".repeat(16), "B".repeat(16)] },
  await token(),
);
assert.equal(r.status, 200);
const multiContent = lastGroqBody?.messages?.at(-1)?.content as { type?: string }[];
assert.equal(
  multiContent.filter((c) => c.type === "image_url").length,
  2,
  "both photos ride the last user turn",
);
assert.equal(
  (await multiPost({ messages: [{ role: "user", text: "x" }], images: ["A".repeat(16), "", ""] }, await token())).status,
  400,
  "an empty photo is not an image",
);
assert.equal(
  (
    await multiPost(
      { messages: [{ role: "user", text: "x" }], images: ["A", "B", "C", "D", "E"] },
      await token(),
    )
  ).status,
  400,
  "a fifth photo is refused",
);
// The app builds the image list unconditionally, so a text-only chat sends `images: []`.
// Rejecting it made every plain message fail; the field must be treated as absent when empty.
r = await multiPost({ messages: [{ role: "user", text: "hi" }], images: [] }, await token({ sub: "multi-empty" }));
assert.equal(r.status, 200, "an empty image list is a text message");
const emptyContent = lastGroqBody?.messages?.at(-1)?.content as string;
assert.equal(typeof emptyContent, "string", "no image parts without a photo");

// Sarvam Saaras lane: key rides the header, Hindi speech translates, Groq catches failures.
let sarvamSttUrl = "";
let sarvamSttKey = "";
let sarvamSttMode = "";
const sttDeps: Deps = {
  ...deps,
  fetch: (async (url: string, init?: RequestInit) => {
    sarvamSttUrl = String(url);
    sarvamSttKey = new Headers(init?.headers).get("api-subscription-key") ?? "";
    sarvamSttMode = (init?.body as FormData)?.get("mode") as string;
    return new Response(JSON.stringify({ transcript: "dal tadka and 2 roti" }));
  }) as typeof fetch,
};
const voiceForm = (lang: string) => {
  const form = new FormData();
  form.append("audio", new File(["x"], "note.m4a", { type: "audio/mp4" }));
  form.append("language_code", lang);
  return form;
};
r = await handle(
  new Request("https://x/v1/voice/transcribe", {
    method: "POST",
    headers: { authorization: `Bearer ${await token({ sub: "voice-sarvam" })}` },
    body: voiceForm("hi-IN"),
  }),
  { ...env, SARVAM_API_KEY: "sk-test" },
  sttDeps,
);
assert.equal(r.status, 200);
assert.deepEqual(await r.json(), { text: "dal tadka and 2 roti", provider: "saaras" });
assert.equal(sarvamSttUrl, "https://api.sarvam.ai/speech-to-text");
assert.equal(sarvamSttKey, "sk-test");
assert.equal(sarvamSttMode, "codemix", "transcript stays in the spoken language");
// Sarvam down -> the recorded note still lands through Groq.
const sttFallbackDeps: Deps = {
  ...deps,
  fetch: (async (url: string) =>
    String(url).includes("api.sarvam.ai")
      ? new Response("down", { status: 500 })
      : new Response(JSON.stringify({ text: "fallback words", segments: [] }))) as typeof fetch,
};
r = await handle(
  new Request("https://x/v1/voice/transcribe", {
    method: "POST",
    headers: { authorization: `Bearer ${await token({ sub: "voice-fallback" })}` },
    body: voiceForm("en-IN"),
  }),
  { ...env, SARVAM_API_KEY: "sk-test" },
  sttFallbackDeps,
);
assert.equal(r.status, 200);
assert.deepEqual(await r.json(), { text: "fallback words", provider: "groq" });

// Sarvam Mayura lane: Punjabi source is named, the model rides the request.
let mayuraBody: any = null;
const mayuraDeps: Deps = {
  ...deps,
  fetch: (async (_url: string, init?: RequestInit) => {
    mayuraBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ translated_text: "two rotis and dal" }));
  }) as typeof fetch,
};
r = await handle(
  new Request("https://x/v1/translate", {
    method: "POST",
    headers: { authorization: `Bearer ${await token({ sub: "translate-sarvam" })}`, "content-type": "application/json" },
    body: JSON.stringify({ text: "ਦੋ ਰੋਟੀਆਂ ਤੇ ਦਾਲ", source: "pa" }),
  }),
  { ...env, SARVAM_API_KEY: "sk-test" },
  mayuraDeps,
);
assert.equal(r.status, 200);
assert.deepEqual(await r.json(), { text: "two rotis and dal" });
assert.equal(mayuraBody.model, "mayura:v1");
assert.equal(mayuraBody.source_language_code, "pa-IN");
assert.equal(mayuraBody.target_language_code, "en-IN");

// Sarvam 105B lane: text answers ride Sarvam first; photos never reach it.
let sarvamChatCalls = 0;
let sarvamChatModel = "";
const chatDeps: Deps = {
  ...deps,
  fetch: (async (url: string, init?: RequestInit) => {
    if (String(url).includes("api.sarvam.ai")) {
      sarvamChatCalls++;
      sarvamChatModel = (JSON.parse(String(init?.body ?? "{}")) as any).model;
      return new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }));
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }));
  }) as typeof fetch,
};
r = await handle(
  new Request("https://x/v1/assistant", {
    method: "POST",
    headers: { authorization: `Bearer ${await token({ sub: "sarvam-chat" })}` },
    body: JSON.stringify(ok),
  }),
  { ...env, SARVAM_API_KEY: "sk-test" },
  chatDeps,
);
assert.equal(r.status, 200);
assert.equal((await r.json() as any).via, "sarvam-105b");
assert.equal(sarvamChatModel, "sarvam-105b");
const sarvamCallsBeforePhoto = sarvamChatCalls;
r = await handle(
  new Request("https://x/v1/assistant", {
    method: "POST",
    headers: { authorization: `Bearer ${await token({ sub: "sarvam-photo" })}` },
    body: JSON.stringify({ messages: [{ role: "user", text: "what is this plate" }], imageBase64: "AAAA" }),
  }),
  { ...env, SARVAM_API_KEY: "sk-test" },
  chatDeps,
);
assert.equal(r.status, 200);
assert.equal((await r.json() as any).via, "groq", "vision stays on the Groq lane");
assert.equal(sarvamChatCalls, sarvamCallsBeforePhoto);

// Bulbul lane: Hindi text comes back as base64 mp3 with the persona voice named.
let ttsBody: any = null;
const ttsDeps: Deps = {
  ...deps,
  fetch: (async (_url: string, init?: RequestInit) => {
    ttsBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ audios: ["QUJD"] }));
  }) as typeof fetch,
};
r = await handle(
  new Request("https://x/v1/voice/speak", {
    method: "POST",
    headers: { authorization: `Bearer ${await token({ sub: "speak-sarvam" })}`, "content-type": "application/json" },
    body: JSON.stringify({ text: "Aaj ka khana dal hai", language: "hi" }),
  }),
  { ...env, SARVAM_API_KEY: "sk-test" },
  ttsDeps,
);
assert.equal(r.status, 200);
assert.deepEqual(await r.json(), { audio: "QUJD" });
assert.equal(ttsBody.model, "bulbul:v4-flash");
assert.equal(ttsBody.speaker, "rahul_hi_conversational");
assert.equal(ttsBody.language_code, "hi-IN");
r = await handle(
  new Request("https://x/v1/voice/speak", {
    method: "POST",
    headers: { authorization: `Bearer ${await token({ sub: "speak-bad-lang" })}`, "content-type": "application/json" },
    body: JSON.stringify({ text: "hello", language: "ur" }),
  }),
  { ...env, SARVAM_API_KEY: "sk-test" },
  ttsDeps,
);
assert.equal(r.status, 400, "Urdu has no Bulbul voice and is refused");

console.log("worker ok");
