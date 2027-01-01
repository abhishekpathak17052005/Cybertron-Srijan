import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  Bot,
  CheckCircle2,
  FileText,
  Fingerprint,
  FolderOpen,
  GitCompareArrows,
  Languages,
  LayoutDashboard,
  Loader2,
  LogOut,
  Network,
  PenLine,
  Scale,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Users,
} from "lucide-react";
import AIAnalyzer from "./pages/AIAnalyzer";
import Auth from "./pages/Auth";
import ClauseGraph from "./pages/ClauseGraph";
import ClauseIntelligence from "./pages/ClauseIntelligence";
import Compliance from "./pages/Compliance";
import ContractComparison from "./pages/ContractComparison";
import Documents from "./pages/Documents";
import Forensics from "./pages/Forensics";
import Home from "./pages/Home";
import KnowledgeGraph from "./pages/KnowledgeGraph";
import Landing from "./pages/Landing";
import Multilingual from "./pages/Multilingual";
import Negotiation from "./pages/Negotiation";
import Reminders from "./pages/Reminders";
import ReviewWorkspace from "./pages/ReviewWorkspace";
import Settings from "./pages/Settings";
import VerifyEmail from "./pages/VerifyEmail";
import ErrorBoundary from "./components/ErrorBoundary";
import IngestionWorkflowAnimation from "./components/IngestionWorkflowAnimation";
import { DocumentProvider, useDocument } from "./contexts/DocumentContext";
import { AUTH_TOKEN_KEY, AUTH_USER_KEY, clearClientSession, fetchCurrentUser, logoutAccount } from "./services/api";

const navItems = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Documents", icon: FolderOpen },
  { label: "Clause intelligence", icon: FileText },
  { label: "Clause graph", icon: Network },
  { label: "Knowledge graph", icon: Network },
  { label: "Comparison", icon: GitCompareArrows },
  { label: "Compliance", icon: Scale },
  { label: "Forensics", icon: Fingerprint },
  { label: "Negotiation", icon: PenLine },
  { label: "Multilingual", icon: Languages },
  { label: "Review workspace", icon: Users },
];

// Strictly restricted to dev server only — impossible to bypass auth in production builds
const AUTH_ENABLED = !(import.meta.env.DEV && import.meta.env.VITE_AUTH_DISABLED === "true");

const DEFAULT_GUEST_PROFILE = {
  id: "local_guest",
  name: "Local User",
  email: "guest@legallens.local",
};

