/**
 * Cross-Document Legal Knowledge Graph Engine (LegalLens 2.0 Phase 13.1)
 *
 * Fixes LL-032 (specific target matching, no broadcast AMENDS/SUPERSEDES edges),
 * LL-033 (context/scope-aware conflict detection), LL-034 (full obligation dedup key
 * preserving distinct deadlines & merged source provenance), LL-035 (currency-safe
 * penalty comparisons), and LL-038 (zero dangling edges + explicit truncation metadata).
 */

import { buildContractDigitalTwin } from "./digitalTwinEngine.js";
import { buildEvidenceEnvelope, mapToReliabilityState } from "./evidenceReliabilityLayer.js";

const MAX_NODES = 250;
const MAX_EDGES = 500;
const MAX_CONFLICTS = 100;

function docStem(name = "") {
  return String(name)
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function matchesDocumentReference(text = "", otherDoc = {}) {
  const lower = String(text).toLowerCase();
  const stem = docStem(otherDoc.documentName || "");
  if (!stem || stem.length < 3) return false;
  if (lower.includes(stem)) return true;

  // Match distinctive filename tokens (length >= 4) excluding generic words
  const generic = new Set(["document", "contract", "agreement", "lease", "draft", "copy", "final", "signed", "page", "file"]);
  const tokens = stem.split(/\s+/).filter((t) => t.length >= 4 && !generic.has(t));
  if (tokens.length === 0) return false;
  return tokens.some((tok) => lower.includes(tok));
}

function normalizeDocCategory(docType = "") {
  const lower = String(docType || "").toLowerCase();
  if (/(rent|lease|tenancy|license)/.test(lower)) return "rental";
  if (/(employ|offer|hr|salary)/.test(lower)) return "employment";
  if (/(nda|confidential|non-disclosure)/.test(lower)) return "nda";
  if (/(service|sow|msa|freelance|vendor)/.test(lower)) return "service";
  return "general";
}

function makeEdge({ id, source, target, relation, evidence, provenance, rawStatus = "INFERRED", uncertainty = null }) {
  return {
    id,
    source,
    target,
    relation,
    provenance,
    evidence: evidence || null,
    reliability: mapToReliabilityState(rawStatus),
    uncertainty,
  };
}

/**
 * Build the Cross-Document Legal Knowledge Graph, conflicts, and unified timeline.
 */
export function buildKnowledgeGraph(documents = []) {
  const safeDocs = Array.isArray(documents) ? documents : [];
  const rawNodes = [];
  const rawEdges = [];
  const conflicts = [];
  const warnings = [];
  const timelineMap = new Map();

  const noticeIndex = [];
  const penaltyIndex = [];

  for (const doc of safeDocs) {
    const docNodeId = `doc:${doc.sessionId}`;
    const docName = doc.documentName || doc.sessionId;
    const docRole = doc.collectionRole || "general";
    const docScope = normalizeDocCategory(doc.documentType || docName);
    const isAmendmentDoc = docRole === "amendment" || docRole === "addendum";

    rawNodes.push({
      id: docNodeId,
      type: isAmendmentDoc ? "AMENDMENT" : "DOCUMENT",
      label: docName,
      sessionId: doc.sessionId,
      role: docRole,
      documentType: doc.documentType || "Document",
      scope: docScope,
    });

    const clauses = Array.isArray(doc.clauses) ? doc.clauses : [];
    const twin = doc.digitalTwin || buildContractDigitalTwin(clauses, { documentName: docName });

    for (const c of clauses) {
      const cid = c.clauseId || c.id || "UNKNOWN";
      const clauseNodeId = `clause:${doc.sessionId}:${cid}`;
      const text = c.clauseText || c.text || "";
      const evidenceStatus = c.evidence?.status || "UNVERIFIED";

      rawNodes.push({
        id: clauseNodeId,
        type: "CLAUSE",
        label: `${cid}: ${c.title || cid}`,
        sessionId: doc.sessionId,
        documentName: docName,
        clauseId: cid,
        page: c.evidence?.verifiedPage ?? c.pageNumber ?? null,
        riskLevel: c.riskLevel || c.risk || "LOW",
        evidenceStatus,
        excerpt: text.slice(0, 220),
      });

      rawEdges.push(
        makeEdge({
          id: `edge:${docNodeId}->${clauseNodeId}:DEFINES`,
          source: docNodeId,
          target: clauseNodeId,
          relation: "DEFINES",
          provenance: `${docName} (${cid})`,
          evidence: text.slice(0, 140),
          rawStatus: evidenceStatus,
        })
      );

      // Intra-document connectedClauses edges
      const connected = Array.isArray(c.connectedClauses)
        ? c.connectedClauses
        : c.metadata?.connectedClauses || [];
      for (const targetCid of connected) {
        rawEdges.push(
          makeEdge({
            id: `edge:${clauseNodeId}->clause:${doc.sessionId}:${targetCid}:DEPENDS_ON`,
            source: clauseNodeId,
            target: `clause:${doc.sessionId}:${targetCid}`,
            relation: "DEPENDS_ON",
            provenance: `${docName} (${cid} → ${targetCid})`,
            evidence: text.slice(0, 120),
            rawStatus: evidenceStatus === "VERIFIED_EXACT" ? "VERIFIED_PARTIAL" : "INFERRED",
          })
        );
      }

      // LL-032: Specific amendment/supersession target resolution (NO broadcast linking!)
      if (/\b(supersedes?|amends?|replaces?|in supersession of)\b/i.test(text)) {
        const matchedTargets = safeDocs.filter(
          (otherDoc) => otherDoc.sessionId !== doc.sessionId && matchesDocumentReference(text, otherDoc)
        );
        if (matchedTargets.length === 1) {
          const targetDoc = matchedTargets[0];
          rawEdges.push(
            makeEdge({
              id: `edge:${clauseNodeId}->doc:${targetDoc.sessionId}:AMENDS`,
              source: clauseNodeId,
              target: `doc:${targetDoc.sessionId}`,
              relation: /supersedes?/i.test(text) ? "SUPERSEDES" : "AMENDS",
              provenance: `${docName} (${cid}) references "${targetDoc.documentName}"`,
              evidence: text.slice(0, 180),
              rawStatus: "VERIFIED_PARTIAL",
              uncertainty: "Confirm exact precedence scope against executed signatures.",
            })
          );
        } else if (matchedTargets.length > 1) {
          warnings.push({
            type: "AMBIGUOUS_REFERENCE",
            source: `${docName} (${cid})`,
            message: `Amendment wording matched multiple documents (${matchedTargets.map((t) => t.documentName).join(", ")}); manual confirmation required.`,
          });
        } else if (safeDocs.length > 1) {
          warnings.push({
            type: "UNRESOLVED_REFERENCE",
            source: `${docName} (${cid})`,
            message: "Amendment/supersession wording detected without an identifiable target document title or ID.",
          });
        }
      }

      // LL-034: Obligation deduplication preserving distinct deadlines, amounts & merged source refs
      const action = c.obligations?.action || c.metadata?.obligations?.action || "";
      const party = c.obligations?.assignedTo || c.metadata?.obligations?.assignedTo || "Unspecified party";
      if (action && action.trim().length >= 5) {
        const deadline = c.deadline || null;
        const financialExposure = c.financials?.statedAmount || c.financials?.contingentPenalty || null;
        const dedupKey = [
          party.toLowerCase().trim(),
          action.toLowerCase().replace(/\s+/g, " ").trim(),
          String(deadline || "NO_DEADLINE").toLowerCase().trim(),
          String(financialExposure || "NO_AMOUNT").toLowerCase().trim(),
        ].join("::");

        if (timelineMap.has(dedupKey)) {
          const existing = timelineMap.get(dedupKey);
          existing.sources.push({ documentName: docName, sessionId: doc.sessionId, clauseId: cid });
          existing.duplicateReminderRisk = true;
        } else {
          timelineMap.set(dedupKey, {
            id: `obl:${doc.sessionId}:${cid}`,
            party,
            description: action,
            deadline,
            financialExposure,
            documentName: docName,
            sessionId: doc.sessionId,
            clauseId: cid,
            evidenceStatus,
            dependencies: connected,
            sources: [{ documentName: docName, sessionId: doc.sessionId, clauseId: cid }],
            duplicateReminderRisk: false,
          });
        }
      }
    }

    for (const n of twin.parameters?.noticeWindows || []) {
      noticeIndex.push({ ...n, sessionId: doc.sessionId, documentName: docName, docScope });
    }
    for (const p of twin.parameters?.penaltyAmounts || []) {
      penaltyIndex.push({ ...p, sessionId: doc.sessionId, documentName: docName, docScope });
    }
  }

  // LL-033: Scope-aware cross-document notice period comparisons
  for (let i = 0; i < noticeIndex.length && conflicts.length < MAX_CONFLICTS; i++) {
    for (let j = i + 1; j < noticeIndex.length && conflicts.length < MAX_CONFLICTS; j++) {
      const a = noticeIndex[i];
      const b = noticeIndex[j];
      if (a.sessionId === b.sessionId || a.days === b.days) continue;

      const sameScope = a.docScope === b.docScope || a.docScope === "general" || b.docScope === "general";
      const conflictClass = sameScope ? "POTENTIAL_CONFLICT" : "DIFFERENT_SCOPE";
      const conflictId = `xconflict:notice:${a.sessionId}:${a.clauseId}:${b.sessionId}:${b.clauseId}`;

      conflicts.push({
        id: conflictId,
        type: "CROSS_DOC_NOTICE_CONFLICT",
        classification: conflictClass,
        severity: sameScope ? "HIGH" : "INFO",
        precedenceConfirmed: false,
        precedenceNote: sameScope
          ? "No explicit precedence confirmed. Do not assume the newer document automatically overrides the older one."
          : `Provisions appear in different agreement scopes (${a.docScope} vs ${b.docScope}); may not conflict.`,
        delta: `${Math.abs(a.days - b.days)} days difference`,
        sourceA: { documentName: a.documentName, sessionId: a.sessionId, clauseId: a.clauseId, value: `${a.days} days`, page: a.page },
        sourceB: { documentName: b.documentName, sessionId: b.sessionId, clauseId: b.clauseId, value: `${b.days} days`, page: b.page },
        reliability: buildEvidenceEnvelope({
          conclusion: `Notice difference: ${a.documentName} (${a.days}d) vs ${b.documentName} (${b.days}d).`,
          clauseRef: `${a.clauseId} / ${b.clauseId}`,
          sourceExcerpt: `${a.excerpt || ""} | ${b.excerpt || ""}`,
          rawStatus: sameScope ? "CONTRADICTED" : "INFERRED",
        }),
      });

      if (sameScope) {
        rawEdges.push(
          makeEdge({
            id: `edge:${conflictId}`,
            source: `clause:${a.sessionId}:${a.clauseId}`,
            target: `clause:${b.sessionId}:${b.clauseId}`,
            relation: "CONTRADICTS",
            provenance: `${a.documentName} (${a.clauseId}) vs ${b.documentName} (${b.clauseId})`,
            evidence: `${a.days} days vs ${b.days} days`,
            rawStatus: "CONTRADICTED",
            uncertainty: "Precedence requires explicit confirmation.",
          })
        );
      }
    }
  }

  // LL-033 & LL-035: Scope-aware AND currency-safe cross-document penalty comparisons
  for (let i = 0; i < penaltyIndex.length && conflicts.length < MAX_CONFLICTS; i++) {
    for (let j = i + 1; j < penaltyIndex.length && conflicts.length < MAX_CONFLICTS; j++) {
      const a = penaltyIndex[i];
      const b = penaltyIndex[j];
      if (a.sessionId === b.sessionId) continue;

      const curA = a.currency || "INR";
      const curB = b.currency || "INR";
      const sameCurrency = curA === curB;
      if (sameCurrency && a.value === b.value) continue;

      const sameScope = a.docScope === b.docScope || a.docScope === "general" || b.docScope === "general";
      const conflictId = `xconflict:penalty:${a.sessionId}:${a.clauseId}:${b.sessionId}:${b.clauseId}`;
      const symbol = curA === "INR" ? "₹" : `${curA} `;

      conflicts.push({
        id: conflictId,
        type: "CROSS_DOC_PENALTY_CONFLICT",
        classification: !sameCurrency ? "INCOMPATIBLE_CURRENCY" : sameScope ? "POTENTIAL_CONFLICT" : "DIFFERENT_SCOPE",
        severity: sameScope ? "HIGH" : "INFO",
        precedenceConfirmed: false,
        precedenceNote: !sameCurrency
          ? `Cannot calculate numeric delta across incompatible currencies (${curA} vs ${curB}) without an explicit FX rate.`
          : "Confirm whether penalties supersede each other or stack cumulatively.",
        delta: sameCurrency ? `${symbol}${Math.abs(a.value - b.value).toLocaleString("en-IN")} difference` : `Incompatible (${curA} vs ${curB})`,
        sourceA: { documentName: a.documentName, sessionId: a.sessionId, clauseId: a.clauseId, value: a.raw, currency: curA, page: a.page },
        sourceB: { documentName: b.documentName, sessionId: b.sessionId, clauseId: b.clauseId, value: b.raw, currency: curB, page: b.page },
        reliability: buildEvidenceEnvelope({
          conclusion: `Penalty difference: ${a.documentName} (${a.raw}) vs ${b.documentName} (${b.raw}).`,
          clauseRef: `${a.clauseId} / ${b.clauseId}`,
          sourceExcerpt: `${a.excerpt || ""} | ${b.excerpt || ""}`,
          rawStatus: sameScope && sameCurrency ? "CONTRADICTED" : "INFERRED",
        }),
      });

      if (sameScope && sameCurrency) {
        rawEdges.push(
          makeEdge({
            id: `edge:${conflictId}`,
            source: `clause:${a.sessionId}:${a.clauseId}`,
            target: `clause:${b.sessionId}:${b.clauseId}`,
            relation: "CONTRADICTS",
            provenance: `${a.documentName} (${a.clauseId}) vs ${b.documentName} (${b.clauseId})`,
            evidence: `${a.raw} vs ${b.raw}`,
            rawStatus: "CONTRADICTED",
            uncertainty: "Precedence requires explicit confirmation.",
          })
        );
      }
    }
  }

  // LL-038: Enforce bounded nodes and GUARANTEE zero dangling edges!
  const nodes = rawNodes.slice(0, MAX_NODES);
  const nodeIdSet = new Set(nodes.map((n) => n.id));
  const validEdges = rawEdges.filter((e) => nodeIdSet.has(e.source) && nodeIdSet.has(e.target));
  const edges = validEdges.slice(0, MAX_EDGES);
  const timeline = Array.from(timelineMap.values());

  return {
    version: "2.0",
    nodes,
    edges,
    conflicts,
    warnings,
    timeline,
    stats: {
      documentCount: safeDocs.length,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      conflictCount: conflicts.filter((c) => c.classification === "POTENTIAL_CONFLICT" || c.classification === "INCOMPATIBLE_CURRENCY").length,
      totalComparisons: conflicts.length,
      obligationCount: timeline.length,
    },
    bounds: {
      maxNodes: MAX_NODES,
      maxEdges: MAX_EDGES,
      maxConflicts: MAX_CONFLICTS,
      truncated: {
        nodes: rawNodes.length > MAX_NODES,
        edges: validEdges.length > MAX_EDGES,
        conflicts: conflicts.length >= MAX_CONFLICTS,
      },
    },
  };
}

/**
 * Evaluate a hypothetical amendment across the collection graph (NON-MUTATING).
 * Reports ONLY documents genuinely connected via edges or conflicts (not every doc in collection).
 */
export function propagateHypotheticalAmendment(documents = [], { sessionId, clauseId, proposedText }) {
  const targetDoc = documents.find((d) => d.sessionId === sessionId);
  if (!targetDoc) {
    throw Object.assign(new Error(`Document session "${sessionId}" not found in collection.`), { statusCode: 404 });
  }
  const hasClause = (targetDoc.clauses || []).some((c) => (c.clauseId || c.id) === clauseId);
  if (!hasClause) {
    throw Object.assign(new Error(`Clause "${clauseId}" not found in document "${targetDoc.documentName}".`), { statusCode: 400 });
  }

  const beforeGraph = buildKnowledgeGraph(documents);
  const clonedDocs = documents.map((d) => {
    if (d.sessionId !== sessionId) return d;
    return {
      ...d,
      clauses: (d.clauses || []).map((c) => {
        if ((c.clauseId || c.id) !== clauseId) return c;
        return {
          ...c,
          clauseText: proposedText,
          text: proposedText,
          evidence: { status: "HYPOTHETICAL_DRAFT", verifiedPage: null, pageVerified: false },
        };
      }),
      digitalTwin: null,
    };
  });

  const afterGraph = buildKnowledgeGraph(clonedDocs);

  // Find genuinely connected other documents via edges or conflict pairs
  const targetClauseNode = `clause:${sessionId}:${clauseId}`;
  const impactedSessionIds = new Set();
  for (const e of [...beforeGraph.edges, ...afterGraph.edges]) {
    if (e.source === targetClauseNode || e.target === targetClauseNode) {
      const otherId = e.source === targetClauseNode ? e.target : e.source;
      const m = otherId.match(/^(?:doc|clause):([^:]+)/);
      if (m && m[1] !== sessionId) impactedSessionIds.add(m[1]);
    }
  }
  for (const c of [...beforeGraph.conflicts, ...afterGraph.conflicts]) {
    if (c.sourceA.sessionId === sessionId && c.sourceA.clauseId === clauseId) {
      impactedSessionIds.add(c.sourceB.sessionId);
    } else if (c.sourceB.sessionId === sessionId && c.sourceB.clauseId === clauseId) {
      impactedSessionIds.add(c.sourceA.sessionId);
    }
  }

  const impactedDocumentsForReview = documents
    .filter((d) => impactedSessionIds.has(d.sessionId))
    .map((d) => ({ sessionId: d.sessionId, documentName: d.documentName || d.sessionId }));

  return {
    hypothetical: true,
    notice: "Hypothetical cross-document impact preview only. No original documents were modified.",
    beforeConflicts: beforeGraph.stats.conflictCount,
    afterConflicts: afterGraph.stats.conflictCount,
    conflictDelta: afterGraph.stats.conflictCount - beforeGraph.stats.conflictCount,
    impactedDocumentsForReview,
    conflictsAfter: afterGraph.conflicts,
  };
}

export default {
  buildKnowledgeGraph,
  propagateHypotheticalAmendment,
};
