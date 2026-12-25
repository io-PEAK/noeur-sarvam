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
| Sarvam 105B | `sarvam-105b` via `/v2/chat/completions` | Worker text lane, ahead of Groq/Workers AI (photos stay on vision) |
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
├── worker/                ← Cloudflare Worker: the AI proxy (Groq + Workers AI)
├── web/                   ← the marketing site (Astro) and the /download gateway
├── scripts/               ← release tooling and the test suites
├── assets/                ← icons, illustrations, tab bar art
├── firestore.rules        ← per-collection access rules
└── app.json  eas.json     ← Expo config and the EAS build profiles
```

---

