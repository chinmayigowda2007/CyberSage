export type Severity = 'Critical' | 'High' | 'Medium' | 'Low';
export type OverallRisk = 'Critical' | 'High' | 'Medium' | 'Low' | 'Minimal';
export type Confidence = 'High' | 'Medium' | 'Low';
export type FindingCategory = 'Code Analysis' | 'Data Protection' | 'Dependency Analysis';
export type VerificationStatus = 'Pending' | 'Resolved' | 'Unresolved' | 'Not verified';
export type AgentStatus = 'Pending' | 'Running' | 'Completed' | 'Failed';
export type ScanStatus = 'pending' | 'running' | 'completed' | 'partial' | 'failed';
export type SourceType = 'live' | 'demo';
export type DemoType = 'secure-starter' | 'vulnerable-demo' | 'dependency-demo';
export type DependencyLookupStatus =
  | 'VULNERABLE'
  | 'NO MATCHING ADVISORY RETURNED'
  | 'VERSION UNRESOLVED'
  | 'LOOKUP UNAVAILABLE';

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  email: string;
  createdAt: string;
}

export interface ProjectRecord {
  projectId: string;
  uid: string;
  name: string;
  lastScanId: string;
  lastScannedAt: string;
  scanCount: number;
  lastRiskLevel: OverallRisk;
}

export interface ScanRecord {
  scanId: string;
  uid: string;
  projectName: string;
  timestamp: string;
  sourceType: SourceType;
  status: ScanStatus;
  totalFindings: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  overallRisk: OverallRisk;
  fileCount?: number;
  demoType?: string;
  summary?: string;
}

export interface FindingRecord {
  findingId: string;
  scanId: string;
  uid: string;
  ruleId: string;
  name: string;
  severity: Severity;
  category: FindingCategory;
  filePath: string;
  lineNumber: number;
  explanation: string;
  impact: string;
  confidence: Confidence;
  remediation: string;
  saferExample?: string;
  whyFixWorks?: string;
  verificationStatus: VerificationStatus;
  evidence?: string;
  advisoryRef?: string;
  packageName?: string;
  packageVersion?: string;
  dependencyStatus?: DependencyLookupStatus | string;
}

export interface AgentRunRecord {
  agentId: string;
  scanId: string;
  uid: string;
  name: string;
  responsibility?: string;
  status: AgentStatus;
  startTimestamp?: string;
  endTimestamp?: string;
  findingsCount: number;
  inputSummary?: string;
  outputSummary?: string;
  errorDetails?: string;
}

export interface ReportMetadataRecord {
  reportId: string;
  scanId: string;
  uid: string;
  projectName?: string;
  sourceType?: SourceType;
  generatedTimestamp: string;
  reportFormat: string;
  overallRisk?: OverallRisk;
  summary: string;
}

export interface DependencyCheckSummary {
  packageName: string;
  ecosystem: string;
  version: string;
  filePath: string;
  status: DependencyLookupStatus;
  advisories: string[];
  severityNote?: string;
}

export interface ScanBundle {
  scan: ScanRecord;
  findings: FindingRecord[];
  agentRuns: AgentRunRecord[];
  report: ReportMetadataRecord;
  dependencyChecks?: DependencyCheckSummary[];
  persistedOnServer: boolean;
}

export interface SampleRecord {
  recordId: string;
  category:
    | 'A: Code Analysis'
    | 'B: Data Protection'
    | 'C: Dependency'
    | 'D: Risk Analysis'
    | 'E: Remediation';
  title: string;
  description: string;
  example: string;
  learningExplanation: string;
  recommendedSolution: string;
  metadata?: Record<string, string>;
  isSynthetic: true;
}

export interface VerificationResult {
  scanId: string;
  checkedAt: string;
  resolvedCount: number;
  unresolvedCount: number;
  notVerifiedCount: number;
  results: Array<{
    findingId: string;
    ruleId: string;
    filePath: string;
    previousStatus: VerificationStatus;
    newStatus: VerificationStatus;
    reason: string;
  }>;
  persistedOnServer: boolean;
}
