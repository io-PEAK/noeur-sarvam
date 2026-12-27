# Noeur — API Reference

All Worker routes are `POST`, require `Authorization: Bearer <Firebase ID token>`, enforce request size limits, and run behind Cloudflare Workers (`worker/src/index.ts`). Model IDs are defined once in [sarvam-models.ts](../sarvam-models.ts).

## Cloudflare Worker Routes

### `POST /v1/assistant`
JSON response grounded in the user's daily logs, targets, and current plan. On text-only turns with `SARVAM_API_KEY` set:
1. Calls **Sarvam Prism** (`sarvam-prism` via `/v2/systemone`) to triage whether clarification is needed (e.g. missing portion size or ambiguous dish).
2. Calls **Sarvam 105B** (`sarvam-105b` via `/v2/chat/completions`).
3. Falls back to **Token Factory** (`glm5.3-flash` via `/v2/chat/completions`), then **Groq**, then **Cloudflare Workers AI**.

Photos bypass Sarvam chat and route to the vision-capable fallback lane.

```json
{
  "reply": "You are at 19 g of the 99 g you are aiming for.",
  "items": [{ "name": "2 rotis and dal", "unit": "plate", "qty": 1, "confidence": 0.9, "est_kcal": 420 }],
  "notes": ""
}
```

### `POST /v1/assistant/stream`
Same payload as `/v1/assistant`, streamed over Server-Sent Events (SSE).

### `POST /v2/assistant` and `POST /v2/assistant/stream`
Tool-schema routes using `worker/src/tools.ts`. The model emits structured tool calls which the Worker normalizes into the same `reply` / `items` / `actions` contract. The app prefers `/v2/assistant/stream` and falls back to v1 if needed. Set `ASSISTANT_TOOLS="off"` to disable tool mode.

### `POST /v1/voice/transcribe`
Multipart form upload (`audio`, optional `language_code`).
- Primary: **Saaras** (`saaras:v4`, `mode=codemix`, 43 Indian dish `keyterms` in `worker/src/sarvam.ts`) via `/speech-to-text`.
- Fallback: Groq Whisper transcription.
- Returns `{ "text": "...", "provider": "saaras" | "groq" }`.

### `POST /v1/voice/dictate`
Multipart form upload (`audio`, optional `language_code`, optional `context` reference ≤4,000 chars).
- Primary: **Dictate** clip API (`POST /v2/dictate`, `mode=codemix`, clean preset, vocabulary of foods/portions/exercises, caller-supplied reference) — fillers and self-corrections removed, numbers as digits.
- Fallback: Saaras, then Groq Whisper (same as transcribe).
- Returns `{ "text", "provider": "dictate" | "saaras" | "groq", "degraded", "corrections" }`.

### `POST /v1/analyze/weekly-report`
JSON body `{ "consent": true, "summary": { daysLogged, avgKcal, avgProteinG, waterDaysHit, waterGoalMl, workoutsCompleted, workoutsPlanned, sleepAvgHours, weightChangeKg } }`.
- Consent is mandatory; every summary field is range-validated server-side and the prompt is built from numbers only.
- Runs the deployed **Sarvam Cowork** agent `noeur-weekly-report` (Managed Agents REST) and returns `{ "report", "provider": "sarvam-cowork" }`.
- `503` until `COWORK_AGENT_ID` is set on the worker (see `scripts/cowork/provision-weekly-agent.mts`).

### `GET /v1/voice-agent/orgs/{org}/workspaces/{ws}/apps/{app}/url?interaction_type=call`
Signed-URL proxy for the **Sarvam Voice Agents** React Native SDK. The SDK sends the Firebase
token in `customHeaders`; the worker verifies it and fetches the signed WebSocket URL from
Sarvam with its configured app ids and Voice Agents key, returning `{ "url", "reference_id" }`.
`503` until `VOICE_AGENT_ORG_ID`/`VOICE_AGENT_WORKSPACE_ID`/`VOICE_AGENT_APP_ID` are set.

### Editor voice bridge (Voice Agents API tools → Worker → active plan editor)

Session-scoped bridge for the diet and workout plan editors. The model is untrusted; every call is
re-validated against `src/lib/editor-contract.ts` and the session's mode allowlist.

