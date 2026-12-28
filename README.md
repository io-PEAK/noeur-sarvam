<div align="center">
  <img src="images/logo.svg" alt="Noeur" width="84" />

  <h1>Noeur</h1>

  <p>
    <b>Indian food, counted honestly, in your own language.</b><br />
    Sarvam Year-End Hackathon · Track: <b>Hit the Gym</b>
  </p>

  <p>
    <a href="https://github.com/io-PEAK/noeur-sarvam/releases/download/v1.0.0-hackathon/noeur.apk"><b>APK (v1.0.0)</b></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/io-PEAK/noeur-sarvam/releases/download/v1.2.0-preview/noeur-preview.apk"><b>Preview APK (v1.2.0)</b></a>
    &nbsp;·&nbsp;
    <a href="https://drive.google.com/file/d/1M5UP1kbFz-cJMA2HRJWJZH2pX2XH-wdc/view?usp=drive_link"><b>Demo video</b></a>
    &nbsp;·&nbsp;
    <a href="#video-walkthroughs"><b>Video walkthroughs</b></a>
    &nbsp;·&nbsp;
    <a href="docs/api.md"><b>API docs</b></a>
  </p>

  <img src="web/play-assets/feature-graphic-1024x500.png" alt="Noeur, Indian food counted honestly" width="720" />

<br />

