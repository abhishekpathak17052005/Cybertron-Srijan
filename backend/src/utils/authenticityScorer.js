/**
 * Honest Document Authenticity Scorer & Unified Evidence State Model (LL-005)
 *
 * Unified Evidence States:
 * - QR_DECODED
 * - CERTIFICATE_DETECTED
 * - REGISTRY_VERIFIED
 * - REGISTRY_UNAVAILABLE
 * - SIGNATURE_MARKER_DETECTED
 * - SIGNATURE_CRYPTOGRAPHICALLY_VERIFIED
 * - POTENTIAL_TAMPERING
 * - INSUFFICIENT_EVIDENCE
 */

export function calculateAuthenticityScore(forensicResult = {}, statutoryResult = {}, semanticResult = {}) {
  const sForensic = typeof forensicResult.elaScore === "number" ? forensicResult.elaScore : null;
  const sStatutory = typeof statutoryResult.statutoryScore === "number" ? statutoryResult.statutoryScore : null;
  const sSemantic = typeof semanticResult.semanticAuthenticityScore === "number" ? semanticResult.semanticAuthenticityScore : null;

  // Compute weighted score ONLY from layers with actual available evidence
  const components = [];
  if (sForensic !== null) components.push({ score: sForensic, weight: 0.25 });
  if (sStatutory !== null) components.push({ score: sStatutory, weight: 0.4 });
  if (sSemantic !== null) components.push({ score: sSemantic, weight: 0.35 });

  let finalScore = 0;
  if (components.length > 0) {
    const totalWeight = components.reduce((acc, c) => acc + c.weight, 0);
    const weighted = components.reduce((acc, c) => acc + c.score * (c.weight / totalWeight), 0);
    finalScore = Math.round(Math.max(0, Math.min(100, weighted)));
  }

  // Safety overrides
  if (forensicResult.tamperAlert) {
    finalScore = Math.min(finalScore, 35);
  }
  if (semanticResult.chronologyCheck?.isChronologicallySound === false) {
    finalScore = Math.min(finalScore, 38);
  }

  // Unified evidence state list
  const evidenceStates = [];
  if (forensicResult.tamperAlert) evidenceStates.push("POTENTIAL_TAMPERING");
  if (statutoryResult.qrDetected) evidenceStates.push("QR_DECODED");
  if (statutoryResult.certificateNumber && !statutoryResult.qrDetected) evidenceStates.push("CERTIFICATE_DETECTED");
  if (statutoryResult.registryVerified === true) evidenceStates.push("REGISTRY_VERIFIED");
  else evidenceStates.push("REGISTRY_UNAVAILABLE");

  if (evidenceStates.length === 1 && evidenceStates[0] === "REGISTRY_UNAVAILABLE" && components.length === 0) {
    evidenceStates.push("INSUFFICIENT_EVIDENCE");
  }

  // Honest classification verdict (never claim VERIFIED_VALID without real registry verification!)
  let verdict = "CAUTION_INCOMPLETE";
  if (forensicResult.tamperAlert || semanticResult.chronologyCheck?.isChronologicallySound === false) {
    verdict = "HIGH_RISK_TAMPERED";
  } else if (finalScore >= 90 && statutoryResult.registryVerified === true) {
    verdict = "VERIFIED_VALID";
  } else if (finalScore >= 65) {
    verdict = "MODERATE_AUTHENTICITY_VERIFIED";
  } else {
    verdict = "CAUTION_INCOMPLETE";
  }

  const badges = [];

  // Badge 1: Statutory / Registry Evidence
  if (statutoryResult.registryVerified === true) {
    badges.push({
      label: "Registry Verified",
      status: "PASS",
      evidenceState: "REGISTRY_VERIFIED",
      details: `${statutoryResult.registryDomain || "Registry"} Cert #${statutoryResult.certificateNumber || "Verified"}`,
    });
  } else if (statutoryResult.qrDetected) {
    badges.push({
      label: "QR Decoded (Unverified)",
      status: "WARN",
      evidenceState: "QR_DECODED",
      details: `Decoded Cert #${statutoryResult.certificateNumber || "unknown"}. Live registry verification unavailable.`,
    });
  } else if (statutoryResult.certificateNumber) {
    badges.push({
      label: "Certificate Detected",
      status: "WARN",
      evidenceState: "CERTIFICATE_DETECTED",
      details: `Text ref #${statutoryResult.certificateNumber}${statutoryResult.stampAmountPaid ? ` (${statutoryResult.stampAmountPaid})` : ""}. Registry verification unavailable.`,
    });
  } else {
    badges.push({
      label: "Registry Evidence Missing",
      status: "WARN",
      evidenceState: "REGISTRY_UNAVAILABLE",
      details: "No verifiable e-Stamp QR or certificate number detected.",
    });
  }

  // Badge 2: Compression / Stream Indicator (explicitly NOT conclusive proof)
  if (forensicResult.tamperAlert) {
    badges.push({
      label: "Compression Anomaly",
      status: "FAIL",
      evidenceState: "POTENTIAL_TAMPERING",
      details: `ELA variance spike (${forensicResult.maxCompressionDiscrepancy ?? "N/A"}) — risk indicator only, not conclusive proof of forgery.`,
    });
  } else if (forensicResult.sourceType === "DIGITAL_PDF") {
    badges.push({
      label: "Document Stream Indicator",
      status: "PASS",
      evidenceState: "INSUFFICIENT_EVIDENCE",
      details: "Digital PDF structure intact (does not independently prove authenticity).",
    });
  } else {
    badges.push({
      label: "ELA Compression Indicator",
      status: "PASS",
      evidenceState: "INSUFFICIENT_EVIDENCE",
      details: "No localized ELA spike detected (indicator only, not conclusive proof).",
    });
  }

  // Badge 3: Chronological Sequence (NEVER default unknown to PASS!)
  const chronoState = semanticResult.chronologyCheck?.isChronologicallySound;
  if (chronoState === true) {
    badges.push({
      label: "Chronological Sequence",
      status: "PASS",
      details: `Stamp (${semanticResult.chronologyCheck.stampPurchaseDate || "found"}) precedes Signing (${semanticResult.chronologyCheck.executionDate || "found"})`,
    });
  } else if (chronoState === false) {
    badges.push({
      label: "Chronological Sequence",
      status: "FAIL",
      details: semanticResult.chronologyCheck?.issue || "Stamp purchase date post-dates agreement execution",
    });
  } else {
    badges.push({
      label: "Chronological Sequence",
      status: "WARN",
      evidenceState: "INSUFFICIENT_EVIDENCE",
      details: semanticResult.chronologyCheck?.issue || "Insufficient date evidence to verify sequence.",
    });
  }

  // Badge 4: Witness & Execution Evidence (NEVER default null to PASS!)
  const witnesses = semanticResult.executionHealth?.witnessCount;
  const bothSigned = semanticResult.executionHealth?.bothPartiesSigned;
  if (witnesses === null || witnesses === undefined) {
    badges.push({
      label: "Witness Verification",
      status: "WARN",
      evidenceState: "INSUFFICIENT_EVIDENCE",
      details: "Insufficient execution evidence to count witness attestations.",
    });
  } else if (witnesses >= 2 && bothSigned === true) {
    badges.push({
      label: "Witness Verification",
      status: "PASS",
      details: `${witnesses} numbered witnesses detected alongside party recitals.`,
    });
  } else if (witnesses >= 1) {
    badges.push({
      label: "Witness Verification",
      status: "WARN",
      details: `${witnesses} witness found; 2 independent witnesses are typically required.`,
    });
  } else {
    badges.push({
      label: "Witness Verification",
      status: "FAIL",
      details: "No witness attestations confirmed in extracted text.",
    });
  }

  const discrepancies = [];
  const flaggedIssues = [];

  if (forensicResult.tamperAlert) {
    discrepancies.push("Localized compression variance anomaly detected (indicator only — requires human review).");
  }
  if (statutoryResult.registryVerified !== true) {
    flaggedIssues.push("Independent live government registry verification is unavailable in this environment.");
  }
  if (forensicResult.sourceType === "COMPRESSED_SCAN_OR_MESSAGING_APP") {
    flaggedIssues.push("EXIF/PDF metadata stripped (common for mobile/messaging scans).");
  }
  if (Array.isArray(semanticResult.anomaliesDetected) && semanticResult.anomaliesDetected.length > 0) {
    discrepancies.push(...semanticResult.anomaliesDetected);
  }

  return {
    score: finalScore,
    verdict,
    evidenceStates,
    badges,
    discrepancies,
    flaggedIssues,
  };
}

export default { calculateAuthenticityScore };
