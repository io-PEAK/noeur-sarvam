# Noeur — Deployment & Release Pipeline

## EAS Build Profiles (`eas.json`)

| Profile | Purpose |
| --- | --- |
| `development` | Dev client build with launcher and dev menu. |
| `development-simulator` | Development build for the iOS simulator. |
| `preview` | Internal distribution Android APK (`com.noeur.app`). |
| `production` | Release build (`NODE_ENV=production`, dev dependencies omitted). |

Build a preview or production APK:

```bash
npx eas-cli build --platform android --profile preview
npx eas-cli build --platform android --profile production
```

## Cloudflare Worker (`worker/`)

Set secrets once per environment (never commit API keys or `.dev.vars`):

```bash
cd worker
npm install
npx wrangler secret put SARVAM_API_KEY
npx wrangler secret put GROQ_API_KEY
npx wrangler deploy
```

Configure the mobile app to point at your deployed Worker in `.env`:

```env
EXPO_PUBLIC_PROXY_URL=https://your-worker.workers.dev
```

## Firebase Rules

```bash
firebase deploy --only firestore:rules
```

## Marketing Site (`web/`)

```bash
cd web && npm run build
```

## Release Pipeline (`.github/workflows/release.yml`)

```text
tag vX.Y.Z
  → EAS builds production APK
  → SHA-256 and size verified (scripts/verify-release.mjs)
  → APK published as GitHub release asset
  → web/src/content/latest.json updated
  → site rebuilt and deployed to Cloudflare Pages
```

## Hackathon Release Asset

The current hackathon preview APK is published at:

- Release: `v1.0.0-hackathon` on `io-PEAK/noeur-sarvam`
- Asset: `noeur.apk` (Android preview build `v1.2.0`, build `4`, commit `f088eef6`)
- SHA-256: `dca8714aa802f790bf9489d3df020eba1082115fe24029591c2ff84e2f3f854b`
