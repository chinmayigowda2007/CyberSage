import { FindingRecord, OverallRisk, Severity } from '../../shared/types.js';
import { CodeAnalysisOutput } from './codeAnalysisAgent.js';
import { DataProtectionOutput } from './dataProtectionAgent.js';
import { DependencyAnalysisOutput } from './dependencyAnalysisAgent.js';

export interface PrioritizedFindingDraft extends FindingRecord {
  severityReasoning: string;
}

export interface RiskAnalysisOutput {
  agentId: 'agent-4-risk-analysis';
  agentName: 'Risk Analysis Agent';
  status: 'Completed' | 'Failed';
  prioritizedFindings: PrioritizedFindingDraft[];
  counts: {
    total: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  overallRisk: OverallRisk;
  projectSummary: string;
  errorDetails?: string;
}

const SEVERITY_ORDER: Record<Severity, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

function classifyDeterministicSeverity(
  hint: Severity,
  confidence: 'High' | 'Medium' | 'Low',
  exploitabilityIndicators: string[]
): { severity: Severity; reasoning: string } {
  // Deterministic rubric:
  // - Critical: High-impact flaw (e.g. SQLi, RCE, Private Key, Cloud Cred, Critical OSV) with High confidence or exploitability evidence.
  // - High: Severe exposure or High-impact flaw with Medium confidence.
  // - Medium: Moderate exposure (debug flags, weak hash without direct auth context, unvalidated redirect) or Low-confidence High flaw.
  // - Low: Hardening advisory or low-confidence informational issue.
  if (hint === 'Critical') {
    if (confidence === 'High' || exploitabilityIndicators.length > 0) {
      return {
        severity: 'Critical',
        reasoning: 'Assigned Critical under CyberSage deterministic rubric: high-impact sink or credential exposure backed by direct pattern/context evidence.',
      };
    }
    return {
      severity: 'High',
      reasoning: 'Adjusted from Critical to High under CyberSage deterministic rubric because direct untrusted-source evidence was limited.',
    };
  }

  if (hint === 'High') {
    if (confidence === 'Low') {
      return {
        severity: 'Medium',
        reasoning: 'Adjusted from High to Medium because detection confidence is Low.',
      };
    }
    return {
      severity: 'High',
      reasoning: 'Assigned High under CyberSage deterministic rubric: significant security impact with supporting detection evidence.',
    };
  }

  if (hint === 'Medium') {
    return {
      severity: 'Medium',
      reasoning: 'Assigned Medium under CyberSage deterministic rubric: moderate security impact requiring hardening.',
    };
  }

  return {
    severity: 'Low',
    reasoning: 'Assigned Low under CyberSage deterministic rubric: defensive hardening recommendation.',
  };
}

export async function runRiskAnalysisAgent(
  scanId: string,
  uid: string,
  codeOut: CodeAnalysisOutput,
  dataOut: DataProtectionOutput,
  depOut: DependencyAnalysisOutput
): Promise<RiskAnalysisOutput> {
  try {
    const rawItems: Array<PrioritizedFindingDraft> = [];
    const dedupeKeys = new Set<string>();
    let seq = 1;

    for (const item of codeOut.findings) {
      const key = `${item.ruleId}::${item.filePath}::${item.lineNumber}`;
      if (dedupeKeys.has(key)) continue;
      dedupeKeys.add(key);

      const { severity, reasoning } = classifyDeterministicSeverity(
        item.severityHint,
        item.confidence,
        item.exploitabilityIndicators
      );

      rawItems.push({
        findingId: `${scanId}-f-${seq++}`,
        scanId,
        uid,
        ruleId: item.ruleId,
        name: item.name,
        severity,
        category: 'Code Analysis',
        filePath: item.filePath,
        lineNumber: item.lineNumber,
        explanation: `${item.explanation} ${reasoning}`,
        impact: item.impact,
        confidence: item.confidence,
        remediation: item.remediation,
        saferExample: item.saferExample,
        whyFixWorks: item.whyFixWorks,
        verificationStatus: 'Pending',
        evidence: item.evidence,
        severityReasoning: reasoning,
      });
    }

    for (const item of dataOut.findings) {
      // Consolidate if same file + line already flagged as secret
      const key = `SECRET::${item.filePath}::${item.lineNumber}`;
      if (dedupeKeys.has(key)) continue;
      dedupeKeys.add(key);

      const { severity, reasoning } = classifyDeterministicSeverity(
        item.severityHint,
        item.confidence,
        item.exploitabilityIndicators
      );

      rawItems.push({
        findingId: `${scanId}-f-${seq++}`,
        scanId,
        uid,
        ruleId: item.ruleId,
        name: item.name,
        severity,
        category: 'Data Protection',
        filePath: item.filePath,
        lineNumber: item.lineNumber,
        explanation: `${item.explanation} ${reasoning}`,
        impact: item.impact,
        confidence: item.confidence,
        remediation: item.remediation,
        saferExample: item.saferExample,
        whyFixWorks: item.whyFixWorks,
        verificationStatus: 'Pending',
        evidence: item.maskedEvidence,
        severityReasoning: reasoning,
      });
    }

    for (const item of depOut.findings) {
      const key = `DEP::${item.packageName}::${item.packageVersion}::${item.filePath}`;
      if (dedupeKeys.has(key)) continue;
      dedupeKeys.add(key);

      const { severity, reasoning } = classifyDeterministicSeverity(
        item.severityHint,
        item.confidence,
        ['Confirmed public advisory returned by OSV']
      );

      rawItems.push({
        findingId: `${scanId}-f-${seq++}`,
        scanId,
        uid,
        ruleId: item.ruleId,
        name: item.name,
        severity,
        category: 'Dependency Analysis',
        filePath: item.filePath,
        lineNumber: item.lineNumber,
        explanation: `${item.explanation} ${reasoning}`,
        impact: item.impact,
        confidence: item.confidence,
        remediation: item.remediation,
        saferExample: item.saferExample,
        whyFixWorks: item.whyFixWorks,
        verificationStatus: 'Pending',
        evidence: item.evidence,
        advisoryRef: item.advisoryRef,
        packageName: item.packageName,
        packageVersion: item.packageVersion,
        dependencyStatus: item.dependencyStatus,
        severityReasoning: reasoning,
      });
    }

    // Sort by severity then confidence
    rawItems.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

    const counts = {
      total: rawItems.length,
      critical: rawItems.filter((f) => f.severity === 'Critical').length,
      high: rawItems.filter((f) => f.severity === 'High').length,
      medium: rawItems.filter((f) => f.severity === 'Medium').length,
      low: rawItems.filter((f) => f.severity === 'Low').length,
    };

    let overallRisk: OverallRisk = 'Minimal';
    if (counts.critical > 0) overallRisk = 'Critical';
    else if (counts.high > 0) overallRisk = 'High';
    else if (counts.medium > 0) overallRisk = 'Medium';
    else if (counts.low > 0) overallRisk = 'Low';

    const osvNote = depOut.osvReachable
      ? ''
      : ' Note: Dependency OSV lookup was unavailable during this run; unresolved or unverified packages must not be assumed safe.';

    const projectSummary =
      counts.total === 0
        ? `No confirmed issues were detected across ${codeOut.filesScanned} source/config files and ${depOut.manifestsScanned} dependency manifests.${osvNote}`
        : `Consolidated ${counts.total} findings (${counts.critical} Critical, ${counts.high} High, ${counts.medium} Medium, ${counts.low} Low). Overall deterministic project risk: ${overallRisk}.${osvNote}`;

    return {
      agentId: 'agent-4-risk-analysis',
      agentName: 'Risk Analysis Agent',
      status: 'Completed',
      prioritizedFindings: rawItems,
      counts,
      overallRisk,
      projectSummary,
    };
  } catch (err) {
    return {
      agentId: 'agent-4-risk-analysis',
      agentName: 'Risk Analysis Agent',
      status: 'Failed',
      prioritizedFindings: [],
      counts: { total: 0, critical: 0, high: 0, medium: 0, low: 0 },
      overallRisk: 'Minimal',
      projectSummary: 'Risk Analysis Agent encountered an error while consolidating findings.',
      errorDetails: err instanceof Error ? err.message : 'Unexpected error in Risk Analysis Agent',
    };
  }
}
