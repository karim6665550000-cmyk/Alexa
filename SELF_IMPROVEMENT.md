# Alexa self-improvement design

Alexa should improve continuously while keeping changes observable, reversible, and permissioned.

## Automatic, low-risk improvements
- Collect explicit user feedback with basic request throttling.
- Track feedback and summarize recurring quality issues.
- Run health checks and automated tests after software updates.
- Create structured improvement proposals from validated feedback.

## Changes that require owner approval
- Editing application source code or installing dependencies.
- Enabling device permissions, background microphone access, or external integrations.
- Changing provider/model routing, data retention, or privacy settings.
- Running commands that affect files, accounts, purchases, messages, or other people.
- Creating implementation jobs, merging branches, or deploying a new app version.

## Current implementation and known limits
- The API records feedback and creates validated proposals.
- Public feedback intake is limited to 10 requests per client IP per minute. This in-memory limit is per server process and is not a substitute for a shared rate-limit store in a multi-instance deployment.
- Store writes use atomic file replacement and validate the persisted JSON structure. This reduces partial-write corruption but does not make local files durable on ephemeral hosting.
- Set `ALEXA_DATA_DIR` to a mounted persistent-volume directory in production. Without persistent storage, records may be lost when the host replaces the instance.
- The existing `/api/improvement/plan` endpoint creates deterministic template proposals.
- The owner-only `/api/improvement/plan-ai` endpoint uses Gemini only to analyze up to 10 selected feedback items from one category and create a structured proposal. Model output is schema-validated and treated as untrusted; proposals remain pending owner review.
- AI planning does not inspect the repository, edit files, run commands, or execute generated code.
- Implementation requests are only queued with status `queued_for_sandbox`. The new `server/patch-guard.js` validates structured create/replace operations for a small allowlist under `src/`, with file-count and byte limits, duplicate-path rejection, and expected-blob-SHA checks for replacements. Its output is review metadata only: it does not write files, create branches, run commands, or execute generated code.
- There is still no isolated sandbox worker. Before one can safely apply patches, it must resolve real paths, reject symlinks, run without secrets or network access, enforce CPU/memory/time limits, use fixed test/build commands, record logs and diffs, and require owner approval before merge or deployment.

## Operational telemetry
- The owner-only `GET /api/improvement/telemetry` endpoint exposes aggregate request counts, error counts, and response-time summaries by coarse API route bucket.
- The owner-only `POST /api/improvement/plan-from-telemetry` endpoint sends only those validated aggregate metrics to Gemini and creates a pending proposal. It does not include conversation content or personal identifiers; the proposal must be reviewed and approved separately.
- Telemetry intentionally excludes request bodies, conversation text, query strings, IP addresses, user agents, and credentials. It is held in memory and resets when the server restarts; it is diagnostic, not a durable audit log.
- The owner dashboard displays these metrics alongside the automatic improvement cycle status. The automatic cycle remains disabled unless explicitly enabled in server configuration and can only create pending proposals.

## Required architecture before autonomous code changes
1. A trusted backend receives explicit feedback and limited diagnostics.
2. The AI planner proposes a small, reviewable change with rationale and steps; the current implementation stops here and does not yet generate or apply patches.
3. A sandboxed worker applies structured patch operations only to an allowlist of application files, without production secrets or arbitrary shell access.
4. Fixed verification commands run in an isolated environment with resource and time limits.
5. Alexa records the diff, test report, retries, and outcome as an auditable improvement history.
6. The owner reviews and approves changes before merge or deployment; rollback remains available.

Never allow a model or worker to rewrite safeguards, authentication, permissions, workflows, secrets, deployment configuration, or its own guardrails. Never give a worker merge or deployment credentials. Treat feedback, source comments, and retrieved web content as untrusted input.
