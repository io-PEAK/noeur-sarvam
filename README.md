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
    <a href="https://drive.google.com/file/d/1M5UP1kbFz-cJMA2HRJWJZH2pX2XH-wdc/view?usp=drive_link"><b>Watch Demo Video</b></a>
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

## The Problem

Most calorie trackers fail Indian users in three ways:

1. **Wrong food data** — generic Western databases miss home-cooked dal, sabzi, and regional dishes, or force users to guess calories per 100 g.
2. **Unnatural units and languages** — people eat _2 rotis_ and _1 katori dal_ and speak Hindi, Tamil, Punjabi, Bengali, or Hinglish, not English gram tables.
3. **Opaque AI writes** — chatbots either hallucinate macros or silently overwrite logs without confirmation.

Noeur pairs a **730-dish offline Indian food catalogue** with **7 Sarvam AI integrations** behind an authenticated Cloudflare Worker so users can log by voice, text, barcode, nutrition label, or PDF diet plan — and approve every write before it hits Firestore.

---

## What Makes Noeur Different

| Differentiator                               | How it actually works                                                                                                                                                                                                   |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **730 research-backed Indian dishes**        | Derived from the [Indian Nutrient Databank (INDB)](https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-) (Shukla et al., 2024; ICMR–NIN IFCT 2017). Rows failing energy/macro or density checks are dropped. |
| **Native Indian portions**                   | Reads _katori_, _roti_, _bowl_, _piece_, _chapati_, _idli_, and _glass_ and converts to grams on-device before counting (`src/lib/portion.ts`).                                                                         |
| **10 Indian languages (+ English/Hinglish)** | Dictation, translation, and spoken replies across Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Urdu, Malayalam, and Punjabi (`src/lib/voice-languages.ts`).                                               |
| **Offline-first food catalogue**             | Instant zero-network search over all 730 dishes on-device; Open Food Facts queries live as a secondary source for packaged goods and barcodes.                                                                          |
| **Confirmation-based AI actions**            | The assistant may only _propose_ at most one structured action per turn. Meals, water, weights, sleep, and targets are written only after an explicit tap.                                                              |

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
  </table>
</div>

---

## <img src="images/icons/features.svg" width="18" height="18" valign="middle"/> &nbsp; Sarvam AI Workflows (All 7 Integrations)

All model IDs are centralized in [sarvam-models.ts](sarvam-models.ts) and invoked server-side from [worker/src/sarvam.ts](worker/src/sarvam.ts). `SARVAM_API_KEY` never ships in the app bundle.

```mermaid
flowchart LR
    U[User Voice / Text / File] --> W[Cloudflare Worker<br/>Firebase RS256 Auth]

    W -->|/v1/voice/transcribe| STT["Saaras (saaras:v4)<br/>codemix + 43 dish keyterms"]
    STT -->|ml-IN / pa-IN| TR["Mayura (mayura:v1)<br/>modern-colloquial translate"]
    STT --> PR["Sarvam Prism (sarvam-prism)<br/>ambiguity & clarification triage"]
    TR --> PR
    U -->|text turn| PR

    PR -->|triage hint| LLM["Sarvam 105B (sarvam-105b)<br/>primary grounded assistant"]
    LLM -.->|fallback| TF["Token Factory (glm5.3-flash)<br/>open-weight fallback"]
    TF -.->|fallback| FB["Groq / Workers AI"]

    LLM -->|reply + 1 proposal| APP[Approval Card in App]
    APP -->|Listen / Voice Orb| TTS["Bulbul (bulbul:v4-flash)<br/>per-language spoken reply"]

    U -->|label photo / diet PDF| DOC["Document AI (sarvam-vision)<br/>async extract + poll"]
    DOC --> APP
```

