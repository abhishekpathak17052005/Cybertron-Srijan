/**
 * Ephemeral Multi-Document Collection Service (LegalLens 2.0 Phase 13)
 *
 * Groups authorized active document sessions into owner-isolated collections
 * with 24-hour TTL and strict membership/expiry/purge enforcement.
 */

import { nanoid } from "nanoid";
import documentSessionService from "./documentSessionService.js";

const MAX_COLLECTIONS = 100;
const MAX_COLLECTIONS_PER_OWNER = 10;
const MAX_DOCS_PER_COLLECTION = 15;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

export const ALLOWED_DOC_ROLES = [
  "master_agreement",
  "amendment",
  "addendum",
  "nda",
  "service_agreement",
  "sow",
  "employment",
  "schedule",
  "annexure",
  "general",
];

const collections = new Map();

export function cleanupExpiredCollections(now = Date.now()) {
  for (const [id, col] of collections.entries()) {
    if (now >= col.expiresAt) collections.delete(id);
  }
}

export function createCollection({ ownerId, name, documents = [], ttlMs = DEFAULT_TTL_MS }) {
  if (!ownerId) throw Object.assign(new Error("Authenticated ownerId is required."), { statusCode: 401 });
  cleanupExpiredCollections();

  // LL-038: Per-owner cap so one user cannot evict unrelated users' collections
  const ownerCollections = [];
  for (const [id, col] of collections.entries()) {
    if (col.ownerId === ownerId) ownerCollections.push(id);
  }
  while (ownerCollections.length >= MAX_COLLECTIONS_PER_OWNER) {
    const oldestOwned = ownerCollections.shift();
    if (oldestOwned) collections.delete(oldestOwned);
  }
  if (collections.size >= MAX_COLLECTIONS) {
    throw Object.assign(new Error("Collection capacity reached. Delete unused collections and retry."), {
      statusCode: 429,
    });
  }

  const safeName = String(name || "Untitled Collection").trim().slice(0, 120);
  const inputDocs = Array.isArray(documents) ? documents.slice(0, MAX_DOCS_PER_COLLECTION) : [];
  if (inputDocs.length === 0) {
    throw Object.assign(new Error("At least one valid document session is required."), { statusCode: 400 });
  }

  const members = [];
  const seen = new Set();
  for (const item of inputDocs) {
    const sessionId = typeof item === "string" ? item : item?.sessionId;
    const role = typeof item === "object" && ALLOWED_DOC_ROLES.includes(item?.role) ? item.role : "general";
    if (!sessionId || seen.has(sessionId)) continue;

    const session = documentSessionService.getSession(sessionId);
    if (!session) {
      throw Object.assign(new Error(`Document session "${sessionId}" not found or expired.`), { statusCode: 404 });
    }
    if (session.ownerId !== ownerId) {
      throw Object.assign(new Error("Forbidden: All collection documents must belong to your account."), { statusCode: 403 });
    }
    if (session.purgeIncomplete) {
      throw Object.assign(new Error(`Session "${sessionId}" is partially purged and cannot join a collection.`), { statusCode: 409 });
    }

    seen.add(sessionId);
    members.push({ sessionId, role, addedAt: new Date().toISOString() });
  }

  if (members.length === 0) {
    throw Object.assign(new Error("No valid authorized document sessions provided."), { statusCode: 400 });
  }

  const collectionId = `col_${Date.now()}_${nanoid(6)}`;
  const now = Date.now();
  const record = {
    collectionId,
    ownerId,
    name: safeName,
    members,
    createdAt: new Date(now).toISOString(),
    expiresAt: now + ttlMs,
  };
  collections.set(collectionId, record);
  return record;
}

export function getAuthorizedCollection(collectionId, ownerId) {
  cleanupExpiredCollections();
  const col = collections.get(collectionId);
  if (!col) return null;
  if (col.ownerId !== ownerId) {
    throw Object.assign(new Error("Forbidden: You do not have access to this collection."), { statusCode: 403 });
  }

  // Prune any members that have since expired or been purged/partially purged
  const activeMembers = [];
  const activeDocs = [];
  for (const m of col.members) {
    const doc = documentSessionService.getSession(m.sessionId);
    if (doc && doc.ownerId === ownerId && !doc.purgeIncomplete) {
      activeMembers.push(m);
      activeDocs.push({ ...doc, collectionRole: m.role });
    }
  }
  col.members = activeMembers;

  return { collection: col, documents: activeDocs };
}

export function listUserCollections(ownerId) {
  cleanupExpiredCollections();
  const out = [];
  for (const col of collections.values()) {
    if (col.ownerId !== ownerId) continue;
    const validMembers = col.members.filter((m) => {
      const doc = documentSessionService.getSession(m.sessionId);
      return doc && doc.ownerId === ownerId && !doc.purgeIncomplete;
    });
    col.members = validMembers;
    out.push({
      collectionId: col.collectionId,
      name: col.name,
      documentCount: validMembers.length,
      members: validMembers,
      createdAt: col.createdAt,
      expiresAt: new Date(col.expiresAt).toISOString(),
    });
  }
  return out;
}

export function deleteCollection(collectionId, ownerId) {
  const col = collections.get(collectionId);
  if (!col) return false;
  if (col.ownerId !== ownerId) {
    throw Object.assign(new Error("Forbidden: You do not have permission to delete this collection."), { statusCode: 403 });
  }
  return collections.delete(collectionId);
}

export function _resetCollections() {
  collections.clear();
}

export default {
  ALLOWED_DOC_ROLES,
  createCollection,
  getAuthorizedCollection,
  listUserCollections,
  deleteCollection,
  _resetCollections,
};
