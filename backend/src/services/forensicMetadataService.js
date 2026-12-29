/**
 * Document Integrity & Forensic Metadata Analyzer (LegalLens 2.0 Phase 5)
 *
 * Inspects PDF Info dictionaries, modification timelines, incremental saves,
 * digital signature markers, and owner-scoped duplicate document hashes strictly in RAM.
 *
 * Honesty principle:
 * - Editor metadata and ELA anomalies are risk indicators only; they cannot prove forgery alone.
 * - Digital signature marker detection does not perform external CA trust-chain validation.
 */

const SUSPICIOUS_PRODUCERS = /photoshop|gimp|canva|sejda|ilovepdf|smallpdf|pdfescape|inkscape/i;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

// Owner-scoped ephemeral hash tracker: ownerId -> Map<sha256, { sessionId, expiresAt }>
const ownerHashRegistry = new Map();

function parsePdfDate(raw = "") {
  // Format: D:YYYYMMDDHHmmSS...
  const m = raw.match(/D:(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4] || "00"}:${m[5] || "00"}:${m[6] || "00"}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function extractPdfDictField(latin1Text, fieldName) {
  const re = new RegExp(`/${fieldName}\\s*\\(([^)]{1,180})\\)`, "i");
  const m = latin1Text.match(re);
  if (!m) return null;
  return m[1].replace(/\\([()\\])/g, "$1").trim() || null;
}

/**
 * Analyze PDF container metadata & structural tamper signals strictly in RAM.
 */
export function analyzeDocumentMetadata(buffer, mimetype = "", originalname = "") {
  const isPdf =
    mimetype === "application/pdf" ||
    String(originalname).toLowerCase().endsWith(".pdf") ||
    (buffer && Buffer.isBuffer(buffer) && buffer.length >= 4 && buffer.subarray(0, 4).toString("ascii") === "%PDF");

  if (!isPdf || !buffer || !Buffer.isBuffer(buffer)) {
    return {
      isPdf: false,
      creator: null,
      producer: null,
      creationDate: null,
      modDate: null,
      hasDigitalSignature: false,
      isEncrypted: false,
      incrementalUpdates: 0,
      editorFlagged: false,
      findings: ["Non-PDF file: container metadata checks skipped (visual ELA applies for images)."],
      honestNotice: "ELA anomalies and metadata indicators alone cannot prove forgery or authenticity.",
    };
  }

  // Scan up to 1.5 MB Latin-1 slice to locate Info dict & EOF markers quickly
  const slice = buffer.subarray(0, Math.min(buffer.length, 1_500_000));
  const text = slice.toString("latin1");

  const creator = extractPdfDictField(text, "Creator");
  const producer = extractPdfDictField(text, "Producer");
  const rawCreation = extractPdfDictField(text, "CreationDate");
  const rawMod = extractPdfDictField(text, "ModDate");
  const creationDate = rawCreation ? parsePdfDate(rawCreation) : null;
  const modDate = rawMod ? parsePdfDate(rawMod) : null;

  const hasDigitalSignature = /\/ByteRange\s*\[/i.test(text) && /\/Sig\b/i.test(text);
  const isEncrypted = /\/Encrypt\b/i.test(text);

  const eofMatches = buffer.toString("latin1").match(/%%EOF/g) || [];
  const incrementalUpdates = Math.max(0, eofMatches.length - 1);

  const findings = [];
  let editorFlagged = false;

  const toolStr = `${creator || ""} ${producer || ""}`.trim();
  if (toolStr && SUSPICIOUS_PRODUCERS.test(toolStr)) {
    editorFlagged = true;
    findings.push(`Document metadata references editing/design tool (${toolStr}). Review visually for alterations.`);
  }

  if (creationDate && modDate && new Date(modDate).getTime() > new Date(creationDate).getTime() + 60_000) {
    findings.push(`Modification timestamp (${modDate}) is later than creation timestamp (${creationDate}).`);
  }

  if (incrementalUpdates > 0) {
    findings.push(`PDF contains ${incrementalUpdates} incremental save revision(s) after initial creation.`);
  }

  if (hasDigitalSignature) {
    findings.push("Digital signature marker (/ByteRange + /Sig) detected. External CA trust-chain verification not performed offline.");
  }

  if (isEncrypted) {
    findings.push("PDF encryption dictionary (/Encrypt) detected.");
  }

  if (findings.length === 0) {
    findings.push("No unusual editor tags, post-creation timestamp gaps, or incremental save revisions detected.");
  }

  return {
    isPdf: true,
    creator,
    producer,
    creationDate,
    modDate,
    hasDigitalSignature,
    isEncrypted,
    incrementalUpdates,
    editorFlagged,
    findings,
    honestNotice: "ELA anomalies and PDF metadata are risk indicators only and cannot prove forgery by themselves.",
  };
}

/**
 * Record & check duplicate SHA-256 hash strictly within the same authenticated ownerId.
 */
export function checkOwnerDuplicateHash(ownerId, sha256, sessionId) {
  if (!ownerId || !sha256) return { isDuplicate: false, previousSessionId: null };

  const now = Date.now();
  let map = ownerHashRegistry.get(ownerId);
  if (!map) {
    map = new Map();
    ownerHashRegistry.set(ownerId, map);
  }

  // Cleanup expired hashes
  for (const [hash, entry] of map.entries()) {
    if (now >= entry.expiresAt) map.delete(hash);
  }

  const existing = map.get(sha256);
  const isDuplicate = Boolean(existing && existing.sessionId !== sessionId);
  const previousSessionId = isDuplicate ? existing.sessionId : null;

  map.set(sha256, { sessionId, expiresAt: now + DEFAULT_TTL_MS });
  return { isDuplicate, previousSessionId };
}

export function deleteOwnerSessionHashes(ownerId, sessionId) {
  if (!ownerId || !sessionId) return 0;
  const map = ownerHashRegistry.get(ownerId);
  if (!map) return 0;
  let removed = 0;
  for (const [hash, entry] of map.entries()) {
    if (entry.sessionId === sessionId) {
      map.delete(hash);
      removed++;
    }
  }
  if (map.size === 0) ownerHashRegistry.delete(ownerId);
  return removed;
}

export function _resetOwnerHashRegistry() {
  ownerHashRegistry.clear();
}

export default {
  analyzeDocumentMetadata,
  checkOwnerDuplicateHash,
  deleteOwnerSessionHashes,
  _resetOwnerHashRegistry,
};
