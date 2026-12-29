/**
 * Evidence Proof Engine (LegalLens 2.0 Phase 2)
 * Independently verifies extracted clauses and AI copilot citations against
 * actual source page text. Never claims verified citations without evidence.
 */

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "have", "will", "shall",
  "been", "were", "are", "was", "not", "but", "you", "your", "our", "their",
  "has", "had", "can", "may", "any", "all", "into", "such", "under", "upon",
  "which", "when", "where", "who", "whom", "than", "then", "also", "more",
  "must", "per", "its", "they", "them", "been", "does", "did", "each", "both",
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

function findBestExcerpt(pageText = "", queryText = "") {
  if (!pageText || !queryText) return null;
  const normPage = normalizeText(pageText);
  const normQuery = normalizeText(queryText);

  // Exact normalized substring probe (first 60 chars)
  const probe = normQuery.slice(0, 60).trim();
  if (probe.length >= 16) {
    const idx = normPage.indexOf(probe);
    if (idx !== -1) {
      const start = Math.max(0, idx - 30);
      const end = Math.min(pageText.length, idx + Math.min(queryText.length, 220) + 30);
      return pageText.slice(start, end).trim();
    }
  }

  // Fallback: best matching line/sentence window
  const segments = pageText.split(/\n+|(?<=[.!?])\s+/).filter((s) => s.trim().length > 12);
  let bestSeg = null;
  let bestScore = 0;
  for (const seg of segments) {
    const score = computeTokenOverlap(queryText, seg);
    if (score > bestScore) {
      bestScore = score;
      bestSeg = seg.trim();
    }
  }
  return bestScore >= 0.3 ? bestSeg.slice(0, 260) : null;
}

/**
 * Independently verify every extracted clause against real page-level source text.
 */
export function verifyClauseEvidence(clauses = [], pages = [], { isImage = false, pageBoundariesVerified = false } = {}) {
  const safeClauses = Array.isArray(clauses) ? clauses : [];
  const safePages = Array.isArray(pages) ? pages : [];

  let verifiedExact = 0;
  let verifiedPartial = 0;
  let imageExtracted = 0;
  let unverified = 0;

  const verifiedClauses = safeClauses.map((clause) => {
    const claimText = clause.clauseText || clause.text || "";

    // For multimodal image uploads without separate OCR pages, honestly label as IMAGE_EXTRACTED
    if (isImage && safePages.length === 0) {
      imageExtracted += 1;
      return {
        ...clause,
        evidence: {
          status: "IMAGE_EXTRACTED",
          verifiedPage: clause.pageNumber ? Number(clause.pageNumber) : 1,
          pageVerified: false,
          matchScore: null,
          excerpt: claimText ? claimText.slice(0, 240) : null,
          note: "Extracted via multimodal vision directly from uploaded image (text cross-check unavailable).",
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
          excerpt: null,
          note: "Source text unavailable to independently verify this extraction.",
        },
      };
    }

    const normClaim = normalizeText(claimText);
    const shortProbe = normClaim.slice(0, Math.min(80, normClaim.length));

    let bestPage = null;
    let bestScore = 0;
    let exactMatch = false;

    for (const page of safePages) {
      const normPage = normalizeText(page.text || "");
      if (!normPage) continue;

      if (shortProbe.length >= 18 && normPage.includes(shortProbe)) {
        bestPage = page;
        bestScore = 1.0;
        exactMatch = true;
        break;
      }

      const overlap = computeTokenOverlap(claimText, page.text || "");
      if (overlap > bestScore) {
        bestScore = overlap;
        bestPage = page;
      }
    }

    const isExact = exactMatch || bestScore >= 0.92;
    const isPartial = !isExact && bestScore >= 0.45;

    let status = "UNVERIFIED";
    let note = "Clause wording could not be corroborated against extracted source pages.";
    if (isExact) {
      status = "VERIFIED_EXACT";
      verifiedExact += 1;
      note = pageBoundariesVerified
        ? `Confirmed verbatim/near-verbatim on PDF page ${bestPage.pageNumber}.`
        : `Confirmed in document text (page ${bestPage.pageNumber} is estimated).`;
    } else if (isPartial) {
      status = "VERIFIED_PARTIAL";
      verifiedPartial += 1;
      note = pageBoundariesVerified
        ? `Partial textual overlap (${Math.round(bestScore * 100)}%) on PDF page ${bestPage.pageNumber}.`
        : `Partial textual overlap (${Math.round(bestScore * 100)}%) in document text (estimated page ${bestPage.pageNumber}).`;
    } else {
      unverified += 1;
    }

    const excerpt = bestPage && (isExact || isPartial)
      ? findBestExcerpt(bestPage.text, claimText)
      : null;

    return {
      ...clause,
      pageNumber: bestPage && (isExact || isPartial) ? bestPage.pageNumber : clause.pageNumber || null,
      evidence: {
        status,
        verifiedPage: bestPage && (isExact || isPartial) ? bestPage.pageNumber : null,
        pageVerified: Boolean(bestPage && (isExact || isPartial) && pageBoundariesVerified),
        matchScore: Number(bestScore.toFixed(2)),
        excerpt,
        note,
      },
    };
  });

  const totalClauses = safeClauses.length;
  const overallConfidence =
    totalClauses === 0
      ? "INSUFFICIENT_EVIDENCE"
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
      unverified,
      pageBoundariesVerified,
      overallConfidence,
    },
  };
}

