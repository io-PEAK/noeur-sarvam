# Voice Agents (Samvaad) setup — Noeur Fitness Assistant

The in-app "Talk live" entry is implemented end-to-end (RN SDK → worker signed-URL proxy →
Sarvam). It stays hidden until the agent below exists and its four values are set on the
Cloudflare Worker. Agent creation is **not** exposed in the public REST API (the Voice
Agents API covers deployments, campaigns, secrets and analytics for existing apps), so this
one-time setup happens in the dashboard or via the Voice Agents MCP server after a browser
sign-in. No credentials go in the app or this repo.

## Option A — dashboard (about 10 minutes)

1. Open [Agents](https://indus.sarvam.ai/samvaad/build/my-agents) (Indus → Voice Agents →
   Build → Agents) and choose **Create from Scratch**. Name it `Noeur Fitness Assistant`.
2. **Instructions tab — Greeting** (paste, then keep the variable chip if you re-type it):

   ```text
   Namaste! I'm Noeur, your fitness assistant. I can help with your food, water, workouts and progress today. What would you like to know?
   ```

3. **Instructions tab — System prompt** (paste verbatim):

   ```text
   You are Noeur, a warm conversational fitness assistant inside the Noeur app, speaking with people in India.
   You talk only about their food, calories and protein, water, sleep, weight, workouts and weekly progress.
   Speak in the caller's language. If they switch languages mid-call, follow them. Keep answers short and spoken: one or two sentences, no lists longer than three items, no markdown.
   Numbers come from the variable today_summary, which the app sends at call start. Treat it as the only source of truth about today. If something is not in it, say you cannot see it in the app right now instead of guessing.
   You cannot change anything in the app during the call. When the caller wants to log food, water, weight or sleep, or change a target, tell them to type or speak it in the Noeur chat and tap Apply on the proposal card. Never claim you logged or saved anything yourself.
   Suggest typical Indian household portions (katori, roti, plate, pieces) with a rough calorie figure when asked how much to eat. Never invent a number the summary does not contain.
   Be encouraging about consistency: logged days matter more than perfect days. Close by asking if they need anything else, then end politely.
   ```

4. **Variables**: add an input variable named `today_summary` (string). The app sends it as
   `agent_variables.today_summary` at session start; reference it in the prompt as
   `{{today_summary}}` if your editor supports chips (the pasted prompt above names it in
   words, which works without chips).
5. **Settings → Language personalisation**:
   - Starting language: English (the app overrides per call when possible).
   - **Switch language during call**: on.
   - **Auto-detected language switch**: on.
   - **Languages allowed**: English, Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati,
     Kannada, Malayalam, Punjabi, and Odia if listed (Urdu only if the picker offers it).
   - **Output numbers in Indic**: off (the app shows Latin digits in transcripts).
6. **Settings → Listening**: **Let callers interrupt**: on. Sound sensitivity Medium,
   Eagerness Normal. **Max call length**: 10 minutes. Model temperature: leave default 0.3.
   Background sound: No sound.
7. **Speakers & voice**: enable per-language voices if offered. Match the app's Bulbul
   personas where listed — English `simran_en_narration`, Hindi `rahul_hi_conversational`,
   Bengali `arnab_bn_conversation`, Gujarati `bhavik_gu_conversation`, Kannada
   `chaitra_kn_conversation`, Marathi `ishita_mr_conversational`, Punjabi
   `anand_pa_conversation`, Tamil `gokul_ta_narration`, Telugu `kavitha_te_conversation`;
   otherwise pick the closest conversational voice per language.
8. **Test** with the dashboard test agent: ask in English and Hindi how today's protein is
   going, interrupt mid-sentence, and ask to log a meal (it must point you to the chat
   Apply card, not claim it logged).
9. **Commit** the agent (immutable version), then deploy it for the web/RN channel. Copy the
   organisation, workspace and app identifiers from the dashboard URL or Settings.
