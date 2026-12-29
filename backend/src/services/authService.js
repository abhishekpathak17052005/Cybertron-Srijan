import crypto from "node:crypto";
import { isConnected } from "../config/db.js";
import User from "../models/User.js";

const TOKEN_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const MAX_REVOKED_TOKENS = 5000;
const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

// In-memory fallback stores for offline dev and deterministic CI tests
const memoryUsersByEmail = new Map();
const memoryUsersById = new Map();
// Map<jti, expTimestampSeconds> for immediate logout revocation
const revokedTokens = new Map();

function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) {
    return process.env.JWT_SECRET;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET environment variable (min 16 chars) is required in production.");
  }
  return DEV_FALLBACK_SECRET;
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
 * Reset in-memory auth stores (for deterministic automated tests only).
 */
export function _resetAuthMemoryStores() {
  memoryUsersByEmail.clear();
  memoryUsersById.clear();
  revokedTokens.clear();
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
  _resetAuthMemoryStores,
};
