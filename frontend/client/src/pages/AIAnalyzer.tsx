import { FormEvent, useMemo, useState } from "react";
import { Bot, Check, FileText, Loader2, MessageSquarePlus, Pencil, Plus, Send, ShieldCheck, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDocument } from "../contexts/DocumentContext";

type Citation = { clauseId?: string; page?: number | string; snippet?: string; claimStatus?: string; evidenceStatus?: string };
type EvidenceAssessment = {
  confidence: string;
  insufficientEvidence: boolean;
  verifiedCount: number;
  partialCount: number;
  contradictedCount: number;
  unverifiedCount: number;
  note: string;
};
type ClaimCheck = {
  text: string;
  status: string;
  supportedBySource: boolean;
  matchedClauseId: string | null;
  contradictions?: string[];
};
type Message = {
  role: "user" | "assistant";
  text: string;
  citations?: Citation[];
  evidenceAssessment?: EvidenceAssessment;
  claims?: ClaimCheck[];
};
type Chat = { id: number; title: string; messages: Message[]; updated: string };

const initialChats: Chat[] = [
  {
    id: 1,
    title: "New contract chat",
    updated: "Today",
    messages: [],
  },
];

function makeTitle(prompt: string) {
  const cleanPrompt = prompt.replace(/[?!.]+$/, "").trim();
  return cleanPrompt.length > 34 ? `${cleanPrompt.slice(0, 34).trim()}…` : cleanPrompt || "New contract chat";
}

