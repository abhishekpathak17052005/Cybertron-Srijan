import { describe, it, expect } from "vitest";
import {
  formatExpiry,
  isCachedSessionValid,
  toForensicIndicatorState,
} from "../utils/sessionHelpers";

describe("LegalLens Frontend Production Helpers (Phase 11.1)", () => {
  it("formats session expiry countdowns and handles invalid/expired timestamps", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    expect(formatExpiry("2026-12-30T14:30:00Z", now)).toBe("2h 30m left");
    expect(formatExpiry("2026-12-30T11:59:00Z", now)).toBe("Expired");
    expect(formatExpiry("not-a-date", now)).toBe("Unavailable");
  });

  it("rejects incomplete, expired, or cross-user cached sessions before workspace restore (LL-026)", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    expect(
      isCachedSessionValid({ sessionId: "s1", ownerId: "u1", expiresAt: "2026-12-31T12:00:00Z" }, "u1", now)
    ).toBe(true);
    // Missing ownerId must be rejected
    expect(
      isCachedSessionValid({ sessionId: "s1", expiresAt: "2026-12-31T12:00:00Z" }, "u1", now)
    ).toBe(false);
    // Missing expiresAt must be rejected
    expect(
      isCachedSessionValid({ sessionId: "s1", ownerId: "u1" }, "u1", now)
    ).toBe(false);
    // Expired session rejected
    expect(
      isCachedSessionValid({ sessionId: "s1", ownerId: "u1", expiresAt: "2026-12-30T11:00:00Z" }, "u1", now)
    ).toBe(false);
    // Cross-user rejected
    expect(
      isCachedSessionValid({ sessionId: "s1", ownerId: "u1", expiresAt: "2026-12-31T12:00:00Z" }, "u2", now)
    ).toBe(false);
  });

  it("maps nullable forensic signals to explicit LL-024 states", () => {
    expect(toForensicIndicatorState(true)).toBe("DETECTED");
    expect(toForensicIndicatorState(false)).toBe("NOT_DETECTED");
    expect(toForensicIndicatorState(null)).toBe("NOT_CHECKED");
    expect(toForensicIndicatorState(undefined)).toBe("NOT_CHECKED");
    expect(toForensicIndicatorState(false, { unavailable: true })).toBe("UNAVAILABLE");
  });
});
