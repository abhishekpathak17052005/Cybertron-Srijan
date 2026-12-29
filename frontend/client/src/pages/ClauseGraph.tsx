import { useMemo, useRef, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  GitBranch,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { useDocument } from "../contexts/DocumentContext";

type PositionedNode = {
  id: string;
  label: string;
  title: string;
  risk?: string;
  tone: "coral" | "amber" | "lime" | "neutral";
  px: number; // 0..1000 SVG/percentage coordinate x
  py: number; // 0..600 SVG/percentage coordinate y
};

const normId = (id: string) => (id || "").replace(/[\s_-]+/g, "_").toUpperCase();

function parsePercent(val: string | undefined, fallback: number): number {
  if (!val) return fallback;
  const n = parseFloat(val);
  return Number.isFinite(n) ? n : fallback;
}

export default function ClauseGraph() {
  const { documentData } = useDocument();
  const rawNodes = documentData.dag?.nodes || [];
  const rawEdges = documentData.dag?.edges || [];
  const clauses = documentData.clauses || [];

  // Derive edges from explicit DAG edges, clause.connectedClauses, or sequential inferred flow
  const edges = useMemo(() => {
    if (rawEdges.length > 0) return rawEdges;

    const fromClauses: Array<{ source: string; target: string; relation: string; type?: "solid" | "dashed" }> = [];
    const seen = new Set<string>();
    for (const c of clauses) {
      const src = c.clauseId || c.id;
      for (const target of c.connectedClauses || []) {
        const key = `${normId(src)}->${normId(target)}`;
        if (!seen.has(key)) {
          seen.add(key);
          fromClauses.push({ source: src, target, relation: "REFERENCES", type: "solid" });
        }
      }
    }
    if (fromClauses.length > 0) return fromClauses;

    // If document has 2+ sections with no explicit edges, show dashed inferred document flow
    if (rawNodes.length >= 2) {
      return rawNodes.slice(0, -1).map((n, i) => ({
        source: n.id,
        target: rawNodes[i + 1].id,
        relation: "INFERRED_FLOW",
        type: "dashed" as const,
      }));
    }
    return [];
  }, [rawEdges, clauses, rawNodes]);

  const initialNodes = useMemo<PositionedNode[]>(() => {
    if (rawNodes.length === 0) {
      return [];
    }

    const cols = Math.max(2, Math.min(3, Math.ceil(Math.sqrt(rawNodes.length))));
    const rows = Math.ceil(rawNodes.length / cols);

    return rawNodes.map((n, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      // Evenly distributed inside safe inner bounds so centered 148px cards never clip
      const defaultX = cols === 1 ? 500 : 190 + (col / (cols - 1)) * 620;
      const defaultY = rows === 1 ? 290 : 155 + (row / (rows - 1)) * 270;
      const px = defaultX;
      const py = defaultY;
      const tone =
        n.tone || (n.risk === "HIGH" || n.risk === "CRITICAL" ? "coral" : n.risk === "MEDIUM" ? "amber" : "neutral");

      return {
        id: n.id,
        label: n.label || n.id.replaceAll("_", " "),
        title: n.title || n.id,
        risk: n.risk,
        tone,
        px: Math.max(155, Math.min(845, px)),
        py: Math.max(85, Math.min(505, py)),
      };
    });
  }, [rawNodes]);

  const [positions, setPositions] = useState<Record<string, { px: number; py: number }>>({});
  const [selectedId, setSelectedId] = useState<string>(() => initialNodes[0]?.id || "");
  const [zoom, setZoom] = useState(1);
  const [showHelp, setShowHelp] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null);

  const nodes = useMemo<PositionedNode[]>(() => {
    return initialNodes.map((n) => {
      const override = positions[n.id];
      return override ? { ...n, px: override.px, py: override.py } : n;
    });
  }, [initialNodes, positions]);

  const selectedNode = useMemo(() => {
    return nodes.find((n) => normId(n.id) === normId(selectedId)) || nodes[0];
  }, [nodes, selectedId]);

  const nodeByNormId = useMemo(() => {
    const map = new Map<string, PositionedNode>();
    nodes.forEach((n) => map.set(normId(n.id), n));
    return map;
  }, [nodes]);

  const outboundEdges = useMemo(() => {
    if (!selectedNode) return [];
    return edges.filter((e) => normId(e.source) === normId(selectedNode.id));
  }, [edges, selectedNode]);

  const inboundEdges = useMemo(() => {
    if (!selectedNode) return [];
    return edges.filter((e) => normId(e.target) === normId(selectedNode.id));
  }, [edges, selectedNode]);

  const connectedNormIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedNode) return set;
    set.add(normId(selectedNode.id));
    outboundEdges.forEach((e) => set.add(normId(e.target)));
    inboundEdges.forEach((e) => set.add(normId(e.source)));
    return set;
  }, [selectedNode, outboundEdges, inboundEdges]);

  const directEdges = useMemo(() => edges.filter((e) => e.type !== "dashed"), [edges]);
  const inferredEdges = useMemo(() => edges.filter((e) => e.type === "dashed"), [edges]);

  const handlePointerDown = (e: React.PointerEvent, node: PositionedNode) => {
    e.stopPropagation();
    setSelectedId(node.id);
    dragRef.current = {
      id: node.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: node.px,
      origY: node.py,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!drag || !rect) return;
    const dx = ((e.clientX - drag.startX) / (rect.width * zoom)) * 1000;
    const dy = ((e.clientY - drag.startY) / (rect.height * zoom)) * 600;
    setPositions((prev) => ({
      ...prev,
      [drag.id]: {
        px: Math.max(155, Math.min(845, drag.origX + dx)),
        py: Math.max(85, Math.min(505, drag.origY + dy)),
      },
    }));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const resetLayout = () => {
    setPositions({});
    setZoom(1);
    setSelectedId(initialNodes[0]?.id || "");
  };

  return (
    <div className="page-content page-enter graph-page">
      <div className="page-header">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> RELATIONSHIP ENGINE
          </div>
          <h1>
            See the <span className="lime-dot">chain reaction.</span>
          </h1>
          <p>Drag nodes to reorganize, zoom freely, and click any clause to trace its direct and inferred dependencies.</p>
        </div>
        <button className="ghost-button" onClick={() => setShowHelp((v) => !v)}>
          <CircleHelp size={15} /> {showHelp ? "Hide guide" : "How this works"}
        </button>
      </div>

      {showHelp && (
        <div
          className="panel"
          style={{
            marginBottom: "16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "16px",
            padding: "16px 20px",
            borderColor: "rgba(229,138,43,.3)",
          }}
        >
          <div style={{ fontSize: "13.5px", color: "#c2c8be", lineHeight: 1.55 }}>
            <strong style={{ color: "var(--cream)" }}>Solid amber lines</strong> indicate explicit contractual triggers.{" "}
            <strong style={{ color: "var(--cream)" }}>Dashed lines</strong> indicate inferred or statutory dependencies.
            Click any node to highlight its connected chain, or drag nodes to inspect dense clusters.
          </div>
          <button className="icon-button" onClick={() => setShowHelp(false)} aria-label="Close guide">
            <X size={15} />
          </button>
        </div>
      )}

      <div className="graph-stats">
        <div>
          <GitBranch size={16} />
          <span>{nodes.length} nodes</span>
        </div>
        <div>
          <ArrowDownRight size={16} />
          <span>{directEdges.length} direct edges</span>
        </div>
        <div>
          <Sparkles size={16} />
          <span>{inferredEdges.length} inferred dependencies</span>
        </div>
        <div className="graph-status">
          <i /> Zoom {Math.round(zoom * 100)}%
        </div>
      </div>

      <div className="graph-workspace" style={isFullscreen ? { gridTemplateColumns: "1fr" } : undefined}>
        <section className="panel full-graph-panel">
          <div className="full-graph-toolbar">
            <span>
              <i /> INTERACTIVE CLAUSE DAG · {documentData.documentName}
            </span>
            <div>
              <button onClick={resetLayout} title="Reset layout & zoom" aria-label="Reset layout">
                <RotateCcw size={14} />
              </button>
              <button onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))} title="Zoom out" aria-label="Zoom out">
                <Minus size={14} />
              </button>
              <button onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.15).toFixed(2)))} title="Zoom in" aria-label="Zoom in">
                <Plus size={14} />
              </button>
              <button
                onClick={() => setIsFullscreen((f) => !f)}
                title={isFullscreen ? "Show inspector" : "Expand graph"}
                aria-label="Toggle expand graph"
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
            </div>
          </div>

          <div
            ref={canvasRef}
            className="full-graph-canvas"
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            <div
              style={{
                position: "absolute",
                inset: 0,
                transform: `scale(${zoom})`,
                transformOrigin: "center center",
                transition: dragRef.current ? "none" : "transform 180ms ease-out",
              }}
            >
              <svg className="full-graph-lines" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
                <defs>
                  <marker id="arrow-active" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                    <path d="M0,0 L0,6 L7,3 z" fill="#E58A2B" />
                  </marker>
                  <marker id="arrow-dim" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                    <path d="M0,0 L0,6 L7,3 z" fill="rgba(229,138,43,0.22)" />
                  </marker>
                </defs>
                {edges.map((edge, idx) => {
                  const src = nodeByNormId.get(normId(edge.source));
                  const dst = nodeByNormId.get(normId(edge.target));
                  if (!src || !dst) return null;

                  const dx = dst.px - src.px;
                  const cx1 = src.px + dx * 0.45;
                  const cx2 = dst.px - dx * 0.45;
                  const isHighlighted =
                    !selectedNode ||
                    normId(edge.source) === normId(selectedNode.id) ||
                    normId(edge.target) === normId(selectedNode.id);

                  return (
                    <path
                      key={`${edge.source}-${edge.target}-${idx}`}
                      d={`M${src.px} ${src.py} C${cx1} ${src.py}, ${cx2} ${dst.py}, ${dst.px} ${dst.py}`}
                      className={edge.type === "dashed" ? "dashed" : ""}
                      style={{
                        stroke: isHighlighted ? "rgba(229, 138, 43, 0.85)" : "rgba(229, 138, 43, 0.16)",
                        strokeWidth: isHighlighted ? 2.2 : 1.2,
                        transition: "stroke 160ms ease",
                      }}
                      markerEnd={isHighlighted ? "url(#arrow-active)" : "url(#arrow-dim)"}
                    />
                  );
                })}
              </svg>

              {nodes.map((node) => {
                const isSelected = selectedNode && normId(selectedNode.id) === normId(node.id);
                const hasAnyConnections = connectedNormIds.size > 1;
                const isRelated = !hasAnyConnections || connectedNormIds.has(normId(node.id));
                return (
                  <button
                    key={node.id}
                    type="button"
                    className={`full-node ${node.tone} ${isSelected ? "node-active" : ""}`}
                    style={{
                      left: `${(node.px / 1000) * 100}%`,
                      top: `${(node.py / 600) * 100}%`,
                      transform: "translate(-50%, -50%)",
                      cursor: "grab",
                      opacity: isRelated ? 1 : 0.45,
                      touchAction: "none",
                    }}
                    onPointerDown={(e) => handlePointerDown(e, node)}
                  >
                    <span>{node.label}</span>
                    <strong>{node.title}</strong>
                    <small>
                      {node.tone === "coral"
                        ? "High impact"
                        : node.tone === "amber"
                        ? "Review"
                        : "Referenced"}
                    </small>
                  </button>
                );
              })}
            </div>

            <div className="full-graph-legend">
              <span>
                <i className="solid-line" /> Explicit connection
              </span>
              <span>
                <i className="dashed-line" /> Inferred relationship
              </span>
              <span>
                <i className="node-key coral-key" /> High risk
              </span>
              <span>
                <i className="node-key amber-key" /> Medium risk
              </span>
            </div>
          </div>
        </section>

        {!isFullscreen && selectedNode && (
          <aside className="panel graph-inspector">
            <div className="section-kicker">SELECTED NODE</div>
            <div className={`inspector-icon ${selectedNode.tone}`}>
              <GitBranch size={19} />
            </div>
            <span className="detail-id">
              {selectedNode.label}
              {(() => {
                const matched = clauses.find((c) => normId(c.clauseId || c.id) === normId(selectedNode.id));
                return matched?.page ? ` · Page ${matched.page}` : "";
              })()}
            </span>
            <h2>{selectedNode.title}</h2>
            <p>
              {(() => {
                const matched = clauses.find((c) => normId(c.clauseId || c.id) === normId(selectedNode.id));
                if (matched?.plainLanguage) return matched.plainLanguage;
                if (matched?.text) return matched.text.slice(0, 220);
                return "No detailed section text extracted for this node.";
              })()}
            </p>
            {(() => {
              const matched = clauses.find((c) => normId(c.clauseId || c.id) === normId(selectedNode.id));
              if (!matched?.text) return null;
              return (
                <div
                  style={{
                    marginTop: "12px",
                    padding: "10px 12px",
                    borderRadius: "6px",
                    borderLeft: "2px solid var(--lime)",
                    background: "rgba(255,255,255,0.025)",
                    fontSize: "12.5px",
                    lineHeight: 1.5,
                    color: "#c5cbbf",
                  }}
                >
                  {matched.text}
                </div>
              );
            })()}

            <div className="inspector-stat">
              <span>CONNECTED TO</span>
              <strong>{outboundEdges.length + inboundEdges.length} relationships</strong>
            </div>

            <div className="inspector-stat">
              <span>IMPACT LEVEL</span>
              <strong
                className={
                  selectedNode.tone === "coral"
                    ? "coral-text"
                    : selectedNode.tone === "amber"
                    ? "amber-text"
                    : "lime-text"
                }
              >
                {selectedNode.tone === "coral"
                  ? "High Exposure"
                  : selectedNode.tone === "amber"
                  ? "Moderate"
                  : "Routine"}
              </strong>
            </div>

            <div className="inspector-connections">
              <span className="detail-section-label">OUTBOUND PATHS</span>
              {outboundEdges.length > 0 ? (
                outboundEdges.map((e, idx) => (
                  <button
                    key={`out-${idx}`}
                    onClick={() => setSelectedId(e.target)}
                    title={`Trigger relation: ${e.relation}`}
                  >
                    <span className="tiny-node coral" />
                    {e.target.replaceAll("_", " ")} · {e.relation}
                    <ChevronRight size={14} />
                  </button>
                ))
              ) : (
                <p style={{ fontSize: "13px", color: "#8c9487", padding: "10px 0" }}>No outbound triggers.</p>
              )}

              {inboundEdges.length > 0 && (
                <>
                  <span className="detail-section-label" style={{ marginTop: "14px" }}>
                    INBOUND TRIGGERS
                  </span>
                  {inboundEdges.map((e, idx) => (
                    <button key={`in-${idx}`} onClick={() => setSelectedId(e.source)}>
                      <span className="tiny-node amber" />
                      {e.source.replaceAll("_", " ")} · {e.relation}
                      <ChevronRight size={14} />
                    </button>
                  ))}
                </>
              )}
            </div>

            <button
              className="detail-action"
              onClick={() => {
                window.history.pushState({}, "", "/clause-intelligence");
                window.dispatchEvent(new PopStateEvent("popstate"));
              }}
            >
              Open in Clause Intelligence <ArrowUpRight size={14} />
            </button>
          </aside>
        )}
      </div>
    </div>
  );
}
