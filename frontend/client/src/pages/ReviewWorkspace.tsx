import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Download, Loader2, MessageSquare, Plus, ShieldCheck, Trash2, UserMinus, UserPlus, Users } from "lucide-react";
import { useDocument } from "../contexts/DocumentContext";
import {
  acceptWorkspaceInvitation,
  createReviewWorkspace,
  deleteReviewWorkspace,
  fetchReviewReport,
  fetchReviewWorkspace,
  inviteToWorkspace,
  listReviewWorkspaces,
  postWorkspaceComment,
  postWorkspaceProposal,
  revokeWorkspaceMember,
  transitionWorkspaceProposal,
} from "../services/api";

export default function ReviewWorkspace() {
  const { documentData } = useDocument();
  const [workspaces, setWorkspaces] = useState<any[]>([]);
  const [activeId, setActiveId] = useState("");
  const [detail, setDetail] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newWsName, setNewWsName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("LEGAL_REVIEWER");
  const [joinToken, setJoinToken] = useState("");

  const [commentClauseId, setCommentClauseId] = useState("");
  const [commentText, setCommentText] = useState("");
  const [proposalText, setProposalText] = useState("");

  // LL-047: Stale-response guards across workspace switches & account/session transitions
  const detailReqIdRef = useRef(0);
  const listReqIdRef = useRef(0);

  const loadList = async () => {
    const reqId = ++listReqIdRef.current;
    try {
      const res = await listReviewWorkspaces();
      if (reqId !== listReqIdRef.current) return;
      const list = res?.workspaces || [];
      setWorkspaces(list);
      if (activeId && !list.some((w: any) => w.workspaceId === activeId)) {
        setActiveId(list[0]?.workspaceId || "");
      } else if (!activeId && list[0]) {
        setActiveId(list[0].workspaceId);
      }
    } catch {
      if (reqId !== listReqIdRef.current) return;
      setWorkspaces([]);
    }
  };

  const loadDetail = async (id: string) => {
    const reqId = ++detailReqIdRef.current;
    setDetail(null);
    setError(null);
    setNotice(null);
    setCommentClauseId("");
    if (!id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchReviewWorkspace(id);
      if (reqId !== detailReqIdRef.current) return;
      if (res?.success) {
        setDetail(res);
        setCommentClauseId(res.clauses?.[0]?.clauseId || "");
      }
    } catch (err: any) {
      if (reqId !== detailReqIdRef.current) return;
      setError(err?.response?.data?.error || "Unable to load review workspace.");
      setDetail(null);
    } finally {
      if (reqId === detailReqIdRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => { loadList(); }, [documentData.sessionId]);
  useEffect(() => { loadDetail(activeId); }, [activeId]);

  const handleDeleteWorkspace = async () => {
    if (!activeId) return;
    setError(null);
    setNotice(null);
    try {
      await deleteReviewWorkspace(activeId);
      setDetail(null);
      setActiveId("");
      setNotice("Workspace deleted and outstanding invitations invalidated.");
      await loadList();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to delete workspace.");
    }
  };

  const handleCreate = async () => {
    if (!documentData.sessionId) { setError("Upload a document first to create a review workspace."); return; }
    setError(null);
    try {
      const res = await createReviewWorkspace({
        name: newWsName.trim() || `${documentData.documentName} Review`,
        sessionId: documentData.sessionId,
      });
      if (res?.success && res.workspace) {
        setNewWsName("");
        await loadList();
        setActiveId(res.workspace.workspaceId);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to create workspace.");
    }
  };

  const handleInvite = async () => {
    if (!activeId || !inviteEmail.trim()) return;
    setError(null);
    setNotice(null);
    try {
      const res = await inviteToWorkspace(activeId, { recipientEmail: inviteEmail.trim(), role: inviteRole });
      if (res?.success && res.invitation) {
        setNotice(`One-time invite created for ${res.invitation.recipientEmail} (${res.invitation.role}). Token: ${res.invitation.token}`);
        setInviteEmail("");
        await loadDetail(activeId);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || "Failed to create invitation.");
    }
  };

  const handleAccept = async () => {
    if (!joinToken.trim()) return;
    setError(null);
    try {
      const res = await acceptWorkspaceInvitation(joinToken.trim());
      if (res?.success) {
        setJoinToken("");
        await loadList();
        setActiveId(res.workspaceId);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || "Invitation rejected.");
    }
  };

  const handleRevoke = async (userId: string) => {
    if (!activeId) return;
    try {
      await revokeWorkspaceMember(activeId, userId);
      await loadDetail(activeId);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Revocation failed.");
    }
  };

  const handleComment = async () => {
    if (!activeId || !commentClauseId || !commentText.trim()) return;
    try {
      await postWorkspaceComment(activeId, { clauseId: commentClauseId, text: commentText.trim() });
      setCommentText("");
      await loadDetail(activeId);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to add comment.");
    }
  };

  const handleProposal = async () => {
    if (!activeId || !commentClauseId || !proposalText.trim()) return;
    try {
      await postWorkspaceProposal(activeId, { clauseId: commentClauseId, proposedText: proposalText.trim() });
      setProposalText("");
      await loadDetail(activeId);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to create proposal.");
    }
  };

  const handleTransition = async (proposalId: string, nextState: string) => {
    if (!activeId) return;
    try {
      await transitionWorkspaceProposal(activeId, proposalId, nextState);
      await loadDetail(activeId);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Transition not permitted.");
    }
  };

  const handleExportReport = async () => {
    if (!activeId) return;
    try {
      const res = await fetchReviewReport(activeId);
      if (res?.report) {
        const blob = new Blob([JSON.stringify(res.report, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `LegalLens_Review_Report_${activeId}.json`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || "Export not permitted for your role.");
    }
  };

  const ws = detail?.workspace;
  const myRole = ws?.myRole;

  return (
    <div className="page-content page-enter">
      <div className="ai-page-header" style={{ marginBottom: "20px", display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> RBAC COLLABORATION</div>
          <h1>Review workspace</h1>
          <p>Invite authorized reviewers with one-time tokens, discuss clauses, and manage hypothetical amendment approvals.</p>
        </div>
        {ws && (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button className="secondary-button" onClick={handleExportReport}>
              <Download size={14} /> Export review report
            </button>
            {myRole === "OWNER" && (
              <button className="ghost-button" onClick={handleDeleteWorkspace} title="Delete workspace and invalidate all invitations">
                <Trash2 size={14} /> Delete workspace
              </button>
            )}
          </div>
        )}
      </div>

      {/* Create / Join / Select */}
      <section className="panel" style={{ marginBottom: "16px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px" }}>
          <div>
            <span className="section-kicker">Create workspace</span>
            <input value={newWsName} onChange={(e) => setNewWsName(e.target.value)} placeholder="Workspace name..." style={{ width: "100%", marginTop: "6px", padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }} />
            <button className="lime-button" style={{ marginTop: "8px", padding: "6px 12px", fontSize: "12px" }} onClick={handleCreate} disabled={!documentData.sessionId}>
              <Plus size={13} /> Create from active doc
            </button>
          </div>
          <div>
            <span className="section-kicker">Accept invitation</span>
            <input value={joinToken} onChange={(e) => setJoinToken(e.target.value)} placeholder="Paste one-time token..." style={{ width: "100%", marginTop: "6px", padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "13px" }} />
            <button className="secondary-button" style={{ marginTop: "8px", padding: "6px 12px", fontSize: "12px" }} onClick={handleAccept} disabled={!joinToken.trim()}>
              <UserPlus size={13} /> Join workspace
            </button>
          </div>
          <div>
            <span className="section-kicker">My workspaces ({workspaces.length})</span>
            <div style={{ display: "grid", gap: "6px", marginTop: "6px" }}>
              {workspaces.map((w) => (
                <button key={w.workspaceId} className={activeId === w.workspaceId ? "lime-button" : "ghost-button"} style={{ justifyContent: "space-between", fontSize: "12px", padding: "6px 10px" }} onClick={() => setActiveId(w.workspaceId)}>
                  <span>{w.name}</span>
                  <span style={{ fontFamily: '"DM Mono", monospace', fontSize: "10px" }}>{w.myRole}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        {error && <div style={{ marginTop: "10px", color: "#ff9c92", fontSize: "13px", display: "flex", gap: "6px", alignItems: "center" }}><AlertTriangle size={14} /> {error}</div>}
        {notice && <div style={{ marginTop: "10px", color: "#a9e088", fontSize: "12px", wordBreak: "break-all" }}>{notice}</div>}
      </section>

      {loading && (
        <div className="panel" style={{ padding: "24px", display: "flex", gap: "8px", alignItems: "center", color: "#b7bcb2" }}>
          <Loader2 size={15} className="animate-spin" /> Loading workspace...
        </div>
      )}

      {ws && !loading && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "16px", marginBottom: "16px" }}>
            {/* Members & Invitations */}
            <section className="panel">
              <span className="section-kicker" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><Users size={13} /> Members ({ws.members.length}) · My role: {myRole}</span>
              <div style={{ display: "grid", gap: "8px", marginTop: "10px", fontSize: "12.5px" }}>
                {ws.members.map((m: any) => (
                  <div key={m.userId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line)" }}>
                    <div>
                      <strong>{m.email || m.userId}</strong>
                      <span style={{ display: "block", fontSize: "11px", color: "#9ba296", fontFamily: '"DM Mono", monospace' }}>{m.role}</span>
                    </div>
                    {myRole === "OWNER" && m.role !== "OWNER" && (
                      <button className="ghost-button" style={{ padding: "4px 8px" }} onClick={() => handleRevoke(m.userId)} title="Revoke access">
                        <UserMinus size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {myRole === "OWNER" && (
                <div style={{ marginTop: "12px", display: "grid", gap: "8px" }}>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="reviewer@example.com" style={{ flex: 1, padding: "7px 10px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "12.5px" }} />
                    <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} style={{ padding: "7px 8px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8", fontSize: "12px" }}>
                      <option value="LEGAL_REVIEWER">LEGAL_REVIEWER</option>
                      <option value="COLLABORATOR">COLLABORATOR</option>
                      <option value="VIEWER">VIEWER</option>
                    </select>
                  </div>
                  <button className="secondary-button" style={{ fontSize: "12px" }} onClick={handleInvite}>
                    <UserPlus size={13} /> Generate one-time invite
                  </button>
                </div>
              )}
              <p style={{ marginTop: "10px", fontSize: "11px", color: "#9ba296" }}>{ws.credentialsNotice}</p>
            </section>

            {/* Activity Trail */}
            <section className="panel">
              <span className="section-kicker" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><ShieldCheck size={13} /> Minimized activity trail</span>
              <div style={{ display: "grid", gap: "6px", marginTop: "10px", maxHeight: "220px", overflowY: "auto", fontSize: "12px" }}>
                {(ws.activity || []).slice().reverse().map((a: any) => (
                  <div key={a.id} style={{ padding: "6px 10px", borderRadius: "6px", border: "1px solid var(--line)", color: "#dce2d5" }}>
                    <code>{a.action}</code>{a.prevState && a.nextState ? ` (${a.prevState} → ${a.nextState})` : ""}
                    <span style={{ display: "block", fontSize: "10.5px", color: "#9ba296" }}>{new Date(a.timestamp).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Comments & Amendment Proposals */}
          <section className="panel">
            <span className="section-kicker" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><MessageSquare size={13} /> Clause comments & hypothetical proposals</span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px", marginTop: "10px" }}>
              <select value={commentClauseId} onChange={(e) => setCommentClauseId(e.target.value)} style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line)", background: "#141812", color: "#eef2e8", fontSize: "12.5px" }}>
                {(detail?.clauses || []).map((c: any) => <option key={c.clauseId} value={c.clauseId}>{c.clauseId} — {c.title}</option>)}
              </select>
              <input value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="Add clause comment..." style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "12.5px" }} />
              <button className="ghost-button" onClick={handleComment} disabled={!commentText.trim() || myRole === "VIEWER"}>Post comment</button>
            </div>
            <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
              <input value={proposalText} onChange={(e) => setProposalText(e.target.value)} placeholder="Propose hypothetical amendment wording..." style={{ flex: 1, padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line)", background: "rgba(255,255,255,0.03)", color: "#eef2e8", fontSize: "12.5px" }} />
              <button className="lime-button" onClick={handleProposal} disabled={!proposalText.trim() || myRole === "VIEWER"}>Submit proposal</button>
            </div>

            {ws.proposals?.length > 0 && (
              <div style={{ display: "grid", gap: "8px", marginTop: "14px" }}>
                {ws.proposals.map((p: any) => (
                  <div key={p.id} style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--line)", fontSize: "12.5px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
                      <strong>{p.clauseId} · <code style={{ color: "var(--lime)" }}>{p.state}</code> (HYPOTHETICAL_DRAFT)</strong>
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        {p.state === "SUBMITTED" && (myRole === "OWNER" || myRole === "LEGAL_REVIEWER") && (
                          <button className="ghost-button" style={{ padding: "3px 8px", fontSize: "11px" }} onClick={() => handleTransition(p.id, "UNDER_REVIEW")}>Start review</button>
                        )}
                        {p.state === "UNDER_REVIEW" && myRole === "OWNER" && (
                          <>
                            <button className="lime-button" style={{ padding: "3px 8px", fontSize: "11px" }} onClick={() => handleTransition(p.id, "ACCEPTED_FOR_DRAFT")}>Accept draft</button>
                            <button className="secondary-button" style={{ padding: "3px 8px", fontSize: "11px" }} onClick={() => handleTransition(p.id, "REJECTED")}>Reject</button>
                          </>
                        )}
                      </div>
                    </div>
                    <p style={{ margin: "4px 0 0", color: "#dce2d5" }}>{p.proposedText}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
