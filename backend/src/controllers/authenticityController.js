import { nanoid } from "nanoid";
import { runErrorLevelAnalysis } from "../services/forensicService.js";
import { extractStatutoryQR } from "../services/qrScannerService.js";
import { auditSemanticAuthenticity } from "../services/statutoryService.js";
import { calculateAuthenticityScore } from "../utils/authenticityScorer.js";
import { extractDocumentContent } from "../utils/ocrCleaner.js";
import { analyzeDocumentMetadata, checkOwnerDuplicateHash } from "../services/forensicMetadataService.js";
import { computeSha256 } from "../services/securityScannerService.js";
import AuthenticityAudit from "../models/AuthenticityAudit.js";
import { isConnected } from "../config/db.js";

/**
 * Reusable full authenticity audit orchestrator across Layers 1, 2, and 3
 * Adheres strictly to Zero-Disk mandate: all processing happens in RAM buffers.
 */
export async function runFullAuthenticityAudit({
  buffer,
  mimetype = "",
  originalname = "",
  text = "",
  sessionId = "",
  ownerId = "anonymous",
  redactPii = true,
}) {
  const activeSessionId = sessionId || `sess_${Date.now()}_${nanoid(8)}`;

  // 1. If text is not provided, extract in-memory
  let extractedText = text;
  if (!extractedText && buffer) {
    try {
      const content = await extractDocumentContent(buffer, mimetype, originalname);
      extractedText = content.text || "";
    } catch {
      extractedText = "";
    }
  }

  // 2. Layer 1: In-memory Error Level Analysis (ELA)
  const forensicResult = await runErrorLevelAnalysis(buffer, mimetype, originalname);

  // 3. Layer 2: Statutory & Registry QR Scanner
  const statutoryResult = await extractStatutoryQR(
    buffer,
    mimetype,
    originalname,
    extractedText
  );

  // 4. Layer 3: Semantic & Chronological Coherence Engine (respects PII redaction!)
  const semanticResult = await auditSemanticAuthenticity(extractedText, statutoryResult, { redactPii });

  // 4b. Layer 4 (Phase 5): PDF Metadata, Structural Integrity & Owner-Scoped Duplicate Check
  const metadataResult = analyzeDocumentMetadata(buffer, mimetype, originalname);
  const docHash = buffer ? computeSha256(buffer) : null;
  const duplicateCheck = ownerId && ownerId !== "anonymous"
    ? checkOwnerDuplicateHash(ownerId, docHash, activeSessionId)
    : { isDuplicate: false, previousSessionId: null };

  // If Layer 2 optical scan missed the certificate number but Layer 3 extracted it from document text
  // NEVER mark verified=true without an independent registry lookup (LL-005).
  if (!statutoryResult.certificateNumber && semanticResult.extractedCertificateNumber) {
    statutoryResult.certificateNumber = semanticResult.extractedCertificateNumber;
    statutoryResult.verified = false;
    statutoryResult.verificationStatus = "CERTIFICATE_DETECTED";
    if (!statutoryResult.statutoryScore || statutoryResult.statutoryScore < 65) {
      statutoryResult.statutoryScore = 70;
    }
    statutoryResult.details = `Certificate reference detected in text (${statutoryResult.certificateNumber}${statutoryResult.registryDomain ? `, ${statutoryResult.registryDomain}` : ""}). Independent live registry verification unavailable.`;
  }

  // 5. Composite Score & Badge Generation
  const scoreResult = calculateAuthenticityScore(
    forensicResult,
    statutoryResult,
    semanticResult
  );

  const auditReport = {
    forensics: {
      elaPassed: forensicResult.elaPassed,
      tamperAlert: forensicResult.tamperAlert,
      avgCompressionDelta: forensicResult.avgCompressionDelta,
      maxCompressionDiscrepancy: forensicResult.maxCompressionDiscrepancy,
      details: forensicResult.details,
      elaHeatmapDataUrl: forensicResult.elaHeatmapDataUrl || null,
    },
    statutory: {
      qrDetected: statutoryResult.qrDetected,
      registryDomain: statutoryResult.registryDomain,
      certificateNumber: statutoryResult.certificateNumber,
      stampAmountPaid: statutoryResult.stampAmountPaid,
      verified: statutoryResult.verified,
      details: statutoryResult.details,
    },
    semantics: {
      chronologySound: semanticResult.chronologyCheck?.isChronologicallySound ?? null,
      stampDate: semanticResult.chronologyCheck?.stampPurchaseDate,
      executionDate: semanticResult.chronologyCheck?.executionDate,
      commencementDate: semanticResult.chronologyCheck?.commencementDate,
      partiesMatched: semanticResult.partiesMatch?.isMatch ?? null,
      witnessesFound: semanticResult.executionHealth?.witnessCount ?? null,
      details: semanticResult.details,
    },
    metadata: {
      ...metadataResult,
      duplicateInAccount: duplicateCheck.isDuplicate,
      previousSessionId: duplicateCheck.previousSessionId,
    },
  };

  const auditPayload = {
    sessionId: activeSessionId,
    ownerId,
    fileName: originalname,
    sourceType: forensicResult.sourceType,
    score: scoreResult.score,
    verdict: scoreResult.verdict,
    auditReport,
    badges: scoreResult.badges,
    discrepancies: scoreResult.discrepancies,
    flaggedIssues: scoreResult.flaggedIssues,
  };

  // 6. Ephemeral persistence in MongoDB with 24-hour TTL
  if (isConnected()) {
    try {
      const auditDoc = new AuthenticityAudit(auditPayload);
      await auditDoc.save();
    } catch (dbErr) {
      console.warn("⚠️ [Authenticity] Audit save notice:", dbErr.message);
    }
  }

  return auditPayload;
}

/**
 * POST /api/documents/verify-authenticity
 * Dedicated endpoint for verifying document authenticity
 */
export async function verifyAuthenticity(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "No document file provided. Please upload a PDF or image file.",
      });
    }

    const { buffer, mimetype, originalname } = req.file;
    const sessionId = req.body.sessionId || `sess_${Date.now()}_${nanoid(8)}`;
    const redactPii = req.body.redactPii !== "false" && req.body.redactPii !== false;

    console.log(`🔍 [Authenticity] Verifying document (${(buffer.length / 1024).toFixed(1)} KB)`);

    const auditData = await runFullAuthenticityAudit({
      buffer,
      mimetype,
      originalname,
      sessionId,
      ownerId: req.user?.id || "anonymous",
      redactPii,
    });

    // Zero-Disk Memory Dereferencing
    req.file.buffer = null;

    return res.status(200).json({
      success: true,
      ...auditData,
    });
  } catch (error) {
    if (req.file) req.file.buffer = null;
    next(error);
  }
}

export default { verifyAuthenticity, runFullAuthenticityAudit };
