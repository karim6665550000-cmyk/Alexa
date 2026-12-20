# Deploy the Alexa API

The Render Blueprint in this directory is configured to create the Express API from this folder.

## Deploy

1. Open the repository in Render and choose **New > Blueprint**.
2. Connect `karim6665550000-cmyk/ALALAMY-TRANSFER-PRO`.
3. Select branch `feature/alexa-ai-assistant` and confirm the Blueprint at `Alexa/render.yaml`.
4. Deploy the service. Render generates `ALEXA_OWNER_TOKEN`; keep it private.
5. In the service Environment settings, add at least one provider key:
   - `OPENAI_API_KEY`
   - `ANTHROPIC_API_KEY`
   - `GEMINI_API_KEY`
   Add `TAVILY_API_KEY` to enable web search.
6. If you host the web app on a custom domain, set `ALEXA_ALLOWED_ORIGINS` in Render to the exact origin(s), comma-separated (for example `https://alexa.example.com`). Do not include a path or trailing slash. Android/iOS Capacitor origins are allowed by default.
7. Wait for the deploy to finish, then open `https://YOUR-SERVICE.onrender.com/api/health`.
   A working API returns JSON containing `"status":"ok"`.
8. In the Alexa app, paste only the service origin, for example
   `https://YOUR-SERVICE.onrender.com`, into **رابط خادم ألكسا API**.

## Important

- API keys belong in Render environment variables only. Never put them in the app, GitHub source, or screenshots.
- The current Blueprint uses Render's free web-service plan. Free instances can sleep when idle and their local filesystem is ephemeral; improvement feedback/proposals stored locally may be lost after a restart or redeploy. Use a persistent database/disk before relying on saved improvement history.
- The server does not yet execute code changes. Self-improvement requests are queued for a future isolated worker and require owner approval.
- A successful health check confirms the API is online, not that an AI provider is configured. Check `/api/providers` for provider and search readiness.