export default function AIAnalyzer() {
  const { documentData, askCopilot } = useDocument();
  const [chats, setChats] = useState(initialChats);
  const [activeId, setActiveId] = useState(1);
  const [prompt, setPrompt] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const activeChat = chats.find((chat) => chat.id === activeId) ?? chats[0];

  const groupedChats = useMemo(
    () =>
      chats.reduce<Record<string, Chat[]>>((groups, chat) => {
        const key = chat.updated === "Today" ? "Today" : "Earlier";
        groups[key] = [...(groups[key] ?? []), chat];
        return groups;
      }, {}),
    [chats]
  );

  const createChat = () => {
    const nextChat = { id: Date.now(), title: "New contract chat", updated: "Today", messages: [] };
    setChats((current) => [nextChat, ...current]);
    setActiveId(nextChat.id);
    setPrompt("");
  };

  const sendPrompt = async (event: FormEvent) => {
    event.preventDefault();
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || isSending) return;

    let targetChatId = activeChat?.id;
    let isFirstMessage = !activeChat || activeChat.messages.length === 0;

    if (!targetChatId) {
      const nextChat = { id: Date.now(), title: makeTitle(cleanPrompt), updated: "Today", messages: [] };
      targetChatId = nextChat.id;
      isFirstMessage = true;
      setChats((current) => [nextChat, ...current]);
      setActiveId(targetChatId);
    }

    setPrompt("");
    setIsSending(true);

    setChats((current) =>
      current.map((chat) =>
        chat.id === targetChatId
          ? {
              ...chat,
              title: isFirstMessage ? makeTitle(cleanPrompt) : chat.title,
              updated: "Today",
              messages: [...chat.messages, { role: "user", text: cleanPrompt }],
            }
          : chat
      )
    );

    try {
      const res = await askCopilot(cleanPrompt);
      setChats((current) =>
        current.map((chat) =>
          chat.id === targetChatId
            ? {
                ...chat,
                messages: [
                  ...chat.messages,
                  {
                    role: "assistant",
                    text: res.answer || "No answer returned for this question.",
                    citations: res.citations || [],
                    evidenceAssessment: res.evidenceAssessment,
                    claims: res.claims || [],
                  },
                ],
              }
            : chat
        )
      );
    } catch (err: any) {
      const msg = err?.response?.data?.error || "Unable to reach the analyzer backend right now.";
      setChats((current) =>
        current.map((chat) =>
          chat.id === targetChatId
            ? {
                ...chat,
                messages: [...chat.messages, { role: "assistant", text: msg, citations: [] }],
              }
            : chat
        )
      );
    } finally {
      setIsSending(false);
    }
  };

  const saveTitle = () => {
    const title = editingTitle.trim();
    if (editingId && title) {
      setChats((current) => current.map((chat) => (chat.id === editingId ? { ...chat, title } : chat)));
    }
    setEditingId(null);
  };

  const deleteChat = () => {
    if (!deleteId) return;
    const remaining = chats.filter((chat) => chat.id !== deleteId);
    setChats(remaining);
    setActiveId(remaining[0]?.id ?? 0);
    setDeleteId(null);
  };

  return (
    <div className="ai-page page-content page-enter">
      <aside className="ai-history panel">
        <div className="ai-history-header">
          <div>
            <span className="section-kicker">AI ANALYZER</span>
            <h2>Your chats</h2>
          </div>
          <button className="icon-button" onClick={createChat} aria-label="Start a new chat" title="Start a new chat">
            <MessageSquarePlus size={16} />
          </button>
        </div>
        <Button className="ai-new-chat" onClick={createChat}>
          <Plus size={15} /> New chat
        </Button>
        <div className="ai-history-list">
          {Object.entries(groupedChats).map(([group, groupChats]) => (
            <div className="ai-history-group" key={group}>
              <span className="ai-history-label">{group}</span>
              {groupChats.map((chat) => (
                <div className={`ai-chat-row ${chat.id === activeId ? "active" : ""}`} key={chat.id}>
                  {editingId === chat.id ? (
                    <input
                      autoFocus
                      value={editingTitle}
                      onChange={(event) => setEditingTitle(event.target.value)}
                      onBlur={saveTitle}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") saveTitle();
                        if (event.key === "Escape") setEditingId(null);
                      }}
                    />
                  ) : (
                    <button className="ai-chat-select" onClick={() => setActiveId(chat.id)}>
                      <MessageSquarePlus size={14} />
                      <span>{chat.title}</span>
                    </button>
                  )}
                  <div className="ai-chat-actions">
                    <button
                      onClick={() => {
                        setEditingId(chat.id);
                        setEditingTitle(chat.title);
                      }}
                      aria-label={`Rename ${chat.title}`}
                      title="Rename chat"
                    >
                      <Pencil size={12} />
                    </button>
                    <button onClick={() => setDeleteId(chat.id)} aria-label={`Delete ${chat.title}`} title="Delete chat">
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ))}
          {chats.length === 0 && (
            <div className="ai-empty-history">
              <MessageSquarePlus size={18} />
              <span>No saved chats yet.</span>
            </div>
          )}
        </div>
        <div className="ai-history-footer">
          <ShieldCheck size={14} />
          <span>Chats stay in this session</span>
        </div>
      </aside>

      <section className="ai-conversation">
        <div className="ai-page-header">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-line" /> GROUNDED DOCUMENT ANALYSIS
            </div>
            <h1>
              Ask your contract <span className="lime-dot">anything.</span>
            </h1>
            <p>
              Answers are grounded in <strong>{documentData.documentName}</strong> with clause citations and graph traversal.
            </p>
          </div>
          <div className="ai-status">
            <i /> Analyzer live
          </div>
        </div>
        <div className="ai-chat-panel panel">
          <div className="ai-chat-toolbar">
            <div className="ai-chat-heading">
              <div className="ai-bot-icon">
                <Bot size={17} />
              </div>
              <div>
                <strong>{activeChat?.title ?? "New contract chat"}</strong>
                <span>{documentData.documentName} · {documentData.clauses?.length || 0} clauses indexed</span>
              </div>
            </div>
          </div>
          <div className="ai-messages">
            {activeChat?.messages.length ? (
              <>
                {activeChat.messages.map((message, index) => (
                  <div className={`ai-message ${message.role}`} key={`${message.role}-${index}`}>
                    <div className="ai-message-avatar">{message.role === "assistant" ? <Sparkles size={13} /> : "YOU"}</div>
                    <div>
                      <span className="ai-message-label">{message.role === "assistant" ? "LEGALLENS" : "YOU"}</span>
                      {message.role === "assistant" && message.evidenceAssessment && (
                        <div
                          style={{
                            marginBottom: "8px",
                            padding: "6px 10px",
                            borderRadius: "6px",
                            fontSize: "11.5px",
                            border: `1px solid ${
                              message.evidenceAssessment.confidence === "CONTRADICTED"
                                ? "rgba(224,100,90,.4)"
                                : message.evidenceAssessment.insufficientEvidence || message.evidenceAssessment.confidence === "MIXED"
                                ? "rgba(255,209,102,.35)"
                                : "rgba(143,191,114,.3)"
                            }`,
                            background:
                              message.evidenceAssessment.confidence === "CONTRADICTED"
                                ? "rgba(224,100,90,.1)"
                                : message.evidenceAssessment.insufficientEvidence || message.evidenceAssessment.confidence === "MIXED"
                                ? "rgba(255,209,102,.08)"
                                : "rgba(143,191,114,.08)",
                            color:
                              message.evidenceAssessment.confidence === "CONTRADICTED"
                                ? "#ff9c92"
                                : message.evidenceAssessment.insufficientEvidence || message.evidenceAssessment.confidence === "MIXED"
                                ? "#f5d78a"
                                : "#a9e088",
                          }}
                        >
                          <strong>{message.evidenceAssessment.confidence.replace(/_/g, " ")}</strong> — {message.evidenceAssessment.note}
                        </div>
                      )}
                      <p>{message.text}</p>
                      {message.role === "assistant" && message.citations && message.citations.length > 0 && (
                        <div className="ai-citations">
                          {message.citations.map((c, idx) => (
                            <span key={idx} title={c.snippet || ""}>
                              <FileText size={12} /> {(c.clauseId || "Clause").replaceAll("_", " ")} · P. {c.page ?? "?"}
                              {c.claimStatus ? ` · ${c.claimStatus}` : ""}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {isSending && (
                  <div className="ai-message assistant">
                    <div className="ai-message-avatar">
                      <Loader2 size={14} className="animate-spin" />
                    </div>
                    <div>
                      <span className="ai-message-label">LEGALLENS</span>
                      <p>Searching clause vectors and checking connected obligations…</p>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="ai-welcome">
                <div className="ai-welcome-orb">
                  <Sparkles size={22} />
                </div>
                <h2>Start a grounded conversation.</h2>
                <p>Ask about a deadline, a fee, a right, or any sentence that feels unclear.</p>
                <div className="ai-prompts">
                  <button onClick={() => setPrompt("What happens if I leave before the lease ends?")}>
                    Early exit scenario <ArrowIcon />
                  </button>
                  <button onClick={() => setPrompt("When do I get my deposit back?")}>
                    Deposit timeline <ArrowIcon />
                  </button>
                  <button onClick={() => setPrompt("Which clauses are biased or carry penalties?")}>
                    Bias check <ArrowIcon />
                  </button>
                </div>
              </div>
            )}
          </div>
          <form className="ai-composer" onSubmit={sendPrompt}>
            <Input
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="Ask about your agreement…"
              aria-label="Ask the AI Analyzer"
              disabled={isSending}
            />
            <Button type="submit" size="icon" className="ai-send" aria-label="Send message" disabled={isSending || !prompt.trim()}>
              {isSending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            </Button>
          </form>
          <div className="ai-composer-note">
            <Check size={13} /> Answers cite the clauses they use · Grounded in the active session document
          </div>
        </div>
      </section>

      {deleteId && (
        <div className="ai-delete-backdrop" role="dialog" aria-modal="true" aria-labelledby="delete-chat-title">
          <div className="ai-delete-dialog">
            <button className="modal-close" onClick={() => setDeleteId(null)} aria-label="Close">
              <X size={16} />
            </button>
            <div className="ai-delete-icon">
              <Trash2 size={17} />
            </div>
            <h2 id="delete-chat-title">Delete this chat?</h2>
            <p>This removes the conversation and its name from this session.</p>
            <div className="ai-delete-actions">
              <button className="secondary-button" onClick={() => setDeleteId(null)}>
                Keep chat
              </button>
              <button className="delete-button" onClick={deleteChat}>
                Delete chat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ArrowIcon() {
  return <span className="ai-prompt-arrow">→</span>;
}
