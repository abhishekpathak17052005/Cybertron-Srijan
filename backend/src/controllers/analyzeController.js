import { nanoid } from "nanoid";
import { extractDocumentContent } from "../utils/ocrCleaner.js";
import geminiService from "../services/geminiService.js";
import vectorService from "../services/vectorService.js";
import { generateActionToken } from "../utils/tokenGenerator.js";
import TaskReminder from "../models/TaskReminder.js";
import { scheduleTaskReminders, cancelTaskJobs } from "../config/agenda.js";
import { isConnected } from "../config/db.js";
import { runFullAuthenticityAudit } from "./authenticityController.js";
import { registerMemoryTasks, purgeMemoryTasks } from "./taskController.js";
import documentSessionService from "../services/documentSessionService.js";
import { verifyClauseEvidence } from "../services/evidenceEngine.js";
import { buildContractDigitalTwin, simulateExitScenario } from "../services/digitalTwinEngine.js";
import { compareContractVersions } from "../services/contractDiffEngine.js";
import { evaluateCompliance } from "../services/complianceEngine.js";
import { buildEvidenceEnvelope } from "../services/evidenceReliabilityLayer.js";
import { generateClauseNegotiation, buildNegotiationPlaybook } from "../services/negotiationService.js";
import { detectLanguage, translateClause } from "../services/languageService.js";
import { validateFileMagicBytes, sanitizeFilename } from "../utils/fileValidator.js";
import { prepareTextForExternalAI, enforceImagePrivacyGate } from "../services/aiPrivacyLayer.js";
import { deleteOwnerSessionHashes } from "../services/forensicMetadataService.js";
import {
  computeSha256,
  generateIntegrityReceipt,
  generatePurgeReceipt,
} from "../services/securityScannerService.js";
import VectorClause from "../models/VectorClause.js";
import AuthenticityAudit from "../models/AuthenticityAudit.js";

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHE_ENTRIES = 100;

// Bounded, ephemeral response cache scoped by ownerId + expiresAt
const sessionCache = new Map();

function pruneSessionCache(now = Date.now()) {
  for (const [key, entry] of sessionCache.entries()) {
    if (entry.expiresAt && now >= entry.expiresAt) {
      sessionCache.delete(key);
    }
  }
  while (sessionCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = sessionCache.keys().next().value;
    if (oldest) sessionCache.delete(oldest);
    else break;
  }
}

/**
 * GET /api/documents
 * List ONLY the authenticated user's active non-expired sessions.
 */
export async function listDocumentSessions(req, res) {
  const sessions = documentSessionService.listUserSessions(req.user.id);
  return res.status(200).json({ success: true, sessions });
}

/**
 * POST /api/documents/analyze
 * Authenticated, in-memory document ingestion with owner isolation,
 * magic-byte check, prompt-injection guard, PII redaction, and 24h TTL.
 */
