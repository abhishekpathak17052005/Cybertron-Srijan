import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock3,
  Download,
  FileCheck2,
  FileText,
  Fingerprint,
  Info,
  Layers,
  Loader2,
  Mic,
  Play,
  Plus,
  QrCode,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  TrendingDown,
  TrendingUp,
  Trash2,
  Volume2,
  WalletCards,
  X,
} from "lucide-react";
import { useDocument } from "../contexts/DocumentContext";
import { simulateScenario } from "../services/api";
import { speakSanitizedText, stopSpeaking } from "../utils/speechSanitizer";
import FormattedCopilotAnswer from "../components/FormattedCopilotAnswer";

type HomeProps = { onUpload: () => void };

type MetricProps = {
  label: string;
  value: string;
  detail: string;
  tone: "lime" | "coral" | "white";
  trend?: "up" | "down";
  delay: number;
};

function AnimatedMetric({ label, value, detail, tone, trend, delay }: MetricProps) {
  const [shown, setShown] = useState("0");
  const numeric = Number(value.replace(/[^0-9.]/g, ""));
  const prefix = value.startsWith("₹") ? "₹" : "";
  const suffix = value.includes("%") ? "%" : "";

  useEffect(() => {
    let frame = 0;
    const start = performance.now() + delay;
    const animate = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / 900));
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = numeric * eased;
      setShown(current >= 1000 ? Math.round(current).toLocaleString("en-IN") : current.toFixed(numeric % 1 ? 1 : 0));
      if (progress < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [delay, numeric]);

  return (
    <article className={`metric-card ${tone}`} style={{ animationDelay: `${delay}ms` }}>
      <div className="metric-topline">
        <span>{label}</span>
      </div>
      <div className="metric-number">
        {prefix}{shown}{suffix}
      </div>
      <div className="metric-detail">
        {trend && (trend === "up" ? <TrendingUp size={14} /> : <TrendingDown size={14} />)}
        <span>{detail}</span>
      </div>
    </article>
  );
}

