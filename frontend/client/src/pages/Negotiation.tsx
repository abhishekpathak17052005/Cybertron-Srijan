import { useState } from "react";
import { Check, Download, Loader2, PenLine, X } from "lucide-react";
import { useDocument } from "../contexts/DocumentContext";
import { requestNegotiationDraft } from "../services/api";

export default function Negotiation({ onUpload }: { onUpload: () => void }) {
  const { documentData } = useDocument();
  const clauses = documentData.clauses || [];
  const [selectedClauseId, setSelectedClauseId] = useState(clauses[0]?.clauseId || clauses[0]?.id || "");
  const [role, setRole] = useState("tenant");
  const [customText, setCustomText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<any | null>(null);
  const [decision, setDecision] = useState<"pending" | "accepted" | "rejected">("pending");

  if (!documentData.sessionId) {
    return (
      <div className="page-content page-enter">
        <div className="panel" style={{ padding: "48px 32px", textAlign: "center", maxWidth: "620px", margin: "40px auto" }}>
          <PenLine size={28} style={{ margin: "0 auto 12px", color: "var(--lime)" }} />
          <h2>No document loaded</h2>
          <p style={{ color: "#9ba296", margin: "8px 0 18px" }}>Upload a contract to generate hypothetical negotiation drafts without modifying the original.</p>
          <button className="lime-button" onClick={onUpload}>Upload document</button>
        </div>
      </div>
    );
  }

  const generateDraft = async () => {
    const cid = selectedClauseId || clauses[0]?.clauseId || clauses[0]?.id;
    if (!cid) return;
    setLoading(true);
    setError(null);
    setDecision("pending");
    try {
      const res = await requestNegotiationDraft(documentData.sessionId, {
        clauseId: cid,
        role,
        customProposedText: customText.trim() || undefined,
      });
      if (res?.success) setDraft(res.draft);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to generate negotiation draft.");
    } finally {
      setLoading(false);
    }
  };

  const exportSummary = () => {
    if (!draft) return;
    const blob = new Blob([JSON.stringify({ hypothetical: true, decision, ...draft }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `LegalLens_Negotiation_${draft.clauseId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page-content page-enter">
      <div className="ai-page-header" style={{ marginBottom: "20px", display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> HYPOTHETICAL REDLINES</div>
          <h1>Negotiation workspace</h1>
          <p>Draft proposed alternatives and inspect trade-offs. The original uploaded contract is never modified.</p>
        </div>
        {draft && (
          <button className="secondary-button" onClick={exportSummary}>
            <Download size={14} /> Export summary
          </button>
        )}
      </div>

      <section className="panel" style={{ marginBottom: "16px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px", alignItems: "end" }}>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Target clause
            <select value={selectedClauseId} onChange={(e) => setSelectedClauseId(e.target.value)} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              {clauses.map((c) => (
                <option key={c.clauseId || c.id} value={c.clauseId || c.id}>
                  {(c.clauseId || c.id)} — {c.title} ({c.risk})
                </option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Your contractual role
            <select value={role} onChange={(e) => setRole(e.target.value)} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              <option value="tenant">Tenant</option>
              <option value="employee">Employee</option>
              <option value="client">Client</option>
              <option value="freelancer">Freelancer</option>
              <option value="vendor">Vendor</option>
              <option value="landlord">Landlord / Counterparty</option>
            </select>
          </label>
          <button className="lime-button" onClick={generateDraft} disabled={loading || clauses.length === 0}>
            {loading ? <><Loader2 size={14} className="animate-spin" /> Drafting...</> : <><PenLine size={14} /> Generate draft</>}
          </button>
        </div>
        <label style={{ display: "block", marginTop: "12px", fontSize: "12px", color: "#9ba296" }}>
          Optional custom proposed wording
          <textarea
            rows={2}
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="Leave blank to generate a suggested balanced alternative..."
            style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }}
          />
        </label>
        {error && <div style={{ marginTop: "10px", color: "#ff9c92", fontSize: "13px" }}>{error}</div>}
      </section>

      {draft && (
        <section className="panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
            <span style={{ fontFamily: '"DM Mono", monospace', fontSize: "11.5px", color: "#f5d78a" }}>
              HYPOTHETICAL DRAFT · {draft.clauseId} · {decision.toUpperCase()}
            </span>
            <div style={{ display: "flex", gap: "8px" }}>
              <button className={decision === "accepted" ? "lime-button" : "ghost-button"} style={{ padding: "6px 12px", fontSize: "12px" }} onClick={() => setDecision("accepted")}>
                <Check size={13} /> Accept draft
              </button>
              <button className={decision === "rejected" ? "secondary-button" : "ghost-button"} style={{ padding: "6px 12px", fontSize: "12px" }} onClick={() => setDecision("rejected")}>
                <X size={13} /> Reject
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "12px", marginBottom: "16px" }}>
            <div style={{ padding: "12px", borderRadius: "8px", background: "rgba(224,100,90,0.06)", border: "1px solid rgba(224,100,90,0.2)" }}>
              <span style={{ display: "block", fontSize: "11px", color: "#9ba296", marginBottom: "6px" }}>ORIGINAL (READ-ONLY)</span>
              <p style={{ margin: 0, fontSize: "13px", lineHeight: 1.55, color: "#dce2d5" }}>{draft.originalText}</p>
            </div>
            <div style={{ padding: "12px", borderRadius: "8px", background: "rgba(143,191,114,0.06)", border: "1px solid rgba(143,191,114,0.22)" }}>
              <span style={{ display: "block", fontSize: "11px", color: "#a9e088", marginBottom: "6px" }}>PROPOSED ALTERNATIVE (DRAFT)</span>
              <p style={{ margin: 0, fontSize: "13px", lineHeight: 1.55, color: "#dce2d5" }}>{draft.proposedText}</p>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px", fontSize: "13px" }}>
            <div>
              <strong>Operational concerns</strong>
              <ul style={{ margin: "6px 0 0 18px", padding: 0, color: "#b7bcb2" }}>
                {(draft.concerns || []).map((c: string, i: number) => <li key={i}>{c}</li>)}
              </ul>
            </div>
            <div>
              <strong>Negotiation talking points</strong>
              <ul style={{ margin: "6px 0 0 18px", padding: 0, color: "#b7bcb2" }}>
                {(draft.talkingPoints || []).map((t: string, i: number) => <li key={i}>{t}</li>)}
              </ul>
            </div>
            <div>
              <strong>Trade-offs</strong>
              <p style={{ margin: "6px 0 0", color: "#b7bcb2" }}><strong>For you:</strong> {draft.tradeOffs?.forYou}</p>
              <p style={{ margin: "4px 0 0", color: "#b7bcb2" }}><strong>For counterparty:</strong> {draft.tradeOffs?.forCounterparty}</p>
            </div>
          </div>

          {draft.scenarioDelta?.parameterDeltas?.length > 0 && (
            <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: "1px solid var(--line)", fontSize: "12.5px" }}>
              <strong style={{ color: "var(--lime)" }}>Digital Twin impact delta:</strong>
              {draft.scenarioDelta.parameterDeltas.map((pd: any, i: number) => (
                <div key={i} style={{ marginTop: "4px", color: "#dce2d5" }}>
                  • {pd.parameter}: {pd.before} → {pd.after} ({pd.delta})
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
