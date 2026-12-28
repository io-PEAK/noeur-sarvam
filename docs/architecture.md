# Noeur — Architecture, Data Model & Credits

Detailed reference moved out of the main [README.md](../README.md) to keep the hackathon overview focused.

## Directory Tree

```text
.
├── src/                      # Expo Router app (TypeScript, strict)
│   ├── app/                  # Routes: Home, Analyze, Food, Plans, Settings
│   ├── onboarding/           # 9-question flow + "Setting up" screen
│   ├── auth/                 # Get started, sign up, log in (Google + email)
│   ├── components/           # Sheets, chat modal, charts, rings, brand mark
│   │   ├── ui/               # Overlay host, sheet, rings, bars, cards
│   │   ├── chat-modal.tsx    # Assistant panel (voice, label scan, PDF import)
│   │   ├── app-tabs.tsx      # Tab bar
│   │   ├── brand-mark.tsx    # Brand loop mark
│   │   └── plan-paste.tsx    # Paste week popup & parser UI
│   ├── data/                 # Contexts & offline data
│   │   ├── plan-context.tsx      # Weekly plan & ticks, per account
│   │   ├── nutrition-context.tsx # Meals, water, weights
│   │   ├── sleep-context.tsx     # Nights slept
│   │   ├── chat-store.ts         # 24-hour thread memory
│   │   ├── indian-foods.data.ts  # 730 INDB rows
│   │   └── local-data.ts         # All AsyncStorage keys in one place
│   ├── lib/                  # Pure modules
│   │   ├── targets.ts            # Mifflin-St Jeor calories & macro targets
│   │   ├── plan-parser.ts        # Pasted week → structured plan
│   │   ├── nutrition-estimator.ts# Free-text meal → kcal & macros
│   │   ├── portion.ts            # katori, roti, glass → grams
│   │   ├── voice-languages.ts    # 10 Indian languages (+ en/Hinglish)
│   │   ├── reminders.ts          # Per-meal notifications
│   │   └── ai.ts                 # Worker client + local fallback
│   ├── theme/ constants/     # Design tokens & theme provider
│   └── hooks/                # Keyboard height, colour scheme, display name
├── sarvam-models.ts          # Shared Sarvam API base URL & model IDs
├── worker/                   # Cloudflare Worker AI proxy
│   └── src/
│       ├── index.ts          # Auth verification, routing, fallbacks, domain guard
│       ├── sarvam.ts         # Sarvam API wrappers (Saaras, Dictate, Bulbul, Mayura, 105B, Prism, Document AI, Cowork, Voice Agents)
│       ├── editor-bridge.ts  # Session-scoped Durable Object bridge for Voice Agent editor tools
│       └── tools.ts          # JSON-schema tool definitions for /v2/assistant
├── web/                      # Marketing site assets & Play Store screenshots
├── scripts/tests/            # 42 node:assert test suites (run via `npm test`)
├── firestore.rules           # Owner-scoped security rules
└── app.json  eas.json        # Expo config & EAS build profiles
```

## Firestore Data Model

Every rule under `users/{uid}` checks the caller's UID (`firestore.rules`). The app never writes precomputed aggregates — day totals are derived on the device from source entries.

```text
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

dishes/{dishId}          shared dish catalogue                         (read-only)
```

### On-Device Keys (`src/data/local-data.ts`)

```text
noeur.plan.v1 · noeur.plan.ticks.v1 · noeur.plan.owner.v1 · noeur.sleep.v1
noeur.chat.v1.<uid> · noeur.onboarding.draft.v1 · noeur.plan.nudge.v1
noeur.voice-language
```

The plan, ticks, and sleep log mirror to Firestore when signed in so the app renders immediately offline. Chat threads stay on-device only, keyed per account, and expire after 24 hours. Photos sent to the assistant are never persisted in chat storage.

## Voice Architecture

