import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import {
  prepareTextForExternalAI,
  enforceImagePrivacyGate,
  sanitizeClausesForExternalAI,
} from "../src/services/aiPrivacyLayer.js";
import { verifyClauseEvidence, verifyCopilotCitations } from "../src/services/evidenceEngine.js";
import { buildContractDigitalTwin, simulateExitScenario } from "../src/services/digitalTwinEngine.js";
import { calculateAuthenticityScore } from "../src/utils/authenticityScorer.js";
import { extractStatutoryQR } from "../src/services/qrScannerService.js";
import { validateProductionSecrets } from "../src/config/secrets.js";
import { generateActionToken, verifyActionToken } from "../src/utils/tokenGenerator.js";
import {
  generateIntegrityReceipt,
  verifyIntegrityReceipt,
} from "../src/services/securityScannerService.js";
import {
  checkOwnerDuplicateHash,
  deleteOwnerSessionHashes,
  _resetOwnerHashRegistry,
} from "../src/services/forensicMetadataService.js";

describe("LegalLens 2.0 Phase 9 — Critical Remediation & Trust Engineering", () => {
  beforeEach(() => {
    _resetOwnerHashRegistry();
  });

  // LL-001: Comprehensive PII Protection
  it("LL-001: redacts Aadhaar, PAN, email, phone, and IFSC across text and clause arrays", () => {
    const raw =
      "Tenant Aadhaar 2345 6789 0123, PAN ABCDE1234F, email tenant@example.com, phone +91 9876543210, IFSC SBIN0001234.";
    const prep = prepareTextForExternalAI(raw, { redactPii: true });

    assert.equal(prep.piiScan.redactionApplied, true);
    assert.ok(prep.piiScan.totalFound >= 5, `Expected >=5 PII matches, got ${prep.piiScan.totalFound}`);
    assert.doesNotMatch(prep.safeText, /2345 6789 0123/);
    assert.doesNotMatch(prep.safeText, /ABCDE1234F/);
    assert.doesNotMatch(prep.safeText, /tenant@example\.com/);
    assert.doesNotMatch(prep.safeText, /9876543210/);
    assert.doesNotMatch(prep.safeText, /SBIN0001234/);

    const sanitizedClauses = sanitizeClausesForExternalAI(
      [{ clauseId: "C1", clauseText: raw, plainLanguage: "Contact tenant@example.com" }],
      { redactPii: true }
    );
    assert.doesNotMatch(sanitizedClauses[0].clauseText, /ABCDE1234F/);
    assert.doesNotMatch(sanitizedClauses[0].plainLanguage, /tenant@example\.com/);
  });

  it("LL-001: blocks unredacted raw image transmission in protected mode without explicit consent", () => {
    const blocked = enforceImagePrivacyGate({
      isImage: true,
      redactPii: true,
      allowUnredactedImageAI: false,
    });
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.reason && blocked.reason.length > 10);

    const consented = enforceImagePrivacyGate({
      isImage: true,
      redactPii: true,
      allowUnredactedImageAI: true,
    });
    assert.equal(consented.allowed, true);

    const pdf = enforceImagePrivacyGate({
      isImage: false,
      redactPii: true,
      allowUnredactedImageAI: false,
    });
    assert.equal(pdf.allowed, true);
  });

  // LL-002: Evidence Proof Engine 2.0
  it("LL-002: rejects fabricated tail after matching prefix and detects numerical/negation contradictions", () => {
    const pages = [
      {
        pageNumber: 2,
        text: "Clause 12: Either party may terminate this agreement with 30 days written notice. Early exit penalty is ₹20,000. Subletting is not permitted without written consent.",
      },
    ];

    const clauses = [
      {
        clauseId: "C_EXACT",
        title: "Exact notice",
        clauseText: "Either party may terminate this agreement with 30 days written notice.",
      },
      {
        clauseId: "C_PREFIX_FAB",
        title: "Fabricated tail",
        clauseText:
          "Either party may terminate this agreement with 30 days written notice and the landlord shall pay ₹5,00,000 relocation bonus immediately.",
      },
      {
        clauseId: "C_MONEY_FLIP",
        title: "Changed penalty",
        clauseText: "Early exit penalty is ₹50,000.",
      },
      {
        clauseId: "C_DAYS_FLIP",
        title: "Changed notice",
        clauseText: "Either party may terminate this agreement with 90 days written notice.",
      },
      {
        clauseId: "C_NEG_FLIP",
        title: "Negation flip",
        clauseText: "Subletting is permitted without written consent.",
      },
    ];

    const { verifiedClauses } = verifyClauseEvidence(clauses, pages, {
      isImage: false,
      pageBoundariesVerified: true,
    });

    const byId = Object.fromEntries(verifiedClauses.map((c) => [c.clauseId, c.evidence]));
    assert.equal(byId.C_EXACT.status, "VERIFIED_EXACT");
    assert.notEqual(byId.C_PREFIX_FAB.status, "VERIFIED_EXACT");
    assert.equal(byId.C_MONEY_FLIP.status, "CONTRADICTED");
    assert.equal(byId.C_DAYS_FLIP.status, "CONTRADICTED");
    assert.equal(byId.C_NEG_FLIP.status, "CONTRADICTED");
  });

  it("LL-002: separates retrieved clause authenticity from unsupported AI answer", () => {
    const retrieved = [
      {
        clauseId: "CLAUSE_04",
        title: "Rent Payment",
        clauseText: "Monthly rent of ₹25,000 is payable on or before the 5th day of each month.",
        evidence: { status: "VERIFIED_EXACT", verifiedPage: 1, pageVerified: true },
      },
    ];

    const res = verifyCopilotCitations(
      "The tenant is entitled to free international flight tickets and ₹90,000 wellness reimbursement.",
      retrieved,
      [],
      { isImage: false, pageBoundariesVerified: true }
    );

    assert.equal(res.evidenceAssessment.insufficientEvidence, false);
    assert.equal(res.citations[0].claimStatus, "CONTRADICTED");
    assert.equal(res.citations[0].supportedBySource, false);

    const unrelated = verifyCopilotCitations(
      "The company office cafeteria serves complimentary espresso and herbal tea every Friday morning.",
      retrieved,
      [],
      { isImage: false, pageBoundariesVerified: true }
    );
    assert.equal(unrelated.evidenceAssessment.insufficientEvidence, true);
    assert.equal(unrelated.evidenceAssessment.confidence, "INSUFFICIENT_EVIDENCE");
  });

  // LL-004: Conflict-Aware Contract Reasoning
  it("LL-004: refuses definitive calculation on conflicting rules and provides conditional alternatives", () => {
    const conflictingClauses = [
      {
        clauseId: "CLAUSE_12",
        title: "Termination Notice",
        clauseText: "Either party may terminate early with 30 days written notice.",
        pageNumber: 3,
      },
      {
        clauseId: "CLAUSE_21",
        title: "Early Exit Penalty",
        clauseText: "Early termination requires 90 days written notice and incurs a penalty of ₹25,000.",
        pageNumber: 7,
      },
    ];

    const twin = buildContractDigitalTwin(conflictingClauses, { documentType: "Rental Agreement" });
    const sim = simulateExitScenario(twin, { noticeDaysProvided: 15, exitMode: "early" });

    assert.equal(sim.calculable, false);
    assert.equal(sim.ambiguous, true);
    assert.ok(Array.isArray(sim.conflicts) && sim.conflicts.length >= 1);
    assert.ok(Array.isArray(sim.conditionalAlternatives) && sim.conditionalAlternatives.length >= 2);
  });

  it("LL-004: mutual agreement requires explicit waiver to assume zero penalty", () => {
    const clauses = [
      {
        clauseId: "CLAUSE_12",
        title: "Exit",
        clauseText: "Early termination requires 60 days written notice with an exit penalty of ₹20,000.",
        pageNumber: 2,
      },
    ];
    const twin = buildContractDigitalTwin(clauses, { documentType: "Rental Agreement" });

    const withoutWaiver = simulateExitScenario(twin, {
      noticeDaysProvided: 0,
      exitMode: "mutual",
      explicitWaiver: false,
    });
    assert.equal(withoutWaiver.calculable, false);

    const withWaiver = simulateExitScenario(twin, {
      noticeDaysProvided: 0,
      exitMode: "mutual",
      explicitWaiver: true,
    });
    assert.equal(withWaiver.calculable, true);
    assert.equal(withWaiver.estimatedPenalty, 0);
    assert.equal(withWaiver.hypotheticalAssumption, true);
  });

  // LL-005: Honest Document Authenticity Verification
  it("LL-005: never claims registry verification or PASS on unknown layers and avoids fabricated stamp duty", async () => {
    const qrResult = await extractStatutoryQR(null, "application/pdf", "draft.pdf", "Simple draft agreement without stamp.");
    assert.equal(qrResult.verified, false);
    assert.equal(qrResult.stampAmountPaid, null);
    assert.notEqual(qrResult.stampAmountPaid, "₹500");

    const score = calculateAuthenticityScore(
      { elaPassed: null, tamperAlert: false },
      { qrDetected: true, certificateNumber: "IN-MH1234567890", verified: false, verificationStatus: "QR_DECODED" },
      { chronologyCheck: { isChronologicallySound: null }, executionHealth: { witnessCount: null } }
    );

    assert.notEqual(score.verdict, "VERIFIED_VALID");
    assert.ok(score.evidenceStates.includes("REGISTRY_UNAVAILABLE"));
    assert.ok(score.evidenceStates.includes("QR_DECODED"));
    const chronoBadge = score.badges.find((b) => b.label === "Chronological Sequence");
    const witnessBadge = score.badges.find((b) => b.label === "Witness Verification");
    assert.equal(chronoBadge.status, "WARN");
    assert.equal(witnessBadge.status, "WARN");
  });

  // LL-009: Cryptography & Secret Management
  it("LL-009: enforces strong production secrets and rejects legacy/tampered/wrong-scope action tokens", () => {
    const prevEnv = process.env.NODE_ENV;
    const prevJwt = process.env.JWT_SECRET;
    try {
      process.env.NODE_ENV = "production";
      delete process.env.JWT_SECRET;
      assert.throws(() => validateProductionSecrets(), /JWT_SECRET/);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevJwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevJwt;
    }

    const validToken = generateActionToken("task_123", "done");
    assert.equal(verifyActionToken("task_123", "done", validToken), true);
    assert.equal(verifyActionToken("task_123", "snooze", validToken), false);
    assert.equal(verifyActionToken("task_999", "done", validToken), false);

    // Reject legacy non-expiring hex token
    const legacyHex = crypto.randomBytes(16).toString("hex");
    assert.equal(verifyActionToken("task_123", "done", legacyHex), false);

    // Verify integrity receipt signature & tamper detection
    const receipt = generateIntegrityReceipt({
      sessionId: "sess_test",
      fileName: "contract.pdf",
      sha256: "abc123",
      fileSizeBytes: 1024,
      detectedType: "application/pdf",
      authenticityScore: 60,
      promptInjectionStatus: "CLEAN",
      piiRedactedCount: 2,
    });
    assert.equal(verifyIntegrityReceipt(receipt), true);
    assert.equal(verifyIntegrityReceipt({ ...receipt, piiRedactedCount: 99 }), false);
  });

  // LL-010: Data Lifecycle & Hash Registry Purge
  it("LL-010: deletes owner session hashes cleanly on session purge without affecting other sessions", () => {
    const hashA = "aaaa1111";
    const hashB = "bbbb2222";
    checkOwnerDuplicateHash("user_1", hashA, "sess_a");
    checkOwnerDuplicateHash("user_1", hashB, "sess_b");

    const removed = deleteOwnerSessionHashes("user_1", "sess_a");
    assert.equal(removed, 1);

    const dupA = checkOwnerDuplicateHash("user_1", hashA, "sess_new");
    assert.equal(dupA.isDuplicate, false);

    const dupB = checkOwnerDuplicateHash("user_1", hashB, "sess_new_2");
    assert.equal(dupB.isDuplicate, true);
    assert.equal(dupB.previousSessionId, "sess_b");
  });
});
