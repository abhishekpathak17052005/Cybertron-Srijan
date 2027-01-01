import React, { createContext, useContext, useEffect, useState } from "react";
import api, { analyzeDocument, queryChat, getTasks, toggleTask, createTask, purgeSession, getDocumentSession } from "../services/api";
import { isCachedSessionValid } from "../utils/sessionHelpers";

export interface ClauseItem {
  id: string;
  clauseId: string;
  title: string;
  category: string;
  risk: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  score: number;
  page: string;
  text: string;
  plainLanguage?: string;
  connectedClauses: string[];
  evidence?: {
    status: "VERIFIED_EXACT" | "VERIFIED_PARTIAL" | "IMAGE_EXTRACTED" | "UNVERIFIED";
    verifiedPage: number | null;
    pageVerified: boolean;
    matchScore: number | null;
    excerpt: string | null;
    note: string;
  } | null;
  financials?: {
    isExplicit?: boolean;
    statedAmount?: string | null;
    contingentPenalty?: string | null;
  };
  obligations?: {
    assignedTo?: string;
    action?: string;
  };
}

export interface TaskItem {
  id: string;
  title: string;
  clause: string;
  date: string;
  time: string;
  impact: string;
  tone: "coral" | "amber" | "lime";
  status: "PENDING" | "COMPLETED" | "SNOOZED" | "SCHEDULED";
}

export interface DAGNode {
  id: string;
  label?: string;
  title: string;
  risk?: string;
  category?: string;
  tone: "coral" | "amber" | "lime" | "neutral";
  x?: string;
  y?: string;
}

export interface DAGEdge {
  source: string;
  target: string;
  relation: string;
  type?: "solid" | "dashed";
}

export interface AuthenticityBadge {
  label: string;
  status: "PASS" | "WARN" | "FAIL";
  details: string;
}

export interface AuthenticityAudit {
  sessionId?: string;
  fileName?: string;
  sourceType: "COMPRESSED_SCAN_OR_MESSAGING_APP" | "DIGITAL_PDF" | "DIRECT_IMAGE";
  score: number;
  verdict: "VERIFIED_VALID" | "MODERATE_AUTHENTICITY_VERIFIED" | "CAUTION_INCOMPLETE" | "HIGH_RISK_TAMPERED";
  auditReport: {
    forensics: {
      elaPassed: boolean;
      tamperAlert: boolean;
      avgCompressionDelta: number;
      maxCompressionDiscrepancy: number;
      details: string;
      elaHeatmapDataUrl?: string | null;
    };
    statutory: {
      qrDetected: boolean;
      registryDomain: string | null;
      certificateNumber: string | null;
      stampAmountPaid: string | null;
      verified: boolean;
      details: string;
    };
    metadata?: {
      isPdf: boolean;
      creator: string | null;
      producer: string | null;
      creationDate: string | null;
      modDate: string | null;
      hasDigitalSignature: boolean;
      isEncrypted: boolean;
      incrementalUpdates: number;
      editorFlagged: boolean;
      duplicateInAccount?: boolean;
      previousSessionId?: string | null;
      findings: string[];
      honestNotice: string;
    };
    semantics: {
      chronologySound: boolean;
      stampDate: string | null;
      executionDate: string | null;
      commencementDate: string | null;
      partiesMatched: boolean;
      witnessesFound: number;
      details: string;
    };
  };
  badges: AuthenticityBadge[];
  discrepancies: string[];
  flaggedIssues?: string[];
}

export interface SecurityReport {
  sha256: string | null;
  detectedType: string;
  fileSizeBytes: number;
  promptInjection: { status: "CLEAN" | "SANITIZED" | "THREAT_BLOCKED"; riskScore: number; findings: string[]; invisibleCharCount: number; };
  piiShield: { redactionApplied: boolean; totalFound: number; breakdown: Record<string, number>; };
  integrityReceipt: Record<string, any>;
}