export async function analyzeDocument(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "No document file provided. Please upload a PDF, DOCX, or image file.",
      });
    }

    const ownerId = req.user.id;
    const { mimetype, buffer } = req.file;
    const originalname = sanitizeFilename(req.file.originalname);
    const shouldRedactPii = req.body.redactPii !== "false" && req.body.redactPii !== false;
    const allowUnredactedImageAI = req.body.allowUnredactedImageAI === "true" || req.body.allowUnredactedImageAI === true;

    // 0. Magic-byte signature validation (blocks spoofed executables / polyglot files)
    const validation = validateFileMagicBytes(buffer, mimetype, originalname);
    if (!validation.valid) {
      req.file.buffer = null;
      return res.status(400).json({
        success: false,
        error: `Security check rejected file: ${validation.reason}`,
      });
    }

    const fileSha256 = computeSha256(buffer);
    const fileSizeBytes = buffer.length;
    const recipientEmail = req.body.recipientEmail || req.user.email || process.env.SMTP_USER || "user@example.com";
    const sessionId = `sess_${Date.now()}_${nanoid(8)}`;
    const expiresAt = Date.now() + SESSION_TTL_MS;

    console.log(`📥 [Analyze] Processing ${validation.detectedType} upload (${(fileSizeBytes / 1024).toFixed(1)} KB) for session ${sessionId}`);

    // 1. In-memory content extraction
    const extraction = await extractDocumentContent(buffer, mimetype, originalname);

    // 1b. AI Security Shield: Prompt-Injection scan + Centralized Privacy Layer (LL-001)
    const privacyPrep = prepareTextForExternalAI(extraction.text || "", {
      redactPii: shouldRedactPii,
    });
    const safeTextForLlm = privacyPrep.safeText;
    const injectionScan = privacyPrep.injectionScan;
    const piiScan = privacyPrep.piiScan;

    // Block raw unredacted image transmission to external vision AI when PII protection is enabled
    const imageGate = enforceImagePrivacyGate({
      isImage: extraction.isImage,
      redactPii: shouldRedactPii,
      allowUnredactedImageAI,
    });
    if (!imageGate.allowed) {
      req.file.buffer = null;
      return res.status(422).json({
        success: false,
        code: "IMAGE_REDACTION_REQUIRED",
        error: imageGate.reason,
      });
    }

    // 2. Intelligence extraction via Gemini + Authenticity Forensic Audit in parallel
    const [report, authenticityAudit] = await Promise.all([
      geminiService.analyzeDocument({
        text: safeTextForLlm,
        isImage: extraction.isImage,
        imageBuffer: extraction.imageBuffer,
        mimeType: extraction.mimeType,
        filename: originalname,
        pageCount: extraction.pageCount,
      }),
      runFullAuthenticityAudit({
        buffer,
        mimetype,
        originalname,
        text: safeTextForLlm,
        sessionId,
        ownerId,
        redactPii: shouldRedactPii,
      }),
    ]);

    // 2b. Phase 2 Evidence Proof Engine: independently verify extracted clauses against source pages
    const { verifiedClauses, evidenceSummary } = verifyClauseEvidence(
      report.clauses || [],
      extraction.pages || [],
      {
        isImage: extraction.isImage,
        pageBoundariesVerified: extraction.pageBoundariesVerified,
      }
    );

    // 2c. Phase 3 Contract Digital Twin & Conflict Detection Engine
    const digitalTwin = buildContractDigitalTwin(verifiedClauses, {
      documentType: report.documentType,
      documentName: originalname,
    });

    // 2d. Phase 7 Jurisdiction-Aware Compliance Checklist
    const complianceReport = evaluateCompliance({
      documentType: report.documentType,
      clauses: verifiedClauses,
      jurisdiction: req.body.jurisdiction || "IN",
    });

    // Merge typed conflict/override reasoning edges into DAG
    const baseEdges = Array.isArray(report.dag?.edges) ? report.dag.edges : [];
    const seenEdge = new Set(baseEdges.map((e) => `${e.source}->${e.target}:${e.relation}`));
    const mergedEdges = [...baseEdges];
    for (const rEdge of digitalTwin.reasoningEdges) {
      const key = `${rEdge.source}->${rEdge.target}:${rEdge.relation}`;
      if (!seenEdge.has(key) && (rEdge.relation === "CONTRADICTS" || rEdge.relation === "OVERRIDES" || rEdge.relation === "EXCEPTION_TO")) {
        seenEdge.add(key);
        mergedEdges.push(rEdge);
      }
    }
    const enrichedDag = {
      nodes: Array.isArray(report.dag?.nodes) ? report.dag.nodes : [],
      edges: mergedEdges,
    };

    // 3. Batch generate vector embeddings for verified clauses
    const clausesToEmbed = verifiedClauses;
    const embeddings = await geminiService.generateBatchEmbeddings(clausesToEmbed);

    const clausesWithEmbeddings = clausesToEmbed.map((c, i) => ({
      ...c,
      ownerId,
      documentType: report.documentType,
      embedding: embeddings[i],
    }));

    // 4. Store clause vectors with 24-hr TTL
    await vectorService.storeClauses(sessionId, clausesWithEmbeddings);

    // 5. Schedule automated email tasks (only for real extracted deadlines; never invent missing ones)
    const savedTasks = [];
    const rawTasks = Array.isArray(report.tasks) ? report.tasks : [];

    for (const t of rawTasks) {
      if (!t?.title || !t?.deadline) continue;
      const deadlineDate = new Date(t.deadline);
      if (Number.isNaN(deadlineDate.getTime())) continue;

      const tempId = `task_${Date.now()}_${nanoid(8)}`;
      const doneToken = generateActionToken(tempId, "done");
      const snoozeToken = generateActionToken(tempId, "snooze");

      const tTime = deadlineDate.getTime();
      const schedule = [
        { type: "3_DAYS_BEFORE", runAt: new Date(tTime - 72 * 60 * 60 * 1000), sent: false },
        { type: "1_DAY_BEFORE", runAt: new Date(tTime - 24 * 60 * 60 * 1000), sent: false },
        { type: "5_HOURS_BEFORE", runAt: new Date(tTime - 5 * 60 * 60 * 1000), sent: false },
      ];

      const taskDocData = {
        sessionId,
        ownerId,
        recipientEmail,
        documentName: report.documentType || originalname,
        task: {
          title: t.title,
          clauseRef: t.clauseRef || "",
          description: t.description || "",
          deadline: deadlineDate,
          financialImpact: t.financialImpact || "",
        },
        schedule,
        status: "PENDING",
        actionTokens: { doneToken, snoozeToken },
        expiresAt: new Date(expiresAt),
      };

      if (isConnected()) {
        try {
          const taskDoc = new TaskReminder(taskDocData);
          taskDoc.actionTokens.doneToken = generateActionToken(taskDoc._id.toString(), "done");
          taskDoc.actionTokens.snoozeToken = generateActionToken(taskDoc._id.toString(), "snooze");
          await taskDoc.save();
          await scheduleTaskReminders(taskDoc);
          savedTasks.push(taskDoc);
        } catch (dbErr) {
          console.warn("⚠️ [Analyze] Task save notice:", dbErr.message);
          const memTask = { ...taskDocData, _id: tempId };
          registerMemoryTasks([memTask]);
          savedTasks.push(memTask);
        }
      } else {
        const memTask = { ...taskDocData, _id: tempId };
        registerMemoryTasks([memTask]);
        savedTasks.push(memTask);
      }
    }

    // 6. Drop reference to uploaded buffer (note: JS GC does not guarantee secure zeroing of heap pages)
    req.file.buffer = null;

    const integrityReceipt = generateIntegrityReceipt({
      sessionId,
      fileName: originalname,
      sha256: fileSha256,
      fileSizeBytes,
      detectedType: validation.detectedType,
      authenticityScore: authenticityAudit?.score ?? 0,
      promptInjectionStatus: injectionScan.status,
      piiRedactedCount: piiScan.redactionApplied ? piiScan.totalFound : 0,
    });

    const securityReport = {
      sha256: fileSha256,
      detectedType: validation.detectedType,
      fileSizeBytes,
      promptInjection: {
        status: injectionScan.status,
        riskScore: injectionScan.riskScore,
        findings: injectionScan.findings,
        invisibleCharCount: injectionScan.invisibleCharCount,
      },
      piiShield: {
        redactionApplied: piiScan.redactionApplied,
        totalFound: piiScan.totalFound,
        breakdown: piiScan.breakdown,
      },
      integrityReceipt,
    };

    const responsePayload = {
      success: true,
      sessionId,
      ownerId,
      expiresAt: new Date(expiresAt).toISOString(),
      documentName: originalname,
      documentType: report.documentType,
      authenticityAudit,
      securityReport,
      evidenceSummary,
      digitalTwin,
      complianceReport,
      pageBoundariesVerified: Boolean(extraction.pageBoundariesVerified),
      extractionMethod: extraction.extractionMethod || "unknown",
      summary: {
        documentType: report.documentType,
        fairnessScore: report.fairnessScore ?? 0,
        bias: report.bias || "Unclassified",
        clauseCount: report.clauseCount ?? clausesToEmbed.length,
        executiveSummary: report.executiveSummary || "",
      },
      riskScorecard: report.riskScorecard,
      financialLedger: report.financialLedger || { fixedCommitments: [], contingentLiabilities: [] },
      obligations: report.obligations || { user: [], counterparty: [] },
      clauses: clausesWithEmbeddings.map((c) => ({
        id: c.clauseId,
        clauseId: c.clauseId,
        title: c.title,
        category: c.category || c.metadata?.category || "General",
        risk: c.riskLevel || c.metadata?.riskLevel || "LOW",
        score: c.score ?? c.metadata?.score ?? 0,
        page: c.pageNumber?.toString() || null,
        text: c.clauseText,
        plainLanguage: c.plainLanguage,
        evidence: c.evidence || null,
        connectedClauses: c.connectedClauses || c.metadata?.connectedClauses || [],
        financials: c.financials || c.metadata?.financials,
        obligations: c.obligations || c.metadata?.obligations,
      })),
      dag: enrichedDag,
      tasks: savedTasks.map((st) => ({
        id: st._id.toString(),
        title: st.task.title,
        clause: st.task.clauseRef,
        date: new Date(st.task.deadline).toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }).toUpperCase(),
        time: new Date(st.task.deadline).toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
        }) + " IST",
        impact: st.task.financialImpact,
        tone: st.task.title.toLowerCase().includes("termination") ? "coral" : "amber",
        status: st.status,
      })),
      tasksDetected: savedTasks.length,
    };

    pruneSessionCache();
    sessionCache.set(sessionId, { ownerId, expiresAt, data: responsePayload });

    documentSessionService.registerSession(sessionId, {
      ownerId,
      documentName: originalname,
      documentType: report.documentType,
      rawText: safeTextForLlm,
      pages: extraction.pages || [],
      pageBoundariesVerified: Boolean(extraction.pageBoundariesVerified),
      extractionMethod: extraction.extractionMethod || "unknown",
      isImage: Boolean(extraction.isImage),
      evidenceSummary,
      digitalTwin,
      complianceReport,
      summary: responsePayload.summary,
      financialLedger: responsePayload.financialLedger,
      obligations: responsePayload.obligations,
      clauses: clausesWithEmbeddings,
      dag: responsePayload.dag,
      tasks: savedTasks,
    });

    console.log(`✅ [Analyze] Completed session ${sessionId}`);
    return res.status(200).json(responsePayload);
  } catch (error) {
    if (req.file) req.file.buffer = null;
    next(error);
  }
}

