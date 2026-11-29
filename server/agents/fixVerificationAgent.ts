import { FindingRecord, VerificationStatus } from '../../shared/types.js';
import { ScannableFile } from '../security/zipValidator.js';
import { runCodeAnalysisAgent } from './codeAnalysisAgent.js';
import { runDataProtectionAgent } from './dataProtectionAgent.js';
import { runDependencyAnalysisAgent } from './dependencyAnalysisAgent.js';
import { PrioritizedFindingDraft } from './riskAnalysisAgent.js';

export interface FixRecommendationOutput {
  agentId: 'agent-5-fix-verification';
  agentName: 'Fix & Verification Agent';
  status: 'Completed' | 'Failed';
  findings: FindingRecord[];
  remediationCount: number;
  errorDetails?: string;
}

export interface FixVerificationItem {
  findingId: string;
  ruleId: string;
  filePath: string;
  previousStatus: VerificationStatus;
  newStatus: VerificationStatus;
  reason: string;
}

export async function runFixRecommendationAgent(
  prioritized: PrioritizedFindingDraft[]
): Promise<FixRecommendationOutput> {
  try {
    const findings: FindingRecord[] = prioritized.map((item) => ({
      findingId: item.findingId,
      scanId: item.scanId,
      uid: item.uid,
      ruleId: item.ruleId,
      name: item.name,
      severity: item.severity,
      category: item.category,
      filePath: item.filePath,
      lineNumber: item.lineNumber,
      explanation: item.explanation,
      impact: item.impact,
      confidence: item.confidence,
      remediation: item.remediation,
      saferExample: item.saferExample,
      whyFixWorks: item.whyFixWorks,
      verificationStatus: item.verificationStatus,
      evidence: item.evidence,
      advisoryRef: item.advisoryRef,
      packageName: item.packageName,
      packageVersion: item.packageVersion,
      dependencyStatus: item.dependencyStatus,
    }));

    return {
      agentId: 'agent-5-fix-verification',
      agentName: 'Fix & Verification Agent',
      status: 'Completed',
      findings,
      remediationCount: findings.length,
    };
  } catch (err) {
    return {
      agentId: 'agent-5-fix-verification',
      agentName: 'Fix & Verification Agent',
      status: 'Failed',
      findings: [],
      remediationCount: 0,
      errorDetails: err instanceof Error ? err.message : 'Unexpected error in Fix & Verification Agent',
    };
  }
}

export async function verifyFindingsAgainstUpdatedArchive(
  initialFindings: FindingRecord[],
  updatedFiles: ScannableFile[],
  fetchImpl: typeof fetch = fetch
): Promise<FixVerificationItem[]> {
  const [codeRes, dataRes, depRes] = await Promise.all([
    runCodeAnalysisAgent(updatedFiles),
    runDataProtectionAgent(updatedFiles),
    runDependencyAnalysisAgent(updatedFiles, fetchImpl),
  ]);

  const fileSet = new Set(updatedFiles.map((f) => f.path));
  const results: FixVerificationItem[] = [];

  for (const finding of initialFindings) {
    const filePresent = fileSet.has(finding.filePath);

    if (finding.category === 'Code Analysis') {
      if (codeRes.status === 'Failed' || !filePresent) {
        results.push({
          findingId: finding.findingId,
          ruleId: finding.ruleId,
          filePath: finding.filePath,
          previousStatus: finding.verificationStatus,
          newStatus: 'Not verified',
          reason: !filePresent
            ? `File ${finding.filePath} was not present in the updated archive; cannot verify fix.`
            : 'Code Analysis Agent failed during verification.',
        });
        continue;
      }

      const stillPresent = codeRes.findings.some(
        (f) => f.ruleId === finding.ruleId && f.filePath === finding.filePath
      );
      results.push({
        findingId: finding.findingId,
        ruleId: finding.ruleId,
        filePath: finding.filePath,
        previousStatus: finding.verificationStatus,
        newStatus: stillPresent ? 'Unresolved' : 'Resolved',
        reason: stillPresent
          ? `Rule ${finding.ruleId} still detects the pattern in ${finding.filePath}.`
          : `Rule ${finding.ruleId} no longer detects this issue in ${finding.filePath}.`,
      });
      continue;
    }

    if (finding.category === 'Data Protection') {
      if (dataRes.status === 'Failed' || !filePresent) {
        results.push({
          findingId: finding.findingId,
          ruleId: finding.ruleId,
          filePath: finding.filePath,
          previousStatus: finding.verificationStatus,
          newStatus: 'Not verified',
          reason: !filePresent
            ? `File ${finding.filePath} was not present in the updated archive; cannot verify secret removal.`
            : 'Data Protection Agent failed during verification.',
        });
        continue;
      }

      const stillPresent = dataRes.findings.some(
        (f) => f.ruleId === finding.ruleId && f.filePath === finding.filePath
      );
      results.push({
        findingId: finding.findingId,
        ruleId: finding.ruleId,
        filePath: finding.filePath,
        previousStatus: finding.verificationStatus,
        newStatus: stillPresent ? 'Unresolved' : 'Resolved',
        reason: stillPresent
          ? `Credential pattern ${finding.ruleId} is still detected in ${finding.filePath}.`
          : `Credential pattern ${finding.ruleId} is no longer present in ${finding.filePath}.`,
      });
      continue;
    }

    // Dependency Analysis verification
    if (!depRes.osvReachable || depRes.status === 'Failed' || !filePresent) {
      results.push({
        findingId: finding.findingId,
        ruleId: finding.ruleId,
        filePath: finding.filePath,
        previousStatus: finding.verificationStatus,
        newStatus: 'Not verified',
        reason: !filePresent
          ? `Manifest ${finding.filePath} was not present in the updated archive.`
          : 'OSV vulnerability database lookup was unavailable during verification.',
      });
      continue;
    }

    const pkgCheck = depRes.checks.find(
      (c) => c.packageName === finding.packageName && c.filePath === finding.filePath
    );
    if (!pkgCheck) {
      results.push({
        findingId: finding.findingId,
        ruleId: finding.ruleId,
        filePath: finding.filePath,
        previousStatus: finding.verificationStatus,
        newStatus: 'Resolved',
        reason: `Package ${finding.packageName} was removed from ${finding.filePath}.`,
      });
    } else if (pkgCheck.status === 'NO MATCHING ADVISORY RETURNED') {
      results.push({
        findingId: finding.findingId,
        ruleId: finding.ruleId,
        filePath: finding.filePath,
        previousStatus: finding.verificationStatus,
        newStatus: 'Resolved',
        reason: `Updated version ${pkgCheck.version} of ${pkgCheck.packageName} returned no matching OSV advisories.`,
      });
    } else if (pkgCheck.status === 'VULNERABLE') {
      results.push({
        findingId: finding.findingId,
        ruleId: finding.ruleId,
        filePath: finding.filePath,
        previousStatus: finding.verificationStatus,
        newStatus: 'Unresolved',
        reason: `${pkgCheck.packageName}@${pkgCheck.version} still matches OSV advisories (${pkgCheck.advisories.join(', ')}).`,
      });
    } else {
      results.push({
        findingId: finding.findingId,
        ruleId: finding.ruleId,
        filePath: finding.filePath,
        previousStatus: finding.verificationStatus,
        newStatus: 'Not verified',
        reason: `Package check status for ${pkgCheck.packageName} is ${pkgCheck.status}.`,
      });
    }
  }

  return results;
}
