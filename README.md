<div align="center">
  <img src="images/logo.svg" alt="Noeur" width="96" />

  <h1>Noeur</h1>

  <p>
    <b>Indian food, counted honestly.</b><br />
    Log a meal by typing, photo, barcode or search; see calories and macros
    against a target worked out from your own body — plus water, sleep, weight
    and the plan you brought with you.
  </p>

  <br />

  <img src="web/play-assets/feature-graphic-1024x500.png" alt="Noeur — Indian food, counted honestly" width="720" />

  <br />

  [![Expo](https://img.shields.io/badge/Expo_SDK_57-000000?style=for-the-badge&logo=expo&logoColor=white)](https://docs.expo.dev)
  [![React Native](https://img.shields.io/badge/React_Native_0.86-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://reactnative.dev)
  [![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
  [![Expo Router](https://img.shields.io/badge/Expo_Router-000000?style=for-the-badge&logo=expo&logoColor=white)](https://docs.expo.dev/router/introduction/)
  ![Firebase](https://img.shields.io/badge/Firebase_Auth_%2B_Firestore-FFCA28?style=for-the-badge&logo=firebase&logoColor=black)
  ![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-F38020?style=for-the-badge&logo=cloudflare&logoColor=white)
  ![EAS Build](https://img.shields.io/badge/EAS_Build-4630EB?style=for-the-badge&logo=expo&logoColor=white)
</div>

---

## Sarvam Year-End Hackathon build

Track: **Hit the Gym** (fitness/health habit). The Sarvam layer lets a person log a
meal by speaking in their own language and hear the assistant answer back in it:

| Product | Model | Where it runs |
| --- | --- | --- |
| Saaras | `saaras:v4` (`mode=codemix`, dish `keyterms`) | Worker `/v1/voice/transcribe`, Groq fallback |
| Bulbul | `bulbul:v4-flash` (per-language persona) | Worker `/v1/voice/speak`, listen button in chat |
| Sarvam 105B | `sarvam-105b` via `/v2/chat/completions` | Worker text lane, ahead of Token Factory/Groq/Workers AI (photos stay on vision) |
| Token Factory | `gemma-4-26b-a4b` via `/v2/chat/completions` | Worker open-weight fallback lane behind Sarvam 105B |
| Sarvam Prism | `sarvam-prism` via `/v2/decisions` | Worker `/v1/decisions` for structured intent triage & scoring |
| Document AI | `sarvam-vision` via `/doc-digitization/extract` | Worker `/v1/document/extract` for nutrition labels & PDF diet plans |
| Mayura | `mayura:v1` via `/translate` | Worker `/v1/translate` for ml/pa dictation, Groq fallback |

Setup: create a Sarvam key at indus.sarvam.ai/key-management, then
`cd worker && npx wrangler secret put SARVAM_API_KEY && npx wrangler secret put GROQ_API_KEY && npx wrangler deploy`.
Point the app at the deployed Worker with `EXPO_PUBLIC_PROXY_URL` in `.env`
(see `.env.example`), then build/install as in Getting Started below.
The key is a Worker secret only; it never ships in the app.

Demo: the walkthrough video shows the same meal logged by voice in Hindi, Punjabi,
and Tamil, with the reply logged as a proposal and then spoken back in that language.
The blue waveform button on an empty prompt opens a hands-free voice conversation:
the orb greets you by name, you speak, and it speaks the reply summary back.
The mic button remains dictation into the prompt for the normal send path.

---

## Contents

- [Directory Structure](#directory-structure)
- [Screenshots](#screenshots)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [System Architecture](#system-architecture)
- [Data Flow](#data-flow)
- [Project Structure](#project-structure)
- [Data Model](#data-model)
- [Data and Credits](#data-and-credits)
- [API Reference](#api-reference)
- [Getting Started](#getting-started)
- [Testing](#testing)
- [Deployment](#deployment)
- [Security](#security)
- [Notes and Limits](#notes-and-limits)

---

## Directory Structure

```
.
├── src/                   ← the app (Expo Router + TypeScript, strict)
│   ├── app/               ← routes: Home, Analyze, Food, Plans, Settings
│   ├── onboarding/        ← the first-run questions and the "Setting up" screen
│   ├── auth/              ← get started, sign up, log in (Google + email)
│   ├── components/        ← sheets, the chat, charts, rings, the brand mark
│   ├── data/              ← plan, nutrition, sleep and chat contexts
│   ├── lib/               ← pure logic: targets, plan parser, AI client, portions
│   ├── theme/ constants/  ← design tokens and the theme provider
│   └── hooks/             ← keyboard height, colour scheme, display name
├── worker/                ← Cloudflare Worker: AI proxy (Sarvam + fallbacks)
├── web/                   ← the marketing site (Astro) and the /download gateway
├── scripts/               ← release tooling and the test suites
├── assets/                ← icons, illustrations, tab bar art
├── firestore.rules        ← per-collection access rules
└── app.json  eas.json     ← Expo config and the EAS build profiles
```

---

## Screenshots

**<img src="images/icons/screenshots.svg" width="20" height="20" valign="middle"/> &nbsp; Screenshots**<br/>

<div align="center">
  <table>
    <tr>
      <td width="33%"><img src="web/play-assets/shot-01-home-today.jpg" alt="Home — today's calories, macros, water, sleep and weight"/></td>
      <td width="33%"><img src="web/play-assets/shot-02-food-logged.jpg" alt="Food — what you have logged today"/></td>
      <td width="33%"><img src="web/play-assets/shot-05-plans-week.jpg" alt="Plans — the week you brought, and how much of it you followed"/></td>
    </tr>
    <tr>
      <td align="center"><b>Home</b> — the day at a glance</td>
      <td align="center"><b>Food</b> — everything logged today</td>
      <td align="center"><b>Plans</b> — your week, and your adherence</td>
    </tr>
    <tr>
      <td><img src="web/play-assets/shot-03-analyze-week.jpg" alt="Analyze — the week's energy"/></td>
      <td><img src="web/play-assets/shot-04-ask-noeur-chat.jpg" alt="Ask Noeur — chat assistant checking the week's plan"/></td>
      <td><img src="web/play-assets/shot-06-ask-noeur-voice.jpg" alt="Ask Noeur — hands-free voice mode with Sarvam orb"/></td>
    </tr>
    <tr>
      <td align="center"><b>Analyze</b> — energy across the week</td>
      <td align="center"><b>Ask Noeur</b> — chat with your plan &amp; logs</td>
      <td align="center"><b>Voice</b> — hands-free Sarvam orb</td>
    </tr>
  </table>
</div>

---

## Features

**<img src="images/icons/features.svg" width="20" height="20" valign="middle"/> &nbsp; Features**<br/>

<table>
<tr>
<td width="50%">

**<img src="images/icons/search.svg" width="20" height="20" valign="middle"/> &nbsp; Log a meal four ways**<br />
Type it, snap it, scan the barcode, or pick it from the catalogue. Portions
are read in the words people actually use — *katori*, *roti*, *glass* — and
converted to grams before anything is counted. The search itself runs on the
table on your phone — instant, and it works offline — and shows each dish the
way you eat it: *one bowl, 202 g, 495 kcal*.

</td>
<td width="50%">

**<img src="images/icons/message.svg" width="20" height="20" valign="middle"/> &nbsp; An assistant that actually logs**<br />
Ask in text or by voice, or send a photo of the plate. It reads the dish,
proposes the portion, and asks before it writes anything — log a meal, add
water, weigh in, sleep, change a target, swap the week.

</td>
</tr>
<tr>
<td width="50%">

**<img src="images/icons/watch.svg" width="20" height="20" valign="middle"/> &nbsp; Targets worked out from your body**<br />
Mifflin-St Jeor for resting energy, your activity for maintenance, your goal
for the difference. Protein by grams per kilo (higher in a deficit, a little
more past 60), fat with a floor for essential fat, and the 130 g of glucose
the brain needs. You can override any of it.

</td>
<td width="50%">

**<img src="images/icons/calendar.svg" width="20" height="20" valign="middle"/> &nbsp; Your plan, not ours**<br />
Paste a week from ChatGPT or a dietitian and the app parses it, works out the
nutrition on-device and shows you where you are against it. **Noeur never
writes a plan for you.** Build one by hand if you would rather.

</td>
</tr>
<tr>
<td width="50%">

**<img src="images/icons/database.svg" width="20" height="20" valign="middle"/> &nbsp; 730 real Indian dishes**<br />
The Indian Nutrient Databank, per 100 g of the prepared recipe, with servings
derived from the databank's own values. Packaged products and barcodes come from
Open Food Facts. No estimates dressed up as facts.

</td>
<td width="50%">

**<img src="images/icons/features.svg" width="20" height="20" valign="middle"/> &nbsp; A "Setting up" screen, not a spinner**<br />
The run between onboarding and the app says what it is doing, line by line —
your target, your goal, your water, your plan — and hands you to the app
without a skip button.

</td>
</tr>
<tr>
<td width="50%">

**<img src="images/icons/bell.svg" width="20" height="20" valign="middle"/> &nbsp; Reminders at your meals**<br />
Breakfast, lunch, a snack and dinner, each with its own time, each one you
can switch off. The permission is asked for the first time a reminder is
actually scheduled, never before.

</td>
<td width="50%">

**<img src="images/icons/palette.svg" width="20" height="20" valign="middle"/> &nbsp; One design system, two modes**<br />
Instrument Serif for the voice, Inter for the numbers, one brand blue, and a
dark mode that is the same design rather than an inversion of it. Every
animated surface honours the system's reduce-motion setting.

</td>
</tr>
<tr>
<td width="50%">

**<img src="images/icons/lock.svg" width="20" height="20" valign="middle"/> &nbsp; Works with or without an account**<br />
Signed in, the plan, the ticks, the sleep and the chat follow you to another
phone. Signed out, the app still runs on this device alone. Nothing is lost
either way, and the account can be deleted from inside the app.

</td>
<td width="50%">

**<img src="images/icons/check.svg" width="20" height="20" valign="middle"/> &nbsp; Honest by default**<br />
Averages count only the days you actually logged. A plan you did not follow
reads as not followed. The disclaimer sits under the numbers, not in a
footnote.

</td>
</tr>
</table>

---

## Tech Stack

**<img src="images/icons/techstack.svg" width="20" height="20" valign="middle"/> &nbsp; Tech Stack**<br/>

<div align="center">
<table>
<tr><th>Category</th><th>App</th><th>Backend</th><th>Infra</th></tr>
<tr>
<td><b>Runtime</b></td>
<td>Expo SDK 57 · React Native 0.86 · React 19.2</td>
<td>Cloudflare Workers runtime</td>
<td>Cloudflare Workers</td>
</tr>
<tr>
<td><b>Language</b></td>
<td>TypeScript (strict)</td>
<td>TypeScript</td>
<td>—</td>
</tr>
<tr>
<td><b>Navigation</b></td>
<td>expo-router (file-based, tabs + modals)</td>
<td>—</td>
<td>—</td>
</tr>
<tr>
<td><b>Animation</b></td>
<td>Reanimated 4 · Gesture Handler</td>
<td>—</td>
<td>—</td>
</tr>
<tr>
<td><b>Charts</b></td>
<td>d3-shape · react-native-svg (rings, donuts, bars, sparklines)</td>
<td>—</td>
<td>—</td>
</tr>
<tr>
<td><b>Type</b></td>
<td>Instrument Serif + Inter (self-hosted via expo-font)</td>
<td>—</td>
<td>—</td>
</tr>
<tr>
<td><b>Auth</b></td>
<td>Firebase Auth · Google Sign-In</td>
<td>Firebase ID tokens (RS256, verified server-side)</td>
<td>Google Identity</td>
</tr>
<tr>
<td><b>Database</b></td>
<td>Firestore (offline persistence + live snapshots)</td>
<td>Firestore behind owner-scoped rules</td>
<td>Firebase Spark plan</td>
</tr>
<tr>
<td><b>Storage</b></td>
<td>AsyncStorage (a copy of the plan, ticks and sleep · the chat · the draft)</td>
<td>—</td>
<td>—</td>
</tr>
<tr>
<td><b>Food data</b></td>
<td>730 INDB dishes on the device — offline, instant</td>
<td>Open Food Facts — packaged products, barcodes</td>
<td>ODbL · CC BY-SA</td>
</tr>
<tr>
<td><b>AI</b></td>
<td>Client wrapper with a local fallback parser</td>
<td>Sarvam (105B, Saaras, Bulbul, Prism, Vision, Mayura) · Token Factory · Groq · Workers AI fallbacks</td>
<td>Cloudflare Workers proxy</td>
</tr>
<tr>
<td><b>Camera / media</b></td>
<td>expo-camera · expo-image-picker · expo-image-manipulator · expo-audio</td>
<td>—</td>
<td>—</td>
</tr>
<tr>
<td><b>Notifications</b></td>
<td>expo-notifications (per-meal slots)</td>
<td>—</td>
<td>Android exact alarms</td>
</tr>
<tr>
<td><b>Build</b></td>
<td>EAS Build · expo prebuild (Continuous Native Generation)</td>
<td>—</td>
<td>GitHub Actions · Cloudflare Pages</td>
</tr>
</table>
</div>

---

## System Architecture

**<img src="images/icons/architecture.svg" width="20" height="20" valign="middle"/> &nbsp; System Architecture**<br/>

```
┌───────────────────────────────────────────────────────────────────────────┐
│  APP — Expo SDK 57 / React Native 0.86 / expo-router                      │
│                                                                           │
│   src/app/          routes: Home · Analyze · Food · Plans · Settings      │
│   src/onboarding/   9 questions → "Setting up" → brand moment            │
│   src/auth/         get started · sign up · log in · demo mode            │
│   src/components/   sheets, chat, rings, charts (Reanimated + SVG)        │
│   src/data/         PlanProvider · NutritionProvider · SleepProvider     │
│   src/lib/          pure logic: targets, plan parser, portions, AI client│
└───────────────┬───────────────────────────────────┬───────────────────────┘
                │ HTTPS, Firebase ID token          │ Firebase SDK
                │                                   │ (auth + offline cache)
┌───────────────▼─────────────────────┐  ┌──────────▼────────────────────────┐
│  CLOUDFLARE WORKER — worker/         │  │  FIREBASE                        │
│                                       │  │                                  │
│  /v1/assistant      (JSON)           │  │  Auth  ·  Firestore              │
│  /v1/assistant/stream (SSE)          │  │  users/{uid}/                    │
│  /v2/assistant      (tool schema)    │  │    mealLogs · water · weights    │
│  /v2/assistant/stream (SSE)          │  │    sleep · plans                 │
│  /v1/voice/transcribe (Saaras)       │  │  dishes/ (shared, read-only)    │
│  /v1/voice/speak      (Bulbul)       │  └──────────────────────────────────┘
│  /v1/decisions        (Sarvam Prism) │
│  /v1/document/extract (Document AI)  │
│  /v1/translate        (Mayura)       │
│  /v1/label            (photo)        │
│                                       │
│  verifies the RS256 ID token,        │
│  caps the body size, validates the   │
│  reply into a known shape            │
└───────────────┬─────────────────────┘
                ▼
   ┌──────────────────────────────────────────────────────────┐
   │  SARVAM AI (primary)                                     │
   │    Sarvam 105B (text) · Saaras v4 (STT) · Bulbul v4 (TTS)│
   │    Sarvam Prism (decisions) · Document AI · Mayura (tr.) │
   │  Fallbacks: Token Factory (Gemma 4) · Groq · Workers AI  │
   └──────────────────────────────────────────────────────────┘
```

---

## Data Flow

**<img src="images/icons/dataflow.svg" width="20" height="20" valign="middle"/> &nbsp; Data Flow**<br/>

**Logging a meal** — the client writes the source of truth and derives the totals on the device:

```
  user logs "2 rotis and dal"
        │
        ▼
  mealLogs/{id}  ──create──▶  Firestore
   (correctable in place)          │
        │                           ▼
        │                    onSnapshot
        │                           │
        └──────────────▶  contexts re-derive from the logs  ──▶  UI
```

**Asking the assistant** — the model may only ever *propose*:

```
  "how am I doing on protein today?"
        │
        ▼
  worker /v1/assistant/stream   (Bearer <Firebase ID token>)
        │  grounded in the day's real logs and the current plan
        ▼
  Sarvam 105B (fallbacks: Token Factory / Groq / Workers AI)  ──▶  reply + at most one action
        │
        ▼
  approval card in the app  ──tap "yes"──▶  the write happens (and only then)
```

**Finding a food** — the device answers first, the network catches up:

```
  "2 rotis and dal"
        │
        ├──▶  the INDB table on the device  ──▶  the rows are on screen at once
        │      730 dishes, no network, no spinner, never fails
        │
        └──▶  Open Food Facts search  ──▶  packaged products join the list
               a second source: when it is down, the local rows still stand
```

A dish is shown the way it is eaten, not per abstract 100 g: *"1 bowl ≈ 202 g ·
495 kcal"*, with the protein and carbs for that bowl. The plate size a dish is
measured in (bowl, plate, piece, chapati, idli…) is a filter in the search, and the
list can be ordered by protein or by calories.

**Key design decisions**

| Decision | Why |
| --- | --- |
| The food table is searched on the device first | 730 Indian dishes with no network and no spinner; Open Food Facts is a second source, never the only one. |
| Day totals are derived from the logs on the device | Home and Analyze sum the source entries, so there is no aggregate to drift or forge. |
| Meal logs allow in-place correction | Only title, kcal, macros, slot and date may change; provenance fields stay put. |
| The model proposes, the person approves | One action per reply, written only after an explicit tap. |
| The AI is behind a proxy that verifies the token | Groq's key never reaches the app, and the Worker checks the RS256 signature, `aud`, `iss` and `exp` before it spends anything. |
| A local fallback parser when the proxy is unset | The chat still answers from the on-device food table with no network. |
| Overlays use one host instead of RN `Modal` | Android window geometry put sheets under the status bar; one overlay layer shares the app's coordinate space. |

---

## Project Structure

**<img src="images/icons/structure.svg" width="20" height="20" valign="middle"/> &nbsp; Project Structure**<br/>

```
src/
├── app/                          ← expo-router routes
│   ├── _layout.tsx               ← fonts, providers, the onboarding gate
│   ├── index.tsx                 ← Home
│   ├── analyze.tsx               ← energy · food · body · habits
│   ├── food.tsx                  ← search, scan, log
│   ├── settings.tsx              ← account, body, goal, reminders
│   └── plans/                    ← the week, the editor, paste
├── onboarding/
│   ├── OnboardingScreen.tsx      ← the 9 questions
│   └── SetupScreen.tsx           ← the "Setting up" run
├── auth/                         ← GetStartedScreen · LoginFlow · SignUpFlow
├── components/
│   ├── ui/                       ← sheet, overlay host, rings, charts, cards
│   ├── chat-modal.tsx            ← the assistant panel
│   ├── app-tabs.tsx              ← the tab bar and its dissolve
│   ├── brand-mark.tsx            ← the loop mark (shared with the site)
│   └── plan-paste.tsx            ← the paste popup and its parser pieces
├── data/
│   ├── plan-context.tsx          ← the plan and its ticks, per account
│   ├── nutrition-context.tsx     ← meals, water, weights
│   ├── sleep-context.tsx         ← nights slept
│   ├── chat-store.ts             ← 24-hour thread memory
│   ├── indian-foods.data.ts      ← 730 INDB rows
│   └── local-data.ts             ← every local key in one place
├── lib/
│   ├── targets.ts                ← calories and macros from body stats
│   ├── plan-parser.ts            ← a pasted week → a plan
│   ├── nutrition-estimator.ts    ← "2 rotis and dal" → kcal and macros
│   ├── portion.ts                ← katori, roti, glass → grams
│   ├── reminders.ts              ← the per-meal notifications
│   └── ai.ts                     ← the assistant client
├── theme/ constants/             ← design tokens, the theme provider
└── hooks/                        ← keyboard height, colour scheme, name

worker/src/index.ts               ← the AI proxy (auth, Sarvam, fallbacks)
scripts/tests/                    ← 27 test suites, run with `npm test`
```

---

## Data Model

**<img src="images/icons/database.svg" width="20" height="20" valign="middle"/> &nbsp; Data Model**<br/>

Firestore, one document tree per account. The rules in `firestore.rules` are the
real contract — the app never writes an aggregate.

```
users/{uid}              onboarded · sex · age · heightCm · weightKg · targetWeightKg
                         activity · pace · goal · diet · cuisine · waterGoalMl
                         glassMl · mealTimes · reminders · targetCalories
                         targetProtein · targetCarbs · targetFat · displayName · photoURL

users/{uid}/mealLogs/{id}   date · slot · title · kcal · protein · carbs · fat
                             servings · source · photoURL · createdAt   (correctable in place)

users/{uid}/water/{id}      date · ml · createdAt
users/{uid}/weights/{date}  kg · createdAt                             (doc id = date)
users/{uid}/sleep/nights    byDate{date → hours}
users/{uid}/plans/current   plan{id · name · source · days[] · stated}
users/{uid}/plans/ticks     ticks{date → meals[] · exercises[] · workoutCleared}

dishes/{dishId}          the shared dish catalogue                       (read-only)
```

**On the device** (`src/data/local-data.ts` — one place, so a wipe really wipes):

```
noeur.plan.v1 · noeur.plan.ticks.v1 · noeur.plan.owner.v1 · noeur.sleep.v1
noeur.chat.v1.<uid> · noeur.onboarding.draft.v1 · noeur.plan.nudge.v1
```

The plan, its ticks and the sleep log live in the account; the device keeps a copy
so the app paints at once and still works offline. The chat stays on the device —
it writes on every streamed token — under a key per account, so a shared phone
never shows one person's words to the next.

---

## Data and Credits

**<img src="images/icons/database.svg" width="20" height="20" valign="middle"/> &nbsp; Data and Credits**<br/>

The numbers in the app are somebody else's careful work. Here is whose, and
where it came from.

### The Indian Nutrient Databank (INDB) — the 730 dishes

> Shukla et al., 2024, *Current Developments in Nutrition* (CC BY 4.0).
> Data files: **[github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-](https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-)**

INDB holds nutrient values for 1,014 recipes commonly eaten in India, per 100 g
of the prepared recipe and per serving. The databank is itself assembled from:

| Source | What it contributes |
| --- | --- |
| [ICMR–NIN Indian Food Composition Tables 2017](https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-) — Longvah et al. | Indian foods and recipes, per 100 g (requested from the institute) |
| ICMR–NIN *Nutritive Value of Indian Foods* (2004) — Gopalan et al. | The earlier Indian composition tables |
| [McCance and Widdowson's Composition of Foods Integrated Dataset (2021)](https://www.gov.uk/government/publications/composition-of-foods-integrated-dataset-cofid) — UK | 144 ingredients the Indian tables do not cover |
| [USDA FoodData Central](https://fdc.nal.usda.gov/) — US | 54 more ingredients |
| [USDA Nutrient Retention Factors, Release 6 (2007)](https://agdatacommons.nal.usda.gov/articles/dataset/USDA_Table_of_Nutrient_Retention_Factors_Release_6_2007_/24660888) | What cooking keeps of a nutrient |
| *The Art & Science of Cooking*, 5th ed. (2007) and *Basic Food Preparation*, 4th ed. (2011) | 868 of the recipes themselves, plus 148 from open sources |

**What we did with it:** took the values as published, derived the serving
grams from INDB's own per-serving figures, and dropped every row that failed a
sanity check — energy against the macros, an implausible density, an implausible
serving weight. That leaves the **730 dishes in `src/data/indian-foods.data.ts`**.
Nothing is estimated where the databank knows.

### Open Food Facts — packaged products and barcodes

> **[world.openfoodfacts.org](https://world.openfoodfacts.org)** · data under the
> [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/),
> product images CC BY-SA

Queried live, and only for what the Indian databank does not cover: packaged
products, and the barcode scanner. The app asks the public API directly, so no key
is needed and nothing is mirrored.

Two services, and they fail apart:

| Service | Used for |
| --- | --- |
| `search.openfoodfacts.org/search` | text search for packaged products |
| `world.openfoodfacts.org/api/v2/product/…` | a barcode, and the product photos |

The search index carries no pictures, so each row fetches its photo from the product
document — *after* the list is already on screen, so a slow photo service never holds
the list up. A product with no photo keeps the food emoji, and image URLs are cached
by barcode so a repeat search does not ask again.

When one of these services returns a 5xx, the app says so plainly — *"the online
food directory is having a moment"* — because the failure is theirs and not the app's.
The 730 dishes on the device are unaffected by it.

### The formulas behind the targets

| What | Where it comes from |
| --- | --- |
| Resting energy | Mifflin & St Jeor, *Am J Clin Nutr* 1990 — [10.1093/ajcn/51.2.241](https://doi.org/10.1093/ajcn/51.2.241) |
| Protein ~1.6 g/kg and the point of diminishing returns | Morton et al., *BJSM* 2018 — [10.1136/bjsports-2017-097608](https://doi.org/10.1136/bjsports-2017-097608) |
| Protein in a deficit (2.0–2.4 g/kg to hold lean mass) | Helms et al., *JISSN* 2014 — [10.1186/1550-2783-11-20](https://doi.org/10.1186/1550-2783-11-20) |
| The 130 g of carbohydrate the brain runs on | Dietary Reference Intakes for Carbohydrate, Institute of Medicine (2005) |
| Activity factors and the 25% deficit ceiling | Standard practice in sports nutrition; stated in the app, not hidden |

### Type and icons

| Asset | Licence |
| --- | --- |
| [Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif) | SIL Open Font License 1.1 |
| [Inter](https://fonts.google.com/specimen/Inter) | SIL Open Font License 1.1 |
| [Outfit](https://fonts.google.com/specimen/Outfit) | SIL Open Font License 1.1 |
| [Pacifico](https://fonts.google.com/specimen/Pacifico) | SIL Open Font License 1.1 |
| [Lucide](https://lucide.dev) icons | ISC |
| The Noeur mark, the tab bar art, the illustrations | Ours — the mark's geometry is the shipped icon's |

All four fonts are served through `@expo-google-fonts`, so the app carries the
files itself and renders identically offline.

---

## API Reference

**<img src="images/icons/api.svg" width="20" height="20" valign="middle"/> &nbsp; API Reference**<br/>

The app talks to two backends. Both are optional at runtime: without the proxy
the assistant falls back to the on-device parser, and without Firebase the app
runs in demo mode.

**Cloudflare Worker** — `worker/src/index.ts`. Every route is `POST`, needs
`Authorization: Bearer <Firebase ID token>`, and rejects bodies over the cap.

<details>
<summary><code>POST /v1/assistant</code> — one answer, JSON</summary>

The request carries the conversation, the day's real logs and the current plan;
the reply is text plus, at most, one proposed action.

```json
{ "reply": "You are at 19 g of the 99 g you are aiming for.",
  "items": [{ "name": "2 rotis and dal", "unit": "plate", "qty": 1,
              "confidence": 0.9, "est_kcal": 420 }],
  "notes": "" }
```

</details>

<details>
<summary><code>POST /v1/assistant/stream</code> — the same, streamed</summary>

Server-sent events, so the answer arrives token by token in the chat.

</details>

<details>
<summary><code>POST /v2/assistant</code> — tool-schema answer</summary>

Same request as v1. The model gets JSON-schema tools (`worker/src/tools.ts`)
and returns text plus tool calls; the Worker shapes them into the same
`reply`/`items`/`actions` object. A model that refuses tools falls back to the
v1 JSON prompt, and `ASSISTANT_TOOLS="off"` is the kill switch.

</details>

<details>
<summary><code>POST /v2/assistant/stream</code> — the same, streamed</summary>

Text arrives as plain `{"t":"..."}` chunks; the final `{"done":true}` frame
carries the shaped `reply`, `items` and `actions`. The app prefers this route
and falls back to v1 when an older Worker answers 404.

</details>

<details>
<summary><code>POST /v1/voice/transcribe</code> — speech to text</summary>

Returns `{ "text": "..." }` for a spoken food log.

</details>

<details>
<summary><code>POST /v1/label</code> — read a nutrition label</summary>

Takes `{ "image": "<base64 JPEG>" }` and returns the per-100 g values printed
on the label: `{ "product": { "title", "brand", "serving", "kcal100g",
"protein100g", "carbs100g", "fat100g" } }`. A photo that is not a readable
nutrition label is refused with `422`.

</details>

**Open Food Facts** — public, keyless, read-only. The app calls it straight from
the device; none of it is proxied.

<details>
<summary><code>GET search.openfoodfacts.org/search</code> — text search</summary>

`?q=<term>&page_size=40&fields=code,product_name,brands,nutriments` — the
packaged-product hits. The index carries no images, so the rows take theirs from
the product document.
</details>

<details>
<summary><code>GET world.openfoodfacts.org/api/v2/product/{code}</code> — one product</summary>

A barcode lookup, and the photo for a search result. Fields: `product_name`,
`brands`, `nutriments`, `image_url`, `image_front_url`, `serving_size`.
</details>

---

## Getting Started

**<img src="images/icons/start.svg" width="20" height="20" valign="middle"/> &nbsp; Getting Started**<br/>

**Prerequisites** — Node 22, npm, the Expo CLI, and for a device build either
Android Studio / Xcode or an Expo account for EAS. Expo Go will not run this
app: React Native Firebase, the camera and the image picker are native code.

```bash
# 1 · install
npm install

# 2 · configure (copy the template and fill it in)
cp .env.example .env
```

```env
# .env — leave empty to run the app with no AI features
EXPO_PUBLIC_PROXY_URL=https://your-worker.workers.dev
```

```bash
# 3 · run
npx expo start --dev-client     # then press "a" for Android, "i" for iOS
npx expo run:android             # or build and install the dev client directly
```

**A development build is required** — `expo-dev-client` is a dev dependency, so
the launcher and the dev menu exist in development builds and are not compiled
into a production APK. After adding a native module, rebuild:

```bash
npx expo prebuild --clean && npx expo run:android
```

**The backends, if you want them:**

```bash
cd worker && npm install && npx wrangler secret put GROQ_API_KEY && npx wrangler deploy
```

**A note on the lockfile:** EAS builds with npm 10, so the lockfile is
normalised after every install with `npm run regen-lock`.

---

## Testing

**<img src="images/icons/check.svg" width="20" height="20" valign="middle"/> &nbsp; Testing**<br/>

Twenty-seven suites run on plain `node:assert` through `tsx` — no test framework to
carry, and every one of them is a pure module: the plan parser, the portion
maths, the nutrition estimator, the target formula, the meal windows, the
workout items, the copy-day sheet, the AI contract and the Worker itself.

```bash
npm test                # 27 suites
npx tsc --noEmit        # typecheck, strict
npx expo lint           # eslint, including the React Compiler rules
npx expo-doctor         # 21 dependency and config checks
```

The rules the linter enforces are the ones the code is written against: no
state writes in effects, no `Date.now()` or `Math.random()` in render, no refs
read during render, and no components defined inside components.

---

## Deployment

**<img src="images/icons/structure.svg" width="20" height="20" valign="middle"/> &nbsp; Deployment**<br/>

**EAS profiles** (`eas.json`)

| Profile | What it is |
| --- | --- |
| `development` | A development build with the dev client and the launcher. |
| `development-simulator` | The same, for the iOS simulator. |
| `preview` | An internal distribution build. |
| `production` | The release build. `NODE_ENV=production` means a production install skips the dev dependencies, so the dev client is not compiled into the APK. |

```bash
npx eas-cli build --platform android --profile production
```

**The release pipeline** (`.github/workflows/release.yml`)

```
tag v1.2.3
  → EAS builds the production APK
  → SHA-256 and size measured (scripts/verify-release.mjs)
  → the APK is published as a release asset in the binaries-only repo
  → web/src/content/latest.json is written and committed
  → the site is rebuilt and deployed to Cloudflare Pages
  → /downloads/ redirects to the GitHub asset
```

The changelog entry in `web/src/content/releases.ts` is written before the tag;
the verify step refuses to build if it does not match, and the release notes on
GitHub come from that same entry.

**Everything else**

```bash
firebase deploy --only firestore:rules              # the rules
cd web && npm run build                             # the site
```

---

## Security

**<img src="images/icons/security.svg" width="20" height="20" valign="middle"/> &nbsp; Security**<br/>

- **Access is per account.** Every rule under `users/{uid}` checks the caller's
  uid; the shared dish catalogue is readable when signed in and never writable.
- **The AI key never reaches the app.** The Worker verifies the Firebase ID
  token — RS256 signature against Google's keys, plus `aud`, `iss` and `exp` —
  before it calls Groq, and caps the body size and the reply shape.
- **Day totals are derived on the device.** Nothing writes an aggregate; Home
  and Analyze sum the source logs.
- **Meal logs keep their provenance.** A correction may change title, macros,
  slot or date; the rules reject any other field.
- **Deleting the account really deletes it.** The client re-confirms who you are,
  erases every collection under the account while it still can, deletes the
  account, and then clears the device's own copy — the plan, its ticks, the sleep
  log and the chat.
- **Chats are temporary.** A thread lives 24 hours and stores text only —
  photos are sent to the model and never written down.
- **Notifications ask late.** The permission is requested the first time a
  reminder is actually scheduled.

---

## Notes and Limits

- **Android first.** iOS is not signed for yet; the code is platform-neutral
  but the release path is Android's.
- **Estimates, not medical advice.** The targets follow published formulas for
  healthy adults, and the app says so under the numbers.
- **The plan is yours.** Noeur parses and tracks a plan you bring; it does not
  generate one.
- **The free tier is the plan.** Firebase Spark, the Cloudflare free plan and
  the Groq free tier. There are no paid services and no usage caps in the app.
- **Not verified on hardware yet:** photo estimation accuracy, the barcode
  lookup against Open Food Facts, the voice path, and the notification
  behaviour on every OEM skin.
- **Open Food Facts is a third party.** Its search service and its product
  service are separate and they fail apart — a 5xx from one leaves the other
  working, and leaves the 730 dishes on the device untouched. The app names the
  service in the message rather than saying "the directory is busy", because
  that failure is theirs and not the app's.

---

<div align="center">
  <sub>Indian food, counted honestly.</sub>
</div>
