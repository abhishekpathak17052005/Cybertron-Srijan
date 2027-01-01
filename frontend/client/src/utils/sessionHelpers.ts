/**
 * Production Session & Forensic State Helpers (LegalLens 2.0 Phase 11.1)
 */

export type ForensicIndicatorState = "NOT_CHECKED" | "NOT_DETECTED" | "DETECTED" | "UNAVAILABLE";

export function formatExpiry(iso: string, now = Date.now()): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "Unavailable";
  const diff = ts - now;
  if (diff <= 0) return "Expired";
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  return `${hours}h ${mins}m left`;
}

/**
 * Strictly validate cached session metadata before restoring from sessionStorage (LL-026).
 * Rejects missing sessionId, missing ownerId, missing/invalid expiresAt, expired sessions,
 * or sessions owned by a different user.
 */
export function isCachedSessionValid(
  cached: any,
  activeUserId: string | null | undefined,
  now = Date.now()
): boolean {
  if (!cached || typeof cached !== "object") return false;
  if (typeof cached.sessionId !== "string" || !cached.sessionId.trim()) return false;
  if (typeof cached.ownerId !== "string" || !cached.ownerId.trim()) return false;
  if (!cached.expiresAt) return false;

  const expiresAtMs = new Date(cached.expiresAt).getTime();
  if (!Number.isFinite(expiresAtMs) || now >= expiresAtMs) return false;

  if (activeUserId && cached.ownerId !== activeUserId) return false;
  return true;
}

/**
 * Map a nullable boolean indicator to an honest forensic state (LL-024).
 */
export function toForensicIndicatorState(
  value: boolean | null | undefined,
  { unavailable = false } = {}
): ForensicIndicatorState {
  if (unavailable) return "UNAVAILABLE";
  if (value === true) return "DETECTED";
  if (value === false) return "NOT_DETECTED";
  return "NOT_CHECKED";
}