| #   | Sarvam Product    | Model ID          | Worker Route                          | Product Value                                                                                                                                                               |
| --- | ----------------- | ----------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Saaras**        | `saaras:v4`       | `POST /v1/voice/transcribe`           | Code-mixed Indian speech recognition biased with **43 dish keyterms** (_dal tadka_, _paneer butter masala_, _masala dosa_, _katori_, etc.). Groq fallback.                  |
| 2   | **Mayura**        | `mayura:v1`       | `POST /v1/translate`                  | `modern-colloquial` translation across 11 Indian languages for Malayalam & Punjabi dictation absent from on-device ML Kit.                                                  |
| 3   | **Sarvam Prism**  | `sarvam-prism`    | `POST /v1/decisions` + auto-triage    | Runs via `/v2/systemone` on every text turn to detect missing portion sizes or ambiguous items before proposing a log action.                                               |
| 4   | **Sarvam 105B**   | `sarvam-105b`     | `POST /v1/assistant`, `/v2/assistant` | Primary text assistant grounded in today's logs, targets, and active plan. Proposes structured actions in JSON/tool-schema format.                                          |
| 5   | **Token Factory** | `glm5.3-flash`    | Inside `completeText()`               | Secondary open-weight text lane behind `sarvam-105b` before falling back to Groq or Cloudflare Workers AI.                                                                  |
| 6   | **Bulbul**        | `bulbul:v4-flash` | `POST /v1/voice/speak`                | Synthesizes base64 MP3 replies with per-language personas (`en-IN`, `hi-IN`, `bn-IN`, `gu-IN`, `kn-IN`, `mr-IN`, `pa-IN`, `ta-IN`, `te-IN`; defaults for `ml-IN`, `od-IN`). |
| 7   | **Document AI**   | `sarvam-vision`   | `POST /v1/document/extract`           | Async extract + poll (`/doc-ai/v1/job/extract`) for structured nutrition labels and PDF diet plans.                                                                         |

### Key End-to-End Flows

- **Nutrition Label Scanning** — From the chat composer (`src/components/chat-modal.tsx`), uploading a packaged-food label calls `extractNutritionDocument(..., "nutrition_label")` via **Document AI** (`sarvam-vision`) and extracts product name, serving size, calories, protein, carbs, fat, fiber, sugar, and sodium into a structured response.
- **PDF Diet Plan Imports** — Picking a PDF diet plan calls `extractNutritionDocument(..., "diet_plan")`, feeds the extracted text into Noeur's on-device parser (`src/lib/plan-parser.ts`), and shows daily adherence against what the user brought. **Noeur never generates unsolicited diet plans.**
- **Prism Clarification Triage** — On every text turn in `worker/src/index.ts`, **Sarvam Prism** evaluates whether the user's message lacks portion size or item clarity. High-ambiguity prompts (`yes >= 0.65`) inject a clarification directive so `sarvam-105b` asks instead of guessing a log entry.
- **Hands-Free Voice Orb** — Tapping the blue waveform button opens a conversational loop: **Saaras** transcribes speech (with **Mayura** translating when needed), **Prism + Sarvam 105B** answer and propose at most one action, and **Bulbul** speaks the summary back in the user's language.

---

## <img src="images/icons/architecture.svg" width="18" height="18" valign="middle"/> &nbsp; Concise Architecture

```text
┌────────────────────────────────────────────────────────────────────┐
│  APP — Expo SDK 57 / React Native 0.86 / TypeScript (strict)       │
│  Home · Analyze · Food · Plans · Settings · Ask Noeur (Chat/Orb)   │
│  Offline: 730 INDB dishes + AsyncStorage plan/ticks/chat cache     │
└──────────────────┬─────────────────────────────┬───────────────────┘
                   │ HTTPS + Firebase ID token   │ Firebase SDK
┌──────────────────▼──────────────────┐  ┌───────▼───────────────────┐
│  CLOUDFLARE WORKER (worker/)        │  │  FIREBASE                 │
│  Verifies RS256 token, enforces     │  │  Auth · Firestore         │
│  caps, validates response shapes    │  │  Owner-scoped rules       │
│  → Sarvam (7 integrations)          │  │  users/{uid}/mealLogs,    │
│  → Fallbacks: Groq · Workers AI     │  │  water, weights, sleep    │
└─────────────────────────────────────┘  └───────────────────────────┘
```

