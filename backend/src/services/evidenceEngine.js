/**
 * Evidence Proof Engine 2.0 (LL-002)
 *
 * Strict, contradiction-aware evidence verification against real source page text.
 *
 * Classification states:
 * - VERIFIED_EXACT: Complete normalized claim quotation independently matched in source text.
 * - VERIFIED_PARTIAL: Partial source quotation corroborated without contradictions.
 * - INFERRED: Conclusion derived from evidence rather than direct quotation.
 * - IMAGE_EXTRACTED: Extracted from an image without independent textual verification.
 * - UNVERIFIED: Evidence cannot be corroborated in source text.
 * - CONTRADICTED: Numerical amounts, durations, percentages, or negations conflict with source.
 * - INSUFFICIENT_EVIDENCE: Available material cannot support the requested conclusion.
 */

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "have", "will", "shall",
  "been", "were", "are", "was", "not", "but", "you", "your", "our", "their",
  "has", "had", "can", "may", "any", "all", "into", "such", "under", "upon",
  "which", "when", "where", "who", "whom", "than", "then", "also", "more",
  "must", "per", "its", "they", "them", "does", "did", "each", "both",
]);

function normalizeText(value = "") {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9₹%.\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeSignificant(value = "") {
  return normalizeText(value)
    .split(" ")
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function computeTokenOverlap(needleText, haystackText) {
  const needleTokens = tokenizeSignificant(needleText);
  if (needleTokens.length === 0) return 0;
  const haySet = new Set(tokenizeSignificant(haystackText));
  let hits = 0;
  for (const tok of needleTokens) {
    if (haySet.has(tok)) hits += 1;
  }
  return hits / needleTokens.length;
}

function extractNumbers(text = "") {
  const money = new Set();
  const days = new Set();
  const percents = new Set();

  const moneyRe = /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/gi;
  let m;
  while ((m = moneyRe.exec(text)) !== null) {
    const val = Number(m[1].replace(/,/g, ""));
    if (Number.isFinite(val)) money.add(val);
  }

  const dayRe = /\b(\d{1,3})\s*(?:-\s*)?(?:calendar\s+|working\s+|business\s+)?days?\b/gi;
  while ((m = dayRe.exec(text)) !== null) {
    days.add(Number(m[1]));
  }

  const pctRe = /\b(\d{1,3}(?:\.\d+)?)\s*%/g;
  while ((m = pctRe.exec(text)) !== null) {
    percents.add(Number(m[1]));
  }

  return { money, days, percents };
}

function hasNegationPolarityConflict(claimText = "", sourceText = "") {
  const normClaim = claimText.toLowerCase();
  const normSource = sourceText.toLowerCase();

  const polarityPairs = [
    { pos: /\bpermitted\b/, neg: /\b(?:not|never)\s+permitted\b/ },
    { pos: /\ballowed\b/, neg: /\b(?:not|never)\s+allowed\b/ },
    { pos: /\brefundable\b/, neg: /\bnon[-\s]?refundable\b|\bnot\s+refundable\b/ },
    { pos: /\bterminable\b/, neg: /\bnot\s+terminable\b|\bnon[-\s]?terminable\b/ },
    { pos: /\bwaived\b/, neg: /\bnot\s+waived\b/ },
  ];

  for (const { pos, neg } of polarityPairs) {
    const claimNeg = neg.test(normClaim);
    const sourceNeg = neg.test(normSource);
    const claimPos = pos.test(normClaim) && !claimNeg;
    const sourcePos = pos.test(normSource) && !sourceNeg;

    if ((claimNeg && sourcePos) || (claimPos && sourceNeg)) {
      return true;
    }
  }
  return false;
}

/**
 * Detect hard contradictions in amounts, durations, percentages, or negation polarity.
 */
export function detectClaimContradictions(claimText = "", sourceText = "") {
  const contradictions = [];
  const claimNums = extractNumbers(claimText);
  const srcNums = extractNumbers(sourceText);

  if (claimNums.money.size > 0 && srcNums.money.size > 0) {
    for (const cm of claimNums.money) {
      if (!srcNums.money.has(cm)) {
        contradictions.push(`Amount mismatch: claim states ₹${cm.toLocaleString("en-IN")} not found in source clause.`);
      }
    }
  }

  if (claimNums.days.size > 0 && srcNums.days.size > 0) {
    for (const cd of claimNums.days) {
      if (!srcNums.days.has(cd)) {
        contradictions.push(`Duration mismatch: claim states ${cd} days not found in source clause.`);
      }
    }
  }

  if (claimNums.percents.size > 0 && srcNums.percents.size > 0) {
    for (const cp of claimNums.percents) {
      if (!srcNums.percents.has(cp)) {
        contradictions.push(`Percentage mismatch: claim states ${cp}% not found in source clause.`);
      }
    }
  }

  if (hasNegationPolarityConflict(claimText, sourceText)) {
    contradictions.push("Negation polarity conflict detected between claim and source wording (e.g., permitted vs not permitted).");
  }

  return contradictions;
}

function findBestExcerptAndOffset(pageText = "", queryText = "") {
  if (!pageText || !queryText) return { excerpt: null, offsetStart: null };
  const normPage = normalizeText(pageText);
  const normQuery = normalizeText(queryText);

  const exactIdx = normPage.indexOf(normQuery);
  if (normQuery.length >= 12 && exactIdx !== -1) {
    return {
      excerpt: pageText.slice(Math.max(0, exactIdx - 20), Math.min(pageText.length, exactIdx + queryText.length + 40)).trim(),
      offsetStart: exactIdx,
    };
  }

  const segments = pageText.split(/\n+|(?<=[.!?])\s+/).filter((s) => s.trim().length > 10);
  let bestSeg = null;
  let bestScore = 0;
  for (const seg of segments) {
    const score = computeTokenOverlap(queryText, seg);
    if (score > bestScore) {
      bestScore = score;
      bestSeg = seg.trim();
    }
  }
  return {
    excerpt: bestScore >= 0.35 ? bestSeg.slice(0, 260) : null,
    offsetStart: bestSeg ? pageText.indexOf(bestSeg) : null,
  };
}

/**
 * Independently verify every extracted clause against real page-level source text.
 * NEVER treats a matching first-80-char prefix or token overlap alone as VERIFIED_EXACT!
 */
export function verifyClauseEvidence(clauses = [], pages = [], { isImage = false, pageBoundariesVerified = false } = {}) {
  const safeClauses = Array.isArray(clauses) ? clauses : [];
  const safePages = Array.isArray(pages) ? pages : [];

  let verifiedExact = 0;
  let verifiedPartial = 0;
  let imageExtracted = 0;
  let contradicted = 0;
  let unverified = 0;

  const verifiedClauses = safeClauses.map((clause) => {
    const claimText = clause.clauseText || clause.text || "";

    if (isImage && safePages.length === 0) {
      imageExtracted += 1;
      return {
        ...clause,
        evidence: {
          status: "IMAGE_EXTRACTED",
          verifiedPage: clause.pageNumber ? Number(clause.pageNumber) : 1,
          pageVerified: false,
          matchScore: null,
          offsetStart: null,
          contradictions: [],
          excerpt: claimText ? claimText.slice(0, 240) : null,
          note: "Extracted via multimodal vision directly from uploaded image (independent OCR cross-check unavailable).",
        },
      };
    }

    if (safePages.length === 0 || !claimText.trim()) {
      unverified += 1;
      return {
        ...clause,
        evidence: {
          status: "UNVERIFIED",
          verifiedPage: null,
          pageVerified: false,
          matchScore: 0,
          offsetStart: null,
          contradictions: [],
          excerpt: null,
          note: "Source text unavailable to independently verify this extraction.",
        },
      };
    }

    const normClaim = normalizeText(claimText);
    let bestPage = null;
    let bestScore = 0;
    let fullExactMatch = false;

    for (const page of safePages) {
      const normPage = normalizeText(page.text || "");
      if (!normPage) continue;

      // STRICT: Require COMPLETE normalized claim match (not just first 80 chars!)
      if (normClaim.length >= 12 && normPage.includes(normClaim)) {
        bestPage = page;
        bestScore = 1.0;
        fullExactMatch = true;
        break;
      }

      const overlap = computeTokenOverlap(claimText, page.text || "");
      if (overlap > bestScore) {
        bestScore = overlap;
        bestPage = page;
      }
    }

    // Check contradictions against the closest matching page text
    const contradictions = bestPage && bestScore >= 0.3
      ? detectClaimContradictions(claimText, bestPage.text || "")
      : [];

    const { excerpt, offsetStart } = bestPage
      ? findBestExcerptAndOffset(bestPage.text, claimText)
      : { excerpt: null, offsetStart: null };

    let status = "UNVERIFIED";
    let note = "Clause wording could not be corroborated against extracted source pages.";

    if (contradictions.length > 0) {
      status = "CONTRADICTED";
      contradicted += 1;
      note = contradictions.join(" ");
    } else if (fullExactMatch) {
      status = "VERIFIED_EXACT";
      verifiedExact += 1;
      note = pageBoundariesVerified
        ? `Complete normalized quotation verified on PDF page ${bestPage.pageNumber}.`
        : `Complete quotation matched in document text (page ${bestPage.pageNumber} is estimated).`;
    } else if (bestScore >= 0.45) {
      status = "VERIFIED_PARTIAL";
      verifiedPartial += 1;
      note = pageBoundariesVerified
        ? `Partial textual corroboration (${Math.round(bestScore * 100)}%) on PDF page ${bestPage.pageNumber}.`
        : `Partial textual corroboration (${Math.round(bestScore * 100)}%) in document text (estimated page ${bestPage.pageNumber}).`;
    } else {
      unverified += 1;
    }

    return {
      ...clause,
      pageNumber: bestPage && (fullExactMatch || status === "VERIFIED_PARTIAL" || status === "CONTRADICTED")
        ? bestPage.pageNumber
        : clause.pageNumber || null,
      evidence: {
        status,
        verifiedPage: bestPage && (fullExactMatch || status === "VERIFIED_PARTIAL" || status === "CONTRADICTED")
          ? bestPage.pageNumber
          : null,
        pageVerified: Boolean(bestPage && (fullExactMatch || status === "VERIFIED_PARTIAL") && pageBoundariesVerified),
        matchScore: Number(bestScore.toFixed(2)),
        offsetStart,
        contradictions,
        excerpt,
        note,
      },
    };
  });

  const totalClauses = safeClauses.length;
  const overallConfidence =
    totalClauses === 0
      ? "INSUFFICIENT_EVIDENCE"
      : contradicted > 0
      ? "LOW"
      : verifiedExact / totalClauses >= 0.6
      ? "HIGH"
      : (verifiedExact + verifiedPartial + imageExtracted) / totalClauses >= 0.5
      ? "MODERATE"
      : "LOW";

  return {
    verifiedClauses,
    evidenceSummary: {
      totalClauses,
      verifiedExact,
      verifiedPartial,
      imageExtracted,
      contradicted,
      unverified,
      pageBoundariesVerified,
      overallConfidence,
    },
  };
}

/**
 * Decompose an AI-generated answer into individual factual claims (LL-014).
 */
export function decomposeAnswerClaims(answer = "") {
  const raw = String(answer || "")
    .replace(/\r\n/g, "\n")
    .replace(/\[[^\]]*(?:clause|cl\.?)[^\]]*\]/gi, "");
  const lines = raw
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+\.)\s*/, "").replace(/^\*\*|\*\*$/g, "").trim())
    .filter((line) => line.length >= 12 && !/^[-_=]{3,}$/.test(line));

  const claims = [];
  for (const line of lines) {
    // Split long paragraphs into sentences while preserving currency decimals / abbreviations
    const parts = line
      .split(/(?<=[.!?])\s+(?=[A-Z₹0-9"'])/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 12);
    for (const part of parts) {
      if (part.endsWith(":")) continue; // skip section headings
      claims.push(part);
      if (claims.length >= 25) return claims;
    }
  }
  return claims;
}

/**
 * Verify each individual factual claim against retrieved source clauses (LL-014).
 * Never assigns VERIFIED_EXACT based solely on token overlap — requires exact normalized match.
 */
export function verifyAnswerClaims(answer = "", retrievedClauses = []) {
  const claims = decomposeAnswerClaims(answer);
  const safeClauses = Array.isArray(retrievedClauses) ? retrievedClauses : [];

  return claims.map((claimText) => {
    const normClaim = normalizeText(claimText);
    let bestClause = null;
    let bestOverlap = 0;
    let exactMatch = false;
    let contradictions = [];

    for (const clause of safeClauses) {
      const clauseText = clause.clauseText || clause.text || clause.plainLanguage || "";
      const normClause = normalizeText(clauseText);
      const overlap = computeTokenOverlap(claimText, `${clause.title || ""} ${clauseText}`);
      const cContradictions = detectClaimContradictions(claimText, clauseText);

      if (normClaim.length >= 12 && normClause.includes(normClaim) && cContradictions.length === 0) {
        exactMatch = true;
        bestClause = clause;
        bestOverlap = 1;
        contradictions = [];
        break;
      }

      if (cContradictions.length > 0 && overlap >= 0.15) {
        bestClause = clause;
        bestOverlap = overlap;
        contradictions = cContradictions;
      } else if (contradictions.length === 0 && overlap > bestOverlap) {
        bestOverlap = overlap;
        bestClause = clause;
      }
    }

    let status = "UNVERIFIED";
    let supportedBySource = false;

    if (contradictions.length > 0) {
      status = "CONTRADICTED";
      supportedBySource = false;
    } else if (exactMatch && bestClause?.evidence?.status === "VERIFIED_EXACT") {
      status = "VERIFIED_EXACT";
      supportedBySource = true;
    } else if (bestOverlap >= 0.45 && bestClause) {
      status = bestClause.evidence?.status === "IMAGE_EXTRACTED" ? "IMAGE_EXTRACTED" : "VERIFIED_PARTIAL";
      supportedBySource = true;
    } else if (bestOverlap >= 0.25 && bestClause) {
      status = "INFERRED";
      supportedBySource = false;
    } else {
      status = "UNVERIFIED";
      supportedBySource = false;
    }

    return {
      text: claimText,
      status,
      supportedBySource,
      matchedClauseId: bestClause ? bestClause.clauseId || bestClause.id || null : null,
      supportScore: Number(bestOverlap.toFixed(2)),
      contradictions,
    };
  });
}

/**
 * Independently verify whether AI copilot answer citations actually support the answer.
 * Separates clause authenticity from whether the clause supports the specific answer.
 */
export function verifyCopilotCitations(
  answer = "",
  retrievedClauses = [],
  pages = [],
  { isImage = false, pageBoundariesVerified = false } = {}
) {
  const safeClauses = Array.isArray(retrievedClauses) ? retrievedClauses : [];
  const safePages = Array.isArray(pages) ? pages : [];

  if (!answer.trim() || safeClauses.length === 0) {
    return {
      citations: [],
      claims: [],
      evidenceAssessment: {
        confidence: "INSUFFICIENT_EVIDENCE",
        insufficientEvidence: true,
        verifiedCount: 0,
        partialCount: 0,
        contradictedCount: 0,
        unverifiedCount: safeClauses.length,
        note: "Insufficient grounded clause evidence found to independently verify this answer.",
      },
    };
  }

  let verifiedCount = 0;
  let partialCount = 0;
  let contradictedCount = 0;
  let unverifiedCount = 0;

  const claims = verifyAnswerClaims(answer, safeClauses);
  const citations = safeClauses.map((clause) => {
    const clauseText = clause.clauseText || clause.text || clause.plainLanguage || "";
    const supportScore = computeTokenOverlap(answer, `${clause.title || ""} ${clauseText}`);
    const contradictions = detectClaimContradictions(answer, clauseText);
    const pageNum = clause.evidence?.verifiedPage || clause.pageNumber || null;

    let evidenceStatus = clause.evidence?.status || "UNVERIFIED";
    if (!clause.evidence && safePages.length > 0 && pageNum) {
      const targetPage = safePages.find((p) => p.pageNumber === Number(pageNum));
      if (targetPage) {
        const normClause = normalizeText(clauseText);
        const normPage = normalizeText(targetPage.text || "");
        if (normClause.length >= 12 && normPage.includes(normClause)) {
          evidenceStatus = "VERIFIED_EXACT";
        } else {
          const overlap = computeTokenOverlap(clauseText, targetPage.text || "");
          evidenceStatus = overlap >= 0.45 ? "VERIFIED_PARTIAL" : "UNVERIFIED";
        }
      }
    } else if (!clause.evidence && isImage) {
      evidenceStatus = "IMAGE_EXTRACTED";
    }

    // Separate clause authenticity from claim-level support (LL-014)
    const normAnswer = normalizeText(answer);
    const normClause = normalizeText(clauseText);
    const isExactSub = normAnswer.length >= 12 && normClause.includes(normAnswer);
    const supportedBySource = contradictions.length === 0 && supportScore >= 0.25;
    let claimStatus = "UNVERIFIED";
    if (contradictions.length > 0) {
      claimStatus = "CONTRADICTED";
      contradictedCount += 1;
    } else if (isExactSub && evidenceStatus === "VERIFIED_EXACT") {
      claimStatus = "VERIFIED_EXACT";
      verifiedCount += 1;
    } else if (supportedBySource && (evidenceStatus === "VERIFIED_EXACT" || evidenceStatus === "VERIFIED_PARTIAL" || evidenceStatus === "IMAGE_EXTRACTED")) {
      claimStatus = evidenceStatus === "IMAGE_EXTRACTED" ? "IMAGE_EXTRACTED" : "VERIFIED_PARTIAL";
      partialCount += 1;
    } else if (supportScore >= 0.15) {
      claimStatus = "INFERRED";
      partialCount += 1;
    } else {
      claimStatus = "UNVERIFIED";
      unverifiedCount += 1;
    }

    return {
      clauseId: clause.clauseId || clause.id,
      page: pageNum,
      pageVerified: Boolean(clause.evidence?.pageVerified ?? (pageBoundariesVerified && pageNum !== null)),
      snippet: clause.evidence?.excerpt || clauseText.slice(0, 140),
      evidenceStatus,
      claimStatus,
      supportScore: Number(supportScore.toFixed(2)),
      supportedBySource,
      contradictions,
    };
  });

  const bestSupport = Math.max(0, ...citations.map((c) => c.supportScore || 0));
  const claimVerified = claims.filter((c) => c.status === "VERIFIED_EXACT" || c.status === "VERIFIED_PARTIAL").length;
  const claimContradicted = claims.filter((c) => c.status === "CONTRADICTED").length;
  const claimUnverified = claims.filter((c) => c.status === "UNVERIFIED").length;
  const insufficientEvidence = contradictedCount === 0 && claimContradicted === 0 && verifiedCount === 0 && partialCount === 0 && bestSupport < 0.25;

  const confidence =
    contradictedCount > 0 || claimContradicted > 0
      ? "CONTRADICTED"
      : insufficientEvidence
      ? "INSUFFICIENT_EVIDENCE"
      : claimUnverified > 0 && claimVerified > 0
      ? "MIXED"
      : claimUnverified === 0 && (verifiedCount >= 1 || (partialCount >= 1 && bestSupport >= 0.4))
      ? "HIGH"
      : "MODERATE";

  return {
    citations,
    claims,
    evidenceAssessment: {
      confidence,
      insufficientEvidence,
      verifiedCount,
      partialCount,
      contradictedCount: Math.max(contradictedCount, claimContradicted),
      unverifiedCount: Math.max(unverifiedCount, claimUnverified),
      note:
        contradictedCount > 0 || claimContradicted > 0
          ? "One or more claims in the answer appear to contradict the retrieved source clause(s)."
          : insufficientEvidence
          ? "Supporting evidence from the uploaded document is insufficient to independently confirm this answer."
          : claimUnverified > 0 && claimVerified > 0
          ? `Mixed support: ${claimVerified} claim(s) supported, ${claimUnverified} claim(s) unverified in source clauses.`
          : `${verifiedCount} exact, ${partialCount} partial/inferred, ${unverifiedCount} unverified citation(s).`,
    },
  };
}

export default {
  verifyClauseEvidence,
  verifyCopilotCitations,
  verifyAnswerClaims,
  decomposeAnswerClaims,
  detectClaimContradictions,
};
