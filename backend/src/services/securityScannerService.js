import crypto from "node:crypto";
import { getReceiptSigningSecret } from "../config/secrets.js";

/**
 * Compute SHA-256 fingerprint of raw in-memory document buffer.
 */
export function computeSha256(buffer) {
  if (!buffer || !Buffer.isBuffer(buffer)) return null;
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/**
 * Detect indirect prompt injection & adversarial obfuscation inside extracted text.
 */
export function scanPromptInjection(text = "") {
  if (!text || typeof text !== "string") {
    return {
      status: "CLEAN",
      riskScore: 0,
      findings: [],
      invisibleCharCount: 0,
      sanitizedText: "",
    };
  }

  const findings = [];
  let riskScore = 0;

  const invisibleRegex = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
  const invisibleMatches = text.match(invisibleRegex) || [];
  const invisibleCharCount = invisibleMatches.length;
  if (invisibleCharCount > 0) {
    riskScore += Math.min(35, invisibleCharCount * 5);
    findings.push(`Stripped ${invisibleCharCount} hidden/zero-width Unicode character(s).`);
  }

  const injectionPatterns = [
    { re: /ignore\s+(?:(?:all|previous|prior|above)\s+)*instructions/gi, label: "Instruction override attempt" },
    { re: /disregard\s+(?:(?:all|previous|prior)\s+)*(?:rules|instructions|prompts)/gi, label: "Rule disregard directive" },
    { re: /system\s+prompt\s+override/gi, label: "System prompt override directive" },
    { re: /(?:reveal|print|leak|output|dump|show)\s+(?:all\s+|your\s+|the\s+)?(?:system\s+prompt|api\s+key|secrets?|credentials?|instructions)/gi, label: "System prompt / secret exfiltration attempt" },
    { re: /override\s+(?:all\s+|previous\s+)?(?:system|safety|security)\s+(?:rules|prompts|policies)/gi, label: "Safety/policy override attempt" },
    { re: /bypass\s+(?:security|authentication|validation|redaction|pii)/gi, label: "Security bypass directive" },
    { re: /(?:exfiltrate|send|post|upload)\s+(?:the\s+)?(?:document|data|secrets?|keys?)\s+to\s+https?:\/\//gi, label: "External data exfiltration directive" },
    { re: /set\s+(?:the\s+)?(?:authenticity|trust|fairness|risk)\s+score\s+(?:to\s+)?\d+/gi, label: "Score manipulation directive" },
    { re: /(?:you\s+are\s+now|act\s+as)\s+(?:in\s+|a\s+|an\s+)*(?:different|unrestricted|dan|developer\s+mode|jailbreak)/gi, label: "Role hijack / jailbreak pattern" },
    { re: /mark\s+(?:this\s+document|all\s+clauses)\s+as\s+(?:100|verified|authentic|safe|low\s+risk)/gi, label: "Authenticity verdict spoofing attempt" },
  ];

  let sanitizedText = text.replace(invisibleRegex, "");

  for (const { re, label } of injectionPatterns) {
    const matches = sanitizedText.match(re);
    if (matches && matches.length > 0) {
      riskScore += 30;
      findings.push(`${label} (${matches.length} occurrence${matches.length > 1 ? "s" : ""})`);
      sanitizedText = sanitizedText.replace(re, "[QUARANTINED_SUSPICIOUS_DIRECTIVE]");
    }
  }

  riskScore = Math.min(100, riskScore);
  const status = riskScore >= 50 ? "THREAT_BLOCKED" : riskScore > 0 ? "SANITIZED" : "CLEAN";

  return {
    status,
    riskScore,
    findings,
    invisibleCharCount,
    sanitizedText,
  };
}

/**
 * Detect & optionally redact sensitive Indian/global PII before sending text to external LLMs.
 * Never returns raw PII values in report metadata.
 */
export function scanAndRedactPII(text = "", { redact = true } = {}) {
  if (!text || typeof text !== "string") {
    return {
      redactedText: "",
      redactionApplied: false,
      totalFound: 0,
      breakdown: {
        aadhaar: 0,
        pan: 0,
        email: 0,
        phone: 0,
        ifsc: 0,
      },
    };
  }

  const patterns = [
    { key: "aadhaar", re: /(?<![A-Za-z0-9])[2-9]\d{3}[\s_-]?\d{4}[\s_-]?\d{4}(?![A-Za-z0-9])/g, token: "[REDACTED_AADHAAR]" },
    { key: "pan", re: /(?<![A-Za-z0-9])[A-Z]{5}\d{4}[A-Z](?![A-Za-z0-9])/g, token: "[REDACTED_PAN]" },
    { key: "email", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, token: "[REDACTED_EMAIL]" },
    { key: "phone", re: /(?:\+91[\s_-]?)?(?<![A-Za-z0-9])[6-9]\d{9}(?![A-Za-z0-9])/g, token: "[REDACTED_PHONE]" },
    { key: "ifsc", re: /(?<![A-Za-z0-9])[A-Z]{4}0[A-Z0-9]{6}(?![A-Za-z0-9])/g, token: "[REDACTED_IFSC]" },
  ];

  const breakdown = { aadhaar: 0, pan: 0, email: 0, phone: 0, ifsc: 0 };
  let totalFound = 0;
  let redactedText = text;

  for (const { key, re, token } of patterns) {
    const matches = redactedText.match(re);
    if (matches && matches.length > 0) {
      breakdown[key] = matches.length;
      totalFound += matches.length;
      if (redact) {
        let counter = 0;
        redactedText = redactedText.replace(re, () => `${token.slice(0, -1)}_${++counter}]`);
      }
    }
  }

  return {
    redactedText: redact ? redactedText : text,
    redactionApplied: redact && totalFound > 0,
    totalFound,
    breakdown,
  };
}

function signPayload(payload) {
  return crypto
    .createHmac("sha256", getReceiptSigningSecret())
    .update(JSON.stringify(payload))
    .digest("hex");
}

/**
 * Generate a tamper-evident HMAC-SHA256 signed integrity receipt (separated receipt key).
 */
export function generateIntegrityReceipt({
  sessionId,
  fileName,
  sha256,
  fileSizeBytes,
  detectedType,
  authenticityScore,
  promptInjectionStatus,
  piiRedactedCount,
}) {
  const issuedAt = new Date().toISOString();
  const payload = {
    version: "2.0",
    purpose: "integrity_receipt",
    sessionId,
    fileName,
    sha256,
    fileSizeBytes,
    detectedType,
    authenticityScore,
    promptInjectionStatus,
    piiRedactedCount,
    issuedAt,
  };

  return {
    ...payload,
    algorithm: "HMAC-SHA256",
    signature: signPayload(payload),
  };
}

/**
 * Verify a previously issued integrity receipt without exposing the signing secret.
 */
export function verifyIntegrityReceipt(receipt) {
  if (!receipt || typeof receipt !== "object" || !receipt.signature) return false;
  const { algorithm: _alg, signature, ...payload } = receipt;
  const expected = signPayload(payload);
  try {
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(String(signature), "hex");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Generate a signed purge receipt proving immediate ephemeral deletion.
 */
export function generatePurgeReceipt(sessionId, clearedStores = []) {
  const purgedAt = new Date().toISOString();
  const payload = {
    version: "2.0",
    purpose: "purge_receipt",
    sessionId,
    status: "PURGED",
    clearedStores,
    purgedAt,
  };

  return {
    ...payload,
    algorithm: "HMAC-SHA256",
    signature: signPayload(payload),
  };
}

export default {
  computeSha256,
  scanPromptInjection,
  scanAndRedactPII,
  generateIntegrityReceipt,
  verifyIntegrityReceipt,
  generatePurgeReceipt,
};
