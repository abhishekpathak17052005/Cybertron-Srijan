import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  generateClauseNegotiation,
  buildNegotiationPlaybook,
} from "../src/services/negotiationService.js";
import {
  generateNegotiationDraft,
  generateNegotiationPlaybookController,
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

describe("LegalLens 2.0 Phase 12 — AI Contract Negotiation Copilot", () => {
  beforeEach(() => {
    documentSessionService._resetDocumentSessions();
  });

  it("generates 3 strategies, isolates hypothetical evidence, and never mutates the original contract", async () => {
    const originalText = "Early termination requires 90 days written notice and incurs penalty ₹25,000.";
    const doc = {
      documentName: "Lease.pdf",
      clauses: [
        {
          clauseId: "CLAUSE_12",
          title: "Early Exit",
          clauseText: originalText,
          riskLevel: "HIGH",
          pageNumber: 3,
          connectedClauses: ["CLAUSE_21"],
          evidence: { status: "VERIFIED_EXACT", verifiedPage: 3, pageVerified: true },
        },
        {
          clauseId: "CLAUSE_21",
          title: "Liquidated Damages",
          clauseText: "Early exit penalty of ₹25,000 applies unless waived.",
          riskLevel: "HIGH",
          pageNumber: 6,
          evidence: { status: "VERIFIED_EXACT", verifiedPage: 6, pageVerified: true },
        },
      ],
    };

    const result = await generateClauseNegotiation({
      doc,
      clauseId: "CLAUSE_12",
      profile: { role: "tenant", strategy: "user_favorable", objectives: ["shorter notice"] },
      useGemini: false,
    });

    assert.equal(result.hypothetical, true);
    assert.ok(result.draft.alternatives.conservative.wording);
    assert.ok(result.draft.alternatives.balanced.wording);
    assert.ok(result.draft.alternatives.user_favorable.wording);
    // CRITICAL: Proposed wording must NEVER inherit VERIFIED_EXACT
    assert.equal(result.draft.originalEvidenceStatus, "VERIFIED_EXACT");
    assert.equal(result.draft.proposedEvidenceStatus, "HYPOTHETICAL_DRAFT");
    assert.equal(result.draft.reliability.canPresentAsConfirmedFact, false);
    // Dependency intelligence flags CLAUSE_21 as needing corresponding amendment
    assert.deepEqual(result.draft.missingCorrespondingAmendments, ["CLAUSE_21"]);
    // Original doc text untouched
    assert.equal(doc.clauses[0].clauseText, originalText);

    // Multi-clause amendment evaluation resolves missing amendment flag
    const multi = await generateClauseNegotiation({
      doc,
      clauseId: "CLAUSE_12",
      profile: { role: "tenant", strategy: "balanced" },
      amendments: [{ clauseId: "CLAUSE_21", proposedText: "Penalty waived upon 45 days notice." }],
      useGemini: false,
    });
    assert.equal(multi.draft.appliedAmendmentCount, 2);
    assert.deepEqual(multi.draft.missingCorrespondingAmendments, []);
  });

  it("enforces owner isolation (403), partial-purge block (409), and exports playbook JSON", async () => {
    const ownerId = "user_p12";
    const sessionId = "sess_p12";
    documentSessionService.registerSession(sessionId, {
      ownerId,
      documentName: "Contract.pdf",
      clauses: [
        {
          clauseId: "C1",
          title: "Termination",
          clauseText: "90 days notice required.",
          riskLevel: "HIGH",
        },
      ],
    });
    documentSessionService.registerSession("sess_p12_partial", {
      ownerId,
      documentName: "Partial.pdf",
      clauses: [],
      purgeIncomplete: true,
    });

    // Cross-user rejected (403)
    const forbid = createMockRes();
    await generateNegotiationPlaybookController(
      { params: { sessionId }, user: { id: "other" }, body: { profile: {}, acceptedDrafts: [] } },
      forbid
    );
    assert.equal(forbid.statusCode, 403);

    // Partial purge rejected (409)
    const partial = createMockRes();
    await generateNegotiationPlaybookController(
      { params: { sessionId: "sess_p12_partial" }, user: { id: ownerId }, body: { profile: {}, acceptedDrafts: [] } },
      partial
    );
    assert.equal(partial.statusCode, 409);

    // Valid draft + playbook export
    const draftRes = createMockRes();
    await generateNegotiationDraft(
      { params: { sessionId }, user: { id: ownerId }, body: { clauseId: "C1", role: "employer", strategy: "balanced" } },
      draftRes
    );
    assert.equal(draftRes.statusCode, 200);
    assert.equal(draftRes.body.draft.role, "employer");

    const playRes = createMockRes();
    await generateNegotiationPlaybookController(
      {
        params: { sessionId },
        user: { id: ownerId },
        body: { profile: { role: "employer", objectives: ["fair cure period"] }, acceptedDrafts: [draftRes.body.draft] },
      },
      playRes
    );
    assert.equal(playRes.statusCode, 200);
    assert.equal(playRes.body.playbook.hypothetical, true);
    assert.equal(playRes.body.playbook.summary.totalAmendments, 1);
  });

  it("buildNegotiationPlaybook marks all amendments as HYPOTHETICAL_DRAFT requiring legal review", () => {
    const pb = buildNegotiationPlaybook({
      doc: {
        documentName: "NDA.pdf",
        clauses: [{ clauseId: "N1", title: "Term", clauseText: "Confidentiality applies for 24 months." }],
      },
      profile: { role: "freelancer", objectives: ["narrow scope"] },
      acceptedDrafts: [{ clauseId: "N1", proposedText: "Limited to 12 months." }],
    });
    assert.equal(pb.amendments[0].originalText, "Confidentiality applies for 24 months.");
    assert.equal(pb.amendments[0].evidenceStatus, "HYPOTHETICAL_DRAFT");
    assert.equal(pb.amendments[0].requiresLegalReview, true);
    assert.match(pb.disclaimer, /original contract is unmodified/i);
  });
});
