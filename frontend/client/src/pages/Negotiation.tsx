import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Download, Loader2, PenLine, Printer, RotateCcw, X } from "lucide-react";
import { useDocument } from "../contexts/DocumentContext";
import { requestNegotiationDraft, requestNegotiationPlaybook } from "../services/api";

const ROLE_OPTIONS = [
  { value: "tenant", label: "Tenant" },
  { value: "landlord", label: "Landlord" },
  { value: "employee", label: "Employee" },
  { value: "employer", label: "Employer" },
  { value: "client", label: "Client" },
  { value: "freelancer", label: "Freelancer" },
  { value: "vendor", label: "Vendor" },
  { value: "service_provider", label: "Service Provider" },
];

type StrategyKey = "conservative" | "balanced" | "user_favorable";

export default function Negotiation({ onUpload }: { onUpload: () => void }) {
  const { documentData } = useDocument();
  const clauses = documentData.clauses || [];

  const [selectedClauseId, setSelectedClauseId] = useState(clauses[0]?.clauseId || clauses[0]?.id || "");
  const [role, setRole] = useState("tenant");
  const [riskTolerance, setRiskTolerance] = useState<"low" | "moderate" | "high">("moderate");
  const [objectivesText, setObjectivesText] = useState("");
  const [nonNegotiablesText, setNonNegotiablesText] = useState("");
  const [strategy, setStrategy] = useState<StrategyKey>("balanced");
  const [customText, setCustomText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<any | null>(null);
  const [acceptedDrafts, setAcceptedDrafts] = useState<any[]>([]);
  const [history, setHistory] = useState<any[][]>([]);
  const [impactStale, setImpactStale] = useState(false);
  const reqIdRef = useRef(0);

  // LL-030: Scope negotiation drafts, draft text & undo history strictly to originating sessionId
  useEffect(() => {
    reqIdRef.current += 1;
    setDraft(null);
    setAcceptedDrafts([]);
    setHistory([]);
    setCustomText("");
    setImpactStale(false);
    setError(null);
    setSelectedClauseId(documentData.clauses?.[0]?.clauseId || documentData.clauses?.[0]?.id || "");
  }, [documentData.sessionId]);

  if (!documentData.sessionId) {
    return (
      <div className="page-content page-enter">
        <div className="panel" style={{ padding: "48px 32px", textAlign: "center", maxWidth: "620px", margin: "40px auto" }}>
          <PenLine size={28} style={{ margin: "0 auto 12px", color: "var(--lime)" }} />
          <h2>No document loaded</h2>
          <p style={{ color: "#9ba296", margin: "8px 0 18px" }}>
            Upload a contract to launch the AI Contract Negotiation Copilot. Original contracts are never modified.
          </p>
          <button className="lime-button" onClick={onUpload}>Upload document</button>
        </div>
      </div>
    );
  }

  const profilePayload = () => ({
    role,
    riskTolerance,
    strategy,
    objectives: objectivesText.split(",").map((s) => s.trim()).filter(Boolean),
    nonNegotiables: nonNegotiablesText.split(",").map((s) => s.trim()).filter(Boolean),
  });

  const generateDraft = async (overrideStrategy?: StrategyKey) => {
    const cid = selectedClauseId || clauses[0]?.clauseId || clauses[0]?.id;
    if (!cid) return;
    const activeStrategy = overrideStrategy || strategy;
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await requestNegotiationDraft(documentData.sessionId, {
        clauseId: cid,
        ...profilePayload(),
        strategy: activeStrategy,
        customProposedText: customText.trim() || undefined,
        amendments: acceptedDrafts.map((d) => ({ clauseId: d.clauseId, proposedText: d.proposedText })),
      });
      if (reqId !== reqIdRef.current) return;
      if (res?.success) {
        setDraft(res.draft);
        setStrategy(activeStrategy);
        setImpactStale(false);
      }
    } catch (err: any) {
      if (reqId !== reqIdRef.current) return;
      setError(err?.response?.data?.error || "Unable to generate negotiation draft.");
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  };

  const acceptDraft = () => {
    if (!draft) return;
    const finalWording = customText.trim() || draft.alternatives?.[strategy]?.wording || draft.proposedText;
    setHistory((h) => [...h, acceptedDrafts]);
    setAcceptedDrafts((prev) => {
      const next = prev.filter((d) => d.clauseId !== draft.clauseId);
      return [...next, { ...draft, strategy, proposedText: finalWording }];
    });
  };

  const rejectDraft = () => {
    if (!draft) return;
    setHistory((h) => [...h, acceptedDrafts]);
    setAcceptedDrafts((prev) => prev.filter((d) => d.clauseId !== draft.clauseId));
    setDraft(null);
  };

  const undoLast = () => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setAcceptedDrafts(previous);
  };

  const exportPlaybook = async () => {
    try {
      const res = await requestNegotiationPlaybook(documentData.sessionId, {
        profile: profilePayload(),
        acceptedDrafts,
      });
      const data = res?.playbook || { hypothetical: true, profile: profilePayload(), amendments: acceptedDrafts };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `LegalLens_Playbook_${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to export playbook.");
    }
  };

  const activeWording =
    customText.trim() || draft?.alternatives?.[strategy]?.wording || draft?.proposedText || "";

  return (
    <div className="page-content page-enter">
      <div className="ai-page-header" style={{ marginBottom: "20px", display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> AI CONTRACT NEGOTIATION COPILOT</div>
          <h1>Negotiation workspace</h1>
          <p>All accepted edits stay in a private <strong>hypothetical draft</strong>. Your original uploaded contract is never modified.</p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button className="ghost-button" onClick={undoLast} disabled={history.length === 0}>
            <RotateCcw size={14} /> Undo
          </button>
          <button className="ghost-button" onClick={() => window.print()}>
            <Printer size={14} /> Print
          </button>
          <button className="secondary-button" onClick={exportPlaybook}>
            <Download size={14} /> Export playbook ({acceptedDrafts.length})
          </button>
        </div>
      </div>

      {/* 1. Negotiation Profile */}
      <section className="panel" style={{ marginBottom: "16px" }}>
        <span className="section-kicker">01 · Negotiation profile</span>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px", marginTop: "12px", alignItems: "end" }}>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Target clause
            <select value={selectedClauseId} onChange={(e) => { setSelectedClauseId(e.target.value); setCustomText(""); }} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              {clauses.map((c) => (
                <option key={c.clauseId || c.id} value={c.clauseId || c.id}>
                  {(c.clauseId || c.id)} — {c.title} ({c.risk})
                </option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Contractual role
            <select value={role} onChange={(e) => setRole(e.target.value)} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              {ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </label>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Risk tolerance
            <select value={riskTolerance} onChange={(e) => setRiskTolerance(e.target.value as any)} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              <option value="low">Low (protective)</option>
              <option value="moderate">Moderate (balanced)</option>
              <option value="high">High (flexible)</option>
            </select>
          </label>
          <button className="lime-button" onClick={() => generateDraft()} disabled={loading || clauses.length === 0}>
            {loading ? <><Loader2 size={14} className="animate-spin" /> Generating...</> : <><PenLine size={14} /> Generate alternatives</>}
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px", marginTop: "12px" }}>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Negotiation objectives (comma-separated)
            <input value={objectivesText} onChange={(e) => setObjectivesText(e.target.value)} placeholder="e.g. shorter notice, deposit cap" style={{ width: "100%", marginTop: "6px", padding: "8px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }} />
          </label>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Non-negotiable requirements
            <input value={nonNegotiablesText} onChange={(e) => setNonNegotiablesText(e.target.value)} placeholder="e.g. mutual termination, no forfeiture" style={{ width: "100%", marginTop: "6px", padding: "8px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }} />
          </label>
        </div>

        {error && (
          <div style={{ marginTop: "10px", color: "#ff9c92", fontSize: "13px", display: "flex", gap: "6px", alignItems: "center" }}>
            <AlertTriangle size={14} /> {error}
          </div>
        )}
      </section>

      {/* 2. Interactive Draft Panel */}
      {draft && (
        <section className="panel" style={{ marginBottom: "16px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {(["conservative", "balanced", "user_favorable"] as StrategyKey[]).map((key) => (
                <button
                  key={key}
                  className={strategy === key ? "lime-button" : "ghost-button"}
                  style={{ padding: "6px 12px", fontSize: "12px" }}
                  onClick={() => { setStrategy(key); setCustomText(""); setImpactStale(true); }}
                >
                  {draft.alternatives?.[key]?.label || key.replace(/_/g, " ")}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <button className="lime-button" style={{ padding: "6px 12px", fontSize: "12px" }} onClick={acceptDraft} disabled={impactStale || loading}>
                <Check size={13} /> Add to draft
              </button>
              {impactStale && (
                <button className="secondary-button" style={{ padding: "6px 12px", fontSize: "12px" }} onClick={() => generateDraft()} disabled={loading}>
                  Recalculate impact
                </button>
              )}
              <button className="secondary-button" style={{ padding: "6px 12px", fontSize: "12px" }} onClick={rejectDraft}>
                <X size={13} /> Reject
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "12px", marginBottom: "14px" }}>
            <div style={{ padding: "12px", borderRadius: "8px", background: "rgba(224,100,90,0.06)", border: "1px solid rgba(224,100,90,0.2)" }}>
              <span style={{ display: "block", fontSize: "11px", color: "#9ba296", marginBottom: "6px", fontFamily: '"DM Mono", monospace' }}>
                ORIGINAL (READ-ONLY · {draft.originalEvidenceStatus})
              </span>
              <p style={{ margin: 0, fontSize: "13px", lineHeight: 1.55, color: "#dce2d5" }}>{draft.originalText}</p>
            </div>
            <div style={{ padding: "12px", borderRadius: "8px", background: "rgba(143,191,114,0.06)", border: "1px solid rgba(143,191,114,0.22)" }}>
              <span style={{ display: "block", fontSize: "11px", color: "#a9e088", marginBottom: "6px", fontFamily: '"DM Mono", monospace' }}>
                PROPOSED ({strategy.toUpperCase()} · HYPOTHETICAL_DRAFT)
              </span>
              <p style={{ margin: 0, fontSize: "13px", lineHeight: 1.55, color: "#dce2d5" }}>{activeWording}</p>
            </div>
          </div>

          <label style={{ display: "block", marginBottom: "14px", fontSize: "12px", color: "#9ba296" }}>
            Customize proposed wording (optional)
            <textarea
              rows={2}
              value={customText}
              onChange={(e) => { setCustomText(e.target.value); setImpactStale(true); }}
              placeholder="Override selected strategy with your own draft wording..."
              style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }}
            />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px", fontSize: "12.5px" }}>
            <div>
              <strong>Identified concerns</strong>
              <ul style={{ margin: "6px 0 0 18px", padding: 0, color: "#b7bcb2" }}>
                {(draft.concerns || []).map((c: string, i: number) => <li key={i}>{c}</li>)}
              </ul>
            </div>
            <div>
              <strong>Trade-offs</strong>
              <p style={{ margin: "6px 0 0", color: "#b7bcb2" }}>{draft.alternatives?.[strategy]?.tradeOffs || draft.tradeOffs?.forYou}</p>
            </div>
            <div>
              <strong>Clarifying questions</strong>
              <ul style={{ margin: "6px 0 0 18px", padding: 0, color: "#b7bcb2" }}>
                {(draft.clarifyingQuestions || []).map((q: string, i: number) => <li key={i}>{q}</li>)}
              </ul>
            </div>
          </div>

          {(draft.missingCorrespondingAmendments?.length > 0 || draft.scenarioDelta?.parameterDeltas?.length > 0) && (
            <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: "1px solid var(--line)", fontSize: "12.5px" }}>
              {draft.missingCorrespondingAmendments?.length > 0 && (
                <div style={{ color: "#f5d78a", marginBottom: "6px" }}>
                  ⚠ Connected clauses to review for corresponding amendments:{" "}
                  <code>{draft.missingCorrespondingAmendments.join(", ")}</code>
                </div>
              )}
              {draft.scenarioDelta?.parameterDeltas?.map((pd: any, i: number) => (
                <div key={i} style={{ color: "#dce2d5", marginTop: "3px" }}>
                  • <strong>{pd.parameter}:</strong> {pd.before} → {pd.after} (<code>{pd.delta}</code>)
                </div>
              ))}
              <div style={{ marginTop: "4px", color: "#9ba296" }}>
                Digital Twin conflicts: {draft.scenarioDelta?.originalConflicts ?? 0} → {draft.scenarioDelta?.proposedConflicts ?? 0} ({draft.appliedAmendmentCount} draft amendment(s) evaluated)
              </div>
            </div>
          )}
        </section>
      )}

      {/* 3. Accepted Hypothetical Draft Collection */}
      {acceptedDrafts.length > 0 && (
        <section className="panel">
          <span className="section-kicker">03 · Private draft amendments ({acceptedDrafts.length})</span>
          <div style={{ display: "grid", gap: "8px", marginTop: "10px" }}>
            {acceptedDrafts.map((d) => (
              <div key={d.clauseId} style={{ padding: "10px 14px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.02)", fontSize: "13px" }}>
                <strong>{d.clauseId} — {d.title}</strong>{" "}
                <span style={{ fontFamily: '"DM Mono", monospace', fontSize: "11px", color: "#a9e088" }}>
                  ({d.strategy.toUpperCase()} · HYPOTHETICAL_DRAFT)
                </span>
                <p style={{ margin: "4px 0 0", color: "#dce2d5", fontSize: "12.5px" }}>{d.proposedText}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