/**
 * GET /api/documents/:sessionId
 * Ownership & TTL enforced document session lookup.
 */
export async function getDocumentSession(req, res) {
  const { sessionId } = req.params;
  const userId = req.user.id;

  const cached = sessionCache.get(sessionId);
  if (cached) {
    if (cached.expiresAt && Date.now() >= cached.expiresAt) {
      sessionCache.delete(sessionId);
    } else if (cached.ownerId !== userId) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: You do not have access to this document session.",
      });
    } else {
      return res.json(cached.data);
    }
  }

  const doc = documentSessionService.getSession(sessionId);
  if (!doc) {
    return res.status(404).json({
      success: false,
      error: "Session expired or not found. LegalLens enforces 24-hour ephemeral expiry.",
    });
  }

  if (doc.ownerId !== userId) {
    return res.status(403).json({
      success: false,
      error: "Forbidden: You do not have access to this document session.",
    });
  }

  if (doc.purgeIncomplete) {
    return res.status(409).json({
      success: false,
      code: "PURGE_INCOMPLETE",
      error: "This session is partially purged and cannot be reopened. Retry purge to complete deletion.",
      pendingFailedStores: doc.pendingFailedStores || [],
    });
  }

  return res.json({ success: true, ...doc });
}

/**
 * DELETE /api/documents/:sessionId
 * Ownership-enforced Immediate Ephemeral Purge Kill Switch.
 */
