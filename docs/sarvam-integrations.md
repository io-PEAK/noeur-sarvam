# Sarvam integrations — all 11 products

Noeur uses eleven Sarvam products. Model IDs live in [`sarvam-models.ts`](../sarvam-models.ts);
keys stay server-side in the Cloudflare Worker. Statuses use three words: **implemented**
(code path exists), **live-verified** (called the real API during development),
**UI-tested** (exercised in the app). Anything not listed as live-verified needs the manual
step named in the last column before it works in production.

| # | Product | Actual usage in Noeur | Worker route / surface | Status |
| --- | --- | --- | --- | --- |
| 1 | Saaras (`saaras:v4`) | Speech-to-text fallback lane and long-clip transcription, 43 dish keyterms | `POST /v1/voice/transcribe`, fallback inside `/v1/voice/dictate` | Implemented, live-verified earlier, UI-tested |
| 2 | Dictate | Context-aware dictation for voice notes: fillers and self-corrections removed, numbers as digits, custom vocabulary (foods, portions, exercises) plus a reference built from the user's own plan/log words | `POST /v1/voice/dictate` → `POST /v2/dictate` (clip, codemix, clean preset) | Implemented, live-verified (worker lane, 2026-12-26) |
| 3 | Bulbul (`bulbul:v4-flash`) | Spoken replies in the user's language, greeting audio, and the English source narration for guided-audio dubbing | `POST /v1/voice/speak` | Implemented, live-verified earlier, UI-tested |
| 4 | Mayura (`mayura:v1`) | Malayalam/Punjabi dictation translation to English | `POST /v1/translate` | Implemented, live-verified earlier, UI-tested |
| 5 | Sarvam 105B (`sarvam-105b`) | Primary grounded assistant text lane | `POST /v1/assistant`, `/v2/assistant` | Implemented, live-verified earlier, UI-tested |
| 6 | Token Factory (`glm5.3-flash`) | Open-weight fallback behind Sarvam 105B | inside `completeText()` | Implemented, live-verified earlier |
| 7 | Sarvam Prism (`sarvam-prism`) | Ambiguity triage on every text turn plus `POST /v1/decisions` | `/v2/systemone` | Implemented, live-verified earlier |
| 8 | Document AI (`sarvam-vision`) | Nutrition-label and PDF diet-plan extraction | `POST /v1/document/extract` | Implemented, live-verified earlier, UI-tested |
| 9 | Content Studio (Dubbing API) | Multilingual guided-workout audio: one English narration dubbed into Hindi, Tamil, Telugu and Bengali, bundled as reusable assets played from the workout coach page | `scripts/content-studio/generate-guided-audio.mts` → `POST /dubbing/jobs`; playback in `src/components/workout-coach-page.tsx` | Implemented; generation live-verified when assets/provenance exist (see `assets/guided-audio/provenance.json`) |
| 10 | Voice Agents (Samvaad) | Real-time conversational fitness assistant in chat (`Talk live`, read-only) and inside the diet/workout plan editors (floating orb, 24 scoped API tools, live draft edits, app-controlled confirmation); interruptions and multilingual turns handled by the platform | Worker signed-URL proxy `GET /v1/voice-agent/orgs/{org}/workspaces/{ws}/apps/{app}/url`; session bridge `/v1/voice-agent/session`, `/actions`, `/actions/result`, `/session/end`, `/tools/{tool}`; RN SDK `@sarvam/voice-agents-sdk` | Implemented; **dashboard setup pending** — create/verify the agent, add the 24 API tools (Genie prompt in `docs/voice-agents-genie-tools.md`), set Worker secrets `VA_EDITOR_SECRET` + `SARVAM_VOICE_AGENT_API_KEY` + `VOICE_AGENT_*`, and deploy; UI hides until `/health` reports `voiceAgent` and `editorVoice` |
| 11 | Cowork | Weekly fitness report in Analyze, written by a deployed Cowork agent (`noeur-weekly-report`) from numbers-only weekly aggregates, after explicit consent | `POST /v1/analyze/weekly-report` → Cowork/Managed Agents REST (`chat.sarvamclaw.sarvam.ai`) | Implemented, live-verified (agent deployed and report generated through worker code, 2026-12-26); UI-tested |

