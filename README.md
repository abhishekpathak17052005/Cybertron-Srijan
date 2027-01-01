# LegalLens 2.0

[![LegalLens CI](https://github.com/abhishekpathak17052005/Cybertron-Srijan/actions/workflows/ci.yml/badge.svg?branch=fix/legallens-critical-remediation)](https://github.com/abhishekpathak17052005/Cybertron-Srijan/actions/workflows/ci.yml)
![Automated Tests](https://img.shields.io/badge/Automated%20Tests-81%2F81%20Passed-brightgreen)
![Backend](https://img.shields.io/badge/Node.js-20%2B-339933)
![Frontend](https://img.shields.io/badge/React%20%2B%20TypeScript-Vite-61DAFB)
![License](https://img.shields.io/badge/License-MIT-blue)

**Evidence-grounded AI contract intelligence, deterministic simulation, cross-document reasoning, and collaborative legal review.**

> **Release Status:** **GO** for GitHub portfolio, national hackathon demonstrations (synthetic data), and controlled staging. **NO-GO** for real customer legal documents or public commercial deployment until remaining dependency and live-infrastructure release gates are closed (see [Known Limitations & Release Gates](#known-limitations--production-release-gates)).

---

## Project Evolution: Srijan Hackathon → LegalLens 2.0

- **Original Srijan Project (3rd Place):** A document analyzer that uploaded PDFs/DOCX/images in memory, extracted clauses with Gemini AI, ran basic RAG chat, and scheduled deadline reminders.
- **LegalLens 2.0 (Phases 1–16.4):** Evolved into a multi-engine, security-hardened contract decision-support platform featuring a deterministic **Contract Digital Twin**, **Evidence Proof Engine 2.0**, **Cross-Document Legal Knowledge Graph**, **AI Negotiation Copilot**, **English/Hindi/Marathi Multilingual Intelligence**, **RBAC Collaborative Review Workspaces**, and **81 automated tests** passing in GitHub Actions CI.

---

## Problem Statement & Solution

**The Problem:** Everyday citizens, freelancers, founders, and small teams sign complex agreements containing hidden penalties, conflicting notice periods, unilateral indemnities, and dense legalese. Standard LLM wrappers summarize text persuasively—but often hallucinate citations, miss numerical contradictions, silently overwrite redacted PII, or fabricate financial calculations.

**The LegalLens 2.0 Solution:** Treat contracts as **verifiable, executable data** instead of opaque prose:
1. **Zero-disk ephemeral ingestion** with strict magic-byte validation, PII redaction, and prompt-injection quarantine.
2. **Claim-level evidence verification** that distinguishes `VERIFIED_EXACT` excerpts from `PARTIALLY_VERIFIED`, `INFERRED`, `CONTRADICTED`, and `INSUFFICIENT_EVIDENCE` conclusions.
3. **Deterministic Digital Twin calculations** (never LLM guesswork) that refuse to output definitive penalties when governing clauses conflict or lack verification.
4. **Cross-document knowledge graph** that tracks obligations, amendments, and scope/currency-safe conflicts across entire contract collections.
5. **Accessible multilingual explanations** (`en` / `hi` / `mr`) with Devanagari digit and negation preservation checks.

---

## Key Differentiators & Innovations

- **Contract Digital Twin & Exit Simulator:** Extracts parties, notice periods, deposits, and penalties into structured executable rules. The backend is the single source of truth; ambiguous or unverified rules return `calculable: false` with conflicting citations instead of fabricated numbers.
- **Evidence Proof Engine 2.0:** Verifies individual claims against source passages—checking numbers, percentages, durations, currencies, and negations (`not`, `never`, `prohibited`, `नहीं`, `नाही`, `मना`). Never inherits `VERIFIED_EXACT` onto AI-generated translations or hypothetical amendments.
- **Cross-Document Knowledge Graph (`/knowledge-graph`):** Interactive graph across master agreements, amendments, NDAs, and addenda with scope- and currency-aware conflict detection, unified obligation timelines, and hypothetical amendment propagation.
- **AI Negotiation Copilot (`/negotiation`):** Generates role-aware redlines (conservative, balanced, favorable), inline diffs, dependency impact checks, and exportable playbooks—always labeled `HYPOTHETICAL_DRAFT`.
- **Multilingual Legal Literacy (`/multilingual`):** Supports English, Hindi, and Marathi with automatic script detection (`30/30` synthetic fixtures), plain-language vs. professional modes, contextual legal glossary, and explicit `TRANSLATION_UNAVAILABLE` fallback labeling.
- **Collaborative Legal Review Workspace (`/review-workspace`):** Four RBAC roles (`OWNER`, `LEGAL_REVIEWER`, `COLLABORATOR`, `VIEWER`), one-time SHA-256-hashed email verification, email-bound invitations with replay/revocation protection, proposal state machine, and minimized activity trail.

---

## System Architecture

```mermaid
flowchart TD
    U[User / Reviewer Browser] --> FE["React + TypeScript + Vite Frontend"]
    FE -->|HTTPS + Bearer JWT| API["Express Security Middleware<br/>CORS Allowlist · Headers · Rate Limits"]

    API --> AUTH["Auth & Email Verification<br/>scrypt · HS256 JWT · Atomic SHA-256 Tokens"]
    API --> ING["In-Memory Ingestion Pipeline<br/>Magic Bytes · PDF/DOCX/Image Parse"]
    ING --> PRIV["Centralized AI Privacy Layer<br/>PII Redaction · Prompt-Injection Quarantine"]

    PRIV --> GEM["Google Gemini AI<br/>(Optional / Graceful Fallback)"]
    API --> EV["Evidence Proof Engine 2.0<br/>Claim & Numeric/Negation Verification"]
    API --> DT["Contract Digital Twin<br/>Deterministic Scenario Simulator"]
    API --> DIFF["Contract Version Diff Engine<br/>Renumber-Safe Comparison"]
    API --> KG["Knowledge Graph Service<br/>Multi-Doc Obligations & Conflicts"]
    API --> COMP["Compliance & Forensics Engines<br/>Honest Status Labels"]
    API --> LANG["Multilingual Engine<br/>en / hi / mr + Devanagari Checks"]
    API --> REV["Collaborative Review Service<br/>RBAC · Proposals · Purge Cascade"]

    API --> MEM["Ephemeral In-Memory Session Store<br/>24h TTL · Single-Instance"]
    API --> DB["MongoDB Atlas<br/>Users & Metadata (when connected)"]
    API --> AG["Agenda.js + Nodemailer<br/>Reminders & SMTP Verification"]
```

### Evidence-Grounded AI Processing Pipeline

```mermaid
flowchart LR
    A["Raw Upload (RAM only)"] --> B["Magic-Byte & Size Check"]
    B --> C["Text Extraction"]
    C --> D["PII Redaction & Injection Framing"]
    D --> E["Gemini Structured Analysis"]
    E --> F["Evidence Proof Engine 2.0"]
    F --> G{"Source Corroborated?"}
    G -->|Exact Match| H["VERIFIED_EXACT"]
    G -->|Partial / Derived| I["PARTIAL / INFERRED"]
    G -->|Conflict / Missing| J["CONTRADICTED / UNVERIFIED"]
```

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript 5.6, Vite 7, Tailwind CSS 4, Radix UI, Lucide Icons, Axios, Framer Motion |
| **Backend** | Node.js 20+, Express 4 (ESM), Multer (memory storage), `pdf-parse`, `mammoth`, `sharp`, `@zxing/library` |
| **AI & RAG** | Google Gemini (`@google/generative-ai`), in-memory vector similarity search, clause dependency graph |
| **Persistence & Jobs** | MongoDB Atlas (Mongoose 8), Agenda.js 5, Nodemailer 6 (SMTP with local dev stream fallback) |
| **Testing & CI** | Node built-in test runner (`node --test`), Vitest, Playwright (Chromium), GitHub Actions |

---

## Security & Privacy Architecture

- **Zero-disk raw document handling:** Uploaded contracts are processed strictly in RAM buffers and never persisted to disk or blob storage. *(Note: JS buffer dereferencing is not claimed as cryptographic memory erasure.)*
- **Session isolation & TTL:** Every document session, collection, and review workspace is owner-scoped and strictly capped at a 24-hour TTL. Purging a document removes derived sessions and associated workspaces immediately.
- **Authentication & fail-closed secrets:** `scrypt` per-user salted password hashing, HS256 JWTs with `jti` revocation on logout, atomic one-time SHA-256 email verification tokens, and fail-closed production secret enforcement (`JWT_SECRET`, `ACTION_TOKEN_SECRET`, `RECEIPT_SIGNING_SECRET` ≥ 24 chars).
- **Mandatory invitation verification:** Production review invitations require server-derived `emailVerified === true` with no `recipientUserId` bypass. Clients cannot weaken enforcement.
- **Local dev bypass guard:** `AUTH_DISABLED` (backend) and `VITE_AUTH_DISABLED` (frontend) are strictly ignored in production builds and `NODE_ENV=production`.
- **Untrusted document framing:** Uploaded text is treated strictly as untrusted data and screened by deterministic prompt-injection defenses before external AI calls.

---

## Quick Start (Local Development)

### Prerequisites
- Node.js `>= 20`
- `pnpm` `10+`
- Optional: MongoDB Atlas URI, Google Gemini API key, SMTP credentials

### 1. Backend
```bash
cd backend
npm install
cp .env.example .env   # Configure your own secrets; NEVER commit .env
npm run dev            # http://localhost:5000 (health: /api/health, readiness: /api/ready)
```

### 2. Frontend
```bash
cd frontend
pnpm install --frozen-lockfile
pnpm dev               # http://localhost:3000
```

### 3. Run Verification Suites
```bash
# Backend unit, integration & security tests (74 tests across 15 suites)
cd backend && npm run test:all

# Deterministic engine & adversarial prompt-injection benchmark
cd backend && npm run benchmark

# Frontend typecheck, unit tests & production build
cd frontend && pnpm check && pnpm test && pnpm build

# Playwright E2E (Chromium)
cd frontend && pnpm exec playwright test
```

---

## Verified Testing Results (Commit `bfcdf6e`)

| Suite | Result | Notes |
|---|---|---|
| **Backend (`node --test`)** | **74 / 74 passed** | 15 suites covering auth, isolation, evidence, Digital Twin, diff, compliance, forensics, negotiation, knowledge graph, multilingual, RBAC review, and atomic token concurrency (`LL-060`) |
| **Frontend (`Vitest`)** | **3 / 3 passed** | Production reliability helpers |
| **Playwright E2E (`Chromium`)** | **4 / 4 passed** | Health/readiness secret checks, strict `401` checks, two-account auth & `/verify-email` token stripping, and 7 authenticated workspace routes |
| **Total Automated Tests** | **81 / 81 passed** | All 3 GitHub Actions CI jobs green |
| **Deterministic Benchmark** | **PASS (exit 0)** | 25 synthetic contracts + 20 adversarial prompt-injection fixtures (`TP=10, FP=0, FN=0, TN=10`); `100.0%` exact/conflict/calculability/PII checks |
| **Language Detection** | **30 / 30 passed** | English, Hindi, and Marathi fixtures |

> **Honesty Note:** Deterministic benchmarks measure rule/engine behavior only—they do **not** represent live Gemini accuracy on real-world legal contracts.

---

## Known Limitations & Production Release Gates

| Gate | Status | Details |
|---|---|---|
| GitHub portfolio / National hackathon demo (synthetic data) | **GO** | Full CI green (`81/81`) |
| Controlled synthetic-data staging | **GO** | Single-instance deployment |
| Backend dependency advisories (`npm audit --omit=dev`) | **OPEN** | `7` remaining (`3 moderate, 1 high, 3 critical`) — breaking upgrades (`agenda@6`, `nodemailer@11`) pending live Atlas/SMTP regression tests |
| Frontend dependency advisories (`pnpm audit --prod`) | **OPEN** | `88` advisories (`12 low, 53 moderate, 22 high, 1 critical`) |
| Live MongoDB Atlas & Agenda persistence | **BLOCKED** | Requires isolated staging Atlas cluster |
| Live SMTP verification email delivery | **BLOCKED** | Requires staging SMTP credentials |
| Live Gemini quality evaluation | **BLOCKED** | Requires live API quota & human-labeled ground truth |
| Horizontal multi-replica scaling | **NOT READY** | Ephemeral document sessions, collections & workspaces are stored in single-instance process memory |

---

## Documentation & Demo Resources

- [5-Minute Judge Demo Script](docs/JUDGE_DEMO_SCRIPT.md)
- [Feature & Innovation Matrix](docs/FEATURE_MATRIX.md)
- [Synthetic Demo Contract Fixtures](docs/demo-fixtures/)
- [Deployment & Operations Guide](docs/DEPLOYMENT_GUIDE.md)
- [Release Gate Matrix](docs/RELEASE_GATE_MATRIX.md)
- [Final Security Audit](docs/FINAL_SECURITY_AUDIT.md)
- [HTTP Load Test Report](docs/HTTP_LOAD_TEST_REPORT.md)
- [Phase 16.4 Report](docs/PHASE_16_4_REPORT.md)

---

## Contributors & License

- **Abhishek Pathak** — Repository owner, architecture & LegalLens 2.0 engineering
- **Om Kshirsagar** — Original backend contributor (Srijan Hackathon)
- **License:** MIT
