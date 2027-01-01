# LegalLens 2.0 — Hackathon & Stakeholder Demo Playbook

Use **only synthetic contracts** during live demonstrations. Explicitly label simulated, hypothetical, and fallback/unavailable AI outputs.

## Recommended 5-Minute Demo Flow

1. **Upload & In-Memory Privacy Pipeline (45s)**
   - Upload a synthetic Indian rental agreement (PDF/DOCX).
   - Highlight PII redaction toggle and zero-disk 24h TTL processing.
2. **Evidence Intelligence & Risk Scorecard (45s)**
   - Show risk exposure, clause-level evidence badges (`VERIFIED_EXACT`, `PARTIALLY_VERIFIED`, `UNVERIFIED`), and exact excerpts.
3. **Digital Twin Exit Simulator (45s)**
   - Adjust notice days slider — backend calculates penalty deterministically or explicitly returns ambiguous/insufficient-evidence on conflicting clauses.
4. **Contract Comparison & Negotiation Copilot (60s)**
   - Compare v1 vs v2 to show renumbered/modified clauses.
   - Generate a hypothetical alternative clause draft (clearly labeled `HYPOTHETICAL_DRAFT`).
5. **Cross-Document Knowledge Graph (45s)**
   - Open `/knowledge-graph` to inspect master agreement + amendment relationships and scope-aware conflict checks.
6. **Multilingual Intelligence (`en` / `hi` / `mr`) (30s)**
   - Open `/multilingual`, switch to Hindi or Marathi, and show Devanagari digit & negation preservation warnings.
7. **Collaborative Review & Authorized Purge (30s)**
   - Open `/review-workspace`, show RBAC roles, minimized activity trail, and delete/purge workspace to invalidate invitations and clear session state.
