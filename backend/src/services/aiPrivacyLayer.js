import { scanPromptInjection, scanAndRedactPII } from "./securityScannerService.js";

/**
 * Centralized Privacy-Aware External AI Input Preparation Layer (LL-001)
 *
 * Ensures EVERY external AI request (document analysis, semantic forensics,
 * embeddings, and RAG copilot) applies consistent prompt-injection quarantine
 * and PII redaction when protection is enabled.
 *
 * Image Redaction Gate:
 * - Raw image bytes cannot be reliably PII-redacted without local OCR pixel masking.
 * - In strict protected mode (redactPii=true & no explicit unredacted consent),
 *   external image transmission is blocked with an explicit disclosure error.
 */

export function prepareTextForExternalAI(text = "", { redactPii = true } = {}) {
  const injectionScan = scanPromptInjection(String(text || ""));
  const piiScan = scanAndRedactPII(injectionScan.sanitizedText, { redact: Boolean(redactPii) });

  return {
    safeText: piiScan.redactedText,
    injectionScan: {
      status: injectionScan.status,
      riskScore: injectionScan.riskScore,
      findings: injectionScan.findings,
      invisibleCharCount: injectionScan.invisibleCharCount,
    },
    piiScan: {
      redactionApplied: piiScan.redactionApplied,
      totalFound: piiScan.totalFound,
      breakdown: piiScan.breakdown,
    },
  };
}

/**
 * Enforce image redaction policy before transmitting image buffers to external vision AI.
 */
export function enforceImagePrivacyGate({
  isImage = false,
  redactPii = true,
  allowUnredactedImageAI = false,
} = {}) {
  if (!isImage) {
    return { allowed: true, reason: null };
  }

  if (redactPii && !allowUnredactedImageAI) {
    return {
      allowed: false,
      reason:
        "Image PII redaction is not yet supported locally. Disable 'Redact PII' with explicit consent to send image pixels to the external AI provider, or upload a text-searchable PDF/DOCX.",
    };
  }

  return { allowed: true, reason: null };
}

/**
 * Sanitize an array of retrieved clause objects before passing to external LLM / embeddings.
 */
export function sanitizeClausesForExternalAI(clauses = [], { redactPii = true } = {}) {
  return (Array.isArray(clauses) ? clauses : []).map((clause) => {
    const textPrep = prepareTextForExternalAI(clause.clauseText || clause.text || "", { redactPii });
    const plainPrep = prepareTextForExternalAI(clause.plainLanguage || "", { redactPii });
    return {
      ...clause,
      clauseText: textPrep.safeText,
      text: textPrep.safeText,
      plainLanguage: plainPrep.safeText,
    };
  });
}

export default {
  prepareTextForExternalAI,
  enforceImagePrivacyGate,
  sanitizeClausesForExternalAI,
};
