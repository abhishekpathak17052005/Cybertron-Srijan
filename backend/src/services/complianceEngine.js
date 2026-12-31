/**
 * Jurisdiction-Aware Compliance Knowledge Base (LegalLens 2.0 Phase 7)
 *
 * Evaluates extracted document clauses against configurable Indian statutory checklists.
 * Clearly distinguishes evidence-backed observations from legal advice.
 */

import { buildEvidenceEnvelope } from "./evidenceReliabilityLayer.js";

function detectCategory(documentType = "", clauses = []) {
  const combined = `${documentType} ${clauses.map((c) => `${c.title || ""} ${c.category || ""}`).join(" ")}`.toLowerCase();
  if (/(marksheet|certificate|leaving|transcript|aadhaar|pan card|passport|invoice|receipt)/.test(combined)) {
    return "non_contract";
  }
  if (/(rent|rental|lease|tenancy|leave and license|landlord|tenant)/.test(combined)) {
    return "rental_agreement";
  }
  if (/(non-disclosure|nda|confidentiality)/.test(combined)) {
    return "nda";
  }
  if (/(employment|offer letter|employee|employer|probation)/.test(combined)) {
    return "employment";
  }
  if (/(service|msa|freelance|vendor|consultancy|contractor)/.test(combined)) {
    return "service_agreement";
  }
  return "general";
}

function findMatchingClause(clauses, regex) {
  return clauses.find((c) => regex.test(`${c.title || ""} ${c.category || ""} ${c.clauseText || c.text || ""}`)) || null;
}

const CHECKLISTS = {
  rental_agreement: [
    {
      id: "IN_RENT_NOTICE",
      title: "Termination Notice Clause",
      source: "Model Tenancy Act, 2021 (General Guidance)",
      regex: /(termination|notice\s+period|terminate)/i,
      missingSeverity: "WARN",
      foundText: "Termination notice clause identified.",
      missingText: "No explicit termination notice window detected; recommend adding clear bilateral notice terms.",
    },
    {
      id: "IN_RENT_DEPOSIT",
      title: "Security Deposit & Refund Timeline",
      source: "Model Tenancy Act, 2021, Sec. 11 (State variations apply)",
      regex: /(security\s+deposit|deposit\s+return|refund)/i,
      missingSeverity: "WARN",
      foundText: "Security deposit clause present; verify cap against applicable state tenancy rules.",
      missingText: "Security deposit refund timeline is missing or unclear.",
    },
    {
      id: "IN_RENT_REGISTRATION",
      title: "Stamp Duty & Registration Reference",
      source: "Registration Act, 1908, Sec. 17(1)(d)",
      regex: /(stamp\s+duty|e-?stamp|registered|registration|sub-?registrar|notar)/i,
      missingSeverity: "WARN",
      foundText: "Stamp/registration reference found. Leases >11 months generally require registration.",
      missingText: "No stamp duty or registration clause detected; verify state stamp duty requirements.",
    },
    {
      id: "IN_RENT_DISPUTE",
      title: "Dispute Resolution Mechanism",
      source: "Indian Contract Act, 1872 / Rent Authority Frameworks",
      regex: /(dispute|arbitration|jurisdiction|governing\s+law|court)/i,
      missingSeverity: "WARN",
      foundText: "Dispute resolution / jurisdiction language found.",
      missingText: "No explicit dispute resolution or governing-law clause identified.",
    },
  ],
  nda: [
    {
      id: "IN_NDA_SCOPE",
      title: "Definition & Exclusions of Confidential Info",
      source: "Indian Contract Act, 1872",
      regex: /(confidential|exclu|public\s+domain)/i,
      missingSeverity: "WARN",
      foundText: "Confidentiality scope text detected.",
      missingText: "Verify exclusions (publicly known, independently developed) are explicitly stated.",
    },
    {
      id: "IN_NDA_NONCOMPETE",
      title: "Restraint of Trade / Non-Compete Caution",
      source: "Indian Contract Act, 1872, Sec. 27",
      regex: /(non-?compete|restraint\s+of\s+trade|not\s+engage\s+in\s+similar)/i,
      invertFlag: true,
      foundText: "Possible non-compete language detected. Post-employment/post-term restraints may be unenforceable under Sec. 27.",
      missingText: "No broad non-compete language detected.",
    },
  ],
  employment: [
    {
      id: "IN_EMP_NOTICE",
      title: "Notice Period & Termination Terms",
      source: "Indian Contract Act, 1872 / State Shops & Establishments Acts",
      regex: /(notice|termination|resign|probation)/i,
      missingSeverity: "WARN",
      foundText: "Termination/notice terms identified.",
      missingText: "Termination and notice period terms appear missing.",
    },
    {
      id: "IN_EMP_NONCOMPETE",
      title: "Post-Termination Non-Compete Check",
      source: "Indian Contract Act, 1872, Sec. 27",
      regex: /(non-?compete|restraint\s+of\s+trade)/i,
      invertFlag: true,
      foundText: "Post-termination non-compete clause detected; enforceability in India is strictly limited under Sec. 27.",
      missingText: "No post-termination non-compete wording detected.",
    },
  ],
  service_agreement: [
    {
      id: "IN_SVC_IP",
      title: "Intellectual Property Ownership",
      source: "Copyright Act, 1957 / Indian Contract Act, 1872",
      regex: /(intellectual\s+property|copyright|\bip\b|work\s+for\s+hire|ownership)/i,
      missingSeverity: "WARN",
      foundText: "IP ownership provisions detected.",
      missingText: "No explicit IP ownership/assignment clause found.",
    },
    {
      id: "IN_SVC_LIABILITY",
      title: "Limitation of Liability",
      source: "Indian Contract Act, 1872, Sec. 73–74",
      regex: /(limitation\s+of\s+liability|liability\s+cap|indemnif|consequential)/i,
      missingSeverity: "WARN",
      foundText: "Liability/indemnity language detected.",
      missingText: "No explicit liability cap or limitation clause found.",
    },
    {
      id: "IN_SVC_DISPUTE",
      title: "Governing Law & Dispute Resolution",
      source: "Arbitration and Conciliation Act, 1996",
      regex: /(dispute|arbitration|jurisdiction|governing\s+law)/i,
      missingSeverity: "WARN",
      foundText: "Governing law / dispute clause identified.",
      missingText: "Missing governing law / dispute resolution provision.",
    },
  ],
};

