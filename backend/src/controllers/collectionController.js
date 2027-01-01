import collectionService from "../services/collectionService.js";
import {
  buildKnowledgeGraph,
  propagateHypotheticalAmendment,
} from "../services/knowledgeGraphService.js";
import { prepareTextForExternalAI } from "../services/aiPrivacyLayer.js";

export async function listCollections(req, res) {
  const list = collectionService.listUserCollections(req.user.id);
  return res.status(200).json({ success: true, collections: list });
}

export async function createCollectionController(req, res) {
  try {
    const { name, documents } = req.body || {};
    const collection = collectionService.createCollection({
      ownerId: req.user.id,
      name,
      documents,
    });
    return res.status(201).json({ success: true, collection });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, error: err.message });
  }
}

export async function getCollectionGraph(req, res) {
  try {
    const data = collectionService.getAuthorizedCollection(req.params.collectionId, req.user.id);
    if (!data) {
      return res.status(404).json({ success: false, error: "Collection not found or expired." });
    }
    const graph = buildKnowledgeGraph(data.documents);
    return res.status(200).json({
      success: true,
      collection: data.collection,
      documents: data.documents.map((d) => ({
        sessionId: d.sessionId,
        documentName: d.documentName,
        documentType: d.documentType,
        role: d.collectionRole,
      })),
      graph,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
}

export async function propagateAmendmentController(req, res) {
  try {
    const { sessionId, clauseId, proposedText } = req.body || {};
    if (!sessionId || !clauseId || !proposedText || typeof proposedText !== "string") {
      return res.status(400).json({
        success: false,
        error: "sessionId, clauseId, and proposedText are required.",
      });
    }
    const data = collectionService.getAuthorizedCollection(req.params.collectionId, req.user.id);
    if (!data) {
      return res.status(404).json({ success: false, error: "Collection not found or expired." });
    }
    if (!data.documents.some((d) => d.sessionId === sessionId)) {
      return res.status(404).json({
        success: false,
        error: "Specified document session is not an active member of this collection.",
      });
    }

    const impact = propagateHypotheticalAmendment(data.documents, {
      sessionId,
      clauseId,
      proposedText: proposedText.slice(0, 4000),
    });
    return res.status(200).json({ success: true, collectionId: req.params.collectionId, impact });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
}

/**
 * Evidence-grounded cross-document copilot query scoped strictly to authorized collection docs.
 */
export async function queryCollectionCopilot(req, res) {
  try {
    const { question, redactPii = true } = req.body || {};
    if (!question || typeof question !== "string" || question.trim().length < 3) {
      return res.status(400).json({ success: false, error: "A valid question is required." });
    }

    const data = collectionService.getAuthorizedCollection(req.params.collectionId, req.user.id);
    if (!data) {
      return res.status(404).json({ success: false, error: "Collection not found or expired." });
    }

    const prep = prepareTextForExternalAI(question, { redactPii: redactPii !== false });
    const terms = prep.safeText
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3);

    const matches = [];
    for (const doc of data.documents) {
      for (const c of doc.clauses || []) {
        const text = `${c.title || ""} ${c.clauseText || c.text || ""}`.toLowerCase();
        const hits = terms.filter((t) => text.includes(t)).length;
        if (hits > 0) {
          matches.push({
            score: hits,
            documentName: doc.documentName,
            sessionId: doc.sessionId,
            clauseId: c.clauseId || c.id,
            page: c.evidence?.verifiedPage ?? c.pageNumber ?? null,
            pageVerified: Boolean(c.evidence?.pageVerified),
            evidenceStatus: c.evidence?.status || "UNVERIFIED",
            excerpt: (c.clauseText || c.text || "").slice(0, 240),
          });
        }
      }
    }

    matches.sort((a, b) => b.score - a.score);
    const topMatches = matches.slice(0, 6);
    const graph = buildKnowledgeGraph(data.documents);

    if (topMatches.length === 0) {
      return res.status(200).json({
        success: true,
        insufficientEvidence: true,
        answer: "Insufficient evidence found across the active documents in this collection to answer this question.",
        citations: [],
        conflicts: graph.conflicts,
      });
    }

    const summaryLines = topMatches.map(
      (m) => `• [${m.documentName} · ${m.clauseId}${m.page ? ` p.${m.page}` : ""}]: ${m.excerpt}`
    );
    const conflictNote =
      graph.conflicts.length > 0
        ? `\n\n⚠ ${graph.conflicts.length} cross-document conflict(s) detected in this collection. Do not assume newer documents automatically override older ones without explicit precedence wording.`
        : "";

    return res.status(200).json({
      success: true,
      insufficientEvidence: false,
      answer: `Relevant clauses across ${new Set(topMatches.map((m) => m.sessionId)).size} collection document(s):\n${summaryLines.join("\n")}${conflictNote}`,
      citations: topMatches,
      conflicts: graph.conflicts,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
}

export async function deleteCollectionController(req, res) {
  try {
    const removed = collectionService.deleteCollection(req.params.collectionId, req.user.id);
    if (!removed) {
      return res.status(404).json({ success: false, error: "Collection not found or expired." });
    }
    return res.status(200).json({ success: true, collectionId: req.params.collectionId });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
}

export default {
  listCollections,
  createCollectionController,
  getCollectionGraph,
  propagateAmendmentController,
  queryCollectionCopilot,
  deleteCollectionController,
};
