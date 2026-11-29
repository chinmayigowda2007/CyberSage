import { Confidence, Severity } from '../../shared/types.js';
import { ScannableFile } from '../security/zipValidator.js';

export interface DataProtectionDraft {
  ruleId: string;
  name: string;
  severityHint: Severity;
  filePath: string;
  lineNumber: number;
  explanation: string;
  impact: string;
  confidence: Confidence;
  maskedEvidence: string;
  exploitabilityIndicators: string[];
  remediation: string;
  saferExample: string;
  whyFixWorks: string;
}

export interface DataProtectionOutput {
  agentId: 'agent-2-data-protection';
  agentName: 'Data Protection Agent';
  status: 'Completed' | 'Failed';
  findings: DataProtectionDraft[];
  filesScanned: number;
  errorDetails?: string;
}

interface SecretRule {
  ruleId: string;
  name: string;
  severityHint: Severity;
  confidence: Confidence;
  pattern: RegExp;
  label: string;
  explanation: string;
  impact: string;
  remediation: string;
  saferExample: string;
  whyFixWorks: string;
}

const PLACEHOLDER_TOKENS = new Set([
  'my_gemini_api_key',
  'my_app_url',
  'your_api_key',
  'your_secret',
  'changeme',
  'replace_me',
  'placeholder',
  'example',
  '********redacted',
  'redacted',
]);

