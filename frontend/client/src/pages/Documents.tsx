import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Clock3, FileText, GitCompareArrows, Loader2, RefreshCw, Search, Trash2, UploadCloud } from "lucide-react";
import { listDocumentSessions, purgeSession } from "../services/api";
import { formatExpiry } from "../utils/sessionHelpers";

type SessionItem = {
  sessionId: string;
  documentName: string;
  documentType: string;
  createdAt: string;
  expiresAt: string;
  clauseCount?: number;
  conflictCount?: number;
  purgeIncomplete?: boolean;
  pendingFailedStores?: string[];
};

type DocumentsProps = {
  activeSessionId?: string;
  onUpload: () => void;
  onOpenSession: (sessionId: string) => void;
  onCompareSessions: (sessionIdA: string, sessionIdB: string) => void;
  onPurgedActive?: () => void;
};

export default function Documents({
  activeSessionId = "",
  onUpload,
  onOpenSession,
  onCompareSessions,
  onPurgedActive,
}: DocumentsProps) {
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [selectedForCompare, setSelectedForCompare] = useState<string[]>([]);
  const [purgeStatus, setPurgeStatus] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listDocumentSessions();
      setSessions(Array.isArray(res?.sessions) ? res.sessions : []);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to load active document sessions.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const docTypes = useMemo(() => {
    const types = new Set(sessions.map((s) => s.documentType || "Document"));
    return ["ALL", ...Array.from(types)];
  }, [sessions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions.filter((s) => {
      const matchesSearch =
        !q ||
        s.documentName.toLowerCase().includes(q) ||
        s.documentType.toLowerCase().includes(q) ||
        s.sessionId.toLowerCase().includes(q);
      const matchesType = typeFilter === "ALL" || s.documentType === typeFilter;
      return matchesSearch && matchesType;
    });
  }, [sessions, search, typeFilter]);

  const toggleSelect = (id: string) => {
    setSelectedForCompare((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const handlePurge = async (id: string) => {
    setPurgeStatus(null);
    try {
      const res = await purgeSession(id);
      if (res?.success && res?.receipt?.signature) {
        setSessions((prev) => prev.filter((s) => s.sessionId !== id));
        setSelectedForCompare((prev) => prev.filter((x) => x !== id));
        // LL-020: Clear active DocumentContext, sessionStorage, tasks & derived state if purging active doc
        if (id === activeSessionId && onPurgedActive) {
          onPurgedActive();
        }
        setPurgeStatus(`Purged session ${id}. Receipt: ${res.receipt.signature.slice(0, 12)}…`);
      } else {
        setPurgeStatus(`Purge incomplete for ${id}: ${(res?.failedStores || []).join(", ") || "unknown error"}`);
        await load();
      }
    } catch (err: any) {
      setPurgeStatus(err?.response?.data?.error || `Failed to purge ${id}.`);
      await load();
    }
  };

  return (
    <div className="page-content page-enter">
      <div className="ai-page-header" style={{ marginBottom: "20px", display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> EPHEMERAL SESSION LIBRARY</div>
          <h1>Documents</h1>
          <p>Authorized in-memory document sessions with 24-hour TTL. Zero persistent raw-file storage.</p>
        </div>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button className="ghost-button" onClick={load}><RefreshCw size={14} /> Refresh</button>
          {selectedForCompare.length === 2 && (
            <button className="secondary-button" onClick={() => onCompareSessions(selectedForCompare[0], selectedForCompare[1])}>
              <GitCompareArrows size={14} /> Compare selected (2)
            </button>
          )}
          <button className="lime-button" onClick={onUpload}><UploadCloud size={15} /> Upload document</button>
        </div>
      </div>

      {purgeStatus && (
        <div className="panel" style={{ marginBottom: "14px", padding: "12px 16px", fontSize: "13px", color: "#dce2d5" }}>
          {purgeStatus}
        </div>
      )}

      <section className="panel" style={{ marginBottom: "16px" }}>
        <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", marginBottom: "16px" }}>
          <div style={{ position: "relative", flex: "1 1 260px" }}>
            <Search size={14} style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "#7f867b" }} />
            <input
              type="text"
              placeholder="Search document name, type, or session ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: "100%", padding: "9px 12px 9px 34px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }}
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            style={{ padding: "9px 12px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8", fontSize: "13px" }}
          >
            {docTypes.map((t) => <option key={t} value={t}>{t === "ALL" ? "All types" : t}</option>)}
          </select>
        </div>

        {loading ? (
          <div style={{ padding: "32px", display: "flex", alignItems: "center", gap: "10px", color: "#b7bcb2" }}>
            <Loader2 size={16} className="animate-spin" /> Loading authorized sessions...
          </div>
        ) : error ? (
          <div style={{ padding: "24px", color: "#ff9c92", display: "flex", gap: "10px", alignItems: "center" }}>
            <AlertTriangle size={16} /> <span>{error}</span>
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: "40px 20px", textAlign: "center", color: "#9ba296" }}>
            <FileText size={28} style={{ margin: "0 auto 10px", opacity: 0.6 }} />
            <p>No active document sessions match your filters.</p>
          </div>
        ) : (
          <div style={{ display: "grid", gap: "10px" }}>
            {filtered.map((s) => {
              const checked = selectedForCompare.includes(s.sessionId);
              return (
                <div
                  key={s.sessionId}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "12px",
                    padding: "14px 16px",
                    borderRadius: "10px",
                    border: `1px solid ${checked ? "rgba(229,138,43,0.45)" : "var(--line)"}`,
                    background: s.purgeIncomplete ? "rgba(224,100,90,0.06)" : "rgba(255,255,255,0.02)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={Boolean(s.purgeIncomplete)}
                      onChange={() => toggleSelect(s.sessionId)}
                      style={{ width: "16px", height: "16px", accentColor: "var(--lime)" }}
                      aria-label={`Select ${s.documentName} for comparison`}
                    />
                    <div>
                      <strong style={{ display: "block", fontSize: "14px", color: "#eef2e8" }}>{s.documentName}</strong>
                      <span style={{ fontSize: "12px", color: "#9ba296", fontFamily: '"DM Mono", monospace' }}>
                        {s.documentType} · {s.clauseCount ?? 0} clauses · <Clock3 size={11} style={{ display: "inline", verticalAlign: "middle" }} /> {formatExpiry(s.expiresAt)}
                      </span>
                      {s.purgeIncomplete && (
                        <span style={{ display: "block", fontSize: "11.5px", color: "#ff9c92", marginTop: "3px" }}>
                          Purge incomplete ({(s.pendingFailedStores || []).join(", ")}) — retry purge.
                        </span>
                      )}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "8px" }}>
                    {!s.purgeIncomplete && (
                      <button className="ghost-button" style={{ padding: "6px 12px", fontSize: "12.5px" }} onClick={() => onOpenSession(s.sessionId)}>
                        Open
                      </button>
                    )}
                    <button className="secondary-button" style={{ padding: "6px 10px", fontSize: "12.5px" }} onClick={() => handlePurge(s.sessionId)}>
                      <Trash2 size={13} /> {s.purgeIncomplete ? "Retry purge" : "Purge"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