export async function purgeDocumentSession(req, res) {
  const { sessionId } = req.params;
  const userId = req.user.id;

  const existing = documentSessionService.getSession(sessionId) || sessionCache.get(sessionId);
  if (!existing) {
    return res.status(404).json({
      success: false,
      error: "Session not found or already expired.",
    });
  }

  if (existing.ownerId !== userId) {
    return res.status(403).json({
      success: false,
      error: "Forbidden: You do not have permission to delete this document session.",
    });
  }

  const clearedStores = [];
  const failedStores = [];

  // Capture linked task IDs before removal so we can cancel scheduled Agenda jobs
  const sessionTasks = Array.isArray(existing.tasks) ? existing.tasks : [];
  const taskIdsToCancel = sessionTasks
    .map((t) => (t?._id ? t._id.toString() : t?.id))
    .filter(Boolean);

  if (sessionCache.delete(sessionId)) clearedStores.push("sessionCache");
  if (vectorService.deleteSessionClauses(sessionId)) clearedStores.push("vectorCache");
  const removedTasks = purgeMemoryTasks(sessionId);
  if (removedTasks > 0) clearedStores.push(`memoryTasks(${removedTasks})`);
  const removedHashes = deleteOwnerSessionHashes(userId, sessionId);
  if (removedHashes > 0) clearedStores.push(`hashRegistry(${removedHashes})`);

  if (isConnected()) {
    try {
      const dbTasks = await TaskReminder.find({ sessionId, ownerId: userId }).select("_id").lean();
      for (const dt of dbTasks) {
        if (dt?._id) taskIdsToCancel.push(dt._id.toString());
      }
      await Promise.all([
        VectorClause.deleteMany({ sessionId, ownerId: userId }),
        TaskReminder.deleteMany({ sessionId, ownerId: userId }),
        AuthenticityAudit.deleteMany({ sessionId, ownerId: userId }),
      ]);
      clearedStores.push("mongodb");
    } catch (err) {
      console.warn("⚠️ [Purge] MongoDB cleanup failed:", err.message);
      failedStores.push("mongodb");
    }

    for (const taskId of new Set(taskIdsToCancel)) {
      try {
        await cancelTaskJobs(taskId);
      } catch (err) {
        console.warn("⚠️ [Purge] Agenda job cancel failed:", err.message);
        if (!failedStores.includes("agenda")) failedStores.push("agenda");
      }
    }
    if (!failedStores.includes("agenda") && taskIdsToCancel.length > 0) {
      clearedStores.push(`agenda(${new Set(taskIdsToCancel).size})`);
    }
  } else if (process.env.MONGODB_URI && process.env.NODE_ENV !== "test") {
    // Never issue a successful purge receipt when a required persistent store is disconnected!
    failedStores.push("mongodb");
  }

  // Never issue a successful purge receipt if any required deletion failed (LL-010, LL-011, LL-012)
  if (failedStores.length > 0) {
    // Preserve minimal authorized retry metadata so the owner can retry incomplete deletion
    documentSessionService.registerSession(sessionId, {
      ownerId: userId,
      documentName: existing.documentName || "Pending purge",
      documentType: existing.documentType || "Pending purge",
      rawText: "",
      pages: [],
      clauses: [],
      tasks: taskIdsToCancel.map((id) => ({ _id: id })),
      purgeIncomplete: true,
      pendingFailedStores: failedStores,
    });
    return res.status(207).json({
      success: false,
      partialFailure: true,
      retryable: true,
      error: "Session purge encountered partial failures. No completed purge receipt was issued.",
      clearedStores,
      failedStores,
    });
  }

  if (documentSessionService.deleteSession(sessionId)) clearedStores.push("documentSession");

  const receipt = generatePurgeReceipt(sessionId, clearedStores);
  console.log(`🧹 [Purge] Session ${sessionId} purged by owner (${clearedStores.join(", ") || "none"})`);
  return res.status(200).json({ success: true, receipt, clearedStores });
}