## Dictate details

`POST /v1/voice/dictate` accepts the same multipart audio as transcription plus an optional
`context` reference (≤4,000 chars, built on-device by `src/lib/dictate-context.ts` from planned
and recently logged food names and today's exercise names). The worker sends vocabulary
(Saaras dish keyterms + portion terms + common exercise names), `mode=codemix`, and a clean
style preset with one rule ("Write every number as digits…"). Any Dictate failure falls back
to Saaras, then Groq Whisper, so voice logging never gets worse than before. Clips over
30 seconds return a Dictate 400 and take the same fallback. The response includes
`provider` (`dictate` | `saaras` | `groq`), `degraded` and `corrections`.

## Content Studio details

Dubbing is the Content Studio API capability used here (not a relabel of Bulbul TTS: Bulbul
only speaks the single English source; Content Studio translates, clones the voice across
languages and exports audio). Generation is deliberately offline so users never trigger
per-minute dubbing charges:

```bash
npx tsx scripts/content-studio/generate-guided-audio.mts --langs hi-IN,ta-IN,te-IN,bn-IN
```

This creates one Dubbing job (`POST /dubbing/jobs`, `voice_cloning: true`,
`export_options: ["audio"]`), uploads the source, polls `live-status`/`export-status`,
transcodes each export to a small mono mp3, and writes `assets/guided-audio/` plus
`provenance.json` (job id, script, SHA-256 of every asset) and the app manifest
`src/data/guided-audio-manifest.ts`. Re-running replaces the assets; playback needs no network.

## Cowork details and limits

Cowork is Sarvam's no-code agent workspace; it has no public chat API in the OpenAPI specs.
The programmable surface for the same agent platform is Managed Agents REST, and agents
created there carry the `cowork_agent` type. Noeur therefore runs the weekly report as a
deployed Cowork agent (`noeur-weekly-report`, provisioned by
`scripts/cowork/provision-weekly-agent.mts`) and documents the equivalent in-app Cowork
workflow in [`cowork-weekly-report.md`](cowork-weekly-report.md). Nothing else is labelled
as Cowork. The app sends only validated weekly aggregates after an explicit consent tap;
the worker refuses the call without `consent: true`.

## Voice Agents details and setup

The React Native SDK (`@sarvam/voice-agents-sdk/react-native`, with its bundled
`RNAudioInterface` over `react-native-audio-api`) fetches a signed WebSocket URL from a base
URL. Noeur points that base URL at the worker (`/v1/voice-agent/`), which verifies the
Firebase token and exchanges it server-side for a signed URL with the Voice Agents key.
Exact step-by-step setup (dashboard or Voice Agents MCP, paste-ready prompt and config
values) lives in [voice-agents-setup.md](voice-agents-setup.md). Agent/app creation is not
in the public REST API, so the one-time agent build happens there; the worker vars are
`SARVAM_VOICE_AGENT_API_KEY` plus `VOICE_AGENT_ORG_ID`/`VOICE_AGENT_WORKSPACE_ID`/
`VOICE_AGENT_APP_ID`, verified by `scripts/voice-agents/check-setup.mts`.

Editor voice control: the same agent drives the diet and workout plan editors through the
session-scoped Worker bridge. The app opens a bridge session bound to the signed-in user, the
editor kind and the draft instance, then sends `editor_session_id` and `editor_kind` as agent
variables. The 24 API tools are configured by the single Genie prompt in
[voice-agents-genie-tools.md](voice-agents-genie-tools.md); the architecture, manual-vs-voice
capability matrix and security model are in [voice-editor.md](voice-editor.md). The agent can
edit the in-memory draft only; destructive bulk actions require an in-app Allow tap and saving
always requires the editor's Save button. Outbound/phone deployment is out of scope.