- **Saaras** is the primary speech-to-text provider for AI chat (voice notes and the blue chat orb).
- **Dictate** powers compact mics in editing/search fields (plan-editor meal and exercise search, Food search) and returns clean, editable text; Saaras is its fallback.
- **Voice Agents (Samvaad)** runs in two modes on one agent: read-only "Talk live" in chat, and the floating orb in the diet/workout plan editors. Editor sessions are bound to the user, editor mode and draft instance through a Durable Object bridge (`worker/src/editor-bridge.ts`); the agent calls 26 API tools, the app validates and applies them to the same draft the manual editor uses, and returns real results. See [voice-editor.md](voice-editor.md).
- **Bulbul**, **Content Studio** and **Prism** keep their existing roles (spoken replies/narration, guided audio, chat clarification triage).

## Security Model

- **Per-account Firestore access**: every path under `users/{uid}` enforces `request.auth.uid == uid`; `dishes/` is read-only.
- **No AI keys in the mobile bundle**: `SARVAM_API_KEY`, `GROQ_API_KEY`, `SARVAM_VOICE_AGENT_API_KEY` and `VA_EDITOR_SECRET` live exclusively as Cloudflare Worker secrets.
- **Server-side auth**: the Worker verifies Firebase ID tokens (RS256 signature against Google keys, `aud`, `iss`, `exp`) before forwarding to any AI model or bridge route.
- **Untrusted model output**: chat actions are shaped by an allowlist with clamped ranges and require Apply; editor actions pass a strict schema, per-mode allowlist, session binding, rate limits, replay protection and app-controlled confirmation for destructive bulk actions (see [voice-editor.md](voice-editor.md) §4). A deterministic domain guard refuses clearly off-domain chat requests before any model call.
- **Provenance-safe edits**: meal log corrections may modify title, macros, slot, and date; other fields are rejected by Firestore rules.
- **Clean account deletion**: re-authenticates, deletes all subcollections under `users/{uid}`, deletes the Auth user, and wipes AsyncStorage.
- **Late permission prompts**: notification permission is requested only when a user enables a reminder.

## Data Sources & Credits

### Indian Nutrient Databank (INDB) — 730 Dishes

> Shukla et al., 2024, *Current Developments in Nutrition* (CC BY 4.0).  
> [github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-](https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-)

INDB aggregates ICMR–NIN IFCT 2017, Gopalan et al. (2004), UK CoFID (2021), USDA FoodData Central, and USDA Nutrient Retention Factors Release 6 (2007). We derived serving weights from INDB's own per-serving values and filtered out rows failing energy/macro or density sanity checks, leaving **730 dishes** in `src/data/indian-foods.data.ts`.

### Open Food Facts — Packaged Products & Barcodes

> [world.openfoodfacts.org](https://world.openfoodfacts.org) · ODbL data · CC BY-SA images

Queried live from the device without proxying. Text search (`search.openfoodfacts.org/search`) and product/barcode lookup (`world.openfoodfacts.org/api/v2/product/{code}`) fail independently; a 5xx from either leaves the 730 on-device dishes unaffected.

### Target Formulas

| Calculation | Source |
| --- | --- |
| Resting energy | Mifflin & St Jeor, *Am J Clin Nutr* 1990 — [10.1093/ajcn/51.2.241](https://doi.org/10.1093/ajcn/51.2.241) |
| Protein (~1.6 g/kg baseline) | Morton et al., *BJSM* 2018 — [10.1136/bjsports-2017-097608](https://doi.org/10.1136/bjsports-2017-097608) |
| Protein in a deficit (2.0–2.4 g/kg) | Helms et al., *JISSN* 2014 — [10.1186/1550-2783-11-20](https://doi.org/10.1186/1550-2783-11-20) |
| Minimum carbohydrate (130 g/day) | DRI for Carbohydrate, Institute of Medicine (2005) |

### Typography & Icons

- Fonts (bundled offline via `@expo-google-fonts`): Instrument Serif, Inter, Outfit, Pacifico, Bricolage Grotesque, Schibsted Grotesk.
- Icons: [Lucide](https://lucide.dev) (ISC) + custom Noeur SVG icons.