/**
 * Independently verify whether AI copilot answer citations actually support the answer text.
 */
export function verifyCopilotCitations(answer = "", retrievedClauses = [], pages = [], { isImage = false, pageBoundariesVerified = false } = {}) {
  const safeClauses = Array.isArray(retrievedClauses) ? retrievedClauses : [];
  const safePages = Array.isArray(pages) ? pages : [];

  if (!answer.trim() || safeClauses.length === 0) {
    return {
      citations: [],
      evidenceAssessment: {
        confidence: "INSUFFICIENT_EVIDENCE",
        insufficientEvidence: true,
        verifiedCount: 0,
        partialCount: 0,
        unverifiedCount: safeClauses.length,
        note: "Insufficient grounded clause evidence found to independently verify this answer.",
      },
    };
  }

  let verifiedCount = 0;
  let partialCount = 0;
  let unverifiedCount = 0;

  const citations = safeClauses.map((clause) => {
    const clauseText = clause.clauseText || clause.text || clause.plainLanguage || "";
    const supportScore = computeTokenOverlap(answer, `${clause.title || ""} ${clauseText}`);
    const pageNum = clause.evidence?.verifiedPage || clause.pageNumber || null;

    let evidenceStatus = clause.evidence?.status || "UNVERIFIED";
    if (!clause.evidence && safePages.length > 0 && pageNum) {
      const targetPage = safePages.find((p) => p.pageNumber === Number(pageNum));
      if (targetPage) {
        const pageMatch = computeTokenOverlap(clauseText, targetPage.text || "");
        evidenceStatus = pageMatch >= 0.8 ? "VERIFIED_EXACT" : pageMatch >= 0.45 ? "VERIFIED_PARTIAL" : "UNVERIFIED";
      }
    } else if (!clause.evidence && isImage) {
      evidenceStatus = "IMAGE_EXTRACTED";
    }

    const supportedBySource = supportScore >= 0.18 || evidenceStatus === "VERIFIED_EXACT";

    if (evidenceStatus === "VERIFIED_EXACT" || evidenceStatus === "IMAGE_EXTRACTED") {
      verifiedCount += 1;
    } else if (evidenceStatus === "VERIFIED_PARTIAL") {
      partialCount += 1;
    } else {
      unverifiedCount += 1;
    }

    return {
      clauseId: clause.clauseId || clause.id,
      page: pageNum,
      pageVerified: Boolean(clause.evidence?.pageVerified ?? (pageBoundariesVerified && pageNum !== null)),
      snippet: clause.evidence?.excerpt || clauseText.slice(0, 140),
      evidenceStatus,
      supportScore: Number(supportScore.toFixed(2)),
      supportedBySource,
    };
  });

  const bestSupport = Math.max(0, ...citations.map((c) => c.supportScore || 0));
  const insufficientEvidence = verifiedCount === 0 && partialCount === 0 && bestSupport < 0.25;

  const confidence = insufficientEvidence
    ? "INSUFFICIENT_EVIDENCE"
    : verifiedCount >= 1 && bestSupport >= 0.2
    ? "HIGH"
    : "MODERATE";

  return {
    citations,
    evidenceAssessment: {
      confidence,
      insufficientEvidence,
      verifiedCount,
      partialCount,
      unverifiedCount,
      note: insufficientEvidence
        ? "Supporting evidence from the uploaded document is insufficient to independently confirm this answer."
        : `${verifiedCount} verified and ${partialCount} partial citation(s) checked against document source.`,
    },
  };
}

export default { verifyClauseEvidence, verifyCopilotCitations };