/**
 * Test helper: clear local session cache.
 */
export function _resetSessionCache() {
  sessionCache.clear();
}

/**
 * POST /api/documents/:sessionId/simulate
 * Deterministic Contract Consequence Simulator backed strictly by Digital Twin rules.
 */
export async function simulateDocumentScenario(req, res) {
  const { sessionId } = req.params;
  const userId = req.user.id;
  const { noticeDaysProvided = 0, exitMode = "early", explicitWaiver = false } = req.body || {};

  const doc = documentSessionService.getSession(sessionId);
  if (!doc) {
    return res.status(404).json({
      success: false,
      error: "Session not found or expired.",
    });
  }

  if (doc.ownerId !== userId) {
    return res.status(403).json({
      success: false,
      error: "Forbidden: You do not have access to simulate scenarios on this session.",
    });
  }

  if (doc.purgeIncomplete) {
    return res.status(409).json({
      success: false,
      code: "PURGE_INCOMPLETE",
      error: "Cannot simulate scenarios on a partially purged session.",
    });
  }

  const parsedDays = Number(noticeDaysProvided);
  if (!Number.isFinite(parsedDays) || parsedDays < 0 || parsedDays > 365) {
    return res.status(400).json({
      success: false,
      error: "noticeDaysProvided must be a number between 0 and 365.",
    });
  }

  if (!["early", "term", "mutual"].includes(exitMode)) {
    return res.status(400).json({
      success: false,
      error: "exitMode must be one of: early, term, mutual.",
    });
  }
  if (explicitWaiver !== undefined && typeof explicitWaiver !== "boolean") {
    return res.status(400).json({
      success: false,
      error: "explicitWaiver must be a boolean.",
    });
  }

  const twin = doc.digitalTwin || buildContractDigitalTwin(doc.clauses || [], {
    documentType: doc.documentType,
    documentName: doc.documentName,
  });

  const simulation = simulateExitScenario(twin, {
    noticeDaysProvided: parsedDays,
    exitMode,
    explicitWaiver: explicitWaiver === true,
  });

  return res.status(200).json({
    success: true,
    sessionId,
    simulation,
  });
}

