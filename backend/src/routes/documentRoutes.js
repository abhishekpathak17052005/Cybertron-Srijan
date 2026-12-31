import { Router } from "express";
import uploadMemory from "../middleware/uploadMemory.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  analyzeDocument,
  getDocumentSession,
  purgeDocumentSession,
  simulateDocumentScenario,
  compareDocuments,
  evaluateSessionCompliance,
  generateNegotiationDraft,
  generateNegotiationPlaybookController,
  detectDocumentLanguage,
  translateDocumentClause,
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

// Contract Version Comparison (ownership enforced on both sessions)
router.post("/compare", compareDocuments);

// Jurisdiction-aware Compliance Evaluation (ownership enforced)
router.post("/compliance", evaluateSessionCompliance);

// Hypothetical Negotiation Draft & Playbook (ownership enforced, never mutates original)
router.post("/:sessionId/negotiate", generateNegotiationDraft);
router.post("/:sessionId/negotiate/playbook", generateNegotiationPlaybookController);

// Multilingual language detection & evidence-grounded translation (Phase 14)
router.post("/detect-language", detectDocumentLanguage);
router.post("/:sessionId/translate", translateDocumentClause);

// Fetch session data (ownership enforced)
router.get("/:sessionId", getDocumentSession);

// Deterministic Consequence Simulator (ownership enforced)
router.post("/:sessionId/simulate", simulateDocumentScenario);

// Immediate ephemeral purge kill switch (ownership enforced)
router.delete("/:sessionId", purgeDocumentSession);

export default router;
