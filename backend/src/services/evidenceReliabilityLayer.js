/**
 * Centralized Evidence Reliability Layer (LegalLens 2.0 Phase 11)
 *
 * Normalizes evidence verification states across:
 * - Clause Intelligence
 * - Contract Comparison
 * - Contract Digital Twin & Simulator
 * - Compliance Intelligence
 * - AI Analyzer / Copilot
 * - Negotiation Workspace
 *
 * Reliability States:
 * - VERIFIED
 * - PARTIALLY_VERIFIED
 * - UNVERIFIED
 * - CONTRADICTED
 * - INSUFFICIENT_EVIDENCE
 */

export const RELIABILITY_STATES = Object.freeze({
  VERIFIED: "VERIFIED",
  PARTIALLY_VERIFIED: "PARTIALLY_VERIFIED",
  UNVERIFIED: "UNVERIFIED",
  CONTRADICTED: "CONTRADICTED",
  INSUFFICIENT_EVIDENCE: "INSUFFICIENT_EVIDENCE",
});

/**
 * Normalize module-specific verification statuses into the shared 5-state model.
 */
export function mapToReliabilityState(rawStatus = "") {
  const s = String(rawStatus || "").toUpperCase();
  if (s === "VERIFIED_EXACT" || s === "VERIFIED" || s === "REGISTRY_VERIFIED") {
    return RELIABILITY_STATES.VERIFIED;
  }
  if (
    s === "VERIFIED_PARTIAL" ||
    s === "PARTIALLY_VERIFIED" ||
    s === "CHECK_SATISFIED" ||
    s === "INFERRED" ||
    s === "QR_DECODED" ||
    s === "CERTIFICATE_DETECTED"
  ) {
    return RELIABILITY_STATES.PARTIALLY_VERIFIED;
  }
  if (s === "CONTRADICTED" || s === "POTENTIAL_TAMPERING") {
    return RELIABILITY_STATES.CONTRADICTED;
  }
  if (
    s === "INSUFFICIENT_EVIDENCE" ||
    s === "NOT_APPLICABLE" ||
    s === "JURISDICTION_UNSUPPORTED" ||
    s === "MISSING_PROVISION" ||
    s === "REGISTRY_UNAVAILABLE" ||
    s === "IMAGE_EXTRACTED"
  ) {
    return RELIABILITY_STATES.INSUFFICIENT_EVIDENCE;
  }
  return RELIABILITY_STATES.UNVERIFIED;
}

/**
 * Build a uniform, non-fabricated evidence envelope for any material conclusion.
 */
export function buildEvidenceEnvelope({
  conclusion = "",
  clauseRef = null,
  sourceExcerpt = null,
  page = null,
  pageVerified = false,
  rawStatus = "UNVERIFIED",
  uncertaintyReason = null,
  conflicts = [],
} = {}) {
  const reliability = mapToReliabilityState(rawStatus);
  const safeExcerpt = sourceExcerpt ? String(sourceExcerpt).slice(0, 320) : null;
  const safePage = typeof page === "number" && Number.isFinite(page) && page > 0 ? page : null;

  let defaultUncertainty = null;
  if (reliability === RELIABILITY_STATES.PARTIALLY_VERIFIED) {
    defaultUncertainty = "Partially corroborated against extracted source text; confirm full clause wording.";
  } else if (reliability === RELIABILITY_STATES.UNVERIFIED) {
    defaultUncertainty = "No independent source match verified for this conclusion.";
  } else if (reliability === RELIABILITY_STATES.CONTRADICTED) {
    defaultUncertainty = "Conflicts with other extracted source evidence; do not treat as confirmed fact.";
  } else if (reliability === RELIABILITY_STATES.INSUFFICIENT_EVIDENCE) {
    defaultUncertainty = "Available document material is insufficient to verify this conclusion.";
  }

  return {
    conclusion: String(conclusion || ""),
    clauseRef: clauseRef || null,
    sourceExcerpt: safeExcerpt,
    verifiedPage: pageVerified ? safePage : null,
    estimatedPage: !pageVerified ? safePage : null,
    reliability,
    rawStatus: String(rawStatus || "UNVERIFIED"),
    canPresentAsConfirmedFact: reliability === RELIABILITY_STATES.VERIFIED && conflicts.length === 0,
    uncertainty: uncertaintyReason || defaultUncertainty,
    conflicts: Array.isArray(conflicts) ? conflicts : [],
  };
}

export default {
  RELIABILITY_STATES,
  mapToReliabilityState,
  buildEvidenceEnvelope,
};
