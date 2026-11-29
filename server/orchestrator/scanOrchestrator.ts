import crypto from 'crypto';
import {
  AgentRunRecord,
  DemoType,
  ReportMetadataRecord,
  ScanBundle,
  ScanRecord,
  ScanStatus,
  SourceType,
} from '../../shared/types.js';
import { CodeAnalysisOutput, runCodeAnalysisAgent } from '../agents/codeAnalysisAgent.js';
import { DataProtectionOutput, runDataProtectionAgent } from '../agents/dataProtectionAgent.js';
import { DependencyAnalysisOutput, runDependencyAnalysisAgent } from '../agents/dependencyAnalysisAgent.js';
import { FixRecommendationOutput, runFixRecommendationAgent } from '../agents/fixVerificationAgent.js';
import { RiskAnalysisOutput, runRiskAnalysisAgent } from '../agents/riskAnalysisAgent.js';
import { validateAndInspectZip } from '../security/zipValidator.js';
import { logScanStage } from '../services/scanLogger.js';

export interface OrchestratorInput {
  scanId?: string;
  uid: string;
  projectName: string;
  zipBuffer: Buffer;
  sourceType: SourceType;
  demoType?: DemoType;
  fetchImpl?: typeof fetch;
  onAgentStatusUpdate?: (agentRuns: AgentRunRecord[]) => Promise<void>;
}

const AGENT_STAGE_1_TIMEOUT_MS = 20000;
const AGENT_STAGE_2_TIMEOUT_MS = 10000;
const AGENT_STAGE_3_TIMEOUT_MS = 10000;

