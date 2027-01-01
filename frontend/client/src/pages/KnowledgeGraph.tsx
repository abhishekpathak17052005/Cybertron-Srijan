import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Clock3, List, Loader2, Network, Plus, RotateCcw, Search, Send, Trash2, ZoomIn, ZoomOut } from "lucide-react";
import {
  createCollection,
  deleteCollectionApi,
  fetchCollectionGraph,
  listCollections,
  listDocumentSessions,
  propagateCollectionAmendment,
  queryCollection,
} from "../services/api";

const DOC_ROLES = [
  "general",
  "master_agreement",
  "amendment",
  "addendum",
  "nda",
  "service_agreement",
  "sow",
  "employment",
  "schedule",
  "annexure",
];

const EDGE_COLORS: Record<string, string> = {
  CONTRADICTS: "#e0645a",
  AMENDS: "#e58a2b",
  SUPERSEDES: "#f5b95f",
  DEPENDS_ON: "#8fbf72",
  DEFINES: "#5a6355",
};

export default function KnowledgeGraph() {
  const [sessions, setSessions] = useState<any[]>([]);
  const [collections, setCollections] = useState<any[]>([]);
  const [activeCollectionId, setActiveCollectionId] = useState("");
  const [newName, setNewName] = useState("");
  const [selectedRoles, setSelectedRoles] = useState<Record<string, string>>({});
  const [graphData, setGraphData] = useState<any | null>(null);
  const [collectionDocs, setCollectionDocs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<"network" | "list">("network");
  const [zoom, setZoom] = useState(1);
  const [relationFilter, setRelationFilter] = useState("ALL");
  const [conflictsOnly, setConflictsOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedNode, setSelectedNode] = useState<any | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<any | null>(null);

  const [question, setQuestion] = useState("");
  const [chatAnswer, setChatAnswer] = useState<any | null>(null);
  const [chatLoading, setChatLoading] = useState(false);

  const [propSessionId, setPropSessionId] = useState("");
  const [propClauseId, setPropClauseId] = useState("");
  const [propText, setPropText] = useState("");
  const [propResult, setPropResult] = useState<any | null>(null);
  const [propLoading, setPropLoading] = useState(false);

  // LL-036: Discard stale async graph, chat & propagation responses when switching collections
  const graphReqIdRef = useRef(0);
  const chatReqIdRef = useRef(0);
  const propReqIdRef = useRef(0);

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
    // LL-036: Immediately clear all stale state & invalidate in-flight requests when active collection changes
    chatReqIdRef.current += 1;
    propReqIdRef.current += 1;
    setGraphData(null);
    setCollectionDocs([]);
    setSelectedNode(null);
    setSelectedEdge(null);
    setChatAnswer(null);
    setChatLoading(false);
    setPropResult(null);
    setPropLoading(false);
    setError(null);

    if (!activeCollectionId) return;
    const reqId = ++graphReqIdRef.current;
    setLoading(true);

    fetchCollectionGraph(activeCollectionId)
      .then((res) => {
        if (reqId !== graphReqIdRef.current) return;
        if (res?.success) {
          setGraphData(res.graph);
          setCollectionDocs(res.documents || []);
          if (res.documents?.[0]) setPropSessionId(res.documents[0].sessionId);
        }
      })
      .catch((err) => {
        if (reqId !== graphReqIdRef.current) return;
        setError(err?.response?.data?.error || "Unable to load collection knowledge graph.");
      })
      .finally(() => {
        if (reqId === graphReqIdRef.current) setLoading(false);
      });
  }, [activeCollectionId]);

  const selectedSessionIds = Object.keys(selectedRoles);

  const handleCreate = async () => {
    if (selectedSessionIds.length === 0) return;
    setError(null);
    try {
      const res = await createCollection({
        name: newName.trim() || `Collection (${selectedSessionIds.length} docs)`,
        documents: selectedSessionIds.map((id) => ({ sessionId: id, role: selectedRoles[id] || "general" })),
      });
      if (res?.success && res.collection) {
        setNewName("");
        setSelectedRoles({});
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
    const reqId = ++chatReqIdRef.current;
    setChatLoading(true);
    try {
      const res = await queryCollection(activeCollectionId, question.trim());
      if (reqId !== chatReqIdRef.current) return;
      setChatAnswer(res);
    } catch (err: any) {
      if (reqId !== chatReqIdRef.current) return;
      setError(err?.response?.data?.error || "Collection copilot query failed.");
    } finally {
      if (reqId === chatReqIdRef.current) setChatLoading(false);
    }
  };

  const handlePropagate = async () => {
    if (!activeCollectionId || !propSessionId || !propClauseId.trim() || !propText.trim()) return;
    const reqId = ++propReqIdRef.current;
    setPropLoading(true);
    setError(null);
    try {
      const res = await propagateCollectionAmendment(activeCollectionId, {
        sessionId: propSessionId,
        clauseId: propClauseId.trim(),
        proposedText: propText.trim(),
      });
      if (reqId !== propReqIdRef.current) return;
      if (res?.success) setPropResult(res.impact);
    } catch (err: any) {
      if (reqId !== propReqIdRef.current) return;
      setError(err?.response?.data?.error || "Amendment propagation failed.");
      setPropResult(null);
    } finally {
      if (reqId === propReqIdRef.current) setPropLoading(false);
    }
  };

  const filteredEdges = useMemo(() => {
    return (graphData?.edges || []).filter((e: any) => {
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

  // Deterministic clean layered SVG layout (Documents top row, Clauses rows below)
  const layout = useMemo(() => {
    const docs = filteredNodes.filter((n: any) => n.type === "DOCUMENT" || n.type === "AMENDMENT");
    const clauses = filteredNodes.filter((n: any) => n.type !== "DOCUMENT" && n.type !== "AMENDMENT");
    const positions = new Map<string, { x: number; y: number }>();

    const width = Math.max(760, Math.max(docs.length, 4) * 210);
    docs.forEach((n: any, i: number) => {
      positions.set(n.id, { x: 110 + i * Math.max(190, (width - 220) / Math.max(docs.length, 1)), y: 65 });
    });
    const cols = 4;
    clauses.forEach((n: any, i: number) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      positions.set(n.id, { x: 110 + col * 185, y: 185 + row * 92 });
    });
    const height = Math.max(320, 220 + Math.ceil(clauses.length / cols) * 95);
    return { positions, width, height };
  }, [filteredNodes]);

  return (
    <div className="page-content page-enter">
      <div className="ai-page-header" style={{ marginBottom: "20px" }}>
        <div className="eyebrow"><span className="eyebrow-line" /> MULTI-DOCUMENT INTELLIGENCE</div>
        <h1>Legal knowledge graph</h1>
        <p>Interactive cross-document relationship explorer with scope-aware conflict detection, unified obligations, and amendment propagation.</p>
      </div>

      {/* 1. Create / Select Collection with role selection */}
      <section className="panel" style={{ marginBottom: "16px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(270px, 1fr))", gap: "16px" }}>
          <div>
            <span className="section-kicker">01 · Create collection</span>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Master Lease + Amendment Pack"
              style={{ width: "100%", marginTop: "8px", padding: "8px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }}
            />
            <div style={{ display: "grid", gap: "6px", marginTop: "10px", maxHeight: "150px", overflowY: "auto" }}>
              {sessions.length === 0 ? (
                <span style={{ fontSize: "12px", color: "#9ba296" }}>Upload 1 or more documents first.</span>
              ) : (
                sessions.map((s) => {
                  const checked = s.sessionId in selectedRoles;
                  return (
                    <div key={s.sessionId} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", fontSize: "12px" }}>
                      <label style={{ display: "flex", alignItems: "center", gap: "8px", color: "#dce2d5", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedRoles((prev) => {
                              const next = { ...prev };
                              if (checked) delete next[s.sessionId];
                              else next[s.sessionId] = "general";
                              return next;
                            })
                          }
                          style={{ accentColor: "var(--lime)" }}
                        />
                        <span>{s.documentName}</span>
                      </label>
                      {checked && (
                        <select
                          value={selectedRoles[s.sessionId]}
                          onChange={(e) => setSelectedRoles((prev) => ({ ...prev, [s.sessionId]: e.target.value }))}
                          style={{ padding: "3px 6px", borderRadius: "6px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8", fontSize: "11px" }}
                        >
                          {DOC_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      )}
                    </div>
                  );
                })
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
                    <button className="ghost-button" style={{ padding: "4px 8px" }} onClick={(e) => { e.stopPropagation(); handleDelete(c.collectionId); }} aria-label={`Delete ${c.name}`}>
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
          {graphData.bounds?.truncated && (graphData.bounds.truncated.nodes || graphData.bounds.truncated.edges || graphData.bounds.truncated.conflicts) && (
            <div className="panel" style={{ marginBottom: "12px", padding: "10px 14px", borderColor: "rgba(255,209,102,0.4)", color: "#f5d78a", fontSize: "12px" }}>
              ⚠ Graph output was bounded to protect performance (nodes/edges/conflicts truncated). Narrow document selection to inspect full detail.
            </div>
          )}

          {/* 2. Interactive Node-Edge Network */}
          <section className="panel" style={{ marginBottom: "16px" }}>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", marginBottom: "14px" }}>
              <div style={{ position: "relative", flex: "1 1 200px" }}>
                <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "#7f867b" }} />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search nodes or documents..." style={{ width: "100%", padding: "7px 10px 7px 30px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "12.5px" }} />
              </div>
              {["ALL", "CONTRADICTS", "DEPENDS_ON", "AMENDS", "SUPERSEDES", "DEFINES"].map((rel) => (
                <button key={rel} className={relationFilter === rel ? "lime-button" : "ghost-button"} style={{ padding: "5px 10px", fontSize: "11px" }} onClick={() => setRelationFilter(rel)}>
                  {rel}
                </button>
              ))}
              <button className={conflictsOnly ? "secondary-button" : "ghost-button"} style={{ padding: "5px 10px", fontSize: "11px" }} onClick={() => setConflictsOnly((v) => !v)}>
                Conflicts ({graphData.stats.conflictCount})
              </button>
              <button className="ghost-button" style={{ padding: "5px 8px" }} onClick={() => setViewMode((m) => (m === "network" ? "list" : "network"))} title="Toggle network / list view">
                {viewMode === "network" ? <List size={14} /> : <Network size={14} />}
              </button>
              {viewMode === "network" && (
                <>
                  <button className="ghost-button" style={{ padding: "5px 7px" }} onClick={() => setZoom((z) => Math.min(1.6, z + 0.15))} aria-label="Zoom in"><ZoomIn size={13} /></button>
                  <button className="ghost-button" style={{ padding: "5px 7px" }} onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))} aria-label="Zoom out"><ZoomOut size={13} /></button>
                  <button className="ghost-button" style={{ padding: "5px 7px" }} onClick={() => setZoom(1)} aria-label="Reset zoom"><RotateCcw size={13} /></button>
                </>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.4fr) minmax(0, 0.6fr)", gap: "16px" }}>
              {viewMode === "network" ? (
                <div style={{ overflow: "auto", borderRadius: "10px", border: "1px solid var(--line)", background: "#0f120e", maxHeight: "420px" }}>
                  <svg width={layout.width * zoom} height={layout.height * zoom} viewBox={`0 0 ${layout.width} ${layout.height}`}>
                    {filteredEdges.map((e: any) => {
                      const p1 = layout.positions.get(e.source);
                      const p2 = layout.positions.get(e.target);
                      if (!p1 || !p2) return null;
                      const color = EDGE_COLORS[e.relation] || "#7f867b";
                      const isSel = selectedEdge?.id === e.id;
                      const mx = (p1.x + p2.x) / 2;
                      const my = (p1.y + p2.y) / 2 - 14;
                      return (
                        <g key={e.id} style={{ cursor: "pointer" }} onClick={() => { setSelectedEdge(e); setSelectedNode(null); }}>
                          <path
                            d={`M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}`}
                            fill="none"
                            stroke={color}
                            strokeWidth={isSel ? 3 : e.relation === "CONTRADICTS" ? 2.2 : 1.4}
                            strokeDasharray={e.relation === "CONTRADICTS" || e.relation === "AMENDS" ? "5 4" : undefined}
                            opacity={isSel ? 1 : 0.78}
                          />
                          {e.relation !== "DEFINES" && (
                            <text x={mx} y={my} fill={color} fontSize="9.5" textAnchor="middle" fontFamily="DM Mono, monospace">
                              {e.relation}
                            </text>
                          )}
                        </g>
                      );
                    })}
                    {filteredNodes.map((n: any) => {
                      const p = layout.positions.get(n.id);
                      if (!p) return null;
                      const isDoc = n.type === "DOCUMENT" || n.type === "AMENDMENT";
                      const isSel = selectedNode?.id === n.id;
                      const border = isSel ? "#f5b95f" : n.type === "AMENDMENT" ? "#e58a2b" : isDoc ? "#8fbf72" : "#384135";
                      return (
                        <g key={n.id} style={{ cursor: "pointer" }} onClick={() => { setSelectedNode(n); setSelectedEdge(null); }}>
                          <rect
                            x={p.x - 76}
                            y={p.y - 24}
                            width={152}
                            height={48}
                            rx={isDoc ? 12 : 8}
                            fill={isDoc ? "#1c2119" : "#151914"}
                            stroke={border}
                            strokeWidth={isSel ? 2.2 : 1.2}
                          />
                          <text x={p.x} y={p.y - 6} fill={isDoc ? "#f5b95f" : "#8fbf72"} fontSize="9" textAnchor="middle" fontFamily="DM Mono, monospace">
                            {n.type}
                          </text>
                          <text x={p.x} y={p.y + 11} fill="#eef2e8" fontSize="11" textAnchor="middle">
                            {String(n.label || "").length > 21 ? `${String(n.label).slice(0, 20)}…` : n.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              ) : (
                <div style={{ display: "grid", gap: "8px", maxHeight: "360px", overflowY: "auto" }}>
                  {filteredNodes.map((n: any) => (
                    <button key={n.id} onClick={() => { setSelectedNode(n); setSelectedEdge(null); }} style={{ textAlign: "left", padding: "10px 12px", borderRadius: "8px", border: `1px solid ${selectedNode?.id === n.id ? "rgba(229,138,43,0.6)" : "var(--line)"}`, background: "rgba(255,255,255,0.02)", color: "#eef2e8", cursor: "pointer" }}>
                      <span style={{ fontFamily: '"DM Mono", monospace', fontSize: "10px", color: "var(--lime)", display: "block" }}>{n.type}{n.documentName ? ` · ${n.documentName}` : ""}</span>
                      <strong style={{ fontSize: "13px" }}>{n.label}</strong>
                    </button>
                  ))}
                </div>
              )}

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
                ) : selectedEdge ? (
                  <div style={{ marginTop: "10px", display: "grid", gap: "6px" }}>
                    <div><strong>Relation:</strong> <code>{selectedEdge.relation}</code></div>
                    <div><strong>Reliability:</strong> <code>{selectedEdge.reliability}</code></div>
                    <div><strong>Provenance:</strong> {selectedEdge.provenance}</div>
                    {selectedEdge.evidence && <p style={{ margin: "4px 0 0", color: "#b7bcb2" }}>{selectedEdge.evidence}</p>}
                    {selectedEdge.uncertainty && <p style={{ margin: "4px 0 0", color: "#f5d78a" }}>{selectedEdge.uncertainty}</p>}
                  </div>
                ) : (
                  <p style={{ marginTop: "10px", color: "#9ba296" }}>Click any node or edge in the graph to inspect provenance and source evidence.</p>
                )}
              </div>
            </div>
          </section>

          {/* 3. Conflicts & Timeline */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "16px", marginBottom: "16px" }}>
            <section className="panel">
              <span className="section-kicker">Cross-document comparisons ({graphData.conflicts.length})</span>
              <div style={{ display: "grid", gap: "8px", marginTop: "10px" }}>
                {graphData.conflicts.length === 0 ? (
                  <p style={{ fontSize: "12.5px", color: "#9ba296", margin: 0 }}>No cross-document notice or penalty differences detected.</p>
                ) : (
                  graphData.conflicts.map((c: any) => (
                    <div key={c.id} style={{ padding: "10px 12px", borderRadius: "8px", border: `1px solid ${c.classification === "DIFFERENT_SCOPE" ? "var(--line)" : "rgba(224,100,90,0.35)"}`, background: c.classification === "DIFFERENT_SCOPE" ? "rgba(255,255,255,0.02)" : "rgba(224,100,90,0.06)", fontSize: "12.5px" }}>
                      <strong style={{ color: c.classification === "DIFFERENT_SCOPE" ? "#dce2d5" : "#ff9c92" }}>
                        {c.classification || c.type} · {c.delta}
                      </strong>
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
                  <p style={{ fontSize: "12.5px", color: "#9ba296", margin: 0 }}>No structured obligations extracted.</p>
                ) : (
                  graphData.timeline.map((o: any) => (
                    <div key={o.id} style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--line)", fontSize: "12.5px" }}>
                      <strong>{o.party}:</strong> {o.description}
                      <div style={{ fontSize: "11px", color: "#9ba296", marginTop: "2px", fontFamily: '"DM Mono", monospace' }}>
                        {o.sources ? o.sources.map((s: any) => `${s.documentName} (${s.clauseId})`).join(", ") : `${o.documentName} · ${o.clauseId}`}
                        {o.deadline ? ` · Due: ${o.deadline}` : ""}
                        {o.duplicateReminderRisk ? " · ⚠ Duplicate reminder risk" : ""}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* 4. Amendment Propagation */}
          <section className="panel" style={{ marginBottom: "16px" }}>
            <span className="section-kicker">Hypothetical amendment propagation (non-mutating)</span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px", marginTop: "10px" }}>
              <select value={propSessionId} onChange={(e) => setPropSessionId(e.target.value)} style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8", fontSize: "12.5px" }}>
                {collectionDocs.map((d) => <option key={d.sessionId} value={d.sessionId}>{d.documentName}</option>)}
              </select>
              <input value={propClauseId} onChange={(e) => setPropClauseId(e.target.value)} placeholder="Clause ID (e.g. A1)" style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "12.5px" }} />
              <input value={propText} onChange={(e) => setPropText(e.target.value)} placeholder="Proposed hypothetical wording..." style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "12.5px" }} />
              <button className="secondary-button" onClick={handlePropagate} disabled={propLoading || !propClauseId.trim() || !propText.trim()}>
                {propLoading ? <Loader2 size={14} className="animate-spin" /> : "Preview impact"}
              </button>
            </div>
            {propResult && (
              <div style={{ marginTop: "10px", fontSize: "12.5px", color: "#dce2d5" }}>
                Conflicts: {propResult.beforeConflicts} → {propResult.afterConflicts} (delta {propResult.conflictDelta >= 0 ? `+${propResult.conflictDelta}` : propResult.conflictDelta}) · Connected documents:{" "}
                {propResult.impactedDocumentsForReview?.length
                  ? propResult.impactedDocumentsForReview.map((d: any) => d.documentName).join(", ")
                  : "None connected"}
              </div>
            )}
          </section>

          {/* 5. Cross-Document Copilot */}
          <section className="panel">
            <span className="section-kicker">Cross-document evidence copilot</span>
            <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
              <input value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleAsk()} placeholder="Ask across all documents in this collection..." style={{ flex: 1, padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }} />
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
