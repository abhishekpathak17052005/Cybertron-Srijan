import reviewService from "../services/reviewWorkspaceService.js";
import { getUserById } from "../services/authService.js";

export async function listWorkspacesController(req, res) {
  return res.status(200).json({ success: true, workspaces: reviewService.listUserWorkspaces(req.user.id) });
}

export async function createWorkspaceController(req, res) {
  try {
    const ws = reviewService.createWorkspace({
      ownerId: req.user.id,
      ownerEmail: req.user.email,
      name: req.body?.name,
      sessionId: req.body?.sessionId,
    });
    return res.status(201).json({ success: true, workspace: ws });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
}

export async function getWorkspaceController(req, res) {
  try {
    const detail = reviewService.getWorkspaceDetail(req.params.workspaceId, req.user.id);
    return res.status(200).json({ success: true, ...detail });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
}

export async function inviteMemberController(req, res) {
  try {
    // Phase 16.1: Clients cannot weaken verification enforcement in production.
    const requireVerifiedEmail =
      process.env.NODE_ENV === "production"
        ? true
        : Boolean(req.body?.requireVerifiedEmail);
    const invite = reviewService.createInvitation({
      workspaceId: req.params.workspaceId,
      ownerId: req.user.id,
      recipientEmail: req.body?.recipientEmail,
      recipientUserId: req.body?.recipientUserId || null,
      requireVerifiedEmail,
      role: req.body?.role,
    });
    return res.status(201).json({ success: true, invitation: invite });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
}

export async function acceptInvitationController(req, res) {
  try {
    // LL-051: Always derive identity & emailVerified from the trusted account record. Reject missing/deleted accounts.
    const account = await getUserById(req.user.id);
    if (!account) {
      return res.status(401).json({
        success: false,
        error: "Authenticated account no longer exists or has been deleted.",
      });
    }
    const joined = reviewService.acceptInvitation({
      token: req.body?.token,
      userId: account.id,
      userEmail: account.email,
      emailVerified: Boolean(account.emailVerified),
    });
    return res.status(200).json({ success: true, ...joined });
  } catch (err) {
    return res.status(err.statusCode || 403).json({ success: false, error: err.message });
  }
}

export async function deleteWorkspaceController(req, res) {
  try {
    const receipt = reviewService.deleteWorkspace({
      workspaceId: req.params.workspaceId,
      ownerId: req.user.id,
    });
    return res.status(200).json({ success: true, ...receipt });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
}

export async function revokeMemberController(req, res) {
  try {
    const out = reviewService.revokeMember({
      workspaceId: req.params.workspaceId,
      ownerId: req.user.id,
      targetUserId: req.params.userId,
    });
    return res.status(200).json({ success: true, ...out });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
}

export async function addCommentController(req, res) {
  try {
    const comment = reviewService.addClauseComment({
      workspaceId: req.params.workspaceId,
      userId: req.user.id,
      clauseId: req.body?.clauseId,
      text: req.body?.text,
    });
    return res.status(201).json({ success: true, comment });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
}

export async function createProposalController(req, res) {
  try {
    const proposal = reviewService.createAmendmentProposal({
      workspaceId: req.params.workspaceId,
      userId: req.user.id,
      clauseId: req.body?.clauseId,
      proposedText: req.body?.proposedText,
      rationale: req.body?.rationale,
    });
    return res.status(201).json({ success: true, proposal });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
}

export async function transitionProposalController(req, res) {
  try {
    const proposal = reviewService.transitionProposal({
      workspaceId: req.params.workspaceId,
      userId: req.user.id,
      proposalId: req.params.proposalId,
      nextState: req.body?.nextState,
    });
    return res.status(200).json({ success: true, proposal });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
}

export async function getReviewReportController(req, res) {
  try {
    const report = reviewService.buildReviewReport(req.params.workspaceId, req.user.id);
    return res.status(200).json({ success: true, report });
  } catch (err) {
    return res.status(err.statusCode || 403).json({ success: false, error: err.message });
  }
}

export default {
  listWorkspacesController,
  createWorkspaceController,
  getWorkspaceController,
  deleteWorkspaceController,
  inviteMemberController,
  acceptInvitationController,
  revokeMemberController,
  addCommentController,
  createProposalController,
  transitionProposalController,
  getReviewReportController,
};
