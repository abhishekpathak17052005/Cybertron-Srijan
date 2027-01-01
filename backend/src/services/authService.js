import crypto from "node:crypto";
import { isConnected } from "../config/db.js";
import User from "../models/User.js";

import { getJwtSecret } from "../config/secrets.js";

const TOKEN_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const MAX_REVOKED_TOKENS = 5000;

// In-memory fallback stores for offline dev and deterministic CI tests
const memoryUsersByEmail = new Map();
const memoryUsersById = new Map();
// Map<jti, expTimestampSeconds> for immediate logout revocation
const revokedTokens = new Map();
// Map<tokenHash, { userId, email, used, expiresAt, issuedAt }> for hashed one-time email verification (LL-050)
const emailVerificationTokens = new Map();
const emailVerifyLastSentByUser = new Map();
const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const EMAIL_VERIFY_COOLDOWN_MS = 60 * 1000;
const MAX_VERIFY_TOKENS = 2000;

function hashOpaqueToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken)).digest("hex");
}

function safeTokenEquals(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(input) {
  const normalized = String(input).replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64").toString("utf8");
}

/**
 * Hash password using Node's built-in scrypt with a random per-user 16-byte salt.
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

/**
 * Verify password using constant-time comparison.
 */
export function verifyPassword(password, storedHash) {
  if (!password || !storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(keyHex, "hex");
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

/**
 * Issue a signed HS256 JWT token with unique jti for revocation.
 */
export function issueAuthToken(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + TOKEN_TTL_SECONDS;
  const jti = crypto.randomUUID();
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.name,
      jti,
      iat: nowSec,
      exp,
    })
  );
  const data = `${header}.${payload}`;
  const sig = base64UrlEncode(
    crypto.createHmac("sha256", getJwtSecret()).update(data).digest()
  );
  return { token: `${data}.${sig}`, expiresAt: new Date(exp * 1000).toISOString(), jti, exp };
}

/**
 * Verify an HS256 JWT token signature, expiration, and revocation status.
 */
export function verifyAuthToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const data = `${headerB64}.${payloadB64}`;

  try {
    const expectedSig = base64UrlEncode(
      crypto.createHmac("sha256", getJwtSecret()).update(data).digest()
    );
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    const actualBuf = Buffer.from(sigB64, "utf8");
    if (expectedBuf.length !== actualBuf.length) return null;
    if (!crypto.timingSafeEqual(expectedBuf, actualBuf)) return null;

    const payload = JSON.parse(base64UrlDecode(payloadB64));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.exp || nowSec >= payload.exp) return null;
    if (payload.jti && revokedTokens.has(payload.jti)) return null;

    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      jti: payload.jti,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

/**
 * Revoke a token jti immediately (on logout) and prune expired entries.
 */
export function revokeToken(jti, exp) {
  if (!jti) return;
  const nowSec = Math.floor(Date.now() / 1000);
  // Prune expired entries first
  for (const [key, tokenExp] of revokedTokens.entries()) {
    if (nowSec >= tokenExp) revokedTokens.delete(key);
  }
  if (revokedTokens.size >= MAX_REVOKED_TOKENS) {
    const oldest = revokedTokens.keys().next().value;
    if (oldest) revokedTokens.delete(oldest);
  }
  revokedTokens.set(jti, exp || nowSec + TOKEN_TTL_SECONDS);
}

