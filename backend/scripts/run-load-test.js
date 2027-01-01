/**
 * LegalLens 2.0 — Phase 16.1 Full-Pipeline Application Performance & Load Benchmark
 *
 * Benchmarks actual deterministic intelligence engines (NOT /api/health!) at concurrency 5, 10, 20:
 * - Document session registration & evidence verification
 * - Digital Twin scenario simulation
 * - Contract version comparison
 * - Multi-document Knowledge Graph construction & conflict detection
 * - Collaborative review workspace lifecycle (create -> invite -> comment -> proposal -> transition -> report -> delete)
 *
 * Run: node backend/scripts/run-load-test.js
 */

import documentSessionService from "../src/services/documentSessionService.js";
import { buildContractDigitalTwin, simulateExitScenario } from "../src/services/digitalTwinEngine.js";
import { compareContractVersions } from "../src/services/contractDiffEngine.js";
import { buildKnowledgeGraph } from "../src/services/knowledgeGraphService.js";
import reviewService from "../src/services/reviewWorkspaceService.js";

const SAMPLE_CLAUSES_V1 = [
  {
    clauseId: "CLAUSE_01",
    title: "Termination Notice",
    category: "Termination",
    clauseText: "Either party may terminate this agreement with 60 days prior written notice.",
    riskLevel: "HIGH",
    evidence: { status: "VERIFIED_EXACT", verifiedPage: 2, pageVerified: true },
  },
  {
    clauseId: "CLAUSE_02",
    title: "Early Exit Penalty",
    category: "Financial",
    clauseText: "Early exit without completing 60 days notice incurs a fixed penalty of INR 20,000.",
    riskLevel: "HIGH",
    evidence: { status: "VERIFIED_EXACT", verifiedPage: 3, pageVerified: true },
  },
];

const SAMPLE_CLAUSES_V2 = [
  {
    clauseId: "CLAUSE_01",
    title: "Termination Notice",
    category: "Termination",
    clauseText: "Either party may terminate this agreement with 90 days prior written notice.",
    riskLevel: "HIGH",
    evidence: { status: "VERIFIED_EXACT", verifiedPage: 2, pageVerified: true },
  },
  {
    clauseId: "CLAUSE_02",
    title: "Early Exit Penalty",
    category: "Financial",
    clauseText: "Early exit without completing 90 days notice incurs a fixed penalty of INR 35,000.",
    riskLevel: "HIGH",
    evidence: { status: "VERIFIED_EXACT", verifiedPage: 3, pageVerified: true },
  },
];

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  return {
    p50Ms: Number(idx(0.5).toFixed(2)),
    p95Ms: Number(idx(0.95).toFixed(2)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
  };
}

async function runBatch(name, concurrency, fn) {
  const memBefore = process.memoryUsage().heapUsed;
  const times = [];
  let errors = 0;
  const wallStart = performance.now();

  await Promise.all(
    Array.from({ length: concurrency }, async (_, i) => {
      const t0 = performance.now();
      try {
        await fn(i);
      } catch {
        errors++;
      } finally {
        times.push(performance.now() - t0);
      }
    })
  );

  const wallMs = performance.now() - wallStart;
  const memAfter = process.memoryUsage().heapUsed;
  return {
    pipeline: name,
    concurrency,
    errors,
    errorRate: `${((errors / concurrency) * 100).toFixed(1)}%`,
    wallMs: Number(wallMs.toFixed(2)),
    throughputOpsPerSec: Number(((concurrency / wallMs) * 1000).toFixed(1)),
    heapDeltaMB: Number(((memAfter - memBefore) / 1024 / 1024).toFixed(2)),
    ...stats(times),
  };
}

async function main() {
  const results = [];
  for (const concurrency of [5, 10, 20]) {
    documentSessionService._resetDocumentSessions();
    reviewService._resetReviewWorkspaces();

    results.push(
      await runBatch("contract_diff", concurrency, () => {
        compareContractVersions(
          { documentName: "v1.pdf", clauses: SAMPLE_CLAUSES_V1 },
          { documentName: "v2.pdf", clauses: SAMPLE_CLAUSES_V2 },
          { userParty: "neutral" }
        );
      })
    );

    results.push(
      await runBatch("digital_twin_simulation", concurrency, () => {
        const twin = buildContractDigitalTwin({ clauses: SAMPLE_CLAUSES_V1 });
        simulateExitScenario(twin, { noticeDaysGiven: 30, scenarioType: "early_termination" });
      })
    );

    results.push(
      await runBatch("knowledge_graph_build", concurrency, (i) => {
        buildKnowledgeGraph(
          [
            { sessionId: `d1_${i}`, documentName: "Master.pdf", role: "MASTER_AGREEMENT", clauses: SAMPLE_CLAUSES_V1 },
            { sessionId: `d2_${i}`, documentName: "Amendment_1.pdf", role: "AMENDMENT", clauses: SAMPLE_CLAUSES_V2 },
          ],
          { collectionId: `col_load_${i}`, name: `Load Test ${i}` }
        );
      })
    );

    results.push(
      await runBatch("review_workspace_lifecycle", concurrency, (i) => {
        const sid = `load_doc_${i}`;
        const owner = `owner_${i}`;
        documentSessionService.registerSession(sid, {
          ownerId: owner,
          documentName: `Contract_${i}.pdf`,
          clauses: SAMPLE_CLAUSES_V1,
        });
        const ws = reviewService.createWorkspace({
          ownerId: owner,
          ownerEmail: `owner${i}@example.com`,
          name: `WS_${i}`,
          sessionId: sid,
        });
        const inv = reviewService.createInvitation({
          workspaceId: ws.workspaceId,
          ownerId: owner,
          recipientEmail: `rev${i}@example.com`,
          requireVerifiedEmail: true,
          role: "LEGAL_REVIEWER",
        });
        reviewService.acceptInvitation({
          token: inv.token,
          userId: `rev_${i}`,
          userEmail: `rev${i}@example.com`,
          emailVerified: true,
        });
        reviewService.addClauseComment({ workspaceId: ws.workspaceId, userId: `rev_${i}`, clauseId: "CLAUSE_01", text: "Check notice." });
        const prop = reviewService.createAmendmentProposal({ workspaceId: ws.workspaceId, userId: `rev_${i}`, clauseId: "CLAUSE_01", proposedText: "45 days notice." });
        reviewService.transitionProposal({ workspaceId: ws.workspaceId, userId: owner, proposalId: prop.id, nextState: "UNDER_REVIEW" });
        reviewService.buildReviewReport(ws.workspaceId, owner);
        reviewService.deleteWorkspace({ workspaceId: ws.workspaceId, ownerId: owner });
      })
    );
  }

  console.log(
    JSON.stringify(
      {
        mode: "IN_PROCESS_DETERMINISTIC_PIPELINE_LOAD_TEST (No live Gemini/Atlas calls)",
        nodeVersion: process.version,
        timestamp: new Date().toISOString(),
        results,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
