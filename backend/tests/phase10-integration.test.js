import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { requireAuth } from "../src/middleware/authMiddleware.js";
import { compareContractVersions } from "../src/services/contractDiffEngine.js";
import { evaluateCompliance } from "../src/services/complianceEngine.js";
import {
  evaluateSessionCompliance,
  generateNegotiationDraft,
} from "../src/controllers/analyzeController.js";
import documentSessionService from "../src/services/documentSessionService.js";

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(d) {
      this.body = d;
      return this;
    },
  };
}

describe("LegalLens 2.0 Phase 10 — Complete Product Integration", () => {
  beforeEach(() => {
    documentSessionService._resetDocumentSessions();
  });

  it("blocks AUTH_DISABLED bypass strictly in NODE_ENV=production", () => {
    const prevEnv = process.env.NODE_ENV;
    const prevDisabled = process.env.AUTH_DISABLED;
    try {
      process.env.NODE_ENV = "production";
      process.env.AUTH_DISABLED = "true";

      const req = { headers: {} };
      const res = createMockRes();
      let nextCalled = false;
      requireAuth(req, res, () => {
        nextCalled = true;
      });

      assert.equal(nextCalled, false);
      assert.equal(res.statusCode, 401);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevDisabled === undefined) delete process.env.AUTH_DISABLED;
      else process.env.AUTH_DISABLED = prevDisabled;
    }
  });

  it("matches renumbered clauses and applies context-aware impact labels", () => {
    const docA = {
      documentName: "Lease_v1.pdf",
      clauses: [
        {
          clauseId: "CLAUSE_04",
          title: "Early Termination Notice",
          clauseText: "Either party may terminate this lease with 30 days written notice and penalty ₹20,000.",
          pageNumber: 2,
          evidence: { status: "VERIFIED_EXACT" },
        },
      ],
    };
    const docB = {
      documentName: "Lease_v2.pdf",
      clauses: [
        {
          clauseId: "CLAUSE_09",
          title: "Termination Notice Period",
          clauseText: "Either party may terminate this lease with 90 days written notice and penalty ₹45,000.",
          pageNumber: 5,
          evidence: { status: "VERIFIED_EXACT" },
        },
      ],
    };

    const neutral = compareContractVersions(docA, docB, { userParty: "neutral" });
    assert.equal(neutral.summary.modifiedCount, 1);
    assert.equal(neutral.summary.addedCount, 0);
    assert.equal(neutral.summary.removedCount, 0);
    assert.equal(neutral.clauseDiffs[0].renumbered, true);
    assert.equal(neutral.clauseDiffs[0].beforeClauseId, "CLAUSE_04");
    assert.equal(neutral.clauseDiffs[0].afterClauseId, "CLAUSE_09");
    assert.equal(neutral.parameterDeltas[0].impact, "CONTEXT_REQUIRED");

    const tenantView = compareContractVersions(docA, docB, { userParty: "tenant" });
    assert.equal(tenantView.verdict, "UNFAVORABLE_CHANGES");
    assert.equal(tenantView.parameterDeltas[0].impact, "UNFAVORABLE");
  });

  it("returns JURISDICTION_UNSUPPORTED instead of applying Indian rules to US/EU", () => {
    const usReport = evaluateCompliance({
      documentType: "Rental Agreement",
      clauses: [{ clauseId: "C1", title: "Notice", clauseText: "30 days notice" }],
      jurisdiction: "US",
    });
    assert.equal(usReport.applicable, false);
    assert.equal(usReport.complianceStatus, "JURISDICTION_UNSUPPORTED");
    assert.equal(usReport.checks.length, 0);

    const inReport = evaluateCompliance({
      documentType: "Rental Agreement",
      clauses: [{ clauseId: "C1", title: "Notice", clauseText: "30 days termination notice" }],
      jurisdiction: "IN",
    });
    assert.equal(inReport.applicable, true);
    assert.ok(inReport.checks.some((c) => c.complianceStatus === "CLAUSE_DETECTED"));
    assert.ok(inReport.checks.some((c) => c.complianceStatus === "MISSING_PROVISION"));
  });

  it("evaluates compliance and generates hypothetical negotiation drafts without mutating original session", async () => {
    const ownerId = "user_p10";
    const sessionId = "sess_p10";
    const originalText = "Early termination requires 90 days notice and incurs a penalty of ₹30,000.";
    documentSessionService.registerSession(sessionId, {
      ownerId,
      documentName: "Agreement.pdf",
      documentType: "Rental Agreement",
      rawText: originalText,
      clauses: [
        {
          clauseId: "CLAUSE_12",
          title: "Early Exit",
          clauseText: originalText,
          riskLevel: "HIGH",
          connectedClauses: ["CLAUSE_21"],
        },
      ],
    });

    // Cross-user rejected (403)
    const forbidRes = createMockRes();
    await generateNegotiationDraft(
      { params: { sessionId }, user: { id: "other_user" }, body: { clauseId: "CLAUSE_12" } },
      forbidRes
    );
    assert.equal(forbidRes.statusCode, 403);

    // Authorized negotiation draft works & leaves original untouched
    const negRes = createMockRes();
    await generateNegotiationDraft(
      { params: { sessionId }, user: { id: ownerId }, body: { clauseId: "CLAUSE_12", role: "tenant", strategy: "user_favorable" } },
      negRes
    );
    assert.equal(negRes.statusCode, 200);
    assert.equal(negRes.body.hypothetical, true);
    assert.match(negRes.body.draft.proposedText, /30 days/i);
    assert.equal(documentSessionService.getSession(sessionId).clauses[0].clauseText, originalText);

    // Authorized compliance evaluation endpoint
    const compRes = createMockRes();
    await evaluateSessionCompliance(
      { user: { id: ownerId }, body: { sessionId, jurisdiction: "IN" } },
      compRes
    );
    assert.equal(compRes.statusCode, 200);
    assert.equal(compRes.body.compliance.applicable, true);

    // Multi-document listing includes clauseCount
    const list = documentSessionService.listUserSessions(ownerId);
    assert.equal(list.length, 1);
    assert.equal(list[0].clauseCount, 1);
    assert.equal(list[0].purgeIncomplete, false);
  });
});
