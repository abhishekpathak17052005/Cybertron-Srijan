/**
 * Secure Collaborative Legal Review Workspace Service (LegalLens 2.0 Phase 15)
 *
 * Security & Privacy Architecture:
 * - Four explicit RBAC roles: OWNER, LEGAL_REVIEWER, COLLABORATOR, VIEWER.
 * - LEGAL_REVIEWER explicitly carries no implication of verified professional credentials.
 * - Workspace TTL is strictly capped by the underlying document session's expiresAt.
 * - Cryptographically secure one-time invitation tokens bound to recipient email & expiry.
 * - Immediate access revocation removes membership and denies all subsequent requests.
 * - Minimized activity trail (no raw documents, clause text, or confidential comments).
 * - Amendment approval state machine produces HYPOTHETICAL_DRAFT decisions only.
 */

import crypto from "node:crypto";
import { nanoid } from "nanoid";
import documentSessionService from "./documentSessionService.js";

export const ROLES = Object.freeze({
  OWNER: "OWNER",
  LEGAL_REVIEWER: "LEGAL_REVIEWER",
  COLLABORATOR: "COLLABORATOR",
  VIEWER: "VIEWER",
});

export const PROPOSAL_STATES = Object.freeze([
  "DRAFT",
  "SUBMITTED",
  "UNDER_REVIEW",
  "CHANGES_REQUESTED",
  "ACCEPTED_FOR_DRAFT",
  "REJECTED",
  "WITHDRAWN",
]);

const ALLOWED_TRANSITIONS = Object.freeze({
  DRAFT: ["SUBMITTED", "WITHDRAWN"],
  SUBMITTED: ["UNDER_REVIEW", "WITHDRAWN"],
  UNDER_REVIEW: ["CHANGES_REQUESTED", "ACCEPTED_FOR_DRAFT", "REJECTED", "WITHDRAWN"],
  CHANGES_REQUESTED: ["SUBMITTED", "WITHDRAWN"],
  ACCEPTED_FOR_DRAFT: [],
  REJECTED: [],
  WITHDRAWN: [],
});

const ROLE_PERMISSIONS = Object.freeze({
  OWNER: new Set(["READ", "COMMENT", "PROPOSE", "REVIEW", "APPROVE", "INVITE", "REVOKE", "EXPORT", "DELETE"]),
  LEGAL_REVIEWER: new Set(["READ", "COMMENT", "PROPOSE", "REVIEW", "EXPORT"]),
  COLLABORATOR: new Set(["READ", "COMMENT", "PROPOSE"]),
  VIEWER: new Set(["READ"]),
});

const MAX_WORKSPACES = 50;
const MAX_WORKSPACES_PER_OWNER = 10;
const MAX_MEMBERS_PER_WORKSPACE = 20;
const MAX_INVITES_PER_WORKSPACE = 25;
const MAX_COMMENTS_PER_WORKSPACE = 200;
const MAX_PROPOSALS_PER_WORKSPACE = 50;
const MAX_ACTIVITY_EVENTS = 200;
const INVITE_TTL_MS = 24 * 60 * 60 * 1000;

