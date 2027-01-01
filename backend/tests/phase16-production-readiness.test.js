/**
 * LegalLens 2.0 — Phase 16 Production Readiness & Final Security Remediation Tests
 *
 * Covers:
 * - LL-043: Same-language explanation fallback labeling
 * - LL-044: Verified recipient identity (recipientUserId + requireVerifiedEmail)
 * - LL-045: Proposal withdrawal restricted to author or OWNER
 * - LL-046: Revocation invalidates all outstanding invitations for that recipient
 * - LL-048: Per-owner and per-workspace capacity limits
 * - LL-049: Authorized workspace deletion & invitation cleanup
 * - Production secrets fail-closed validation
 */

import test from "node:test";
import assert from "node:assert/strict";
import documentSessionService from "../src/services/documentSessionService.js";
import reviewService from "../src/services/reviewWorkspaceService.js";
import { translateClause } from "../src/services/languageService.js";
import { validateProductionSecrets } from "../src/config/secrets.js";
import authService from "../src/services/authService.js";

function seedDoc(ownerId = "u_owner", suffix = "1") {
  const sessionId = `p16_doc_${suffix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  documentSessionService.registerSession(sessionId, {
    ownerId,
    documentName: `Phase16_Contract_${suffix}.pdf`,
    clauses: [
      {
        clauseId: "CLAUSE_01",
        title: "Termination Notice",
        clauseText: "Either party may terminate with 30 days written notice.",
        riskLevel: "HIGH",
        evidence: { status: "VERIFIED_EXACT", verifiedPage: 1, pageVerified: true },
      },
    ],
    rawText: "Either party may terminate with 30 days written notice.",
  });
  return sessionId;
}

test("LL-044: invitation enforces recipientUserId and requireVerifiedEmail", () => {
  reviewService._resetReviewWorkspaces();
  const sessionId = seedDoc("u_owner", "ll044");
  const ws = reviewService.createWorkspace({
    ownerId: "u_owner",
    ownerEmail: "owner@example.com",
    name: "Identity Check",
    sessionId,
  });

  // 1) Bound by recipientUserId rejects different userId even with matching email
  const invById = reviewService.createInvitation({
    workspaceId: ws.workspaceId,
    ownerId: "u_owner",
    recipientEmail: "lawyer@example.com",
    recipientUserId: "u_real_lawyer",
    role: "LEGAL_REVIEWER",
  });
  assert.throws(
    () =>
      reviewService.acceptInvitation({
        token: invById.token,
        userId: "u_imposter",
        userEmail: "lawyer@example.com",
        emailVerified: true,
      }),
    /different recipient user ID/
  );
  const joinedById = reviewService.acceptInvitation({
    token: invById.token,
    userId: "u_real_lawyer",
    userEmail: "lawyer@example.com",
    emailVerified: true,
  });
  assert.equal(joinedById.identityVerificationStatus, "VERIFIED_EMAIL_AND_USER_ID");

  // LL-051: Even with matching recipientUserId, unverified email is REJECTED when requireVerifiedEmail is enforced
  const invStrict = reviewService.createInvitation({
    workspaceId: ws.workspaceId,
    ownerId: "u_owner",
    recipientEmail: "strict@example.com",
    recipientUserId: "u_strict_id",
    requireVerifiedEmail: true,
    role: "LEGAL_REVIEWER",
  });
  assert.throws(
    () =>
      reviewService.acceptInvitation({
        token: invStrict.token,
        userId: "u_strict_id",
        userEmail: "strict@example.com",
        emailVerified: false,
      }),
    /Verified email ownership is required/
  );

  // 2) requireVerifiedEmail blocks unverified accounts
  const invVerified = reviewService.createInvitation({
    workspaceId: ws.workspaceId,
    ownerId: "u_owner",
    recipientEmail: "collab@example.com",
    requireVerifiedEmail: true,
    role: "COLLABORATOR",
  });
  assert.throws(
    () =>
      reviewService.acceptInvitation({
        token: invVerified.token,
        userId: "u_collab",
        userEmail: "collab@example.com",
        emailVerified: false,
      }),
    /Verified email ownership is required/
  );
  const joinedVerified = reviewService.acceptInvitation({
    token: invVerified.token,
    userId: "u_collab",
    userEmail: "collab@example.com",
    emailVerified: true,
  });
  assert.equal(joinedVerified.identityVerificationStatus, "VERIFIED_EMAIL");
});

test("LL-045: only proposal author or OWNER can withdraw a proposal", () => {
  reviewService._resetReviewWorkspaces();
  const sessionId = seedDoc("u_owner", "ll045");
  const ws = reviewService.createWorkspace({
    ownerId: "u_owner",
    ownerEmail: "owner@example.com",
    name: "Withdraw Check",
    sessionId,
  });

  const invA = reviewService.createInvitation({
    workspaceId: ws.workspaceId,
    ownerId: "u_owner",
    recipientEmail: "a@example.com",
    role: "COLLABORATOR",
  });
  const invB = reviewService.createInvitation({
    workspaceId: ws.workspaceId,
    ownerId: "u_owner",
    recipientEmail: "b@example.com",
    role: "COLLABORATOR",
  });
  reviewService.acceptInvitation({ token: invA.token, userId: "u_a", userEmail: "a@example.com", emailVerified: true });
  reviewService.acceptInvitation({ token: invB.token, userId: "u_b", userEmail: "b@example.com", emailVerified: true });

  const propA = reviewService.createAmendmentProposal({
    workspaceId: ws.workspaceId,
    userId: "u_a",
    clauseId: "CLAUSE_01",
    proposedText: "Change notice to 45 days.",
  });

  // Collaborator B CANNOT withdraw Collaborator A's proposal
  assert.throws(
    () =>
      reviewService.transitionProposal({
        workspaceId: ws.workspaceId,
        userId: "u_b",
        proposalId: propA.id,
        nextState: "WITHDRAWN",
      }),
    /Only the proposal author or workspace owner/
  );

  // Author A CAN withdraw their own proposal
  const withdrawn = reviewService.transitionProposal({
    workspaceId: ws.workspaceId,
    userId: "u_a",
    proposalId: propA.id,
    nextState: "WITHDRAWN",
  });
  assert.equal(withdrawn.state, "WITHDRAWN");
});

test("LL-046: revoking a member invalidates ALL outstanding invitations for that recipient", () => {
  reviewService._resetReviewWorkspaces();
  const sessionId = seedDoc("u_owner", "ll046");
  const ws = reviewService.createWorkspace({
    ownerId: "u_owner",
    ownerEmail: "owner@example.com",
    name: "Revoke Invites",
    sessionId,
  });

  const inv1 = reviewService.createInvitation({
    workspaceId: ws.workspaceId,
    ownerId: "u_owner",
    recipientEmail: "rev@example.com",
    role: "COLLABORATOR",
  });
  reviewService.acceptInvitation({ token: inv1.token, userId: "u_rev", userEmail: "rev@example.com", emailVerified: true });

  // Second invitation issued for the same email while first is already consumed
  const inv2 = reviewService.createInvitation({
    workspaceId: ws.workspaceId,
    ownerId: "u_owner",
    recipientEmail: "rev@example.com",
    role: "LEGAL_REVIEWER",
  });

  const revokeResult = reviewService.revokeMember({
    workspaceId: ws.workspaceId,
    ownerId: "u_owner",
    targetUserId: "u_rev",
  });
  assert.ok(revokeResult.invalidatedInvitations >= 1);

  // Second outstanding invitation MUST be rejected after revocation
  assert.throws(
    () =>
      reviewService.acceptInvitation({
        token: inv2.token,
        userId: "u_rev",
        userEmail: "rev@example.com",
        emailVerified: true,
      }),
    /invalid, expired, or already used/
  );
});

test("LL-048: enforces per-owner workspace limit and per-workspace invitation limit", () => {
  reviewService._resetReviewWorkspaces();
  const sessionId = seedDoc("u_owner_cap", "ll048");

  let firstWs;
  for (let i = 0; i < 10; i++) {
    const w = reviewService.createWorkspace({
      ownerId: "u_owner_cap",
      ownerEmail: "cap@example.com",
      name: `WS_${i}`,
      sessionId,
    });
    if (!firstWs) firstWs = w;
  }

  // 11th workspace by same owner must fail with 429
  assert.throws(
    () =>
      reviewService.createWorkspace({
        ownerId: "u_owner_cap",
        ownerEmail: "cap@example.com",
        name: "WS_OVER",
        sessionId,
      }),
    /Per-user workspace limit reached/
  );

  // 26th active invitation on first workspace must fail with 429
  for (let i = 0; i < 25; i++) {
    reviewService.createInvitation({
      workspaceId: firstWs.workspaceId,
      ownerId: "u_owner_cap",
      recipientEmail: `u${i}@example.com`,
      role: "VIEWER",
    });
  }
  assert.throws(
    () =>
      reviewService.createInvitation({
        workspaceId: firstWs.workspaceId,
        ownerId: "u_owner_cap",
        recipientEmail: "overflow@example.com",
        role: "VIEWER",
      }),
    /active invitation limit reached/
  );
});

test("LL-049: authorized workspace deletion cleans up workspace and outstanding invitations", () => {
  reviewService._resetReviewWorkspaces();
  const sessionId = seedDoc("u_owner", "ll049");
  const ws = reviewService.createWorkspace({
    ownerId: "u_owner",
    ownerEmail: "owner@example.com",
    name: "Delete Me",
    sessionId,
  });

  const inv = reviewService.createInvitation({
    workspaceId: ws.workspaceId,
    ownerId: "u_owner",
    recipientEmail: "viewer@example.com",
    role: "VIEWER",
  });

  // Non-owner cannot delete
  assert.throws(
    () => reviewService.deleteWorkspace({ workspaceId: ws.workspaceId, ownerId: "u_stranger" }),
    /not an active member/
  );

  const receipt = reviewService.deleteWorkspace({ workspaceId: ws.workspaceId, ownerId: "u_owner" });
  assert.equal(receipt.deletedWorkspaceId, ws.workspaceId);
  assert.equal(receipt.invalidatedInvitations, 1);

  assert.throws(
    () => reviewService.getWorkspaceDetail(ws.workspaceId, "u_owner"),
    /not found/
  );
  assert.throws(
    () =>
      reviewService.acceptInvitation({
        token: inv.token,
        userId: "u_viewer",
        userEmail: "viewer@example.com",
        emailVerified: true,
      }),
    /invalid, expired, or already used/
  );
});

test("LL-043: same-language fallback marks explanationStatus transparently", async () => {
  const res = await translateClause({
    clause: {
      clauseId: "CLAUSE_01",
      title: "Termination",
      clauseText: "Either party may terminate with 30 days written notice.",
      evidence: { status: "VERIFIED_EXACT", verifiedPage: 1, pageVerified: true },
    },
    targetLang: "en",
    mode: "simple",
    useGemini: false,
  });
  assert.equal(res.explanationStatus, "EXPLANATION_UNAVAILABLE_FALLBACK");
  assert.equal(res.originalText, "Either party may terminate with 30 days written notice.");
});

test("production secret validation fails closed when secrets are missing", () => {
  const prevEnv = process.env.NODE_ENV;
  const prevJwt = process.env.JWT_SECRET;
  const prevAct = process.env.ACTION_TOKEN_SECRET;
  const prevRec = process.env.RECEIPT_SIGNING_SECRET;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.JWT_SECRET;
    delete process.env.ACTION_TOKEN_SECRET;
    delete process.env.RECEIPT_SIGNING_SECRET;
    assert.throws(() => validateProductionSecrets(), /Missing or weak required secret/);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevJwt !== undefined) process.env.JWT_SECRET = prevJwt;
    if (prevAct !== undefined) process.env.ACTION_TOKEN_SECRET = prevAct;
    if (prevRec !== undefined) process.env.RECEIPT_SIGNING_SECRET = prevRec;
  }
});

test("Phase 16.1: email verification token lifecycle (expiry, replay, cooldown, trusted account flag)", async () => {
  authService._resetAuthMemoryStores();
  const user = await authService.registerUser({
    name: "Verify Test User",
    email: "verify.user@example.com",
    password: "StrongPassword!123",
  });
  assert.equal(user.emailVerified, false);

  // Expired token rejected
  const expired = await authService.issueEmailVerificationToken(user.id, -1000);
  await assert.rejects(() => authService.verifyEmailToken(expired.token), /Invalid, expired, or already used/);

  // Cooldown enforced on rapid second request when NODE_ENV !== "test"
  if (process.env.NODE_ENV !== "test") {
    await assert.rejects(() => authService.issueEmailVerificationToken(user.id, 60_000), /wait 60 seconds/);
  }

  // Fresh account verifies valid one-time token & rejects replay
  const user2 = await authService.registerUser({
    name: "Verify Test User 2",
    email: "verify.user2@example.com",
    password: "StrongPassword!123",
  });
  const valid = await authService.issueEmailVerificationToken(user2.id, 60_000);
  const verifiedUser = await authService.verifyEmailToken(valid.token);
  assert.equal(verifiedUser.emailVerified, true);
  assert.ok(verifiedUser.emailVerifiedAt);

  // Replay rejected
  await assert.rejects(() => authService.verifyEmailToken(valid.token), /Invalid, expired, or already used/);
});

test("Phase 16.1: rejects duplicate active workspace invitations (409)", () => {
  reviewService._resetReviewWorkspaces();
  const sessionId = seedDoc("u_dup_owner", "dup");
  const ws = reviewService.createWorkspace({
    ownerId: "u_dup_owner",
    ownerEmail: "dup@example.com",
    name: "Dup Invite Test",
    sessionId,
  });

  reviewService.createInvitation({
    workspaceId: ws.workspaceId,
    ownerId: "u_dup_owner",
    recipientEmail: "same@example.com",
    role: "VIEWER",
  });

  assert.throws(
    () =>
      reviewService.createInvitation({
        workspaceId: ws.workspaceId,
        ownerId: "u_dup_owner",
        recipientEmail: "same@example.com",
        role: "LEGAL_REVIEWER",
      }),
    (err) => err.statusCode === 409 && /active invitation already exists/i.test(err.message)
  );
});

test("LL-060: concurrent email verification token replay allows exactly one success", async () => {
  authService._resetAuthMemoryStores();
  const user = await authService.registerUser({
    name: "Race Test User",
    email: "race.user@example.com",
    password: "StrongPassword!123",
  });
  const issued = await authService.issueEmailVerificationToken(user.id, 60_000);

  const outcomes = await Promise.allSettled([
    authService.verifyEmailToken(issued.token),
    authService.verifyEmailToken(issued.token),
    authService.verifyEmailToken(issued.token),
  ]);
  const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
  const rejected = outcomes.filter((o) => o.status === "rejected");

  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 2);
  assert.equal(fulfilled[0].value.emailVerified, true);
});
