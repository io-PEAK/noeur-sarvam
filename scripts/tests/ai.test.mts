import {
  AiError,
  actionSummary,
  actionTitle,
  aiConfigured,
  askAssistant,
  askAssistantStreamed,
  assistantBody,
  extractReply,
  shapeAction,
  speechText,
  spokenSummary,
  stripLogIds,
} from "../../src/lib/ai";
import assert from "node:assert";

// extractReply parses partial JSON once and stops at the closing quote; these cover streaming and
// truncation edges.
assert.equal(extractReply('{"reply":"Dal '), "Dal ");
assert.equal(extractReply('{"reply":"Dal and 2 roti."}'), "Dal and 2 roti.");
assert.equal(extractReply('{"reply":"done","items":[]}'), "done");
assert.equal(extractReply('{"reply":"a line\\nbreak"}'), "a line\nbreak");
assert.equal(extractReply('{"reply":"quote \\" here"}'), 'quote " here');
assert.equal(extractReply('{"reply":"back\\\\slash"}'), "back\\slash");
assert.equal(extractReply('{"reply":""}'), "");
assert.equal(extractReply('{"items":[]}'), "");
assert.equal(extractReply('{"reply" : "spaced"}'), "spaced");
assert.equal(extractReply(""), "");
assert.equal(extractReply('{"reply":"'), "");
// A unicode escape must not leave a stray \u00XX behind.
assert.equal(extractReply('{"reply":"caf\\u00e9"}'), "café");

// A text-only send must not carry `images: []`: the Worker treats an explicit empty list as a
// malformed photo, so the field is omitted and the old single-image field stays unset too.
const emptyBody = assistantBody({ messages: [{ role: "user", text: "hi" }], images: [] });
assert.deepEqual(emptyBody, { messages: [{ role: "user", text: "hi" }], imageBase64: undefined, images: undefined });
assert.equal("images" in JSON.parse(JSON.stringify(emptyBody)), false, "empty images omitted from JSON");
assert.deepEqual(
  assistantBody({ messages: [{ role: "user", text: "hi" }], images: ["A", "B"] }),
  { messages: [{ role: "user", text: "hi" }], imageBase64: "A", images: ["A", "B"] },
  "the first photo also rides the old field",
);
assert.equal(
  assistantBody({ messages: Array.from({ length: 12 }, () => ({ role: "user" as const, text: "x" })) }).messages.length,
  10,
  "only the last ten turns ride",
);

// shapeAction is the shared contract; corrections need a log id, and a bad date or slot drops it.
assert.deepEqual(shapeAction({ type: "remove_meal", id: "log-1" }), { type: "remove_meal", id: "log-1" });
assert.equal(shapeAction({ type: "remove_meal", id: "  " }), null);
assert.deepEqual(shapeAction({ type: "update_meal", id: "log-1", protein: 12 }), {
  type: "update_meal",
  id: "log-1",
  title: null,
  kcal: null,
  protein: 12,
  carbs: null,
  fat: null,
});
assert.equal(shapeAction({ type: "update_meal", id: "log-1" }), null);
assert.deepEqual(shapeAction({ type: "move_meal", id: "log-1", slot: "Dinner" }), {
  type: "move_meal",
  id: "log-1",
  date: null,
  slot: "Dinner",
});
assert.equal(shapeAction({ type: "move_meal", id: "log-1", date: "2026-13-01" }), null);
assert.equal(shapeAction({ type: "move_meal", id: "log-1", slot: "Mid-morning" }), null);
assert.equal(shapeAction({ type: "move_meal", id: "log-1" }), null);
assert.deepEqual(shapeAction({ type: "undo_last_meal" }), { type: "undo_last_meal" });
assert.equal(shapeAction({ type: "set_profile", field: "glassMl", value: 240 }), null);
assert.equal(shapeAction({ type: "set_profile", field: "waterGoalMl", value: 200 })?.value, 500, "clamped");
assert.equal(shapeAction({ type: "set_profile", field: "diet", value: "Vegetarian" }), null, "enums are not guessed");
assert.equal(shapeAction({ type: "set_profile", field: "diet", value: "vegan" })?.value, "vegan");
assert.equal(shapeAction({ type: "set_targets", calories: 99999 })?.calories, 6000, "contract target ranges");
assert.equal(shapeAction({ type: "log_meal", slot: "Brunch", text: "x" }), null, "canonical slots only");
assert.deepEqual(shapeAction({ type: "log_meal", slot: "lunch", text: "2 roti" }), {
  type: "log_meal",
  slot: "Lunch",
  text: "2 roti",
  kcal: null,
});
assert.equal(shapeAction({ type: "log_water", ml: 0 })?.ml, 1, "water floor is 1 ml");
assert.equal(
  actionSummary({ type: "update_meal", id: "log-1", title: null, kcal: 420, protein: null, carbs: null, fat: null }),
  "Update this meal: 420 kcal",
);
assert.equal(
  actionSummary({ type: "move_meal", id: "log-1", date: "2026-12-09", slot: "Lunch" }),
  "Move this meal to Lunch, 2026-12-09",
);
// Profile cards name the field in the title and never show a raw model key.
assert.equal(actionTitle({ type: "set_profile", field: "waterGoalMl", value: 3000 }), "Water goal");
assert.equal(
  actionSummary({ type: "set_profile", field: "waterGoalMl", value: 3000 }),
  "3,000 ml",
);
assert.equal(
  actionSummary({
    type: "set_targets",
    calories: 2000,
    protein: 120,
    carbs: null,
    fat: null,
  }),
  "2,000 kcal, 120 g protein",
  "zero/null targets are omitted, numbers use separators",
);
assert.equal(
  actionSummary({ type: "set_profile", field: "sleepGoalHours", value: 7.5 }),
  "7.5 hours",
);
assert.equal(actionSummary({ type: "set_profile", field: "goal", value: "fatloss" }), "fat loss");

