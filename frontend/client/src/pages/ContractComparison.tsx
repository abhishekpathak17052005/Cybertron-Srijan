import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Download, GitCompareArrows, Loader2, Search } from "lucide-react";
import { compareDocumentSessions, listDocumentSessions } from "../services/api";

type SessionOption = { sessionId: string; documentName: string; documentType: string; purgeIncomplete?: boolean };

type ContractComparisonProps = {
  initialA?: string;
  initialB?: string;
};

export default function ContractComparison({ initialA = "", initialB = "" }: ContractComparisonProps) {
  const [sessions, setSessions] = useState<SessionOption[]>([]);
  const [sessionIdA, setSessionIdA] = useState(initialA);
  const [sessionIdB, setSessionIdB] = useState(initialB);
  const [userParty, setUserParty] = useState<"neutral" | "tenant" | "landlord" | "counterparty">("neutral");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<any | null>(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  useEffect(() => {
    listDocumentSessions()
      .then((res) => {
        const list = (res?.sessions || []).filter((s: SessionOption) => !s.purgeIncomplete);
        setSessions(list);
        if (!sessionIdA && list[0]) setSessionIdA(list[0].sessionId);
        if (!sessionIdB && list[1]) setSessionIdB(list[1].sessionId);
      })
      .catch(() => {});
  }, []);

  const runCompare = async () => {
    if (!sessionIdA || !sessionIdB) return;
    setLoading(true);
    setError(null);
    try {
      const res = await compareDocumentSessions({ sessionIdA, sessionIdB, userParty });
      if (res?.success) setResult(res.comparison);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to compare selected document sessions.");
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  const filteredDiffs = useMemo(() => {
    const diffs = result?.clauseDiffs || [];
    const q = search.trim().toLowerCase();
    return diffs.filter((d: any) => {
      const matchesStatus = statusFilter === "ALL" || d.status === statusFilter;
      const matchesSearch =
        !q ||
        String(d.title || "").toLowerCase().includes(q) ||
        String(d.clauseId || "").toLowerCase().includes(q) ||
        String(d.beforeText || "").toLowerCase().includes(q) ||
        String(d.afterText || "").toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [result, statusFilter, search]);

  const downloadReport = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `LegalLens_Comparison_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page-content page-enter">
      <div className="ai-page-header" style={{ marginBottom: "20px", display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> VERSION INTELLIGENCE</div>
          <h1>Contract comparison</h1>
          <p>Compare two authorized document sessions side by side, including renumbered clauses and parameter shifts.</p>
        </div>
        {result && (
          <button className="secondary-button" onClick={downloadReport}>
            <Download size={14} /> Export JSON report
          </button>
        )}
      </div>

      <section className="panel" style={{ marginBottom: "16px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px", alignItems: "end" }}>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Baseline (v1)
            <select value={sessionIdA} onChange={(e) => setSessionIdA(e.target.value)} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              <option value="">Select baseline...</option>
              {sessions.map((s) => <option key={s.sessionId} value={s.sessionId}>{s.documentName}</option>)}
            </select>
          </label>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Revised (v2)
            <select value={sessionIdB} onChange={(e) => setSessionIdB(e.target.value)} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              <option value="">Select revised...</option>
              {sessions.map((s) => <option key={s.sessionId} value={s.sessionId}>{s.documentName}</option>)}
            </select>
          </label>
          <label style={{ fontSize: "12px", color: "#9ba296" }}>
            Your party role
            <select value={userParty} onChange={(e) => setUserParty(e.target.value as any)} style={{ width: "100%", marginTop: "6px", padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8" }}>
              <option value="neutral">Neutral (context required)</option>
              <option value="tenant">Tenant / Client / Paying party</option>
              <option value="landlord">Landlord / Counterparty</option>
            </select>
          </label>
          <button className="lime-button" onClick={runCompare} disabled={loading || !sessionIdA || !sessionIdB || sessionIdA === sessionIdB}>
            {loading ? <><Loader2 size={14} className="animate-spin" /> Comparing...</> : <><GitCompareArrows size={14} /> Compare versions</>}
          </button>
        </div>
        {error && (
          <div style={{ marginTop: "12px", color: "#ff9c92", fontSize: "13px", display: "flex", gap: "8px", alignItems: "center" }}>
            <AlertTriangle size={15} /> {error}
          </div>
        )}
      </section>

      {result && (
        <>
          <section className="panel" style={{ marginBottom: "16px" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "20px", fontSize: "13px", marginBottom: "12px" }}>
              <span><strong>Added:</strong> {result.summary.addedCount}</span>
              <span><strong>Removed:</strong> {result.summary.removedCount}</span>
              <span><strong>Modified:</strong> {result.summary.modifiedCount}</span>
              <span><strong>Unchanged:</strong> {result.summary.unchangedCount}</span>
              <span style={{ color: "var(--lime)", fontFamily: '"DM Mono", monospace' }}>{result.verdict.replace(/_/g, " ")}</span>
            </div>
            {Array.isArray(result.parameterDeltas) && result.parameterDeltas.length > 0 && (
              <div style={{ display: "grid", gap: "8px", marginTop: "10px" }}>
                {result.parameterDeltas.map((pd: any, i: number) => (
                  <div key={i} style={{ padding: "10px 14px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.02)", fontSize: "13px" }}>
                    <strong>{pd.parameter}:</strong> {pd.before} → {pd.after} (<code>{pd.delta}</code>) · <span style={{ color: pd.impact === "UNFAVORABLE" ? "#ff9c92" : pd.impact === "FAVORABLE" ? "#a9e088" : "#f5d78a" }}>{pd.impact}</span>
                    {pd.inferredImpact && <div style={{ fontSize: "12px", color: "#9ba296", marginTop: "3px" }}>{pd.inferredImpact}</div>}
                  </div>
                ))}
              </div>
            )}
            <p style={{ marginTop: "10px", fontSize: "12px", color: "#9ba296" }}>{result.disclaimer}</p>
          </section>

          <section className="panel">
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "14px" }}>
              <div style={{ position: "relative", flex: "1 1 240px" }}>
                <Search size={14} style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "#7f867b" }} />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search clause diffs..." style={{ width: "100%", padding: "8px 12px 8px 34px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }} />
              </div>
              {["ALL", "MODIFIED", "ADDED", "REMOVED", "UNCHANGED"].map((st) => (
                <button key={st} className={statusFilter === st ? "lime-button" : "ghost-button"} style={{ padding: "6px 11px", fontSize: "12px" }} onClick={() => setStatusFilter(st)}>
                  {st}
                </button>
              ))}
            </div>

            <div style={{ display: "grid", gap: "12px" }}>
              {filteredDiffs.map((d: any, idx: number) => (
                <div key={idx} style={{ padding: "14px", borderRadius: "10px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.02)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
                    <strong style={{ fontSize: "14px" }}>{d.title || d.clauseId}</strong>
                    <span style={{ fontFamily: '"DM Mono", monospace', fontSize: "11px", color: d.status === "ADDED" ? "#a9e088" : d.status === "REMOVED" ? "#ff9c92" : d.status === "MODIFIED" ? "#f5d78a" : "#9ba296" }}>
                      {d.status}{d.renumbered ? ` · RENUMBERED (${d.beforeClauseId} → ${d.afterClauseId})` : ""}
                    </span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "10px", fontSize: "12.5px" }}>
                    <div style={{ padding: "10px", borderRadius: "8px", background: "rgba(224,100,90,0.06)", border: "1px solid rgba(224,100,90,0.18)" }}>
                      <span style={{ display: "block", fontSize: "10.5px", color: "#9ba296", marginBottom: "4px" }}>Baseline {d.pageBefore ? `(p.${d.pageBefore})` : ""} · {d.evidenceBefore || "N/A"}</span>
                      <p style={{ margin: 0, color: "#dce2d5", lineHeight: 1.5 }}>{d.beforeText || "— Not present in baseline —"}</p>
                    </div>
                    <div style={{ padding: "10px", borderRadius: "8px", background: "rgba(143,191,114,0.06)", border: "1px solid rgba(143,191,114,0.18)" }}>
                      <span style={{ display: "block", fontSize: "10.5px", color: "#9ba296", marginBottom: "4px" }}>Revised {d.pageAfter ? `(p.${d.pageAfter})` : ""} · {d.evidenceAfter || "N/A"}</span>
                      <p style={{ margin: 0, color: "#dce2d5", lineHeight: 1.5 }}>{d.afterText || "— Removed in revised version —"}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
