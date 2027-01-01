import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluateCompliance } from "../src/services/complianceEngine.js";

describe("LegalLens 2.0 Phase 7 — Jurisdiction-Aware Compliance Knowledge Base", () => {
  it("evaluates Indian rental agreement checklist with statutory citations", () => {
    const report = evaluateCompliance({
      documentType: "Residential Rental Agreement",
      jurisdiction: "IN",
      clauses: [
        { clauseId: "CLAUSE_12", title: "Termination Notice", clauseText: "60 days written notice required." },
        { clauseId: "CLAUSE_06", title: "Security Deposit", clauseText: "Deposit refunded within 30 days." },
      ],
    });
    assert.equal(report.applicable, true);
    assert.equal(report.category, "rental_agreement");
    assert.equal(report.summary.passed, 2);
    assert.equal(report.summary.missing, 2);
    assert.ok(report.checks.some((c) => c.id === "IN_RENT_REGISTRATION" && c.status === "MISSING"));
    assert.match(report.disclaimer, /not legal advice/i);
  });

  it("flags Section 27 non-compete restraint warning in employment/NDA agreements", () => {
    const report = evaluateCompliance({
      documentType: "Employment Offer Letter",
      jurisdiction: "IN",
      clauses: [
        { clauseId: "CLAUSE_05", title: "Notice Period", clauseText: "30 days notice required." },
        { clauseId: "CLAUSE_11", title: "Non-Compete", clauseText: "Employee shall not engage in similar non-compete business for 2 years." },
      ],
    });
    assert.equal(report.category, "employment");
    assert.equal(report.summary.warnings, 1);
    const nc = report.checks.find((c) => c.id === "IN_EMP_NONCOMPETE");
    assert.equal(nc.status, "REVIEW_REQUIRED");
    assert.equal(nc.requiresLegalReview, true);
    assert.match(nc.source, /Sec\. 27/);
  });

  it("marks non-contract documents (marksheet/certificate) as not applicable", () => {
    const report = evaluateCompliance({
      documentType: "12th Leaving Certificate",
      clauses: [{ clauseId: "SEC_01", title: "Student Details", clauseText: "Name: Test" }],
    });
    assert.equal(report.applicable, false);
    assert.equal(report.category, "non_contract");
    assert.equal(report.checks.length, 0);
  });
});
