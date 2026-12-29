import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import { queryChat } from "../controllers/chatController.js";

const router = Router();

// Grounded Graph-Augmented RAG Query (authenticated & owner-scoped)
router.post("/query", requireAuth, queryChat);

export default router;
