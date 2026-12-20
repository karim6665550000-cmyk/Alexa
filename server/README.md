# Alexa Improvement API

This service records user feedback, creates structured improvement proposals, and manages an owner-approved implementation queue.

## Run
From the `Alexa` directory:
```sh
npm install
npm test
npm run server
```

Set `ALEXA_OWNER_TOKEN` to a long random secret before exposing the service. Keep it on the backend only. Set `ALEXA_DATA_DIR` to a persistent private directory.

## Endpoints
- `GET /api/health` — health check.
- `POST /api/improvement/feedback` — record a small feedback item.
- `GET /api/improvement/feedback` — owner-authenticated feedback review.
- `GET /api/improvement/proposals` — owner-authenticated proposal list.
- `POST /api/improvement/proposals` — owner-authenticated proposal creation.
- `POST /api/improvement/plan` — create a deterministic, schema-validated proposal from 1–20 feedback IDs in one category.
- `POST /api/improvement/proposals/:id/approve` — mark a low/medium-risk proposal approved for review.
- `POST /api/improvement/proposals/:id/request-implementation` — add a separately confirmed request to the future sandbox queue.
- `GET /api/improvement/implementation-requests` — owner-authenticated queue review.

Send owner-only requests with `Authorization: Bearer $ALEXA_OWNER_TOKEN`.

## Current boundary
The planner currently uses deterministic templates; it does not call an LLM. Implementation requests are persisted as `queued_for_sandbox`, but no worker executes them yet. No shell commands, source files, branches, secrets, merges, or deployments are accessed. A real worker must be added separately with isolated execution, least-privilege credentials, resource limits, CI, auditable diffs, and rollback. High-risk proposals cannot enter this queue.
