import { Bell, CheckCircle2, Cpu, FileSearch, Loader2, Network, ShieldCheck } from "lucide-react";

type IngestionWorkflowAnimationProps = {
  progress: number;
  stageLabel: string;
  fileName?: string;
};

const WORKFLOW_STEPS = [
  {
    key: "ram",
    label: "RAM Buffer & Magic-Byte Shield",
    detail: "Zero-disk ingestion & file signature check",
    minProgress: 0,
    doneAt: 22,
    icon: ShieldCheck,
  },
  {
    key: "privacy",
    label: "PII Redaction & Injection Scan",
    detail: "Masking sensitive IDs before external AI",
    minProgress: 22,
    doneAt: 40,
    icon: FileSearch,
  },
  {
    key: "ai",
    label: "AI Clause & Risk Extraction",
    detail: "Structured clause parsing & obligations",
    minProgress: 40,
    doneAt: 68,
    icon: Cpu,
  },
  {
    key: "twin",
    label: "Evidence Proof & Digital Twin",
    detail: "Source cross-check, conflicts & clause DAG",
    minProgress: 68,
    doneAt: 90,
    icon: Network,
  },
  {
    key: "index",
    label: "Vector Index & Deadline Radar",
    detail: "768-dim embeddings & reminder scheduling",
    minProgress: 90,
    doneAt: 100,
    icon: Bell,
  },
];

export default function IngestionWorkflowAnimation({
  progress,
  stageLabel,
  fileName,
}: IngestionWorkflowAnimationProps) {
  const pct = Math.max(5, Math.min(100, Math.round(progress || 0)));

  return (
    <div
      style={{
        width: "100%",
        textAlign: "left",
        display: "grid",
        gap: "12px",
        padding: "4px 2px",
      }}
    >
      <style>{`
        @keyframes ll-shimmer {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(220%); }
        }
        @keyframes ll-pulse-ring {
          0% { box-shadow: 0 0 0 0 rgba(229, 138, 43, 0.45); }
          70% { box-shadow: 0 0 0 7px rgba(229, 138, 43, 0); }
          100% { box-shadow: 0 0 0 0 rgba(229, 138, 43, 0); }
        }
        @keyframes ll-flow-dash {
          to { background-position: 0 18px; }
        }
      `}</style>

      {/* Top status bar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
        <div style={{ minWidth: 0 }}>
          <strong style={{ display: "block", fontSize: "13.5px", color: "#eef2e8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {stageLabel || "Running intelligence pipeline..."}
          </strong>
          {fileName && (
            <span style={{ fontSize: "11px", color: "#9ba296", fontFamily: '"DM Mono", monospace' }}>
              {fileName} · Zero persistent file storage
            </span>
          )}
        </div>
        <span
          style={{
            fontFamily: '"DM Mono", monospace',
            fontSize: "13px",
            fontWeight: 600,
            color: "var(--lime)",
            flexShrink: 0,
          }}
        >
          {pct}%
        </span>
      </div>

      {/* Animated shimmer progress track */}
      <div
        style={{
          height: "6px",
          width: "100%",
          borderRadius: "999px",
          background: "rgba(255,255,255,0.08)",
          overflow: "hidden",
          position: "relative",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${pct}%`,
            borderRadius: "999px",
            background: "linear-gradient(90deg, #e58a2b 0%, #f5b95f 100%)",
            transition: "width 450ms cubic-bezier(0.22, 1, 0.36, 1)",
            position: "relative",
            overflow: "hidden",
          }}
        >
          <span
            style={{
              position: "absolute",
              inset: 0,
              width: "45%",
              background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.55), transparent)",
              animation: "ll-shimmer 1.4s ease-in-out infinite",
            }}
          />
        </div>
      </div>

      {/* Animated workflow steps */}
      <div style={{ display: "grid", gap: "2px", marginTop: "2px" }}>
        {WORKFLOW_STEPS.map((step, idx) => {
          const isDone = pct >= step.doneAt;
          const isActive = !isDone && pct >= step.minProgress;
          const Icon = step.icon;
          const isLast = idx === WORKFLOW_STEPS.length - 1;

          return (
            <div key={step.key} style={{ display: "flex", gap: "11px", alignItems: "flex-start" }}>
              {/* Icon node + animated vertical connector */}
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "26px", flexShrink: 0 }}>
                <div
                  style={{
                    width: "26px",
                    height: "26px",
                    borderRadius: "999px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: `1px solid ${
                      isDone
                        ? "rgba(143, 191, 114, 0.55)"
                        : isActive
                        ? "rgba(229, 138, 43, 0.8)"
                        : "rgba(255,255,255,0.12)"
                    }`,
                    background: isDone
                      ? "rgba(143, 191, 114, 0.14)"
                      : isActive
                      ? "rgba(229, 138, 43, 0.18)"
                      : "rgba(255,255,255,0.03)",
                    color: isDone ? "#a9e088" : isActive ? "#f5b95f" : "#6f766c",
                    animation: isActive ? "ll-pulse-ring 1.6s ease-out infinite" : "none",
                    transition: "all 300ms ease",
                  }}
                >
                  {isDone ? (
                    <CheckCircle2 size={14} />
                  ) : isActive ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Icon size={12} />
                  )}
                </div>
                {!isLast && (
                  <div
                    style={{
                      width: "2px",
                      height: "14px",
                      margin: "2px 0",
                      borderRadius: "2px",
                      background: isDone
                        ? "rgba(143, 191, 114, 0.45)"
                        : isActive
                        ? "repeating-linear-gradient(to bottom, #e58a2b 0px, #e58a2b 5px, transparent 5px, transparent 9px)"
                        : "rgba(255,255,255,0.08)",
                      backgroundSize: "2px 18px",
                      animation: isActive ? "ll-flow-dash 0.7s linear infinite" : "none",
                    }}
                  />
                )}
              </div>

              {/* Step text */}
              <div
                style={{
                  paddingTop: "2px",
                  opacity: isDone || isActive ? 1 : 0.48,
                  transition: "opacity 250ms ease",
                }}
              >
                <div
                  style={{
                    fontSize: "12.5px",
                    fontWeight: isActive ? 600 : 500,
                    color: isDone ? "#d7ebd0" : isActive ? "#f7e3c3" : "#9ba296",
                    lineHeight: 1.25,
                  }}
                >
                  {step.label}
                </div>
                <div style={{ fontSize: "11px", color: "#7f867b", lineHeight: 1.3 }}>
                  {isDone ? "Completed" : isActive ? step.detail : "Queued"}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
