import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Clock3, Loader2, Network, Plus, Search, Send, Trash2 } from "lucide-react";
import {
  createCollection,
  deleteCollectionApi,
  fetchCollectionGraph,
  listCollections,
  listDocumentSessions,
  queryCollection,
} from "../services/api";

export default function KnowledgeGraph() {
  const [sessions, setSessions] = useState<any[]>([]);
  const [collections, setCollections] = useState<any[]>([]);
  const [activeCollectionId, setActiveCollectionId] = useState("");
  const [newName, setNewName] = useState("");
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);
  const [graphData, setGraphData] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [relationFilter, setRelationFilter] = useState("ALL");
  const [conflictsOnly, setConflictsOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedNode, setSelectedNode] = useState<any | null>(null);

  const [question, setQuestion] = useState("");
  const [chatAnswer, setChatAnswer] = useState<any | null>(null);
  const [chatLoading, setChatLoading] = useState(false);

  const refreshLists = async () => {
    try {
      const [sRes, cRes] = await Promise.all([listDocumentSessions(), listCollections()]);
      setSessions((sRes?.sessions || []).filter((s: any) => !s.purgeIncomplete));
      const cols = cRes?.collections || [];
      setCollections(cols);
      if (!activeCollectionId && cols[0]) setActiveCollectionId(cols[0].collectionId);
    } catch {
      // handled cleanly by empty state
    }
  };

  useEffect(() => {
    refreshLists();
  }, []);

  useEffect(() => {
    if (!activeCollectionId) {
      setGraphData(null);
      return;
    }
    setLoading(true);
    setError(null);
    fetchCollectionGraph(activeCollectionId)
      .then((res) => {
        if (res?.success) setGraphData(res.graph);
      })
      .catch((err) => {
        setError(err?.response?.data?.error || "Unable to load collection knowledge graph.");
        setGraphData(null);
      })
      .finally(() => setLoading(false));
  }, [activeCollectionId]);

  const handleCreate = async () => {
    if (selectedSessionIds.length === 0) return;
    setError(null);
    try {
      const res = await createCollection({
        name: newName.trim() || `Collection (${selectedSessionIds.length} docs)`,
        documents: selectedSessionIds.map((id) => ({ sessionId: id, role: "general" })),
      });
      if (res?.success && res.collection) {
        setNewName("");
        setSelectedSessionIds([]);
        await refreshLists();
        setActiveCollectionId(res.collection.collectionId);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to create collection.");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteCollectionApi(id);
      if (activeCollectionId === id) setActiveCollectionId("");
      await refreshLists();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to delete collection.");
    }
  };

  const handleAsk = async () => {
    if (!activeCollectionId || !question.trim()) return;
    setChatLoading(true);
    try {
      const res = await queryCollection(activeCollectionId, question.trim());
      setChatAnswer(res);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Collection copilot query failed.");
    } finally {
      setChatLoading(false);
    }
  };

  const filteredEdges = useMemo(() => {
    const edges = graphData?.edges || [];
    return edges.filter((e: any) => {
      if (conflictsOnly && e.relation !== "CONTRADICTS") return false;
      if (relationFilter !== "ALL" && e.relation !== relationFilter) return false;
      return true;
    });
  }, [graphData, relationFilter, conflictsOnly]);

  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (graphData?.nodes || []).filter((n: any) => {
      if (q && !String(n.label || "").toLowerCase().includes(q) && !String(n.documentName || "").toLowerCase().includes(q)) {
        return false;
      }
      if (conflictsOnly) {
        const conflictIds = new Set(filteredEdges.flatMap((e: any) => [e.source, e.target]));
        return conflictIds.has(n.id);
      }
      return true;
    });
  }, [graphData, search, conflictsOnly, filteredEdges]);

  return (
    <div className="page-content page-enter">
      <div className="ai-page-header" style={{ marginBottom: "20px" }}>
        <div className="eyebrow"><span className="eyebrow-line" /> MULTI-DOCUMENT INTELLIGENCE</div>
        <h1>Legal knowledge graph</h1>
        <p>Group related contracts into ephemeral collections to inspect cross-document relationships, conflicts, and unified obligations.</p>
      </div>

      {/* Create / Select Collection */}
      <section className="panel" style={{ marginBottom: "16px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "16px" }}>
          <div>
            <span className="section-kicker">01 · Create collection</span>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Master Lease + Amendment Pack"
              style={{ width: "100%", marginTop: "8px", padding: "8px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }}
            />
            <div style={{ display: "grid", gap: "6px", marginTop: "10px", maxHeight: "140px", overflowY: "auto" }}>
              {sessions.length === 0 ? (
                <span style={{ fontSize: "12px", color: "#9ba296" }}>Upload 1 or more documents first.</span>
              ) : (
                sessions.map((s) => (
                  <label key={s.sessionId} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: "#dce2d5", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={selectedSessionIds.includes(s.sessionId)}
                      onChange={() =>
                        setSelectedSessionIds((prev) =>
                          prev.includes(s.sessionId) ? prev.filter((x) => x !== s.sessionId) : [...prev, s.sessionId]
                        )
                      }
                      style={{ accentColor: "var(--lime)" }}
                    />
                    <span>{s.documentName}</span>
                  </label>
                ))
              )}
            </div>
            <button className="lime-button" style={{ marginTop: "10px", padding: "7px 14px", fontSize: "12.5px" }} onClick={handleCreate} disabled={selectedSessionIds.length === 0}>
              <Plus size={14} /> Create collection
            </button>
          </div>

          <div>
            <span className="section-kicker">02 · Active collections ({collections.length})</span>
            <div style={{ display: "grid", gap: "8px", marginTop: "8px" }}>
              {collections.length === 0 ? (
                <span style={{ fontSize: "12px", color: "#9ba296" }}>No collections created yet.</span>
              ) : (
                collections.map((c) => (
                  <div
                    key={c.collectionId}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: `1px solid ${activeCollectionId === c.collectionId ? "rgba(229,138,43,0.5)" : "var(--line)"}`,
                      background: "rgba(255,255,255,0.02)",
                      cursor: "pointer",
                    }}
                    onClick={() => setActiveCollectionId(c.collectionId)}
                  >
                    <div>
                      <strong style={{ fontSize: "13px", display: "block" }}>{c.name}</strong>
                      <span style={{ fontSize: "11px", color: "#9ba296" }}>{c.documentCount} document(s)</span>
                    </div>
                    <button
                      className="ghost-button"
                      style={{ padding: "4px 8px" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(c.collectionId);
                      }}
                      aria-label={`Delete ${c.name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
        {error && (
          <div style={{ marginTop: "10px", color: "#ff9c92", fontSize: "13px", display: "flex", gap: "6px", alignItems: "center" }}>
            <AlertTriangle size={14} /> {error}
          </div>
        )}
      </section>

      {loading && (
        <div className="panel" style={{ padding: "24px", display: "flex", gap: "10px", alignItems: "center", color: "#b7bcb2" }}>
          <Loader2 size={16} className="animate-spin" /> Building cross-document legal knowledge graph...
        </div>
      )}

      {graphData && !loading && (
        <>
          {/* Graph Filters & Explorer */}
          <section className="panel" style={{ marginBottom: "16px" }}>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center", marginBottom: "14px" }}>
              <div style={{ position: "relative", flex: "1 1 220px" }}>
                <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "#7f867b" }} />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search nodes or documents..." style={{ width: "100%", padding: "7px 10px 7px 30px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "12.5px" }} />
              </div>
              {["ALL", "CONTRADICTS", "DEPENDS_ON", "AMENDS", "SUPERSEDES", "DEFINES"].map((rel) => (
                <button key={rel} className={relationFilter === rel ? "lime-button" : "ghost-button"} style={{ padding: "5px 10px", fontSize: "11.5px" }} onClick={() => setRelationFilter(rel)}>
                  {rel}
                </button>
              ))}
              <button className={conflictsOnly ? "secondary-button" : "ghost-button"} style={{ padding: "5px 10px", fontSize: "11.5px" }} onClick={() => setConflictsOnly((v) => !v)}>
                Conflicts only ({graphData.stats.conflictCount})
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.3fr) minmax(0, 0.7fr)", gap: "16px" }}>
              <div style={{ display: "grid", gap: "8px", maxHeight: "320px", overflowY: "auto" }}>
                {filteredNodes.map((n: any) => (
                  <button
                    key={n.id}
                    onClick={() => setSelectedNode(n)}
                    style={{
                      textAlign: "left",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: `1px solid ${selectedNode?.id === n.id ? "rgba(229,138,43,0.6)" : "var(--line)"}`,
                      background: "rgba(255,255,255,0.02)",
                      color: "#eef2e8",
                      cursor: "pointer",
                    }}
                  >
                    <span style={{ fontFamily: '"DM Mono", monospace', fontSize: "10px", color: "var(--lime)", display: "block" }}>{n.type}{n.documentName ? ` · ${n.documentName}` : ""}</span>
                    <strong style={{ fontSize: "13px" }}>{n.label}</strong>
                  </button>
                ))}
              </div>

              <div style={{ padding: "14px", borderRadius: "10px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.02)", fontSize: "12.5px" }}>
                <span className="section-kicker" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><Network size={13} /> Evidence inspector</span>
                {selectedNode ? (
                  <div style={{ marginTop: "10px", display: "grid", gap: "6px" }}>
                    <div><strong>Label:</strong> {selectedNode.label}</div>
                    <div><strong>Type:</strong> <code>{selectedNode.type}</code></div>
                    {selectedNode.page && <div><strong>Page:</strong> {selectedNode.page}</div>}
                    {selectedNode.evidenceStatus && <div><strong>Evidence:</strong> <code>{selectedNode.evidenceStatus}</code></div>}
                    {selectedNode.excerpt && <p style={{ margin: "4px 0 0", color: "#b7bcb2", lineHeight: 1.5 }}>{selectedNode.excerpt}</p>}
                  </div>
                ) : (
                  <p style={{ marginTop: "10px", color: "#9ba296" }}>Select a node to inspect its source evidence and provenance.</p>
                )}
              </div>
            </div>
          </section>

          {/* Cross-Document Conflicts & Timeline */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "16px", marginBottom: "16px" }}>
            <section className="panel">
              <span className="section-kicker">Cross-document conflicts ({graphData.conflicts.length})</span>
              <div style={{ display: "grid", gap: "8px", marginTop: "10px" }}>
                {graphData.conflicts.length === 0 ? (
                  <p style={{ fontSize: "12.5px", color: "#9ba296", margin: 0 }}>No cross-document notice or penalty conflicts detected.</p>
                ) : (
                  graphData.conflicts.map((c: any) => (
                    <div key={c.id} style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid rgba(224,100,90,0.35)", background: "rgba(224,100,90,0.06)", fontSize: "12.5px" }}>
                      <strong style={{ color: "#ff9c92" }}>{c.type} · {c.delta}</strong>
                      <div style={{ marginTop: "4px", color: "#dce2d5" }}>
                        {c.sourceA.documentName} ({c.sourceA.clauseId}: {c.sourceA.value}) vs {c.sourceB.documentName} ({c.sourceB.clauseId}: {c.sourceB.value})
                      </div>
                      <div style={{ marginTop: "3px", fontSize: "11.5px", color: "#f5d78a" }}>{c.precedenceNote}</div>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="panel">
              <span className="section-kicker" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><Clock3 size={13} /> Unified obligation timeline ({graphData.timeline.length})</span>
              <div style={{ display: "grid", gap: "8px", marginTop: "10px" }}>
                {graphData.timeline.length === 0 ? (
                  <p style={{ fontSize: "12.5px", color: "#9ba296", margin: 0 }}>No structured obligations extracted across this collection.</p>
                ) : (
                  graphData.timeline.map((o: any) => (
                    <div key={o.id} style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--line)", fontSize: "12.5px" }}>
                      <strong>{o.party}:</strong> {o.description}
                      <div style={{ fontSize: "11px", color: "#9ba296", marginTop: "2px", fontFamily: '"DM Mono", monospace' }}>
                        {o.documentName} · {o.clauseId} · {o.evidenceStatus}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Cross-Document Copilot */}
          <section className="panel">
            <span className="section-kicker">Cross-document evidence copilot</span>
            <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAsk()}
                placeholder="Ask across all documents in this collection (e.g. termination notice or penalty conflicts)..."
                style={{ flex: 1, padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }}
              />
              <button className="lime-button" onClick={handleAsk} disabled={chatLoading || !question.trim()}>
                {chatLoading ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Ask
              </button>
            </div>
            {chatAnswer && (
              <div style={{ marginTop: "12px", padding: "12px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.02)", whiteSpace: "pre-wrap", fontSize: "12.5px", color: "#dce2d5", lineHeight: 1.55 }}>
                {chatAnswer.answer}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
