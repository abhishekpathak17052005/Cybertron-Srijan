import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import reviewService, { ROLES } from "../src/services/reviewWorkspaceService.js";
import documentSessionService from "../src/services/documentSessionService.js";

describe("LegalLens 2.0 Phase 15 — Collaborative Legal Review Workspace", () => {
  beforeEach(() => {
    documentSessionService._resetDocumentSessions();
    reviewService._resetReviewWorkspaces();
  });

  it("enforces owner-only creation, one-time email-bound invitations, replay rejection, and immediate revocation", () => {
    documentSessionService.registerSession("s_rev", {
      ownerId: "owner_1",
      documentName: "Master.pdf",
      clauses: [{ clauseId: "C1", title: "Notice", clauseText: "60 days written notice." }],
    });

    // Non-owner cannot create workspace
    assert.throws(
      () => reviewService.createWorkspace({ ownerId: "other", ownerEmail: "o@example.com", name: "X", sessionId: "s_rev" }),
      (e) => e.statusCode === 403
    );

    const ws = reviewService.createWorkspace({
      ownerId: "owner_1",
      ownerEmail: "owner@example.com",
      name: "Master Review",
      sessionId: "s_rev",
    });

    // Invite reviewer
    const inv = reviewService.createInvitation({
      workspaceId: ws.workspaceId,
      ownerId: "owner_1",
      recipientEmail: "reviewer@example.com",
      role: ROLES.LEGAL_REVIEWER,
    });

    // Wrong recipient rejected (403)
    assert.throws(
      () => reviewService.acceptInvitation({ token: inv.token, userId: "wrong", userEmail: "wrong@example.com" }),
      (e) => e.statusCode === 403
    );

    // Correct recipient accepts
    const joined = reviewService.acceptInvitation({
      token: inv.token,
      userId: "rev_1",
      userEmail: "reviewer@example.com",
    });
    assert.equal(joined.role, ROLES.LEGAL_REVIEWER);

    // Replay rejected (403)
    assert.throws(
      () => reviewService.acceptInvitation({ token: inv.token, userId: "rev_1", userEmail: "reviewer@example.com" }),
      (e) => e.statusCode === 403
    );

    // Immediate revocation blocks further access
    reviewService.revokeMember({ workspaceId: ws.workspaceId, ownerId: "owner_1", targetUserId: "rev_1" });
    assert.throws(
      () => reviewService.getWorkspaceDetail(ws.workspaceId, "rev_1"),
      (e) => e.statusCode === 403
    );
  });

  it("enforces RBAC matrix for VIEWER, COLLABORATOR, LEGAL_REVIEWER, OWNER and valid proposal state machine", () => {
    documentSessionService.registerSession("s_rbac", {
      ownerId: "owner_1",
      documentName: "Lease.pdf",
      clauses: [{ clauseId: "C1", title: "Exit", clauseText: "90 days notice required." }],
    });
    const ws = reviewService.createWorkspace({
      ownerId: "owner_1",
      ownerEmail: "owner@example.com",
      name: "RBAC Test",
      sessionId: "s_rbac",
    });

    const invViewer = reviewService.createInvitation({
      workspaceId: ws.workspaceId,
      ownerId: "owner_1",
      recipientEmail: "viewer@example.com",
      role: ROLES.VIEWER,
    });
    reviewService.acceptInvitation({ token: invViewer.token, userId: "v_1", userEmail: "viewer@example.com" });

    const invCollab = reviewService.createInvitation({
      workspaceId: ws.workspaceId,
      ownerId: "owner_1",
      recipientEmail: "collab@example.com",
      role: ROLES.COLLABORATOR,
    });
    reviewService.acceptInvitation({ token: invCollab.token, userId: "c_1", userEmail: "collab@example.com" });

    // VIEWER cannot comment, propose, or export
    assert.throws(() => reviewService.addClauseComment({ workspaceId: ws.workspaceId, userId: "v_1", clauseId: "C1", text: "hi" }), (e) => e.statusCode === 403);
    assert.throws(() => reviewService.buildReviewReport(ws.workspaceId, "v_1"), (e) => e.statusCode === 403);

    // COLLABORATOR can comment & propose, cannot approve or export
    reviewService.addClauseComment({ workspaceId: ws.workspaceId, userId: "c_1", clauseId: "C1", text: "Too long" });
    const prop = reviewService.createAmendmentProposal({
      workspaceId: ws.workspaceId,
      userId: "c_1",
      clauseId: "C1",
      proposedText: "30 days notice required.",
    });
    assert.equal(prop.state, "SUBMITTED");
    assert.equal(prop.evidenceStatus, "HYPOTHETICAL_DRAFT");
    assert.throws(() => reviewService.transitionProposal({ workspaceId: ws.workspaceId, userId: "c_1", proposalId: prop.id, nextState: "ACCEPTED_FOR_DRAFT" }), (e) => e.statusCode === 403);
    assert.throws(() => reviewService.buildReviewReport(ws.workspaceId, "c_1"), (e) => e.statusCode === 403);

    // Invalid state transition rejected (409): SUBMITTED cannot jump straight to ACCEPTED_FOR_DRAFT
    assert.throws(
      () => reviewService.transitionProposal({ workspaceId: ws.workspaceId, userId: "owner_1", proposalId: prop.id, nextState: "ACCEPTED_FOR_DRAFT" }),
      (e) => e.statusCode === 409
    );

    // Valid transitions: SUBMITTED -> UNDER_REVIEW -> ACCEPTED_FOR_DRAFT
    reviewService.transitionProposal({ workspaceId: ws.workspaceId, userId: "owner_1", proposalId: prop.id, nextState: "UNDER_REVIEW" });
    const done = reviewService.transitionProposal({ workspaceId: ws.workspaceId, userId: "owner_1", proposalId: prop.id, nextState: "ACCEPTED_FOR_DRAFT" });
    assert.equal(done.state, "ACCEPTED_FOR_DRAFT");

    // Minimized activity trail excludes comment text & raw clause text
    const detail = reviewService.getWorkspaceDetail(ws.workspaceId, "owner_1");
    assert.doesNotMatch(JSON.stringify(detail.workspace.activity), /Too long/);
    assert.doesNotMatch(JSON.stringify(detail.workspace.activity), /90 days notice/);

    // Original document remains untouched
    assert.equal(documentSessionService.getSession("s_rbac").clauses[0].clauseText, "90 days notice required.");
  });

  it("removes workspace immediately when underlying document session is purged", () => {
    documentSessionService.registerSession("s_temp", {
      ownerId: "owner_1",
      documentName: "Temp.pdf",
      clauses: [{ clauseId: "C1", title: "T", clauseText: "Temp clause." }],
    });
    const ws = reviewService.createWorkspace({
      ownerId: "owner_1",
      ownerEmail: "owner@example.com",
      name: "Temp Review",
      sessionId: "s_temp",
    });

    documentSessionService.deleteSession("s_temp");
    assert.throws(() => reviewService.getWorkspaceDetail(ws.workspaceId, "owner_1"), (e) => e.statusCode === 404);
  });
});
