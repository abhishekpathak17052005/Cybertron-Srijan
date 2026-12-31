# LegalLens 2.0 — Browser E2E Coverage (`LL-052` & `LL-053`)

**Config:** `frontend/playwright.config.ts`  
**Spec:** `frontend/e2e/legallens.spec.ts`  
**CI Job:** `playwright-e2e` in `.github/workflows/ci.yml` (uploads `playwright-report/` with `if: always()` — both success and failure).

## Verified Automated Scenarios in `legallens.spec.ts`
1. **Liveness & readiness probes:** `/api/health` (`200`), `/api/ready` (`200`/`503`) with explicit assertions that no signing secrets leak.
2. **Unauthenticated rejection:** `/api/reviews`, `/api/collections`, `/api/auth/me` return `401`.
3. **Two-account auth & isolation:** Registers Account A & Account B, rejects duplicate (`409`), verifies Account A email with one-time inline test token, rejects token replay (`400`), confirms cross-account workspace read rejection (`403`/`404`), confirms logout revocation (`401`) without affecting Account B (`200`).
4. **Authenticated browser route checks (actual routes):** Authenticates browser session and verifies non-empty headings (`h1`/`h2`) and expected domain content with zero uncaught `pageerror` exceptions on:
   - `/comparison` *(fixed from `/compare`)*
   - `/negotiation` *(fixed from `/negotiate`)*
   - `/compliance`
   - `/forensics`
   - `/knowledge-graph`
   - `/multilingual`
   - `/review-workspace`

## Remaining E2E Depth (Future Hardening)
- Full browser file-upload PDF ingestion + live Gemini analysis assertion.
- Interactive two-browser-context UI collaboration flow (comment/proposal/revoke click-through).