function AppContent() {
  const {
    documentData,
    isAnalyzing,
    uploadProgress,
    uploadStage,
    uploadError,
    tasks,
    uploadDocument,
    loadSession,
    clearActiveDocumentState,
  } = useDocument();

  const [compareIds, setCompareIds] = useState<{ a: string; b: string }>({ a: "", b: "" });

  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  const [activeNav, setActiveNav] = useState(() => {
    const path = window.location.pathname;
    if (path === "/documents") return "Documents";
    if (path === "/clause-intelligence") return "Clause intelligence";
    if (path === "/clause-graph") return "Clause graph";
    if (path === "/knowledge-graph") return "Knowledge graph";
    if (path === "/comparison") return "Comparison";
    if (path === "/compliance") return "Compliance";
    if (path === "/forensics") return "Forensics";
    if (path === "/negotiation") return "Negotiation";
    if (path === "/multilingual") return "Multilingual";
    if (path === "/review-workspace") return "Review workspace";
    if (path === "/reminders") return "Reminders";
    if (path === "/settings") return "Settings";
    if (path === "/ai-analyzer") return "AI Analyzer";
    return "Overview";
  });
  const [showUpload, setShowUpload] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [userProfile, setUserProfile] = useState<{ id?: string; name: string; email: string } | null>(() => {
    if (!AUTH_ENABLED) return DEFAULT_GUEST_PROFILE;
    try {
      const token = localStorage.getItem(AUTH_TOKEN_KEY);
      const saved = localStorage.getItem(AUTH_USER_KEY);
      if (token && saved) return JSON.parse(saved);
    } catch {
      // ignore invalid cache
    }
    return null;
  });
  const [recipientEmail, setRecipientEmail] = useState(userProfile?.email || "");
  const [redactPii, setRedactPii] = useState(true);
  const [allowUnredactedImageAI, setAllowUnredactedImageAI] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Verify existing auth token against backend on load (when auth is enabled)
  useEffect(() => {
    if (!AUTH_ENABLED) return;
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!token) return;
    fetchCurrentUser()
      .then((res) => {
        if (res?.success && res?.user) {
          setUserProfile(res.user);
          setRecipientEmail(res.user.email || "");
          localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
        }
      })
      .catch(() => {
        clearClientSession();
        setUserProfile(null);
      });
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      setCurrentPath(path);
      if (path === "/documents") setActiveNav("Documents");
      else if (path === "/clause-intelligence") setActiveNav("Clause intelligence");
      else if (path === "/clause-graph") setActiveNav("Clause graph");
      else if (path === "/knowledge-graph") setActiveNav("Knowledge graph");
      else if (path === "/comparison") setActiveNav("Comparison");
      else if (path === "/compliance") setActiveNav("Compliance");
      else if (path === "/forensics") setActiveNav("Forensics");
      else if (path === "/negotiation") setActiveNav("Negotiation");
      else if (path === "/multilingual") setActiveNav("Multilingual");
      else if (path === "/review-workspace") setActiveNav("Review workspace");
      else if (path === "/reminders") setActiveNav("Reminders");
      else if (path === "/settings") setActiveNav("Settings");
      else if (path === "/ai-analyzer") setActiveNav("AI Analyzer");
      else if (path === "/workspace") setActiveNav("Overview");
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigate = (label: string) => {
    const nextPath = label === "Overview" ? "/workspace" : `/${label.toLowerCase().replaceAll(" ", "-")}`;
    setActiveNav(label);
    setCurrentPath(nextPath);
    window.history.pushState({}, "", nextPath);
  };

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragOver(false);
    setSelectedFile(event.dataTransfer.files[0] ?? null);
  };

  const isSelectedFileImage = Boolean(
    selectedFile &&
      (selectedFile.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|tiff|bmp)$/i.test(selectedFile.name))
  );

  const startAnalysis = async () => {
    if (!selectedFile) return;
    const success = await uploadDocument(
      selectedFile,
      recipientEmail,
      redactPii,
      isSelectedFileImage ? allowUnredactedImageAI : false
    );
    if (success) {
      setTimeout(() => {
        setShowUpload(false);
        setSelectedFile(null);
        setAllowUnredactedImageAI(false);
        navigate("Overview");
      }, 700);
    }
  };

  const userInitials = userProfile?.name
    ? userProfile.name
        .split(" ")
        .map((n: string) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2) || "LL"
    : "LL";

  const handleAuthLogin = (user: { id?: string; name: string; email: string }) => {
    clearActiveDocumentState();
    setUserProfile(user);
    setRecipientEmail(user.email || "");
    setCurrentPath("/workspace");
    setActiveNav("Overview");
    window.history.pushState({}, "", "/workspace");
  };

  const handleLogout = async () => {
    await logoutAccount();
    clearActiveDocumentState();
    setUserProfile(null);
    setCurrentPath("/login");
    window.history.pushState({}, "", "/login");
  };

  const handleRouteNavigate = (path: string) => {
    setCurrentPath(path);
    window.history.pushState({}, "", path);
  };

  if (currentPath === "/") return <Landing onNavigate={handleRouteNavigate} />;
  if (currentPath === "/verify-email") {
    return (
      <VerifyEmail
        onNavigate={handleRouteNavigate}
        onUserUpdated={(updated) => {
          setUserProfile(updated);
          setRecipientEmail(updated.email || "");
        }}
      />
    );
  }
  if (AUTH_ENABLED) {
    if (currentPath === "/login") return <Auth mode="login" onNavigate={handleRouteNavigate} onLogin={handleAuthLogin} />;
    if (currentPath === "/register") return <Auth mode="register" onNavigate={handleRouteNavigate} onLogin={handleAuthLogin} />;

    // Protected routes: require authenticated user session
    const hasToken = Boolean(localStorage.getItem(AUTH_TOKEN_KEY));
    if (!userProfile || !hasToken) {
      return <Auth mode="login" onNavigate={handleRouteNavigate} onLogin={handleAuthLogin} />;
    }
  }

  const page =
    activeNav === "AI Analyzer"
      ? <AIAnalyzer />
      : activeNav === "Documents"
        ? (
          <Documents
            activeSessionId={documentData.sessionId}
            onUpload={() => setShowUpload(true)}
            onOpenSession={async (sid) => {
              const ok = await loadSession(sid);
              if (ok) navigate("Overview");
            }}
            onCompareSessions={(a, b) => {
              setCompareIds({ a, b });
              navigate("Comparison");
            }}
            onPurgedActive={clearActiveDocumentState}
          />
        )
        : activeNav === "Comparison"
          ? <ContractComparison initialA={compareIds.a} initialB={compareIds.b} />
          : activeNav === "Compliance"
            ? <Compliance onUpload={() => setShowUpload(true)} />
            : activeNav === "Forensics"
              ? <Forensics onUpload={() => setShowUpload(true)} />
              : activeNav === "Negotiation"
                ? <Negotiation onUpload={() => setShowUpload(true)} />
                : activeNav === "Multilingual"
                  ? <Multilingual onUpload={() => setShowUpload(true)} />
                  : activeNav === "Review workspace"
                    ? <ReviewWorkspace />
                    : activeNav === "Clause intelligence"
                  ? <ClauseIntelligence />
                  : activeNav === "Clause graph"
                    ? <ClauseGraph />
                    : activeNav === "Knowledge graph"
                      ? <KnowledgeGraph />
                      : activeNav === "Reminders"
                      ? <Reminders />
                      : activeNav === "Settings"
                        ? <Settings />
                        : <Home onUpload={() => setShowUpload(true)} />;

  const pendingTasksCount = tasks.filter((task) => task.status !== "COMPLETED").length;
  const graphNodeCount = documentData.dag?.nodes?.length || 24;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark"><ShieldCheck size={17} strokeWidth={2.4} /></div>
          <div>
            <span className="brand-name">LegalLens</span>
            <span className="brand-subtitle">Contract intelligence</span>
          </div>
        </div>

        <nav className="main-nav" aria-label="Main navigation">
          <span className="nav-section-label">Workspace</span>
          {navItems.map(({ label, icon: Icon }) => (
            <button key={label} className={`nav-item ${activeNav === label ? "active" : ""}`} onClick={() => navigate(label)}>
              <Icon size={17} strokeWidth={1.9} />
              <span>{label}</span>
              {label === "Clause graph" && <span className="nav-count">{graphNodeCount}</span>}
            </button>
          ))}
          <span className="nav-section-label nav-section-spaced">Tools</span>
          <button className={`nav-item ${activeNav === "AI Analyzer" ? "active" : ""}`} onClick={() => navigate("AI Analyzer")}>
            <Bot size={17} strokeWidth={1.9} />
            <span>AI Analyzer</span>
          </button>
          <button className="nav-item" onClick={() => setShowUpload(true)}>
            <UploadCloud size={17} strokeWidth={1.9} />
            <span>Analyze document</span>
          </button>
          <button className={`nav-item ${activeNav === "Reminders" ? "active" : ""}`} onClick={() => navigate("Reminders")}>
            <Bell size={17} strokeWidth={1.9} />
            <span>Reminders</span>
            {pendingTasksCount > 0 && <span className="nav-dot" />}
          </button>
        </nav>

        <div className="sidebar-bottom">
          <div className="privacy-note">
            <ShieldCheck size={14} />
            <span>Zero-disk · 24h TTL</span>
          </div>
          <button className={`nav-item settings-item ${activeNav === "Settings" ? "active" : ""}`} onClick={() => navigate("Settings")}>
            <Settings2 size={17} strokeWidth={1.9} />
            <span>Settings</span>
          </button>
          <div className="user-row">
            <div className="user-avatar">{userInitials}</div>
            <div className="user-copy">
              <strong>{userProfile?.name || "Local User"}</strong>
              <span>{userProfile?.email || "guest@legallens.local"}</span>
            </div>
            {AUTH_ENABLED && (
              <button
                className="icon-button"
                style={{ width: "30px", height: "30px" }}
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut size={14} />
              </button>
            )}
          </div>
        </div>
      </aside>

      <main className="main-canvas">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span className="breadcrumb-slash">/</span>
            <strong>{activeNav}</strong>
          </div>
          <div className="topbar-actions">
            <button className="search-trigger" onClick={() => navigate("Clause intelligence")}>
              <Search size={15} />
              <span>Search clauses…</span>
            </button>
            <button className="icon-button" aria-label="Notifications" onClick={() => navigate("Reminders")}>
              <Bell size={17} />
              {pendingTasksCount > 0 && <span className="notification-pip" />}
            </button>
          </div>
        </header>
        {page}
      </main>

      {showUpload && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="upload-title" onClick={() => !isAnalyzing && setShowUpload(false)}>
          <div className="upload-modal" onClick={(event) => event.stopPropagation()}>
            {!isAnalyzing && (
              <button className="modal-close" onClick={() => setShowUpload(false)} aria-label="Close">×</button>
            )}
            <div className="modal-eyebrow"><Sparkles size={14} /> In-Memory Ingestion Pipeline</div>
            <h2 id="upload-title">Bring a contract into focus.</h2>
            <p>Drop a PDF, DOCX, or image here. Your document stays strictly in RAM buffer and is automatically purged after the session.</p>
            <input type="file" ref={fileInputRef} className="file-input" accept=".pdf,.docx,.doc,.png,.jpg,.jpeg,.txt" onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)} />
            <button type="button" className={`dropzone ${isDragOver ? "dragover" : ""}`} style={isAnalyzing ? { cursor: "default", padding: "18px 20px", alignItems: "stretch" } : undefined} onDragOver={(event) => { event.preventDefault(); setIsDragOver(true); }} onDragLeave={() => setIsDragOver(false)} onDrop={handleDrop} onClick={() => !isAnalyzing && fileInputRef.current?.click()}>
              {isAnalyzing ? (
                <IngestionWorkflowAnimation
                  progress={uploadProgress}
                  stageLabel={uploadStage || "Processing..."}
                  fileName={selectedFile?.name}
                />
              ) : selectedFile ? (
                <>
                  <CheckCircle2 size={30} className="upload-success" />
                  <strong>{selectedFile.name}</strong>
                  <span>{(selectedFile.size / 1024).toFixed(1)} KB · Ready to analyze</span>
                </>
              ) : (
                <>
                  <UploadCloud size={28} />
                  <strong>Drop your document here</strong>
                  <span>PDF, DOCX, PNG or JPG · max 25 MB</span>
                </>
              )}
            </button>
            <label className="upload-email-label">
              Notification email
              <input type="email" value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} disabled={isAnalyzing} />
            </label>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "9px",
                marginTop: "14px",
                fontSize: "13px",
                color: "#c5cbbf",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={redactPii}
                onChange={(e) => setRedactPii(e.target.checked)}
                disabled={isAnalyzing}
                style={{ width: "16px", height: "16px", accentColor: "var(--lime)" }}
              />
              <span>Redact PII (Aadhaar, PAN, Phone, Email) before AI scan</span>
            </label>
            {isSelectedFileImage && redactPii && (
              <label
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "9px",
                  marginTop: "10px",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid rgba(255, 209, 102, 0.35)",
                  background: "rgba(255, 209, 102, 0.08)",
                  fontSize: "12px",
                  lineHeight: 1.45,
                  color: "#f2d68b",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={allowUnredactedImageAI}
                  onChange={(e) => setAllowUnredactedImageAI(e.target.checked)}
                  disabled={isAnalyzing}
                  style={{ width: "15px", height: "15px", marginTop: "2px", accentColor: "var(--lime)" }}
                />
                <span>
                  I understand local pixel-level PII redaction is not yet supported for image scans. Allow sending this image to external vision AI for analysis.
                </span>
              </label>
            )}
            {uploadError && <div className="upload-error"><AlertCircle size={16} /><span>{uploadError}</span></div>}
            <div className="modal-footer">
              <span><ShieldCheck size={14} /> Zero persistent file storage</span>
              <div className="upload-actions">
                <button className="secondary-button" onClick={() => setShowUpload(false)} disabled={isAnalyzing}>Cancel</button>
                <button
                  className="lime-button"
                  onClick={startAnalysis}
                  disabled={!selectedFile || isAnalyzing || (isSelectedFileImage && redactPii && !allowUnredactedImageAI)}
                >
                  {isAnalyzing ? <><Loader2 size={15} className="animate-spin" /> Analyzing...</> : <><Sparkles size={15} /> Run Intelligence Scan</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DocumentProvider>
        <AppContent />
      </DocumentProvider>
    </ErrorBoundary>
  );
}
