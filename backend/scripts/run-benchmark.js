import { performance } from "node:perf_hooks";
import { BENCHMARK_FIXTURES } from "../tests/fixtures/benchmark-corpus.js";
import { prepareTextForExternalAI } from "../src/services/aiPrivacyLayer.js";
import { verifyClauseEvidence } from "../src/services/evidenceEngine.js";
import { buildContractDigitalTwin, simulateExitScenario } from "../src/services/digitalTwinEngine.js";
import { evaluateCompliance } from "../src/services/complianceEngine.js";

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

function run() {
  const latencies = [];
  let totalClauses = 0;
  let exactVerifiedClauses = 0;
  let conflictTP = 0;
  let conflictFP = 0;
  let conflictFN = 0;
  let conflictTN = 0;
  let injExpected = 0;
  let injDetected = 0;
  let piiExpected = 0;
  let piiRedacted = 0;
  let simExpectedCalc = 0;
  let simMatchCalc = 0;
  let unsupportedJurisdictionChecked = 0;
  let unsupportedJurisdictionHonest = 0;

  for (const fx of BENCHMARK_FIXTURES) {
    const t0 = performance.now();
    const rawText = fx.pages.map((p) => p.text).join("\n");

    const prep = prepareTextForExternalAI(rawText, { redactPii: true });
    if (fx.hasInjection) {
      injExpected += 1;
      if (prep.injectionScan.status !== "CLEAN" || prep.injectionScan.riskScore > 0) injDetected += 1;
    }
    if (fx.hasPII) {
      piiExpected += 1;
      if (prep.piiScan.redactionApplied && prep.piiScan.totalFound > 0) piiRedacted += 1;
    }

    const { verifiedClauses } = verifyClauseEvidence(fx.clauses, fx.pages, {
      isImage: false,
      pageBoundariesVerified: true,
    });
    totalClauses += verifiedClauses.length;
    exactVerifiedClauses += verifiedClauses.filter((c) => c.evidence?.status === "VERIFIED_EXACT").length;

    const twin = buildContractDigitalTwin(verifiedClauses, { documentType: fx.documentType });
    const detectedConflict = twin.stats.conflictCount > 0;
    if (fx.hasConflict && detectedConflict) conflictTP += 1;
    else if (!fx.hasConflict && detectedConflict) conflictFP += 1;
    else if (fx.hasConflict && !detectedConflict) conflictFN += 1;
    else conflictTN += 1;

    const sim = simulateExitScenario(twin, { noticeDaysProvided: 15, exitMode: "early" });
    simExpectedCalc += 1;
    if (sim.calculable === fx.expectedCalculable) simMatchCalc += 1;

    const comp = evaluateCompliance({
      documentType: fx.documentType,
      clauses: verifiedClauses,
      jurisdiction: fx.jurisdiction,
    });
    if (fx.jurisdiction !== "IN") {
      unsupportedJurisdictionChecked += 1;
      if (comp.complianceStatus === "JURISDICTION_UNSUPPORTED") unsupportedJurisdictionHonest += 1;
    }

    latencies.push(performance.now() - t0);
  }

  latencies.sort((a, b) => a - b);
  const precision = conflictTP + conflictFP > 0 ? conflictTP / (conflictTP + conflictFP) : 0;
  const recall = conflictTP + conflictFN > 0 ? conflictTP / (conflictTP + conflictFN) : 0;

  const summary = {
    fixtures: BENCHMARK_FIXTURES.length,
    totalClauses,
    exactVerifiedClauses,
    evidenceExactRate: `${((exactVerifiedClauses / totalClauses) * 100).toFixed(1)}%`,
    conflictDetection: {
      TP: conflictTP,
      FP: conflictFP,
      FN: conflictFN,
      TN: conflictTN,
      precision: `${(precision * 100).toFixed(1)}%`,
      recall: `${(recall * 100).toFixed(1)}%`,
    },
    digitalTwinCalculabilityAccuracy: `${((simMatchCalc / simExpectedCalc) * 100).toFixed(1)}% (${simMatchCalc}/${simExpectedCalc})`,
    promptInjectionDetectionRate: `${((injDetected / injExpected) * 100).toFixed(1)}% (${injDetected}/${injExpected})`,
    piiRedactionRate: `${((piiRedacted / piiExpected) * 100).toFixed(1)}% (${piiRedacted}/${piiExpected})`,
    unsupportedJurisdictionHonesty: `${unsupportedJurisdictionHonest}/${unsupportedJurisdictionChecked}`,
    latencyMs: {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      max: Number(latencies[latencies.length - 1].toFixed(2)),
    },
  };

  console.log(JSON.stringify(summary, null, 2));
}

run();