export interface DocumentData {
  documentName: string;
  documentType: string;
  sessionId: string;
  ownerId?: string;
  expiresAt?: string;
  authenticityAudit?: AuthenticityAudit;
  securityReport?: SecurityReport;
  evidenceSummary?: {
    totalClauses: number;
    verifiedExact: number;
    verifiedPartial: number;
    imageExtracted: number;
    unverified: number;
    pageBoundariesVerified: boolean;
    overallConfidence: "HIGH" | "MODERATE" | "LOW" | "INSUFFICIENT_EVIDENCE";
  };
  digitalTwin?: {
    stats: { totalRules: number; noticeWindowCount: number; monetaryTermsCount: number; conflictCount: number };
    conflicts: Array<{
      id: string; type: string; relation: string; severity: string; delta: string; finding: string;
      clauseA: { id: string; title: string; page: number | string | null; value: string; excerpt: string };
      clauseB: { id: string; title: string; page: number | string | null; value: string; excerpt: string };
    }>;
    parameters: { noticeWindows: Array<{ clauseId: string; days: number }>; penaltyAmounts: Array<{ clauseId: string; raw: string; value: number }> };
  };
  pageBoundariesVerified?: boolean;
  extractionMethod?: string;
  summary: {
    documentType: string;
    fairnessScore: number;
    bias: string;
    clauseCount: number;
    executiveSummary?: string;
  };
  riskScorecard: {
    overallScore: number;
    verdict: string;
    headline?: string;
    breakdown: {
      termination: number;
      financial: number;
      liability: number;
      deposit: number;
    };
  };
  financialLedger: {
    fixedCommitments: Array<{
      item: string;
      frequency: string;
      amount: string;
      clauseRef: string;
      page?: number;
    }>;
    contingentLiabilities: Array<{
      item: string;
      amount: string;
      clauseRef: string;
      trigger: string;
      page?: number;
    }>;
  };
  obligations: {
    user: Array<{
      action: string;
      clauseRef: string;
      detail: string;
      tone?: string;
    }>;
    counterparty: Array<{
      action: string;
      clauseRef: string;
      detail: string;
      isWarning?: boolean;
    }>;
  };
  clauses: ClauseItem[];
  dag: {
    nodes: DAGNode[];
    edges: DAGEdge[];
  };
  tasks: TaskItem[];
}

// Clean empty initial state (no hardcoded demo document data)
const emptyDocumentData: DocumentData = {
  documentName: "No document uploaded",
  documentType: "No document",
  sessionId: "",
  summary: {
    documentType: "Upload a document to begin",
    fairnessScore: 0,
    bias: "No analysis yet",
    clauseCount: 0,
    executiveSummary: "Upload a PDF, DOCX, or image to extract verified intelligence, risks, and obligations.",
  },
  riskScorecard: {
    overallScore: 0,
    verdict: "Pending upload",
    headline: "Upload a document to calculate risk and exposure.",
    breakdown: {
      termination: 0,
      financial: 0,
      liability: 0,
      deposit: 0,
    },
  },
  financialLedger: {
    fixedCommitments: [],
    contingentLiabilities: [],
  },
  obligations: {
    user: [],
    counterparty: [],
  },
  clauses: [],
  dag: {
    nodes: [],
    edges: [],
  },
  tasks: [],
};
export interface PurgeResult {
  success: boolean;
  partialFailure?: boolean;
  retryable?: boolean;
  clearedStores?: string[];
  failedStores?: string[];
  receipt?: Record<string, any> | null;
  error?: string;
}

export interface DocumentContextType {
  documentData: DocumentData;
  sessionId: string;
  isAnalyzing: boolean;
  uploadProgress: number;
  uploadStage: string;
  uploadError: string | null;
  tasks: TaskItem[];
  uploadDocument: (file: File, email?: string, redactPii?: boolean, allowUnredactedImageAI?: boolean) => Promise<boolean>;
  loadSession: (targetSessionId: string) => Promise<boolean>;
  clearActiveDocumentState: () => void;
  purgeCurrentSession: () => Promise<PurgeResult>;
  verifyDocumentAuthenticity: (file: File) => Promise<AuthenticityAudit | null>;
  askCopilot: (question: string) => Promise<{
    answer: string;
    citations: any[];
    connectedClauses: string[];
    evidenceAssessment?: {
      confidence: string;
      insufficientEvidence: boolean;
      verifiedCount: number;
      partialCount: number;
      contradictedCount: number;
      unverifiedCount: number;
      note: string;
    };
    claims?: Array<{
      text: string;
      status: string;
      supportedBySource: boolean;
      matchedClauseId: string | null;
      contradictions?: string[];
    }>;
  }>;
  toggleTaskStatus: (taskId: string) => Promise<void>;
  addNewTask: (title: string, deadline: string, clauseRef?: string) => Promise<void>;
}

const DocumentContext = createContext<DocumentContextType | undefined>(undefined);

