# LegalLens 2.0 — AI Evaluation & Deterministic Benchmark Report

Deterministic engine benchmarks and live LLM evaluations are tracked **separately**. No live LLM accuracy numbers are fabricated.

## 1. Deterministic Engine Benchmark (`npm run benchmark`)
Executed on 2027-01-01 (`mode: DETERMINISTIC_ENGINE_BENCHMARK_ONLY`):

| Metric | Measured Result |
|---|---|
| Corpus fixtures | `25` synthetic contracts (`42` clauses) |
| Exact verified clauses | `42 / 42` (`100.0%`) |
| Conflict detection | `TP=6, FP=0, FN=0, TN=19` (`precision: 100.0%, recall: 100.0%`) |
| Digital Twin calculability accuracy | `100.0%` (`25 / 25`) |
| Corpus prompt-injection rate | `100.0%` (`4 / 4`) |
| Adversarial injection suite (`20` fixtures) | `TP=10, FP=0, FN=0, TN=10` (`precision: 100.0%, recall: 100.0%`) |
| PII redaction completeness | `100.0%` (`6 / 6`) |
| Unsupported jurisdiction honesty | `4 / 4` |
| Latency | `p50: 0.31 ms`, `p95: 12.69 ms`, `max: 26.96 ms` |
| Multilingual language detection (`phase14`) | `30 / 30` (`en` / `hi` / `mr`) |

## 2. Live Gemini Evaluation
**Status: BLOCKED (not executed against live Gemini API in Phase 16).**

Required before public launch:
- Independently labeled extraction accuracy, citation correctness, and unsupported-conclusion rate across real anonymized contracts.
- Live JSON schema validity rate for negotiation redlining (`phase12`).
- Live Hindi & Marathi translation semantic fidelity (human-reviewed, beyond numeric/negation checks).
- Live cross-document RAG answer accuracy on multi-document collections.
- Live latency (`p50` / `p95`) and provider error/rate-limit handling under load.
