/**
 * Contract Digital Twin & Clause Conflict Detection Engine (LegalLens 2.0 Phase 3)
 *
 * Converts extracted clauses into a deterministic, evidence-backed computational model
 * with executable rules, typed reasoning edges, and contradiction detection.
 *
 * Principles:
 * - Zero fabricated numbers or defaults: only values extracted directly from clause text.
 * - Every rule & conflict references its exact source clause ID, page, and evidence status.
 */

const DAY_WORD_MAP = {
  fifteen: 15,
  thirty: 30,
  fortyfive: 45,
  "forty-five": 45,
  sixty: 60,
  ninety: 90,
  "one hundred twenty": 120,
};

function parseAmountNumeric(raw = "") {
  const cleaned = String(raw).replace(/[^0-9.]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function extractAmounts(text = "") {
  const results = [];
  const rupeeRe = /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/gi;
  let m;
  while ((m = rupeeRe.exec(text)) !== null) {
    const numeric = parseAmountNumeric(m[1]);
    if (numeric !== null) {
      results.push({ raw: `₹${m[1]}`, value: numeric, currency: "INR" });
    }
  }
  return results;
}

function extractDayWindows(text = "") {
  const results = [];
  const numRe = /\b(\d{1,3})\s*(?:-\s*)?(?:calendar\s+|working\s+|business\s+)?days?\b/gi;
  let m;
  while ((m = numRe.exec(text)) !== null) {
    const days = Number(m[1]);
    if (days >= 1 && days <= 365) {
      results.push({ days, matched: m[0].trim() });
    }
  }

  const lower = text.toLowerCase();
  for (const [word, days] of Object.entries(DAY_WORD_MAP)) {
    const wordRe = new RegExp(`\\b${word}\\s+days?\\b`, "i");
    if (wordRe.test(lower) && !results.some((r) => r.days === days)) {
      results.push({ days, matched: `${word} days` });
    }
  }

  return results;
}

function classifyClauseKind(clause) {
  const combined = `${clause.title || ""} ${clause.category || ""} ${clause.clauseText || clause.text || ""}`.toLowerCase();
  if (/(early\s+exit|liquidated\s+damages|penalty|forfeit|fine|breach\s+fee)/.test(combined)) return "penalty";
  if (/(security\s+deposit|deposit\s+return|deposit\s+refund)/.test(combined)) return "deposit";
  if (/(termination|notice\s+period|terminate|vacat|exit)/.test(combined)) return "termination_notice";
  if (/(refund|deposit)/.test(combined)) return "deposit";
  if (/(monthly\s+rent|rent\s+payment|license\s+fee)/.test(combined)) return "rent";
  if (/(renewal|renew|extend|extension)/.test(combined)) return "renewal";
  if (/(dispute|arbitration|jurisdiction|governing\s+law)/.test(combined)) return "dispute";
  return "general";
}

function detectRelationHints(text = "") {
  const lower = text.toLowerCase();
  const hints = [];
  if (/\bnotwithstanding\b|\bshall prevail over\b|\boverrides?\b|\bin supersession of\b/.test(lower)) {
    hints.push("OVERRIDES");
  }
  if (/\bexcept\s+as\s+provided\b|\bsubject\s+to\b|\bunless\s+otherwise\b/.test(lower)) {
    hints.push("EXCEPTION_TO");
  }
  if (/\btriggers?\b|\bshall\s+incur\b|\bresult\s+in\b|\bliab(?:le|ility)\s+to\s+pay\b/.test(lower)) {
    hints.push("TRIGGERS");
  }
  return hints;
}

/**
 * Build the Contract Digital Twin from extracted (optionally evidence-verified) clauses.
 */
export function buildContractDigitalTwin(clauses = [], metadata = {}) {
  const safeClauses = Array.isArray(clauses) ? clauses : [];

  const rules = [];
  const noticeWindows = [];
  const depositRefundWindows = [];
  const penaltyAmounts = [];
  const rentAmounts = [];
  const depositAmounts = [];
  const reasoningEdges = [];
  const conflicts = [];

  for (const clause of safeClauses) {
    const id = clause.clauseId || clause.id || "UNKNOWN";
    const text = clause.clauseText || clause.text || "";
    const page = clause.evidence?.verifiedPage ?? clause.pageNumber ?? clause.page ?? null;
    const evidenceStatus = clause.evidence?.status || "UNVERIFIED";
    const kind = classifyClauseKind(clause);
    const amounts = extractAmounts(text);
    const dayWindows = extractDayWindows(text);
    const hints = detectRelationHints(text);

    rules.push({
      id: `rule_${id}`,
      sourceClauseId: id,
      title: clause.title || id,
      kind,
      page,
      evidenceStatus,
      dayWindows,
      amounts,
      relationHints: hints,
      excerpt: clause.evidence?.excerpt || text.slice(0, 220),
    });

    if (kind === "termination_notice" || (text.toLowerCase().includes("notice") && text.toLowerCase().includes("terminat"))) {
      for (const dw of dayWindows) {
        noticeWindows.push({
          clauseId: id,
          title: clause.title || id,
          page,
          days: dw.days,
          matched: dw.matched,
          evidenceStatus,
          excerpt: text.slice(0, 200),
        });
      }
    }

    if (kind === "deposit" && /(return|refund|repay|back)/i.test(text)) {
      for (const dw of dayWindows) {
        depositRefundWindows.push({
          clauseId: id,
          title: clause.title || id,
          page,
          days: dw.days,
          matched: dw.matched,
          evidenceStatus,
          excerpt: text.slice(0, 200),
        });
      }
    }

    for (const amt of amounts) {
      const entry = { clauseId: id, title: clause.title || id, page, ...amt, evidenceStatus, excerpt: text.slice(0, 200) };
      if (kind === "penalty") penaltyAmounts.push(entry);
      else if (kind === "rent") rentAmounts.push(entry);
      else if (kind === "deposit") depositAmounts.push(entry);
    }

    // Add typed reasoning edges from explicit cross-references + legal keywords
    const connected = clause.connectedClauses || clause.metadata?.connectedClauses || [];
    for (const target of connected) {
      const relationType = hints[0] || (kind === "penalty" ? "TRIGGERS" : "DEPENDS_ON");
      reasoningEdges.push({
        source: id,
        target,
        relation: relationType,
        type: relationType === "OVERRIDES" || relationType === "EXCEPTION_TO" ? "dashed" : "solid",
      });
    }
  }

  // Conflict Detection 1: Contradictory termination notice periods across different clauses
  for (let i = 0; i < noticeWindows.length; i++) {
    for (let j = i + 1; j < noticeWindows.length; j++) {
      const a = noticeWindows[i];
      const b = noticeWindows[j];
      if (a.clauseId !== b.clauseId && a.days !== b.days) {
        conflicts.push({
          id: `conflict_notice_${a.clauseId}_${b.clauseId}`,
          type: "NOTICE_PERIOD_CONFLICT",
          relation: "CONTRADICTS",
          severity: "HIGH",
          clauseA: { id: a.clauseId, title: a.title, page: a.page, value: `${a.days} days`, excerpt: a.excerpt },
          clauseB: { id: b.clauseId, title: b.title, page: b.page, value: `${b.days} days`, excerpt: b.excerpt },
          delta: `${Math.abs(a.days - b.days)} days difference`,
          finding: `${a.clauseId} specifies a ${a.days}-day notice period while ${b.clauseId} specifies ${b.days} days. Confirm which provision governs or whether one is an exception.`,
        });
        reasoningEdges.push({
          source: a.clauseId,
          target: b.clauseId,
          relation: "CONTRADICTS",
          type: "dashed",
        });
      }
    }
  }

  // Conflict Detection 2: Contradictory penalty amounts across different clauses
  for (let i = 0; i < penaltyAmounts.length; i++) {
    for (let j = i + 1; j < penaltyAmounts.length; j++) {
      const a = penaltyAmounts[i];
      const b = penaltyAmounts[j];
      if (a.clauseId !== b.clauseId && a.value !== b.value) {
        conflicts.push({
          id: `conflict_penalty_${a.clauseId}_${b.clauseId}`,
          type: "PENALTY_AMOUNT_CONFLICT",
          relation: "CONTRADICTS",
          severity: "HIGH",
          clauseA: { id: a.clauseId, title: a.title, page: a.page, value: a.raw, excerpt: a.excerpt },
          clauseB: { id: b.clauseId, title: b.title, page: b.page, value: b.raw, excerpt: b.excerpt },
          delta: `₹${Math.abs(a.value - b.value).toLocaleString("en-IN")} difference`,
          finding: `${a.clauseId} states a penalty of ${a.raw} while ${b.clauseId} states ${b.raw}. Clarify whether penalties stack or conflict.`,
        });
        reasoningEdges.push({
          source: a.clauseId,
          target: b.clauseId,
          relation: "CONTRADICTS",
          type: "dashed",
        });
      }
    }
  }

  // Conflict Detection 3: Contradictory deposit return timelines across different clauses
  for (let i = 0; i < depositRefundWindows.length; i++) {
    for (let j = i + 1; j < depositRefundWindows.length; j++) {
      const a = depositRefundWindows[i];
      const b = depositRefundWindows[j];
      if (a.clauseId !== b.clauseId && a.days !== b.days) {
        conflicts.push({
          id: `conflict_deposit_${a.clauseId}_${b.clauseId}`,
          type: "DEPOSIT_TIMELINE_CONFLICT",
          relation: "CONTRADICTS",
          severity: "MEDIUM",
          clauseA: { id: a.clauseId, title: a.title, page: a.page, value: `${a.days} days`, excerpt: a.excerpt },
          clauseB: { id: b.clauseId, title: b.title, page: b.page, value: `${b.days} days`, excerpt: b.excerpt },
          delta: `${Math.abs(a.days - b.days)} days difference`,
          finding: `${a.clauseId} states a ${a.days}-day deposit return period while ${b.clauseId} states ${b.days} days.`,
        });
        reasoningEdges.push({
          source: a.clauseId,
          target: b.clauseId,
          relation: "CONTRADICTS",
          type: "dashed",
        });
      }
    }
  }

  return {
    version: "1.0",
    documentType: metadata.documentType || "Document",
    documentName: metadata.documentName || "Document",
    rules,
    parameters: {
      noticeWindows,
      depositRefundWindows,
      penaltyAmounts,
      rentAmounts,
      depositAmounts,
    },
    conflicts,
    reasoningEdges,
    stats: {
      totalRules: rules.length,
      noticeWindowCount: noticeWindows.length,
      monetaryTermsCount: penaltyAmounts.length + rentAmounts.length + depositAmounts.length,
      conflictCount: conflicts.length,
    },
  };
}

/**
 * Deterministic Consequence Simulation strictly from Digital Twin rules (LL-004).
 * - Never treats the first conflicting rule as governing when incompatible rules exist!
 * - Returns calculable: false & ambiguous: true with conflicting clauses and alternatives.
 * - Does not assume mutual agreement eliminates liability without an explicit waiver.
 */
export function simulateExitScenario(
  digitalTwin,
  { noticeDaysProvided = 0, exitMode = "early", explicitWaiver = false, allowUnverified = false } = {}
) {
  const parsedDays = Number(noticeDaysProvided);
  if (!Number.isFinite(parsedDays) || parsedDays < 0 || parsedDays > 365) {
    return {
      calculable: false,
      ambiguous: false,
      estimatedPenalty: null,
      currency: "INR",
      reason: "noticeDaysProvided must be a finite number between 0 and 365.",
      sources: [],
      hasConflicts: false,
    };
  }
  if (!["early", "term", "mutual"].includes(exitMode)) {
    return {
      calculable: false,
      ambiguous: false,
      estimatedPenalty: null,
      currency: "INR",
      reason: "exitMode must be one of: early, term, mutual.",
      sources: [],
      hasConflicts: false,
    };
  }
  const safeWaiver = explicitWaiver === true;

  const notices = digitalTwin?.parameters?.noticeWindows || [];
  const penalties = digitalTwin?.parameters?.penaltyAmounts || [];
  const conflicts = digitalTwin?.conflicts || [];
  const noticeConflicts = conflicts.filter((c) => c.type === "NOTICE_PERIOD_CONFLICT");
  const penaltyConflicts = conflicts.filter((c) => c.type === "PENALTY_AMOUNT_CONFLICT");

  if (exitMode === "mutual") {
    if (safeWaiver) {
      return {
        calculable: true,
        ambiguous: false,
        estimatedPenalty: 0,
        currency: "INR",
        requiredNoticeDays: notices[0]?.days ?? null,
        shortfallDays: 0,
        triggered: false,
        formula: "explicit_mutual_waiver => ₹0",
        basis: "Explicit written mutual waiver confirmed (hypothetical scenario assumption).",
        sources: [],
        hasConflicts: false,
        hypotheticalAssumption: true,
      };
    }
    return {
      calculable: false,
      ambiguous: true,
      estimatedPenalty: null,
      currency: "INR",
      requiredNoticeDays: notices[0]?.days ?? null,
      shortfallDays: null,
      reason: "Mutual agreement alone does not automatically eliminate liabilities. Confirm an explicit written waiver of penalties and notice.",
      sources: [...notices, ...penalties].map((p) => ({ clauseId: p.clauseId, page: p.page ?? null })),
      hasConflicts: noticeConflicts.length > 0 || penaltyConflicts.length > 0,
      requiredInformation: ["Written waiver confirming penalty release and settlement terms"],
    };
  }

  if (exitMode === "term") {
    return {
      calculable: true,
      ambiguous: noticeConflicts.length > 0,
      estimatedPenalty: 0,
      currency: "INR",
      requiredNoticeDays: notices[0]?.days ?? null,
      noticeDaysProvided: parsedDays,
      shortfallDays: 0,
      triggered: false,
      formula: "normal_expiry => ₹0 early-exit penalty (deposit settlement subject to inspection)",
      basis: "Assumes contract ends at natural expiration with no early-exit breach. Verify renewal/holdover clauses.",
      sources: notices.map((n) => ({ clauseId: n.clauseId, page: n.page ?? null, rule: `${n.days}-day notice` })),
      hasConflicts: noticeConflicts.length > 0,
      hypotheticalAssumption: true,
    };
  }

  // If incompatible rules exist without explicit precedence, refuse to emit a single definitive outcome!
  if (noticeConflicts.length > 0 || penaltyConflicts.length > 0) {
    const distinctNotices = [...new Map(notices.map((n) => [n.days, n])).values()];
    const distinctPenalties = [...new Map(penalties.map((p) => [p.value, p])).values()];
    const alternatives = [];
    for (const n of distinctNotices) {
      for (const p of distinctPenalties) {
        const shortfall = Math.max(0, n.days - parsedDays);
        alternatives.push({
          label: `If ${n.clauseId} (${n.days}d) and ${p.clauseId} (${p.raw}) govern`,
          estimatedPenalty: shortfall > 0 ? p.value : 0,
          currency: p.currency || "INR",
          shortfallDays: shortfall,
          formula:
            shortfall > 0
              ? `(${parsedDays}d < ${n.days}d) => ${p.raw}`
              : `(${parsedDays}d >= ${n.days}d) => ₹0`,
          sources: [n.clauseId, p.clauseId],
        });
      }
    }

    return {
      calculable: false,
      ambiguous: true,
      estimatedPenalty: null,
      currency: "INR",
      requiredNoticeDays: null,
      shortfallDays: null,
      reason: "Conflicting notice-period or penalty rules detected without explicit precedence. Cannot produce a single definitive financial outcome.",
      conflicts: [...noticeConflicts, ...penaltyConflicts],
      conditionalAlternatives: alternatives,
      requiredInformation: [
        "Confirm which clause governs or supersedes the other (explicit precedence/amendment).",
        "Confirm whether multiple penalties stack or apply exclusively.",
      ],
      sources: [...notices, ...penalties].map((p) => ({ clauseId: p.clauseId, page: p.page ?? null })),
      hasConflicts: true,
    };
  }

  if (notices.length === 0 || penalties.length === 0) {
    return {
      calculable: false,
      ambiguous: false,
      estimatedPenalty: null,
      currency: "INR",
      requiredNoticeDays: notices[0]?.days ?? null,
      shortfallDays: null,
      reason: "Insufficient explicit notice-period or penalty rules extracted from this document to compute a deterministic outcome.",
      sources: [...notices, ...penalties].map((p) => ({ clauseId: p.clauseId, page: p.page ?? null })),
      hasConflicts: false,
    };
  }

  // LL-021: Block deterministic calculations unless BOTH governing rules are VERIFIED_EXACT
  const governingNotice = notices[0];
  const governingPenalty = penalties[0];
  const unverifiedStatuses = new Set([
    "CONTRADICTED",
    "UNVERIFIED",
    "VERIFIED_PARTIAL",
    "INSUFFICIENT_EVIDENCE",
    "IMAGE_EXTRACTED",
  ]);
  const noticeUnverified = !governingNotice.evidenceStatus || unverifiedStatuses.has(governingNotice.evidenceStatus) || governingNotice.evidenceStatus !== "VERIFIED_EXACT";
  const penaltyUnverified = !governingPenalty.evidenceStatus || unverifiedStatuses.has(governingPenalty.evidenceStatus) || governingPenalty.evidenceStatus !== "VERIFIED_EXACT";

  if ((noticeUnverified || penaltyUnverified) && allowUnverified !== true) {
    const isContradicted =
      governingNotice.evidenceStatus === "CONTRADICTED" ||
      governingPenalty.evidenceStatus === "CONTRADICTED";
    return {
      calculable: false,
      ambiguous: false,
      estimatedPenalty: null,
      currency: governingPenalty.currency || "INR",
      requiredNoticeDays: null,
      shortfallDays: null,
      reason: isContradicted
        ? "Governing notice or penalty rule failed evidence verification (CONTRADICTED). Cannot compute a reliable deterministic penalty."
        : `Governing rules lack VERIFIED_EXACT source corroboration (notice: ${governingNotice.evidenceStatus || "MISSING"}, penalty: ${governingPenalty.evidenceStatus || "MISSING"}). Cannot compute a definitive financial outcome.`,
      sources: [
        { clauseId: governingNotice.clauseId, page: governingNotice.page ?? null, evidenceStatus: governingNotice.evidenceStatus || "UNVERIFIED" },
        { clauseId: governingPenalty.clauseId, page: governingPenalty.page ?? null, evidenceStatus: governingPenalty.evidenceStatus || "UNVERIFIED" },
      ],
      hasConflicts: false,
      requiredInformation: ["Manually verify the exact notice period and penalty clause in the source document."],
    };
  }

  const shortfallDays = Math.max(0, governingNotice.days - parsedDays);
  const triggered = shortfallDays > 0;

  return {
    calculable: true,
    ambiguous: false,
    estimatedPenalty: triggered ? governingPenalty.value : 0,
    currency: governingPenalty.currency || "INR",
    requiredNoticeDays: governingNotice.days,
    noticeDaysProvided: parsedDays,
    shortfallDays,
    triggered,
    formula: triggered
      ? `(${parsedDays}d provided < ${governingNotice.days}d required) => ${governingPenalty.raw}`
      : `(${parsedDays}d provided >= ${governingNotice.days}d required) => ₹0`,
    basis: triggered
      ? `${shortfallDays} days short of ${governingNotice.days}-day notice (${governingNotice.clauseId}) triggers ${governingPenalty.raw} (${governingPenalty.clauseId}).`
      : `Provided ${parsedDays} days meets the ${governingNotice.days}-day notice requirement (${governingNotice.clauseId}).`,
    sources: [
      { clauseId: governingNotice.clauseId, page: governingNotice.page ?? null, rule: `${governingNotice.days}-day notice`, evidenceStatus: governingNotice.evidenceStatus },
      { clauseId: governingPenalty.clauseId, page: governingPenalty.page ?? null, rule: `${governingPenalty.raw} penalty`, evidenceStatus: governingPenalty.evidenceStatus },
    ],
    hasConflicts: false,
  };
}

export default { buildContractDigitalTwin, simulateExitScenario };
