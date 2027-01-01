import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildContractDigitalTwin, simulateExitScenario } from "../src/services/digitalTwinEngine.js";

describe("LegalLens 2.0 Phase 3 — Contract Digital Twin & Conflict Detection Engine", () => {
  it("detects contradictory termination notice periods across clauses", () => {
    const clauses = [
      {
        clauseId: "CLAUSE_12",
        title: "Termination Notice",
        category: "Termination",
        pageNumber: 5,
        clauseText: "Either party may terminate this agreement with 30 days written notice.",
        evidence: { status: "VERIFIED_EXACT", verifiedPage: 5 },
      },
      {
        clauseId: "CLAUSE_21",
        title: "Early Exit Conditions",
        category: "Termination",
        pageNumber: 9,
        clauseText: "Notwithstanding anything above, early termination requires at least 90 days written notice.",
        connectedClauses: ["CLAUSE_12"],
        evidence: { status: "VERIFIED_EXACT", verifiedPage: 9 },
      },
    ];

    const twin = buildContractDigitalTwin(clauses, { documentType: "Rental Agreement" });
    assert.equal(twin.stats.conflictCount, 1);
    assert.equal(twin.conflicts[0].type, "NOTICE_PERIOD_CONFLICT");
    assert.equal(twin.conflicts[0].relation, "CONTRADICTS");
    assert.equal(twin.conflicts[0].delta, "60 days difference");
    assert.ok(twin.reasoningEdges.some((e) => e.relation === "CONTRADICTS"));
    assert.ok(twin.reasoningEdges.some((e) => e.relation === "OVERRIDES"));
  });

  it("detects conflicting early-exit penalty amounts and deposit refund windows", () => {
    const clauses = [
      {
        clauseId: "CLAUSE_10",
        title: "Early Exit Penalty",
        category: "Financial",
        pageNumber: 4,
        clauseText: "Early exit incurs a penalty of ₹20,000.",
      },
      {
        clauseId: "CLAUSE_22",
        title: "Liquidated Damages",
        category: "Financial",
        pageNumber: 8,
        clauseText: "Default or early exit penalty shall be ₹50,000 payable immediately.",
      },
      {
        clauseId: "CLAUSE_06",
        title: "Security Deposit Return",
        category: "Deposit",
        pageNumber: 3,
        clauseText: "The security deposit shall be returned within 30 days after vacating.",
      },
      {
        clauseId: "CLAUSE_18",
        title: "Deposit Refund Timeline",
        category: "Deposit",
        pageNumber: 7,
        clauseText: "Landlord shall refund the security deposit within 60 days.",
      },
    ];

    const twin = buildContractDigitalTwin(clauses);
    assert.equal(twin.stats.conflictCount, 2);
    assert.ok(twin.conflicts.some((c) => c.type === "PENALTY_AMOUNT_CONFLICT" && c.delta === "₹30,000 difference"));
    assert.ok(twin.conflicts.some((c) => c.type === "DEPOSIT_TIMELINE_CONFLICT" && c.delta === "30 days difference"));
  });

  it("simulates exit consequences deterministically from extracted rules and refuses to guess when missing", () => {
    const leaseClauses = [
      {
        clauseId: "CLAUSE_12",
        title: "Termination Notice",
        clauseText: "Either party may terminate by giving 60 days written notice.",
        evidence: { status: "VERIFIED_EXACT", verifiedPage: 1 },
      },
      {
        clauseId: "CLAUSE_21",
        title: "Early Exit Penalty",
        clauseText: "Early exit without required notice triggers a penalty of ₹20,000.",
        evidence: { status: "VERIFIED_EXACT", verifiedPage: 1 },
      },
    ];
    const twin = buildContractDigitalTwin(leaseClauses);

    const shortExit = simulateExitScenario(twin, { noticeDaysProvided: 20, exitMode: "early" });
    assert.equal(shortExit.calculable, true);
    assert.equal(shortExit.estimatedPenalty, 20000);
    assert.equal(shortExit.shortfallDays, 40);

    const fullNotice = simulateExitScenario(twin, { noticeDaysProvided: 60, exitMode: "early" });
    assert.equal(fullNotice.calculable, true);
    assert.equal(fullNotice.estimatedPenalty, 0);

    const marksheetTwin = buildContractDigitalTwin([
      { clauseId: "SEC_01", title: "Candidate Name", clauseText: "Student passed SSC exam with 88%." },
    ]);
    assert.equal(marksheetTwin.stats.conflictCount, 0);
    const nonCalc = simulateExitScenario(marksheetTwin, { noticeDaysProvided: 15, exitMode: "early" });
    assert.equal(nonCalc.calculable, false);
    assert.equal(nonCalc.estimatedPenalty, null);
  });
});
