<div align="center">
  <img src="images/logo.svg" alt="Noeur" width="84" />

  <h1>Noeur</h1>

  <p>
    <b>Indian food, counted honestly — in your own language.</b><br />
    Sarvam Year-End Hackathon · Track: <b>Hit the Gym</b>
  </p>

  <p>
    <a href="https://github.com/io-PEAK/noeur-sarvam/releases/download/v1.0.0-hackathon/noeur.apk"><b>Download Android APK (v1.0.0-hackathon)</b></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/io-PEAK/noeur-sarvam/releases/download/v1.2.0-preview/noeur-preview.apk"><b>Download Preview APK (v1.2.0)</b></a>
    &nbsp;·&nbsp;
    <a href="https://drive.google.com/file/d/1M5UP1kbFz-cJMA2HRJWJZH2pX2XH-wdc/view?usp=drive_link"><b>Watch Demo Video</b></a>
    &nbsp;·&nbsp;
    <a href="#-video-walkthroughs"><b>Video Walkthroughs</b></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/io-PEAK/noeur-sarvam/releases/tag/v1.0.0-hackathon">Release Notes</a>
    &nbsp;·&nbsp;
    <a href="docs/api.md">API Docs</a>
  </p>

  <img src="web/play-assets/feature-graphic-1024x500.png" alt="Noeur — Indian food, counted honestly" width="720" />

<br /><br />

