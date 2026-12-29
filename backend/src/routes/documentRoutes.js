import { Router } from "express";
import uploadMemory from "../middleware/uploadMemory.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  analyzeDocument,
  getDocumentSession,
  purgeDocumentSession,
  listDocumentSessions,
} from "../controllers/analyzeController.js";
import { verifyAuthenticity } from "../controllers/authenticityController.js";

const router = Router();

// All document endpoints require authentication
router.use(requireAuth);

// List authenticated user's active sessions
router.get("/", listDocumentSessions);

// Ingest, extract intelligence, store vectors, schedule tasks
router.post("/analyze", uploadMemory.single("file"), analyzeDocument);

// Dedicated document authenticity and forensic verification
router.post("/verify-authenticity", uploadMemory.single("file"), verifyAuthenticity);

// Fetch session data (ownership enforced)
router.get("/:sessionId", getDocumentSession);

// Immediate ephemeral purge kill switch (ownership enforced)
router.delete("/:sessionId", purgeDocumentSession);

export default router;
