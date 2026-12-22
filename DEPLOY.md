# Deploy the Alexa API

## Current live backend

Alexa's existing API is hosted on Railway in the `ALALAMY-TRANSFER-PRO` project, service `ALALAMY-TRANSFER-PRO`, with the service root directory set to `/Alexa`.

- API origin: `https://alalamy-transfer-pro-production.up.railway.app`
- Health route: `/api/health`
- Provider status route: `/api/providers`
- Start command: `npm run server`

The Railway production environment was checked on 2026-12-21: the service was online, its latest deployment was successful, one replica was running, and there were no active warnings or failures. The deployed `server/index.js` and `server/providers.js` match the files in this repository byte-for-byte at the time of review.

The service name still contains `ALALAMY-TRANSFER-PRO` because it lives in the earlier project. Its configured source root is `/Alexa`, and it is the current Alexa API endpoint — do not treat the service name alone as evidence that it is the old transfer API.

## App connection

The app and primary Android APK workflow use the verified API origin above by default. In Alexa settings, the API URL can be changed if the backend is moved. Enter only the service origin, not an `/api` path.

## Required server configuration

- `GEMINI_API_KEY` — required for typed chat and Gemini Live session credentials. Keep it on the server.
- `ALEXA_OWNER_TOKEN` — required for owner-only improvement management endpoints. It must be set privately on the server and entered in the app's owner panel; never put it in frontend code or GitHub.
- `TAVILY_API_KEY` — optional; enables web search.
- `ALEXA_ALLOWED_ORIGINS` — optional exact comma-separated browser origins for custom web domains.
- `ALEXA_DATA_DIR` — location for improvement records. A persistent disk or database is needed to preserve these records across restarts.

The checked Railway service has no attached persistent volume. Improvement feedback and proposals stored on its local filesystem may therefore be lost after a restart or redeploy. The service's current variable-name inventory also did not include `ALEXA_OWNER_TOKEN`; set it privately before expecting the owner-only self-improvement dashboard to work.

## Self-improvement safeguards

Periodic review is disabled unless `ALEXA_AUTO_IMPROVEMENT_ENABLED=true` is explicitly set on the server. When enabled, it creates pending proposals only. It does not approve proposals, write to the main branch, merge, or deploy. The owner flow remains: review proposal → approve proposal → request implementation → generate patch → inspect the patch → explicitly dispatch it to the isolated GitHub Actions runner. The runner uploads a review artifact and does not commit, merge, or deploy.

The Railway environment currently has a staged configuration patch for the GitHub worker repository/ref variables. It is not live until the staged changes are committed and deployed. Do not assume the worker dispatch is configured until the live environment reflects those variables.

## Android microphone permissions

The primary `Alexa Android APK` workflow adds and verifies `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` before building. These manifest declarations do not automatically grant microphone access: the user must still allow the permission on the device. The WebView must also successfully grant the browser media request.

## Platform boundaries

- Live voice runs while Alexa is open and the user starts a session.
- The current PWA/WebView does not implement always-on background wake-word listening.
- Background wake phrase detection requires a native Android foreground service and an on-device wake-word engine, with explicit permission and a persistent notification. It is not enabled by this deployment.
- Phone actions are limited to supported, user-confirmed intents. The app does not bypass the lock screen, retrieve device passwords, or silently operate private apps.

## Alternative deployment

This repository also includes a Render Blueprint in `render.yaml` for a separate deployment. If you create a second backend, update the app's API origin to that service and configure its Gemini and owner variables before switching users to it.
