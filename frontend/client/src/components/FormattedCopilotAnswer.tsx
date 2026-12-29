import React from "react";
import { ShieldCheck, FileText, CheckCircle2, ChevronRight, AlertCircle } from "lucide-react";

interface EvidenceAssessment {
  confidence: string;
  insufficientEvidence: boolean;
  verifiedCount: number;
  partialCount: number;
  contradictedCount: number;
  unverifiedCount: number;
  note: string;
}

interface ClaimCheck {
  text: string;
  status: string;
  supportedBySource: boolean;
  matchedClauseId: string | null;
  contradictions?: string[];
}

interface FormattedCopilotAnswerProps {
  answer: string;
  citations?: Array<{ clauseId: string; page: number; snippet?: string; claimStatus?: string; evidenceStatus?: string }>;
  evidenceAssessment?: EvidenceAssessment;
  claims?: ClaimCheck[];
  onSelectClause?: (clauseId: string) => void;
}

export const FormattedCopilotAnswer: React.FC<FormattedCopilotAnswerProps> = ({
  answer,
  citations = [],
  evidenceAssessment,
  claims = [],
  onSelectClause,
}) => {
  if (!answer) return null;

  // Render formatted text with bold, currency, and clickable clause pills
  const formatInlineText = (text: string) => {
    // Split by citations [Clause XX (Page YY)] or [CLAUSE_XX (p. YY)]
    const citationRegex = /\[(CLAUSE_?\d+|Clause\s*\d+|Cl\.\s*\d+)[^\]]*\]/gi;
    const parts = text.split(citationRegex);

    return parts.map((part, index) => {
      // Check if this part matches a clause citation
      const match = part.match(/^(?:CLAUSE_?|Clause\s*|Cl\.\s*)(\d+)/i);
      if (match) {
        const num = match[1].padStart(2, "0");
        const clauseId = `CLAUSE_${num}`;
        return (
          <button
            key={index}
            type="button"
            className="copilot-inline-pill"
            onClick={() => onSelectClause && onSelectClause(clauseId)}
            title={`View Clause ${num}`}
          >
            <FileText size={10} className="pill-icon" />
            <span>Clause {num}</span>
          </button>
        );
      }

      // Format bold markdown and currency amounts
      return (
        <span key={index}>
          {formatBoldAndCurrency(part)}
        </span>
      );
    });
  };

  const formatBoldAndCurrency = (text: string) => {
    // Split by **bold**
    const boldParts = text.split(/\*\*(.*?)\*\*/g);
    return boldParts.map((bPart, bIdx) => {
      // Odd indices are bold text
      if (bIdx % 2 === 1) {
        return (
          <strong key={bIdx} className="copilot-strong-text">
            {formatCurrencyTokens(bPart)}
          </strong>
        );
      }
      return <React.Fragment key={bIdx}>{formatCurrencyTokens(bPart)}</React.Fragment>;
    });
  };

  const formatCurrencyTokens = (text: string) => {
    // Highlight Rupee amounts (e.g. ₹25,000)
    const currencyRegex = /(₹[\d,]+(?:\.\d+)?)/g;
    const parts = text.split(currencyRegex);
    return parts.map((currPart, cIdx) => {
      if (currPart.startsWith("₹")) {
        return (
          <span key={cIdx} className="copilot-currency-badge">
            {currPart}
          </span>
        );
      }
      return currPart;
    });
  };

  // Parse markdown lines into structured semantic sections
  const lines = answer.split("\n");
  const sections: React.ReactNode[] = [];

  let currentBullets: string[] = [];
  let isInsideRecommendation = false;
  let recBullets: string[] = [];

  const flushBullets = () => {
    if (currentBullets.length > 0) {
      const listItems = [...currentBullets];
      currentBullets = [];
      sections.push(
        <ul key={`ul-${sections.length}`} className="copilot-bullet-list">
          {listItems.map((item, idx) => (
            <li key={idx} className="copilot-bullet-item">
              <span className="copilot-bullet-dot" />
              <div className="copilot-bullet-content">{formatInlineText(item)}</div>
            </li>
          ))}
        </ul>
      );
    }
  };

  const flushRecommendation = () => {
    if (recBullets.length > 0) {
      const items = [...recBullets];
      recBullets = [];
      sections.push(
        <div key={`rec-${sections.length}`} className="copilot-recommendation-card">
          <div className="rec-card-header">
            <div className="rec-icon-box">
              <ShieldCheck size={16} />
            </div>
            <div>
              <span className="rec-kicker">Recommended Action Plan</span>
              <h4>Bottom-Line Operational Advice</h4>
            </div>
          </div>
          <div className="rec-card-body">
            {items.map((item, idx) => (
              <div key={idx} className="rec-step-item">
                <span className="rec-step-num">{idx + 1}</span>
                <div className="rec-step-text">{formatInlineText(item)}</div>
              </div>
            ))}
          </div>
        </div>
      );
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    // Check for divider
    if (rawLine === "---" || rawLine === "***" || rawLine === "___") {
      flushBullets();
      if (isInsideRecommendation) {
        flushRecommendation();
        isInsideRecommendation = false;
      }
      continue;
    }

    // Check for recommendation heading
    if (
      rawLine.toLowerCase().includes("bottom-line operational recommendation") ||
      rawLine.toLowerCase().includes("operational recommendation") ||
      rawLine.toLowerCase().includes("recommended action")
    ) {
      flushBullets();
      isInsideRecommendation = true;
      continue;
    }

    // Check for other markdown headings
    if (rawLine.startsWith("#")) {
      flushBullets();
      if (isInsideRecommendation) {
        flushRecommendation();
        isInsideRecommendation = false;
      }
      const headingText = rawLine.replace(/^#+\s*/, "");
      sections.push(
        <h4 key={`h4-${sections.length}`} className="copilot-section-heading">
          {formatInlineText(headingText)}
        </h4>
      );
      continue;
    }

    // Check for bullet items (*, -, or 1., 2.)
    const bulletMatch = rawLine.match(/^(?:[-*•]|\d+\.)\s+(.*)/);
    if (bulletMatch) {
      const itemText = bulletMatch[1];
      if (isInsideRecommendation) {
        recBullets.push(itemText);
      } else {
        currentBullets.push(itemText);
      }
      continue;
    }

    // Ordinary paragraph / direct answer
    if (isInsideRecommendation) {
      recBullets.push(rawLine);
    } else {
      flushBullets();
      // If it's the very first paragraph, render as prominent executive answer
      const isLead = sections.length === 0;
      sections.push(
        <p
          key={`p-${sections.length}`}
          className={isLead ? "copilot-lead-answer" : "copilot-paragraph"}
        >
          {formatInlineText(rawLine)}
        </p>
      );
    }
  }

  flushBullets();
  if (isInsideRecommendation) {
    flushRecommendation();
  }

  const confidence = evidenceAssessment?.confidence || "";
  const isContradicted = confidence === "CONTRADICTED" || (evidenceAssessment?.contradictedCount ?? 0) > 0;
  const isInsufficient = evidenceAssessment?.insufficientEvidence || confidence === "INSUFFICIENT_EVIDENCE";
  const isMixed = confidence === "MIXED";

  return (
    <div className="copilot-formatted-container">
      {evidenceAssessment && (
        <div
          style={{
            marginBottom: "12px",
            padding: "9px 12px",
            borderRadius: "8px",
            fontSize: "12px",
            lineHeight: 1.45,
            display: "flex",
            alignItems: "center",
            gap: "8px",
            border: `1px solid ${
              isContradicted
                ? "rgba(224,100,90,.42)"
                : isInsufficient || isMixed
                ? "rgba(255,209,102,.38)"
                : "rgba(143,191,114,.35)"
            }`,
            background: isContradicted
              ? "rgba(224,100,90,.1)"
              : isInsufficient || isMixed
              ? "rgba(255,209,102,.08)"
              : "rgba(143,191,114,.08)",
            color: isContradicted ? "#ff9c92" : isInsufficient || isMixed ? "#f5d78a" : "#a9e088",
          }}
        >
          {isContradicted || isInsufficient || isMixed ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
          <span>
            <strong>{confidence.replace(/_/g, " ")}</strong> — {evidenceAssessment.note}
          </span>
        </div>
      )}
      {sections}
      {Array.isArray(claims) && claims.some((c) => c.status === "CONTRADICTED" || c.status === "UNVERIFIED") && (
        <div
          style={{
            marginTop: "12px",
            paddingTop: "10px",
            borderTop: "1px solid rgba(255,255,255,0.08)",
            fontSize: "11.5px",
            color: "#b7bcb2",
          }}
        >
          <strong style={{ color: "#dce2d5", display: "block", marginBottom: "6px" }}>
            Claim-level verification notices:
          </strong>
          {claims
            .filter((c) => c.status === "CONTRADICTED" || c.status === "UNVERIFIED")
            .slice(0, 4)
            .map((c, idx) => (
              <div key={idx} style={{ marginBottom: "4px", display: "flex", gap: "6px", alignItems: "flex-start" }}>
                <span
                  style={{
                    fontFamily: '"DM Mono", monospace',
                    fontSize: "10px",
                    padding: "1px 5px",
                    borderRadius: "4px",
                    background: c.status === "CONTRADICTED" ? "rgba(224,100,90,.18)" : "rgba(255,209,102,.15)",
                    color: c.status === "CONTRADICTED" ? "#ff9c92" : "#f5d78a",
                    flexShrink: 0,
                  }}
                >
                  {c.status}
                </span>
                <span>{c.text}</span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
};

export default FormattedCopilotAnswer;