async function runAgentWithTimeout<T>(
  promiseFactory: () => Promise<T>,
  timeoutMs: number,
  onTimeout: () => T
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promiseFactory(),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(onTimeout()), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function runMultiAgentScan(input: OrchestratorInput): Promise<ScanBundle> {
  const scanId = input.scanId || `scan-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const startedAt = new Date().toISOString();
  const scanStartMs = Date.now();

  // Step 1: Safe ZIP validation in memory
  const zipStartMs = Date.now();
  logScanStage({ scanId, uid: input.uid, stage: 'zip_validation', event: 'start' });
  const zipValidation = await validateAndInspectZip(input.zipBuffer);
  if (!zipValidation.valid) {
    logScanStage({
      scanId,
      uid: input.uid,
      stage: 'zip_validation',
      event: 'fail',
      durationMs: Date.now() - zipStartMs,
      detail: zipValidation.error || 'ZIP validation failed',
    });
    throw new Error(zipValidation.error || 'Uploaded ZIP archive failed security validation.');
  }

  const files = zipValidation.files;
  logScanStage({
    scanId,
    uid: input.uid,
    stage: 'zip_validation',
    event: 'complete',
    durationMs: Date.now() - zipStartMs,
    meta: {
      scannableFiles: files.length,
      skippedEntries: zipValidation.skippedEntries,
      totalUncompressedBytes: zipValidation.totalUncompressedBytes,
    },
  });

  const inventorySummary = `${files.length} scannable files (${zipValidation.skippedEntries} non-text/ignored entries skipped)`;

  // Step 2: Create 5 Pending agent records
  const agentRuns: AgentRunRecord[] = [
    {
      agentId: 'agent-1-code-analysis',
      scanId,
      uid: input.uid,
      name: 'Code Analysis Agent',
      responsibility: 'Deterministic static security pattern inspection across source and config files.',
      status: 'Pending',
      findingsCount: 0,
      inputSummary: inventorySummary,
    },
    {
      agentId: 'agent-2-data-protection',
      scanId,
      uid: input.uid,
      name: 'Data Protection Agent',
      responsibility: 'Secret, key, credential, and sensitive config detection with immediate masking.',
      status: 'Pending',
      findingsCount: 0,
      inputSummary: inventorySummary,
    },
    {
      agentId: 'agent-3-dependency-analysis',
      scanId,
      uid: input.uid,
      name: 'Dependency Analysis Agent',
      responsibility: 'Manifest & lockfile extraction with live OSV vulnerability database lookups.',
      status: 'Pending',
      findingsCount: 0,
      inputSummary: inventorySummary,
    },
    {
      agentId: 'agent-4-risk-analysis',
      scanId,
      uid: input.uid,
      name: 'Risk Analysis Agent',
      responsibility: 'Deduplication, deterministic severity classification, and overall project risk scoring.',
      status: 'Pending',
      findingsCount: 0,
      inputSummary: 'Awaiting outputs from Agents 1, 2, and 3',
    },
    {
      agentId: 'agent-5-fix-verification',
      scanId,
      uid: input.uid,
      name: 'Fix & Verification Agent',
      responsibility: 'Safer code remediation guidance and rule-based re-scan verification.',
      status: 'Pending',
      findingsCount: 0,
      inputSummary: 'Awaiting prioritized findings from Agent 4',
    },
  ];

  // Step 3: Mark Agents 1-3 Running and execute concurrently with timeouts
  const stage1StartMs = Date.now();
  const stage1Start = new Date().toISOString();
  agentRuns[0].status = 'Running';
  agentRuns[0].startTimestamp = stage1Start;
  agentRuns[1].status = 'Running';
  agentRuns[1].startTimestamp = stage1Start;
  agentRuns[2].status = 'Running';
  agentRuns[2].startTimestamp = stage1Start;
  if (input.onAgentStatusUpdate) {
    await input.onAgentStatusUpdate([...agentRuns]);
  }

  logScanStage({ scanId, uid: input.uid, stage: 'agents_1_to_3', event: 'start', meta: { fileCount: files.length } });

  const [codeResult, dataResult, depResult] = await Promise.all([
    runAgentWithTimeout<CodeAnalysisOutput>(
      () => runCodeAnalysisAgent(files),
      AGENT_STAGE_1_TIMEOUT_MS,
      () => ({
        agentId: 'agent-1-code-analysis',
        agentName: 'Code Analysis Agent',
        status: 'Failed',
        findings: [],
        filesScanned: 0,
        errorDetails: 'Code Analysis Agent timed out.',
      })
    ),
    runAgentWithTimeout<DataProtectionOutput>(
      () => runDataProtectionAgent(files),
      AGENT_STAGE_1_TIMEOUT_MS,
      () => ({
        agentId: 'agent-2-data-protection',
        agentName: 'Data Protection Agent',
        status: 'Failed',
        findings: [],
        filesScanned: 0,
        errorDetails: 'Data Protection Agent timed out.',
      })
    ),
    runAgentWithTimeout<DependencyAnalysisOutput>(
      () => runDependencyAnalysisAgent(files, input.fetchImpl),
      AGENT_STAGE_1_TIMEOUT_MS,
      () => ({
        agentId: 'agent-3-dependency-analysis',
        agentName: 'Dependency Analysis Agent',
        status: 'Failed',
        findings: [],
        checks: [],
        manifestsScanned: 0,
        osvReachable: false,
        errorDetails: 'Dependency Analysis Agent timed out waiting for OSV response.',
      })
    ),
  ]);

  const stage1DurationMs = Date.now() - stage1StartMs;
  const stage1End = new Date().toISOString();
  logScanStage({
    scanId,
    uid: input.uid,
    stage: 'agents_1_to_3',
    event: 'complete',
    durationMs: stage1DurationMs,
    meta: {
      codeStatus: codeResult.status,
      codeFindings: codeResult.findings.length,
      dataStatus: dataResult.status,
      dataFindings: dataResult.findings.length,
      depStatus: depResult.status,
      depFindings: depResult.findings.length,
    },
  });

  agentRuns[0] = {
    ...agentRuns[0],
    status: codeResult.status,
    endTimestamp: stage1End,
    findingsCount: codeResult.findings.length,
    outputSummary:
      codeResult.status === 'Completed'
        ? `Inspected ${codeResult.filesScanned} source/config files; detected ${codeResult.findings.length} code issues.`
        : codeResult.errorDetails || 'Code analysis failed.',
    ...(codeResult.errorDetails ? { errorDetails: codeResult.errorDetails } : {}),
  };

  agentRuns[1] = {
    ...agentRuns[1],
    status: dataResult.status,
    endTimestamp: stage1End,
    findingsCount: dataResult.findings.length,
    outputSummary:
      dataResult.status === 'Completed'
        ? `Scanned ${dataResult.filesScanned} files; detected ${dataResult.findings.length} masked credential indicators.`
        : dataResult.errorDetails || 'Data protection scan failed.',
    ...(dataResult.errorDetails ? { errorDetails: dataResult.errorDetails } : {}),
  };

  agentRuns[2] = {
    ...agentRuns[2],
    status: depResult.status,
    endTimestamp: stage1End,
    findingsCount: depResult.findings.length,
    outputSummary:
      depResult.status === 'Completed'
        ? `Parsed ${depResult.manifestsScanned} manifests (${depResult.checks.length} dependencies); ${depResult.findings.length} confirmed OSV advisories.`
        : `Parsed ${depResult.manifestsScanned} manifests (${depResult.checks.length} dependencies); OSV lookup unavailable.`,
    ...(depResult.errorDetails ? { errorDetails: depResult.errorDetails } : {}),
  };

  // Step 4: Run Agent 4 (Risk Analysis) after Agents 1-3 finish
  const stage2StartMs = Date.now();
  const stage2Start = new Date().toISOString();
  agentRuns[3].status = 'Running';
  agentRuns[3].startTimestamp = stage2Start;
  agentRuns[3].inputSummary = `Code: ${codeResult.findings.length}, Data: ${dataResult.findings.length}, Dependency: ${depResult.findings.length}`;
  if (input.onAgentStatusUpdate) {
    await input.onAgentStatusUpdate([...agentRuns]);
  }

  logScanStage({ scanId, uid: input.uid, stage: 'agent_4_risk', event: 'start' });
  const riskResult = await runAgentWithTimeout<RiskAnalysisOutput>(
    () => runRiskAnalysisAgent(scanId, input.uid, codeResult, dataResult, depResult),
    AGENT_STAGE_2_TIMEOUT_MS,
    () => ({
      agentId: 'agent-4-risk-analysis',
      agentName: 'Risk Analysis Agent',
      status: 'Failed',
      prioritizedFindings: [],
      counts: { total: 0, critical: 0, high: 0, medium: 0, low: 0 },
      overallRisk: 'Minimal',
      projectSummary: 'Risk Analysis Agent timed out.',
      errorDetails: 'Risk Analysis Agent timed out.',
    })
  );
  const stage2DurationMs = Date.now() - stage2StartMs;
  const stage2End = new Date().toISOString();
  logScanStage({
    scanId,
    uid: input.uid,
    stage: 'agent_4_risk',
    event: riskResult.status === 'Completed' ? 'complete' : 'fail',
    durationMs: stage2DurationMs,
    meta: { totalFindings: riskResult.counts.total, overallRisk: riskResult.overallRisk },
    detail: riskResult.errorDetails,
  });

  agentRuns[3] = {
    ...agentRuns[3],
    status: riskResult.status,
    endTimestamp: stage2End,
    findingsCount: riskResult.counts.total,
    outputSummary: riskResult.projectSummary,
    ...(riskResult.errorDetails ? { errorDetails: riskResult.errorDetails } : {}),
  };

  // Step 5: Run Agent 5 (Fix Recommendations) after Agent 4 finishes
  const stage3StartMs = Date.now();
  const stage3Start = new Date().toISOString();
  agentRuns[4].status = 'Running';
  agentRuns[4].startTimestamp = stage3Start;
  agentRuns[4].inputSummary = `${riskResult.prioritizedFindings.length} prioritized findings`;
  if (input.onAgentStatusUpdate) {
    await input.onAgentStatusUpdate([...agentRuns]);
  }

  logScanStage({ scanId, uid: input.uid, stage: 'agent_5_fix', event: 'start' });
  const fixResult = await runAgentWithTimeout<FixRecommendationOutput>(
    () => runFixRecommendationAgent(riskResult.prioritizedFindings),
    AGENT_STAGE_3_TIMEOUT_MS,
    () => ({
      agentId: 'agent-5-fix-verification',
      agentName: 'Fix & Verification Agent',
      status: 'Failed',
      findings: [],
      remediationCount: 0,
      errorDetails: 'Fix & Verification Agent timed out.',
    })
  );
  const stage3DurationMs = Date.now() - stage3StartMs;
  const stage3End = new Date().toISOString();
  logScanStage({
    scanId,
    uid: input.uid,
    stage: 'agent_5_fix',
    event: fixResult.status === 'Completed' ? 'complete' : 'fail',
    durationMs: stage3DurationMs,
    meta: { remediationCount: fixResult.remediationCount },
    detail: fixResult.errorDetails,
  });

  agentRuns[4] = {
    ...agentRuns[4],
    status: fixResult.status,
    endTimestamp: stage3End,
    findingsCount: fixResult.remediationCount,
    outputSummary:
      fixResult.status === 'Completed'
        ? `Prepared ${fixResult.remediationCount} remediation recommendations and safer coding examples.`
        : fixResult.errorDetails || 'Fix recommendation stage failed.',
    ...(fixResult.errorDetails ? { errorDetails: fixResult.errorDetails } : {}),
  };

  // Step 6: Compute overall scan status honestly
  const failedCount = agentRuns.filter((a) => a.status === 'Failed').length;
  let scanStatus: ScanStatus = 'completed';
  if (failedCount === agentRuns.length) {
    scanStatus = 'failed';
  } else if (failedCount > 0) {
    scanStatus = 'partial';
  }

  const scan: ScanRecord = {
    scanId,
    uid: input.uid,
    projectName: input.projectName.slice(0, 200),
    timestamp: startedAt,
    sourceType: input.sourceType,
    status: scanStatus,
    totalFindings: riskResult.counts.total,
    criticalCount: riskResult.counts.critical,
    highCount: riskResult.counts.high,
    mediumCount: riskResult.counts.medium,
    lowCount: riskResult.counts.low,
    overallRisk: riskResult.overallRisk,
    fileCount: files.length,
    ...(input.demoType ? { demoType: input.demoType } : {}),
    summary: riskResult.projectSummary,
  };

  const report: ReportMetadataRecord = {
    reportId: `rep-${scanId}`,
    scanId,
    uid: input.uid,
    projectName: scan.projectName,
    sourceType: scan.sourceType,
    generatedTimestamp: stage3End,
    reportFormat: 'JSON / HTML / PDF',
    overallRisk: scan.overallRisk,
    summary: riskResult.projectSummary,
  };

  logScanStage({
    scanId,
    uid: input.uid,
    stage: 'orchestrator',
    event: 'complete',
    durationMs: Date.now() - scanStartMs,
    meta: { status: scanStatus, totalFindings: scan.totalFindings, overallRisk: scan.overallRisk },
  });

  return {
    scan,
    findings: fixResult.findings,
    agentRuns,
    report,
    dependencyChecks: depResult.checks,
    persistedOnServer: false,
  };
}
