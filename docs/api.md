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
- Returns `{ "text": "..." }`.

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