function toPublicUser(doc) {
  return {
    id: (doc._id ? doc._id.toString() : doc.id),
    name: doc.name,
    email: doc.email,
    emailVerified: Boolean(doc.emailVerified),
    emailVerifiedAt: doc.emailVerifiedAt ? new Date(doc.emailVerifiedAt).toISOString() : null,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

/**
 * Register a new user (MongoDB when connected, in-memory fallback otherwise).
 */
export async function registerUser({ name, email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanName = name.trim();
  const passwordHash = hashPassword(password);

  if (isConnected()) {
    const existing = await User.findOne({ email: normalizedEmail }).lean();
    if (existing) {
      const err = new Error("An account with this email already exists.");
      err.statusCode = 409;
      throw err;
    }
    const created = await User.create({ name: cleanName, email: normalizedEmail, passwordHash });
    return toPublicUser(created);
  }

  if (memoryUsersByEmail.has(normalizedEmail)) {
    const err = new Error("An account with this email already exists.");
    err.statusCode = 409;
    throw err;
  }

  const user = {
    id: `usr_${crypto.randomUUID().slice(0, 12)}`,
    name: cleanName,
    email: normalizedEmail,
    passwordHash,
    emailVerified: false,
    emailVerifiedAt: null,
    createdAt: new Date().toISOString(),
  };
  memoryUsersByEmail.set(normalizedEmail, user);
  memoryUsersById.set(user.id, user);
  return toPublicUser(user);
}

/**
 * Authenticate user credentials and return public user profile if valid.
 */
export async function authenticateUser({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();

  if (isConnected()) {
    const doc = await User.findOne({ email: normalizedEmail }).select("+passwordHash").lean();
    if (!doc || !verifyPassword(password, doc.passwordHash)) {
      return null;
    }
    return toPublicUser(doc);
  }

  const memUser = memoryUsersByEmail.get(normalizedEmail);
  if (!memUser || !verifyPassword(password, memUser.passwordHash)) {
    return null;
  }
  return toPublicUser(memUser);
}

/**
 * Fetch public user profile by ID.
 */
export async function getUserById(userId) {
  if (!userId) return null;
  if (isConnected()) {
    try {
      const doc = await User.findById(userId).lean();
      return doc ? toPublicUser(doc) : null;
    } catch {
      return null;
    }
  }
  const memUser = memoryUsersById.get(userId);
  return memUser ? toPublicUser(memUser) : null;
}

/**
 * Issue a one-time email verification token for an authenticated user (LL-050).
 * Stores only the SHA-256 hash, enforces cooldown (outside test) and bounded storage,
 * and invalidates any prior active verification token for the same user.
 */
export async function issueEmailVerificationToken(userId, ttlMs = EMAIL_VERIFY_TTL_MS) {
  const user = await getUserById(userId);
  if (!user) {
    const err = new Error("Account not found.");
    err.statusCode = 404;
    throw err;
  }

  const now = Date.now();
  // LL-059: Prune expired entries & bound cooldown map size.
  for (const [uid, ts] of emailVerifyLastSentByUser.entries()) {
    if (now - ts >= EMAIL_VERIFY_COOLDOWN_MS) emailVerifyLastSentByUser.delete(uid);
  }
  const lastSent = emailVerifyLastSentByUser.get(user.id) || 0;
  if (process.env.NODE_ENV !== "test" && now - lastSent < EMAIL_VERIFY_COOLDOWN_MS) {
    const err = new Error("Please wait 60 seconds before requesting another verification email.");
    err.statusCode = 429;
    throw err;
  }
  if (emailVerifyLastSentByUser.size >= MAX_VERIFY_TOKENS) {
    const oldestUid = emailVerifyLastSentByUser.keys().next().value;
    if (oldestUid) emailVerifyLastSentByUser.delete(oldestUid);
  }

  for (const [tokHash, rec] of emailVerificationTokens.entries()) {
    if (rec.userId === user.id || now >= rec.expiresAt || rec.used) {
      emailVerificationTokens.delete(tokHash);
    }
  }
  if (emailVerificationTokens.size >= MAX_VERIFY_TOKENS) {
    const oldest = emailVerificationTokens.keys().next().value;
    if (oldest) emailVerificationTokens.delete(oldest);
  }

  const token = crypto.randomBytes(24).toString("hex");
  const tokenHash = hashOpaqueToken(token);
  const expiresAt = now + ttlMs;
  emailVerificationTokens.set(tokenHash, {
    userId: user.id,
    email: user.email,
    used: false,
    issuedAt: now,
    expiresAt,
  });
  emailVerifyLastSentByUser.set(user.id, now);
  return {
    token,
    userId: user.id,
    email: user.email,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

/**
 * Verify and consume a hashed one-time email verification token atomically (LL-060).
 * Deletes the token synchronously BEFORE any async DB lookup so concurrent requests
 * cannot both pass the initial check.
 */
export async function verifyEmailToken(token) {
  if (typeof token !== "string" || token.length < 16) {
    const err = new Error("Invalid or expired verification token.");
    err.statusCode = 400;
    throw err;
  }
  const incomingHash = hashOpaqueToken(token);
  let matchedHash = null;
  let rec = null;
  for (const [storedHash, value] of emailVerificationTokens.entries()) {
    if (safeTokenEquals(storedHash, incomingHash)) {
      matchedHash = storedHash;
      rec = value;
      break;
    }
  }
  if (!rec || rec.used || Date.now() >= rec.expiresAt) {
    const err = new Error("Invalid, expired, or already used verification token.");
    err.statusCode = 400;
    throw err;
  }

  // LL-060: Consume synchronously BEFORE any await to prevent concurrent replay races.
  rec.used = true;
  emailVerificationTokens.delete(matchedHash);
  const now = new Date();

  if (isConnected()) {
    // Atomic conditional update bound to the account's current email address.
    const updated = await User.findOneAndUpdate(
      { _id: rec.userId, email: rec.email },
      { $set: { emailVerified: true, emailVerifiedAt: now } },
      { new: true }
    ).lean();
    if (!updated) {
      const err = new Error("Verification token no longer matches an active account email.");
      err.statusCode = 400;
      throw err;
    }
    return toPublicUser(updated);
  }

  const memUser = memoryUsersById.get(rec.userId);
  if (!memUser || memUser.email !== rec.email) {
    const err = new Error("Verification token no longer matches an active account email.");
    err.statusCode = 400;
    throw err;
  }
  memUser.emailVerified = true;
  memUser.emailVerifiedAt = now.toISOString();
  return toPublicUser(memUser);
}

/**
 * Reset in-memory auth stores (for deterministic automated tests only).
 */
export function _resetAuthMemoryStores() {
  memoryUsersByEmail.clear();
  memoryUsersById.clear();
  revokedTokens.clear();
  emailVerificationTokens.clear();
  emailVerifyLastSentByUser.clear();
}

export default {
  hashPassword,
  verifyPassword,
  issueAuthToken,
  verifyAuthToken,
  revokeToken,
  registerUser,
  authenticateUser,
  getUserById,
  issueEmailVerificationToken,
  verifyEmailToken,
  _resetAuthMemoryStores,
};