const SUPPORTED_JURISDICTIONS = new Set(["IN"]);

/**
 * Evaluate document clauses against jurisdiction-aware compliance checklist (Phase 7 & 10).
 * Never silently applies Indian statutory checklists to unsupported jurisdictions.
 */
export function evaluateCompliance({ documentType = "", clauses = [], jurisdiction = "IN", region = "" } = {}) {
  const safeClauses = Array.isArray(clauses) ? clauses : [];
  const normalizedJurisdiction = String(jurisdiction || "IN").toUpperCase();

  if (!SUPPORTED_JURISDICTIONS.has(normalizedJurisdiction)) {
    return {
      jurisdiction: normalizedJurisdiction,
      region: region || null,
      category: detectCategory(documentType, safeClauses),
      applicable: false,
      complianceStatus: "JURISDICTION_UNSUPPORTED",
      supportedJurisdictions: Array.from(SUPPORTED_JURISDICTIONS),
      summary: { totalChecks: 0, passed: 0, warnings: 0, missing: 0 },
      checks: [],
      disclaimer: `Compliance rules for jurisdiction "${normalizedJurisdiction}" are not yet available. LegalLens does not apply Indian rules to unsupported jurisdictions.`,
    };
  }

  const category = detectCategory(documentType, safeClauses);

  if (category === "non_contract") {
    return {
      jurisdiction: normalizedJurisdiction,
      region: region || null,
      category,
      applicable: false,
      complianceStatus: "NOT_APPLICABLE",
      supportedJurisdictions: Array.from(SUPPORTED_JURISDICTIONS),
      summary: { totalChecks: 0, passed: 0, warnings: 0, missing: 0 },
      checks: [],
      disclaimer: "Uploaded document appears to be a non-contract record. Contract compliance checklists are not applicable.",
    };
  }

  const rules = CHECKLISTS[category] || CHECKLISTS.service_agreement;
  let passed = 0;
  let warnings = 0;
  let missing = 0;

  const checks = rules.map((rule) => {
    const matched = findMatchingClause(safeClauses, rule.regex);
    let status;
    let complianceStatus;
    let finding;
    let requiresLegalReview = false;

    if (rule.invertFlag) {
      if (matched) {
        status = "REVIEW_REQUIRED";
        complianceStatus = "REVIEW_REQUIRED";
        finding = rule.foundText;
        requiresLegalReview = true;
        warnings += 1;
      } else {
        status = "CLAUSE_DETECTED";
        complianceStatus = "CLAUSE_DETECTED";
        finding = rule.missingText;
        passed += 1;
      }
    } else if (matched) {
      status = "CLAUSE_DETECTED";
      complianceStatus = "CLAUSE_DETECTED";
      finding = rule.foundText;
      passed += 1;
    } else {
      status = rule.missingSeverity === "WARN" ? "MISSING" : "REVIEW_REQUIRED";
      complianceStatus = rule.missingSeverity === "WARN" ? "MISSING_PROVISION" : "REVIEW_REQUIRED";
      finding = rule.missingText;
      requiresLegalReview = true;
      missing += 1;
    }

    return {
      id: rule.id,
      title: rule.title,
      status,
      complianceStatus,
      source: rule.source,
      jurisdiction: normalizedJurisdiction,
      effectiveDate: rule.effectiveDate || "Verify current statutory version",
      finding,
      requiresLegalReview,
      matchedClauseId: matched ? (matched.clauseId || matched.id) : null,
      evidenceBasis: "KEYWORD_RULE_MATCH",
      effectiveDateVerified: false,
      evidenceNote: "Checklist matching detects clause presence/keywords only; it does not certify legal compliance.",
      reliability: buildEvidenceEnvelope({
        conclusion: finding,
        clauseRef: matched ? (matched.clauseId || matched.id) : null,
        sourceExcerpt: matched ? (matched.clauseText || matched.text || null) : null,
        page: matched ? (matched.evidence?.verifiedPage ?? matched.pageNumber ?? null) : null,
        pageVerified: Boolean(matched?.evidence?.pageVerified),
        rawStatus: complianceStatus === "CHECK_SATISFIED" ? "CHECK_SATISFIED" : complianceStatus,
        uncertaintyReason: "Keyword-based checklist match only; substantive legal compliance requires advocate review.",
      }),
    };
  });

  return {
    jurisdiction: normalizedJurisdiction,
    region: region || null,
    category,
    applicable: true,
    complianceStatus: missing > 0 ? "MISSING_PROVISION" : warnings > 0 ? "REVIEW_REQUIRED" : "CLAUSE_DETECTED",
    supportedJurisdictions: Array.from(SUPPORTED_JURISDICTIONS),
    summary: {
      totalChecks: checks.length,
      passed,
      warnings,
      missing,
    },
    checks,
    disclaimer: "Informational checklist matching only — not legal advice or compliance certification. Confirm state-specific applicability with a qualified advocate.",
  };
}

export default { evaluateCompliance };
