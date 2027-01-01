import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  sanitizeMetadataForExternalAI,
  sanitizeClausesForExternalAI,
} from "../src/services/aiPrivacyLayer.js";
import {
  decomposeAnswerClaims,
  verifyAnswerClaims,
  verifyCopilotCitations,
} from "../src/services/evidenceEngine.js";
import {
  buildContractDigitalTwin,
  simulateExitScenario,
} from "../src/services/digitalTwinEngine.js";
import {
  registerMemoryTasks,
  handleAction,
  _resetMemoryTasks,
} from "../src/controllers/taskController.js";
import { generateActionToken } from "../src/utils/tokenGenerator.js";
import {
  purgeDocumentSession,
  _resetSessionCache,
} from "../src/controllers/analyzeController.js";
import documentSessionService from "../src/services/documentSessionService.js";

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
    send(data) {
      this.body = data;
      return this;
    },
  };
  return res;
}

describe("LegalLens 2.0 Phase 9.1 — Independent Audit Remediation", () => {
  beforeEach(() => {
    _resetMemoryTasks();
    _resetSessionCache();
    documentSessionService._resetDocumentSessions();
  });

  // LL-011 / LL-012: Reliable Document Purge
  it("LL-011/LL-012: completes purge cleanly and emits receipt; returns 404 on repeated purge", async () => {
    const ownerId = "user_purge_ok";
    const sessionId = "sess_purge_ok";
    documentSessionService.registerSession(sessionId, {
      ownerId,
      documentName: "lease.pdf",
      documentType: "Rental Agreement",
      rawText: "Sample lease text.",
      clauses: [],
      tasks: [],
    });

    const req = { params: { sessionId }, user: { id: ownerId } };
    const res = createMockRes();
    await purgeDocumentSession(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.ok(res.body.receipt?.signature, "Expected signed purge receipt");
    assert.ok(Array.isArray(res.body.clearedStores) && res.body.clearedStores.includes("documentSession"));

    // Repeating purge after complete deletion returns 404
    const res2 = createMockRes();
    await purgeDocumentSession(req, res2);
    assert.equal(res2.statusCode, 404);
  });

  // LL-013: Complete AI Input Privacy (nested metadata, filenames, clause titles, obligations)
  it("LL-013: redacts PII from nested metadata, filenames, obligation text and drops sensitive keys", () => {
    const dirtyMeta = {
      filename: "lease_PAN_ABCDE1234F_phone_9876543210.pdf",
      details: "Holder Aadhaar 2345 6789 0123 email secret@example.com",
      rawPayload: "SHOULD_BE_STRIPPED",
      ownerId: "user_secret_id",
      nested: { note: "Refund to IFSC SBIN0001234" },
    };

    const clean = sanitizeMetadataForExternalAI(dirtyMeta, { redactPii: true });
    assert.doesNotMatch(JSON.stringify(clean), /ABCDE1234F/);
    assert.doesNotMatch(JSON.stringify(clean), /9876543210/);
    assert.doesNotMatch(JSON.stringify(clean), /2345 6789 0123/);
    assert.doesNotMatch(JSON.stringify(clean), /secret@example\.com/);
    assert.doesNotMatch(JSON.stringify(clean), /SBIN0001234/);
    assert.equal(clean.rawPayload, undefined);
    assert.equal(clean.ownerId, undefined);

    const clauses = sanitizeClausesForExternalAI(
      [
        {
          clauseId: "C1",
          title: "Notice for ABCDE1234F",
          clauseText: "Send notice to legal@example.com",
          obligations: { action: "Call 9876543210 before exit" },
        },
      ],
      { redactPii: true }
    );
    assert.doesNotMatch(clauses[0].title, /ABCDE1234F/);
    assert.doesNotMatch(clauses[0].clauseText, /legal@example\.com/);
    assert.doesNotMatch(clauses[0].obligations.action, /9876543210/);
  });

  // LL-014: Claim-Level Evidence Verification
  it("LL-014: decomposes mixed supported and fabricated claims without marking entire answer VERIFIED_EXACT", () => {
    const clauses = [
      {
        clauseId: "CLAUSE_12",
        title: "Termination Notice",
        clauseText: "Either party may terminate this agreement with 60 days written notice.",
        pageNumber: 3,
        evidence: { status: "VERIFIED_EXACT", verifiedPage: 3, pageVerified: true },
      },
    ];

    const answer =
      "Either party may terminate this agreement with 60 days written notice. The landlord will also gift the tenant a luxury sports car upon departure.";

    const claims = decomposeAnswerClaims(answer);
    assert.equal(claims.length, 2);

    const verified = verifyAnswerClaims(answer, clauses);
    assert.equal(verified[0].status, "VERIFIED_EXACT");
    assert.equal(verified[1].status, "UNVERIFIED");
    assert.equal(verified[1].supportedBySource, false);

    const check = verifyCopilotCitations(answer, clauses, [], {
      isImage: false,
      pageBoundariesVerified: true,
    });
    assert.notEqual(check.citations[0].claimStatus, "VERIFIED_EXACT");
    assert.equal(check.evidenceAssessment.confidence, "MIXED");
    assert.ok(check.claims.length === 2);
  });

  // LL-015 & LL-018: Simulator Evidence Integrity & Conditional Alternative Formulas
  it("LL-015/LL-018: rejects contradicted rules, invalid inputs, and includes formulas in conditional alternatives", () => {
    const badTwin = {
      parameters: {
        noticeWindows: [{ clauseId: "C1", days: 30, page: 1, evidenceStatus: "CONTRADICTED" }],
        penaltyAmounts: [{ clauseId: "C2", raw: "₹20,000", value: 20000, currency: "INR", page: 2, evidenceStatus: "VERIFIED_EXACT" }],
      },
      conflicts: [],
    };
    const rejected = simulateExitScenario(badTwin, { noticeDaysProvided: 10, exitMode: "early" });
    assert.equal(rejected.calculable, false);
    assert.match(rejected.reason, /CONTRADICTED/);

    const invalidInput = simulateExitScenario(badTwin, { noticeDaysProvided: -5, exitMode: "early" });
    assert.equal(invalidInput.calculable, false);

    const conflictTwin = buildContractDigitalTwin([
      { clauseId: "C12", title: "Notice A", clauseText: "Terminate with 30 days written notice.", pageNumber: 2 },
      { clauseId: "C21", title: "Notice B", clauseText: "Early termination requires 90 days notice and penalty ₹25,000.", pageNumber: 5 },
    ]);
    const ambiguous = simulateExitScenario(conflictTwin, { noticeDaysProvided: 15, exitMode: "early" });
    assert.equal(ambiguous.calculable, false);
    assert.equal(ambiguous.ambiguous, true);
    assert.ok(ambiguous.conditionalAlternatives.length >= 2);
    for (const alt of ambiguous.conditionalAlternatives) {
      assert.ok(typeof alt.formula === "string" && alt.formula.length > 0, "Each alternative must include formula");
    }
  });

  // LL-017: Reminder Security (replay, expiry, concurrent single-use)
  it("LL-017: enforces expiry (410) and single-use replay protection (409) for done action", async () => {
    const expiredId = "task_expired_1";
    const expiredToken = generateActionToken(expiredId, "done");
    registerMemoryTasks([
      {
        _id: expiredId,
        sessionId: "sess_1",
        ownerId: "user_1",
        status: "PENDING",
        task: { title: "Expired task" },
        expiresAt: new Date(Date.now() - 60_000),
      },
    ]);

    const expRes = createMockRes();
    await handleAction({ query: { taskId: expiredId, action: "done", token: expiredToken } }, expRes);
    assert.equal(expRes.statusCode, 410);

    // Active task: first "done" succeeds (200), replay returns 409
    const activeId = "task_active_1";
    const activeToken = generateActionToken(activeId, "done");
    registerMemoryTasks([
      {
        _id: activeId,
        sessionId: "sess_1",
        ownerId: "user_1",
        status: "PENDING",
        task: { title: "Serve 60-day notice" },
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    ]);

    const res1 = createMockRes();
    const res2 = createMockRes();
    await Promise.all([
      handleAction({ query: { taskId: activeId, action: "done", token: activeToken } }, res1),
      handleAction({ query: { taskId: activeId, action: "done", token: activeToken } }, res2),
    ]);
    const codes = [res1.statusCode, res2.statusCode].sort();
    assert.deepEqual(codes, [200, 409]);
  });
});