/**
 * POST /api/documents/compare
 * Owner-scoped Contract Version Comparison (v1 vs v2).
 */
export async function compareDocuments(req, res) {
  const userId = req.user.id;
  const { sessionIdA, sessionIdB, userParty = "neutral" } = req.body || {};

  if (!sessionIdA || !sessionIdB || typeof sessionIdA !== "string" || typeof sessionIdB !== "string") {
    return res.status(400).json({
      success: false,
      error: "Both sessionIdA and sessionIdB are required.",
    });
  }

  if (sessionIdA === sessionIdB) {
    return res.status(400).json({
      success: false,
      error: "Please select two different document sessions to compare.",
    });
  }

  const docA = documentSessionService.getSession(sessionIdA);
  const docB = documentSessionService.getSession(sessionIdB);

  if (!docA || !docB) {
    return res.status(404).json({
      success: false,
      error: "One or both document sessions were not found or have expired.",
    });
  }

  if (docA.ownerId !== userId || docB.ownerId !== userId) {
    return res.status(403).json({
      success: false,
      error: "Forbidden: You can only compare documents owned by your account.",
    });
  }

  if (docA.purgeIncomplete || docB.purgeIncomplete) {
    return res.status(409).json({
      success: false,
      code: "PURGE_INCOMPLETE",
      error: "Cannot compare a partially purged session. Complete deletion first.",
    });
  }

  const safeParty = ["tenant", "landlord", "counterparty", "neutral"].includes(userParty) ? userParty : "neutral";
  const comparison = compareContractVersions(docA, docB, { userParty: safeParty });
  return res.status(200).json({ success: true, comparison });
}

/**
 * POST /api/documents/compliance
 * Jurisdiction-aware compliance evaluation for an authorized session.
 */
export async function evaluateSessionCompliance(req, res) {
  const userId = req.user.id;
  const { sessionId, documentType, jurisdiction = "IN", region = "" } = req.body || {};

  if (!sessionId || typeof sessionId !== "string") {
    return res.status(400).json({ success: false, error: "sessionId is required." });
  }

  const doc = documentSessionService.getSession(sessionId);
  if (!doc) {
    return res.status(404).json({ success: false, error: "Document session not found or has expired." });
  }
  if (doc.ownerId !== userId) {
    return res.status(403).json({ success: false, error: "Forbidden: You do not have access to this session." });
  }
  if (doc.purgeIncomplete) {
    return res.status(409).json({
      success: false,
      code: "PURGE_INCOMPLETE",
      error: "Cannot evaluate compliance on a partially purged session.",
    });
  }

  const compliance = evaluateCompliance({
    documentType: documentType || doc.documentType || "",
    clauses: doc.clauses || [],
    jurisdiction: String(jurisdiction || "IN"),
    region: String(region || ""),
  });

  return res.status(200).json({ success: true, sessionId, compliance });
}

/**
 * POST /api/documents/:sessionId/negotiate
 * Generates a structured HYPOTHETICAL negotiation draft with 3 strategies (Phase 12)
 * without modifying the original session.
 */
