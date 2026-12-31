import { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Scale, ShieldAlert } from "lucide-react";
import { useDocument } from "../contexts/DocumentContext";
import { evaluateDocumentCompliance } from "../services/api";

const STATUS_COLORS: Record<string, string> = {
  CLAUSE_DETECTED: "#a9e088",
  REVIEW_REQUIRED: "#f5d78a",
  CHECK_SATISFIED: "#a9e088",
  POTENTIAL_ISSUE: "#f5d78a",
  MISSING_PROVISION: "#ff9c92",
  NOT_APPLICABLE: "#9ba296",
  INSUFFICIENT_EVIDENCE: "#f5d78a",
  JURISDICTION_UNSUPPORTED: "#f5d78a",
};

export default function Compliance({ onUpload }: { onUpload: () => void }) {
  const { documentData } = useDocument();
  const [jurisdiction, setJurisdiction] = useState("IN");
  const [region, setRegion] = useState("");
  const [docTypeOverride, setDocTypeOverride] = useState(documentData.documentType || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<any | null>((documentData as any).complianceReport || null);

  const runCheck = async () => {
    if (!documentData.sessionId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await evaluateDocumentCompliance({
        sessionId: documentData.sessionId,
        documentType: docTypeOverride || documentData.documentType,
        jurisdiction,
        region,
      });
      if (res?.success) setReport(res.compliance);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to evaluate compliance.");
    } finally {
      setLoading(false);
    }
  };

  if (!documentData.sessionId) {
    return (
      <div className="page-content page-enter">
        <div className="panel" style={{ padding: "48px 32px", textAlign: "center", maxWidth: "620px", margin: "40px auto" }}>
          <Scale size={28} style={{ margin: "0 auto 12px", color: "var(--lime)" }} />
          <h2>No document loaded</h2>
          <p style={{ color: "#9ba296", margin: "8px 0 18px" }}>Upload a contract first to run jurisdiction-aware compliance checks.</p>
          <button className="lime-button" onClick={onUpload}>Upload document</button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-content page-enter">
      <div className="ai-page-header" style={{ marginBottom: "20px" }}>
        <div className="eyebrow"><span className="eyebrow-line" /> STATUTORY CHECKLISTS</div>
        <h1>Compliance intelligence</h1>
        <p>Checklist matching for <strong>{documentData.documentName}</strong>. Identifies clause presence and potential gaps — not legal certification.</p>
      </div>

      <section className="panel" style={{ marginBottom: "16px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", alignItems: "end" }}>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Jurisdiction
            <select value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              <option value="IN">India (IN) — Supported</option>
              <option value="US">United States (US) — Unsupported</option>
              <option value="UK">United Kingdom (UK) — Unsupported</option>
              <option value="EU">European Union (EU) — Unsupported</option>
            </select>
          </label>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            State / Region (optional)
            <input value={region} onChange={(e) => setRegion(e.target.value)} placeholder="e.g. Maharashtra" style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8" }} />
          </label>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Document type
            <input value={docTypeOverride} onChange={(e) => setDocTypeOverride(e.target.value)} placeholder="Rental Agreement" style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8" }} />
          </label>
          <button className="lime-button" onClick={runCheck} disabled={loading}>
            {loading ? <><Loader2 size={14} className="animate-spin" /> Evaluating...</> : <><Scale size={14} /> Run checklist</>}
          </button>
        </div>
        {error && <div style={{ marginTop: "12px", color: "#ff9c92", fontSize: "13px" }}>{error}</div>}
      </section>

      {report && (
        <section className="panel">
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
            <span style={{ fontFamily: '"DM Mono", monospace', fontSize: "12px", color: STATUS_COLORS[report.complianceStatus] || "#dce2d5" }}>
              STATUS: {report.complianceStatus || (report.applicable ? "EVALUATED" : "NOT_APPLICABLE")} · {report.jurisdiction}
            </span>
            {report.summary && (
              <span style={{ fontSize: "12.5px", color: "#b7bcb2" }}>
                {report.summary.passed} satisfied · {report.summary.warnings} potential issues · {report.summary.missing} missing
              </span>
            )}
          </div>

          {!report.applicable ? (
            <div style={{ padding: "16px", borderRadius: "8px", border: "1px solid rgba(255,209,102,0.3)", background: "rgba(255,209,102,0.07)", color: "#f5d78a", fontSize: "13px", display: "flex", gap: "10px", alignItems: "center" }}>
              <ShieldAlert size={16} />
              <span>{report.disclaimer}</span>
            </div>
          ) : (
            <div style={{ display: "grid", gap: "10px" }}>
              {(report.checks || []).map((c: any) => {
                const statusKey = c.complianceStatus || (c.status === "CLAUSE_DETECTED" ? "CLAUSE_DETECTED" : c.status === "MISSING" ? "MISSING_PROVISION" : "REVIEW_REQUIRED");
                const color = STATUS_COLORS[statusKey] || "#dce2d5";
                return (
                  <div key={c.id} style={{ padding: "14px", borderRadius: "10px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.02)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", marginBottom: "6px" }}>
                      <strong style={{ fontSize: "14px", display: "inline-flex", alignItems: "center", gap: "7px" }}>
                        {statusKey === "CLAUSE_DETECTED" ? <CheckCircle2 size={15} color={color} /> : <AlertTriangle size={15} color={color} />}
                        {c.title}
                      </strong>
                      <span style={{ fontFamily: '"DM Mono", monospace', fontSize: "11px", color }}>{statusKey}</span>
                    </div>
                    <p style={{ margin: "0 0 6px", fontSize: "13px", color: "#dce2d5", lineHeight: 1.5 }}>{c.finding}</p>
                    <div style={{ fontSize: "11.5px", color: "#9ba296", fontFamily: '"DM Mono", monospace' }}>
                      Source: {c.source}{c.matchedClauseId ? ` · Matched: ${c.matchedClauseId}` : ""}{c.requiresLegalReview ? " · Professional legal review recommended" : ""}
                    </div>
                  </div>
                );
              })}
              <p style={{ marginTop: "8px", fontSize: "12px", color: "#9ba296" }}>{report.disclaimer}</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