10. **Settings → API Key**: create a Voice Agents API key (different format from the
    model-API key; the model key is rejected with 401 "Invalid API key format").
11. Set on the Cloudflare Worker (never in `.env` committed to git, never in the app):

    ```bash
    cd worker
    npx wrangler secret put SARVAM_VOICE_AGENT_API_KEY
    # plain vars in wrangler.toml [vars] or dashboard Variables:
    # VOICE_AGENT_ORG_ID, VOICE_AGENT_WORKSPACE_ID, VOICE_AGENT_APP_ID
    npx wrangler deploy
    ```

12. Verify: `npx tsx scripts/voice-agents/check-setup.mts` prints `signed URL OK`, and
    `curl https://noeur-ai.noeur.workers.dev/health` shows `"voiceAgent": true`.
13. Build the app (the RN SDK peer `react-native-audio-api` is a native module). In chat →
    menu → **Talk live**, have a real conversation: English query, switch to Hindi,
    interrupt the agent, ask about weekly progress, end with the red button.

## Option B — MCP server (same result, less clicking)

Connect your coding client to `https://mcp.sarvam.ai/voice-agents` (Claude Code:
`claude mcp add --transport http sarvam-voice-agents https://mcp.sarvam.ai/voice-agents`),
approve the Sarvam SSO sign-in in your browser once, then paste this prompt:

```text
Use sarvam-voice-agents to create a voice agent named "Noeur Fitness Assistant".
Set the greeting and system prompt from docs/voice-agents-setup.md in the Noeur repo (Instructions step 3),
define the input variable today_summary, enable English, Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati,
Kannada, Malayalam and Punjabi with language switching on, interruptions on, max call length 10 minutes,
then commit the agent as version 1. Report the org_id, workspace_id and app_id when done.
```

Then do steps 10–13 from Option A. To verify a live conversation without the app, use the
dashboard test agent or an eval scenario (`run_eval`) against the committed version.

## Limits

- The agent answers from `today_summary` only; it cannot read Firestore directly.
- All writes stay behind the app's confirmation cards (by design).
- The app must be foregrounded for the whole call; backgrounding ends the session.

## Editor voice tools (diet and workout plan editors)

The same agent also drives the plan editors through the Worker's session-scoped bridge.
The app opens a bridge session when the user taps the floating orb in a plan editor and
sends `editor_session_id` and `editor_kind` (`diet` or `workout`) as agent variables.
The agent's 24 API tools call `POST https://noeur-ai.noeur.workers.dev/v1/voice-agent/tools/<tool_name>`
with the shared secret header `x-noeur-editor-secret` (Worker secret `VA_EDITOR_SECRET`).

- **Single copy-paste Genie prompt** (creates all 24 tools, variables, auth and response
  mappings): [voice-agents-genie-tools.md](voice-agents-genie-tools.md).
- **Where to get the four Worker values**:
  - `VOICE_AGENT_ORG_ID` and `VOICE_AGENT_WORKSPACE_ID`: the segments after `/orgs/` and
    `/workspaces/` in the Voice Agents dashboard URL (also under **Settings**).
  - `VOICE_AGENT_APP_ID`: agent editor → **···** menu → **Copy agent ID** (also the segment
    after `/apps/` in the agent URL).
  - `SARVAM_VOICE_AGENT_API_KEY`: Voice Agents dashboard → **Settings → API Key** (a Voice
    Agents key, not the model key from Key Management).
- **Worker secrets/vars**: `VA_EDITOR_SECRET` (secret), `SARVAM_VOICE_AGENT_API_KEY` (secret),
  `VOICE_AGENT_ORG_ID`, `VOICE_AGENT_WORKSPACE_ID`, `VOICE_AGENT_APP_ID` (vars), then
  `npx wrangler deploy`. `GET /health` shows `features.editorVoice: true` and
  `features.voiceAgent: true` when everything is configured.
