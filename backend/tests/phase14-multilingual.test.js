import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { MULTILINGUAL_CORPUS } from "./fixtures/multilingual-corpus.js";
import {
  detectLanguage,
  checkNumericPreservation,
  translateClause,
  LEGAL_GLOSSARY,
} from "../src/services/languageService.js";
import { translateDocumentClause } from "../src/controllers/analyzeController.js";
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

describe("LegalLens 2.0 Phase 14 — Multilingual Legal Intelligence", () => {
  beforeEach(() => {
    documentSessionService._resetDocumentSessions();
  });

  it("detects English, Hindi, and Marathi accurately across all 30 synthetic fixtures", () => {
    let correct = 0;
    const misses = [];
    for (const fx of MULTILINGUAL_CORPUS) {
      const det = detectLanguage(fx.text);
      if (det.language === fx.lang) correct += 1;
      else misses.push(`${fx.id}: expected=${fx.lang} got=${det.language}`);
    }
    assert.equal(correct, 30, `Expected 30/30 language detections, got ${correct}/30 (${misses.join(", ")})`);
  });

  it("LL-039/LL-040: checks Devanagari digits, added numbers, negation flips, and marks fallback TRANSLATION_UNAVAILABLE", async () => {
    assert.equal(checkNumericPreservation("Notice 30 days", "सूचना ३० दिन").preserved, true);
    assert.equal(checkNumericPreservation("Payment must be made in 30 days", "Payment must not be made in 30 days").preserved, false);
    assert.equal(checkNumericPreservation("Notice 30 days", "Notice 30 days penalty 5000").preserved, false);
    assert.equal(checkNumericPreservation("Notice 60 days, penalty ₹20,000", "सूचना 60 दिन, जुर्माना 20000").preserved, true);
    assert.equal(checkNumericPreservation("Notice 60 days, penalty ₹20,000", "सूचना 30 दिन").preserved, false);

    const clause = {
      clauseId: "CLAUSE_12",
      title: "Termination",
      clauseText: "Either party may terminate with 90 days written notice.",
      pageNumber: 3,
      evidence: { status: "VERIFIED_EXACT", verifiedPage: 3, pageVerified: true },
    };

    const hi = await translateClause({ clause, targetLang: "hi", mode: "simple", useGemini: false });
    assert.equal(hi.originalEvidenceStatus, "VERIFIED_EXACT");
    assert.equal(hi.evidenceStatus, "TRANSLATION_UNAVAILABLE");
    assert.equal(hi.numericPreservation.preserved, true);
    assert.ok(hi.relevantGlossary.length >= 4);

    const mr = await translateClause({ clause, targetLang: "mr", mode: "simple", useGemini: false });
    assert.equal(mr.evidenceStatus, "TRANSLATION_UNAVAILABLE");
    assert.ok(LEGAL_GLOSSARY.every((g) => g.en && g.hi && g.mr));
  });

  it("enforces owner isolation (403) and partial-purge block (409) on /translate", async () => {
    documentSessionService.registerSession("sess_ml", {
      ownerId: "user_ml",
      documentName: "Lease.pdf",
      clauses: [{ clauseId: "C1", title: "Notice", clauseText: "30 days notice required." }],
    });
    documentSessionService.registerSession("sess_ml_partial", {
      ownerId: "user_ml",
      documentName: "Partial.pdf",
      clauses: [],
      purgeIncomplete: true,
    });

    const forbid = createMockRes();
    await translateDocumentClause(
      { params: { sessionId: "sess_ml" }, user: { id: "other" }, body: { clauseId: "C1", targetLang: "hi" } },
      forbid
    );
    assert.equal(forbid.statusCode, 403);

    const partial = createMockRes();
    await translateDocumentClause(
      { params: { sessionId: "sess_ml_partial" }, user: { id: "user_ml" }, body: { clauseId: "C1", targetLang: "mr" } },
      partial
    );
    assert.equal(partial.statusCode, 409);

    const ok = createMockRes();
    await translateDocumentClause(
      { params: { sessionId: "sess_ml" }, user: { id: "user_ml" }, body: { clauseId: "C1", targetLang: "mr", mode: "simple" } },
      ok
    );
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.body.translation.targetLanguage, "mr");
    assert.equal(ok.body.translation.evidenceStatus, "TRANSLATION_UNAVAILABLE");
  });
});
