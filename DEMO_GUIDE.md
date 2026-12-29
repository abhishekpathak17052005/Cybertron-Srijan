# LegalLens 2.0 — National Hackathon Demo Guide

> **Positioning:** *Don't just understand your contracts. Simulate their consequences before you sign.*

## Branch & Release Gate
- Branch: `feat/legallens-2.0`
- Automated Backend Suite: `cd backend && npm run test:all` (26 / 26 passing)
- Frontend TypeScript Check: `cd frontend && pnpm check` (0 errors)
- Frontend Production Build: `cd frontend && pnpm build` (1701 modules)
- CI Workflow: `.github/workflows/ci.yml`

## 7-Step Judge Demo Flow (3–4 minutes)

1. **Real Authentication & Isolation (`Auth.tsx`)**
   - Register an account (`POST /api/auth/register`, `scrypt` hashed password + revocable HS256 JWT).
   - Point out that workspace routes are protected and every session/document/task is strictly isolated by `ownerId`.

2. **Upload with Pre-LLM Privacy Controls (`App.tsx`)**
   - Upload a deliberately flawed rental agreement (with conflicting notice periods + PII).
   - Show the **Redact PII before AI scan** toggle (masks Aadhaar, PAN, Phone, Email, IFSC in RAM before Gemini sees text) and **magic-byte file validation**.

3. **Zero-Trust Security Shield & Integrity Receipt (`Home.tsx`)**
   - Show the **SHA-256 fingerprint**, **Prompt-Injection Guard** status, **PII Redaction Shield** count, and download the **HMAC-SHA256 Signed Integrity Receipt** JSON.

4. **Forensic Verification 2.0 (4 Layers)**
   - Open **View Forensic Audit** to walk through:
     - Layer 1: Sharp Error Level Analysis (`ELA`) + **Visual Tamper Heatmap** (in-memory PNG).
     - Layer 2: Optical QR / Certificate extraction (honest `verificationStatus` — never claims live registry verification when offline).
     - Layer 3: Chronology & witness coherence.
     - Layer 4: PDF Metadata (`Producer`, `ModDate > CreationDate`, incremental `%%EOF` saves, `/Sig` marker, owner-scoped duplicate hash check).

5. **Evidence Proof & Dynamic Clause Graph (`ClauseIntelligence.tsx`, `ClauseGraph.tsx`)**
   - Click a clause to show its **Evidence Proof badge** (`VERIFIED EXACT` / `PARTIAL` / `IMAGE EXTRACTED` / `UNVERIFIED`), verified vs estimated page number, and source excerpt.
   - Open **Clause Graph** to drag nodes, zoom, and highlight `CONTRADICTS` / `OVERRIDES` / `TRIGGERS` reasoning edges.

6. **Contract Digital Twin Conflicts & Deterministic Exit Simulator (`Home.tsx`)**
   - Show detected contradictions (e.g., `CLAUSE 12 (30d)` ↔ `CONTRADICTS` ↔ `CLAUSE 21 (90d)`).
   - Move the **What-If Exit Simulator** notice slider (`0–90` days) and show the deterministic **formula**, **source clause IDs**, and **conflict warning badge** (backed by `POST /api/documents/:sessionId/simulate`).

7. **Rewrite, Version Diff & Kill Switch**
   - Click **Suggest fairer rewrite** on a `HIGH` risk clause in Clause Intelligence.
   - Call `POST /api/documents/compare` to show quantitative `v1 vs v2` parameter deltas (`+60 days`, `+₹30,000`).
   - Click **Purge session** (`DELETE /api/documents/:sessionId`) to immediately wipe the session and show the signed purge receipt.

## Key Security & Honesty Talking Points
- **No fabricated data:** Missing rules return `calculable: false` instead of guessed penalties; unverified citations are flagged `UNVERIFIED` or `INSUFFICIENT_EVIDENCE`.
- **24-hour TTL enforcement:** Enforced on read, periodic cleanup timer, bounded cache (`MAX_SESSIONS = 100`), MongoDB TTL indexes, and manual purge kill switch.
- **Compliance disclaimer:** Indian checklists (Model Tenancy Act, Registration Act Sec. 17(1)(d), Contract Act Sec. 27) are informational and clearly marked not legal advice.
