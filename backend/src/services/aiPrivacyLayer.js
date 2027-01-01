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
 * Recursively sanitize metadata objects (filenames, titles, QR metadata, obligation text)
 * so sensitive identifiers cannot leak into external AI prompts through nested properties (LL-013).
 */
export function sanitizeMetadataForExternalAI(value, { redactPii = true, allowKeys = null, depth = 0 } = {}) {
  if (depth > 5) return null;
  if (typeof value === "string") {
    return prepareTextForExternalAI(value, { redactPii }).safeText;
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeMetadataForExternalAI(item, { redactPii, depth: depth + 1 }));
  }
  if (typeof value === "object") {
    const out = {};
    const keys = Array.isArray(allowKeys) ? allowKeys : Object.keys(value);
    for (const key of keys) {
      if (!(key in value)) continue;
      if (["rawPayload", "buffer", "imageBuffer", "embedding", "ownerId", "email", "passwordHash"].includes(key)) {
        continue;
      }
      out[key] = sanitizeMetadataForExternalAI(value[key], { redactPii, depth: depth + 1 });
    }
    return out;
  }
  return null;
}

/**
 * Sanitize an array of retrieved clause objects before passing to external LLM / embeddings.
 */
export function sanitizeClausesForExternalAI(clauses = [], { redactPii = true } = {}) {
  return (Array.isArray(clauses) ? clauses : []).map((clause) => {
    const titlePrep = prepareTextForExternalAI(clause.title || "", { redactPii });
    const textPrep = prepareTextForExternalAI(clause.clauseText || clause.text || "", { redactPii });
    const plainPrep = prepareTextForExternalAI(clause.plainLanguage || "", { redactPii });
    const actionPrep = prepareTextForExternalAI(
      clause.metadata?.obligations?.action || clause.obligations?.action || "",
      { redactPii }
    );
    return {
      ...clause,
      title: titlePrep.safeText,
      clauseText: textPrep.safeText,
      text: textPrep.safeText,
      plainLanguage: plainPrep.safeText,
      obligations: clause.obligations
        ? { ...clause.obligations, action: actionPrep.safeText }
        : clause.obligations,
      metadata: clause.metadata
        ? {
            ...clause.metadata,
            obligations: clause.metadata.obligations
              ? { ...clause.metadata.obligations, action: actionPrep.safeText }
              : clause.metadata.obligations,
          }
        : clause.metadata,
    };
  });
}

export default {
  prepareTextForExternalAI,
  enforceImagePrivacyGate,
  sanitizeClausesForExternalAI,
  sanitizeMetadataForExternalAI,
};
