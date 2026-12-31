# LegalLens 2.0 — Dependency Remediation Report (`LL-055`)

## Backend Production Audit (`backend/`, `npm audit --omit=dev`)
- **Before Phase 16.1:** 13 vulnerabilities (`5 moderate, 4 high, 4 critical`)
- **After non-breaking `npm audit fix`:** **7 vulnerabilities** (`3 moderate, 1 high, 3 critical`)
- **Remediated cleanly (no `--force`):** `body-parser`, `ip-address`, `mammoth`, `moment`, `proxy-addr`, `semver`, `sharp`.

### Remaining Backend Advisories
| Package | Severity | Path | Remediation |
|---|---|---|---|
| `mongodb` / `mongoose` | **Critical** | Direct + transitive via `agenda@5` | Breaking upgrade via `agenda@6.2.9` — hold for live MongoDB Atlas regression test. |
| `agenda` | **Critical** | Direct (`^5.0.0`) | Upgrade to `agenda@6.2.9` with live job scheduling/cancellation test. |
| `nodemailer` | **High** | Direct (`^6.10.0`) | Upgrade to `nodemailer@11.4.1` with live SMTP verification test. |
| `cron-parser` | **Moderate** | Transitive via `agenda` | Resolved by `agenda@6`. |
| `qs` / `express` | **Moderate** | Transitive via `express` | Monitor Express 4.x patch or plan Express 5 migration. |

## Frontend Production Audit (`frontend/`, `pnpm audit --prod`)
- **Total:** `88` advisories (`12 low | 53 moderate | 22 high | 1 critical`), including `proxy-addr` (`critical`), `path-to-regexp` (`high`), `lodash` (`high`), and `dompurify` (`low`).
- **Status:** Open release blocker for public commercial deployment; no blind `--force` upgrades executed.
