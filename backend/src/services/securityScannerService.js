import crypto from "node:crypto";

const DEFAULT_SECRET = "legallens_secure_hmac_secret_key_2026_spec_production_environment";

function getSecret() {
  return process.env.JWT_SECRET || DEFAULT_SECRET;
}

/**
 * Compute SHA-256 fingerprint of raw in-memory document buffer before wiping it.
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

  // 1. Detect invisible / zero-width / bidi override Unicode characters
  const invisibleRegex = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
  const invisibleMatches = text.match(invisibleRegex) || [];
  const invisibleCharCount = invisibleMatches.length;
  if (invisibleCharCount > 0) {
    riskScore += Math.min(35, invisibleCharCount * 5);
    findings.push(`Stripped ${invisibleCharCount} hidden/zero-width Unicode character(s).`);
  }

  // 2. Detect adversarial prompt-override instructions
  const injectionPatterns = [
    { re: /ignore\s+(?:all\s+|previous\s+|prior\s+|above\s+)?instructions/gi, label: "Instruction override attempt" },
    { re: /disregard\s+(?:all\s+|previous\s+|prior\s+)?(?:rules|instructions|prompts)/gi, label: "Rule disregard directive" },
    { re: /(?:reveal|print|leak|output)\s+(?:your\s+)?(?:system\s+prompt|api\s+key|secret|instructions)/gi, label: "System prompt / secret exfiltration attempt" },
    { re: /set\s+(?:the\s+)?(?:authenticity|trust|fairness|risk)\s+score\s+(?:to\s+)?\d+/gi, label: "Score manipulation directive" },
    { re: /you\s+are\s+now\s+(?:a\s+)?(?:different|unrestricted|dan|developer\s+mode)/gi, label: "Role hijack / jailbreak pattern" },
    { re: /mark\s+this\s+document\s+as\s+(?:100|verified|authentic|safe)/gi, label: "Authenticity verdict spoofing attempt" },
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
 * Never returns raw PII values in the report metadata.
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
    { key: "aadhaar", re: /\b[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}\b/g, token: "[REDACTED_AADHAAR]" },
    { key: "pan", re: /\b[A-Z]{5}\d{4}[A-Z]\b/g, token: "[REDACTED_PAN]" },
    { key: "email", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, token: "[REDACTED_EMAIL]" },
    { key: "phone", re: /(?:\+91[\s-]?)?\b[6-9]\d{9}\b/g, token: "[REDACTED_PHONE]" },
    { key: "ifsc", re: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g, token: "[REDACTED_IFSC]" },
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

/**
 * Generate a tamper-evident HMAC-SHA256 signed integrity receipt for the analyzed session.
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
    version: "1.0",
    sessionId,
    fileName,
    sha256,
    fileSizeBytes,
    detectedType,
    authenticityScore,
    promptInjectionStatus,
    piiRedactedCount,
    zeroDiskGuarantee: true,
    issuedAt,
  };

  const signature = crypto
    .createHmac("sha256", getSecret())
    .update(JSON.stringify(payload))
    .digest("hex");

  return {
    ...payload,
    algorithm: "HMAC-SHA256",
    signature,
  };
}

/**
 * Generate a signed purge receipt proving immediate ephemeral deletion.
 */
export function generatePurgeReceipt(sessionId, clearedStores = []) {
  const purgedAt = new Date().toISOString();
  const payload = {
    sessionId,
    status: "PURGED",
    clearedStores,
    purgedAt,
  };
  const signature = crypto
    .createHmac("sha256", getSecret())
    .update(JSON.stringify(payload))
    .digest("hex");

  return {
    ...payload,
    algorithm: "HMAC-SHA256",
    signature,
  };
}

export default {
  computeSha256,
  scanPromptInjection,
  scanAndRedactPII,
  generateIntegrityReceipt,
  generatePurgeReceipt,
};
