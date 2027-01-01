# LegalLens 2.0 — HTTP Load Test Report (`LL-054`)

## Distinction Between Benchmarks
1. **In-process deterministic engine benchmark:** `backend/scripts/run-load-test.js` (directly invokes JS services without HTTP/network/DB/Gemini).
2. **Real HTTP loopback load test:** `backend/scripts/run-http-load-test.js` (executes real TCP HTTP requests against `http://127.0.0.1:5000` with an authenticated user token).

## Measured HTTP Loopback Results (`2026-12-31T20:57:39Z`, no live Gemini/Atlas)
- **Server Memory:** RSS `83 MB → 89 MB`, Heap Used `32 MB → 37 MB`.
- **Errors / Timeouts:** **`0` errors, `0` timeouts** across all levels.

| Endpoint | Concurrency | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Error Rate |
|---|---|---|---|---|---|---|
| `GET /api/health` | 5 | 185.4 | 17.83 | 18.40 | 18.40 | 0.0% |
| `GET /api/health` | 10 | 246.0 | 29.37 | 31.81 | 31.81 | 0.0% |
| `GET /api/health` | 20 | 408.6 | 32.63 | 37.88 | 37.88 | 0.0% |
| `GET /api/health` | 50 | 500.4 | 61.87 | 70.77 | 74.22 | 0.0% |
| `GET /api/reviews` | 5 | 233.3 | 11.71 | 16.45 | 16.45 | 0.0% |
| `GET /api/reviews` | 10 | 503.6 | 11.26 | 13.54 | 13.54 | 0.0% |
| `GET /api/reviews` | 20 | 638.5 | 14.56 | 21.10 | 21.10 | 0.0% |
| `GET /api/reviews` | 50 | 817.2 | 33.52 | 39.52 | 40.69 | 0.0% |
| `GET /api/auth/me` (auth) | 5 | 269.7 | 11.37 | 11.58 | 11.58 | 0.0% |
| `GET /api/auth/me` (auth) | 10 | 450.5 | 14.31 | 14.99 | 14.99 | 0.0% |
| `GET /api/auth/me` (auth) | 20 | 642.2 | 13.75 | 18.66 | 18.66 | 0.0% |
| `GET /api/auth/me` (auth) | 50 | 880.4 | 29.16 | 30.46 | 31.03 | 0.0% |

> **Caveat:** These measurements validate loopback HTTP handling and auth token verification only. They do **not** extrapolate public production capacity under concurrent PDF uploads, live MongoDB Atlas queries, or live Gemini API latency.
