import crypto from "crypto";

const DEFAULT_SECRET = "legallens_secure_hmac_secret_key_2026_spec_production_environment";
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function getSecret() {
  return process.env.JWT_SECRET || DEFAULT_SECRET;
}

/**
 * Escape dynamic strings before inserting into HTML responses / email templates.
 */
export function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Generate an expiring HMAC-SHA256 token for email one-click actions.
 * Format: "<expTimestamp>.<hexSignature>"
 */
export function generateActionToken(taskId, action, ttlMs = DEFAULT_TTL_MS) {
  const secret = getSecret();
  const exp = Date.now() + ttlMs;
  const payload = `${taskId}:${action}:${exp}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return `${exp}.${sig}`;
}

/**
 * Verify an HMAC-SHA256 token (supports both new expiring tokens and legacy tokens).
 * Uses constant-time timingSafeEqual to prevent timing side-channel attacks.
 */
export function verifyActionToken(taskId, action, token) {
  if (!taskId || !action || !token || typeof token !== "string") return false;

  const secret = getSecret();
  let expectedHex;
  let providedHex;

  if (token.includes(".")) {
    const [expStr, sigHex] = token.split(".");
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || Date.now() > exp || !sigHex) return false;
    expectedHex = crypto.createHmac("sha256", secret).update(`${taskId}:${action}:${exp}`).digest("hex");
    providedHex = sigHex;
  } else {
    expectedHex = crypto.createHmac("sha256", secret).update(`${taskId}:${action}`).digest("hex");
    providedHex = token;
  }

  try {
    const expectedBuffer = Buffer.from(expectedHex, "hex");
    const providedBuffer = Buffer.from(providedHex, "hex");
    if (expectedBuffer.length !== providedBuffer.length) return false;
    return crypto.timingSafeEqual(expectedBuffer, providedBuffer);
  } catch {
    return false;
  }
}

export default { generateActionToken, verifyActionToken, escapeHtml };
