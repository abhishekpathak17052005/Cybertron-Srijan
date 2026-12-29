/**
 * Contract Version Intelligence / Impact-Aware Diff Engine (LegalLens 2.0 Phase 6)
 *
 * Compares two Contract Digital Twins / document sessions to detect:
 * - Added, removed, and modified clauses
 * - Quantitative notice-period and penalty-amount deltas
 * - Risk exposure shifts (favorable vs unfavorable changes)
 */

import { buildContractDigitalTwin } from "./digitalTwinEngine.js";

function normalizeKey(value = "") {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function normalizeText(value = "") {
  return String(value).toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Compare two contract sessions (v1 = baseline, v2 = revised).
 */
export function compareContractVersions(docA, docB) {
  const clausesA = Array.isArray(docA?.clauses) ? docA.clauses : [];
  const clausesB = Array.isArray(docB?.clauses) ? docB.clauses : [];

  const twinA = docA?.digitalTwin || buildContractDigitalTwin(clausesA, {
    documentName: docA?.documentName,
    documentType: docA?.documentType,
  });
  const twinB = docB?.digitalTwin || buildContractDigitalTwin(clausesB, {
    documentName: docB?.documentName,
    documentType: docB?.documentType,
  });

  const mapA = new Map();
  const mapB = new Map();
  for (const c of clausesA) mapA.set(normalizeKey(c.clauseId || c.id || c.title), c);
  for (const c of clausesB) mapB.set(normalizeKey(c.clauseId || c.id || c.title), c);

  const clauseDiffs = [];
  let addedCount = 0;
  let removedCount = 0;
  let modifiedCount = 0;
  let unchangedCount = 0;

  for (const [key, cA] of mapA.entries()) {
    const cB = mapB.get(key);
    if (!cB) {
      removedCount += 1;
      clauseDiffs.push({
        key,
        clauseId: cA.clauseId || cA.id,
        title: cA.title,
        status: "REMOVED",
        beforeText: cA.clauseText || cA.text || "",
        afterText: null,
        riskBefore: cA.riskLevel || cA.risk || "LOW",
        riskAfter: null,
      });
    } else {
      const textA = cA.clauseText || cA.text || "";
      const textB = cB.clauseText || cB.text || "";
      if (normalizeText(textA) !== normalizeText(textB)) {
        modifiedCount += 1;
        clauseDiffs.push({
          key,
          clauseId: cB.clauseId || cB.id,
          title: cB.title || cA.title,
          status: "MODIFIED",
          beforeText: textA,
          afterText: textB,
          riskBefore: cA.riskLevel || cA.risk || "LOW",
          riskAfter: cB.riskLevel || cB.risk || "LOW",
        });
      } else {
        unchangedCount += 1;
      }
    }
  }

  for (const [key, cB] of mapB.entries()) {
    if (!mapA.has(key)) {
      addedCount += 1;
      clauseDiffs.push({
        key,
        clauseId: cB.clauseId || cB.id,
        title: cB.title,
        status: "ADDED",
        beforeText: null,
        afterText: cB.clauseText || cB.text || "",
        riskBefore: null,
        riskAfter: cB.riskLevel || cB.risk || "LOW",
      });
    }
  }

  const parameterDeltas = [];
  let unfavorableShifts = 0;
  let favorableShifts = 0;

  // Notice period delta
  const noticeA = twinA.parameters?.noticeWindows?.[0];
  const noticeB = twinB.parameters?.noticeWindows?.[0];
  if (noticeA && noticeB && noticeA.days !== noticeB.days) {
    const diff = noticeB.days - noticeA.days;
    const impact = diff > 0 ? "UNFAVORABLE" : "FAVORABLE";
    if (impact === "UNFAVORABLE") unfavorableShifts += 1;
    else favorableShifts += 1;
    parameterDeltas.push({
      parameter: "Termination Notice Period",
      before: `${noticeA.days} days`,
      after: `${noticeB.days} days`,
      delta: `${diff > 0 ? "+" : ""}${diff} days`,
      impact,
      sources: [noticeA.clauseId, noticeB.clauseId],
    });
  }

  // Penalty amount delta
  const penaltyA = twinA.parameters?.penaltyAmounts?.[0];
  const penaltyB = twinB.parameters?.penaltyAmounts?.[0];
  if (penaltyA && penaltyB && penaltyA.value !== penaltyB.value) {
    const diff = penaltyB.value - penaltyA.value;
    const impact = diff > 0 ? "UNFAVORABLE" : "FAVORABLE";
    if (impact === "UNFAVORABLE") unfavorableShifts += 1;
    else favorableShifts += 1;
    parameterDeltas.push({
      parameter: "Early Exit Penalty",
      before: penaltyA.raw,
      after: penaltyB.raw,
      delta: `${diff > 0 ? "+" : "-"}₹${Math.abs(diff).toLocaleString("en-IN")}`,
      impact,
      sources: [penaltyA.clauseId, penaltyB.clauseId],
    });
  }

  const verdict =
    unfavorableShifts > favorableShifts
      ? "UNFAVORABLE_CHANGES"
      : favorableShifts > unfavorableShifts
      ? "MORE_FAVORABLE"
      : "NO_MAJOR_SHIFT";

  return {
    version: "1.0",
    baselineDocument: docA?.documentName || "Version 1",
    revisedDocument: docB?.documentName || "Version 2",
    verdict,
    summary: {
      addedCount,
      removedCount,
      modifiedCount,
      unchangedCount,
      parameterDeltaCount: parameterDeltas.length,
      unfavorableShifts,
      favorableShifts,
    },
    parameterDeltas,
    clauseDiffs,
  };
}

export default { compareContractVersions };
