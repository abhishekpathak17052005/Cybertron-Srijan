import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  listCollections,
  createCollectionController,
  getCollectionGraph,
  propagateAmendmentController,
  queryCollectionCopilot,
  deleteCollectionController,
} from "../controllers/collectionController.js";

const router = Router();

router.use(requireAuth);

router.get("/", listCollections);
router.post("/", createCollectionController);
router.get("/:collectionId/graph", getCollectionGraph);
router.post("/:collectionId/propagate", propagateAmendmentController);
router.post("/:collectionId/query", queryCollectionCopilot);
router.delete("/:collectionId", deleteCollectionController);

export default router;
