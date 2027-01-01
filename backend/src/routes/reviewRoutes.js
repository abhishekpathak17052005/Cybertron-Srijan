import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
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
} from "../controllers/reviewController.js";

const router = Router();

router.use(requireAuth);

router.get("/", listWorkspacesController);
router.post("/", createWorkspaceController);
router.post("/invitations/accept", acceptInvitationController);
router.get("/:workspaceId", getWorkspaceController);
router.delete("/:workspaceId", deleteWorkspaceController);
router.post("/:workspaceId/invite", inviteMemberController);
router.delete("/:workspaceId/members/:userId", revokeMemberController);
router.post("/:workspaceId/comments", addCommentController);
router.post("/:workspaceId/proposals", createProposalController);
router.patch("/:workspaceId/proposals/:proposalId/transition", transitionProposalController);
router.get("/:workspaceId/report", getReviewReportController);

export default router;
