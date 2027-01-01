# LegalLens 2.0 — Deployment & Operations Guide

## 1. Architecture & Single-Instance Constraints
- **Frontend:** React + TypeScript + Vite (`frontend/`, static bundle served via Vercel/Nginx/Node).
- **Backend:** Express ESM API (`backend/server.js`, Node.js 20+).
- **In-memory state limitation:** Document sessions, collections, and collaborative review workspaces are stored in Node process memory (`Map`). **Deploy as a single backend replica** until ephemeral stores are moved to Redis/MongoDB with TTL indexes.
- **Zero-disk raw document policy:** Uploaded files are processed in memory and are not written to persistent disk storage.

## 2. Required Production Environment Variables
Never commit `.env` files. Provision via your platform's secret manager.

| Variable | Purpose | Requirement |
|---|---|---|
| `NODE_ENV` | Runtime mode | Must be `production` |
| `PORT` | HTTP listen port | Default `5000` |
| `FRONTEND_URL` | Strict CORS allowlist origin | Exact HTTPS origin |
| `MONGODB_URI` | MongoDB Atlas connection string | Isolated staging/prod database |
| `JWT_SECRET` | Auth JWT signing key | ≥24 chars (fails closed if missing) |
| `ACTION_TOKEN_SECRET` | Reminder action token signing key | ≥24 chars (fails closed if missing) |
| `RECEIPT_SIGNING_SECRET` | Forensic receipt signing key | ≥24 chars (fails closed if missing) |
| `GEMINI_API_KEY` | Google Gemini API key | Required for live AI features |
| `REQUIRE_VERIFIED_INVITE_EMAIL` | Force verified email on review invites | Recommended `true` in production |

## 3. Health & Readiness Probes
- **Liveness:** `GET /api/health` — returns `200` with uptime and `databaseConnected`.
- **Readiness:** `GET /api/ready` — returns `200` in production only when `databaseConnected === true` **and** all three signing secrets are configured (`≥24` chars); otherwise returns `503`.

## 4. Rollback Procedure
1. Retain the previous immutable frontend build and backend container/release tag.
2. Revert traffic to the prior release if `/api/ready` returns `503` or error rate exceeds threshold.
3. Because raw documents are never stored on disk, rollback does not corrupt raw uploaded documents; active in-memory sessions will expire/clear on backend restart (notify users before restarting).