![Expo](https://img.shields.io/badge/Expo_SDK_57-000000?style=flat-square&logo=expo&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript_strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-FFCA28?style=flat-square&logo=firebase&logoColor=black)

</div>

---

## Contents

- [What Noeur is](#what-noeur-is)
- [Screenshots](#screenshots)
- [Video walkthroughs](#video-walkthroughs)
- [Sarvam AI, all 11 integrations](#sarvam-ai-all-11-integrations)
- [The voice agent and its 26 tools](#the-voice-agent-and-its-26-tools)
- [Architecture](#architecture)
- [3-minute judge walkthrough](#3-minute-judge-walkthrough)
- [Nutrition math](#nutrition-math)
- [Setup and verification](#setup-and-verification)
- [Security](#security)

---

## What Noeur is

A calorie tracker built for Indian plates. You say "2 roti aur 1 katori dal", attach a label photo, or import a PDF diet plan, and Noeur counts it with real Indian dish data instead of a Western food table.

Everything AI runs through one Cloudflare Worker, so no keys ship in the app. Every write still needs a tap from you.

| | |
| --- | --- |
| **Food data** | 730 Indian dishes from INDB (offline) + Open Food Facts for packaged goods |
| **Portions** | katori, roti, bowl, idli, glass, piece, cup, plate, serving |
| **Languages** | 10 Indian languages plus English and Hinglish |
| **AI** | 11 Sarvam products behind one authenticated Worker |
| **Stack** | Expo SDK 57, React Native 0.86, TypeScript strict, Firebase, Cloudflare Workers, Durable Objects |
| **Tests** | 43 suites, all passing |

Three problems Noeur fixes: generic Western food data, English-only gram units, and chatbots that write to your log without asking. It answers all three with the same rule: count with real Indian data, speak the user's language, and confirm before writing.

---

## Screenshots

<div align="center">
  <table>
    <tr>
      <td width="33%"><img src="web/play-assets/shot-01-home-today.jpg" alt="Home: today's calories, macros, water, sleep and weight"/></td>
      <td width="33%"><img src="web/play-assets/shot-02-food-logged.jpg" alt="Food: what you have logged today"/></td>
      <td width="33%"><img src="web/play-assets/shot-05-plans-week.jpg" alt="Plans: weekly diet plan and adherence"/></td>
    </tr>
    <tr>
      <td align="center"><b>Home</b>, day at a glance</td>
      <td align="center"><b>Food</b>, logged meals</td>
      <td align="center"><b>Plans</b>, weekly adherence</td>
    </tr>
    <tr>
      <td><img src="web/play-assets/shot-03-analyze-week.jpg" alt="Analyze: weekly energy and macros"/></td>
      <td><img src="web/play-assets/shot-04-ask-noeur-chat.jpg" alt="Ask Noeur: plan-aware chat assistant"/></td>
      <td><img src="web/play-assets/shot-06-ask-noeur-voice.jpg" alt="Ask Noeur: hands-free voice orb"/></td>
    </tr>
    <tr>
      <td align="center"><b>Analyze</b>, weekly energy</td>
      <td align="center"><b>Ask Noeur</b>, grounded chat</td>
      <td align="center"><b>Voice Orb</b>, hands-free loop</td>
    </tr>
    <tr>
      <td><img src="web/play-assets/shot-07-talk-live-speaking.jpg" alt="Talk live: Voice Agents call speaking"/></td>
      <td><img src="web/play-assets/shot-08-workout-coach.jpg" alt="Workout Coach: set timer, Talk to coach and guided audio"/></td>
      <td><img src="web/play-assets/shot-09-food-search-popular.jpg" alt="Food search: offline Indian catalogue with Dictate mic"/></td>
    </tr>
    <tr>
      <td align="center"><b>Talk live</b>, Voice Agents call</td>
      <td align="center"><b>Workout Coach</b>, sets and guided audio</td>
      <td align="center"><b>Food Search</b>, catalogue and Dictate mic</td>
    </tr>
  </table>
</div>

---

## Video walkthroughs

Three unedited recordings from the preview build. Real sessions, no mock-ups.

### 1. Document AI: label photo and PDF diet plan

<video src="https://github.com/io-PEAK/noeur-sarvam/raw/main/web/demo/document-ai-label-and-pdf.mp4" controls muted playsinline width="320"></video>

*[Open the recording](web/demo/document-ai-label-and-pdf.mp4) · 64 s*

- A label photo (Amul Taaza toned milk) is scanned by Document AI (`sarvam-vision`). The reply reads back 58 kcal, 3 g protein, 4.8 g carbs, 3 g fat per 100 g, then compares against what is already logged today. The user says "no logging" and nothing is written.
- A PDF diet plan (`sample-diet-plan.pdf`) becomes an **Apply this plan** card: 4 days, 14 meals, about 1,400 kcal a day. Unpriced items are named, not guessed.
- "Make this plan fit my 2,190 kcal target, keep the same meals and adjust the portions" rescales the plan first. Apply then adds 14 meals to the week.

### 2. Talk live: a grounded voice call

<video src="https://github.com/io-PEAK/noeur-sarvam/raw/main/web/demo/voice-agent-talk-live.mp4" controls muted playsinline width="320"></video>

*[Open the recording](web/demo/voice-agent-talk-live.mp4) · 69 s*

- Talk live opens the full-screen Noeur Assistant call. The orb moves between Listening, Thinking and Speaking, and a tap on the orb cuts the agent off and gives the turn back to the mic.
- "Two roti, one katori dal for lunch" is logged through the normal Apply card at 540 kcal, with undo.
- The call switches to Hindi: "Breakfast mein kya khaya tha?" comes back from the day's real entries (banana, oats, milk, peanut butter).
- "How many total kilocalories have I eaten so far today?" answers 1,151 kcal from 2 logged meals, taken from the same on-device totals the Home screen shows.

### 3. Voice edit inside the plan editor

<video src="https://github.com/io-PEAK/noeur-sarvam/raw/main/web/demo/voice-plan-editor.mp4" controls muted playsinline width="320"></video>

*[Open the recording](web/demo/voice-plan-editor.mp4) · 93 s*

- The floating orb opens the Noeur Assistant overlay. While the agent works, the overlay shrinks to a footer orb so the draft stays visible. "Adding paneer" runs, then the row appears in Dinner.
- "Add some paneer" adds 35 g paneer to Sunday dinner. The macro header moves from 3,277 to 3,610 to 3,700 kcal and protein from 180.1 to 192.8 g as more items land.
- A catalogue search adds Sweetened yogurt (Shrikhand), then "100 g" corrects the portion in place.
- The assistant's words appear word by word under the orb. The footer still says **Unsaved**, and saving only happens on the Save button or an explicit "save my plan".
- "Now leave it" ends the call and leaves the draft as it was.

---

## Sarvam AI, all 11 integrations

All model IDs live in [sarvam-models.ts](sarvam-models.ts) and are called server-side from [worker/src/sarvam.ts](worker/src/sarvam.ts). `SARVAM_API_KEY` never reaches the app. Per-product status and setup: [docs/sarvam-integrations.md](docs/sarvam-integrations.md).

```mermaid
flowchart LR
    U["User: voice, text, file"] --> W["Cloudflare Worker<br/>Firebase RS256 auth"]

    W -->|"/v1/voice/dictate"| DICT["Dictate<br/>clean text + vocabulary"]
    DICT -.->|fallback| STT["Saaras<br/>code-mix + dish keyterms"]
    STT -->|"ml-IN / pa-IN"| TR["Mayura<br/>modern-colloquial translate"]
    STT --> PR["Sarvam Prism<br/>ambiguity triage"]
    U -->|"text turn"| PR
    PR -->|"triage hint"| LLM["Sarvam 105B<br/>grounded assistant"]
    LLM -.->|fallback| TF["Token Factory<br/>open-weight fallback"]
    TF -.->|fallback| FB["Groq / Workers AI"]
    LLM -->|"reply + 1 proposal"| APP["Approval card in app"]
    APP -->|"Listen / Voice Orb"| TTS["Bulbul<br/>spoken reply"]
    U -->|"label photo / diet PDF"| DOC["Document AI<br/>async extract + poll"]
    DOC --> APP
    U -->|"weekly report"| CW["Cowork agent<br/>numbers-only aggregates"]
    CW --> W
    U -->|"Talk live (chat menu)"| VA["Voice Agents (Samvaad)<br/>signed URL via worker proxy"]
    U -->|"Editor orb (plan editors)"| VA
    VA -->|"26 API tools"| BR["Editor bridge (Durable Object)<br/>session-bound, schema-validated"]
    BR -->|"draft actions"| APP
    GEN["scripts/content-studio"] -->|"offline dubbing job"| DUB["Content Studio<br/>guided audio assets"]
    DUB --> APP
```

| # | Product | Where it runs | What it does in Noeur |
| --- | --- | --- | --- |
| 1 | **Saaras** (`saaras:v4`) | `POST /v1/voice/transcribe` | Speech to text for chat voice notes and the voice orb. Biased with 43 dish keyterms like dal tadka and katori. Also the Dictate fallback. |
| 2 | **Dictate** (`POST /v2/dictate`) | `POST /v1/voice/dictate` | Editable voice input in the diet editor meal search, workout editor exercise search and Food search. Removes fillers and self-corrections, sends food and exercise vocabulary from the current plan. |
| 3 | **Bulbul** (`bulbul:v4-flash`) | `POST /v1/voice/speak` | Spoken replies per language, the workout coach's cues, and the English source narration for guided audio. |
| 4 | **Mayura** (`mayura:v1`) | `POST /v1/translate` | Modern colloquial translation across 11 Indian languages, used when dictation arrives in Malayalam or Punjabi, which on-device ML Kit lacks. |
| 5 | **Sarvam 105B** (`sarvam-105b`) | `POST /v1/assistant`, `/v2/assistant` | The grounded assistant. Sees today's logs, targets and the active plan, and proposes at most one structured action per turn. |
| 6 | **Token Factory** (`glm5.3-flash`) | inside `completeText()` | Second text lane before Groq or Workers AI, so one provider outage does not break chat. |
| 7 | **Sarvam Prism** (`sarvam-prism`) | `POST /v1/decisions` + `/v2/systemone` | Ambiguity triage on every text turn. If a message has no portion or names an unclear item, the assistant asks instead of guessing. |
| 8 | **Document AI** (`sarvam-vision`) | `POST /v1/document/extract` | Async extract and poll for nutrition labels and PDF diet plans. Feeds the on-device plan parser. |
| 9 | **Content Studio** (Dubbing API) | `scripts/content-studio/generate-guided-audio.mts` | Offline job that dubs one English guided workout into Hindi, Tamil, Telugu and Bengali. The MP3s ship in `assets/guided-audio/` with a provenance file. |
| 10 | **Voice Agents** (Samvaad RN SDK) | signed-URL proxy plus `/v1/voice-agent/session`, `/actions`, `/actions/result`, `/session/end`, `/tools/{tool}` | Real-time calls: Talk live in chat, Talk to coach in the workout coach, and the 26-tool orb inside the plan editors. |
| 11 | **Cowork** (`noeur-weekly-report`) | `POST /v1/analyze/weekly-report` | Writes the Analyze weekly report from consent-gated, numbers-only aggregates. No food names leave the device. |

Voice and document flows worth knowing:

- **Dictate in search fields** sends the foods and exercises already in the plan as reference (`src/lib/dictate-context.ts`), so "paneer tikka, um, one bowl, no sorry, half bowl" comes back clean and editable. A Dictate failure falls back to Saaras.
- **Label scans and PDF plans** share one Document AI call with a `nutrition_label` or `diet_plan` mode. Plans go through `src/lib/plan-parser.ts` and show day-by-day adherence.
- **Prism on every text turn** injects a clarification directive when a message lacks a portion, so the assistant asks "how much paneer?".
- **The workout coach** walks the day's real exercises set by set with a 60-second rest timer, Bulbul cues in the user's language, and a Talk to coach call.

---

## The voice agent and its 26 tools

In the plan editors the agent changes the draft by calling API tools through the Worker's Durable Object bridge. The app validates every call against the shared editor contract, applies it to the same draft the manual editor uses, and returns the real result. The agent only claims success after the app confirms it. In general Talk live mode it has no editor tools and answers from the day's summary.

**Both editors**

| Tool | What it does |
| --- | --- |
| `get_editor_context` | Reads the screen: day, meal, every food or exercise line with its id, totals, search results, last action. |
| `get_plan_summary` | Day totals in kcal and protein from the same estimator the editor uses. |
| `navigate_day` | Switches weekday (0 is Monday). The reply carries the new day's context. |
| `clear_search` | Empties the food or exercise search field. |
| `undo`, `redo` | Steps the draft back and forward. Voice actions within 6 seconds group into one undo step. |
| `save_plan` | Saves the week, same as the Save button, only when asked. |
| `confirm_action` | Checks the result after the user taps Allow on a destructive bulk action. |

**Diet editor**

| Tool | What it does |
| --- | --- |
| `navigate_meal` | Switches Breakfast, Lunch, Snack or Dinner. |
| `search_food` | Searches the on-device Indian catalogue and shows results in the search field. |
| `select_food_result` | Picks a shown result by position or name. |
| `add_food` | Adds a food with `qty` and `unit` (g, kg, ml, piece, katori, cup, plate, glass, serving) to any slot or day. |
| `update_food` | Renames a line or fixes its quantity. |
| `remove_food` | Deletes a line by id or unique name. Ambiguous names are refused, never guessed. |
| `move_food` | Moves a line to another slot, day, or both. |
| `copy_meal` | Copies a meal slot to another day. Overwriting a non-empty slot needs an Allow tap. |
| `copy_day` | Copies a whole day. Overwriting a non-empty day needs an Allow tap. |

**Workout editor**

| Tool | What it does |
| --- | --- |
| `search_exercises` | Searches the on-device exercise catalogue. |
| `select_exercise_result` | Picks a shown result by position or name. |
| `add_exercise` | Adds an exercise with sets, reps, weight, duration, details and group. |
| `update_exercise` | Rewrites sets, reps, weight, duration or notes, keeping free-text details. |
| `remove_exercise` | Deletes an exercise by id or unique name. |
| `reorder_exercise` | Moves an exercise up or down, or to a 1-based position. |
| `rename_workout` | Renames the day's workout. |
| `set_workout_rest` | Marks a day as a workout or a rest day. Removing a workout needs an Allow tap. |
| `copy_workout` | Copies a workout to another day. Overwriting needs an Allow tap. |

The agent can chain tools for one instruction (search, select, add, fix quantity). It answers questions from context without changing anything, asks about a day only when a match is genuinely ambiguous, and edits the in-memory draft only. Nothing is saved until the user taps Save or says "save my plan". Parameters, limits and the security model: [docs/voice-editor.md](docs/voice-editor.md).

---

## Architecture

Three moving parts:

- **App** (Expo SDK 57, React Native 0.86, TypeScript strict) holds the offline catalogue, the plan draft, the chat and the voice surfaces. Signed requests only, no keys.
- **Cloudflare Worker** verifies Firebase RS256 tokens, enforces per-user limits, shapes every response, and calls Sarvam with server-side secrets. Fallbacks: Token Factory, Groq, Workers AI.
- **Durable Object bridge** holds one live editor session per open plan editor. The agent's tool calls queue there, the app applies them, and the result goes back to the agent.
- **Firebase** handles auth and owner-scoped Firestore data. Totals are derived on device.

```text
App (Expo)  --HTTPS + Firebase ID token-->  Cloudflare Worker  -->  Sarvam (11 products)
   |                                             |  \
   |-- Firebase Auth / Firestore ------------> Firebase       Editor bridge (Durable Object)
```

More detail: [docs/architecture.md](docs/architecture.md), [docs/api.md](docs/api.md), [docs/voice-editor.md](docs/voice-editor.md), [docs/voice-agents-setup.md](docs/voice-agents-setup.md), [docs/voice-agents-genie-tools.md](docs/voice-agents-genie-tools.md), [docs/cowork-weekly-report.md](docs/cowork-weekly-report.md), [docs/deployment.md](docs/deployment.md).

---

## 3-minute judge walkthrough

1. Install [noeur.apk (v1.0.0)](https://github.com/io-PEAK/noeur-sarvam/releases/download/v1.0.0-hackathon/noeur.apk). Android only. Steps 6 to 9 need the [preview APK](https://github.com/io-PEAK/noeur-sarvam/releases/download/v1.2.0-preview/noeur-preview.apk) (v1.2.0).
2. **Offline search.** Open Food, search dal, paneer or dosa, filter by a native unit like katori or roti. No network needed.
3. **Log by voice.** Open Ask Noeur, tap the waveform, say "2 roti aur 1 katori dal lunch mein log karo". Approve the card before it writes.
4. **Check ambiguity.** Say "log paneer" with no quantity. Prism flags the missing portion and the assistant asks.
5. **Scan or import.** Attach a packaged-food label photo or a PDF diet plan in chat to run Document AI, then accept the plan card or ask for it to fit your target ([video 1](#1-document-ai-label-photo-and-pdf-diet-plan)).
6. **Dictate a search field.** In a plan editor's meal or exercise search, or in Food search, tap the compact mic and say "paneer tikka, um, one bowl, no sorry, half bowl".
7. **Go live.** Open Talk live from the chat menu ([video 2](#2-talk-live-a-grounded-voice-call)), or tap the orb in a diet or workout editor and say "make Wednesday's lunch 2 roti and dal" ([video 3](#3-voice-edit-inside-the-plan-editor)). Destructive changes need an Allow tap, and nothing saves until you say so.
8. **Follow the coach.** Press play on a workout card for the set-by-set walkthrough, rest timer, Bulbul cues, guided audio in your language, and Talk to coach.
9. **Weekly report.** In Analyze, open the week view, tap "Make my weekly report", consent to sending weekly aggregates, and the Cowork agent writes it.

---

## Nutrition math

Targets come from the user's own stats, not from an opaque model.

| Metric | Source |
| --- | --- |
| Indian dish macros | [INDB (Shukla et al., 2024)](https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-), 730 prepared recipes after sanity checks against ICMR–NIN IFCT 2017 |
| Resting energy | Mifflin and St Jeor (1990), scaled by activity level and goal |
| Protein target | About 1.6 g/kg baseline (Morton et al., 2018), higher in a deficit (Helms et al., 2014) |
| Carbohydrate floor | 130 g per day glucose baseline (IOM Dietary Reference Intakes, 2005) |
| Packaged goods | Live Open Food Facts queries (ODbL), separate from the offline catalogue |

Citations and dataset filtering notes: [docs/architecture.md](docs/architecture.md#data-sources--credits).

---

## Setup and verification

**Prerequisites:** Node 22, npm, and an Expo dev build. Expo Go will not work because of the native Firebase, camera and audio modules.

```bash
# 1. App
npm install
cp .env.example .env           # set EXPO_PUBLIC_PROXY_URL

# 2. Worker
cd worker && npm install
npx wrangler secret put SARVAM_API_KEY
npx wrangler secret put GROQ_API_KEY      # optional fallback
npx tsx ../scripts/cowork/provision-weekly-agent.mts   # prints COWORK_AGENT_ID
npx wrangler deploy
cd ..

# 3. Optional: guided audio, voice agent
npx tsx scripts/content-studio/generate-guided-audio.mts --langs hi-IN,ta-IN,te-IN,bn-IN
# Voice Agents: create the agent and the 26 API tools (docs/voice-agents-genie-tools.md),
# then set SARVAM_VOICE_AGENT_API_KEY, VA_EDITOR_SECRET (openssl rand -hex 32, same value
# in the dashboard and here) and VOICE_AGENT_ORG_ID / WORKSPACE_ID / APP_ID.
npx tsx scripts/voice-agents/check-setup.mts

# 4. Run
npx expo start --dev-client
```

**Tests.** `npm test` imports 43 suites and all pass, covering portions, plan parsing, the Indian catalogue, nutrition math, targets, the Worker and Sarvam fallbacks, editor security, the workout coach and the chat action executor.

| Field | Value |
| --- | --- |
| **Release** | [v1.0.0-hackathon](https://github.com/io-PEAK/noeur-sarvam/releases/tag/v1.0.0-hackathon) · 204 MB · SHA-256 `dca8714a…f3f854b` |
| **Preview** | [v1.2.0-preview](https://github.com/io-PEAK/noeur-sarvam/releases/tag/v1.2.0-preview) · 229 MB · SHA-256 `27b837c4…b163ae` |
| **EAS build** | [6c8c1267](https://expo.dev/accounts/shivamm.nagar/projects/noeur/builds/6c8c1267-0c95-4e63-9291-c78663e9e1ec) · Android preview · v1.2.0 (build 4) |

---

## Security

- **No secrets in the app.** `SARVAM_API_KEY`, `SARVAM_VOICE_AGENT_API_KEY`, `VA_EDITOR_SECRET`, `COWORK_AGENT_ID` and `GROQ_API_KEY` exist only as Worker secrets. The app gets short-lived signed URLs.
- **Verified requests.** Every route checks a Firebase RS256 token (aud, iss, exp), body size and response shape.
- **Voice surfaces stay gated.** Talk live, the editor orb and the weekly report stay hidden until `/health` reports them configured.
- **The editor bridge is session-scoped.** A session is bound to one signed-in user, one editor kind and one draft. Destructive bulk actions need an in-app Allow tap, and the draft is the only thing the agent touches.
- **Data stays with its owner.** `firestore.rules` locks every path under `users/{uid}`. Chat threads stay on device, expire after 24 hours, and never keep uploaded photos.

---

<div align="center">
  <sub>Indian food, counted honestly. Built for the Sarvam Year-End Hackathon.</sub>
</div>