- `POST /v1/voice-agent/session` — Firebase Bearer. Body `{ "mode": "diet" | "workout", "draftBinding": "planId:instanceId" }`. Returns `{ "sessionId" }`. The session is bound to the token's `uid`, the editor mode and the draft instance; `bridge` lane rate limit (10/min, 60/day per account).
- `GET /v1/voice-agent/actions?sessionId=...` — Firebase Bearer (owner only). Returns `{ "action": { "actionId", "tool", "args" } | null }`; the app polls about every 700 ms while the session is active.
- `POST /v1/voice-agent/actions/result` — Firebase Bearer (owner only). Body `{ "sessionId", "actionId", "result": { "ok", "message", "needsConfirmation"?, "confirmationId"?, "preview"? } }`. Returns `{ "posted" }`.
- `POST /v1/voice-agent/session/end` — Firebase Bearer (owner only). Ends the session immediately and releases any waiting tool call. Returns `{ "ended": true }`.
- `POST /v1/voice-agent/tools/{tool_name}` — header `x-noeur-editor-secret: <VA_EDITOR_SECRET>` (also accepts `x-api-key` or `Authorization: Bearer`). Body `{ "session_id": "<editor_session_id>", ...tool parameters }`. Returns `{ "ok", "message", "needsConfirmation"?, "confirmationId"?, "preview"? }`. Errors: `400` bad arguments, `401` wrong secret, `403` tool not allowed in this editor mode or a model-supplied `confirm`, `404` unknown/expired session, `429` rate limit (30 actions/min), `503` bridge or secret not configured.

Limits: 30-minute session TTL, 2-minute action TTL, SHA-256 dedupe of identical tool calls, 10
sessions/hour per account. Destructive bulk actions (`copy_meal`, `copy_day`, `copy_workout`,
`set_workout_rest`) return `needsConfirmation: true` and change nothing until the user taps Allow
in the app; the model can never self-confirm. Tools edit the in-memory draft only — saving stays
under the editor's Save button. See [voice-editor.md](voice-editor.md) and the Genie prompt in
[voice-agents-genie-tools.md](voice-agents-genie-tools.md).

### `GET /health`
Public capability probe; `features` reports `dictate`, `coworkReport`, `voiceAgent` and `editorVoice` booleans the app gates UI on.

### `POST /v1/voice/speak`
JSON body `{ "text": "...", "language": "hi-IN" }`.
- Uses **Bulbul** (`bulbul:v4-flash`) via `/text-to-speech` with per-language personas (`en-IN`, `hi-IN`, `bn-IN`, `gu-IN`, `kn-IN`, `mr-IN`, `pa-IN`, `ta-IN`, `te-IN`) and model defaults for `ml-IN` and `od-IN`.
- Returns `{ "audio": "<base64 mp3>" }`.

### `POST /v1/translate`
JSON body `{ "text": "...", "source": "pa-IN" }`.
- Primary: **Mayura** (`mayura:v1`, `mode: "modern-colloquial"`) via `/translate` (11 Indian languages, auto-detect otherwise).
- Fallback: Groq, then Workers AI.
- Returns `{ "text": "<English translation>" }`.

### `POST /v1/document/extract`
Multipart form upload (`file`, `mode`: `"nutrition_label"` or `"diet_plan"`).
- Uses **Sarvam Document AI** (`sarvam-vision`) async job API (`/doc-ai/v1/job/extract` → poll `/status` → fetch `/results`).
- Returns `{ "extracted": { ... }, "provider": "sarvam-document-ai" }`.

### `POST /v1/decisions`
JSON body `{ "input": "...", "question": "...", "options"?: string[] }`.
- Uses **Sarvam Prism** (`sarvam-prism`) via `/v2/systemone`.
- Returns `{ "decision": { "choice"?, "probabilities"?, "yes"?, "score"? }, "provider": "sarvam-prism" }`.

### `POST /v1/label`
Legacy/vision nutrition label route: `{ "image": "<base64 JPEG>" }`. Returns per-100 g macros or `422` if unreadable.

## Open Food Facts (Direct from Device)

Public, keyless, read-only calls made directly from the mobile app:

- `GET https://search.openfoodfacts.org/search?q=<term>&page_size=40&fields=code,product_name,brands,nutriments`
- `GET https://world.openfoodfacts.org/api/v2/product/{code}` — barcode lookup and product images
