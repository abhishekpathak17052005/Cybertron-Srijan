import crypto from "node:crypto";

/**
 * Centralized Secret Management (LL-009)
 * - Eliminates all publicly known hardcoded fallback secrets.
 * - Separates keys by cryptographic purpose: JWT auth, reminder actions, and evidence receipts.
 * - Fails closed in production when required secrets are missing or weak.
 * - Uses CSPRNG ephemeral secrets only in non-production development/test environments.
 */

const MIN_SECRET_LENGTH = 24;
const ephemeralDevSecrets = new Map();

function resolveKey(purpose, envVarName) {
  const value = process.env[envVarName];
  if (typeof value === "string" && value.trim().length >= MIN_SECRET_LENGTH) {
    return value.trim();
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `Missing or weak required secret "${envVarName}" for purpose "${purpose}" (minimum ${MIN_SECRET_LENGTH} characters required in production).`
    );
  }

  if (!ephemeralDevSecrets.has(purpose)) {
    ephemeralDevSecrets.set(purpose, crypto.randomBytes(32).toString("hex"));
  }
  return ephemeralDevSecrets.get(purpose);
}

export function getJwtSecret() {
  return resolveKey("jwt_auth", "JWT_SECRET");
}

export function getActionTokenSecret() {
  return resolveKey("action_token", "ACTION_TOKEN_SECRET");
}

export function getReceiptSigningSecret() {
  return resolveKey("evidence_receipt", "RECEIPT_SIGNING_SECRET");
}

/**
 * Validate required secrets on server startup (throws immediately in production if missing).
 */
export function validateProductionSecrets() {
  if (process.env.NODE_ENV === "production") {
    getJwtSecret();
    getActionTokenSecret();
    getReceiptSigningSecret();
  }
}

export default {
  getJwtSecret,
  getActionTokenSecret,
  getReceiptSigningSecret,
  validateProductionSecrets,
};
