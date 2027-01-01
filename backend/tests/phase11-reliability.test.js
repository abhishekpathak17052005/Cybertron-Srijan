import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  RELIABILITY_STATES,
  mapToReliabilityState,
  buildEvidenceEnvelope,
} from "../src/services/evidenceReliabilityLayer.js";
import { compareContractVersions } from "../src/services/contractDiffEngine.js";
import { simulateExitScenario } from "../src/services/digitalTwinEngine.js";
import { evaluateCompliance } from "../src/services/complianceEngine.js";
import {
  getDocumentSession,
  simulateDocumentScenario,
  compareDocuments,
  evaluateSessionCompliance,
  generateNegotiationDraft,
  _resetSessionCache,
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

describe("LegalLens 2.0 Phase 11 — Reliability & Evidence Intelligence", () => {
  beforeEach(() => {
    documentSessionService._resetDocumentSessions();
    _resetSessionCache();
  });

  it("blocks reopening, simulating, comparing, compliance, and negotiation on partially purged sessions (409)", async () => {
    const ownerId = "user_partial";
    documentSessionService.registerSession("sess_partial", {
      ownerId,
      documentName: "PendingPurge.pdf",
      clauses: [],
      purgeIncomplete: true,
      pendingFailedStores: ["agenda"],
    });
    documentSessionService.registerSession("sess_clean", {
      ownerId,
      documentName: "Clean.pdf",
      clauses: [{ clauseId: "C1", title: "Notice", clauseText: "30 days notice" }],
    });

    const getRes = createMockRes();
    await getDocumentSession({ params: { sessionId: "sess_partial" }, user: { id: ownerId } }, getRes);
    assert.equal(getRes.statusCode, 409);
    assert.equal(getRes.body.code, "PURGE_INCOMPLETE");

    const simRes = createMockRes();
    await simulateDocumentScenario(
      { params: { sessionId: "sess_partial" }, user: { id: ownerId }, body: { noticeDaysProvided: 10, exitMode: "early" } },
      simRes
    );
    assert.equal(simRes.statusCode, 409);

    const cmpRes = createMockRes();
    await compareDocuments(
      { user: { id: ownerId }, body: { sessionIdA: "sess_partial", sessionIdB: "sess_clean" } },
      cmpRes
    );
    assert.equal(cmpRes.statusCode, 409);

    const compRes = createMockRes();
    await evaluateSessionCompliance(
      { user: { id: ownerId }, body: { sessionId: "sess_partial", jurisdiction: "IN" } },
      compRes
    );
    assert.equal(compRes.statusCode, 409);

    const negRes = createMockRes();
    await generateNegotiationDraft(
      { params: { sessionId: "sess_partial" }, user: { id: ownerId }, body: { clauseId: "C1" } },
      negRes
    );
    assert.equal(negRes.statusCode, 409);
  });

  it("normalizes statuses and builds uniform evidence reliability envelopes", () => {
    assert.equal(mapToReliabilityState("VERIFIED_EXACT"), RELIABILITY_STATES.VERIFIED);
    assert.equal(mapToReliabilityState("VERIFIED_PARTIAL"), RELIABILITY_STATES.PARTIALLY_VERIFIED);
    assert.equal(mapToReliabilityState("CONTRADICTED"), RELIABILITY_STATES.CONTRADICTED);
    assert.equal(mapToReliabilityState("JURISDICTION_UNSUPPORTED"), RELIABILITY_STATES.INSUFFICIENT_EVIDENCE);
    assert.equal(mapToReliabilityState("UNKNOWN_CUSTOM"), RELIABILITY_STATES.UNVERIFIED);

    const verifiedEnv = buildEvidenceEnvelope({
      conclusion: "Notice is 30 days",
      clauseRef: "CLAUSE_12",
      sourceExcerpt: "Either party may terminate with 30 days written notice.",
      page: 2,
      pageVerified: true,
      rawStatus: "VERIFIED_EXACT",
    });
    assert.equal(verifiedEnv.canPresentAsConfirmedFact, true);
    assert.equal(verifiedEnv.verifiedPage, 2);
    assert.equal(verifiedEnv.estimatedPage, null);

    const estEnv = buildEvidenceEnvelope({
      conclusion: "Estimated penalty",
      clauseRef: "CLAUSE_21",
      page: 4,
      pageVerified: false,
      rawStatus: "INFERRED",
    });
    assert.equal(estEnv.canPresentAsConfirmedFact, false);
    assert.equal(estEnv.verifiedPage, null);
    assert.equal(estEnv.estimatedPage, 4);
  });

  it("flags ambiguous matches when multiple similar renumbered clauses exist in revised version", () => {
    const docA = {
      documentName: "v1.pdf",
      clauses: [
        { clauseId: "C1", title: "Notice Period", clauseText: "Either party may terminate this agreement with 30 days written notice." },
      ],
    };
    const docB = {
      documentName: "v2.pdf",
      clauses: [
        { clauseId: "X1", title: "Notice Period", clauseText: "Either party may terminate this agreement with 60 days written notice." },
        { clauseId: "X2", title: "Notice Period", clauseText: "Either party may terminate this agreement with 45 days written notice." },
      ],
    };
    const diff = compareContractVersions(docA, docB, { userParty: "neutral" });
    assert.equal(diff.clauseDiffs[0].renumbered, true);
    assert.equal(diff.clauseDiffs[0].ambiguousMatch, true);
    assert.equal(diff.clauseDiffs[0].reliability.canPresentAsConfirmedFact, false);
  });

  it("produces party-aware hypothetical negotiation drafts with reliability envelopes", async () => {
    const ownerId = "user_neg";
    documentSessionService.registerSession("sess_neg", {
      ownerId,
      documentName: "Lease.pdf",
      clauses: [
        {
          clauseId: "C12",
          title: "Early Exit",
          clauseText: "Early termination requires 90 days written notice and incurs penalty ₹25,000.",
          pageNumber: 3,
        },
      ],
    });

    const tenantRes = createMockRes();
    await generateNegotiationDraft(
      { params: { sessionId: "sess_neg" }, user: { id: ownerId }, body: { clauseId: "C12", role: "tenant", strategy: "user_favorable" } },
      tenantRes
    );
    assert.equal(tenantRes.statusCode, 200);
    assert.match(tenantRes.body.draft.proposedText, /30 days/i);
    assert.equal(tenantRes.body.draft.reliability.reliability, RELIABILITY_STATES.PARTIALLY_VERIFIED);

    const landlordRes = createMockRes();
    await generateNegotiationDraft(
      { params: { sessionId: "sess_neg" }, user: { id: ownerId }, body: { clauseId: "C12", role: "landlord", strategy: "user_favorable" } },
      landlordRes
    );
    assert.equal(landlordRes.statusCode, 200);
    assert.match(landlordRes.body.draft.proposedText, /strictly enforceable upon written default/i);
  });

  it("LL-021: blocks deterministic early-exit calculations for UNVERIFIED or VERIFIED_PARTIAL rules", () => {
    const partialTwin = {
      parameters: {
        noticeWindows: [{ clauseId: "C1", days: 30, page: 1, evidenceStatus: "VERIFIED_PARTIAL" }],
        penaltyAmounts: [{ clauseId: "C2", raw: "₹20,000", value: 20000, currency: "INR", page: 2, evidenceStatus: "UNVERIFIED" }],
      },
      conflicts: [],
    };
    const res = simulateExitScenario(partialTwin, { noticeDaysProvided: 10, exitMode: "early" });
    assert.equal(res.calculable, false);
    assert.equal(res.estimatedPenalty, null);
    assert.match(res.reason, /VERIFIED_EXACT/);
  });

  it("LL-022: compliance uses CLAUSE_DETECTED / REVIEW_REQUIRED instead of PASS conclusions", () => {
    const report = evaluateCompliance({
      documentType: "Employment Agreement",
      jurisdiction: "IN",
      clauses: [
        { clauseId: "E1", title: "Notice", clauseText: "30 days written notice required." },
        { clauseId: "E2", title: "Non-Compete", clauseText: "Post-termination non-compete clause." },
      ],
    });
    assert.ok(report.checks.some((c) => c.complianceStatus === "CLAUSE_DETECTED"));
    assert.ok(report.checks.some((c) => c.complianceStatus === "REVIEW_REQUIRED"));
    assert.ok(!report.checks.some((c) => c.status === "PASS"));
  });

  it("LL-023: detects reused clause ID with unrelated content instead of blindly pairing", () => {
    const docA = {
      documentName: "v1.pdf",
      clauses: [{ clauseId: "CLAUSE_05", title: "Parking Policy", clauseText: "One covered parking slot is assigned to the tenant." }],
    };
    const docB = {
      documentName: "v2.pdf",
      clauses: [{ clauseId: "CLAUSE_05", title: "Arbitration Jurisdiction", clauseText: "All disputes shall be resolved by arbitration in Mumbai." }],
    };
    const diff = compareContractVersions(docA, docB, { userParty: "neutral" });
    assert.equal(diff.summary.removedCount, 1);
    assert.equal(diff.summary.addedCount, 1);
    assert.equal(diff.summary.modifiedCount, 0);
  });
});