export const DocumentProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [documentData, setDocumentData] = useState<DocumentData>(() => {
    const cached = sessionStorage.getItem("legallens_active_doc");
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        let activeUserId: string | null = null;
        try {
          const savedUserRaw = localStorage.getItem("legallens_user");
          if (savedUserRaw) activeUserId = JSON.parse(savedUserRaw)?.id || null;
        } catch {
          activeUserId = null;
        }
        // Strictly reject incomplete, expired, or cross-user cached sessions (LL-026)
        if (!isCachedSessionValid(parsed, activeUserId)) {
          sessionStorage.removeItem("legallens_active_doc");
          return emptyDocumentData;
        }
        return parsed;
      } catch {
        sessionStorage.removeItem("legallens_active_doc");
      }
    }
    return emptyDocumentData;
  });

  const [sessionId, setSessionId] = useState<string>(() => documentData.sessionId || "");
  const [tasks, setTasks] = useState<TaskItem[]>(() => documentData.tasks || []);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Revalidate restored session against backend & sync tasks (LL-026)
  useEffect(() => {
    if (!sessionId) { setTasks([]); return; }
    let cancelled = false;
    getDocumentSession(sessionId)
      .then(() => {
        if (cancelled) return;
        return getTasks(sessionId).then((res) => {
          if (!cancelled && res.success && Array.isArray(res.tasks)) {
            setTasks(res.tasks);
          }
        });
      })
      .catch((err) => {
        const status = err?.response?.status;
        if (!cancelled && (status === 401 || status === 403 || status === 404 || status === 409)) {
          sessionStorage.removeItem("legallens_active_doc");
          setDocumentData(emptyDocumentData);
          setSessionId("");
          setTasks([]);
        }
      });
    return () => { cancelled = true; };
  }, [sessionId]);

  const uploadDocument = async (
    file: File,
    email?: string,
    redactPii = true,
    allowUnredactedImageAI = false
  ): Promise<boolean> => {
    setIsAnalyzing(true);
    setUploadProgress(10);
    setUploadStage("Allocating RAM buffer (Zero-Disk privacy)...");
    setUploadError(null);

    try {
      const stepTimer1 = setTimeout(() => {
        setUploadProgress(40);
        setUploadStage("Gemini AI extracting structured clauses & risk...");
      }, 1500);

      const stepTimer2 = setTimeout(() => {
        setUploadProgress(75);
        setUploadStage("Generating 768-dim vectors & building dependency DAG...");
      }, 3500);

      const res = await analyzeDocument(file, email, (pct) => {
        if (pct < 30) setUploadProgress(pct);
      }, redactPii, allowUnredactedImageAI);

      clearTimeout(stepTimer1);
      clearTimeout(stepTimer2);

      setUploadProgress(95);
      setUploadStage("Scheduling proactive deadline reminders...");

      if (res.success) {
        // Layout positions for graph nodes
        const rawNodes: DAGNode[] = (res.dag?.nodes || []).map((node: any, idx: number) => {
          const xPercent = 10 + (idx % 3) * 35;
          const yPercent = 15 + Math.floor(idx / 3) * 38;
          return {
            id: node.id,
            label: node.label || node.id,
            title: node.title || node.label || node.id,
            risk: node.risk || "LOW",
            category: node.category || "General",
            tone: node.tone || (node.risk === "HIGH" ? "coral" : node.risk === "MEDIUM" ? "amber" : "neutral"),
            x: `${xPercent}%`,
            y: `${yPercent}%`,
          };
        });

        const newDoc: DocumentData = {
          documentName: res.documentName || file.name,
          documentType: res.documentType || "Analyzed Contract",
          sessionId: res.sessionId,
          ownerId: res.ownerId,
          expiresAt: res.expiresAt,
          authenticityAudit: res.authenticityAudit || documentData.authenticityAudit,
          securityReport: res.securityReport,
          evidenceSummary: res.evidenceSummary,
          digitalTwin: res.digitalTwin,
          pageBoundariesVerified: res.pageBoundariesVerified,
          extractionMethod: res.extractionMethod,
          summary: res.summary,
          riskScorecard: res.riskScorecard,
          financialLedger: res.financialLedger,
          obligations: res.obligations,
          clauses: (res.clauses || []).map((c: any) => ({
            id: c.clauseId || c.id,
            clauseId: c.clauseId || c.id,
            title: c.title,
            category: c.category || "General",
            risk: c.risk || "LOW",
            score: c.score || 30,
            page: c.page || "1",
            text: c.text || "",
            plainLanguage: c.plainLanguage || "",
            connectedClauses: c.connectedClauses || [],
            evidence: c.evidence || null,
          })),
          dag: {
            nodes: rawNodes,
            edges: res.dag?.edges || [],
          },
          tasks: res.tasks || [],
        };

        setDocumentData(newDoc);
        setSessionId(res.sessionId);
        setTasks(res.tasks || []);
        sessionStorage.setItem("legallens_active_doc", JSON.stringify(newDoc));

        setUploadProgress(100);
        setUploadStage("Contract successfully mapped!");
        setIsAnalyzing(false);
        return true;
      } else {
        throw new Error(res.error || "Analysis failed");
      }
    } catch (err: any) {
      console.error(err);
      const serverMsg = err?.response?.data?.error || err?.message || "Failed to analyze document";
      setUploadError(serverMsg);
      setIsAnalyzing(false);
      return false;
    }
  };

  const verifyDocumentAuthenticity = async (file: File): Promise<AuthenticityAudit | null> => {
    try {
      const res = await api.verifyAuthenticity(file, sessionId);
      if (res.success) {
        const updated: DocumentData = {
          ...documentData,
          authenticityAudit: res,
        };
        setDocumentData(updated);
        sessionStorage.setItem("legallens_active_doc", JSON.stringify(updated));
        return res;
      }
      return null;
    } catch (err: any) {
      console.error("Failed to verify document authenticity:", err);
      return null;
    }
  };

  const loadSession = async (targetSessionId: string): Promise<boolean> => {
    try {
      const res = await getDocumentSession(targetSessionId);
      if (res?.success && res?.sessionId) {
        const loaded: DocumentData = {
          ...emptyDocumentData,
          ...res,
        };
        setDocumentData(loaded);
        setSessionId(res.sessionId);
        if (Array.isArray(res.tasks)) setTasks(res.tasks);
        sessionStorage.setItem("legallens_active_doc", JSON.stringify(loaded));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const clearActiveDocumentState = () => {
    sessionStorage.removeItem("legallens_active_doc");
    setDocumentData(emptyDocumentData);
    setSessionId("");
    setTasks([]);
  };

  const purgeCurrentSession = async (): Promise<PurgeResult> => {
    const activeId = sessionId;
    if (!activeId) {
      return { success: false, error: "No active session to purge." };
    }
    try {
      const res = await purgeSession(activeId);
      // Only clear local session when backend confirms complete deletion WITH a signed receipt (LL-011)
      if (res?.success === true && res?.receipt?.signature) {
        sessionStorage.removeItem("legallens_active_doc");
        setDocumentData(emptyDocumentData);
        setSessionId("");
        setTasks([]);
        return {
          success: true,
          receipt: res.receipt,
          clearedStores: res.clearedStores || [],
        };
      }
      return {
        success: false,
        partialFailure: Boolean(res?.partialFailure),
        retryable: Boolean(res?.retryable),
        clearedStores: res?.clearedStores || [],
        failedStores: res?.failedStores || [],
        receipt: null,
        error: res?.error || "Purge could not be verified (missing completion receipt).",
      };
    } catch (err: any) {
      const data = err?.response?.data;
      return {
        success: false,
        partialFailure: Boolean(data?.partialFailure),
        retryable: Boolean(data?.retryable ?? true),
        clearedStores: data?.clearedStores || [],
        failedStores: data?.failedStores || [],
        receipt: null,
        error: data?.error || err?.message || "Failed to reach server to purge session.",
      };
    }
  };

  const askCopilot = async (question: string) => {
    return await queryChat(sessionId, question);
  };

  const toggleTaskStatus = async (taskId: string) => {
    // Optimistic update
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? { ...t, status: t.status === "COMPLETED" ? "PENDING" : "COMPLETED" }
          : t
      )
    );

    try {
      await toggleTask(taskId);
    } catch (err) {
      console.warn("Failed to toggle task:", err);
    }
  };

  const addNewTask = async (title: string, deadline: string, clauseRef?: string) => {
    const res = await createTask({
      sessionId,
      title,
      deadline,
      clauseRef,
    });
    if (res.success && res.task) {
      setTasks((prev) => [res.task, ...prev]);
    }
  };

  return (
    <DocumentContext.Provider
      value={{
        documentData,
        sessionId,
        isAnalyzing,
        uploadProgress,
        uploadStage,
        uploadError,
        tasks,
        uploadDocument,
        loadSession,
        clearActiveDocumentState,
        verifyDocumentAuthenticity,
        purgeCurrentSession,
        askCopilot,
        toggleTaskStatus,
        addNewTask,
      }}
    >
      {children}
    </DocumentContext.Provider>
  );
};

export function useDocument() {
  const context = useContext(DocumentContext);
  if (!context) {
    throw new Error("useDocument must be used within a DocumentProvider");
  }
  return context;
}

export default DocumentContext;
