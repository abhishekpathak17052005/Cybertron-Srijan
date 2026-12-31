import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import collectionService from "../src/services/collectionService.js";
import {
  buildKnowledgeGraph,
  propagateHypotheticalAmendment,
} from "../src/services/knowledgeGraphService.js";
import {
  generateClauseNegotiation,
  buildNegotiationPlaybook,
} from "../src/services/negotiationService.js";
import { queryCollectionCopilot } from "../src/controllers/collectionController.js";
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

describe("LegalLens 2.0 Phase 13 — Cross-Document Legal Knowledge Graph", () => {
  beforeEach(() => {
    documentSessionService._resetDocumentSessions();
    collectionService._resetCollections();
  });

  it("LL-028/LL-029/LL-031: rejects unknown amendment IDs, resolves playbook originals server-side, checks all dependencies", async () => {
    const doc = {
      documentName: "Master.pdf",
      clauses: [
        { clauseId: "C1", title: "Notice", clauseText: "60 days notice.", connectedClauses: ["C2"] },
        { clauseId: "C2", title: "Penalty", clauseText: "₹25,000 penalty." },
        { clauseId: "C3", title: "Deposit", clauseText: "₹50,000 deposit.", connectedClauses: ["C4"] },
        { clauseId: "C4", title: "Refund", clauseText: "Refund in 30 days." },
      ],
    };

    // Unknown amendment clauseId rejected with 400
    await assert.rejects(
      () =>
        generateClauseNegotiation({
          doc,
          clauseId: "C1",
          amendments: [{ clauseId: "DOES_NOT_EXIST", proposedText: "bad" }],
          useGemini: false,
        }),
      (err) => err.statusCode === 400
    );

    // Dependencies checked across ALL amendments (C1 -> C2 and C3 -> C4)
    const multi = await generateClauseNegotiation({
      doc,
      clauseId: "C1",
      amendments: [{ clauseId: "C3", proposedText: "Deposit ₹40,000." }],
      useGemini: false,
    });
    assert.ok(multi.draft.missingCorrespondingAmendments.includes("C2"));
    assert.ok(multi.draft.missingCorrespondingAmendments.includes("C4"));

    // Playbook ignores spoofed client originalText and resolves from backend session
    const pb = buildNegotiationPlaybook({
      doc,
      profile: { role: "tenant" },
      acceptedDrafts: [{ clauseId: "C1", originalText: "SPOOFED_TEXT", proposedText: "30 days notice." }],
    });
    assert.equal(pb.amendments[0].originalText, "60 days notice.");
  });

  it("enforces collection ownership (403), detects cross-doc conflicts without assuming override, and deduplicates obligations", () => {
    documentSessionService.registerSession("s_master", {
      ownerId: "user_a",
      documentName: "Master_Lease.pdf",
      clauses: [
        {
          clauseId: "C12",
          title: "Termination Notice",
          clauseText: "Either party may terminate with 30 days written notice.",
          obligations: { assignedTo: "Tenant", action: "Give written notice before vacating" },
          evidence: { status: "VERIFIED_EXACT", verifiedPage: 2, pageVerified: true },
        },
        {
          clauseId: "C21",
          title: "Early Exit Penalty",
          clauseText: "Early exit penalty is ₹20,000.",
          evidence: { status: "VERIFIED_EXACT", verifiedPage: 4, pageVerified: true },
        },
      ],
    });

    documentSessionService.registerSession("s_amend", {
      ownerId: "user_a",
      documentName: "Amendment_1.pdf",
      clauses: [
        {
          clauseId: "A1",
          title: "Updated Termination",
          clauseText: "This clause amends Master_Lease and requires 90 days written notice.",
          obligations: { assignedTo: "Tenant", action: "Give written notice before vacating" },
          evidence: { status: "VERIFIED_EXACT", verifiedPage: 1, pageVerified: true },
        },
        {
          clauseId: "A2",
          title: "Updated Penalty",
          clauseText: "Early exit penalty is ₹50,000.",
          evidence: { status: "VERIFIED_EXACT", verifiedPage: 1, pageVerified: true },
        },
      ],
    });

    // Cross-user cannot add another user's session to a collection
    assert.throws(
      () => collectionService.createCollection({ ownerId: "user_b", name: "Stolen", documents: ["s_master"] }),
      (err) => err.statusCode === 403
    );

    const col = collectionService.createCollection({
      ownerId: "user_a",
      name: "Lease Package",
      documents: [
        { sessionId: "s_master", role: "master_agreement" },
        { sessionId: "s_amend", role: "amendment" },
      ],
    });

    const data = collectionService.getAuthorizedCollection(col.collectionId, "user_a");
    const graph = buildKnowledgeGraph(data.documents);

    assert.equal(graph.stats.documentCount, 2);
    assert.equal(graph.conflicts.length, 2);
    assert.ok(graph.conflicts.some((c) => c.type === "CROSS_DOC_NOTICE_CONFLICT" && c.precedenceConfirmed === false));
    assert.ok(graph.conflicts.some((c) => c.type === "CROSS_DOC_PENALTY_CONFLICT"));
    // Duplicate obligation text deduplicated across master + amendment
    assert.equal(graph.timeline.length, 1);
    assert.ok(graph.edges.some((e) => e.relation === "CONTRADICTS"));
    assert.ok(graph.edges.some((e) => e.relation === "SUPERSEDES" || e.relation === "AMENDS"));

    // Hypothetical propagation reduces conflict when amendment aligns notice to 30 days
    const prop = propagateHypotheticalAmendment(data.documents, {
      sessionId: "s_amend",
      clauseId: "A1",
      proposedText: "Early termination requires 30 days written notice.",
    });
    assert.equal(prop.hypothetical, true);
    assert.equal(prop.afterConflicts, 1);
    assert.equal(prop.conflictDelta, -1);
    // Original session untouched
    assert.match(documentSessionService.getSession("s_amend").clauses[0].clauseText, /90 days/);
  });

  it("prunes purged/partially purged sessions from collections and grounds copilot queries with citations", async () => {
    documentSessionService.registerSession("s_ok", {
      ownerId: "u1",
      documentName: "MSA.pdf",
      clauses: [{ clauseId: "C1", title: "Payment", clauseText: "Invoices payable within 30 days." }],
    });
    documentSessionService.registerSession("s_tmp", {
      ownerId: "u1",
      documentName: "SOW.pdf",
      clauses: [{ clauseId: "S1", title: "Fees", clauseText: "Monthly fee ₹50,000." }],
    });

    const col = collectionService.createCollection({
      ownerId: "u1",
      name: "Client Pack",
      documents: ["s_ok", "s_tmp"],
    });

    // Query returns citation with document name + clauseId
    const qRes = createMockRes();
    await queryCollectionCopilot(
      { params: { collectionId: col.collectionId }, user: { id: "u1" }, body: { question: "invoices payable" } },
      qRes
    );
    assert.equal(qRes.statusCode, 200);
    assert.equal(qRes.body.insufficientEvidence, false);
    assert.equal(qRes.body.citations[0].documentName, "MSA.pdf");

    // Purge s_tmp — collection automatically prunes it
    documentSessionService.deleteSession("s_tmp");
    const refreshed = collectionService.getAuthorizedCollection(col.collectionId, "u1");
    assert.equal(refreshed.documents.length, 1);
  });

  it("LL-032/033/034/035/038: blocks broadcast amends, checks scope & currency, keeps distinct deadlines, guarantees no dangling edges", () => {
    const rental = {
      sessionId: "d_rent",
      documentName: "Apartment_Rental.pdf",
      documentType: "Rental Agreement",
      clauses: [
        {
          clauseId: "R1",
          title: "Notice",
          clauseText: "Either party may terminate with 30 days written notice.",
          deadline: "2026-06-01",
          obligations: { assignedTo: "Tenant", action: "Pay monthly fee" },
        },
        {
          clauseId: "R2",
          title: "Penalty",
          clauseText: "Early exit penalty is ₹20,000.",
        },
      ],
    };
    const employment = {
      sessionId: "d_emp",
      documentName: "Offer_Letter.pdf",
      documentType: "Employment Agreement",
      clauses: [
        {
          clauseId: "E1",
          title: "Termination Notice",
          clauseText: "This clause amends an unspecified document and requires 60 days termination notice.",
          deadline: "2026-09-01",
          obligations: { assignedTo: "Tenant", action: "Pay monthly fee" },
        },
      ],
    };

    const g = buildKnowledgeGraph([rental, employment]);
    // LL-032: No broadcast AMENDS edge created to Apartment_Rental.pdf!
    assert.equal(g.edges.filter((e) => e.relation === "AMENDS" || e.relation === "SUPERSEDES").length, 0);
    assert.ok(g.warnings.some((w) => w.type === "UNRESOLVED_REFERENCE"));
    // LL-033: Different scopes (rental vs employment) classified DIFFERENT_SCOPE, NOT CONTRADICTS edge!
    assert.ok(g.conflicts.some((c) => c.classification === "DIFFERENT_SCOPE"));
    assert.equal(g.edges.filter((e) => e.relation === "CONTRADICTS").length, 0);
    // LL-034: Distinct deadlines preserved (NOT discarded as duplicate!)
    assert.equal(g.timeline.length, 2);
    // LL-038: Zero dangling edges
    const ids = new Set(g.nodes.map((n) => n.id));
    assert.ok(g.edges.every((e) => ids.has(e.source) && ids.has(e.target)));

    // Unknown clauseId rejected on propagation (400)
    assert.throws(
      () => propagateHypotheticalAmendment([rental], { sessionId: "d_rent", clauseId: "MISSING", proposedText: "x" }),
      (err) => err.statusCode === 400
    );
  });
});
