import { Confidence, Severity } from '../../shared/types.js';
import { ScannableFile } from '../security/zipValidator.js';

export interface CodeFindingDraft {
  ruleId: string;
  name: string;
  severityHint: Severity;
  filePath: string;
  lineNumber: number;
  explanation: string;
  impact: string;
  confidence: Confidence;
  evidence: string;
  exploitabilityIndicators: string[];
  remediation: string;
  saferExample: string;
  whyFixWorks: string;
}

export interface CodeAnalysisOutput {
  agentId: 'agent-1-code-analysis';
  agentName: 'Code Analysis Agent';
  status: 'Completed' | 'Failed';
  findings: CodeFindingDraft[];
  filesScanned: number;
  errorDetails?: string;
}

interface CodeRule {
  ruleId: string;
  name: string;
  severityHint: Severity;
  extensions: string[];
  pattern: RegExp;
  taintHint?: RegExp;
  explanation: string;
  impact: string;
  remediation: string;
  saferExample: string;
  whyFixWorks: string;
}

const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.php', '.rb', '.go', '.java', '.cs', '.html', '.htm', '.yml', '.yaml', '.json', '.env',
]);

const UNTRUSTED_INPUT_REGEX = /(req\.(query|body|params|headers|cookies)|request\.(args|form|json|data|GET|POST)|location\.(search|hash)|window\.location|userInput|input|params\[)/i;

const CODE_RULES: CodeRule[] = [
  {
    ruleId: 'CS-CODE-001',
    name: 'Unsafe SQL Query Concatenation',
    severityHint: 'Critical',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.php'],
    pattern: /(?:SELECT|INSERT|UPDATE|DELETE)\b[\s\S]{0,80}(?:\+\s*[a-zA-Z_$][\w$.]*|\$\{[^}]+\}|%\s*\(|f["'][^"']*\{)/i,
    taintHint: UNTRUSTED_INPUT_REGEX,
    explanation: 'A SQL statement is constructed using string concatenation or template interpolation instead of bound parameters.',
    impact: 'Untrusted input inside SQL syntax can alter query structure, expose sensitive database tables, or modify records.',
    remediation: 'Replace dynamic SQL string building with parameterized queries or prepared statements supported by your database driver.',
    saferExample: "await db.query('SELECT id, name FROM items WHERE category = $1', [category]);",
    whyFixWorks: 'Parameterized queries transmit SQL structure and parameter values separately so user input cannot change query operators.',
  },
  {
    ruleId: 'CS-CODE-002',
    name: 'Unsafe OS Command Execution',
    severityHint: 'Critical',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.php'],
    pattern: /\b(?:exec|execSync)\s*\([^)]*(?:\+|\$\{)|spawn(?:Sync)?\s*\([^)]*shell\s*:\s*true|os\.system\s*\(|subprocess\.(?:run|Popen|call)\s*\([^)]*shell\s*=\s*True/,
    taintHint: UNTRUSTED_INPUT_REGEX,
    explanation: 'A system command is invoked through a shell interpreter or with concatenated dynamic arguments.',
    impact: 'Shell metacharacters in untrusted input can execute arbitrary operating system commands on the host.',
    remediation: 'Use execFile or spawn with shell: false and pass arguments as a validated array rather than a concatenated shell command.',
    saferExample: "execFile('convert', [safeInputPath, safeOutputPath], { shell: false });",
    whyFixWorks: 'Invoking binaries without a shell prevents command separators such as ;, &&, or backticks from being interpreted.',
  },
  {
    ruleId: 'CS-CODE-003',
    name: 'Dangerous Dynamic Code Execution (eval / Function)',
    severityHint: 'High',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py'],
    pattern: /\beval\s*\(|new\s+Function\s*\(|setTimeout\s*\(\s*["'`][^"'`]*\$\{/,
    taintHint: UNTRUSTED_INPUT_REGEX,
    explanation: 'Dynamic code execution via eval() or new Function() compiles and runs string expressions at runtime.',
    impact: 'If any external or user-controlled string reaches this call, attackers gain arbitrary code execution in the runtime.',
    remediation: 'Replace eval() or new Function() with JSON.parse(), safe lookup maps, or dedicated expression parsers.',
    saferExample: 'const parsed = JSON.parse(rawPayload);',
    whyFixWorks: 'JSON.parse and static dispatch tables treat input strictly as inert data rather than executable code.',
  },
  {
    ruleId: 'CS-CODE-004',
    name: 'Unsafe HTML Rendering Indicator (XSS)',
    severityHint: 'High',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.html', '.htm'],
    pattern: /dangerouslySetInnerHTML|document\.write\s*\(/,
    taintHint: UNTRUSTED_INPUT_REGEX,
    explanation: 'Raw HTML injection sinks bypass framework output escaping and insert unescaped markup directly into the DOM.',
    impact: 'Untrusted content containing script tags or event handlers can execute JavaScript in a user session.',
    remediation: 'Use standard JSX text interpolation or textContent; if rich HTML is unavoidable, sanitize it first with a strict allowlist.',
    saferExample: '<div className="content">{userComment}</div>',
    whyFixWorks: 'Framework text bindings escape special HTML characters automatically so markup cannot execute as scripts.',
  },
  {
    ruleId: 'CS-CODE-005',
    name: 'Unsafe DOM innerHTML / outerHTML Assignment',
    severityHint: 'High',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.html', '.htm'],
    pattern: /\.(?:innerHTML|outerHTML)\s*=\s*(?!['"`]\s*['"`])/,
    taintHint: UNTRUSTED_INPUT_REGEX,
    explanation: 'Assigning dynamic values to innerHTML or outerHTML parses the string as live HTML markup.',
    impact: 'If untrusted text reaches innerHTML, cross-site scripting payloads can steal tokens or perform unauthorized actions.',
    remediation: 'Assign plain text using element.textContent or build DOM elements programmatically.',
    saferExample: 'statusBanner.textContent = message;',
    whyFixWorks: 'textContent sets raw text nodes without invoking the browser HTML parser.',
  },
  {
    ruleId: 'CS-CODE-006',
    name: 'Insecure TLS Certificate Verification Disabled',
    severityHint: 'High',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py'],
    pattern: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]0['"]|verify\s*=\s*False/,
    explanation: 'TLS certificate validation is explicitly disabled for outbound HTTPS or TLS connections.',
    impact: 'Network intermediaries can present forged certificates to intercept or tamper with encrypted API traffic.',
    remediation: 'Enable certificate verification by default and configure trusted CA certificates where private endpoints are used.',
    saferExample: 'const agent = new https.Agent({ rejectUnauthorized: true });',
    whyFixWorks: 'Verifying server certificates against trusted CAs ensures encrypted connections reach the authentic host.',
  },
  {
    ruleId: 'CS-CODE-007',
    name: 'Weak Cryptographic Algorithm or Predictable Randomness',
    severityHint: 'Medium',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py'],
    pattern: /createHash\s*\(\s*['"](?:md5|sha1)['"]\s*\)|hashlib\.(?:md5|sha1)\s*\(|Math\.random\s*\(\s*\).*(?:token|secret|key|password|session)/i,
    explanation: 'A legacy hash algorithm (MD5/SHA-1) or non-cryptographic Math.random() call was detected in code.',
    impact: 'Weak hashes are vulnerable to collision and fast offline cracking; Math.random() values can be predicted by attackers.',
    remediation: 'Use SHA-256/scrypt/Argon2 for hashing and crypto.randomBytes() or secrets.token_urlsafe() for security tokens.',
    saferExample: "const token = crypto.randomBytes(32).toString('hex');",
    whyFixWorks: 'CSPRNGs draw unpredictable entropy from the operating system, and modern KDFs resist brute-force attacks.',
  },
  {
    ruleId: 'CS-CODE-008',
    name: 'Potential Path Traversal in File Operation',
    severityHint: 'High',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py'],
    pattern: /(?:fs\.(?:readFile|readFileSync|writeFile|writeFileSync|createReadStream)|res\.sendFile|open)\s*\([^)]*(?:req\.(?:query|params|body)|path\.join\s*\([^)]*req\.)/,
    taintHint: UNTRUSTED_INPUT_REGEX,
    explanation: 'Request-derived input is passed into a filesystem read/write/send operation without visible path confinement.',
    impact: 'Crafted ../ path segments can escape the intended folder and read or overwrite arbitrary server files.',
    remediation: 'Normalize with path.resolve(baseDir, input) and verify resolved.startsWith(baseDir + path.sep) before accessing disk.',
    saferExample: "const target = path.resolve(baseDir, safeName);\nif (!target.startsWith(baseDir + path.sep)) throw new Error('Invalid path');",
    whyFixWorks: 'Canonical resolution eliminates ../ sequences and prefix validation guarantees the file stays inside baseDir.',
  },
  {
    ruleId: 'CS-CODE-009',
    name: 'Unsafe Deserialisation Call',
    severityHint: 'High',
    extensions: ['.py', '.php', '.js', '.ts'],
    pattern: /pickle\.loads?\s*\(|yaml\.load\s*\([^)]*(?!Loader\s*=\s*yaml\.SafeLoader)[^)]*\)|unserialize\s*\(/,
    taintHint: UNTRUSTED_INPUT_REGEX,
    explanation: 'An unsafe deserialization parser is used without restricting allowed types or safe loaders.',
    impact: 'Deserializing untrusted payloads with pickle or full YAML loaders can execute arbitrary code.',
    remediation: 'Use JSON.parse / json.loads or yaml.safe_load for untrusted input.',
    saferExample: 'const data = yaml.safe_load(rawText)',
    whyFixWorks: 'Safe loaders and JSON parsers construct only primitive data types without instantiating executable objects.',
  },
  {
    ruleId: 'CS-CODE-010',
    name: 'Debug Configuration Exposure',
    severityHint: 'Medium',
    extensions: ['.ts', '.js', '.py', '.json', '.yml', '.yaml', '.env'],
    pattern: /^\s*(?:DEBUG\s*[:=]\s*(?:True|true)|debug\s*:\s*true)\b/,
    explanation: 'Debug mode appears enabled unconditionally in source or configuration.',
    impact: 'Verbose debug responses can expose stack traces, configuration details, and internal file paths in production.',
    remediation: 'Default debug flags to false and enable debugging only when explicitly configured for local development.',
    saferExample: "const debugMode = process.env.NODE_ENV === 'development' && process.env.APP_DEBUG === 'true';",
    whyFixWorks: 'Keeping debug off by default ensures production deployments never leak diagnostic traces.',
  },
  {
    ruleId: 'CS-CODE-011',
    name: 'Unvalidated Redirect Target',
    severityHint: 'Medium',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.py'],
    pattern: /res\.redirect\s*\([^)]*req\.(?:query|body|params)|redirect\s*\([^)]*request\.(?:args|GET|form)/,
    taintHint: UNTRUSTED_INPUT_REGEX,
    explanation: 'An HTTP redirect target is taken directly from request parameters without domain validation.',
    impact: 'Attackers can use trusted application links to redirect victims to external phishing pages.',
    remediation: 'Restrict redirects to allowlisted relative paths starting with a single /.',
    saferExample: "const next = typeof req.query.next === 'string' && req.query.next.startsWith('/') && !req.query.next.startsWith('//') ? req.query.next : '/';\nres.redirect(next);",
    whyFixWorks: 'Allowlisting relative single-slash paths prevents redirects to external attacker domains.',
  },
  {
    ruleId: 'CS-CODE-012',
    name: 'Permissive CORS Configuration Indicator',
    severityHint: 'Medium',
    extensions: ['.ts', '.js', '.mjs', '.cjs'],
    pattern: /cors\s*\(\s*\{[^}]*origin\s*:\s*(?:true|['"]\*['"])[^}]*credentials\s*:\s*true/,
    explanation: 'CORS permits wildcard or reflected origins alongside credentialed requests.',
    impact: 'Untrusted third-party origins may initiate credentialed cross-origin requests against authenticated endpoints.',
    remediation: 'Specify an explicit allowlist of trusted origins in the CORS configuration.',
    saferExample: "app.use(cors({ origin: ['https://app.example.com'], credentials: true }));",
    whyFixWorks: 'Explicit origin allowlists restrict credentialed browser access strictly to authorized domains.',
  },
];

function sanitizeSnippet(line: string): string {
  // Never expose long lines or potential raw credential literals in evidence
  const redacted = line
    .replace(/(password|secret|token|api_?key|private_key)\s*[:=]\s*['"`][^'"`]+['"`]/gi, '$1 = ********REDACTED')
    .trim();
  return redacted.length > 180 ? `${redacted.slice(0, 177)}...` : redacted;
}

function getFileExtension(path: string): string {
  const base = path.split('/').pop() || '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx).toLowerCase() : '';
}

export async function runCodeAnalysisAgent(files: ScannableFile[]): Promise<CodeAnalysisOutput> {
  try {
    const findings: CodeFindingDraft[] = [];
    const seenKeys = new Set<string>();
    let filesScanned = 0;

    for (const file of files) {
      const ext = getFileExtension(file.path);
      if (!CODE_EXTENSIONS.has(ext) && !file.path.endsWith('.env')) {
        continue;
      }
      filesScanned += 1;

      const lines = file.content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const rawLine = lines[i];
        const trimmed = rawLine.trim();
        if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*')) {
          continue;
        }
        const line = rawLine.length > 4000 ? rawLine.slice(0, 4000) : rawLine;

        for (const rule of CODE_RULES) {
          if (!rule.extensions.includes(ext) && !(file.path.endsWith('.env') && rule.extensions.includes('.env'))) {
            continue;
          }

          if (rule.pattern.test(line)) {
            const dedupeKey = `${rule.ruleId}::${file.path}::${i + 1}`;
            if (seenKeys.has(dedupeKey)) continue;
            seenKeys.add(dedupeKey);

            // Determine confidence based on actual surrounding untrusted input evidence
            const contextWindow = lines.slice(Math.max(0, i - 3), Math.min(lines.length, i + 2)).join('\n');
            const hasTaintIndicator = rule.taintHint ? rule.taintHint.test(contextWindow) : false;
            const exploitabilityIndicators: string[] = [];

            if (hasTaintIndicator) {
              exploitabilityIndicators.push('Request or user-input reference observed in nearby expression');
            }
            if (rule.ruleId === 'CS-CODE-006' || rule.ruleId === 'CS-CODE-003') {
              exploitabilityIndicators.push('Direct unsafe API/configuration invocation');
            }

            const confidence: Confidence = hasTaintIndicator
              ? 'High'
              : rule.ruleId === 'CS-CODE-006' || rule.ruleId === 'CS-CODE-009'
              ? 'High'
              : 'Medium';

            findings.push({
              ruleId: rule.ruleId,
              name: rule.name,
              severityHint: rule.severityHint,
              filePath: file.path,
              lineNumber: i + 1,
              explanation: rule.explanation,
              impact: rule.impact,
              confidence,
              evidence: `Line ${i + 1}: ${sanitizeSnippet(line)}`,
              exploitabilityIndicators,
              remediation: rule.remediation,
              saferExample: rule.saferExample,
              whyFixWorks: rule.whyFixWorks,
            });
          }
        }
      }
    }

    return {
      agentId: 'agent-1-code-analysis',
      agentName: 'Code Analysis Agent',
      status: 'Completed',
      findings,
      filesScanned,
    };
  } catch (err) {
    return {
      agentId: 'agent-1-code-analysis',
      agentName: 'Code Analysis Agent',
      status: 'Failed',
      findings: [],
      filesScanned: 0,
      errorDetails: err instanceof Error ? err.message : 'Unexpected error in Code Analysis Agent',
    };
  }
}
