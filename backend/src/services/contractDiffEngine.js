/**
 * Contract Version Intelligence / Impact-Aware Diff Engine (LegalLens 2.0 Phase 6 & 10)
 *
 * Compares two Contract Digital Twins / document sessions to detect:
 * - Added, removed, modified, and unchanged clauses (including renumbered clause matching!)
 * - Evidence references preserved for both versions
 * - Quantitative notice-period and penalty-amount deltas
 * - Context-aware impact labeling (avoids assuming favorable/unfavorable without userParty context)
 */

import { buildContractDigitalTwin } from "./digitalTwinEngine.js";
import { buildEvidenceEnvelope } from "./evidenceReliabilityLayer.js";

function normalizeKey(value = "") {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function normalizeText(value = "") {
  return String(value).toLowerCase().replace(/\s+/g, " ").trim();
}

function tokenize(value = "") {
  return normalizeText(value)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(" ")
    .filter((w) => w.length >= 3);
}

function computeSimilarity(aText = "", bText = "") {
  const aTokens = new Set(tokenize(aText));
  const bTokens = new Set(tokenize(bText));
  if (aTokens.size === 0 || bTokens.size === 0) return 0;
  let overlap = 0;
  for (const tok of aTokens) {
    if (bTokens.has(tok)) overlap += 1;
  }
  return overlap / Math.max(aTokens.size, bTokens.size);
}

/**
 * Compare two contract sessions (v1 = baseline, v2 = revised).
 */
export function compareContractVersions(docA, docB, { userParty = "neutral" } = {}) {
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

  const matchedBIndices = new Set();
  const clauseDiffs = [];
  let addedCount = 0;
  let removedCount = 0;
  let modifiedCount = 0;
  let unchangedCount = 0;

  for (const cA of clausesA) {
    const keyA = normalizeKey(cA.clauseId || cA.id || cA.title);
    const textA = cA.clauseText || cA.text || "";

    // 1. Primary match by normalized clauseId — VALIDATED against content/title similarity (LL-023)
    let matchIdx = -1;
    let renumbered = false;
    let ambiguousMatch = false;
    let reusedIdMismatch = false;

    const idMatchIdx = clausesB.findIndex(
      (cB, idx) => !matchedBIndices.has(idx) && normalizeKey(cB.clauseId || cB.id || cB.title) === keyA
    );
    if (idMatchIdx !== -1) {
      const candidateB = clausesB[idMatchIdx];
      const titleSim = computeSimilarity(cA.title || "", candidateB.title || "");
      const textSim = computeSimilarity(textA, candidateB.clauseText || candidateB.text || "");
      const idContentSim = Math.max(textSim, titleSim * 0.45 + textSim * 0.55);
      if (idContentSim >= 0.25) {
        matchIdx = idMatchIdx;
      } else {
        // Reused ID detected with unrelated content! Do not blindly pair.
        reusedIdMismatch = true;
        ambiguousMatch = true;
      }
    }

    // 2. Secondary match by title + content similarity (handles renumbered/reordered & ambiguous duplicates)
    if (matchIdx === -1) {
      let bestScore = 0;
      let secondBestScore = 0;
      let bestIdx = -1;
      for (let idx = 0; idx < clausesB.length; idx++) {
        if (matchedBIndices.has(idx)) continue;
        const cB = clausesB[idx];
        const titleSim = computeSimilarity(cA.title || "", cB.title || "");
        const textSim = computeSimilarity(textA, cB.clauseText || cB.text || "");
        const combined = Math.max(textSim, titleSim * 0.45 + textSim * 0.55);
        if (combined >= 0.45) {
          if (combined > bestScore) {
            secondBestScore = bestScore;
            bestScore = combined;
            bestIdx = idx;
          } else if (combined > secondBestScore) {
            secondBestScore = combined;
          }
        }
      }
      if (bestIdx !== -1) {
        matchIdx = bestIdx;
        renumbered = true;
        if (secondBestScore >= 0.45 && bestScore - secondBestScore <= 0.1) {
          ambiguousMatch = true;
        }
      }
    }

    if (matchIdx === -1) {
      removedCount += 1;
      clauseDiffs.push({
        key: keyA,
        clauseId: cA.clauseId || cA.id,
        beforeClauseId: cA.clauseId || cA.id,
        afterClauseId: null,
        renumbered: false,
        title: cA.title,
        category: cA.category || "General",
        status: "REMOVED",
        changeBasis: "CONFIRMED_TEXT_DIFF",
        beforeText: textA,
        afterText: null,
        pageBefore: cA.pageNumber ?? cA.page ?? null,
        pageAfter: null,
        evidenceBefore: cA.evidence?.status || "UNVERIFIED",
        evidenceAfter: null,
        riskBefore: cA.riskLevel || cA.risk || "LOW",
        riskAfter: null,
      });
    } else {
      matchedBIndices.add(matchIdx);
      const cB = clausesB[matchIdx];
      const textB = cB.clauseText || cB.text || "";
      if (normalizeText(textA) !== normalizeText(textB)) {
        modifiedCount += 1;
        clauseDiffs.push({
          key: keyA,
          clauseId: cB.clauseId || cB.id,
          beforeClauseId: cA.clauseId || cA.id,
          afterClauseId: cB.clauseId || cB.id,
          renumbered,
          ambiguousMatch,
          reusedIdMismatch,
          title: cB.title || cA.title,
          category: cB.category || cA.category || "General",
          status: "MODIFIED",
          changeBasis: "CONFIRMED_TEXT_DIFF",
          beforeText: textA,
          afterText: textB,
          pageBefore: cA.pageNumber ?? cA.page ?? null,
          pageAfter: cB.pageNumber ?? cB.page ?? null,
          evidenceBefore: cA.evidence?.status || "UNVERIFIED",
          evidenceAfter: cB.evidence?.status || "UNVERIFIED",
          reliability: buildEvidenceEnvelope({
            conclusion: `${cB.title || cA.title} text changed between baseline and revised version.`,
            clauseRef: cB.clauseId || cB.id,
            sourceExcerpt: textB,
            page: cB.pageNumber ?? cB.page ?? null,
            pageVerified: Boolean(cB.evidence?.pageVerified),
            rawStatus: ambiguousMatch ? "INFERRED" : (cB.evidence?.status || "UNVERIFIED"),
            uncertaintyReason: ambiguousMatch
              ? "Multiple similar clauses detected in revised version; verify clause pairing manually."
              : null,
          }),
          riskBefore: cA.riskLevel || cA.risk || "LOW",
          riskAfter: cB.riskLevel || cB.risk || "LOW",
        });
      } else {
        unchangedCount += 1;
        clauseDiffs.push({
          key: keyA,
          clauseId: cB.clauseId || cB.id,
          beforeClauseId: cA.clauseId || cA.id,
          afterClauseId: cB.clauseId || cB.id,
          renumbered,
          title: cB.title || cA.title,
          category: cB.category || cA.category || "General",
          status: "UNCHANGED",
          changeBasis: "CONFIRMED_TEXT_DIFF",
          beforeText: textA,
          afterText: textB,
          pageBefore: cA.pageNumber ?? cA.page ?? null,
          pageAfter: cB.pageNumber ?? cB.page ?? null,
          evidenceBefore: cA.evidence?.status || "UNVERIFIED",
          evidenceAfter: cB.evidence?.status || "UNVERIFIED",
          riskBefore: cA.riskLevel || cA.risk || "LOW",
          riskAfter: cB.riskLevel || cB.risk || "LOW",
        });
      }
    }
  }

  for (let idx = 0; idx < clausesB.length; idx++) {
    if (!matchedBIndices.has(idx)) {
      const cB = clausesB[idx];
      addedCount += 1;
      clauseDiffs.push({
        key: normalizeKey(cB.clauseId || cB.id || cB.title),
        clauseId: cB.clauseId || cB.id,
        beforeClauseId: null,
        afterClauseId: cB.clauseId || cB.id,
        renumbered: false,
        title: cB.title,
        category: cB.category || "General",
        status: "ADDED",
        changeBasis: "CONFIRMED_TEXT_DIFF",
        beforeText: null,
        afterText: cB.clauseText || cB.text || "",
        pageBefore: null,
        pageAfter: cB.pageNumber ?? cB.page ?? null,
        evidenceBefore: null,
        evidenceAfter: cB.evidence?.status || "UNVERIFIED",
        riskBefore: null,
        riskAfter: cB.riskLevel || cB.risk || "LOW",
      });
    }
  }

  const parameterDeltas = [];
  let unfavorableShifts = 0;
  let favorableShifts = 0;

  const isPayingParty = userParty !== "landlord" && userParty !== "counterparty";

  // Notice period delta
  const noticeA = twinA.parameters?.noticeWindows?.[0];
  const noticeB = twinB.parameters?.noticeWindows?.[0];
  if (noticeA && noticeB && noticeA.days !== noticeB.days) {
    const diff = noticeB.days - noticeA.days;
    const impact =
      userParty === "neutral"
        ? "CONTEXT_REQUIRED"
        : isPayingParty
        ? diff > 0 ? "UNFAVORABLE" : "FAVORABLE"
        : diff > 0 ? "FAVORABLE" : "UNFAVORABLE";
    if (impact === "UNFAVORABLE") unfavorableShifts += 1;
    else if (impact === "FAVORABLE") favorableShifts += 1;
    parameterDeltas.push({
      parameter: "Termination Notice Period",
      before: `${noticeA.days} days`,
      after: `${noticeB.days} days`,
      delta: `${diff > 0 ? "+" : ""}${diff} days`,
      impact,
      inferredImpact:
        diff > 0
          ? "Longer notice requirement may delay exit flexibility."
          : "Shorter notice requirement generally increases exit flexibility.",
      sources: [noticeA.clauseId, noticeB.clauseId],
    });
  }

  // Penalty amount delta
  const penaltyA = twinA.parameters?.penaltyAmounts?.[0];
  const penaltyB = twinB.parameters?.penaltyAmounts?.[0];
  if (penaltyA && penaltyB && penaltyA.value !== penaltyB.value) {
    const diff = penaltyB.value - penaltyA.value;
    const impact =
      userParty === "neutral"
        ? "CONTEXT_REQUIRED"
        : isPayingParty
        ? diff > 0 ? "UNFAVORABLE" : "FAVORABLE"
        : diff > 0 ? "FAVORABLE" : "UNFAVORABLE";
    if (impact === "UNFAVORABLE") unfavorableShifts += 1;
    else if (impact === "FAVORABLE") favorableShifts += 1;
    parameterDeltas.push({
      parameter: "Early Exit Penalty",
      before: penaltyA.raw,
      after: penaltyB.raw,
      delta: `${diff > 0 ? "+" : "-"}₹${Math.abs(diff).toLocaleString("en-IN")}`,
      impact,
      inferredImpact:
        diff > 0
          ? "Higher stated early-exit penalty increases contingent exposure."
          : "Lower stated early-exit penalty reduces contingent exposure.",
      sources: [penaltyA.clauseId, penaltyB.clauseId],
    });
  }

  const verdict =
    userParty === "neutral"
      ? parameterDeltas.length > 0 ? "MATERIAL_CHANGES_DETECTED" : "NO_MAJOR_SHIFT"
      : unfavorableShifts > favorableShifts
      ? "UNFAVORABLE_CHANGES"
      : favorableShifts > unfavorableShifts
      ? "MORE_FAVORABLE"
      : "NO_MAJOR_SHIFT";

  return {
    version: "2.0",
    userParty,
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
    disclaimer:
      "Text differences are confirmed directly from extracted clauses. Impact labels depend on your party role and should be verified against full contract context.",
  };
}

export default { compareContractVersions };
