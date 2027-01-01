# LegalLens 2.0 — 5-Minute Judge Demonstration Script

> **Important:** Use **only synthetic contracts** from [`docs/demo-fixtures/`](./demo-fixtures/). Explicitly distinguish confirmed source excerpts, deterministic calculations, hypothetical drafts, and fallback/unavailable AI states.

## Timing Breakdown

| Time | Segment | Key Talking Point |
|---|---|---|
| **0:00 – 0:40** | **1. Document Upload & Privacy Pipeline** | Upload `rental_agreement_v1.txt` (or equivalent PDF). Point out **zero-disk in-memory processing**, **24-hour TTL**, **PII redaction**, and **prompt-injection quarantine** before any external AI call. |
| **0:40 – 1:25** | **2. Evidence-Grounded Risk Intelligence** | Open **Overview** and **Clause Intelligence**. Highlight that every material finding links to a source clause and carries an explicit verification badge (`VERIFIED_EXACT`, `PARTIALLY_VERIFIED`, `CONTRADICTED`, or `UNVERIFIED`). |
| **1:25 – 2:10** | **3. Contract Digital Twin & Exit Simulator** | Adjust the **notice days** slider. Explain that calculations run on a **deterministic backend engine**, never LLM guesses—and if clauses conflict or lack verification, LegalLens refuses to invent a penalty (`calculable: false`). |
| **2:10 – 2:55** | **4. Contract Version Comparison (`/comparison`)** | Compare `rental_agreement_v1.txt` vs `rental_agreement_v2.txt`. Show renumber-safe clause matching, notice period shift (`60 → 90 days`), and penalty shift (`₹20,000 → ₹35,000`). |
| **2:55 – 3:40** | **5. Cross-Document Knowledge Graph (`/knowledge-graph`)** | Load `rental_agreement_v1.txt` + `rental_addendum_amendment.txt` into a collection. Explore typed relationships, scope/currency-safe conflict checks, and the unified obligation timeline. |
| **3:40 – 4:15** | **6. AI Negotiation Copilot (`/negotiation`)** | Select a high-risk termination clause, generate a hypothetical alternative draft (explicitly marked **`HYPOTHETICAL_DRAFT`**), show trade-offs, and export the playbook. Emphasize that LegalLens never modifies the signed contract. |
| **4:15 – 4:40** | **7. Multilingual Intelligence (`/multilingual`)** | Switch to **Hindi (हिन्दी)** or **Marathi (मराठी)** in simple citizen-friendly mode. Point out Devanagari digit normalization, negation checks, and explicit `TRANSLATION_UNAVAILABLE` labeling when Gemini is offline. |
| **4:40 – 5:00** | **8. Collaborative Review & Authorized Purge (`/review-workspace`)** | Show the 4 RBAC roles (`OWNER`, `LEGAL_REVIEWER`, `COLLABORATOR`, `VIEWER`), minimized activity trail, and delete/purge workspace to invalidate invitations and clear session state. Close with our honest release status (**81/81 CI tests green; GO for demo, NO-GO for public prod until Atlas/SMTP/deps complete**). |

## Quick Q&A Cheat Sheet
- ***"Why not just use ChatGPT?"*** — Standard chatbots hallucinate citations and fabricate numbers. LegalLens enforces claim-level evidence verification, deterministic Digital Twin math, cross-document conflict detection, and zero-disk PII protection.
- ***"What happens if Gemini goes down?"*** — Every core deterministic engine degrades gracefully with explicit `AI_UNAVAILABLE` / `TRANSLATION_UNAVAILABLE` labels rather than fabricating answers.
- ***"Is it production-ready today?"*** — It is **GO** for synthetic demos and portfolio review (`81/81` CI tests passing), and transparently **NO-GO** for real customer contracts until remaining dependency upgrades and live Atlas/SMTP/Gemini evaluations are completed.