function safeTokenEquals(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function findInvitationByToken(token) {
  if (typeof token !== "string" || token.length < 16) return null;
  for (const [storedToken, inv] of invitations.entries()) {
    if (safeTokenEquals(storedToken, token)) {
      return { storedToken, inv };
    }
  }
  return null;
}

const workspaces = new Map();
const invitations = new Map(); // token -> invite record

export function hasPermission(role, permission) {
  return Boolean(ROLE_PERMISSIONS[role]?.has(permission));
}

function recordActivity(ws, { actorId, action, documentSessionId = null, prevState = null, nextState = null }) {
  ws.activity.push({
    id: `act_${nanoid(8)}`,
    actorId,
    action,
    workspaceId: ws.workspaceId,
    documentSessionId,
    prevState,
    nextState,
    timestamp: new Date().toISOString(),
  });
  if (ws.activity.length > MAX_ACTIVITY_EVENTS) {
    ws.activity.splice(0, ws.activity.length - MAX_ACTIVITY_EVENTS);
  }
}

function pruneExpiredWorkspaces(now = Date.now()) {
  for (const [id, ws] of workspaces.entries()) {
    const doc = documentSessionService.getSession(ws.sessionId);
    if (!doc || doc.purgeIncomplete || now >= ws.expiresAt) {
      workspaces.delete(id);
    }
  }
  for (const [token, inv] of invitations.entries()) {
    if (inv.used || now >= inv.expiresAt || !workspaces.has(inv.workspaceId)) {
      invitations.delete(token);
    }
  }
}

function getMemberRole(ws, userId) {
  const m = ws.members.find((x) => x.userId === userId);
  return m ? m.role : null;
}

function assertAuthorized(workspaceId, userId, permission) {
  pruneExpiredWorkspaces();
  const ws = workspaces.get(workspaceId);
  if (!ws) throw Object.assign(new Error("Review workspace not found, expired, or underlying document was purged."), { statusCode: 404 });

  const role = getMemberRole(ws, userId);
  if (!role) throw Object.assign(new Error("Forbidden: You are not an active member of this workspace."), { statusCode: 403 });
  if (permission && !hasPermission(role, permission)) {
    throw Object.assign(new Error(`Forbidden: Role "${role}" lacks "${permission}" permission.`), { statusCode: 403 });
  }
  return { ws, role };
}

export function createWorkspace({ ownerId, ownerEmail, name, sessionId }) {
  pruneExpiredWorkspaces();
  const doc = documentSessionService.getSession(sessionId);
  if (!doc) throw Object.assign(new Error("Document session not found or expired."), { statusCode: 404 });
  if (doc.ownerId !== ownerId) throw Object.assign(new Error("Forbidden: Only the document owner can create a review workspace."), { statusCode: 403 });
  if (doc.purgeIncomplete) throw Object.assign(new Error("Cannot create a workspace for a partially purged session."), { statusCode: 409 });

  if (workspaces.size >= MAX_WORKSPACES) {
    throw Object.assign(new Error("Maximum workspace capacity reached."), { statusCode: 429 });
  }
  const ownerCount = Array.from(workspaces.values()).filter((w) => w.ownerId === ownerId).length;
  if (ownerCount >= MAX_WORKSPACES_PER_OWNER) {
    throw Object.assign(
      new Error(`Per-user workspace limit reached (${MAX_WORKSPACES_PER_OWNER}). Delete an existing workspace first.`),
      { statusCode: 429 }
    );
  }

  const workspaceId = `rws_${Date.now()}_${nanoid(6)}`;
  const ws = {
    workspaceId,
    name: String(name || `${doc.documentName} Review`).trim().slice(0, 120),
    sessionId,
    documentName: doc.documentName,
    ownerId,
    // Strictly cap workspace lifetime by underlying document expiresAt!
    expiresAt: Math.min(doc.expiresAt, Date.now() + 24 * 60 * 60 * 1000),
    createdAt: new Date().toISOString(),
    members: [{ userId: ownerId, email: ownerEmail || "", role: ROLES.OWNER, joinedAt: new Date().toISOString() }],
    comments: [],
    proposals: [],
    activity: [],
  };

  recordActivity(ws, { actorId: ownerId, action: "WORKSPACE_CREATED", documentSessionId: sessionId });
  workspaces.set(workspaceId, ws);
  return ws;
}

export function listUserWorkspaces(userId) {
  pruneExpiredWorkspaces();
  const out = [];
  for (const ws of workspaces.values()) {
    const role = getMemberRole(ws, userId);
    if (!role) continue;
    out.push({
      workspaceId: ws.workspaceId,
      name: ws.name,
      sessionId: ws.sessionId,
      documentName: ws.documentName,
      myRole: role,
      memberCount: ws.members.length,
      commentCount: ws.comments.length,
      proposalCount: ws.proposals.length,
      expiresAt: new Date(ws.expiresAt).toISOString(),
    });
  }
  return out;
}

export function getWorkspaceDetail(workspaceId, userId) {
  const { ws, role } = assertAuthorized(workspaceId, userId, "READ");
  const doc = documentSessionService.getSession(ws.sessionId);
  return {
    workspace: {
      ...ws,
      expiresAt: new Date(ws.expiresAt).toISOString(),
      myRole: role,
      credentialsNotice: "LEGAL_REVIEWER is an application workspace role only and does not verify professional bar credentials.",
    },
    clauses: (doc?.clauses || []).map((c) => ({
      clauseId: c.clauseId || c.id,
      title: c.title,
      risk: c.riskLevel || c.risk || "LOW",
      excerpt: (c.clauseText || c.text || "").slice(0, 260),
    })),
  };
}

export function createInvitation({
  workspaceId,
  ownerId,
  recipientEmail,
  recipientUserId = null,
  requireVerifiedEmail = false,
  role = ROLES.VIEWER,
}) {
  const { ws } = assertAuthorized(workspaceId, ownerId, "INVITE");
  if (!recipientEmail || typeof recipientEmail !== "string" || !recipientEmail.includes("@")) {
    throw Object.assign(new Error("A valid recipientEmail is required."), { statusCode: 400 });
  }
  if (ws.members.length >= MAX_MEMBERS_PER_WORKSPACE) {
    throw Object.assign(new Error(`Workspace member limit reached (${MAX_MEMBERS_PER_WORKSPACE}).`), { statusCode: 429 });
  }
  const activeInviteCount = Array.from(invitations.values()).filter(
    (i) => i.workspaceId === workspaceId && !i.used && Date.now() < i.expiresAt
  ).length;
  if (activeInviteCount >= MAX_INVITES_PER_WORKSPACE) {
    throw Object.assign(new Error(`Workspace active invitation limit reached (${MAX_INVITES_PER_WORKSPACE}).`), { statusCode: 429 });
  }

  const normalizedEmail = recipientEmail.trim().toLowerCase();
  const duplicateActive = Array.from(invitations.values()).some(
    (i) => i.workspaceId === workspaceId && !i.used && Date.now() < i.expiresAt && i.recipientEmail === normalizedEmail
  );
  if (duplicateActive) {
    throw Object.assign(
      new Error(`An active invitation already exists for "${normalizedEmail}" in this workspace.`),
      { statusCode: 409 }
    );
  }

  const safeRole = [ROLES.LEGAL_REVIEWER, ROLES.COLLABORATOR, ROLES.VIEWER].includes(role) ? role : ROLES.VIEWER;
  const token = crypto.randomBytes(24).toString("hex");
  const expiresAt = Math.min(ws.expiresAt, Date.now() + INVITE_TTL_MS);

  const inv = {
    token,
    workspaceId,
    recipientEmail: normalizedEmail,
    recipientUserId: recipientUserId ? String(recipientUserId).trim() : null,
    requireVerifiedEmail: Boolean(requireVerifiedEmail),
    role: safeRole,
    used: false,
    expiresAt,
    createdAt: new Date().toISOString(),
  };
  invitations.set(token, inv);
  recordActivity(ws, { actorId: ownerId, action: `INVITE_CREATED:${safeRole}`, documentSessionId: ws.sessionId });

  return {
    token,
    workspaceId,
    recipientEmail: inv.recipientEmail,
    recipientUserId: inv.recipientUserId,
    requireVerifiedEmail: inv.requireVerifiedEmail,
    role: safeRole,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

export function acceptInvitation({ token, userId, userEmail, emailVerified = false }) {
  pruneExpiredWorkspaces();
  const match = findInvitationByToken(token);
  const inv = match?.inv;
  if (!inv || inv.used || Date.now() >= inv.expiresAt) {
    throw Object.assign(new Error("Invitation token is invalid, expired, or already used."), { statusCode: 403 });
  }

  // LL-044: Strict recipient identity enforcement.
  if (inv.recipientUserId && inv.recipientUserId !== userId) {
    throw Object.assign(new Error("Forbidden: This invitation is bound to a different recipient user ID."), { statusCode: 403 });
  }
  if (!userEmail || userEmail.trim().toLowerCase() !== inv.recipientEmail) {
    throw Object.assign(new Error("Forbidden: This invitation is bound to a different recipient account."), { statusCode: 403 });
  }
  // LL-051: Mandatory verified email ownership — NO recipientUserId exception.
  const mustVerifyEmail =
    inv.requireVerifiedEmail ||
    process.env.REQUIRE_VERIFIED_INVITE_EMAIL === "true" ||
    process.env.NODE_ENV === "production";
  if (mustVerifyEmail && !emailVerified) {
    throw Object.assign(
      new Error("Forbidden: Verified email ownership is required to accept this invitation."),
      { statusCode: 403 }
    );
  }

  const ws = workspaces.get(inv.workspaceId);
  if (!ws) throw Object.assign(new Error("Review workspace no longer exists."), { statusCode: 404 });
  if (ws.members.length >= MAX_MEMBERS_PER_WORKSPACE && !ws.members.some((m) => m.userId === userId)) {
    throw Object.assign(new Error(`Workspace member limit reached (${MAX_MEMBERS_PER_WORKSPACE}).`), { statusCode: 429 });
  }

  inv.used = true;
  if (!ws.members.some((m) => m.userId === userId)) {
    ws.members.push({ userId, email: userEmail.trim().toLowerCase(), role: inv.role, joinedAt: new Date().toISOString() });
  }
  recordActivity(ws, { actorId: userId, action: `INVITE_ACCEPTED:${inv.role}`, documentSessionId: ws.sessionId });

  const identityVerificationStatus = emailVerified
    ? inv.recipientUserId
      ? "VERIFIED_EMAIL_AND_USER_ID"
      : "VERIFIED_EMAIL"
    : "EMAIL_MATCH_UNVERIFIED_ACCOUNT";

  return { workspaceId: ws.workspaceId, role: inv.role, identityVerificationStatus };
}

export function revokeMember({ workspaceId, ownerId, targetUserId }) {
  const { ws } = assertAuthorized(workspaceId, ownerId, "REVOKE");
  if (targetUserId === ws.ownerId) {
    throw Object.assign(new Error("Cannot revoke the workspace owner."), { statusCode: 400 });
  }
  const targetMember = ws.members.find((m) => m.userId === targetUserId);
  if (!targetMember) {
    throw Object.assign(new Error("Member not found in workspace."), { statusCode: 404 });
  }
  ws.members = ws.members.filter((m) => m.userId !== targetUserId);

  // LL-046: Invalidate ALL outstanding invitations for this recipient in this workspace.
  const targetEmail = (targetMember.email || "").trim().toLowerCase();
  let invalidatedInvitations = 0;
  for (const [token, inv] of invitations.entries()) {
    if (
      inv.workspaceId === workspaceId &&
      ((targetEmail && inv.recipientEmail === targetEmail) || inv.recipientUserId === targetUserId)
    ) {
      invitations.delete(token);
      invalidatedInvitations++;
    }
  }

  recordActivity(ws, { actorId: ownerId, action: "MEMBER_REVOKED", documentSessionId: ws.sessionId });
  return { revokedUserId: targetUserId, invalidatedInvitations };
}

export function deleteWorkspace({ workspaceId, ownerId }) {
  // LL-049: Authorized workspace deletion with full invitation cleanup.
  const { ws } = assertAuthorized(workspaceId, ownerId, "DELETE");
  const deletedComments = ws.comments.length;
  const deletedProposals = ws.proposals.length;
  let invalidatedInvitations = 0;
  for (const [token, inv] of invitations.entries()) {
    if (inv.workspaceId === workspaceId) {
      invitations.delete(token);
      invalidatedInvitations++;
    }
  }
  workspaces.delete(workspaceId);
  return {
    deletedWorkspaceId: workspaceId,
    invalidatedInvitations,
    deletedComments,
    deletedProposals,
  };
}

export function addClauseComment({ workspaceId, userId, clauseId, text }) {
  const { ws } = assertAuthorized(workspaceId, userId, "COMMENT");
  if (!clauseId || !text || !String(text).trim()) {
    throw Object.assign(new Error("clauseId and comment text are required."), { statusCode: 400 });
  }
  if (ws.comments.length >= MAX_COMMENTS_PER_WORKSPACE) {
    throw Object.assign(new Error(`Workspace comment limit reached (${MAX_COMMENTS_PER_WORKSPACE}).`), { statusCode: 429 });
  }
  const comment = {
    id: `cmt_${nanoid(8)}`,
    clauseId: String(clauseId),
    authorId: userId,
    text: String(text).trim().slice(0, 1200),
    createdAt: new Date().toISOString(),
  };
  ws.comments.push(comment);
  recordActivity(ws, { actorId: userId, action: "COMMENT_ADDED", documentSessionId: ws.sessionId });
  return comment;
}

export function createAmendmentProposal({ workspaceId, userId, clauseId, proposedText, rationale = "" }) {
  const { ws } = assertAuthorized(workspaceId, userId, "PROPOSE");
  if (ws.proposals.length >= MAX_PROPOSALS_PER_WORKSPACE) {
    throw Object.assign(new Error(`Workspace proposal limit reached (${MAX_PROPOSALS_PER_WORKSPACE}).`), { statusCode: 429 });
  }
  const doc = documentSessionService.getSession(ws.sessionId);
  const clause = (doc?.clauses || []).find((c) => (c.clauseId || c.id) === clauseId);
  if (!clause) throw Object.assign(new Error(`Clause "${clauseId}" not found in workspace document.`), { statusCode: 404 });

  const proposal = {
    id: `prop_${nanoid(8)}`,
    clauseId,
    authorId: userId,
    originalText: clause.clauseText || clause.text || "",
    proposedText: String(proposedText || "").trim().slice(0, 4000),
    rationale: String(rationale || "").trim().slice(0, 800),
    state: "SUBMITTED",
    evidenceStatus: "HYPOTHETICAL_DRAFT",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  ws.proposals.push(proposal);
  recordActivity(ws, { actorId: userId, action: "PROPOSAL_CREATED", documentSessionId: ws.sessionId, prevState: "DRAFT", nextState: "SUBMITTED" });
  return proposal;
}

export function transitionProposal({ workspaceId, userId, proposalId, nextState }) {
  const isApproval = nextState === "ACCEPTED_FOR_DRAFT" || nextState === "REJECTED";
  const perm = isApproval ? "APPROVE" : nextState === "WITHDRAWN" ? "PROPOSE" : "REVIEW";
  const { ws, role } = assertAuthorized(workspaceId, userId, perm);

  const proposal = ws.proposals.find((p) => p.id === proposalId);
  if (!proposal) throw Object.assign(new Error("Proposal not found."), { statusCode: 404 });

  // LL-045: Only the original proposal author or workspace OWNER may withdraw a proposal.
  if (nextState === "WITHDRAWN" && proposal.authorId !== userId && role !== ROLES.OWNER) {
    throw Object.assign(
      new Error("Forbidden: Only the proposal author or workspace owner can withdraw this proposal."),
      { statusCode: 403 }
    );
  }

  const allowed = ALLOWED_TRANSITIONS[proposal.state] || [];
  if (!allowed.includes(nextState)) {
    throw Object.assign(
      new Error(`Invalid transition from "${proposal.state}" to "${nextState}".`),
      { statusCode: 409 }
    );
  }

  const prevState = proposal.state;
  proposal.state = nextState;
  proposal.updatedAt = new Date().toISOString();
  recordActivity(ws, { actorId: userId, action: "PROPOSAL_TRANSITION", documentSessionId: ws.sessionId, prevState, nextState });
  return proposal;
}

export function buildReviewReport(workspaceId, userId) {
  const { ws } = assertAuthorized(workspaceId, userId, "EXPORT");
  return {
    version: "1.0",
    generatedAt: new Date().toISOString(),
    workspaceId: ws.workspaceId,
    name: ws.name,
    documentName: ws.documentName,
    hypothetical: true,
    summary: {
      memberCount: ws.members.length,
      commentCount: ws.comments.length,
      proposalCount: ws.proposals.length,
      acceptedForDraft: ws.proposals.filter((p) => p.state === "ACCEPTED_FOR_DRAFT").length,
      unresolvedProposals: ws.proposals.filter((p) => ["SUBMITTED", "UNDER_REVIEW", "CHANGES_REQUESTED"].includes(p.state)).length,
    },
    proposals: ws.proposals.map((p) => ({
      id: p.id,
      clauseId: p.clauseId,
      state: p.state,
      evidenceStatus: "HYPOTHETICAL_DRAFT",
      proposedText: p.proposedText,
    })),
    commentsCountByClause: ws.comments.reduce((acc, c) => {
      acc[c.clauseId] = (acc[c.clauseId] || 0) + 1;
      return acc;
    }, {}),
    disclaimer: "Review report records collaborative draft decisions only. It does NOT represent an executed legal agreement.",
  };
}

export function _resetReviewWorkspaces() {
  workspaces.clear();
  invitations.clear();
}

export default {
  ROLES,
  PROPOSAL_STATES,
  hasPermission,
  createWorkspace,
  listUserWorkspaces,
  getWorkspaceDetail,
  createInvitation,
  acceptInvitation,
  revokeMember,
  deleteWorkspace,
  addClauseComment,
  createAmendmentProposal,
  transitionProposal,
  buildReviewReport,
  _resetReviewWorkspaces,
};
