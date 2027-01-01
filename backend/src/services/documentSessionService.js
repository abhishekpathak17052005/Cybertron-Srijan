/**
 * Document Session Registry (User-Isolated & Ephemeral)
 * Manages active uploaded documents, enforces strict ownerId isolation,
 * 24-hour TTL expiration, bounded memory cache size, and periodic cleanup.
 *
 * SECURITY: There is NO server-wide latestUploadedSessionId fallback.
 */

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_SESSIONS = 100;
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes

const documentSessions = new Map();

/**
 * Remove all expired sessions from memory.
 */
export function cleanupExpiredSessions(now = Date.now()) {
  let removed = 0;
  for (const [id, record] of documentSessions.entries()) {
    if (record.expiresAt && now >= record.expiresAt) {
      documentSessions.delete(id);
      removed++;
    }
  }
  return removed;
}

// Automated periodic cleanup (unref so it never blocks Node/test exit)
const cleanupTimer = setInterval(() => {
  const removed = cleanupExpiredSessions();
  if (removed > 0) {
    console.log(`🧹 [DocumentSession] Cleaned up ${removed} expired session(s).`);
  }
}, CLEANUP_INTERVAL_MS);
if (cleanupTimer.unref) cleanupTimer.unref();

/**
 * Register a newly analyzed document scoped strictly to an ownerId.
 */
export function registerSession(sessionId, sessionData, { ttlMs = DEFAULT_TTL_MS } = {}) {
  if (!sessionId) throw new Error("sessionId is required");
  if (!sessionData?.ownerId) throw new Error("ownerId is required for session isolation");

  cleanupExpiredSessions();

  // Enforce bounded memory size by evicting oldest session(s)
  while (documentSessions.size >= MAX_SESSIONS) {
    const oldestKey = documentSessions.keys().next().value;
    if (oldestKey) documentSessions.delete(oldestKey);
    else break;
  }

  const now = Date.now();
  const record = {
    sessionId,
    ownerId: sessionData.ownerId,
    documentName: sessionData.documentName || "Uploaded Document",
    documentType: sessionData.documentType || "Document",
    rawText: sessionData.rawText || "",
    pages: Array.isArray(sessionData.pages) ? sessionData.pages : [],
    pageBoundariesVerified: Boolean(sessionData.pageBoundariesVerified),
    extractionMethod: sessionData.extractionMethod || "unknown",
    isImage: Boolean(sessionData.isImage),
    evidenceSummary: sessionData.evidenceSummary || null,
    digitalTwin: sessionData.digitalTwin || null,
    complianceReport: sessionData.complianceReport || null,
    summary: sessionData.summary || {},
    financialLedger: sessionData.financialLedger || { fixedCommitments: [], contingentLiabilities: [] },
    obligations: sessionData.obligations || { user: [], counterparty: [] },
    clauses: sessionData.clauses || [],
    dag: sessionData.dag || { nodes: [], edges: [] },
    tasks: sessionData.tasks || [],
    purgeIncomplete: Boolean(sessionData.purgeIncomplete),
    pendingFailedStores: Array.isArray(sessionData.pendingFailedStores) ? sessionData.pendingFailedStores : [],
    createdAt: new Date(now).toISOString(),
    expiresAt: now + ttlMs,
  };

  documentSessions.set(sessionId, record);
  console.log(`📁 [DocumentSession] Registered session ${sessionId} (expires in ${Math.round(ttlMs / 60000)}m)`);
  return record;
}

/**
 * Get non-expired session by ID. Returns null if missing or expired.
 */
export function getSession(sessionId) {
  if (!sessionId) return null;
  const record = documentSessions.get(sessionId);
  if (!record) return null;
  if (record.expiresAt && Date.now() >= record.expiresAt) {
    documentSessions.delete(sessionId);
    return null;
  }
  return record;
}

/**
 * Delete a session explicitly (manual purge / kill switch).
 */
export function deleteSession(sessionId) {
  return documentSessions.delete(sessionId);
}

/**
 * List active non-expired sessions owned by a specific user.
 */
export function listUserSessions(ownerId) {
  if (!ownerId) return [];
  cleanupExpiredSessions();
  const result = [];
  for (const record of documentSessions.values()) {
    if (record.ownerId === ownerId) {
      result.push({
        sessionId: record.sessionId,
        documentName: record.documentName,
        documentType: record.documentType,
        createdAt: record.createdAt,
        expiresAt: new Date(record.expiresAt).toISOString(),
        clauseCount: Array.isArray(record.clauses) ? record.clauses.length : 0,
        conflictCount: Array.isArray(record.digitalTwin?.conflicts) ? record.digitalTwin.conflicts.length : 0,
        purgeIncomplete: Boolean(record.purgeIncomplete),
        pendingFailedStores: Array.isArray(record.pendingFailedStores) ? record.pendingFailedStores : [],
      });
    }
  }
  return result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * Retrieve document context strictly for the authenticated owner.
 * Throws status 404 if missing/expired, 403 if owned by another user.
 */
export function getDocumentContext(sessionId, ownerId) {
  const session = getSession(sessionId);
  if (!session) {
    const err = new Error("Document session not found or has expired.");
    err.statusCode = 404;
    throw err;
  }
  if (ownerId && session.ownerId !== ownerId) {
    const err = new Error("Forbidden: You do not have access to this document session.");
    err.statusCode = 403;
    throw err;
  }

  let textExcerpt = session.rawText ? session.rawText.slice(0, 25000) : "";
  if (!textExcerpt && session.clauses?.length) {
    textExcerpt = session.clauses
      .map((c) => `[${c.clauseId || c.id}]: ${c.title}\n${c.clauseText || c.text || c.plainLanguage || ""}`)
      .join("\n\n");
  }

  return {
    sessionId: session.sessionId,
    ownerId: session.ownerId,
    documentName: session.documentName,
    documentType: session.documentType,
    summary: session.summary,
    textExcerpt,
    pages: session.pages || [],
    pageBoundariesVerified: Boolean(session.pageBoundariesVerified),
    isImage: Boolean(session.isImage),
    clauses: session.clauses,
    hasUploadedDoc: true,
    expiresAt: new Date(session.expiresAt).toISOString(),
  };
}

/**
 * Kept strictly for backwards compatibility in logs; returns null to prevent cross-user leaks.
 */
export function getLatestSessionId() {
  return null;
}

/**
 * Test helper: clear all in-memory sessions.
 */
export function _resetDocumentSessions() {
  documentSessions.clear();
}

export default {
  registerSession,
  getSession,
  deleteSession,
  cleanupExpiredSessions,
  listUserSessions,
  getDocumentContext,
  getLatestSessionId,
  _resetDocumentSessions,
};
