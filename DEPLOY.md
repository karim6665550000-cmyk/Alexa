# Deploy the Alexa API

This repository contains both the React/Vite client and the Express API. The API is described by the Render Blueprint in `render.yaml`.

## Deploy the backend

1. In Render, choose **New > Blueprint** and connect `karim6665550000-cmyk/Alexa`.
2. Select the `main` branch and confirm the Blueprint from `render.yaml`.
3. Deploy the `alexa-assistant` web service.
4. In the service Environment settings, set `GEMINI_API_KEY` to a Gemini API key. Keep it on the server only.
5. Optionally set `TAVILY_API_KEY` for web search.
6. Render generates `ALEXA_OWNER_TOKEN`. Keep it private; enter it only in the owner section inside Alexa.
7. Wait for deployment, then open `https://YOUR-SERVICE.onrender.com/api/health`. A healthy API returns JSON with `"status":"ok"`.
8. Open `https://YOUR-SERVICE.onrender.com/api/providers` and confirm Gemini is configured.

## Connect the app

- In Alexa settings, enter only the deployed API origin, such as `https://YOUR-SERVICE.onrender.com`. Do not add `/api` or a page path.
- For GitHub Actions APK builds, optionally add a repository **Actions variable** named `ALEXA_API_BASE_URL` with the same service origin. This is a public API address, not a secret. If it is not configured, the app asks the user to enter the API URL in settings.
- Do not use the old `alalamy-transfer-pro-production.up.railway.app` address: it belongs to the earlier transfer project and is not a verified Alexa API deployment.
- If using a custom web domain, set `ALEXA_ALLOWED_ORIGINS` on the API to the exact comma-separated origins. Do not include URL paths or trailing slashes. Capacitor local origins are already allowed.

## Environment variables

Required:
- `GEMINI_API_KEY` — powers typed chat and issues short-lived Gemini Live session credentials.
- `ALEXA_OWNER_TOKEN` — protects owner-only improvement management.

Optional:
- `GEMINI_MODEL` — typed-chat model; the server has a default.
- `TAVILY_API_KEY` — enables web search.
- `ALEXA_ALLOWED_ORIGINS` — additional exact browser origins.
- `ALEXA_DATA_DIR` — private persistent data directory, if the hosting plan supports a persistent disk.
- `ALEXA_GITHUB_READ_TOKEN` — narrowly scoped Contents: read token for source inspection.
- `ALEXA_GITHUB_TOKEN` — separate narrowly scoped Actions: write token for dispatching an approved patch to the isolated worker.
- `ALEXA_GITHUB_REPOSITORY`, `ALEXA_GITHUB_WORKFLOW_REF`, `ALEXA_GITHUB_BASE_REF` — worker repository and refs; the Blueprint defaults to this Alexa repository and `main`.
- `ALEXA_AUTO_IMPROVEMENT_ENABLED` and `ALEXA_AUTO_IMPROVEMENT_INTERVAL_HOURS` — opt-in scheduled review controls.

Never place provider keys or owner/GitHub tokens in Vite variables, client code, GitHub repository files, or screenshots.

## Self-improvement safety and persistence

The periodic review groups new feedback and creates a pending proposal only. It does not approve proposals, write to the main branch, merge, or deploy. The owner flow remains: review proposal → approve → request implementation → generate patch → inspect the patch → explicitly dispatch it to the isolated GitHub Actions runner. The runner uploads a review artifact and does not commit, merge, or deploy.

The default Render free service may sleep when idle and does not provide durable local storage. Improvement feedback and proposals can be lost on restart or redeploy unless a supported persistent disk or external database is configured. The scheduler is intended for a single API replica until shared locking is implemented.

## Android microphone permissions

The primary `Alexa Android APK` workflow now adds and verifies `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` before building. The permission declarations do not guarantee that the operating system or WebView will grant microphone access; the user must still allow the permission on the device.

## Known platform boundaries

- Live voice runs while Alexa is open and the user starts a session.
- The current PWA/WebView does not implement always-on background wake-word listening.
- Background wake phrase detection requires a native Android foreground service and on-device wake-word engine, with explicit permission and a persistent notification. It is not enabled by this deployment.
- Phone actions are limited to supported, user-confirmed intents. The app does not bypass the lock screen, retrieve device passwords, or silently operate private apps.
