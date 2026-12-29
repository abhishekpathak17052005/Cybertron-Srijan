import crypto from "node:crypto";
import { getActionTokenSecret } from "../config/secrets.js";

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const TOKEN_PURPOSE = "reminder_action";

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
 * Generate a scoped, expiring HMAC-SHA256 token for email one-click actions.
 * Format: "<expTimestamp>.<nonce>.<hexSignature>"
 * Bound strictly to purpose, taskId, action, exp, and unique nonce.
 */
export function generateActionToken(taskId, action, ttlMs = DEFAULT_TTL_MS) {
  const secret = getActionTokenSecret();
  const exp = Date.now() + ttlMs;
  const nonce = crypto.randomBytes(8).toString("hex");
  const payload = `${TOKEN_PURPOSE}:${taskId}:${action}:${exp}:${nonce}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return `${exp}.${nonce}.${sig}`;
}

/**
 * Verify a scoped, expiring HMAC-SHA256 action token.
 * REJECTS legacy non-expiring tokens without expiry/nonce!
 * Uses constant-time timingSafeEqual to prevent timing side-channel attacks.
 */
export function verifyActionToken(taskId, action, token) {
  if (!taskId || !action || !token || typeof token !== "string") return false;

  const parts = token.split(".");
  // Strictly reject legacy non-expiring formats
  if (parts.length !== 3) return false;

  const [expStr, nonce, providedHex] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp || !nonce || !providedHex) return false;

  const secret = getActionTokenSecret();
  const payload = `${TOKEN_PURPOSE}:${taskId}:${action}:${exp}:${nonce}`;
  const expectedHex = crypto.createHmac("sha256", secret).update(payload).digest("hex");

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
