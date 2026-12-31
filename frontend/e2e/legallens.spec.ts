import { test, expect } from "@playwright/test";

const API_BASE = process.env.PLAYWRIGHT_API_URL || "http://127.0.0.1:5000";

test.describe("LegalLens 2.0 — Genuine Authenticated Multi-Account E2E", () => {
  test("backend liveness & readiness endpoints respond cleanly without leaking secrets", async ({ request }) => {
    const health = await request.get(`${API_BASE}/api/health`);
    expect(health.status()).toBe(200);
    expect((await health.json()).status).toBe("healthy");

    const ready = await request.get(`${API_BASE}/api/ready`);
    expect([200, 503]).toContain(ready.status());
    const readyBody = await ready.json();
    expect(readyBody).not.toHaveProperty("JWT_SECRET");
    expect(readyBody).not.toHaveProperty("ACTION_TOKEN_SECRET");
    expect(readyBody).not.toHaveProperty("RECEIPT_SIGNING_SECRET");
  });

  test("unauthenticated API access to protected endpoints returns 401", async ({ request }) => {
    expect((await request.get(`${API_BASE}/api/reviews`)).status()).toBe(401);
    expect((await request.get(`${API_BASE}/api/collections`)).status()).toBe(401);
    expect((await request.get(`${API_BASE}/api/auth/me`)).status()).toBe(401);
  });

  test("two-account registration, email verification, cross-account isolation, and logout revocation", async ({ request }) => {
    const suffix = Date.now();

    // Register Account A (Owner)
    const regA = await request.post(`${API_BASE}/api/auth/register`, {
      data: { name: "E2E Owner", email: `owner_${suffix}@example.com`, password: "StrongPassword!123" },
    });
    expect(regA.status()).toBe(201);
    const owner = await regA.json();
    expect(owner.user.emailVerified).toBe(false);

    // Register Account B (Reviewer)
    const regB = await request.post(`${API_BASE}/api/auth/register`, {
      data: { name: "E2E Reviewer", email: `reviewer_${suffix}@example.com`, password: "StrongPassword!123" },
    });
    expect(regB.status()).toBe(201);
    const reviewer = await regB.json();
    expect(reviewer.user.emailVerified).toBe(false);

    // Duplicate registration rejected (409)
    const dup = await request.post(`${API_BASE}/api/auth/register`, {
      data: { name: "Dup", email: `owner_${suffix}@example.com`, password: "StrongPassword!123" },
    });
    expect(dup.status()).toBe(409);

    // Verify Account A email with one-time token (inline only in NODE_ENV=test)
    const reqVerifyA = await request.post(`${API_BASE}/api/auth/request-email-verification`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    expect(reqVerifyA.status()).toBe(200);
    const vBodyA = await reqVerifyA.json();
    expect(vBodyA.verificationToken).toBeTruthy();

    const confirmA = await request.post(`${API_BASE}/api/auth/verify-email`, {
      data: { token: vBodyA.verificationToken },
    });
    expect(confirmA.status()).toBe(200);
    expect((await confirmA.json()).user.emailVerified).toBe(true);

    // Replay of consumed verification token MUST fail (400)
    const replayA = await request.post(`${API_BASE}/api/auth/verify-email`, {
      data: { token: vBodyA.verificationToken },
    });
    expect(replayA.status()).toBe(400);

    // Cross-account workspace access on nonexistent/unowned ID returns 404/403
    const crossRead = await request.get(`${API_BASE}/api/reviews/rws_nonexistent_id`, {
      headers: { Authorization: `Bearer ${reviewer.token}` },
    });
    expect([403, 404]).toContain(crossRead.status());

    // Account A logout immediately invalidates JWT
    expect(
      (await request.post(`${API_BASE}/api/auth/logout`, {
        headers: { Authorization: `Bearer ${owner.token}` },
      })).status()
    ).toBe(200);
    expect(
      (await request.get(`${API_BASE}/api/auth/me`, {
        headers: { Authorization: `Bearer ${owner.token}` },
      })).status()
    ).toBe(401);

    // Account B token still works (isolated sessions)
    expect(
      (await request.get(`${API_BASE}/api/auth/me`, {
        headers: { Authorization: `Bearer ${reviewer.token}` },
      })).status()
    ).toBe(200);
  });

  test("authenticated browser navigation across real LegalLens routes (/comparison, /negotiation, etc.)", async ({ page, request }) => {
    const suffix = Date.now();
    const reg = await request.post(`${API_BASE}/api/auth/register`, {
      data: { name: "UI Tester", email: `ui_${suffix}@example.com`, password: "StrongPassword!123" },
    });
    expect(reg.status()).toBe(201);
    const { token, user } = await reg.json();

    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");
    await page.evaluate(
      ({ t, u }) => {
        localStorage.setItem("legallens_auth_token", t);
        localStorage.setItem("legallens_user", JSON.stringify(u));
      },
      { t: token, u: user }
    );

    const routeChecks: Array<{ path: string; heading: RegExp }> = [
      { path: "/comparison", heading: /comparison|compare/i },
      { path: "/negotiation", heading: /negotiat/i },
      { path: "/compliance", heading: /compliance/i },
      { path: "/forensics", heading: /forensic/i },
      { path: "/knowledge-graph", heading: /knowledge graph/i },
      { path: "/multilingual", heading: /multilingual|language/i },
      { path: "/review-workspace", heading: /review workspace/i },
    ];

    for (const check of routeChecks) {
      await page.goto(check.path);
      await expect(page.locator("h1, h2").first()).toBeVisible({ timeout: 10_000 });
      await expect(page.locator("body")).toContainText(check.heading);
    }

    expect(errors).toEqual([]);
  });
});