function RiskBar({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="risk-row">
      <div className="risk-label">
        <span>{label}</span>
        <strong>{value}%</strong>
      </div>
      <div className="risk-track">
        <div className={`risk-fill ${tone}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </div>
    </div>
  );
}

function ClauseNode({
  label,
  title,
  x,
  y,
  tone,
  active,
}: {
  label: string;
  title: string;
  x: string;
  y: string;
  tone: string;
  active?: boolean;
}) {
  return (
    <div className={`clause-node ${tone} ${active ? "node-active" : ""}`} style={{ left: x, top: y }}>
      <span>{label}</span>
      <strong>{title}</strong>
    </div>
  );
}

export default function Home({ onUpload }: HomeProps) {
  const { documentData, tasks, toggleTaskStatus, askCopilot, purgeCurrentSession } = useDocument();
  const [purgeConfirm, setPurgeConfirm] = useState<{
    ok: boolean;
    message: string;
    signature?: string;
    failedStores?: string[];
    retryable?: boolean;
  } | null>(null);

  const [activeClause, setActiveClause] = useState("CLAUSE 12");
  const [chatQuestion, setChatQuestion] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [copilotResponse, setCopilotResponse] = useState<{
    answer: string;
    citations: any[];
    connectedClauses: string[];
    evidenceAssessment?: any;
    claims?: any[];
  } | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [spokenBoundary, setSpokenBoundary] = useState<{ start: number; length: number } | null>(null);
  const [ledgerTab, setLedgerTab] = useState<"mandatory" | "contingent">("mandatory");
  const [overviewTab, setOverviewTab] = useState<"summary" | "security" | "twin" | "graph">("summary");
  const [showForensicModal, setShowForensicModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [noticeDays, setNoticeDays] = useState(30);
  const [exitMode, setExitMode] = useState<"early" | "term" | "mutual">("early");
  const [explicitWaiver, setExplicitWaiver] = useState(false);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<any | null>(null);
  const simReqIdRef = useRef(0);

  // Single source of truth: delegate scenario calculations to backend Digital Twin API (LL-003)
  useEffect(() => {
    if (overviewTab !== "twin" || !documentData.sessionId) return;

    const controller = new AbortController();
    const requestId = ++simReqIdRef.current;

    const timer = setTimeout(async () => {
      setSimLoading(true);
      setSimError(null);
      try {
        const res = await simulateScenario(
          documentData.sessionId,
          { noticeDaysProvided: noticeDays, exitMode, explicitWaiver },
          controller.signal
        );
        if (requestId === simReqIdRef.current && res?.success) {
          setSimResult(res.simulation);
        }
      } catch (err: any) {
        if (err?.code === "ERR_CANCELED" || err?.name === "CanceledError") return;
        if (requestId === simReqIdRef.current) {
          setSimError(
            err?.response?.data?.error || "Unable to compute scenario from backend simulation engine."
          );
          setSimResult(null);
        }
      } finally {
        if (requestId === simReqIdRef.current) {
          setSimLoading(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [overviewTab, documentData.sessionId, noticeDays, exitMode, explicitWaiver]);

  // Calculate totals from financial ledger
  const statedTotal = useMemo(() => {
    const list = documentData.financialLedger?.fixedCommitments || [];
    let sum = 0;
    list.forEach((item) => {
      const match = String(item?.amount ?? "").replace(/[^0-9]/g, "");
      if (match) sum += parseInt(match, 10);
    });
    return sum > 0 ? `₹${sum.toLocaleString("en-IN")}` : "₹0";
  }, [documentData]);

  const contingentTotal = useMemo(() => {
    const list = documentData.financialLedger?.contingentLiabilities || [];
    let sum = 0;
    list.forEach((item) => {
      const match = String(item?.amount ?? "").replace(/[^0-9]/g, "");
      if (match) sum += parseInt(match, 10);
    });
    return sum > 0 ? `₹${sum.toLocaleString("en-IN")}` : "₹0";
  }, [documentData]);

  // Attention queue: high & medium risk clauses
  const highRiskClauses = useMemo(() => {
    const all = documentData.clauses || [];
    const high = all.filter((c) => c.risk === "HIGH" || c.risk === "CRITICAL");
    if (high.length > 0) return high.slice(0, 4);
    return all.slice(0, 3);
  }, [documentData]);

  const defaultGreeting = useMemo(
    () =>
      `Ask a grounded question about your ${documentData.summary?.documentType || "contract"}. I’ll cite the exact clause and page, then map connected obligations.`,
    [documentData]
  );

  const sendQuestion = async () => {
    if (!chatQuestion.trim() || chatLoading) return;
    const q = chatQuestion;
    setChatQuestion("");
    setChatLoading(true);

    try {
      const res = await askCopilot(q);
      setCopilotResponse(res);
    } catch (err) {
      console.error(err);
      setCopilotResponse({
        answer: "Unable to retrieve copilot answer at this moment. Please try again.",
        citations: [],
        connectedClauses: [],
      });
    } finally {
      setChatLoading(false);
    }
  };

  const toggleVoicePlayback = () => {
    if (isPlaying) {
      stopSpeaking();
      setIsPlaying(false);
      setSpokenBoundary(null);
      return;
    }

    const textToSpeak = copilotResponse?.answer || defaultGreeting;
    setIsPlaying(true);

    speakSanitizedText(textToSpeak, {
      onStart: () => setIsPlaying(true),
      onEnd: () => {
        setIsPlaying(false);
        setSpokenBoundary(null);
      },
      onError: () => {
        setIsPlaying(false);
        setSpokenBoundary(null);
      },
      onBoundary: (charIndex, textLength) => {
        setSpokenBoundary({ start: charIndex, length: textLength });
      },
    });
  };

  const exportLedgerCSV = () => {
    const fixed = documentData.financialLedger?.fixedCommitments || [];
    const contingent = documentData.financialLedger?.contingentLiabilities || [];

    let csv = "Type,Item,Frequency,Amount,Clause Reference,Trigger / Details\n";
    fixed.forEach((f) => {
      csv += `"Stated Commitment","${f.item}","${f.frequency}","${f.amount}","${f.clauseRef}","Standard commitment"\n`;
    });
    contingent.forEach((c) => {
      csv += `"Contingent Penalty","${c.item}","Contingent","${c.amount}","${c.clauseRef}","${c.trigger || ""}"\n`;
    });

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `LegalLens_Ledger_${documentData.sessionId}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const nextTask = tasks.find((t) => t.status !== "COMPLETED") || tasks[0];
  const hasDoc = Boolean(documentData.sessionId);

  return (
    <div className="dashboard-content">
      {!hasDoc ? (
        <section
          className="panel animate-in"
          style={{
            maxWidth: "740px",
            margin: "48px auto 0",
            padding: "56px 40px",
            textAlign: "center",
            borderColor: "rgba(229, 138, 43, 0.25)",
          }}
        >
          <div
            style={{
              width: "56px",
              height: "56px",
              margin: "0 auto 20px",
              borderRadius: "14px",
              display: "grid",
              placeItems: "center",
              background: "var(--lime-soft)",
              border: "1px solid rgba(229,138,43,.32)",
              color: "var(--lime)",
            }}
          >
            <ShieldCheck size={26} />
          </div>
          <div className="eyebrow" style={{ justifyContent: "center" }}>
            <span className="eyebrow-line" /> LEGALLENS 2.0 WORKSPACE
          </div>
          <h1 style={{ fontSize: "clamp(28px, 3vw, 38px)", marginTop: "6px" }}>
            Analyze a document in seconds<span className="lime-dot">.</span>
          </h1>
          <p style={{ maxWidth: "500px", margin: "14px auto 28px", fontSize: "15px", lineHeight: 1.6, color: "#9ba296" }}>
            Upload a contract, lease, NDA, or official PDF/image to extract verified evidence, detect conflicting clauses, simulate penalties, and inspect forensic integrity.
          </p>
          <button className="lime-button" style={{ padding: "13px 24px", fontSize: "14.5px" }} onClick={onUpload}>
            <Plus size={18} /> Upload your first document
          </button>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "18px", marginTop: "32px", fontSize: "12.5px", color: "#8c9487", fontFamily: '"DM Mono", monospace' }}>
            <span><Check size={13} style={{ color: "var(--success)", verticalAlign: "-2px", marginRight: "5px" }} />PII redaction before AI</span>
            <span><Check size={13} style={{ color: "var(--success)", verticalAlign: "-2px", marginRight: "5px" }} />24-hour TTL expiry</span>
            <span><Check size={13} style={{ color: "var(--success)", verticalAlign: "-2px", marginRight: "5px" }} />Zero-disk RAM processing</span>
          </div>
        </section>
      ) : (
        <>
      <section className="hero-row animate-in">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> CONTRACT OVERVIEW
          </div>
          <h1>
            Good morning{(() => {
              try {
                const name = JSON.parse(localStorage.getItem("legallens_user") || "{}").name;
                return name && name !== "User" ? `, ${name.split(" ")[0]}` : "";
              } catch {
                return "";
              }
            })()}<span className="lime-dot">.</span>
          </h1>
          <p className="hero-subtitle">
            {documentData.summary?.executiveSummary || (
              <>
                Your agreement has been translated into{" "}
                <strong>decision-ready intelligence.</strong>
              </>
            )}
          </p>
        </div>
        <div className="hero-actions">
          <button
            className="ghost-button"
            onClick={() => {
              navigator.clipboard?.writeText(window.location.href);
              setCopiedLink(true);
              setTimeout(() => setCopiedLink(false), 2200);
            }}
          >
            {copiedLink ? <Check size={15} /> : <ArrowUpRight size={15} />}
            {copiedLink ? "Link copied" : "Share report"}
          </button>
          <button className="lime-button" onClick={onUpload}>
            <Plus size={17} /> Analyze document
          </button>
        </div>
      </section>

      <section className="document-banner animate-in delay-1">
        <div className="document-icon">
          <FileCheck2 size={21} />
        </div>
        <div className="document-info">
          <div className="document-name">
            {documentData.documentName}{" "}
            <span className="status-badge">
              <i /> Analyzed
            </span>
          </div>
          <div className="document-meta">
            <span>{documentData.summary?.documentType || "Contract"}</span>
            <span>·</span>
            <span>{documentData.summary?.clauseCount || 24} clauses mapped</span>
          </div>
        </div>
      </section>

      {/* Clean Progressive-Disclosure Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Overview sections"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "8px",
          marginBottom: "20px",
          paddingBottom: "14px",
          borderBottom: "1px solid var(--line)",
        }}
      >
        {[
          { id: "summary", label: "Summary" },
          {
            id: "security",
            label: "Security & Forensics",
            badge: documentData.securityReport?.promptInjection?.status && documentData.securityReport.promptInjection.status !== "CLEAN" ? "!" : undefined,
          },
          {
            id: "twin",
            label: "Twin & Simulator",
            badge: documentData.digitalTwin?.stats?.conflictCount ? String(documentData.digitalTwin.stats.conflictCount) : undefined,
          },
          { id: "graph", label: "Graph & Radar" },
        ].map((tab) => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={overviewTab === tab.id}
            className={overviewTab === tab.id ? "lime-button" : "ghost-button"}
            style={{ padding: "8px 15px", fontSize: "13px", borderRadius: "8px" }}
            onClick={() => setOverviewTab(tab.id as "summary" | "security" | "twin" | "graph")}
          >
            {tab.label}
            {tab.badge && (
              <span
                style={{
                  marginLeft: "4px",
                  padding: "1px 6px",
                  borderRadius: "99px",
                  fontSize: "11px",
                  fontFamily: '"DM Mono", monospace',
                  background: overviewTab === tab.id ? "rgba(12,13,12,0.22)" : "var(--coral-soft)",
                  color: overviewTab === tab.id ? "var(--ink)" : "#ff9c92",
                }}
              >
                {tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Document Authenticity & Forensic Audit Card */}
      {overviewTab === "security" && documentData.authenticityAudit && (
        <section className="authenticity-section animate-in delay-1">
          <div className="authenticity-header">
            <div className="authenticity-title-wrap">
              <div className={`authenticity-icon-box ${documentData.authenticityAudit.score < 40 ? "high-risk" : ""}`}>
                {documentData.authenticityAudit.score >= 70 ? (
                  <ShieldCheck size={24} />
                ) : (
                  <ShieldAlert size={24} />
                )}
              </div>
              <div className="authenticity-title-meta">
                <span>Statutory & Forensic Verification</span>
                <h3>
                  {documentData.authenticityAudit.verdict === "VERIFIED_VALID" && "High Statutory Authenticity"}
                  {documentData.authenticityAudit.verdict === "MODERATE_AUTHENTICITY_VERIFIED" && "Authenticity Verified · WhatsApp/Scan Artifact"}
                  {documentData.authenticityAudit.verdict === "CAUTION_INCOMPLETE" && "Caution: Execution or Statutory Stamp Incomplete"}
                  {documentData.authenticityAudit.verdict === "HIGH_RISK_TAMPERED" && "High Risk: Tampering Alert or Critical Date Anomaly"}
                </h3>
                <small>
                  {documentData.authenticityAudit.sourceType === "COMPRESSED_SCAN_OR_MESSAGING_APP" && "Mobile scan compression profile · Zero-disk ELA verified"}
                  {documentData.authenticityAudit.sourceType === "DIGITAL_PDF" && "Native digital PDF vector stream · Intact font dictionaries"}
                  {documentData.authenticityAudit.sourceType === "DIRECT_IMAGE" && "Direct optical scan · Pixel delta integrity verified"}
                </small>
              </div>
            </div>

            <div className="authenticity-actions-wrap">
              <div className={`verdict-pill ${
                documentData.authenticityAudit.score >= 90 ? "verified" :
                documentData.authenticityAudit.score >= 70 ? "moderate" :
                documentData.authenticityAudit.score >= 40 ? "caution" : "tampered"
              }`}>
                <i /> {documentData.authenticityAudit.verdict.replace(/_/g, " ")}
              </div>
              <div className={`authenticity-score-badge ${documentData.authenticityAudit.score < 40 ? "high-risk" : ""}`}>
                <strong>{documentData.authenticityAudit.score}</strong>
                <span>/ 100</span>
              </div>
              <button
                className="ghost-button"
                onClick={() => setShowForensicModal(true)}
                style={{ height: "40px" }}
              >
                <Fingerprint size={16} /> View Forensic Audit
              </button>
            </div>
          </div>

          <div className="authenticity-badges-grid">
            {(documentData.authenticityAudit.badges || []).map((b, idx) => (
              <div key={idx} className={`badge-card ${b.status.toLowerCase()}`}>
                <div className="badge-card-top">
                  <span className="badge-label">{b.label}</span>
                  <span className={`badge-status-chip ${b.status.toLowerCase()}`}>{b.status}</span>
                </div>
                <div className="badge-details">{b.details}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Cybersecurity & Privacy Shield Card */}
      {overviewTab === "security" && documentData.securityReport && (
        <section
          className="panel animate-in delay-1"
          style={{
            marginBottom: "16px",
            borderColor: "rgba(143, 191, 114, 0.28)",
            background: "linear-gradient(135deg, rgba(143, 191, 114, 0.05), var(--panel) 60%)",
          }}
        >
          <div className="panel-heading" style={{ alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
            <div>
              <span className="section-kicker">Zero-trust AI security shield</span>
              <h2>Cryptographic integrity & privacy report</h2>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <button
                className="ghost-button"
                style={{ padding: "8px 13px", fontSize: "12.5px" }}
                onClick={() => {
                  const blob = new Blob([JSON.stringify(documentData.securityReport?.integrityReceipt, null, 2)], {
                    type: "application/json",
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `LegalLens_Integrity_Receipt_${documentData.sessionId}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                <Download size={14} /> Signed receipt
              </button>
              <button
                className="delete-button"
                style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "8px 13px", fontSize: "12.5px" }}
                onClick={async () => {
                  const res = await purgeCurrentSession();
                  if (res.success && res.receipt?.signature) {
                    setPurgeConfirm({
                      ok: true,
                      message: "Session permanently purged from RAM & cache.",
                      signature: res.receipt.signature.slice(0, 12),
                    });
                    setTimeout(() => setPurgeConfirm(null), 6000);
                  } else {
                    setPurgeConfirm({
                      ok: false,
                      message: res.error || "Purge incomplete — session retained so you can retry.",
                      failedStores: res.failedStores || [],
                      retryable: Boolean(res.retryable),
                    });
                  }
                }}
              >
                <Trash2 size={14} /> Purge session
              </button>
            </div>
          </div>

          <div className="authenticity-badges-grid" style={{ marginTop: "16px" }}>
            <div className="badge-card pass">
              <div className="badge-card-top">
                <span className="badge-label">SHA-256 Fingerprint</span>
                <span className="badge-status-chip pass">{documentData.securityReport.detectedType}</span>
              </div>
              <div className="badge-details" style={{ fontFamily: '"DM Mono", monospace', wordBreak: "break-all" }}>
                {documentData.securityReport.sha256 ? `${documentData.securityReport.sha256.slice(0, 22)}…` : "N/A"}
              </div>
            </div>

            <div className={`badge-card ${documentData.securityReport.promptInjection.status === "CLEAN" ? "pass" : documentData.securityReport.promptInjection.status === "SANITIZED" ? "warn" : "fail"}`}>
              <div className="badge-card-top">
                <span className="badge-label">Prompt-Injection Guard</span>
                <span className={`badge-status-chip ${documentData.securityReport.promptInjection.status === "CLEAN" ? "pass" : documentData.securityReport.promptInjection.status === "SANITIZED" ? "warn" : "fail"}`}>
                  {documentData.securityReport.promptInjection.status}
                </span>
              </div>
              <div className="badge-details">
                {documentData.securityReport.promptInjection.findings.length > 0
                  ? documentData.securityReport.promptInjection.findings[0]
                  : "No hidden Unicode or override directives detected."}
              </div>
            </div>

            <div className={`badge-card ${documentData.securityReport.piiShield.totalFound > 0 ? "warn" : "pass"}`}>
              <div className="badge-card-top">
                <span className="badge-label">PII Redaction Shield</span>
                <span className={`badge-status-chip ${documentData.securityReport.piiShield.redactionApplied ? "pass" : "warn"}`}>
                  {documentData.securityReport.piiShield.redactionApplied ? "MASKED" : `${documentData.securityReport.piiShield.totalFound} FOUND`}
                </span>
              </div>
              <div className="badge-details">
                {documentData.securityReport.piiShield.totalFound > 0
                  ? `${documentData.securityReport.piiShield.totalFound} sensitive item(s) detected before LLM scan.`
                  : "No Aadhaar, PAN, phone, email, or IFSC patterns found."}
              </div>
            </div>

            <div className="badge-card pass">
              <div className="badge-card-top">
                <span className="badge-label">Signed Audit Seal</span>
                <span className="badge-status-chip pass">HMAC-SHA256</span>
              </div>
              <div className="badge-details" style={{ fontFamily: '"DM Mono", monospace' }}>
                {documentData.securityReport.integrityReceipt?.signature
                  ? `${documentData.securityReport.integrityReceipt.signature.slice(0, 18)}…`
                  : "Signed"}
              </div>
            </div>
          </div>

          {documentData.evidenceSummary && (
            <div
              style={{
                marginTop: "12px",
                padding: "11px 14px",
                borderRadius: "8px",
                border: "1px solid var(--line)",
                background: "rgba(255,255,255,.02)",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                fontSize: "12.5px",
                color: "#c5cbbf",
              }}
            >
              <span>
                <strong style={{ color: "var(--cream)" }}>Evidence Proof ({documentData.evidenceSummary.overallConfidence}):</strong>{" "}
                {documentData.evidenceSummary.verifiedExact} exact · {documentData.evidenceSummary.verifiedPartial} partial ·{" "}
                {documentData.evidenceSummary.imageExtracted} image · {documentData.evidenceSummary.unverified} unverified
              </span>
              <span style={{ fontFamily: '"DM Mono", monospace', fontSize: "11.5px", color: documentData.evidenceSummary.pageBoundariesVerified ? "#a9e088" : "#fca858" }}>
                {documentData.evidenceSummary.pageBoundariesVerified ? "Verified page boundaries" : "Estimated page numbers"}
              </span>
            </div>
          )}
        </section>
      )}

      {purgeConfirm && (
        <div
          className="panel"
          style={{
            marginBottom: "16px",
            padding: "14px 18px",
            borderColor: purgeConfirm.ok ? "rgba(143,191,114,0.35)" : "rgba(224,100,90,0.4)",
            background: purgeConfirm.ok ? "var(--success-soft)" : "var(--coral-soft)",
            color: purgeConfirm.ok ? "#b8ea9a" : "#ff9c92",
            fontSize: "13.5px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            {purgeConfirm.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            <span>
              {purgeConfirm.message}
              {purgeConfirm.signature && <> Receipt sig: <code>{purgeConfirm.signature}…</code></>}
              {purgeConfirm.failedStores && purgeConfirm.failedStores.length > 0 && (
                <> Incomplete stores: <code>{purgeConfirm.failedStores.join(", ")}</code></>
              )}
            </span>
          </div>
          {!purgeConfirm.ok && purgeConfirm.retryable && (
            <button
              className="secondary-button"
              style={{ padding: "5px 10px", fontSize: "12px" }}
              onClick={async () => {
                const retry = await purgeCurrentSession();
                if (retry.success && retry.receipt?.signature) {
                  setPurgeConfirm({
                    ok: true,
                    message: "Session permanently purged on retry.",
                    signature: retry.receipt.signature.slice(0, 12),
                  });
                } else {
                  setPurgeConfirm({
                    ok: false,
                    message: retry.error || "Retry incomplete.",
                    failedStores: retry.failedStores || [],
                    retryable: Boolean(retry.retryable),
                  });
                }
              }}
            >
              Retry purge
            </button>
          )}
        </div>
      )}

      {overviewTab === "summary" && (
        <section className="metrics-grid animate-in delay-2">
        <AnimatedMetric
          label="Overall exposure"
          value={(documentData.riskScorecard?.overallScore ?? 0).toString()}
          detail={documentData.riskScorecard?.verdict || "No document analyzed"}
          tone="coral"
          trend="up"
          delay={120}
        />
        <AnimatedMetric
          label="Fairness index"
          value={(documentData.summary?.fairnessScore ?? 0).toString()}
          detail={documentData.summary?.bias || "Upload a document to analyze"}
          tone="lime"
          trend="down"
          delay={180}
        />
        <AnimatedMetric
          label="Financial exposure"
          value={contingentTotal}
          detail={`${contingentTotal} contingent · ${statedTotal} stated`}
          tone="white"
          delay={240}
        />
        <article className="metric-card deadline-card" style={{ animationDelay: "300ms" }}>
          <div className="metric-topline">
            <span>Next obligation</span>
            <span className="deadline-chip">
              {nextTask ? (nextTask.status === "COMPLETED" ? "DONE" : "SCHEDULED") : "NONE"}
            </span>
          </div>
          <div className="deadline-date">
            {nextTask?.date ? nextTask.date.slice(0, 6) : "—"}
          </div>
          <div className="metric-detail">
            <Clock3 size={14} />
            <span>{nextTask?.title || "No pending deadlines"}</span>
          </div>
        </article>
      </section>
      )}

      {overviewTab === "summary" && (
      <section className="main-grid animate-in delay-3">
        <div className="panel risk-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">01 · Risk scorecard</span>
              <h2>Where you carry the weight</h2>
            </div>
          </div>
          <div className="risk-summary">
            <div className="risk-gauge">
              <svg viewBox="0 0 120 70" aria-hidden="true">
                <path className="gauge-bg" d="M15 60 A45 45 0 0 1 105 60" />
                <path
                  className="gauge-fill"
                  d="M15 60 A45 45 0 0 1 105 60"
                  style={{
                    strokeDashoffset: `${
                      141 - 141 * ((documentData.riskScorecard?.overallScore ?? 0) / 100)
                    }`,
                  }}
                />
              </svg>
              <strong>{documentData.riskScorecard?.overallScore ?? 0}</strong>
              <span>/ 100</span>
            </div>
            <div className="risk-verdict">
              <span className="risk-pill">
                {documentData.riskScorecard?.verdict || "Pending upload"}
              </span>
              <p>
                {documentData.riskScorecard?.headline ||
                  "Upload a document to view key findings and risk factors."}
              </p>
            </div>
          </div>
          <div className="risk-bars">
            <RiskBar
              label="Termination"
              value={documentData.riskScorecard?.breakdown?.termination ?? 0}
              tone="coral-fill"
            />
            <RiskBar
              label="Financial"
              value={documentData.riskScorecard?.breakdown?.financial ?? 0}
              tone="coral-fill"
            />
            <RiskBar
              label="Liability"
              value={documentData.riskScorecard?.breakdown?.liability ?? 0}
              tone="amber-fill"
            />
            <RiskBar
              label="Deposit"
              value={documentData.riskScorecard?.breakdown?.deposit ?? 0}
              tone="lime-fill"
            />
          </div>
          <div className="risk-footnote">
            <Info size={14} /> Score is calculated from explicit penalties, unilateral rights, and notice constraints.
          </div>
        </div>

        <div className="panel obligations-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">02 · Obligation grid</span>
              <h2>Who owes what</h2>
            </div>
            <button className="text-link">
              Bilateral matrix <ChevronRight size={14} />
            </button>
          </div>
          <div className="obligation-head">
            <span>YOUR SIDE</span>
            <span>COUNTERPARTY</span>
          </div>

          {(documentData.obligations?.user || []).slice(0, 3).map((u, idx) => {
            const cp = documentData.obligations?.counterparty?.[idx];
            return (
              <div className="obligation-row" key={idx}>
                <div>
                  <span className={`obligation-icon ${u.tone === "coral" ? "coral-bg" : u.tone === "amber" ? "amber-bg" : "lime-bg"}`}>
                    <CircleAlert size={15} />
                  </span>
                  <div>
                    <strong>{u.action}</strong>
                    <small>{u.clauseRef} · {u.detail}</small>
                  </div>
                </div>
                <div>
                  {cp ? (
                    <>
                      {cp.isWarning ? (
                        <CircleAlert size={15} className="warn-icon" />
                      ) : (
                        <Check size={15} className="check-icon" />
                      )}
                      <span>{cp.action}</span>
                    </>
                  ) : (
                    <>
                      <Check size={15} className="check-icon" />
                      <span>Maintain premises</span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
          <button className="expand-button" onClick={() => { window.history.pushState({}, "", "/clause-intelligence"); window.dispatchEvent(new PopStateEvent("popstate")); }}>
            View all obligations in Clause Intelligence <ArrowUpRight size={14} />
          </button>
        </div>
      </section>
      )}

      {overviewTab === "graph" && (
      <section className="lower-grid animate-in delay-4">
        <div className="panel graph-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">03 · Clause relationship map</span>
              <h2>Nothing exists in isolation</h2>
            </div>
            <button className="text-link" onClick={() => { window.history.pushState({}, "", "/clause-graph"); window.dispatchEvent(new PopStateEvent("popstate")); }}>
              Open graph <ArrowUpRight size={14} />
            </button>
          </div>
          <div className="graph-shell">
            <div className="graph-toolbar">
              <span className="graph-dot" /> Live relationship map ({documentData.dag?.nodes?.length || 6} nodes)
            </div>
            <div className="graph-canvas">
              <svg className="graph-lines" viewBox="0 0 660 270" preserveAspectRatio="none" aria-hidden="true">
                <path d="M150 86 C220 86, 250 122, 300 122" />
                <path d="M365 125 C430 125, 440 73, 505 73" />
                <path d="M365 140 C430 140, 443 200, 505 200" />
                <path className="dashed" d="M170 95 C270 215, 397 230, 505 205" />
              </svg>
              {(documentData.dag?.nodes || []).slice(0, 4).map((node, i) => {
                const defaultCoords = [
                  { x: "5%", y: "18%" },
                  { x: "36%", y: "36%" },
                  { x: "66%", y: "12%" },
                  { x: "66%", y: "56%" },
                ];
                const coord = defaultCoords[i] || { x: `${10 + (i % 2) * 45}%`, y: `${20 + Math.floor(i / 2) * 35}%` };
                return (
                  <ClauseNode
                    key={node.id}
                    label={node.label || node.id}
                    title={node.title}
                    x={coord.x}
                    y={coord.y}
                    tone={node.tone || "neutral"}
                    active={node.id.includes("12") || i === 1}
                  />
                );
              })}
              <span className="graph-legend">
                <i className="legend-solid" /> Direct trigger <i className="legend-dashed" /> Implied dependency
              </span>
            </div>
          </div>
        </div>

        <div className="panel clause-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">04 · Attention queue</span>
              <h2>Clauses worth a closer look</h2>
            </div>
            <span className="queue-count">{highRiskClauses.length}</span>
          </div>
          <div className="clause-list">
            {highRiskClauses.map((clause) => (
              <button
                key={clause.id}
                className={`clause-item ${activeClause === clause.id ? "selected" : ""}`}
                onClick={() => setActiveClause(clause.id)}
              >
                <div className={`clause-severity ${clause.risk === "HIGH" || clause.risk === "CRITICAL" ? "coral" : clause.risk === "MEDIUM" ? "amber" : "lime"}`} />
                <div className="clause-item-copy">
                  <span>
                    {clause.id} · p. {clause.page} · {clause.risk} RISK
                  </span>
                  <strong>{clause.title}</strong>
                  <small className={clause.risk === "HIGH" ? "coral" : "amber"}>
                    {clause.connectedClauses?.length ? `${clause.connectedClauses.length} connected` : "Action required"}
                  </small>
                </div>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
          <button className="expand-button" onClick={() => { window.history.pushState({}, "", "/clause-intelligence"); window.dispatchEvent(new PopStateEvent("popstate")); }}>
            View all {documentData.clauses?.length || 24} clauses <ArrowUpRight size={14} />
          </button>
        </div>
      </section>
      )}

      {overviewTab === "twin" && (
      <section className="bottom-grid animate-in delay-5">
        <div className="panel ledger-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">05 · Financial ledger</span>
              <h2>What this contract can cost</h2>
            </div>
            <button className="download-button" onClick={exportLedgerCSV}>
              Export CSV <ArrowUpRight size={14} />
            </button>
          </div>
          <div className="ledger-tabs">
            <button
              className={ledgerTab === "mandatory" ? "active" : ""}
              onClick={() => setLedgerTab("mandatory")}
            >
              Stated commitments <span>{documentData.financialLedger?.fixedCommitments?.length || "02"}</span>
            </button>
            <button
              className={ledgerTab === "contingent" ? "active" : ""}
              onClick={() => setLedgerTab("contingent")}
            >
              Contingent penalties <span>{documentData.financialLedger?.contingentLiabilities?.length || "01"}</span>
            </button>
          </div>

          {ledgerTab === "mandatory" ? (
            <div className="ledger-table">
              <div className="ledger-line ledger-head">
                <span>ITEM</span>
                <span>FREQUENCY</span>
                <span>AMOUNT</span>
              </div>
              {(documentData.financialLedger?.fixedCommitments || []).map((item, idx) => (
                <div className="ledger-line" key={idx}>
                  <span>
                    <strong>{item.item}</strong>
                    <small>{item.clauseRef}</small>
                  </span>
                  <span>{item.frequency}</span>
                  <strong>{item.amount}</strong>
                </div>
              ))}
            </div>
          ) : (
            <div className="contingent-empty">
              <div className="empty-spark">
                <Sparkles size={18} />
              </div>
              <strong>{contingentTotal} possible exposure</strong>
              <span>
                {(documentData.financialLedger?.contingentLiabilities || [])
                  .map((c) => `${c.item} (${c.clauseRef}) — ${c.trigger}`)
                  .join(" · ")}
              </span>
            </div>
          )}
        </div>

        <div className="panel timeline-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">06 · Deadline radar</span>
              <h2>Don’t miss the moment</h2>
            </div>
            <button className="text-link" onClick={() => { window.history.pushState({}, "", "/reminders"); window.dispatchEvent(new PopStateEvent("popstate")); }}>
              Manage radar <ArrowUpRight size={14} />
            </button>
          </div>
          {tasks.slice(0, 2).map((t) => {
            const isDone = t.status === "COMPLETED";
            return (
              <div className={`timeline-item ${isDone ? "muted-timeline" : ""}`} key={t.id}>
                <div className={`timeline-marker ${isDone ? "" : "active"}`} />
                <div className="timeline-copy">
                  <span>{t.date} · {t.time}</span>
                  <strong style={{ textDecoration: isDone ? "line-through" : "none" }}>{t.title}</strong>
                  <small>{t.clause} · {t.impact}</small>
                </div>
                <button
                  className={`task-toggle ${isDone ? "done" : ""}`}
                  onClick={() => toggleTaskStatus(t.id)}
                  title={isDone ? "Mark Pending" : "Mark Done"}
                >
                  {isDone ? <Check size={15} /> : <span />}
                </button>
              </div>
            );
          })}
        </div>
      </section>
      )}

      {/* Contract Digital Twin & Conflict Detection Panel */}
      {overviewTab === "twin" && documentData.digitalTwin && (
        <section className="panel animate-in delay-4" style={{ marginBottom: "16px" }}>
          <div className="panel-heading" style={{ alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
            <div>
              <span className="section-kicker">Contract digital twin · conflict engine</span>
              <h2>Executable rules & contradictions</h2>
            </div>
            <span
              className={`badge-status-chip ${documentData.digitalTwin.stats.conflictCount > 0 ? "fail" : "pass"}`}
            >
              {documentData.digitalTwin.stats.conflictCount} conflict{documentData.digitalTwin.stats.conflictCount === 1 ? "" : "s"}
            </span>
          </div>

          <div className="authenticity-badges-grid" style={{ marginTop: "14px" }}>
            <div className="badge-card pass">
              <div className="badge-card-top">
                <span className="badge-label">Executable Rules</span>
              </div>
              <div className="badge-details" style={{ fontSize: "18px", fontWeight: 600, color: "var(--cream)" }}>
                {documentData.digitalTwin.stats.totalRules}
              </div>
            </div>
            <div className="badge-card pass">
              <div className="badge-card-top">
                <span className="badge-label">Notice Windows</span>
              </div>
              <div className="badge-details" style={{ fontSize: "18px", fontWeight: 600, color: "var(--cream)" }}>
                {documentData.digitalTwin.stats.noticeWindowCount}
              </div>
            </div>
            <div className="badge-card pass">
              <div className="badge-card-top">
                <span className="badge-label">Monetary Terms</span>
              </div>
              <div className="badge-details" style={{ fontSize: "18px", fontWeight: 600, color: "var(--cream)" }}>
                {documentData.digitalTwin.stats.monetaryTermsCount}
              </div>
            </div>
            <div className={`badge-card ${documentData.digitalTwin.stats.conflictCount > 0 ? "fail" : "pass"}`}>
              <div className="badge-card-top">
                <span className="badge-label">Contradictions</span>
              </div>
              <div
                className="badge-details"
                style={{
                  fontSize: "18px",
                  fontWeight: 600,
                  color: documentData.digitalTwin.stats.conflictCount > 0 ? "#ff9c92" : "#a9e088",
                }}
              >
                {documentData.digitalTwin.stats.conflictCount}
              </div>
            </div>
          </div>

          {documentData.digitalTwin.conflicts.length > 0 ? (
            <div style={{ display: "grid", gap: "10px", marginTop: "14px" }}>
              {documentData.digitalTwin.conflicts.map((conflict) => (
                <div
                  key={conflict.id}
                  style={{
                    padding: "14px 16px",
                    borderRadius: "8px",
                    border: "1px solid rgba(224,100,90,.35)",
                    background: "rgba(224,100,90,.06)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                    <strong style={{ fontSize: "13.5px", color: "#ff9c92" }}>
                      {conflict.clauseA.id} ({conflict.clauseA.value}) ↔ CONTRADICTS ↔ {conflict.clauseB.id} ({conflict.clauseB.value})
                    </strong>
                    <span className="badge-status-chip fail">{conflict.delta}</span>
                  </div>
                  <p style={{ marginTop: "6px", fontSize: "13px", lineHeight: 1.5, color: "#dce2d5" }}>
                    {conflict.finding}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ marginTop: "12px", fontSize: "13px", color: "#9ba296" }}>
              No contradictory notice periods, penalty amounts, or deposit refund timelines detected across extracted rules.
            </p>
          )}
        </section>
      )}

      {overviewTab === "twin" && documentData.sessionId && (
        <section className="panel animate-in delay-5" style={{ marginBottom: "16px" }}>
          <div className="panel-heading" style={{ alignItems: "center", flexWrap: "wrap" }}>
            <div>
              <span className="section-kicker">
                06B · What-if exit simulator (Backend Digital Twin Engine)
              </span>
              <h2>Test your exit cost before acting</h2>
              <p style={{ fontSize: "12.5px", color: "#9ba296", marginTop: "4px" }}>
                Calculated server-side from extracted contractual rules. Missing or conflicting rules are surfaced explicitly.
              </p>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {[
                { key: "early", label: "Early exit" },
                { key: "term", label: "End of term" },
                { key: "mutual", label: "Mutual waiver" },
              ].map((opt) => (
                <button
                  key={opt.key}
                  className={exitMode === opt.key ? "lime-button" : "ghost-button"}
                  style={{ padding: "7px 12px", fontSize: "12.5px" }}
                  onClick={() => setExitMode(opt.key as "early" | "term" | "mutual")}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(0, 1.2fr) minmax(0, 0.8fr)",
              gap: "24px",
              alignItems: "center",
              marginTop: "20px",
              paddingTop: "18px",
              borderTop: "1px solid var(--line)",
            }}
          >
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "10px", fontSize: "13.5px" }}>
                <span style={{ color: "#b7bcb2" }}>Written notice given</span>
                <strong style={{ color: "var(--lime)", fontFamily: '"DM Mono", monospace' }}>{noticeDays} days</strong>
              </div>
              <input
                type="range"
                min={0}
                max={90}
                step={5}
                value={noticeDays}
                onChange={(e) => setNoticeDays(Number(e.target.value))}
                style={{ width: "100%", accentColor: "var(--lime)", cursor: "pointer" }}
                aria-label="Written notice days"
              />
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: "6px", color: "#7f867b", fontSize: "11.5px", fontFamily: '"DM Mono", monospace' }}>
                <span>0d</span>
                <span>30d</span>
                <span>60d</span>
                <span>90d</span>
              </div>
              {exitMode === "mutual" && (
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    marginTop: "14px",
                    fontSize: "12.5px",
                    color: "#c5cbbf",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={explicitWaiver}
                    onChange={(e) => setExplicitWaiver(e.target.checked)}
                    style={{ width: "15px", height: "15px", accentColor: "var(--lime)" }}
                  />
                  <span>Assume counterparty signed an explicit written penalty waiver</span>
                </label>
              )}
            </div>

            <div
              style={{
                padding: "16px 20px",
                borderRadius: "10px",
                border: `1px solid ${
                  simError || simResult?.ambiguous
                    ? "rgba(255,209,102,.38)"
                    : simResult?.calculable && (simResult?.estimatedPenalty ?? 0) > 0
                    ? "rgba(224,100,90,.35)"
                    : simResult?.calculable
                    ? "rgba(143,191,114,.32)"
                    : "var(--line)"
                }`,
                background:
                  simError || simResult?.ambiguous
                    ? "rgba(255,209,102,.08)"
                    : simResult?.calculable && (simResult?.estimatedPenalty ?? 0) > 0
                    ? "var(--coral-soft)"
                    : simResult?.calculable
                    ? "var(--success-soft)"
                    : "rgba(255,255,255,.02)",
              }}
            >
              {simLoading ? (
                <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#b7bcb2", fontSize: "13px" }}>
                  <Loader2 size={15} className="animate-spin" />
                  <span>Calculating from Digital Twin rules...</span>
                </div>
              ) : simError ? (
                <div style={{ color: "#ffd166", fontSize: "13px" }}>
                  <strong>Simulation unavailable</strong>
                  <p style={{ marginTop: "4px", color: "#dce2d5" }}>{simError}</p>
                </div>
              ) : !simResult ? (
                <p style={{ color: "#9ba296", fontSize: "13px" }}>Adjust controls to evaluate scenario.</p>
              ) : !simResult.calculable ? (
                <>
                  <span style={{ display: "block", font: '500 11px "DM Mono", monospace', textTransform: "uppercase", letterSpacing: ".08em", color: "#ffd166" }}>
                    {simResult.ambiguous ? "Ambiguous / conflicting rules" : "Insufficient contractual evidence"}
                  </span>
                  <strong style={{ display: "block", marginTop: "6px", font: '600 20px/1.2 "Space Grotesk", sans-serif', color: "#f5e3aa" }}>
                    No definitive amount
                  </strong>
                  <p style={{ marginTop: "6px", fontSize: "13px", lineHeight: 1.5, color: "#dce2d5" }}>
                    {simResult.reason || "Cannot calculate reliably from the extracted contract clauses."}
                  </p>
                  {Array.isArray(simResult.requiredInformation) && simResult.requiredInformation.length > 0 && (
                    <ul style={{ margin: "8px 0 0 16px", padding: 0, fontSize: "12px", color: "#b7bcb2" }}>
                      {simResult.requiredInformation.map((info: string, idx: number) => (
                        <li key={idx}>{info}</li>
                      ))}
                    </ul>
                  )}
                  {Array.isArray(simResult.conditionalAlternatives) && simResult.conditionalAlternatives.length > 0 && (
                    <div style={{ marginTop: "10px", paddingTop: "8px", borderTop: "1px solid var(--line)", fontSize: "12px", color: "#dce2d5" }}>
                      <strong style={{ color: "#ffd166" }}>Conditional alternatives (hypothetical):</strong>
                      {simResult.conditionalAlternatives.map((alt: any, idx: number) => (
                        <div key={idx} style={{ marginTop: "4px" }}>
                          • {alt.label}:{" "}
                          {typeof alt.estimatedPenalty === "number"
                            ? `₹${alt.estimatedPenalty.toLocaleString("en-IN")}`
                            : "Not calculable"}
                          {alt.formula ? ` (${alt.formula})` : ""}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <span style={{ display: "block", font: '500 11px "DM Mono", monospace', textTransform: "uppercase", letterSpacing: ".08em", color: (simResult.estimatedPenalty ?? 0) > 0 ? "#ff9c92" : "#a9e088" }}>
                    {simResult.hypotheticalAssumption ? "Hypothetical scenario" : "Rule-grounded estimate"}
                  </span>
                  <strong style={{ display: "block", marginTop: "6px", font: '600 32px/1.1 "Space Grotesk", sans-serif', color: (simResult.estimatedPenalty ?? 0) > 0 ? "#ff9c92" : "#a9e088" }}>
                    {simResult.currency === "INR" || !simResult.currency ? "₹" : `${simResult.currency} `}
                    {Number(simResult.estimatedPenalty ?? 0).toLocaleString("en-IN")}
                  </strong>
                  <p style={{ marginTop: "6px", fontSize: "13px", lineHeight: 1.5, color: "#dce2d5" }}>
                    {simResult.basis || simResult.formula}
                  </p>
                  {simResult.formula && (
                    <div style={{ marginTop: "6px", font: '500 11.5px "DM Mono", monospace', color: "#b7bcb2" }}>
                      Formula: {simResult.formula}
                    </div>
                  )}
                  {Array.isArray(simResult.sources) && simResult.sources.length > 0 && (
                    <div style={{ marginTop: "6px", font: '500 11.5px "DM Mono", monospace', color: "#9ba296" }}>
                      Sources:{" "}
                      {simResult.sources
                        .map((s: any) =>
                          typeof s === "string"
                            ? s
                            : `${s.clauseId}${s.page ? ` (p.${s.page})` : ""}${s.rule ? ` · ${s.rule}` : ""}`
                        )
                        .join(", ")}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </section>
      )}

      {overviewTab === "summary" && (
      <section className="copilot-panel animate-in delay-6">
        <div className="copilot-intro">
          <div className="copilot-orb">
            <Sparkles size={19} />
          </div>
          <div>
            <span className="section-kicker">07 · Grounded copilot</span>
            <h2>
              Ask the contract anything<span className="lime-dot">.</span>
            </h2>
            <p>{copilotResponse ? "Grounded in your document vectors & clause DAG:" : defaultGreeting}</p>
          </div>
        </div>

        {(copilotResponse || chatLoading) && (
          <div className="copilot-answer answer-visible">
            {chatLoading ? (
              <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "12px 0" }}>
                <Loader2 size={18} className="animate-spin text-lime" />
                <span>Searching MongoDB vector index & traversing clause adjacency...</span>
              </div>
            ) : copilotResponse ? (
              <>
                <div className="answer-meta">
                  <span className="answer-badge">
                    <Sparkles size={12} /> Grounded answer
                  </span>
                  <span>
                    {copilotResponse.citations?.length || 0} citations · {copilotResponse.connectedClauses?.length || 0} graph hops
                  </span>
                </div>
                <FormattedCopilotAnswer
                  answer={copilotResponse.answer}
                  citations={copilotResponse.citations}
                  evidenceAssessment={copilotResponse.evidenceAssessment}
                  claims={copilotResponse.claims}
                  onSelectClause={(clauseId) => {
                    const matching = (documentData.clauses || []).find(
                      (c) => c.clauseId === clauseId || c.id === clauseId || c.id === clauseId.replace("_", " ")
                    );
                    if (matching) {
                      setActiveClause(matching.id);
                      const elem = document.querySelector(".clause-panel");
                      if (elem) elem.scrollIntoView({ behavior: "smooth" });
                    }
                  }}
                />
                <div className="citation-row">
                  {copilotResponse.citations?.map((c: any, i: number) => (
                    <span key={i}>
                      [{c.clauseId?.replace("_", " ")} · P. {c.page}]
                    </span>
                  ))}
                  <button onClick={toggleVoicePlayback}>
                    {isPlaying ? <Square size={13} fill="currentColor" /> : <Volume2 size={14} />}
                    {isPlaying ? "Stop audio" : "Hear answer"}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        )}

        <div className="copilot-input">
          <input
            value={chatQuestion}
            onChange={(e) => setChatQuestion(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && sendQuestion()}
            placeholder="e.g. Can the deposit be withheld for repainting or nail holes?"
            aria-label="Ask LegalLens"
            disabled={chatLoading}
          />
          <button
            className="voice-button"
            onClick={() => {
              if ("webkitSpeechRecognition" in window || "SpeechRecognition" in window) {
                const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
                const recognition = new SpeechRecognition();
                recognition.onresult = (event: any) => {
                  setChatQuestion(event.results[0][0].transcript);
                };
                recognition.start();
              } else {
                alert("Speech recognition is supported in Chrome/Edge browsers.");
              }
            }}
            aria-label="Use voice input"
          >
            <Mic size={17} />
          </button>
          <button className="send-button" onClick={sendQuestion} aria-label="Send question" disabled={chatLoading}>
            {chatLoading ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          </button>
        </div>

        <div className="suggestion-row">
          <button onClick={() => { setChatQuestion("What happens if I leave before the lease ends without 60 days notice?"); }}>
            Early exit scenario <ChevronRight size={13} />
          </button>
          <button onClick={() => { setChatQuestion("Which clauses are landlord-biased or carry penalties?"); }}>
            Bias & penalties check <ChevronRight size={13} />
          </button>
          <button onClick={() => { setChatQuestion("When do I get my deposit back and what deductions are allowed?"); }}>
            Deposit timeline & deductions <ChevronRight size={13} />
          </button>
        </div>
      </section>
      )}

      {/* Forensic Audit Deep Inspection Modal */}
      {showForensicModal && documentData.authenticityAudit && (
        <div className="forensic-modal-backdrop" onClick={() => setShowForensicModal(false)}>
          <div className="forensic-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="forensic-modal-header">
              <div>
                <span className="section-kicker">Multi-Layer Forensic Audit</span>
                <h2 style={{ fontSize: "22px", margin: "4px 0 0", color: "var(--cream)" }}>Document Authenticity Verification Report</h2>
                <p style={{ margin: "4px 0 0", color: "#8a9686", fontSize: "11px" }}>
                  Session ID: <code style={{ color: "var(--lime)" }}>{documentData.sessionId}</code> · Zero-Disk In-Memory Analysis
                </p>
              </div>
              <button className="forensic-modal-close" onClick={() => setShowForensicModal(false)} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            <div className="forensic-layers-container">
              {/* Layer 1: Forensic Computer Vision (ELA) */}
              <div className="forensic-layer-block">
                <div className="layer-block-header">
                  <div className="layer-title-wrap">
                    <span className="layer-num-badge">LAYER 1</span>
                    <strong style={{ fontSize: "14px", color: "var(--cream)" }}>Computer Vision & Error Level Analysis (ELA)</strong>
                  </div>
                  <span className={`badge-status-chip ${documentData.authenticityAudit.auditReport?.forensics?.elaPassed ? "pass" : "fail"}`}>
                    {documentData.authenticityAudit.auditReport?.forensics?.elaPassed ? "PASS" : "FAIL"}
                  </span>
                </div>
                <div className="layer-stats-grid">
                  <div className="layer-stat-cell">
                    <span>Recompression Error (Avg)</span>
                    <strong>{documentData.authenticityAudit.auditReport?.forensics?.avgCompressionDelta ?? 0} Δ</strong>
                  </div>
                  <div className="layer-stat-cell">
                    <span>Max Regional Spike</span>
                    <strong>{documentData.authenticityAudit.auditReport?.forensics?.maxCompressionDiscrepancy ?? 0} Δ</strong>
                  </div>
                  <div className="layer-stat-cell">
                    <span>Tampering Alert</span>
                    <strong style={{ color: documentData.authenticityAudit.auditReport?.forensics?.tamperAlert ? "var(--coral)" : "var(--success)" }}>
                      {documentData.authenticityAudit.auditReport?.forensics?.tamperAlert ? "DETECTED" : "NEGATIVE"}
                    </strong>
                  </div>
                </div>
                <div className="layer-explanation">
                  {documentData.authenticityAudit.auditReport?.forensics?.details || "Uniform compression profile across canvas."}
                </div>
                {documentData.authenticityAudit.auditReport?.forensics?.elaHeatmapDataUrl && (
                  <div style={{ marginTop: "14px" }}>
                    <span style={{ display: "block", font: '500 11px "DM Mono", monospace', color: "#8c9487", textTransform: "uppercase", letterSpacing: ".08em", marginBottom: "8px" }}>
                      Visual ELA Tamper Heatmap (In-Memory)
                    </span>
                    <img
                      src={documentData.authenticityAudit.auditReport.forensics.elaHeatmapDataUrl}
                      alt="Error Level Analysis tamper heatmap"
                      style={{
                        width: "100%",
                        maxHeight: "280px",
                        objectFit: "contain",
                        borderRadius: "8px",
                        border: "1px solid var(--line-strong)",
                        background: "#0a0b0a",
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Layer 2: Statutory & Registry QR */}
              <div className="forensic-layer-block">
                <div className="layer-block-header">
                  <div className="layer-title-wrap">
                    <span className="layer-num-badge">LAYER 2</span>
                    <strong style={{ fontSize: "14px", color: "var(--cream)" }}>Statutory & Government Registry e-Stamp QR</strong>
                  </div>
                  <span className={`badge-status-chip ${documentData.authenticityAudit.auditReport?.statutory?.verified ? "pass" : "warn"}`}>
                    {documentData.authenticityAudit.auditReport?.statutory?.verified ? "VERIFIED" : "UNVERIFIED"}
                  </span>
                </div>
                <div className="layer-stats-grid">
                  <div className="layer-stat-cell">
                    <span>Registry Portal</span>
                    <strong>{documentData.authenticityAudit.auditReport?.statutory?.registryDomain || "Not Identified"}</strong>
                  </div>
                  <div className="layer-stat-cell">
                    <span>Certificate Number</span>
                    <strong>{documentData.authenticityAudit.auditReport?.statutory?.certificateNumber || "Absent"}</strong>
                  </div>
                  <div className="layer-stat-cell">
                    <span>Stamp Duty Paid</span>
                    <strong>{documentData.authenticityAudit.auditReport?.statutory?.stampAmountPaid || "N/A"}</strong>
                  </div>
                </div>
                <div className="layer-explanation">
                  {documentData.authenticityAudit.auditReport?.statutory?.details || "Statutory e-Stamp check completed."}
                </div>
              </div>

              {/* Layer 3: Semantic & Chronology Coherence */}
              <div className="forensic-layer-block">
                <div className="layer-block-header">
                  <div className="layer-title-wrap">
                    <span className="layer-num-badge">LAYER 3</span>
                    <strong style={{ fontSize: "14px", color: "var(--cream)" }}>Semantic & Chronological Coherence</strong>
                  </div>
                  <span className={`badge-status-chip ${documentData.authenticityAudit.auditReport?.semantics?.chronologySound ? "pass" : "fail"}`}>
                    {documentData.authenticityAudit.auditReport?.semantics?.chronologySound ? "CHRONOLOGY SOUND" : "ANOMALY"}
                  </span>
                </div>
                <div className="layer-stats-grid">
                  <div className="layer-stat-cell">
                    <span>Stamp Date</span>
                    <strong>{documentData.authenticityAudit.auditReport?.semantics?.stampDate || "Not found"}</strong>
                  </div>
                  <div className="layer-stat-cell">
                    <span>Execution Date</span>
                    <strong>{documentData.authenticityAudit.auditReport?.semantics?.executionDate || "Not found"}</strong>
                  </div>
                  <div className="layer-stat-cell">
                    <span>Commencement Date</span>
                    <strong>{documentData.authenticityAudit.auditReport?.semantics?.commencementDate || "Not found"}</strong>
                  </div>
                </div>
                <div className="layer-explanation">
                  {documentData.authenticityAudit.auditReport?.semantics?.details || "Chronological order and witness counts verified."}
                </div>
              </div>

              {/* Layer 4: PDF Metadata & Structural Integrity (Phase 5) */}
              {documentData.authenticityAudit.auditReport?.metadata && (
                <div className="forensic-layer-block">
                  <div className="layer-block-header">
                    <div className="layer-title-wrap">
                      <span className="layer-num-badge">LAYER 4</span>
                      <strong style={{ fontSize: "14px", color: "var(--cream)" }}>PDF Metadata & Structural Integrity</strong>
                    </div>
                    <span
                      className={`badge-status-chip ${
                        documentData.authenticityAudit.auditReport.metadata.editorFlagged ||
                        documentData.authenticityAudit.auditReport.metadata.duplicateInAccount
                          ? "warn"
                          : "pass"
                      }`}
                    >
                      {documentData.authenticityAudit.auditReport.metadata.editorFlagged
                        ? "REVIEW METADATA"
                        : documentData.authenticityAudit.auditReport.metadata.hasDigitalSignature
                        ? "SIG MARKER"
                        : "CLEAN"}
                    </span>
                  </div>
                  <div className="layer-stats-grid">
                    <div className="layer-stat-cell">
                      <span>Producer / Editor</span>
                      <strong>{documentData.authenticityAudit.auditReport.metadata.producer || "Not specified"}</strong>
                    </div>
                    <div className="layer-stat-cell">
                      <span>Incremental Saves</span>
                      <strong>{documentData.authenticityAudit.auditReport.metadata.incrementalUpdates}</strong>
                    </div>
                    <div className="layer-stat-cell">
                      <span>Digital Signature</span>
                      <strong>{documentData.authenticityAudit.auditReport.metadata.hasDigitalSignature ? "Marker found" : "None"}</strong>
                    </div>
                  </div>
                  <div className="layer-explanation">
                    {(documentData.authenticityAudit.auditReport.metadata.findings || []).join(" · ")}
                    <div style={{ marginTop: "6px", fontSize: "12px", color: "#9ba296" }}>
                      {documentData.authenticityAudit.auditReport.metadata.honestNotice}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Discrepancies / Observations */}
            {((documentData.authenticityAudit.discrepancies?.length || 0) > 0 || (documentData.authenticityAudit.flaggedIssues?.length || 0) > 0) && (
              <div className="forensic-issues-card">
                <h4>
                  <AlertTriangle size={15} /> Forensic Discrepancies & Observations
                </h4>
                <ul className="forensic-issues-list">
                  {(documentData.authenticityAudit.discrepancies || []).map((d, i) => (
                    <li key={`disc-${i}`}>{d}</li>
                  ))}
                  {(documentData.authenticityAudit.flaggedIssues || []).map((f, i) => (
                    <li key={`flag-${i}`}>{f}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="forensic-privacy-note">
              <CheckCircle2 size={16} />
              <span>
                <strong>Zero-Disk RAM Security Guarantee:</strong> All ELA compression calculations, 2D barcode decoding, and semantic parsing executed strictly within volatile RAM buffers. No document bytes were written to storage.
              </span>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
