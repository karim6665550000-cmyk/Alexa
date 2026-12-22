# Alexa AI Assistant

A Gemini-powered Egyptian Arabic assistant with typed chat, live voice sessions, browser speech features where supported, optional Tavily web search, and an owner-approved self-improvement workflow.

## Run locally
1. From the repository root, install dependencies: `npm install`.
2. Configure backend environment variables from `.env.example`. Never put secrets in Vite variables or frontend code.
3. Start the API: `npm run server`.
4. In another terminal, start the web UI: `npm run dev`.

## Install as an app
- The production web build is a Progressive Web App (PWA). On supported desktop and mobile browsers, use the browser's Install App / Add to Home Screen option.
- The PWA caches only the application shell for navigation fallback. API calls, provider responses, and conversations are never cached.
- Native iOS project: install dependencies, run `npx cap add ios` once, then `npm run ios:sync`. Open `ios/App/App.xcworkspace` in Xcode on macOS to configure signing and create a device build.
- Android project: run `npx cap add android` once, then `npm run android:sync`.

## Backend environment
- `GEMINI_API_KEY` and optional `GEMINI_MODEL` power typed and live voice conversations.
- `TAVILY_API_KEY` enables live web search.
- `ALEXA_OWNER_TOKEN` protects owner-only improvement endpoints.
- `ALEXA_GITHUB_READ_TOKEN` reads the source tree and selected files for AI patch generation. Grant Contents: read only.
- `ALEXA_GITHUB_TOKEN`, `ALEXA_GITHUB_REPOSITORY`, `ALEXA_GITHUB_WORKFLOW_REF`, and `ALEXA_GITHUB_BASE_REF` (set to `main` so generation and the isolated worker always use the current default-branch source) optionally connect owner-reviewed patches to the isolated GitHub Actions worker. Use a separate narrowly scoped token with Actions: write; never expose either token to the browser.
- `ALEXA_AUTO_IMPROVEMENT_ENABLED=false` disables scheduled reviews. The sample configuration enables review; `ALEXA_AUTO_IMPROVEMENT_INTERVAL_HOURS` defaults to 24 and is bounded to 6–168 hours. A cycle requires at least three new feedback items in one category and creates a pending proposal only. Check its owner-only status at `/api/improvement/automatic-cycle`.

At least one model provider key is required for real AI responses. Tavily is optional. Keep all keys on the backend. Use a persistent disk or external database for `ALEXA_DATA_DIR` so feedback and proposals survive restarts and deployments. The default Render free service does not provide durable local storage. The scheduled review is intended for one backend replica until a shared database lock is added.

## Capabilities and limitations
- Open-domain conversation through a configured AI provider.
- Egyptian Arabic browser speech recognition and speech synthesis where supported by the browser; the exact voice depends on installed platform voices.
- Optional web search; sources are shown under answers when search mode is enabled.
- Feedback collection, AI-generated improvement plans, opt-in periodic feedback review, owner approval, AI patch generation from a read-only source snapshot, and a source-only isolated patch worker. The generator selects up to two eligible files under `src`, verifies Git blob SHAs, and produces bounded replacement operations. The worker validates patches, rejects symlinks and stale file hashes, applies changes on an ephemeral runner, runs fixed tests/build checks, and uploads a review-only artifact.
- The optional automatic review runs on a single backend instance, groups only new feedback within one category, and creates a pending proposal after at least three reports. It does not approve proposals or generate/dispatch code. The owner flow remains: approve proposal → request implementation → generate AI patch → review patch → explicitly dispatch to the isolated worker. Generation never writes repository files; dispatch requires a separate owner-authenticated action.
- The workflow must exist on the configured workflow ref (normally the repository default branch). Candidate artifacts are not committed, merged, or deployed automatically.
- No unrestricted device control: Android/iOS native permissions and separate integrations are required for each device action.
- Sending messages, deleting files, purchases, publishing, and other consequential actions must require explicit confirmation.
- Wake-word and background microphone operation require native Android/iOS work and are not guaranteed in a browser.
- The desktop PWA is installable on supported browsers; a separately packaged Windows/macOS desktop app is not yet included.

## Phone controls
- On Android, Alexa can open the system dialer with a validated `tel:` URI and prepare a WhatsApp chat using the official `https://wa.me/` link. The user reviews and confirms the call in the dialer or taps Send in WhatsApp.
- The current release does not answer or reject calls, read private WhatsApp chats, send messages invisibly, or control arbitrary apps. Those actions require dedicated Android-native roles/APIs, user-granted permissions, and platform review; iOS does not expose general-purpose app control.
- App launching and sharing use Capacitor's supported plugins. Consequential actions remain user-confirmed.

## Tests
`npm test` and `npm run build`

## Android background assistant
See [ANDROID_BACKGROUND_ASSISTANT.md](./ANDROID_BACKGROUND_ASSISTANT.md) for the native Android service, local wake-word, permission, privacy, and release-test plan. Background wake-word listening is not implemented in the current web/PWA build; it requires a native foreground service and on-device wake-word engine.
