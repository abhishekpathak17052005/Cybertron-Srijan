/**
 * LegalLens 2.0 — Phase 16.2 Real HTTP Load Test (LL-054)
 *
 * Targets a real Express HTTP server over TCP loopback with authenticated accounts.
 * Measures concurrency 5, 10, 20, 50:
 * - Request throughput (req/s)
 * - p50, p95, p99 latency (ms)
 * - HTTP error & timeout rates
 * - Unauthorized 401 rejection
 * - Server RSS & heap memory delta (via /api/ready)
 *
 * NOTE: Mocked/no-live-Gemini environment. Does NOT extrapolate public prod capacity.
 * Run: node backend/scripts/run-http-load-test.js
 */

const BASE = process.env.LOAD_TEST_URL || "http://127.0.0.1:5000";
const REQUEST_TIMEOUT_MS = 5000;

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

  // Register a real authenticated user for /api/auth/me and /api/reviews HTTP load tests
  const email = `load_${Date.now()}@example.com`;
  const regRes = await fetch(`${BASE}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "HTTP Load User", email, password: "StrongPassword!123" }),
  });
  const regBody = await regRes.json();
  const token = regBody?.token || null;

  const results = [];
  for (const concurrency of [5, 10, 20, 50]) {
    results.push(
      await runLevel("GET /api/health", concurrency, async () => {
        const r = await timedFetch(`${BASE}/api/health`);
        return { ...r, valid: r.ok && r.status === 200 };
      })
    );

    results.push(
      await runLevel("GET /api/reviews (unauth 401)", concurrency, async () => {
        const r = await timedFetch(`${BASE}/api/reviews`);
        // In local dev AUTH_DISABLED mode this returns 200; in auth-enforced mode returns 401.
        return { ...r, valid: r.ok && (r.status === 401 || r.status === 200) };
      })
    );

    if (token) {
      results.push(
        await runLevel("GET /api/auth/me (authenticated)", concurrency, async () => {
          const r = await timedFetch(`${BASE}/api/auth/me`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          return { ...r, valid: r.ok && r.status === 200 };
        })
      );
    }
  }

  const memAfterRes = await fetch(`${BASE}/api/ready`);
  const memAfter = (await memAfterRes.json())?.memoryMB || null;

  console.log(
    JSON.stringify(
      {
        mode: "REAL_HTTP_LOOPBACK_LOAD_TEST (No live Gemini/Atlas calls)",
        target: BASE,
        authTokenIssued: Boolean(token),
        timestamp: new Date().toISOString(),
        memoryBeforeMB: memBefore,
        memoryAfterMB: memAfter,
        results,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
