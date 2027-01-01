import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import authRoutes from "../src/routes/authRoutes.js";
import documentRoutes from "../src/routes/documentRoutes.js";
import errorHandler from "../src/middleware/errorHandler.js";
import { _resetAuthMemoryStores } from "../src/services/authService.js";
import documentSessionService from "../src/services/documentSessionService.js";
import { _resetSessionCache } from "../src/controllers/analyzeController.js";

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);
  app.use("/api/documents", documentRoutes);
  app.use(errorHandler);
  return app;
}

async function withServer(app, fn) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

describe("LegalLens 2.0 Phase 6 — Contract Version Comparison (Diff Engine)", () => {
  beforeEach(() => {
    _resetAuthMemoryStores();
    documentSessionService._resetDocumentSessions();
    _resetSessionCache();
  });

  it("detects clause additions/removals/modifications and unfavorable parameter shifts with owner isolation", async () => {
    const app = createTestApp();
    await withServer(app, async (base) => {
      const authA = await (await fetch(`${base}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Diff A", email: "diffa@example.com", password: "PasswordA123!" }),
      })).json();

      const authB = await (await fetch(`${base}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Diff B", email: "diffb@example.com", password: "PasswordB123!" }),
      })).json();

      documentSessionService.registerSession("sess_v1", {
        ownerId: authA.user.id,
        documentName: "Lease_v1.pdf",
        clauses: [
          { clauseId: "CLAUSE_12", title: "Termination", clauseText: "Either party may terminate with 30 days written notice." },
          { clauseId: "CLAUSE_21", title: "Penalty", clauseText: "Early exit penalty is ₹20,000." },
          { clauseId: "CLAUSE_09", title: "Grace Period", clauseText: "Tenant gets a 5-day grace period." },
        ],
      });

      documentSessionService.registerSession("sess_v2", {
        ownerId: authA.user.id,
        documentName: "Lease_v2.pdf",
        clauses: [
          { clauseId: "CLAUSE_12", title: "Termination", clauseText: "Either party may terminate with 90 days written notice." },
          { clauseId: "CLAUSE_21", title: "Penalty", clauseText: "Early exit penalty is ₹50,000." },
          { clauseId: "CLAUSE_25", title: "Inspection Fee", clauseText: "Tenant pays ₹5,000 inspection fee." },
        ],
      });

      // Unauthenticated rejected
      assert.equal(
        (await fetch(`${base}/api/documents/compare`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionIdA: "sess_v1", sessionIdB: "sess_v2", userParty: "tenant" }),
        })).status,
        401
      );

      // Cross-user rejected (403)
      assert.equal(
        (await fetch(`${base}/api/documents/compare`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${authB.token}` },
          body: JSON.stringify({ sessionIdA: "sess_v1", sessionIdB: "sess_v2", userParty: "tenant" }),
        })).status,
        403
      );

      // Owner comparison succeeds with accurate quantitative deltas
      const res = await fetch(`${base}/api/documents/compare`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authA.token}` },
        body: JSON.stringify({ sessionIdA: "sess_v1", sessionIdB: "sess_v2", userParty: "tenant" }),
      });
      assert.equal(res.status, 200);
      const { comparison } = await res.json();

      assert.equal(comparison.verdict, "UNFAVORABLE_CHANGES");
      assert.equal(comparison.summary.addedCount, 1);
      assert.equal(comparison.summary.removedCount, 1);
      assert.equal(comparison.summary.modifiedCount, 2);
      assert.ok(comparison.parameterDeltas.some((d) => d.parameter === "Termination Notice Period" && d.delta === "+60 days" && d.impact === "UNFAVORABLE"));
      assert.ok(comparison.parameterDeltas.some((d) => d.parameter === "Early Exit Penalty" && d.delta === "+₹30,000" && d.impact === "UNFAVORABLE"));
    });
  });
});
