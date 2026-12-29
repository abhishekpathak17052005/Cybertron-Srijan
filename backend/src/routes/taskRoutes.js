import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import { handleAction, getTasks, createTask, toggleTask } from "../controllers/taskController.js";

const router = Router();

// Expiring HMAC email one-click action handler (token-authenticated)
router.get("/action", handleAction);

// Task management endpoints (authenticated & owner-scoped)
router.get("/", requireAuth, getTasks);
router.post("/", requireAuth, createTask);
router.patch("/:id/toggle", requireAuth, toggleTask);

export default router;
