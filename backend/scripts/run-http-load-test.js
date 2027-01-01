/**
 * LegalLens 2.0 — Phase 16.3 Real HTTP Load & Security Benchmark (LL-057)
 *
 * Targets a real Express HTTP server over TCP loopback with independent authenticated accounts.
 * Enforces strict assertions:
 * - Unauthenticated protected requests MUST return EXACTLY HTTP 401 (200 fails the benchmark!)
 * - Aborts with nonzero exit code if authentication setup fails.
 * - Exits nonzero if ANY mandatory assertion or error-rate check fails.
 *
 * Run: node backend/scripts/run-http-load-test.js
 */

const BASE = process.env.LOAD_TEST_URL || "http://127.0.0.1:5000";
const REQUEST_TIMEOUT_MS = 5000;
const ACCOUNT_COUNT = 5;

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  return Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(2));
}

async function timedFetch(url, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  const t0 = performance.now();
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    await res.text();
    return { ok: true, status: res.status, ms: performance.now() - t0, timeout: false };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      ms: performance.now() - t0,
      timeout: err?.name === "AbortError",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runLevel(name, concurrency, fn) {
  const wallStart = performance.now();
  const outcomes = await Promise.all(Array.from({ length: concurrency }, (_, i) => fn(i)));
  const wallMs = performance.now() - wallStart;
  const times = outcomes.map((o) => o.ms).sort((a, b) => a - b);
  const timeouts = outcomes.filter((o) => o.timeout).length;
  const expectedOk = outcomes.filter((o) => o.valid).length;
  const errors = concurrency - expectedOk;

  return {
    endpoint: name,
    concurrency,
    wallMs: Number(wallMs.toFixed(2)),
    throughputReqPerSec: Number(((concurrency / wallMs) * 1000).toFixed(1)),
    p50Ms: percentile(times, 0.5),
    p95Ms: percentile(times, 0.95),
    p99Ms: percentile(times, 0.99),
    errors,
    errorRate: `${((errors / concurrency) * 100).toFixed(1)}%`,
    timeouts,
  };
}

async function main() {
  const memBeforeRes = await fetch(`${BASE}/api/ready`);
  const memBefore = (await memBeforeRes.json())?.memoryMB || null;

  // Register independent test accounts; abort immediately if setup fails.
  const tokens = [];
  for (let i = 0; i < ACCOUNT_COUNT; i++) {
    const email = `load_${Date.now()}_${i}@example.com`;
    const regRes = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: `HTTP Load User ${i}`, email, password: "StrongPassword!123" }),
    });
    if (regRes.status !== 201) {
      throw new Error(`Aborting benchmark: auth setup failed for account ${i} (HTTP ${regRes.status}).`);
    }
    const body = await regRes.json();
    if (!body?.token) {
      throw new Error(`Aborting benchmark: missing JWT token for account ${i}.`);
    }
    tokens.push(body.token);
  }

  const results = [];
  let totalFailures = 0;

  for (const concurrency of [5, 10, 20, 50]) {
    const health = await runLevel("GET /api/health", concurrency, async () => {
      const r = await timedFetch(`${BASE}/api/health`);
      return { ...r, valid: r.ok && r.status === 200 };
    });
    results.push(health);
    totalFailures += health.errors;

    // LL-057: Unauthenticated protected request MUST return EXACTLY HTTP 401.
    const unauth = await runLevel("GET /api/reviews (strict unauth 401)", concurrency, async () => {
      const r = await timedFetch(`${BASE}/api/reviews`);
      return { ...r, valid: r.ok && r.status === 401 };
    });
    results.push(unauth);
    totalFailures += unauth.errors;

    const authed = await runLevel("GET /api/auth/me (multi-account auth)", concurrency, async (i) => {
      const r = await timedFetch(`${BASE}/api/auth/me`, {
        headers: { Authorization: `Bearer ${tokens[i % tokens.length]}` },
      });
      return { ...r, valid: r.ok && r.status === 200 };
    });
    results.push(authed);
    totalFailures += authed.errors;
  }

  const memAfterRes = await fetch(`${BASE}/api/ready`);
  const memAfter = (await memAfterRes.json())?.memoryMB || null;

  console.log(
    JSON.stringify(
      {
        mode: "REAL_HTTP_LOOPBACK_LOAD_TEST (strict 401, multi-account, no live Gemini/Atlas)",
        target: BASE,
        independentAccounts: tokens.length,
        totalFailures,
        timestamp: new Date().toISOString(),
        memoryBeforeMB: memBefore,
        memoryAfterMB: memAfter,
        results,
      },
      null,
      2
    )
  );

  if (totalFailures > 0) {
    console.error(`❌ [HTTP Load Test] Failed with ${totalFailures} assertion error(s).`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