const SECRET_RULES: SecretRule[] = [
  {
    ruleId: 'CS-DATA-004',
    name: 'Private Key Material Detected',
    severityHint: 'Critical',
    confidence: 'High',
    pattern: /-----BEGIN\s+(?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/,
    label: 'PRIVATE_KEY',
    explanation: 'A PEM or OpenSSH private key header was detected inside an archive file.',
    impact: 'Exposed private keys allow attackers to decrypt traffic, impersonate servers, or forge signed tokens.',
    remediation: 'Remove the private key from the repository immediately, rotate the key pair, and store it in a managed secret store.',
    saferExample: 'const privateKey = process.env.SIGNING_PRIVATE_KEY;',
    whyFixWorks: 'Keeping private keys in runtime secret stores prevents accidental distribution in source archives.',
  },
  {
    ruleId: 'CS-DATA-005',
    name: 'Cloud Access Key Credential Detected',
    severityHint: 'Critical',
    confidence: 'High',
    pattern: /(?:AKIA[0-9A-Z]{16}|(?:aws_secret_access_key|AZURE_CLIENT_SECRET)\s*[:=]\s*['"`]?[A-Za-z0-9/+_=.-]{12,}['"`]?)/i,
    label: 'CLOUD_CREDENTIAL',
    explanation: 'A cloud provider access key or secret credential pattern was found in source or configuration.',
    impact: 'Leaked cloud credentials can allow unauthorized access to cloud storage, compute, and billing resources.',
    remediation: 'Revoke and rotate the credential, use workload identity/IAM roles, and load secrets from environment variables.',
    saferExample: 'const accessKey = process.env.CLOUD_ACCESS_KEY_ID;',
    whyFixWorks: 'Role-based authentication and server environment secrets eliminate static credentials in repositories.',
  },
  {
    ruleId: 'CS-DATA-006',
    name: 'Database Connection String with Embedded Credentials',
    severityHint: 'Critical',
    confidence: 'High',
    pattern: /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s'"]+?:[^@\s'"]+@[^\s'"]+/i,
    label: 'DATABASE_URL',
    explanation: 'A database connection URI containing an embedded username and password was detected.',
    impact: 'Anyone reading the file or logs can connect directly to the database with full credential privileges.',
    remediation: 'Move the connection URI into a server-side environment secret and rotate the database password.',
    saferExample: 'const dbUrl = process.env.DATABASE_URL;',
    whyFixWorks: 'Separating connection strings from source code prevents credential exposure across forks and build artifacts.',
  },
  {
    ruleId: 'CS-DATA-002',
    name: 'Hardcoded API Key Pattern Detected',
    severityHint: 'High',
    confidence: 'High',
    pattern: /(?:AIza[0-9A-Za-z_-]{20,}|sk-[a-zA-Z0-9_-]{12,}|(?:api_?key|apikey|gemini_api_key|stripe_secret|demo_key)\s*[:=]\s*['"`]([^'"`\s]{8,})['"`])/i,
    label: 'API_KEY',
    explanation: 'A hardcoded API key literal was detected inside the file.',
    impact: 'Exposed API keys can lead to unauthorized service usage, data exfiltration, or quota exhaustion.',
    remediation: 'Remove the literal API key, rotate it, and read it strictly from server-side process.env.',
    saferExample: 'const apiKey = process.env.EXTERNAL_API_KEY;',
    whyFixWorks: 'Server environment secrets stay outside source control and client bundles.',
  },
  {
    ruleId: 'CS-DATA-003',
    name: 'Hardcoded Access Token Detected',
    severityHint: 'High',
    confidence: 'High',
    pattern: /(?:ghp_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|(?:access_?token|auth_?token|bearer_?token)\s*[:=]\s*['"`]([^'"`\s]{10,})['"`])/i,
    label: 'ACCESS_TOKEN',
    explanation: 'A hardcoded personal access token, bot token, or bearer token was detected.',
    impact: 'Exposed tokens allow attackers to impersonate the application or service account.',
    remediation: 'Revoke the token immediately and supply short-lived tokens through secure runtime configuration.',
    saferExample: 'const token = process.env.SERVICE_ACCESS_TOKEN;',
    whyFixWorks: 'Dynamic token injection avoids embedding reusable credentials in application code.',
  },
  {
    ruleId: 'CS-DATA-001',
    name: 'Hardcoded Password Literal Detected',
    severityHint: 'High',
    confidence: 'Medium',
    pattern: /(?:db_?pass(?:word)?|admin_?password|root_?password|smtp_?pass(?:word)?|password)\s*[:=]\s*['"`]([^'"`\s]{6,})['"`]/i,
    label: 'PASSWORD',
    explanation: 'A non-placeholder password literal appears hardcoded in source or configuration.',
    impact: 'Hardcoded passwords enable unauthorized login or lateral movement if the codebase is exposed.',
    remediation: 'Replace hardcoded passwords with environment secrets or salted password hashes stored in your auth provider.',
    saferExample: 'const dbPassword = process.env.DB_PASSWORD;',
    whyFixWorks: 'Removing plaintext passwords from code prevents static secret discovery.',
  },
  {
    ruleId: 'CS-DATA-007',
    name: 'Hardcoded Session or JWT Signing Secret',
    severityHint: 'High',
    confidence: 'High',
    pattern: /(?:jwt_?secret|session_?secret|cookie_?secret|signing_?secret)\s*[:=]\s*['"`]([^'"`\s]{6,})['"`]/i,
    label: 'SIGNING_SECRET',
    explanation: 'A session or JWT signing secret is hardcoded as a literal string.',
    impact: 'Attackers with access to the signing key can forge valid authentication tokens for any user.',
    remediation: 'Inject signing secrets via server environment variables and generate strong random secrets.',
    saferExample: 'const jwtSecret = process.env.JWT_SECRET;',
    whyFixWorks: 'High-entropy environment secrets prevent offline token forgery.',
  },
];

function isPlaceholder(line: string, filePath: string): boolean {
  const lowerLine = line.toLowerCase();
  if (filePath.endsWith('.env.example')) {
    return true;
  }
  if (lowerLine.includes('process.env.') || lowerLine.includes('os.environ')) {
    return true;
  }
  for (const placeholder of PLACEHOLDER_TOKENS) {
    if (lowerLine.includes(`"${placeholder}"`) || lowerLine.includes(`'${placeholder}'`)) {
      return true;
    }
  }
  return false;
}

export function maskSecretEvidence(line: string, label: string): string {
  // Always mask immediately so complete secrets are never retained in memory/logs/DB/reports
  const keyMatch = line.match(/([A-Za-z0-9_.-]+)\s*[:=]/);
  const keyName = keyMatch ? keyMatch[1].toUpperCase() : label;
  return `${keyName} = ********REDACTED`;
}

export async function runDataProtectionAgent(files: ScannableFile[]): Promise<DataProtectionOutput> {
  try {
    const findings: DataProtectionDraft[] = [];
    const seen = new Set<string>();
    let filesScanned = 0;

    for (const file of files) {
      // Do not flag educational example documentation or lockfiles
      if (file.path.endsWith('package-lock.json') || file.path.endsWith('yarn.lock') || file.path.endsWith('pnpm-lock.yaml')) {
        continue;
      }
      filesScanned += 1;
      const lines = file.content.split(/\r?\n/);

      for (let i = 0; i < lines.length; i++) {
        const rawLine = lines[i];
        if (!rawLine.trim() || isPlaceholder(rawLine, file.path)) {
          continue;
        }
        const line = rawLine.length > 4000 ? rawLine.slice(0, 4000) : rawLine;

        for (const rule of SECRET_RULES) {
          if (rule.pattern.test(line)) {
            const key = `${rule.ruleId}::${file.path}::${i + 1}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const masked = maskSecretEvidence(line, rule.label);
            findings.push({
              ruleId: rule.ruleId,
              name: rule.name,
              severityHint: rule.severityHint,
              filePath: file.path,
              lineNumber: i + 1,
              explanation: rule.explanation,
              impact: rule.impact,
              confidence: rule.confidence,
              maskedEvidence: `Line ${i + 1}: ${masked}`,
              exploitabilityIndicators: ['Credential or secret pattern matched directly in archive file'],
              remediation: rule.remediation,
              saferExample: rule.saferExample,
              whyFixWorks: rule.whyFixWorks,
            });
            break; // One secret finding per line to prevent duplicate noise
          }
        }
      }
    }

    return {
      agentId: 'agent-2-data-protection',
      agentName: 'Data Protection Agent',
      status: 'Completed',
      findings,
      filesScanned,
    };
  } catch (err) {
    return {
      agentId: 'agent-2-data-protection',
      agentName: 'Data Protection Agent',
      status: 'Failed',
      findings: [],
      filesScanned: 0,
      errorDetails: err instanceof Error ? err.message : 'Unexpected error in Data Protection Agent',
    };
  }
}
