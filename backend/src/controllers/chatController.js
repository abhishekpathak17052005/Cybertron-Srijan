import geminiService from "../services/geminiService.js";
import vectorService from "../services/vectorService.js";
import graphService from "../services/graphService.js";
import documentSessionService from "../services/documentSessionService.js";
import { verifyCopilotCitations } from "../services/evidenceEngine.js";
import { prepareTextForExternalAI, sanitizeClausesForExternalAI } from "../services/aiPrivacyLayer.js";

/**
 * POST /api/chat/query
 * Authenticated, owner-scoped Graph-Augmented RAG Copilot query pipeline.
 * NEVER falls back to another user's document or unrelated demo data.
 */
export async function queryChat(req, res, next) {
  try {
    const { sessionId, question } = req.body || {};

    if (!sessionId || typeof sessionId !== "string" || !sessionId.trim()) {
      return res.status(400).json({
        success: false,
        error: "An explicit document sessionId is required.",
      });
    }

    if (!question || typeof question !== "string" || !question.trim()) {
      return res.status(400).json({
        success: false,
        error: "A valid question string is required.",
      });
    }

    if (question.length > 2000) {
      return res.status(400).json({
        success: false,
        error: "Question exceeds maximum allowed length of 2000 characters.",
      });
    }

    // Strict ownership & expiry check (throws 404 if missing/expired, 403 if wrong owner)
    const documentContext = documentSessionService.getDocumentContext(sessionId.trim(), req.user.id);

    const redactPii = req.body?.redactPii !== false && req.body?.redactPii !== "false";
    const safeQuestion = prepareTextForExternalAI(question, { redactPii }).safeText;

    console.log(`💬 [Chat] Scoped query on session ${documentContext.sessionId} for user ${req.user.id}`);

    // 1. Generate query embedding (768 dims) from redacted question
    const queryEmbedding = await geminiService.generateEmbedding(safeQuestion);

    // 2. Hybrid Search strictly scoped to the verified session
    let retrieved = await vectorService.searchSimilarClauses(
      documentContext.sessionId,
      safeQuestion,
      queryEmbedding,
      4
    );

    if ((!retrieved || retrieved.length === 0) && documentContext.clauses?.length > 0) {
      retrieved = documentContext.clauses.slice(0, 4);
    }

    // 3. Graph Traversal: 1-hop adjacency expansion over connectedClauses
    let expandedClauses = retrieved || [];
    let graphPath = [];

    if (expandedClauses.length > 0) {
      const graphResult = await graphService.traverseAdjacency(
        documentContext.sessionId,
        expandedClauses,
        1
      );
      expandedClauses = graphResult.expandedClauses || expandedClauses;
      graphPath = graphResult.graphPath || [];
    }

    // Sanitize retrieved clauses and document context BEFORE sending to external LLM
    const safeClauses = sanitizeClausesForExternalAI(expandedClauses, { redactPii });
    const safeDocumentContext = {
      ...documentContext,
      textExcerpt: prepareTextForExternalAI(documentContext.textExcerpt || "", { redactPii }).safeText,
      clauses: safeClauses,
    };

    // 4. Grounded inference strictly scoped to the active document
    const chatResult = await geminiService.generateChatAnswer({
      question: safeQuestion,
      retrievedClauses: safeClauses,
      graphPath,
      documentContext: safeDocumentContext,
    });

    // 4b. Phase 2 Evidence Proof Engine: verify citations independently against source pages
    const evidenceCheck = verifyCopilotCitations(
      chatResult.answer || "",
      expandedClauses,
      documentContext.pages || [],
      {
        isImage: documentContext.isImage,
        pageBoundariesVerified: documentContext.pageBoundariesVerified,
      }
    );

    const verifiedCitations = evidenceCheck.citations.length > 0 ? evidenceCheck.citations : chatResult.citations;

    if (req.headers.accept === "text/event-stream") {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      const words = (chatResult.answer || "").split(" ");
      for (let i = 0; i < words.length; i += 3) {
        const chunk = words.slice(i, i + 3).join(" ") + " ";
        res.write(`event: chunk\ndata: ${JSON.stringify({ text: chunk })}\n\n`);
      }

      res.write(
        `event: metadata\ndata: ${JSON.stringify({
          citations: verifiedCitations,
          claims: evidenceCheck.claims || [],
          evidenceAssessment: evidenceCheck.evidenceAssessment,
          graphPath: chatResult.connectedClauses,
        })}\n\n`
      );
      res.write("event: end\ndata: [DONE]\n\n");
      return res.end();
    }

    return res.status(200).json({
      success: true,
      sessionId: documentContext.sessionId,
      answer: chatResult.answer,
      citations: verifiedCitations,
      claims: evidenceCheck.claims || [],
      evidenceAssessment: evidenceCheck.evidenceAssessment,
      connectedClauses: chatResult.connectedClauses,
      graphPath,
    });
  } catch (error) {
    next(error);
  }
}

export default { queryChat };