Detailed references live in [`docs/`](docs/):

- [docs/architecture.md](docs/architecture.md) — full directory tree, Firestore schema, security model, INDB & formula credits.
- [docs/api.md](docs/api.md) — every Worker route, payload contract, and Open Food Facts endpoints.
- [docs/deployment.md](docs/deployment.md) — EAS build profiles, Worker secrets, release pipeline, and APK SHA-256.

---

## <img src="images/icons/start.svg" width="18" height="18" valign="middle"/> &nbsp; 3-Minute Judge Walkthrough

1. **Install the APK** from [noeur.apk (v1.0.0-hackathon)](https://github.com/io-PEAK/noeur-sarvam/releases/download/v1.0.0-hackathon/noeur.apk) — Android only, no Play Store required.
2. **Search offline** — Open **Food**, search _dal_, _paneer_, or _dosa_, and filter by native serving unit (_bowl_, _roti_, _idli_). Zero network needed.
3. **Log by voice or orb** — Open **Ask Noeur**, tap the blue waveform button, and say _"2 roti aur 1 katori dal lunch mein log karo"_ or ask in Hindi, Punjabi, or Tamil. Approve the proposal card before it writes.
4. **Test ambiguity (Prism)** — Say _"log paneer"_ without a quantity; **Sarvam Prism** flags the missing portion so the assistant asks instead of guessing.
5. **Scan a label or import a PDF** — Attach a packaged-food label photo or a PDF diet plan from the chat composer to run **Sarvam Document AI** (`sarvam-vision`).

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
npx wrangler deploy
cd ..

# 3. Run the app (dev client required)
npx expo start --dev-client
```

### Verification & Testing

Ran directly against this repository via `npm test` (`npx -y tsx scripts/tests/run.mts`):

```text
40 / 40 test suites passed
```

Coverage spans `portion`, `plan-parser`, `plan-text`, `meal-windows`, `meal-items`, `workout-items`, `exercise-library`, `foods`, `food-filters`, `ai`, `worker` (including Sarvam STT fallback), `targets`, `nutrition-estimator`, `meal-breakdown`, `day-metrics`, `assistant-context`, `chat-action-executor`, `reminder-settings`, `overlay-lifecycle`, and more.

### Release Verification

| Field                 | Value                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------- |
| **GitHub Release**    | [`v1.0.0-hackathon`](https://github.com/io-PEAK/noeur-sarvam/releases/tag/v1.0.0-hackathon) |
| **Direct APK URL**    | `https://github.com/io-PEAK/noeur-sarvam/releases/download/v1.0.0-hackathon/noeur.apk`      |
| **EAS Source Build**  | Android `preview` · `v1.2.0` (build `4`) · commit `f088eef6`                                |
| **Size / HTTP Check** | 204 MB (`214025136` bytes) · verified public `HTTP/2 200`                                   |
| **SHA-256**           | `dca8714aa802f790bf9489d3df020eba1082115fe24029591c2ff84e2f3f854b`                          |

---

## Security Snapshot

- **No secrets in the app** — `SARVAM_API_KEY` and `GROQ_API_KEY` exist only as Cloudflare Worker secrets.
- **Verified requests** — the Worker validates Firebase RS256 ID tokens (`aud`, `iss`, `exp`), body caps, and response shapes on every route.
- **Owner-scoped data** — `firestore.rules` locks every path under `users/{uid}` to the authenticated owner; day totals are derived on-device.
- **Ephemeral chat** — threads stay on-device per account, expire after 24 hours, and never persist uploaded photos.

---

<div align="center">
  <sub>Indian food, counted honestly. Built for the Sarvam Year-End Hackathon.</sub>
</div>
