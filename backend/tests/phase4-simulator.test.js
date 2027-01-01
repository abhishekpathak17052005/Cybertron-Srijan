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

describe("LegalLens 2.0 Phase 4 — Deterministic Simulation API", () => {
  beforeEach(() => {
    _resetAuthMemoryStores();
    documentSessionService._resetDocumentSessions();
    _resetSessionCache();
  });

  it("enforces auth, owner isolation, validation, and deterministic rule formula", async () => {
    const app = createTestApp();
    await withServer(app, async (base) => {
      // Unauthenticated rejected
      const unauth = await fetch(`${base}/api/documents/sess_sim/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noticeDaysProvided: 15, exitMode: "early" }),
      });
      assert.equal(unauth.status, 401);

      // Register User A and User B
      const authA = await (await fetch(`${base}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Sim A", email: "sima@example.com", password: "PasswordA123!" }),
      })).json();

      const authB = await (await fetch(`${base}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Sim B", email: "simb@example.com", password: "PasswordB123!" }),
      })).json();

      // Seed session with conflicting notice/penalty rules for User A
      documentSessionService.registerSession("sess_sim", {
        ownerId: authA.user.id,
        documentName: "Lease.pdf",
        clauses: [
          {
            clauseId: "CLAUSE_12",
            title: "Termination Notice",
            pageNumber: 5,
            clauseText: "Either party may terminate with 45 days written notice.",
            evidence: { status: "VERIFIED_EXACT", verifiedPage: 5 },
          },
          {
            clauseId: "CLAUSE_21",
            title: "Early Exit Penalty",
            pageNumber: 8,
            clauseText: "Early exit without required notice incurs a penalty of ₹30,000.",
            evidence: { status: "VERIFIED_EXACT", verifiedPage: 8 },
          },
        ],
      });

      // Cross-user simulation forbidden (403)
      const cross = await fetch(`${base}/api/documents/sess_sim/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authB.token}` },
        body: JSON.stringify({ noticeDaysProvided: 15, exitMode: "early" }),
      });
      assert.equal(cross.status, 403);

      // Invalid noticeDaysProvided rejected (400)
      const bad = await fetch(`${base}/api/documents/sess_sim/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authA.token}` },
        body: JSON.stringify({ noticeDaysProvided: -5, exitMode: "early" }),
      });
      assert.equal(bad.status, 400);

      // Owner short-notice simulation uses exact extracted 45d / ₹30,000 rules
      const simRes = await fetch(`${base}/api/documents/sess_sim/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authA.token}` },
        body: JSON.stringify({ noticeDaysProvided: 15, exitMode: "early" }),
      });
      assert.equal(simRes.status, 200);
      const { simulation } = await simRes.json();
      assert.equal(simulation.calculable, true);
      assert.equal(simulation.requiredNoticeDays, 45);
      assert.equal(simulation.shortfallDays, 30);
      assert.equal(simulation.estimatedPenalty, 30000);
      assert.match(simulation.formula, /15d provided < 45d required/);
      assert.equal(simulation.sources.length, 2);

      // Non-contract document without rules returns calculable: false (never guesses)
      documentSessionService.registerSession("sess_marksheet", {
        ownerId: authA.user.id,
        documentName: "Marksheet.jpg",
        clauses: [{ clauseId: "SEC_01", title: "Candidate", clauseText: "Passed SSC 2022" }],
      });
      const ncRes = await fetch(`${base}/api/documents/sess_marksheet/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authA.token}` },
        body: JSON.stringify({ noticeDaysProvided: 10, exitMode: "early" }),
      });
      assert.equal(ncRes.status, 200);
      const ncData = await ncRes.json();
      assert.equal(ncData.simulation.calculable, false);
      assert.equal(ncData.simulation.estimatedPenalty, null);
    });
  });
});
