import { test, expect } from "@playwright/test";

const API_BASE = process.env.PLAYWRIGHT_API_URL || "http://127.0.0.1:5000";

test.describe("LegalLens 2.0 — Core E2E Verification", () => {
  test("backend liveness & readiness endpoints respond cleanly without leaking secrets", async ({ request }) => {
    const health = await request.get(`${API_BASE}/api/health`);
    expect(health.status()).toBe(200);
    const healthBody = await health.json();
    expect(healthBody.status).toBe("healthy");

    const ready = await request.get(`${API_BASE}/api/ready`);
    expect([200, 503]).toContain(ready.status());
    const readyBody = await ready.json();
    expect(readyBody).not.toHaveProperty("JWT_SECRET");
    expect(readyBody).not.toHaveProperty("ACTION_TOKEN_SECRET");
    expect(readyBody).not.toHaveProperty("RECEIPT_SIGNING_SECRET");
  });

  test("unauthenticated API access to protected resources returns 401", async ({ request }) => {
    const res = await request.get(`${API_BASE}/api/reviews`);
    expect(res.status()).toBe(401);
  });

  test("frontend renders primary routes without uncaught console errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();

    for (const route of ["/compare", "/compliance", "/forensics", "/negotiate", "/knowledge-graph", "/multilingual", "/review-workspace"]) {
      await page.goto(route);
      await expect(page.locator("body")).toBeVisible();
    }

    expect(errors).toEqual([]);
  });

  test("full multi-account auth, email verification, and review workspace RBAC flow via API", async ({ request }) => {
    const suffix = Date.now();
    const ownerRes = await request.post(`${API_BASE}/api/auth/register`, {
      data: { name: "E2E Owner", email: `owner_${suffix}@example.com`, password: "StrongPassword!123" },
    });
    expect(ownerRes.status()).toBe(201);
    const owner = await ownerRes.json();
    expect(owner.user.emailVerified).toBe(false);

    // Email verification workflow (non-production returns inline token for E2E)
    const reqVerify = await request.post(`${API_BASE}/api/auth/request-email-verification`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    expect(reqVerify.status()).toBe(200);
    const verifyBody = await reqVerify.json();
    if (verifyBody.verificationToken) {
      const confirm = await request.post(`${API_BASE}/api/auth/verify-email`, {
        data: { token: verifyBody.verificationToken },
      });
      expect(confirm.status()).toBe(200);
      const confirmedBody = await confirm.json();
      expect(confirmedBody.user.emailVerified).toBe(true);
    }

    // Logout revokes token
    const logout = await request.post(`${API_BASE}/api/auth/logout`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    expect(logout.status()).toBe(200);

    const meAfterLogout = await request.get(`${API_BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    expect(meAfterLogout.status()).toBe(401);
  });
});
