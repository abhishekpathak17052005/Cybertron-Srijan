import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractDocumentContent } from "../src/utils/ocrCleaner.js";
import { verifyClauseEvidence, verifyCopilotCitations } from "../src/services/evidenceEngine.js";

describe("LegalLens 2.0 Phase 2 — Page-Level Extraction & Evidence Proof Engine", () => {
  it("extracts plain text with explicit unverified/estimated page boundaries", async () => {
    const content = Buffer.from("Clause 1: Monthly rent is ₹25,000 payable on the 5th day of every month.");
    const result = await extractDocumentContent(content, "text/plain", "lease.txt");
    assert.equal(result.isImage, false);
    assert.equal(result.pageBoundariesVerified, false);
    assert.equal(result.extractionMethod, "plain_text_estimated_pages");
    assert.equal(result.pages.length, 1);
    assert.equal(result.pages[0].pageNumber, 1);
    assert.match(result.pages[0].text, /Monthly rent/);
  });

  it("marks image uploads as multimodal with no fabricated text pages", async () => {
    const fakeImg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const result = await extractDocumentContent(fakeImg, "image/jpeg", "scan.jpg");
    assert.equal(result.isImage, true);
    assert.equal(result.extractionMethod, "image_multimodal");
    assert.equal(result.pages.length, 0);
  });

  it("classifies exact, partial, and fabricated clauses honestly", () => {
    const pages = [
      {
        pageNumber: 1,
        text: "Clause 4: The Tenant shall pay monthly rent of ₹25,000 on or before the fifth day of each calendar month.",
      },
      {
        pageNumber: 2,
        text: "Clause 12: Either party may terminate this agreement by providing sixty days written notice prior to departure.",
      },
    ];

    const clauses = [
      {
        clauseId: "CLAUSE_04",
        title: "Monthly Rent",
        clauseText: "The Tenant shall pay monthly rent of ₹25,000 on or before the fifth day of each calendar month.",
        pageNumber: 9, // intentionally wrong input page — engine should correct to verified page 1
      },
      {
        clauseId: "CLAUSE_12",
        title: "Termination Notice",
        clauseText: "Either party may terminate with sixty days written notice prior to exit.",
        pageNumber: 2,
      },
      {
        clauseId: "CLAUSE_99",
        title: "Fabricated Clause",
        clauseText: "Tenant agrees to transfer ownership of Mars colony spacecraft upon default.",
        pageNumber: 5,
      },
    ];

    const { verifiedClauses, evidenceSummary } = verifyClauseEvidence(clauses, pages, {
      isImage: false,
      pageBoundariesVerified: true,
    });

    assert.equal(verifiedClauses[0].evidence.status, "VERIFIED_EXACT");
    assert.equal(verifiedClauses[0].evidence.verifiedPage, 1);
    assert.equal(verifiedClauses[0].evidence.pageVerified, true);
    assert.ok(verifiedClauses[0].evidence.excerpt);

    assert.equal(verifiedClauses[1].evidence.status, "VERIFIED_PARTIAL");
    assert.equal(verifiedClauses[1].evidence.verifiedPage, 2);

    assert.equal(verifiedClauses[2].evidence.status, "UNVERIFIED");
    assert.equal(verifiedClauses[2].evidence.verifiedPage, null);
    assert.equal(verifiedClauses[2].evidence.pageVerified, false);

    assert.equal(evidenceSummary.verifiedExact, 1);
    assert.equal(evidenceSummary.verifiedPartial, 1);
    assert.equal(evidenceSummary.unverified, 1);
    assert.equal(evidenceSummary.pageBoundariesVerified, true);
  });

  it("labels image-extracted clauses honestly without claiming text cross-check", () => {
    const { verifiedClauses, evidenceSummary } = verifyClauseEvidence(
      [{ clauseId: "SEC_01", title: "Candidate Name", clauseText: "Abhishek Pathak", pageNumber: 1 }],
      [],
      { isImage: true, pageBoundariesVerified: true }
    );
    assert.equal(verifiedClauses[0].evidence.status, "IMAGE_EXTRACTED");
    assert.equal(verifiedClauses[0].evidence.pageVerified, false);
    assert.equal(evidenceSummary.imageExtracted, 1);
  });

  it("verifies grounded copilot citations and flags insufficient evidence", () => {
    const grounded = verifyCopilotCitations(
      "You must give 60 days written notice before termination [Cl. 12].",
      [
        {
          clauseId: "CLAUSE_12",
          title: "Termination",
          clauseText: "Either party may terminate with 60 days written notice.",
          pageNumber: 5,
          evidence: { status: "VERIFIED_EXACT", verifiedPage: 5, pageVerified: true, excerpt: "60 days written notice" },
        },
      ],
      [],
      { pageBoundariesVerified: true }
    );
    assert.equal(grounded.evidenceAssessment.confidence, "HIGH");
    assert.equal(grounded.evidenceAssessment.insufficientEvidence, false);
    assert.equal(grounded.citations[0].supportedBySource, true);

    const empty = verifyCopilotCitations("Some unsupported claim", [], []);
    assert.equal(empty.evidenceAssessment.confidence, "INSUFFICIENT_EVIDENCE");
    assert.equal(empty.evidenceAssessment.insufficientEvidence, true);
  });
});