export async function generateNegotiationDraft(req, res) {
  const { sessionId } = req.params;
  const userId = req.user.id;
  const {
    clauseId,
    role = "tenant",
    objectives = [],
    riskTolerance = "moderate",
    priorities = [],
    nonNegotiables = [],
    strategy = "balanced",
    customProposedText = "",
    amendments = [],
    redactPii = true,
  } = req.body || {};

  if (!clauseId || typeof clauseId !== "string") {
    return res.status(400).json({ success: false, error: "clauseId is required." });
  }

  const doc = documentSessionService.getSession(sessionId);
  if (!doc) {
    return res.status(404).json({ success: false, error: "Document session not found or has expired." });
  }
  if (doc.ownerId !== userId) {
    return res.status(403).json({ success: false, error: "Forbidden: You do not have access to this session." });
  }
  if (doc.purgeIncomplete) {
    return res.status(409).json({
      success: false,
      code: "PURGE_INCOMPLETE",
      error: "Cannot generate negotiation drafts on a partially purged session.",
    });
  }

  try {
    const out = await generateClauseNegotiation({
      doc,
      clauseId,
      profile: { role, objectives, riskTolerance, priorities, nonNegotiables, strategy },
      customProposedText,
      amendments,
      redactPii: redactPii !== false,
    });
    return res.status(200).json({ success: true, sessionId, ...out });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      error: err.message || "Unable to generate negotiation draft.",
    });
  }
}

/**
 * POST /api/documents/:sessionId/negotiate/playbook
 * Generates an exportable negotiation preparation playbook JSON (Phase 12).
 */
export async function generateNegotiationPlaybookController(req, res) {
  const { sessionId } = req.params;
  const userId = req.user.id;
  const { profile = {}, acceptedDrafts = [] } = req.body || {};

  const doc = documentSessionService.getSession(sessionId);
  if (!doc) {
    return res.status(404).json({ success: false, error: "Document session not found or has expired." });
  }
  if (doc.ownerId !== userId) {
    return res.status(403).json({ success: false, error: "Forbidden: You do not have access to this session." });
  }
  if (doc.purgeIncomplete) {
    return res.status(409).json({
      success: false,
      code: "PURGE_INCOMPLETE",
      error: "Cannot generate a playbook on a partially purged session.",
    });
  }

  const playbook = buildNegotiationPlaybook({ doc, profile, acceptedDrafts });
  return res.status(200).json({ success: true, sessionId, playbook });
}

/**
 * POST /api/documents/detect-language
 * Automatic Unicode-aware language detection (en / hi / mr / mixed).
 */
export async function detectDocumentLanguage(req, res) {
  const { text = "" } = req.body || {};
  return res.status(200).json({ success: true, detection: detectLanguage(String(text || "")) });
}

/**
 * POST /api/documents/:sessionId/translate
 * Evidence-grounded clause translation & Legal Literacy Mode explanation (Phase 14).
 */
export async function translateDocumentClause(req, res) {
  const { sessionId } = req.params;
  const userId = req.user.id;
  const { clauseId, targetLang = "hi", mode = "simple", redactPii = true } = req.body || {};

  if (!clauseId || typeof clauseId !== "string") {
    return res.status(400).json({ success: false, error: "clauseId is required." });
  }

  const doc = documentSessionService.getSession(sessionId);
  if (!doc) {
    return res.status(404).json({ success: false, error: "Document session not found or has expired." });
  }
  if (doc.ownerId !== userId) {
    return res.status(403).json({ success: false, error: "Forbidden: You do not have access to this session." });
  }
  if (doc.purgeIncomplete) {
    return res.status(409).json({
      success: false,
      code: "PURGE_INCOMPLETE",
      error: "Cannot translate clauses from a partially purged session.",
    });
  }

  const clause = (doc.clauses || []).find((c) => (c.clauseId || c.id) === clauseId);
  if (!clause) {
    return res.status(404).json({ success: false, error: `Clause "${clauseId}" not found in this session.` });
  }

  const translation = await translateClause({
    clause,
    targetLang,
    mode,
    redactPii: redactPii !== false,
  });

  return res.status(200).json({ success: true, sessionId, translation });
}

export default {
  listDocumentSessions,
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
  _resetSessionCache,
};
