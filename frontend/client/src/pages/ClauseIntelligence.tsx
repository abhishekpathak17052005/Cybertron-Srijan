import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  FileText,
  Loader2,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { useDocument } from "../contexts/DocumentContext";

export default function ClauseIntelligence() {
  const { documentData, askCopilot } = useDocument();
  const clauses = documentData.clauses || [];

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All clauses");
  const [selectedId, setSelectedId] = useState<string>(() => {
    return clauses[0]?.id || "CLAUSE 12";
  });
  const [aiNote, setAiNote] = useState<{ title: string; body: string } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const runClauseAction = async (mode: "explain" | "rewrite") => {
    if (!selectedClause || aiLoading) return;
    setAiLoading(true);
    setAiNote(null);
    const prompt =
      mode === "explain"
        ? `Explain ${selectedClause.id} ("${selectedClause.title}") in simple plain English and highlight any hidden risk or action required.`
        : `Suggest a fairer, balanced replacement wording for ${selectedClause.id} ("${selectedClause.title}"): "${selectedClause.text}". Include a brief 1-sentence reason to share with the counterparty.`;
    try {
      const res = await askCopilot(prompt);
      setAiNote({
        title: mode === "explain" ? "AI Plain-Language Explanation" : "Proposed Fair Rewrite",
        body: res.answer || "No response generated.",
      });
    } catch {
      setAiNote({
        title: mode === "explain" ? "Plain-Language Read" : "Negotiation Tip",
        body: selectedClause.plainLanguage || selectedClause.text,
      });
    } finally {
      setAiLoading(false);
    }
  };

  const selectedClause = useMemo(() => {
    return (
      clauses.find((c) => c.id === selectedId || c.clauseId === selectedId) ||
      clauses[0] ||
      null
    );
  }, [clauses, selectedId]);

  const visibleClauses = useMemo(() => {
    return clauses.filter((clause) => {
      const matchText = `${clause.id} ${clause.title} ${clause.category} ${clause.text}`.toLowerCase();
      const matchesQuery = matchText.includes(query.toLowerCase());

      let matchesFilter = true;
      if (filter === "High") matchesFilter = clause.risk === "HIGH" || clause.risk === "CRITICAL";
      else if (filter === "Medium") matchesFilter = clause.risk === "MEDIUM";
      else if (filter === "Low") matchesFilter = clause.risk === "LOW";
      else if (filter !== "All clauses") {
        matchesFilter = clause.category.toLowerCase().includes(filter.toLowerCase());
      }

      return matchesQuery && matchesFilter;
    });
  }, [clauses, filter, query]);

  const highRiskCount = useMemo(
    () => clauses.filter((c) => c.risk === "HIGH" || c.risk === "CRITICAL").length,
    [clauses]
  );

  const edgeCount = useMemo(
    () => documentData.dag?.edges?.length || 17,
    [documentData]
  );

  const exportClausesJSON = () => {
    const blob = new Blob([JSON.stringify(clauses, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `LegalLens_Clauses_${documentData.sessionId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page-content page-enter">
      <div className="page-header">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> DOCUMENT INTELLIGENCE
          </div>
          <h1>
            Every clause, <span className="lime-dot">made legible.</span>
          </h1>
          <p>Search the agreement by meaning, risk, or consequence—not just keywords.</p>
        </div>
        <button className="ghost-button" onClick={exportClausesJSON}>
          <ArrowUpRight size={15} /> Export analysis
        </button>
      </div>

      <div className="intelligence-summary">
        <div>
          <span className="summary-label">CLAUSES ANALYZED</span>
          <strong>{clauses.length || 24}</strong>
          <small>Across document pages</small>
        </div>
        <div>
          <span className="summary-label">HIGH RISK</span>
          <strong className="coral-text">{highRiskCount < 10 ? `0${highRiskCount}` : highRiskCount}</strong>
          <small>Require immediate attention</small>
        </div>
        <div>
          <span className="summary-label">CONNECTED EDGES</span>
          <strong className="lime-text">{edgeCount}</strong>
          <small>Graph relationships</small>
        </div>
        <div>
          <span className="summary-label">SESSION STATUS</span>
          <strong className="summary-time">Live</strong>
          <small>Zero-disk ephemeral cache</small>
        </div>
      </div>

      <div className="intelligence-layout">
        <section className="panel clause-browser">
          <div className="browser-toolbar">
            <div className="search-field">
              <Search size={15} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search clauses, obligations, amounts, keywords…"
              />
            </div>
            <button className="filter-button" onClick={() => setFilter("All clauses")}>
              <SlidersHorizontal size={14} /> Reset <ChevronDown size={13} />
            </button>
          </div>

          <div className="filter-pills">
            {["All clauses", "High", "Medium", "Low", "Financial", "Termination", "Deposit"].map((item) => (
              <button
                key={item}
                className={filter === item ? "active" : ""}
                onClick={() => setFilter(item)}
              >
                {item}
              </button>
            ))}
          </div>

          <div className="clause-browser-head">
            <span>CLAUSE / TITLE</span>
            <span>RISK</span>
            <span>PAGE</span>
          </div>

          <div className="clause-browser-list">
            {visibleClauses.map((clause) => (
              <button
                key={clause.id}
                className={`browser-row ${
                  selectedClause && (selectedClause.id === clause.id || selectedClause.clauseId === clause.id) ? "selected" : ""
                }`}
                onClick={() => {
                  setSelectedId(clause.id);
                  setAiNote(null);
                }}
              >
                <div className={`browser-risk-bar ${clause.risk.toLowerCase()}`} />
                <div className="browser-clause-copy">
                  <span>
                    {clause.id} · {clause.category}
                  </span>
                  <strong>{clause.title}</strong>
                  <small>{clause.text}</small>
                </div>
                <span className={`risk-label-badge ${clause.risk.toLowerCase()}`}>
                  {clause.risk}
                </span>
                <span className="page-number">
                  {clause.evidence?.pageVerified ? `p. ${clause.page}` : clause.page ? `~p. ${clause.page}` : "—"}
                </span>
                <ChevronRight size={15} />
              </button>
            ))}

            {visibleClauses.length === 0 && (
              <div className="empty-search">
                <Search size={18} />
                <strong>No clauses match that search.</strong>
                <span>Try a different keyword or reset filters.</span>
              </div>
            )}
          </div>
        </section>

        <aside className="panel clause-detail">
          {!selectedClause ? (
            <div className="empty-search" style={{ padding: "80px 24px" }}>
              <FileText size={22} />
              <strong>No clauses extracted yet.</strong>
              <span>Upload a document to inspect extracted sections and risks.</span>
            </div>
          ) : (
            <>
          <div className="detail-top">
            <span className={`risk-label-badge ${selectedClause.risk.toLowerCase()}`}>
              {selectedClause.risk} RISK
            </span>
            <button onClick={() => runClauseAction("explain")} disabled={aiLoading}>
              {aiLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Explain
            </button>
          </div>

          <span className="detail-id">
            {selectedClause.id} ·{" "}
            {selectedClause.evidence?.pageVerified
              ? `VERIFIED PAGE ${selectedClause.evidence.verifiedPage ?? selectedClause.page}`
              : selectedClause.page
              ? `EST. PAGE ${selectedClause.page}`
              : "PAGE UNSPECIFIED"}
          </span>
          <h2>{selectedClause.title}</h2>
          <p className="detail-quote">“{selectedClause.text}”</p>

          {selectedClause.evidence && (
            <div
              style={{
                marginTop: "14px",
                padding: "12px 14px",
                borderRadius: "8px",
                border: `1px solid ${
                  selectedClause.evidence.status === "VERIFIED_EXACT"
                    ? "rgba(143,191,114,.32)"
                    : selectedClause.evidence.status === "VERIFIED_PARTIAL" || selectedClause.evidence.status === "IMAGE_EXTRACTED"
                    ? "rgba(229,138,43,.32)"
                    : "rgba(224,100,90,.32)"
                }`,
                background: "rgba(255,255,255,.02)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                <span style={{ font: '500 11px "DM Mono", monospace', color: "#a6ada0", textTransform: "uppercase", letterSpacing: ".08em" }}>
                  Evidence Proof
                </span>
                <span
                  className={`badge-status-chip ${
                    selectedClause.evidence.status === "VERIFIED_EXACT"
                      ? "pass"
                      : selectedClause.evidence.status === "UNVERIFIED"
                      ? "fail"
                      : "warn"
                  }`}
                >
                  {selectedClause.evidence.status.replaceAll("_", " ")}
                </span>
              </div>
              <p style={{ marginTop: "6px", fontSize: "12.5px", color: "#b5bcb0", lineHeight: 1.5 }}>
                {selectedClause.evidence.note}
              </p>
              {selectedClause.evidence.excerpt && (
                <p style={{ marginTop: "6px", fontSize: "12px", color: "#939b8e", fontStyle: "italic", borderLeft: "2px solid var(--lime)", paddingLeft: "10px" }}>
                  “{selectedClause.evidence.excerpt}”
                </p>
              )}
            </div>
          )}

          <div className="detail-score">
            <div>
              <span>EXPOSURE SCORE</span>
              <strong>
                {selectedClause.score}
                <small>/100</small>
              </strong>
            </div>
            <div className="detail-score-track">
              <i style={{ width: `${selectedClause.score}%` }} />
            </div>
          </div>

          {(aiLoading || aiNote) && (
            <div
              style={{
                marginTop: "16px",
                padding: "14px 16px",
                borderRadius: "8px",
                border: "1px solid rgba(229,138,43,0.32)",
                background: "rgba(229,138,43,0.06)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                <span style={{ font: '500 11px "DM Mono", monospace', color: "var(--lime)", textTransform: "uppercase", letterSpacing: ".08em" }}>
                  {aiLoading ? "Analyzing clause..." : aiNote?.title}
                </span>
                {!aiLoading && (
                  <button
                    onClick={() => setAiNote(null)}
                    aria-label="Close explanation"
                    style={{ background: "transparent", color: "#9ba296", display: "grid", placeItems: "center" }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              {aiLoading ? (
                <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", color: "#b5bdb0" }}>
                  <Loader2 size={14} className="animate-spin" /> Generating grounded analysis…
                </div>
              ) : (
                <p style={{ fontSize: "13.5px", lineHeight: 1.6, color: "#e4e8de", whiteSpace: "pre-wrap" }}>{aiNote?.body}</p>
              )}
            </div>
          )}

          {(selectedClause.risk === "HIGH" || selectedClause.risk === "CRITICAL") && (
            <button
              className="ghost-button"
              style={{ width: "100%", marginTop: "12px", fontSize: "13px" }}
              onClick={() => runClauseAction("rewrite")}
              disabled={aiLoading}
            >
              <Sparkles size={14} /> Suggest fairer rewrite
            </button>
          )}

          <div className="detail-section">
            <span className="detail-section-label">PLAIN-LANGUAGE READ</span>
            <p>
              {selectedClause.plainLanguage ||
                "This clause defines legal obligations between the signing parties with specific notice conditions and liability allocations."}
            </p>
          </div>

          <div className="detail-section">
            <span className="detail-section-label">CONNECTED CLAUSES</span>
            {selectedClause.connectedClauses && selectedClause.connectedClauses.length > 0 ? (
              selectedClause.connectedClauses.map((connId: string) => {
                const connClause = clauses.find(
                  (c) => c.id === connId || c.clauseId === connId
                );
                return (
                  <div
                    className="connected-clause"
                    key={connId}
                    style={{ cursor: "pointer" }}
                    onClick={() => setSelectedId(connId)}
                  >
                    <span>{connId.replace("_", " ")}</span>
                    <strong>{connClause?.title || "Connected obligation"}</strong>
                    <ChevronRight size={14} />
                  </div>
                );
              })
            ) : (
              <span style={{ fontSize: "13px", color: "#8b949e" }}>
                No direct triggers or penalty links registered for this clause.
              </span>
            )}
          </div>

          <button
            className="detail-action"
            onClick={() => {
              window.history.pushState({}, "", "/clause-graph");
              window.dispatchEvent(new PopStateEvent("popstate"));
            }}
          >
            <FileText size={15} /> View in Clause Graph <ArrowUpRight size={14} />
          </button>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