![Expo](https://img.shields.io/badge/Expo_SDK_57-000000?style=flat-square&logo=expo&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript_strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-FFCA28?style=flat-square&logo=firebase&logoColor=black)

</div>

---

## Contents

- [The Problem](#the-problem)
- [What Makes Noeur Different](#what-makes-noeur-different)
- [Screenshots](#-screenshots)
- [Video Walkthroughs](#-video-walkthroughs)
- [Sarvam AI Workflows — all 11 integrations](#-sarvam-ai-workflows-all-11-integrations)
- [Concise Architecture](#-concise-architecture)
- [3-Minute Judge Walkthrough](#-3-minute-judge-walkthrough)
- [Research-Backed Nutrition Math](#-research-backed-nutrition-math)
- [Reproducible Setup](#-reproducible-setup)
- [Security Snapshot](#security-snapshot)

---

## The Problem

Most calorie trackers fail Indian users in three ways:

1. **Wrong food data** — generic Western databases miss home-cooked dal, sabzi, and regional dishes, or force users to guess calories per 100 g.
2. **Unnatural units and languages** — people eat _2 rotis_ and _1 katori dal_ and speak Hindi, Tamil, Punjabi, Bengali, or Hinglish, not English gram tables.
3. **Opaque AI writes** — chatbots either hallucinate macros or silently overwrite logs without confirmation.

Noeur pairs a **730-dish offline Indian food catalogue** with **11 Sarvam AI integrations** behind an authenticated Cloudflare Worker so users can log by voice, text, barcode, nutrition label, or PDF diet plan, talk-edit their plans by voice, follow a spoken workout coach, and approve every write before it hits Firestore. Per-product usage, verification status and setup steps live in [docs/sarvam-integrations.md](docs/sarvam-integrations.md).

---

## What Makes Noeur Different

| Differentiator                               | How it actually works                                                                                                                                                                                                   |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **730 research-backed Indian dishes**        | Derived from the [Indian Nutrient Databank (INDB)](https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-) (Shukla et al., 2024; ICMR–NIN IFCT 2017). Rows failing energy/macro or density checks are dropped. |
| **Native Indian portions**                   | Reads _katori_, _roti_, _bowl_, _piece_, _chapati_, _idli_, and _glass_ and converts to grams on-device before counting (`src/lib/portion.ts`).                                                                         |
| **10 Indian languages (+ English/Hinglish)** | Dictation, translation, and spoken replies across Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Urdu, Malayalam, and Punjabi (`src/lib/voice-languages.ts`).                                               |
| **Offline-first food catalogue**             | Instant zero-network search over all 730 dishes on-device; Open Food Facts queries live as a secondary source for packaged goods and barcodes.                                                                          |
| **Confirmation-based AI actions**            | The assistant may only _propose_ at most one structured action per turn. Meals, water, weights, sleep, and targets are written only after an explicit tap.                                                              |
| **Voice-operable plan editors**              | A floating orb in the diet and workout editors edits the draft live through 26 scoped Voice Agents API tools (`docs/voice-editor.md`). Every action is schema-validated on-device, destructive bulk actions need an in-app Allow tap, and saving happens only through the Save button or an explicit `save_plan`. |
| **Talk live + a coach that talks back**      | Real-time Voice Agents calls from the chat menu ("Talk live") and the workout coach page ("Talk to coach"), proxied through the Worker so no agent key ships in the app. The coach also walks sets with a rest timer and Bulbul spoken cues, plus offline guided audio dubbed into 4 languages. |
| **Consent-gated weekly report**              | Analyze's weekly report is written by a deployed Cowork agent from numbers-only weekly aggregates — sent only after an explicit consent tap, with no food names or personal details (`docs/cowork-weekly-report.md`).                                    |

---

## <img src="images/icons/screenshots.svg" width="18" height="18" valign="middle"/> &nbsp; Screenshots

<div align="center">
  <table>
    <tr>
      <td width="33%"><img src="web/play-assets/shot-01-home-today.jpg" alt="Home — today's calories, macros, water, sleep and weight"/></td>
      <td width="33%"><img src="web/play-assets/shot-02-food-logged.jpg" alt="Food — what you have logged today"/></td>
      <td width="33%"><img src="web/play-assets/shot-05-plans-week.jpg" alt="Plans — weekly diet plan and adherence"/></td>
    </tr>
    <tr>
      <td align="center"><b>Home</b> — day at a glance</td>
      <td align="center"><b>Food</b> — logged meals</td>
      <td align="center"><b>Plans</b> — weekly adherence</td>
    </tr>
    <tr>
      <td><img src="web/play-assets/shot-03-analyze-week.jpg" alt="Analyze — weekly energy and macros"/></td>
      <td><img src="web/play-assets/shot-04-ask-noeur-chat.jpg" alt="Ask Noeur — plan-aware chat assistant"/></td>
      <td><img src="web/play-assets/shot-06-ask-noeur-voice.jpg" alt="Ask Noeur — hands-free Sarvam voice orb"/></td>
    </tr>
    <tr>
      <td align="center"><b>Analyze</b> — weekly energy</td>
      <td align="center"><b>Ask Noeur</b> — grounded chat</td>
      <td align="center"><b>Voice Orb</b> — hands-free loop</td>
    </tr>
    <tr>
      <td><img src="web/play-assets/shot-07-talk-live-speaking.jpg" alt="Talk live — Noeur Assistant Voice Agents call speaking"/></td>
      <td><img src="web/play-assets/shot-08-workout-coach.jpg" alt="Workout Coach — Push ups set timer, Talk to coach and guided audio"/></td>
      <td><img src="web/play-assets/shot-09-food-search-popular.jpg" alt="Food search — offline Indian catalogue with Dictate mic recording"/></td>
    </tr>
    <tr>
      <td align="center"><b>Talk live</b> — Voice Agents call</td>
      <td align="center"><b>Workout Coach</b> — sets + guided audio</td>
      <td align="center"><b>Food Search</b> — catalogue + Dictate mic</td>
    </tr>
  </table>
</div>

---

## <img src="images/icons/screenshots.svg" width="18" height="18" valign="middle"/> &nbsp; Video Walkthroughs

Three unedited screen recordings from the preview build (`v1.2.0-preview`). Each one is a real
session on a phone — no scripted mock-ups.

### 1. Document AI — packaged-food label photo and PDF diet-plan import

<video src="https://github.com/io-PEAK/noeur-sarvam/raw/main/web/demo/document-ai-label-and-pdf.mp4" controls muted playsinline width="320"></video>

*[Download / open the recording](web/demo/document-ai-label-and-pdf.mp4) · 64 s*

What happens in the clip:

- A photo of a packaged label (Amul Taaza toned milk carton) is attached in **Ask Noeur**. **Document AI** (`sarvam-vision`) extracts the product name and per-100 g macros — 58 kcal, 3 g protein, 4.8 g carbs, 3 g fat — and the reply ties it to what is already logged: _"you've already had 250 ml of milk at breakfast, so 200 ml adds roughly 116 kcal and 6 g protein."_ The user declines the log (`no logging`) and nothing is written.
- A PDF diet plan (`sample-diet-plan.pdf`) is attached next. **Document AI** extracts the text, the on-device parser turns it into a structured week, and the assistant offers an **Apply this plan** card — 4 days, 14 meals, about 1,400 kcal a day, with unpriced items called out honestly instead of guessed.
- Saying _"Make this plan fit my 2,190 kcal target, keep the same meals and adjust the portions"_ raises the plan to the user's real target before applying; **Apply** then walks through _Apply this plan → Read your plan → Added meals → Save to your week_, ending with 14 meals written to the week.

### 2. Voice Agents — a live, grounded conversation ("Talk live")

<video src="https://github.com/io-PEAK/noeur-sarvam/raw/main/web/demo/voice-agent-talk-live.mp4" controls muted playsinline width="320"></video>

*[Download / open the recording](web/demo/voice-agent-talk-live.mp4) · 69 s*

What happens in the clip:

- **Talk live** opens the full-screen **Noeur Assistant** call. The orb moves through **Listening → Thinking → Speaking** while the SDK streams audio; a tap on the orb cuts the agent off and hands the turn back to the microphone.
- _"Two roti, one katori dal for lunch"_ is understood as Indian portions, logged through the ordinary Apply card (`Log this meal · 540 kcal · Applied`), and the log entry is undoable like any manual one.
- The conversation switches to Hindi mid-call — _"Breakfast mein kya khaya tha?"_ — and the answer comes back spoken and written from the day's real entries (banana, oats, milk, peanut butter).
- _"How many total kilocalories have I eaten so far today?"_ → **1,151 kcal from 2 logged meals**, read from the same on-device day totals the Home screen shows, not from the model's memory.

### 3. Voice Agents — editing a plan draft by voice in the plan editor

<video src="https://github.com/io-PEAK/noeur-sarvam/raw/main/web/demo/voice-plan-editor.mp4" controls muted playsinline width="320"></video>

*[Download / open the recording](web/demo/voice-plan-editor.mp4) · 93 s*

What happens in the clip:

- The floating orb in the plan editor opens the **Noeur Assistant** overlay. While the agent works, the overlay shrinks to the footer orb so the draft stays visible — you watch **Adding paneer…** then the row appear in **Dinner**.
- _"Add some paneer"_ lands 35 g paneer on Sunday dinner through the `add_food` tool; the macro header updates live from 3,277 → 3,610 → 3,700 kcal and protein from 180.1 → 192.8 g as more items are added.
- A catalogue search adds **Sweetened yogurt (Shrikhand)**, then _"100 g"_ corrects the portion in place (`update_food`) — the same rules the manual editor enforces, validated on-device before anything changes.
- The assistant's words build word by word under the orb; the change surface stays honest: the footer reads **Unsaved** with **Save daily plan** until you ask it to save, and `save_plan` is the only way the agent can ever write the week.
- Ending the call (_"Now leave it"_) leaves the draft exactly as it was — undo, Allow-on-destructive and Save still belong to the user.

---

## <img src="images/icons/features.svg" width="18" height="18" valign="middle"/> &nbsp; Sarvam AI Workflows (All 11 Integrations)

All model IDs are centralized in [sarvam-models.ts](sarvam-models.ts) and invoked server-side from [worker/src/sarvam.ts](worker/src/sarvam.ts). `SARVAM_API_KEY` never ships in the app bundle. Full per-product status (implemented / live-verified / blocked) is in [docs/sarvam-integrations.md](docs/sarvam-integrations.md).

**All 11 Sarvam products are used:** Sarvam 105B · Token Factory · Sarvam Prism · Saaras · Bulbul · Dictate · Mayura / Sarvam Translate · Document AI · Voice Agents · Content Studio · Cowork.

```mermaid
flowchart LR
    U[User Voice / Text / File] --> W[Cloudflare Worker<br/>Firebase RS256 Auth]

    W -->|"/v1/voice/dictate"| DICT["Dictate (POST /v2/dictate)<br/>clean text + vocabulary"]
    DICT -.->|fallback| STT["Saaras (saaras:v4)<br/>codemix + dish keyterms"]
    STT -->|"ml-IN / pa-IN"| TR["Mayura (mayura:v1)<br/>modern-colloquial translate"]
    STT --> PR["Sarvam Prism (sarvam-prism)<br/>ambiguity & clarification triage"]
    TR --> PR
    U -->|text turn| PR

    PR -->|triage hint| LLM["Sarvam 105B (sarvam-105b)<br/>primary grounded assistant"]
    LLM -.->|fallback| TF["Token Factory (glm5.3-flash)<br/>open-weight fallback"]
    TF -.->|fallback| FB["Groq / Workers AI"]

    LLM -->|"reply + 1 proposal"| APP[Approval Card in App]
    APP -->|"Listen / Voice Orb"| TTS["Bulbul (bulbul:v4-flash)<br/>per-language spoken reply"]

    U -->|"label photo / diet PDF"| DOC["Document AI (sarvam-vision)<br/>async extract + poll"]
    DOC --> APP

    U -->|"Analyze weekly report"| CW["Cowork agent (noeur-weekly-report)<br/>numbers-only aggregates"]
    CW --> W
    U -->|"Talk live (chat menu)"| VA["Voice Agents (Samvaad)<br/>signed URL via worker proxy"]
    U -->|"Editor orb (plan editors)"| VA
    VA -->|"26 API tools"| BR["Editor bridge (Durable Object)<br/>session-bound, schema-validated"]
    BR -->|draft actions| APP
    GEN["scripts/content-studio"] -->|"offline dubbing job"| DUB["Content Studio (Dubbing API)<br/>guided audio assets"]
    DUB --> APP
```

| #   | Sarvam Product          | Model / Surface     | Worker Route / Script                              | Product Value                                                                                                                                                               |
| --- | ----------------------- | ------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Saaras**              | `saaras:v4`         | `POST /v1/voice/transcribe` (+ Dictate fallback)   | Primary speech-to-text for AI chat voice notes and the blue chat orb; code-mixed Indian speech recognition biased with **43 dish keyterms** (_dal tadka_, _paneer butter masala_, _masala dosa_, _katori_, etc.). Groq fallback. |
| 2   | **Dictate**             | `POST /v2/dictate`  | `POST /v1/voice/dictate`                           | Quick editable voice input in editing/search fields (plan-editor meal search, exercise search, Food search): fillers and self-corrections removed, digits, vocabulary of foods/portions/exercises plus a reference from the current plan. Saaras fallback. |
| 3   | **Bulbul**              | `bulbul:v4-flash`   | `POST /v1/voice/speak`                             | Synthesizes base64 MP3 replies with per-language personas (`en-IN`, `hi-IN`, `bn-IN`, `gu-IN`, `kn-IN`, `mr-IN`, `pa-IN`, `ta-IN`, `te-IN`; defaults for `ml-IN`, `od-IN`). Plus the English source narration for guided audio. |
| 4   | **Mayura / Sarvam Translate** | `mayura:v1`   | `POST /v1/translate`                               | `modern-colloquial` translation across 11 Indian languages for Malayalam & Punjabi dictation absent from on-device ML Kit.                                                  |
| 5   | **Sarvam 105B**         | `sarvam-105b`       | `POST /v1/assistant`, `/v2/assistant`              | Primary text assistant grounded in today's logs, targets, and active plan. Proposes structured actions in JSON/tool-schema format.                                          |
| 6   | **Token Factory**       | `glm5.3-flash`      | Inside `completeText()`                            | Secondary open-weight text lane behind `sarvam-105b` before falling back to Groq or Cloudflare Workers AI.                                                                  |
| 7   | **Sarvam Prism**        | `sarvam-prism`      | `POST /v1/decisions` + auto-triage                 | Runs via `/v2/systemone` on every text turn to detect missing portion sizes or ambiguous items before proposing a log action.                                               |
| 8   | **Document AI**         | `sarvam-vision`     | `POST /v1/document/extract`                        | Async extract + poll (`/doc-ai/v1/job/extract`) for structured nutrition labels and PDF diet plans.                                                                         |
| 9   | **Content Studio**      | Dubbing API         | `scripts/content-studio/generate-guided-audio.mts` | One English guided-workout narration dubbed (voice-cloned) into Hindi, Tamil, Telugu and Bengali as bundled reusable assets (`assets/guided-audio/` + `provenance.json`), played from the workout coach page. |
| 10  | **Voice Agents**        | Samvaad RN SDK      | `GET /v1/voice-agent/orgs/{org}/workspaces/{ws}/apps/{app}/url` (worker proxy) + `/v1/voice-agent/session`, `/actions`, `/actions/result`, `/session/end`, `/tools/{tool}` | Real-time conversational fitness assistant: read-only "Talk live" in the chat menu, and a floating orb inside the diet and workout plan editors that edits the draft live through 26 scoped API tools, with app-controlled confirmation and undo. Needs the dashboard agent + API tools + Worker secrets from docs/voice-editor.md. |
| 11  | **Cowork**              | `noeur-weekly-report` agent | `POST /v1/analyze/weekly-report`       | Weekly fitness report in Analyze (nutrition, hydration, workouts, consistency, trend) written by a deployed Cowork agent from consent-gated, numbers-only aggregates. See docs/cowork-weekly-report.md. |

### Key End-to-End Flows

- **Context-aware dictation** — Compact Dictate mics sit in the plan editors' meal and exercise search fields and the Food screen search (`src/components/ui/dictate-mic-button.tsx`). **Dictate** (`POST /v1/voice/dictate`) receives food/portion/exercise vocabulary plus a short reference built on-device from the current plan's foods and exercises (`src/lib/dictate-context.ts`). Fillers ("um…"), false starts and spoken corrections ("Tuesday, no sorry, Wednesday") come back as clean, editable text; any Dictate failure falls back to **Saaras**. Chat voice notes and the chat orb stay on Saaras.
- **Nutrition Label Scanning** — From the chat composer (`src/components/chat-modal.tsx`), uploading a packaged-food label calls `extractNutritionDocument(..., "nutrition_label")` via **Document AI** (`sarvam-vision`) and extracts product name, serving size, calories, protein, carbs, fat, fiber, sugar, and sodium into a structured response.
- **PDF Diet Plan Imports** — Picking a PDF diet plan calls `extractNutritionDocument(..., "diet_plan")`, feeds the extracted text into Noeur's on-device parser (`src/lib/plan-parser.ts`), and shows daily adherence against what the user brought. **Noeur never generates unsolicited diet plans.**
- **Prism Clarification Triage** — On every text turn in `worker/src/index.ts`, **Sarvam Prism** evaluates whether the user's message lacks portion size or item clarity. High-ambiguity prompts (`yes >= 0.65`) inject a clarification directive so `sarvam-105b` asks instead of guessing a log entry.
- **Hands-Free Voice Orb** — Tapping the blue waveform button opens a conversational loop: **Saaras** transcribes speech (with **Mayura** translating when needed), **Prism + Sarvam 105B** answer and propose at most one action, and **Bulbul** speaks the summary back in the user's language.
- **Workout coach** — The workout card's play button opens a full-screen coach page that walks the day's actual exercises set by set: current exercise and set, a 60-second rest timer between sets, next up, pause / skip / done controls, and spoken cues through **Bulbul** in the user's language (cached per cue). Finishing an exercise's last set ticks it on the card. "Talk to coach" opens a live **Voice Agents** call grounded in the workout, and the **Content Studio** guided audio (`assets/guided-audio/`, generated offline by `scripts/content-studio/generate-guided-audio.mts` with Bulbul + the Dubbing API) stays available inside the coach page.
- **Weekly report (Cowork)** — In Analyze (week view), "Make my weekly report" asks for consent, sends only validated weekly aggregates (averages, water days, workouts, sleep, weight change) to `POST /v1/analyze/weekly-report`, and a deployed **Cowork** agent writes the report. No food names or personal details leave the device.
- **Talk live (Voice Agents)** — The chat menu's "Talk live" entry (shown only when the worker reports the agent configured) starts a real-time **Sarvam Voice Agents** call via the RN SDK through the worker's signed-URL proxy, grounded in a today-summary variable. Existing voice notes and text chat are unchanged; logging still happens only through Apply cards.
- **Voice-editable plan editor (Voice Agents)** — In the diet and workout plan editors a floating blue orb expands into the voice conversation. The agent calls 26 session-scoped API tools through the Worker's Durable Object bridge; the app validates every action against the shared editor contract, applies it to the same draft the manual editor uses, and returns the real result. The panel collapses while actions run so the user watches the plan change, destructive bulk actions require an in-app Allow tap, and saving stays under the Save button. Architecture, capability matrix, tool definitions, security model and dashboard setup: [docs/voice-editor.md](docs/voice-editor.md).

### How Each of the 11 Products Is Used

- **1. Saaras (`saaras:v4`, `POST /v1/voice/transcribe`)** — Speech-to-text for Ask Noeur voice notes and the blue voice orb. Recognises code-mixed Indian speech biased with 43 dish keyterms (_dal tadka_, _paneer butter masala_, _katori_, …), and is the automatic fallback when a Dictate clip fails or runs over 30 seconds.
- **2. Dictate (`POST /v2/dictate` via `POST /v1/voice/dictate`)** — Quick voice input in exactly three places: the diet editor's meal search, the workout editor's exercise search, and **Food** search. The compact mic (`src/components/ui/dictate-mic-button.tsx`) sends food/portion/exercise vocabulary plus a short on-device reference built from the current plan's names (`src/lib/dictate-context.ts`), so fillers, false starts and spoken self-corrections ("Tuesday — no sorry, Wednesday") come back as clean, editable text with numbers as digits.
- **3. Bulbul (`bulbul:v4-flash`, `POST /v1/voice/speak`)** — Speaks replies back in the user's language: the Listen button on assistant replies, the voice orb's spoken summary, and the workout coach's per-cue prompts (cached on-device per cue). Personas cover `en-IN`, `hi-IN`, `bn-IN`, `gu-IN`, `kn-IN`, `mr-IN`, `pa-IN`, `ta-IN`, `te-IN`, with defaults for `ml-IN`/`od-IN`. Bulbul also records the single English source narration that Content Studio dubs.
- **4. Mayura / Sarvam Translate (`mayura:v1`, `POST /v1/translate`)** — `modern-colloquial` translation used when dictation arrives in Malayalam or Punjabi, which on-device ML Kit lacks: the transcript is translated to English before the assistant reasons over it. The same lane serves the other supported Indian languages.
- **5. Sarvam 105B (`sarvam-105b`, `POST /v1/assistant` and `/v2/assistant`)** — The primary grounded assistant and voice-orb brain. It is given today's logs, targets and the active plan, and may only _propose_ one structured action per turn (meals, water, weight, sleep, targets) — nothing is written until the user taps Approve on the card.
- **6. Token Factory (`glm5.3-flash`, inside the Worker's `completeText()`)** — The secondary open-weight text lane behind Sarvam 105B, tried before the Groq / Cloudflare Workers AI fallbacks so a single provider outage doesn't break chat.
- **7. Sarvam Prism (`sarvam-prism`, via `/v2/systemone` plus `POST /v1/decisions`)** — Ambiguity triage on every text turn: if a message lacks a portion size or names an ambiguous item (score ≥ 0.65), Prism injects a clarification directive so Sarvam 105B asks _"how much paneer?"_ instead of guessing a log entry.
- **8. Document AI (`sarvam-vision`, `POST /v1/document/extract`)** — Async extract-and-poll (`/doc-ai/v1/job/extract`) behind two composer attachments: packaged-food **label photos** become structured product name, serving size and macros; **PDF diet plans** become extracted text fed to the on-device parser (`src/lib/plan-parser.ts`). Noeur never generates unsolicited diet plans.
- **9. Content Studio (Dubbing API, `POST /dubbing/jobs`)** — Not used at runtime: an offline script (`scripts/content-studio/generate-guided-audio.mts`) voice-clones one Bulbul English guided-workout narration into Hindi, Tamil, Telugu and Bengali. The exports are bundled as small mono MP3s with a `provenance.json` (job id + SHA-256 per asset) and played offline from the workout coach page, so users never trigger per-minute dubbing charges.
- **10. Voice Agents (Samvaad, `@sarvam/voice-agents-sdk` over `react-native-audio-api`)** — Real-time spoken conversations. The app fetches a signed URL through the Worker's proxy (`GET /v1/voice-agent/orgs/{org}/workspaces/{ws}/apps/{app}/url`; Firebase token verified, Voice Agents key stays server-side), powering read-only **Talk live** in the chat menu, **Talk to coach** in the workout coach, and the plan editors' floating orb, which edits the draft through 26 session-scoped API tools over the Durable Object editor bridge. Hidden until `/health` reports `voiceAgent`/`editorVoice`.
- **11. Cowork (`noeur-weekly-report` agent, Managed Agents REST, `POST /v1/analyze/weekly-report`)** — Writes the Analyze weekly report (nutrition, hydration, workouts, consistency, trend). The app sends only validated, numbers-only weekly aggregates — no food names or personal details — and only after an explicit consent tap (the Worker rejects the call without `consent: true`). Provisioned by `scripts/cowork/provision-weekly-agent.mts`; hidden until `COWORK_AGENT_ID` is set.

### Voice Agent Tool Calls — What You Can Say and Get Done (All 26)

In the plan editors the agent changes the draft by calling API tools (`POST /v1/voice-agent/tools/{tool}`) through the session-bound Durable Object bridge; the app schema-validates every call and returns the real result, so the agent only claims success after the app confirms it. In general **Talk live** mode it has **no editor tools** — it answers read-only questions from `today_summary`, and any logging still goes through the chat Apply cards.

**Shared by both editors**

- `get_editor_context` — looks at the screen before acting: selected day/meal, every food or exercise line with its stable id, draft totals, on-screen search results, last action and undo steps. ("What does my Wednesday lunch have?")
- `get_plan_summary` — day totals in kcal + protein from the same estimator the manual editor uses. ("How many calories is Thursday?")
- `navigate_day` — switches the visible weekday (Mon = 0 … Sun = 6). ("Monday ka breakfast dikhao" also calls `navigate_meal`.)
- `clear_search` — clears the food/exercise search field. ("Clear the search.")
- `undo` / `redo` — step the draft back/forward; voice actions within 6 seconds group into one undo step. ("Undo." / "Redo.")
- `save_plan` — saves the week, exactly like the Save button, and only when you ask for it. ("Save my plan.")
- `confirm_action` — after a destructive bulk call returns `needsConfirmation`, this checks the outcome once _you_ tap **Allow** in the app; the agent can never approve itself.

**Diet editor**

- `navigate_meal` — switches Breakfast / Lunch / Snack / Dinner. ("Go to dinner.")
- `search_food` — searches the real on-device Indian catalogue; results appear in the search field. ("Paneer search karo.")
- `select_food_result` — picks a shown result by position or name. ("Second wala add karo.")
- `add_food` — adds a catalogue or custom food with `qty` + `unit` (`g`, `kg`, `ml`, `piece`, `katori`, `cup`, `plate`, `glass`, `serving`), to any slot/day. ("Wednesday lunch mein 2 roti aur 1 katori dal add karo.")
- `update_food` — renames a line or fixes its quantity/unit in place, by stable id or unique name. ("150 gram kar do — actually 200 g.")
- `remove_food` — deletes a line by id or unique name; ambiguous names are refused, never guessed. ("Dal hata do.")
- `move_food` — moves a line to another slot and/or day. ("Isko lunch mein move kar do.")
- `copy_meal` — copies a whole meal slot to another day. ⚠️ Overwriting a non-empty slot needs your in-app **Allow** tap.
- `copy_day` — copies a whole day. ⚠️ Overwriting a non-empty day needs your in-app **Allow** tap.

**Workout editor**

- `search_exercises` — searches the real on-device exercise catalogue. ("Push-ups search karo.")
- `select_exercise_result` — picks a shown result by position or name. ("Pehla wala add karo.")
- `add_exercise` — adds an exercise with `sets`, `reps`, `weight`, `durationMin`, `details`, `group`. ("Bench press add karo, 3 sets of 12.")
- `update_exercise` — rewrites sets/reps/weight/duration/notes on a line, preserving free-text details. ("Last set 15 reps kar do.")
- `remove_exercise` — deletes an exercise by id or unique name. ("Backpack rows hata do.")
- `reorder_exercise` — moves an exercise up/down or to a 1-based position. ("Push-ups ko upar le jao.")
- `rename_workout` — renames the day's workout title. ("Iska naam Push Day karo.")
- `set_workout_rest` — marks a day workout/rest. ⚠️ Removing an existing workout needs your in-app **Allow** tap.
- `copy_workout` — copies a workout to another day. ⚠️ Overwriting an existing workout needs your in-app **Allow** tap.

**Rules the agent works under:** it may chain several tools for one instruction (search → select → add → fix quantities); suggestions and questions are answered from `get_editor_context`/search results without changing anything; stale or ambiguous targets fail with a re-check message instead of guessing; and it edits the in-memory **draft only** — nothing persists until you tap **Save** or say "save my plan" (then it calls `save_plan`, which is the button). Full parameters, limits and the security model: [docs/voice-editor.md](docs/voice-editor.md#5-tool-definitions).

---

## <img src="images/icons/architecture.svg" width="18" height="18" valign="middle"/> &nbsp; Concise Architecture

```text
┌────────────────────────────────────────────────────────────────────┐
│  APP — Expo SDK 57 / React Native 0.86 / TypeScript (strict)       │
│  Home · Analyze · Food · Plans · Settings · Ask Noeur (Chat/Orb/   │
│  Talk live) · Workout Coach · voice-editable plan editors          │
│  Offline: 730 INDB dishes + bundled guided audio + plan/chat cache │
└──────────────────┬─────────────────────────────┬───────────────────┘
                   │ HTTPS + Firebase ID token   │ Firebase SDK
┌──────────────────▼──────────────────┐  ┌───────▼───────────────────┐
│  CLOUDFLARE WORKER (worker/)        │  │  FIREBASE                 │
│  Verifies RS256 token, enforces     │  │  Auth · Firestore         │
│  caps, validates response shapes    │  │  Owner-scoped rules       │
│  → Sarvam (11 integrations)         │  │  users/{uid}/mealLogs,    │
│  → Voice Agents proxy · Editor DO   │  │  water, weights, sleep    │
│  → Fallbacks: Groq · Workers AI     │  │  plans (totals on-device) │
└─────────────────────────────────────┘  └───────────────────────────┘
```

Detailed references live in [`docs/`](docs/):

- [docs/architecture.md](docs/architecture.md) — full directory tree, Firestore schema, security model, INDB & formula credits.
- [docs/api.md](docs/api.md) — every Worker route, payload contract, and Open Food Facts endpoints.
- [docs/sarvam-integrations.md](docs/sarvam-integrations.md) — all 11 Sarvam products: actual usage, verification status, setup steps.
- [docs/voice-editor.md](docs/voice-editor.md) — voice architecture, editor bridge, capability matrix, and security model.
- [docs/voice-agents-setup.md](docs/voice-agents-setup.md) — step-by-step Voice Agents (Samvaad) agent and Worker-secret setup.
- [docs/voice-agents-genie-tools.md](docs/voice-agents-genie-tools.md) — paste-ready Genie prompt that creates all 26 editor API tools.
- [docs/cowork-weekly-report.md](docs/cowork-weekly-report.md) — Cowork weekly-report workflow and provisioning.
- [docs/deployment.md](docs/deployment.md) — EAS build profiles, Worker secrets, release pipeline, and APK SHA-256.

---

## <img src="images/icons/start.svg" width="18" height="18" valign="middle"/> &nbsp; 3-Minute Judge Walkthrough

1. **Install the APK** from [noeur.apk (v1.0.0-hackathon)](https://github.com/io-PEAK/noeur-sarvam/releases/download/v1.0.0-hackathon/noeur.apk) — Android only, no Play Store required.
2. **Search offline** — Open **Food**, search _dal_, _paneer_, or _dosa_, and filter by native serving unit (_bowl_, _roti_, _idli_). Zero network needed.
3. **Log by voice or orb** — Open **Ask Noeur**, tap the blue waveform button, and say _"2 roti aur 1 katori dal lunch mein log karo"_ or ask in Hindi, Punjabi, or Tamil. Approve the proposal card before it writes.
4. **Test ambiguity (Prism)** — Say _"log paneer"_ without a quantity; **Sarvam Prism** flags the missing portion so the assistant asks instead of guessing.
5. **Scan a label or import a PDF** — Attach a packaged-food label photo or a PDF diet plan from the chat composer to run **Sarvam Document AI** (`sarvam-vision`), then accept the plan card or ask for it to fit your calorie target — recorded end to end in [Video 1](#1-document-ai--packaged-food-label-photo-and-pdf-diet-plan-import).
6. **Dictate in a search field** — In a plan editor's meal/exercise search or **Food** search, tap the compact mic and say _"paneer tikka, um, one bowl, no sorry, half bowl"_; **Dictate** returns clean editable text, with **Saaras** as fallback.
7. **Talk live and voice-edit a plan** — From the chat menu open **Talk live** for a real-time **Voice Agents** call ([Video 2](#2-voice-agents--a-live-grounded-conversation-talk-live)), or tap the floating orb in a diet/workout editor and say _"make Wednesday's lunch 2 roti and dal"_ — the draft changes live ([Video 3](#3-voice-agents--editing-a-plan-draft-by-voice-in-the-plan-editor)), destructive changes need an Allow tap, and nothing saves until you tap Save or say _"save my plan"_. (Needs a current dev build and a configured agent; see Reproducible Setup below.)
8. **Follow the workout coach** — Press play on a workout card: the coach walks set by set with a rest timer and **Bulbul** spoken cues, offline **Content Studio** guided audio in your language, and a **Talk to coach** live call.
9. **Generate the weekly report** — In **Analyze** (week view), tap "Make my weekly report", consent to sharing weekly aggregates, and the **Cowork** agent writes your report. Use the preview APK (`v1.2.0-preview`, linked above) for steps 6–9; the `v1.0.0-hackathon` APK covers steps 1–5.

---

## <img src="images/icons/database.svg" width="18" height="18" valign="middle"/> &nbsp; Research-Backed Nutrition Math

Noeur computes daily targets on-device from the user's own stats rather than opaque heuristics:

| Metric                   | Formula / Source                                                                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Indian dish macros**   | [INDB (Shukla et al., 2024)](https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-) — 730 prepared recipes after sanity filtering against ICMR–NIN IFCT 2017 |
| **Resting energy (BMR)** | Mifflin & St Jeor (1990), scaled by activity level and goal deficit/surplus                                                                                            |
| **Protein target**       | ~1.6 g/kg baseline (Morton et al., 2018); higher in a calorie deficit (Helms et al., 2014)                                                                             |
| **Carbohydrate floor**   | 130 g/day glucose baseline (IOM Dietary Reference Intakes, 2005)                                                                                                       |
| **Packaged goods**       | Live [Open Food Facts](https://world.openfoodfacts.org) queries (ODbL); independent of the offline catalogue                                                           |

Full citations and dataset filtering notes are in [docs/architecture.md](docs/architecture.md#data-sources--credits).

---

## <img src="images/icons/check.svg" width="18" height="18" valign="middle"/> &nbsp; Reproducible Setup

**Prerequisites:** Node 22, npm, Expo dev build (Expo Go is unsupported due to native Firebase, camera, and audio modules).

```bash
# 1. Install dependencies & configure app env
npm install
cp .env.example .env
# Set EXPO_PUBLIC_PROXY_URL=https://your-worker.workers.dev (leave empty for local-only fallback)

# 2. Deploy the Cloudflare Worker with Sarvam secrets
cd worker && npm install
npx wrangler secret put SARVAM_API_KEY
npx wrangler secret put GROQ_API_KEY   # optional fallback
npx tsx ../scripts/cowork/provision-weekly-agent.mts   # prints COWORK_AGENT_ID for the weekly report
npx wrangler secret put COWORK_AGENT_ID               # optional: enables the Analyze weekly report
npx wrangler deploy
cd ..

# 3. (Optional) regenerate guided workout audio, and enable live voice calls
npx tsx scripts/content-studio/generate-guided-audio.mts --langs hi-IN,ta-IN,te-IN,bn-IN
# Voice Agents: create the agent + key in Indus, add the 26 API tools (Genie prompt in
# docs/voice-agents-genie-tools.md), set SARVAM_VOICE_AGENT_API_KEY, VA_EDITOR_SECRET
# (generate once with: openssl rand -hex 32 — same value in the dashboard tool credential
# and on the worker) and VOICE_AGENT_ORG_ID/WORKSPACE_ID/APP_ID, then verify:
npx tsx scripts/voice-agents/check-setup.mts

# 4. Run the app (dev client required; Talk live needs a build with react-native-audio-api)
npx expo start --dev-client
```

### Verification & Testing

Ran directly against this repository via `npm test` (`npx -y tsx scripts/tests/run.mts`) — 43 suites imported, all green:

```text
43 / 43 test suites passed
```

Coverage spans `portion`, `plan-parser`, `plan-text`, `meal-windows`, `meal-items`, `workout-items`, `exercise-library`, `foods`, `food-filters`, `ai`, `worker` (including Sarvam STT fallback), `targets`, `nutrition-estimator`, `meal-breakdown`, `day-metrics`, `assistant-context`, `chat-action-executor`, `reminder-settings`, `overlay-lifecycle`, `sarvam-new-products`, `editor-security`, `workout-coach`, and more.

### Release Verification

| Field                 | Value                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------- |
| **GitHub Release**    | [`v1.0.0-hackathon`](https://github.com/io-PEAK/noeur-sarvam/releases/tag/v1.0.0-hackathon) |
| **Direct APK URL**    | `https://github.com/io-PEAK/noeur-sarvam/releases/download/v1.0.0-hackathon/noeur.apk`      |
| **EAS Source Build**  | Android `preview` · `v1.2.0` (build `4`) · commit `f088eef6`                                |
| **Size / HTTP Check** | 204 MB (`214025136` bytes) · verified public `HTTP/2 200`                                   |
| **SHA-256**           | `dca8714aa802f790bf9489d3df020eba1082115fe24029591c2ff84e2f3f854b`                          |
| **Preview Release**   | [`v1.2.0-preview`](https://github.com/io-PEAK/noeur-sarvam/releases/tag/v1.2.0-preview) · `noeur-preview.apk` (228666496 bytes) |
| **Expo Preview Build**| [`6c8c1267-0c95-4e63-9291-c78663e9e1ec`](https://expo.dev/accounts/shivamm.nagar/projects/noeur/builds/6c8c1267-0c95-4e63-9291-c78663e9e1ec) · Android `preview` · `v1.2.0` (build `4`) · recorded commit `4ecd9ab` |
| **Preview SHA-256**   | `27b837c44001af832c930bb0cb68d3f0a6570b1523f7bef1579d8c6cfdb163ae`                          |

---

## Security Snapshot

- **No secrets in the app** — `SARVAM_API_KEY`, `SARVAM_VOICE_AGENT_API_KEY`, `VA_EDITOR_SECRET`, `COWORK_AGENT_ID`, and `GROQ_API_KEY` exist only as Cloudflare Worker secrets; the app receives short-lived signed URLs, never keys.
- **Verified requests** — the Worker validates Firebase RS256 ID tokens (`aud`, `iss`, `exp`), body caps, and response shapes on every route.
- **Feature-gated voice surfaces** — Talk live, the editor orb, and the weekly report stay hidden until `/health` reports them configured. Editor-bridge sessions are bound to the signed-in user, editor kind, and draft instance; the agent edits the in-memory draft only, destructive bulk actions need an in-app Allow tap, and saving always needs the Save button.
- **Owner-scoped data** — `firestore.rules` locks every path under `users/{uid}` to the authenticated owner; day totals are derived on-device.
- **Ephemeral chat** — threads stay on-device per account, expire after 24 hours, and never persist uploaded photos.

---

<div align="center">
  <sub>Indian food, counted honestly. Built for the Sarvam Year-End Hackathon.</sub>
</div>
