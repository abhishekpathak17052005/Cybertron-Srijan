import { describe, it, expect } from "vitest";

function formatExpiry(iso: string, now = Date.now()) {
  const diff = new Date(iso).getTime() - now;
  if (diff <= 0) return "Expired";
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  return `${hours}h ${mins}m left`;
}

function isCachedSessionValid(cached: any, activeUserId: string, now = Date.now()) {
  if (!cached || !cached.sessionId) return false;
  if (cached.expiresAt && now >= new Date(cached.expiresAt).getTime()) return false;
  if (cached.ownerId && activeUserId && cached.ownerId !== activeUserId) return false;
  return true;
}

describe("LegalLens Frontend Phase 11 Reliability Helpers", () => {
  it("formats session expiry countdowns accurately and flags expired sessions", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    expect(formatExpiry("2026-12-30T14:30:00Z", now)).toBe("2h 30m left");
    expect(formatExpiry("2026-12-30T11:59:00Z", now)).toBe("Expired");
  });

  it("rejects expired or cross-user cached sessions before workspace restore", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    expect(
      isCachedSessionValid({ sessionId: "s1", ownerId: "u1", expiresAt: "2026-12-31T12:00:00Z" }, "u1", now)
    ).toBe(true);
    expect(
      isCachedSessionValid({ sessionId: "s1", ownerId: "u1", expiresAt: "2026-12-30T11:00:00Z" }, "u1", now)
    ).toBe(false);
    expect(
      isCachedSessionValid({ sessionId: "s1", ownerId: "u1", expiresAt: "2026-12-31T12:00:00Z" }, "u2", now)
    ).toBe(false);
  });
});