// Log ids are an internal handle. Bracketed ids with a digit, bare "id:" fields and the
// applied/dismissed markers never reach the bubble.
assert.equal(stripLogIds("Removed roti [Ab12Cd34Ef56Gh78]."), "Removed roti.");
assert.equal(stripLogIds("Updated dal (id: Ab12Cd34)."), "Updated dal.");
assert.equal(stripLogIds("Done [applied]"), "Done");
assert.equal(stripLogIds("Tuesday [not an id]"), "Tuesday [not an id]");
assert.equal(stripLogIds("Use 2 rotis"), "Use 2 rotis");

// A used-up day must read as quota with the reset wait, not as a generic busy answer.
const realFetch = globalThis.fetch;
const answer429 = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 429,
    headers: { "content-type": "application/json" },
  });
const ask = () =>
  askAssistant({ messages: [{ role: "user", text: "hi" }], getToken: async () => "t" }).then(
    () => null,
    (e: unknown) => e,
  );

globalThis.fetch = (async () => answer429({ error: "quota", retryAfter: 90 })) as typeof fetch;
const quotaErr = await ask();
assert.equal(quotaErr instanceof AiError, true);
assert.equal(quotaErr instanceof AiError && quotaErr.kind, "quota");
assert.equal(quotaErr instanceof AiError && quotaErr.retryAfter, 90);

globalThis.fetch = (async () => answer429({ error: "rate limit", retryAfter: 7 })) as typeof fetch;
const busyErr = await ask();
assert.equal(busyErr instanceof AiError, true);
assert.equal(busyErr instanceof AiError && busyErr.kind, "busy");
assert.match(busyErr instanceof AiError ? busyErr.message : "", /7s/);

assert.equal(aiConfigured(), true, "the public worker URL is the default");

// v2 streaming: plain text frames plus one done frame carrying proposals; no JSON extraction.
const sseFrame = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
globalThis.fetch = (async (url: string) => {
  assert.match(String(url), /\/v2\/assistant\/stream$/);
  return new Response(
    sseFrame({ t: "Dal " }) +
      sseFrame({ t: "and 2 roti." }) +
      sseFrame({
        done: true,
        reply: "Dal and 2 roti.",
        items: [],
        actions: [{ type: "log_water", ml: 250 }],
        via: "groq-tools",
      }),
    { headers: { "content-type": "text/event-stream" } },
  );
}) as typeof fetch;
let seen = "";
const v2Answer = await askAssistantStreamed({
  messages: [{ role: "user", text: "hi" }],
  getToken: async () => "t",
  onText: (t) => {
    seen = t;
  },
});
assert.equal(v2Answer.reply, "Tap Apply to add 250 ml of water.");
assert.deepEqual(v2Answer.actions, [{ type: "log_water", ml: 250 }]);
assert.equal(seen, "Tap Apply to add 250 ml of water.", "onText receives plain text, not raw JSON");

// An older Worker has no v2 route: the app falls back to the v1 stream for this and later sends.
let v1Hits = 0;
globalThis.fetch = (async (url: string) => {
  if (String(url).includes("/v2/")) return new Response("not found", { status: 404 });
  v1Hits++;
  return new Response(
    `data: ${JSON.stringify({ t: '{"reply":"Fallback."}' })}\n\ndata: [DONE]\n\n`,
    { headers: { "content-type": "text/event-stream" } },
  );
}) as typeof fetch;
const fallbackAnswer = await askAssistantStreamed({
  messages: [{ role: "user", text: "hi" }],
  getToken: async () => "t",
});
assert.equal(fallbackAnswer.reply, "Fallback.");
assert.equal(v1Hits, 1, "the missing v2 route falls back to v1");

globalThis.fetch = realFetch;

// Spoken replies strip chat markdown before Bulbul ever sees the text.
assert.equal(speechText("You had **2 rotis** and `dal`."), "You had 2 rotis and dal.");
assert.equal(speechText("- first line\n- second line"), "first line second line");
assert.equal(
  spokenSummary("**Logged** roughly.", ["Lunch: dal tadka, 220 kcal"]),
  "Logged roughly. Lunch: dal tadka, 220 kcal",
);

console.log("ai ok");