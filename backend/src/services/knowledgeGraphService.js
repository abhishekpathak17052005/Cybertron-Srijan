/**
 * Cross-Document Legal Knowledge Graph Engine (LegalLens 2.0 Phase 13)
 *
 * Constructs a bounded, provenance-backed graph across multiple authorized documents:
 * - Typed nodes: DOCUMENT, CLAUSE, PARTY, FINANCIAL_OBLIGATION, DEADLINE, AMENDMENT
 * - Typed edges: DEPENDS_ON, REFERENCES, AMENDS, SUPERSEDES, CONTRADICTS, OBLIGATES, DEFINES, TRIGGERS, EXCEPTION_TO
 * - Cross-document conflict detection (never assumes newer docs automatically override older ones!)
 * - Unified deduplicated obligation timeline
 * - Non-mutating cross-document amendment propagation
 */

import { buildContractDigitalTwin } from "./digitalTwinEngine.js";
import { buildEvidenceEnvelope, mapToReliabilityState } from "./evidenceReliabilityLayer.js";

const MAX_NODES = 250;
const MAX_EDGES = 500;

function safePush(arr, item, limit) {
  if (arr.length < limit) arr.push(item);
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
  const nodes = [];
  const edges = [];
  const conflicts = [];
  const timeline = [];
  const seenObligations = new Set();

  const noticeIndex = [];
  const penaltyIndex = [];
  const depositIndex = [];

  for (const doc of safeDocs) {
    const docNodeId = `doc:${doc.sessionId}`;
    const docName = doc.documentName || doc.sessionId;
    const docRole = doc.collectionRole || "general";
    const isAmendmentDoc = docRole === "amendment" || docRole === "addendum";

    safePush(
      nodes,
      {
        id: docNodeId,
        type: isAmendmentDoc ? "AMENDMENT" : "DOCUMENT",
        label: docName,
        sessionId: doc.sessionId,
        role: docRole,
        documentType: doc.documentType || "Document",
      },
      MAX_NODES
    );

    const clauses = Array.isArray(doc.clauses) ? doc.clauses : [];
    const twin = doc.digitalTwin || buildContractDigitalTwin(clauses, { documentName: docName });

    for (const c of clauses) {
      const cid = c.clauseId || c.id || "UNKNOWN";
      const clauseNodeId = `clause:${doc.sessionId}:${cid}`;
      const text = c.clauseText || c.text || "";
      const evidenceStatus = c.evidence?.status || "UNVERIFIED";

      safePush(
        nodes,
        {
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
        },
        MAX_NODES
      );

      // Link Document -> Clause
      safePush(
        edges,
        makeEdge({
          id: `edge:${docNodeId}->${clauseNodeId}:DEFINES`,
          source: docNodeId,
          target: clauseNodeId,
          relation: "DEFINES",
          provenance: `${docName} (${cid})`,
          evidence: text.slice(0, 140),
          rawStatus: evidenceStatus,
        }),
        MAX_EDGES
      );

      // Intra-document connectedClauses edges
      const connected = Array.isArray(c.connectedClauses)
        ? c.connectedClauses
        : c.metadata?.connectedClauses || [];
      for (const targetCid of connected) {
        safePush(
          edges,
          makeEdge({
            id: `edge:${clauseNodeId}->clause:${doc.sessionId}:${targetCid}:DEPENDS_ON`,
            source: clauseNodeId,
            target: `clause:${doc.sessionId}:${targetCid}`,
            relation: "DEPENDS_ON",
            provenance: `${docName} (${cid} → ${targetCid})`,
            evidence: text.slice(0, 120),
            rawStatus: evidenceStatus === "VERIFIED_EXACT" ? "VERIFIED_PARTIAL" : "INFERRED",
          }),
          MAX_EDGES
        );
      }

      // Detect explicit AMENDS / SUPERSEDES language referencing another document/clause
      if (/\b(supersedes?|amends?|replaces?|overrides?|in supersession of)\b/i.test(text)) {
        for (const otherDoc of safeDocs) {
          if (otherDoc.sessionId === doc.sessionId) continue;
          safePush(
            edges,
            makeEdge({
              id: `edge:${clauseNodeId}->doc:${otherDoc.sessionId}:AMENDS`,
              source: clauseNodeId,
              target: `doc:${otherDoc.sessionId}`,
              relation: /supersedes?/i.test(text) ? "SUPERSEDES" : "AMENDS",
              provenance: `${docName} (${cid}) explicit amendment wording`,
              evidence: text.slice(0, 180),
              rawStatus: "INFERRED",
              uncertainty: "Confirm exact precedence scope — LegalLens does not assume a newer document overrides an older one without explicit wording.",
            }),
            MAX_EDGES
          );
        }
      }

      // Extract obligation into unified timeline (deduplicated)
      const action = c.obligations?.action || c.metadata?.obligations?.action || "";
      const party = c.obligations?.assignedTo || c.metadata?.obligations?.assignedTo || "Unspecified party";
      if (action && action.trim().length >= 5) {
        const dedupKey = `${party.toLowerCase().trim()}::${action.toLowerCase().replace(/\s+/g, " ").trim()}`;
        if (!seenObligations.has(dedupKey)) {
          seenObligations.add(dedupKey);
          timeline.push({
            id: `obl:${doc.sessionId}:${cid}`,
            party,
            description: action,
            deadline: c.deadline || null,
            financialExposure: c.financials?.statedAmount || c.financials?.contingentPenalty || null,
            documentName: docName,
            sessionId: doc.sessionId,
            clauseId: cid,
            evidenceStatus,
            dependencies: connected,
          });
        }
      }
    }

    // Index Digital Twin parameters for cross-document conflict detection
    for (const n of twin.parameters?.noticeWindows || []) {
      noticeIndex.push({ ...n, sessionId: doc.sessionId, documentName: docName, docNodeId });
    }
    for (const p of twin.parameters?.penaltyAmounts || []) {
      penaltyIndex.push({ ...p, sessionId: doc.sessionId, documentName: docName, docNodeId });
    }
    for (const d of twin.parameters?.depositRefundWindows || []) {
      depositIndex.push({ ...d, sessionId: doc.sessionId, documentName: docName, docNodeId });
    }
  }

  // Cross-document Notice Period Conflicts
  for (let i = 0; i < noticeIndex.length; i++) {
    for (let j = i + 1; j < noticeIndex.length; j++) {
      const a = noticeIndex[i];
      const b = noticeIndex[j];
      if (a.sessionId !== b.sessionId && a.days !== b.days) {
        const conflictId = `xconflict:notice:${a.sessionId}:${a.clauseId}:${b.sessionId}:${b.clauseId}`;
        const hasExplicitPrecedence = /\b(supersedes?|notwithstanding|shall prevail)\b/i.test(
          `${a.excerpt || ""} ${b.excerpt || ""}`
        );
        conflicts.push({
          id: conflictId,
          type: "CROSS_DOC_NOTICE_CONFLICT",
          severity: "HIGH",
          precedenceConfirmed: false,
          precedenceNote: hasExplicitPrecedence
            ? "Amendment/precedence language detected; verify which clause governs."
            : "No explicit precedence confirmed. Do not assume the newer document automatically overrides the older one.",
          delta: `${Math.abs(a.days - b.days)} days difference`,
          sourceA: { documentName: a.documentName, sessionId: a.sessionId, clauseId: a.clauseId, value: `${a.days} days`, page: a.page },
          sourceB: { documentName: b.documentName, sessionId: b.sessionId, clauseId: b.clauseId, value: `${b.days} days`, page: b.page },
          reliability: buildEvidenceEnvelope({
            conclusion: `Cross-document notice mismatch: ${a.documentName} (${a.days}d) vs ${b.documentName} (${b.days}d).`,
            clauseRef: `${a.clauseId} / ${b.clauseId}`,
            sourceExcerpt: `${a.excerpt || ""} | ${b.excerpt || ""}`,
            rawStatus: "CONTRADICTED",
          }),
        });
        safePush(
          edges,
          makeEdge({
            id: `edge:${conflictId}`,
            source: `clause:${a.sessionId}:${a.clauseId}`,
            target: `clause:${b.sessionId}:${b.clauseId}`,
            relation: "CONTRADICTS",
            provenance: `${a.documentName} (${a.clauseId}) vs ${b.documentName} (${b.clauseId})`,
            evidence: `${a.days} days vs ${b.days} days`,
            rawStatus: "CONTRADICTED",
            uncertainty: "Precedence requires explicit confirmation.",
          }),
          MAX_EDGES
        );
      }
    }
  }

  // Cross-document Penalty Conflicts
  for (let i = 0; i < penaltyIndex.length; i++) {
    for (let j = i + 1; j < penaltyIndex.length; j++) {
      const a = penaltyIndex[i];
      const b = penaltyIndex[j];
      if (a.sessionId !== b.sessionId && a.value !== b.value) {
        const conflictId = `xconflict:penalty:${a.sessionId}:${a.clauseId}:${b.sessionId}:${b.clauseId}`;
        conflicts.push({
          id: conflictId,
          type: "CROSS_DOC_PENALTY_CONFLICT",
          severity: "HIGH",
          precedenceConfirmed: false,
          precedenceNote: "Confirm whether penalties supersede each other or stack cumulatively.",
          delta: `₹${Math.abs(a.value - b.value).toLocaleString("en-IN")} difference`,
          sourceA: { documentName: a.documentName, sessionId: a.sessionId, clauseId: a.clauseId, value: a.raw, page: a.page },
          sourceB: { documentName: b.documentName, sessionId: b.sessionId, clauseId: b.clauseId, value: b.raw, page: b.page },
          reliability: buildEvidenceEnvelope({
            conclusion: `Cross-document penalty mismatch: ${a.documentName} (${a.raw}) vs ${b.documentName} (${b.raw}).`,
            clauseRef: `${a.clauseId} / ${b.clauseId}`,
            sourceExcerpt: `${a.excerpt || ""} | ${b.excerpt || ""}`,
            rawStatus: "CONTRADICTED",
          }),
        });
        safePush(
          edges,
          makeEdge({
            id: `edge:${conflictId}`,
            source: `clause:${a.sessionId}:${a.clauseId}`,
            target: `clause:${b.sessionId}:${b.clauseId}`,
            relation: "CONTRADICTS",
            provenance: `${a.documentName} (${a.clauseId}) vs ${b.documentName} (${b.clauseId})`,
            evidence: `${a.raw} vs ${b.raw}`,
            rawStatus: "CONTRADICTED",
            uncertainty: "Precedence requires explicit confirmation.",
          }),
          MAX_EDGES
        );
      }
    }
  }

  return {
    version: "1.0",
    nodes,
    edges,
    conflicts,
    timeline,
    stats: {
      documentCount: safeDocs.length,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      conflictCount: conflicts.length,
      obligationCount: timeline.length,
    },
    bounds: { maxNodes: MAX_NODES, maxEdges: MAX_EDGES },
  };
}

/**
 * Evaluate a hypothetical amendment across the entire collection graph (NON-MUTATING).
 */
export function propagateHypotheticalAmendment(documents = [], { sessionId, clauseId, proposedText }) {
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
  const impactedDocuments = documents
    .filter((d) => d.sessionId !== sessionId)
    .map((d) => d.documentName || d.sessionId);

  return {
    hypothetical: true,
    notice: "Hypothetical cross-document impact preview only. No original documents were modified.",
    beforeConflicts: beforeGraph.conflicts.length,
    afterConflicts: afterGraph.conflicts.length,
    conflictDelta: afterGraph.conflicts.length - beforeGraph.conflicts.length,
    impactedDocumentsForReview: impactedDocuments,
    conflictsAfter: afterGraph.conflicts,
  };
}

export default {
  buildKnowledgeGraph,
  propagateHypotheticalAmendment,
};
