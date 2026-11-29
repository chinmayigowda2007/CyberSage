import {
  Confidence,
  DependencyCheckSummary,
  DependencyLookupStatus,
  Severity,
} from '../../shared/types.js';
import { ScannableFile } from '../security/zipValidator.js';

export interface DependencyFindingDraft {
  ruleId: string;
  name: string;
  severityHint: Severity;
  filePath: string;
  lineNumber: number;
  explanation: string;
  impact: string;
  confidence: Confidence;
  evidence: string;
  advisoryRef?: string;
  packageName: string;
  packageVersion: string;
  dependencyStatus: DependencyLookupStatus;
  remediation: string;
  saferExample: string;
  whyFixWorks: string;
}

export interface DependencyAnalysisOutput {
  agentId: 'agent-3-dependency-analysis';
  agentName: 'Dependency Analysis Agent';
  status: 'Completed' | 'Failed';
  findings: DependencyFindingDraft[];
  checks: DependencyCheckSummary[];
  manifestsScanned: number;
  osvReachable: boolean;
  errorDetails?: string;
}

interface ExtractedDep {
  packageName: string;
  ecosystem: 'npm' | 'PyPI';
  version: string;
  resolved: boolean;
  filePath: string;
  lineNumber: number;
}

const EXACT_SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const EXACT_PY_RE = /^\d+(?:\.\d+){1,3}(?:[a-zA-Z0-9._-]+)?$/;

function isExactVersion(version: string, ecosystem: 'npm' | 'PyPI'): boolean {
  const clean = version.trim();
  if (!clean || clean === '*' || clean === 'latest') return false;
  if (/^[~^><=]/.test(clean) || clean.includes('||') || clean.includes(' - ') || clean.includes('x')) {
    return false;
  }
  return ecosystem === 'npm' ? EXACT_SEMVER_RE.test(clean) : EXACT_PY_RE.test(clean);
}

function parsePackageJson(file: ScannableFile, resolvedFromLocks: Map<string, string>): ExtractedDep[] {
  const deps: ExtractedDep[] = [];
  try {
    const parsed = JSON.parse(file.content) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const combined = { ...(parsed.dependencies || {}), ...(parsed.devDependencies || {}) };
    const lines = file.content.split(/\r?\n/);

    for (const [pkg, rawVer] of Object.entries(combined)) {
      if (typeof rawVer !== 'string') continue;
      const locked = resolvedFromLocks.get(`npm:${pkg}`);
      const version = locked || rawVer.trim();
      const resolved = Boolean(locked) || isExactVersion(version, 'npm');
      const lineIdx = lines.findIndex((l) => l.includes(`"${pkg}"`));
      deps.push({
        packageName: pkg,
        ecosystem: 'npm',
        version,
        resolved,
        filePath: file.path,
        lineNumber: lineIdx >= 0 ? lineIdx + 1 : 1,
      });
    }
  } catch {
    // Invalid JSON handled cleanly without crashing
  }
  return deps;
}

function parsePackageLock(file: ScannableFile, resolvedMap: Map<string, string>): ExtractedDep[] {
  const deps: ExtractedDep[] = [];
  try {
    const parsed = JSON.parse(file.content) as {
      packages?: Record<string, { version?: string }>;
      dependencies?: Record<string, { version?: string }>;
    };
    const seen = new Set<string>();

    if (parsed.packages && typeof parsed.packages === 'object') {
      for (const [pkgPath, meta] of Object.entries(parsed.packages)) {
        if (!pkgPath || !meta?.version) continue;
        const idx = pkgPath.lastIndexOf('node_modules/');
        const pkgName = idx >= 0 ? pkgPath.slice(idx + 'node_modules/'.length) : pkgPath;
        if (!pkgName || seen.has(`${pkgName}@${meta.version}`)) continue;
        seen.add(`${pkgName}@${meta.version}`);
        resolvedMap.set(`npm:${pkgName}`, meta.version);
        deps.push({
          packageName: pkgName,
          ecosystem: 'npm',
          version: meta.version,
          resolved: isExactVersion(meta.version, 'npm'),
          filePath: file.path,
          lineNumber: 1,
        });
      }
    } else if (parsed.dependencies && typeof parsed.dependencies === 'object') {
      for (const [pkgName, meta] of Object.entries(parsed.dependencies)) {
        if (!meta?.version || seen.has(`${pkgName}@${meta.version}`)) continue;
        seen.add(`${pkgName}@${meta.version}`);
        resolvedMap.set(`npm:${pkgName}`, meta.version);
        deps.push({
          packageName: pkgName,
          ecosystem: 'npm',
          version: meta.version,
          resolved: isExactVersion(meta.version, 'npm'),
          filePath: file.path,
          lineNumber: 1,
        });
      }
    }
  } catch {
    // Ignore malformed lockfile JSON
  }
  return deps;
}

function parseYarnLock(file: ScannableFile, resolvedMap: Map<string, string>): ExtractedDep[] {
  const deps: ExtractedDep[] = [];
  const lines = file.content.split(/\r?\n/);
  let currentPkg: string | null = null;
  let currentLine = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith(' ') && !line.startsWith('#') && line.trim().endsWith(':')) {
      const header = line.trim().replace(/^["']|["']$/g, '');
      const atIdx = header.lastIndexOf('@');
      if (atIdx > 0) {
        currentPkg = header.slice(0, atIdx).replace(/^["']/, '');
        currentLine = i + 1;
      }
    } else if (currentPkg && /^\s+version\s+["']([^"']+)["']/.test(line)) {
      const match = line.match(/^\s+version\s+["']([^"']+)["']/);
      if (match) {
        const version = match[1];
        resolvedMap.set(`npm:${currentPkg}`, version);
        deps.push({
          packageName: currentPkg,
          ecosystem: 'npm',
          version,
          resolved: isExactVersion(version, 'npm'),
          filePath: file.path,
          lineNumber: currentLine,
        });
      }
      currentPkg = null;
    }
  }
  return deps;
}

function parsePnpmLock(file: ScannableFile, resolvedMap: Map<string, string>): ExtractedDep[] {
  const deps: ExtractedDep[] = [];
  const lines = file.content.split(/\r?\n/);
  const seen = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    // Matches `/lodash@4.17.15:` or `lodash@4.17.15:` or `'@scope/pkg@1.0.0':`
    const m = trimmed.match(/^['"]?\/?(@?[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)?)@([0-9]+\.[0-9]+\.[0-9]+[^:'"]*)['"]?:/);
    if (m) {
      const pkg = m[1];
      const version = m[2].split('(')[0];
      const key = `${pkg}@${version}`;
      if (!seen.has(key)) {
        seen.add(key);
        resolvedMap.set(`npm:${pkg}`, version);
        deps.push({
          packageName: pkg,
          ecosystem: 'npm',
          version,
          resolved: isExactVersion(version, 'npm'),
          filePath: file.path,
          lineNumber: i + 1,
        });
      }
    }
  }
  return deps;
}

function parseRequirementsTxt(file: ScannableFile): ExtractedDep[] {
  const deps: ExtractedDep[] = [];
  const lines = file.content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].split('#')[0].trim();
    if (!raw || raw.startsWith('-')) continue;
    const exactMatch = raw.match(/^([A-Za-z0-9_.-]+)\s*==\s*([A-Za-z0-9._-]+)$/);
    if (exactMatch) {
      deps.push({
        packageName: exactMatch[1],
        ecosystem: 'PyPI',
        version: exactMatch[2],
        resolved: true,
        filePath: file.path,
        lineNumber: i + 1,
      });
      continue;
    }
    const rangeMatch = raw.match(/^([A-Za-z0-9_.-]+)\s*([><~!]+.+)?$/);
    if (rangeMatch) {
      deps.push({
        packageName: rangeMatch[1],
        ecosystem: 'PyPI',
        version: (rangeMatch[2] || 'unspecified').trim(),
        resolved: false,
        filePath: file.path,
        lineNumber: i + 1,
      });
    }
  }
  return deps;
}

function parsePipfileLock(file: ScannableFile): ExtractedDep[] {
  const deps: ExtractedDep[] = [];
  try {
    const parsed = JSON.parse(file.content) as {
      default?: Record<string, { version?: string }>;
      develop?: Record<string, { version?: string }>;
    };
    const combined = { ...(parsed.default || {}), ...(parsed.develop || {}) };
    for (const [pkg, meta] of Object.entries(combined)) {
      const ver = (meta?.version || '').replace(/^==/, '').trim();
      if (!ver) continue;
      deps.push({
        packageName: pkg,
        ecosystem: 'PyPI',
        version: ver,
        resolved: isExactVersion(ver, 'PyPI'),
        filePath: file.path,
        lineNumber: 1,
      });
    }
  } catch {
    // ignore malformed JSON
  }
  return deps;
}

function parsePoetryLock(file: ScannableFile): ExtractedDep[] {
  const deps: ExtractedDep[] = [];
  const blocks = file.content.split(/\[\[package\]\]/);
  for (const block of blocks) {
    const nameMatch = block.match(/^\s*name\s*=\s*"([^"]+)"/m);
    const verMatch = block.match(/^\s*version\s*=\s*"([^"]+)"/m);
    if (nameMatch && verMatch) {
      deps.push({
        packageName: nameMatch[1],
        ecosystem: 'PyPI',
        version: verMatch[1],
        resolved: isExactVersion(verMatch[1], 'PyPI'),
        filePath: file.path,
        lineNumber: 1,
      });
    }
  }
  return deps;
}

function parsePyprojectToml(file: ScannableFile): ExtractedDep[] {
  const deps: ExtractedDep[] = [];
  const lines = file.content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const quotedDep = line.match(/^["']([A-Za-z0-9_.-]+)(==|>=|<=|~=|!=)([^"']+)["']/);
    if (quotedDep) {
      const resolved = quotedDep[2] === '==';
      deps.push({
        packageName: quotedDep[1],
        ecosystem: 'PyPI',
        version: resolved ? quotedDep[3].trim() : `${quotedDep[2]}${quotedDep[3].trim()}`,
        resolved,
        filePath: file.path,
        lineNumber: i + 1,
      });
    }
  }
  return deps;
}

interface OsvBatchResponse {
  results?: Array<{
    vulns?: Array<{ id: string; modified?: string }>;
  }>;
}

interface OsvVulnDetail {
  id: string;
  summary?: string;
  details?: string;
  aliases?: string[];
  severity?: Array<{ type: string; score: string }>;
  database_specific?: { severity?: string };
}

function mapOsvSeverity(detail?: OsvVulnDetail): { severity: Severity; note: string } {
  const dbSev = detail?.database_specific?.severity?.toUpperCase();
  if (dbSev === 'CRITICAL') return { severity: 'Critical', note: 'OSV database severity: CRITICAL' };
  if (dbSev === 'HIGH') return { severity: 'High', note: 'OSV database severity: HIGH' };
  if (dbSev === 'MODERATE' || dbSev === 'MEDIUM') return { severity: 'Medium', note: 'OSV database severity: MEDIUM' };
  if (dbSev === 'LOW') return { severity: 'Low', note: 'OSV database severity: LOW' };
  return { severity: 'High', note: 'Confirmed advisory returned by OSV (severity label not specified by upstream)' };
}

export async function runDependencyAnalysisAgent(
  files: ScannableFile[],
  fetchImpl: typeof fetch = fetch
): Promise<DependencyAnalysisOutput> {
  try {
    const resolvedMap = new Map<string, string>();
    const allDeps: ExtractedDep[] = [];
    let manifestsScanned = 0;

    // First pass: lockfiles so package.json can resolve locked versions
    for (const file of files) {
      const base = (file.path.split('/').pop() || '').toLowerCase();
      if (base === 'package-lock.json') {
        manifestsScanned += 1;
        allDeps.push(...parsePackageLock(file, resolvedMap));
      } else if (base === 'yarn.lock') {
        manifestsScanned += 1;
        allDeps.push(...parseYarnLock(file, resolvedMap));
      } else if (base === 'pnpm-lock.yaml') {
        manifestsScanned += 1;
        allDeps.push(...parsePnpmLock(file, resolvedMap));
      } else if (base === 'pipfile.lock') {
        manifestsScanned += 1;
        allDeps.push(...parsePipfileLock(file));
      } else if (base === 'poetry.lock') {
        manifestsScanned += 1;
        allDeps.push(...parsePoetryLock(file));
      }
    }

    // Second pass: direct manifests
    for (const file of files) {
      const base = (file.path.split('/').pop() || '').toLowerCase();
      if (base === 'package.json') {
        manifestsScanned += 1;
        allDeps.push(...parsePackageJson(file, resolvedMap));
      } else if (base === 'requirements.txt') {
        manifestsScanned += 1;
        allDeps.push(...parseRequirementsTxt(file));
      } else if (base === 'pyproject.toml') {
        manifestsScanned += 1;
        allDeps.push(...parsePyprojectToml(file));
      }
    }

    // Deduplicate dependencies by ecosystem + name + version
    const dedupedMap = new Map<string, ExtractedDep>();
    for (const dep of allDeps) {
      const key = `${dep.ecosystem}:${dep.packageName}:${dep.version}`;
      if (!dedupedMap.has(key)) {
        dedupedMap.set(key, dep);
      }
    }
    const uniqueDeps = Array.from(dedupedMap.values()).slice(0, 200);

    const checks: DependencyCheckSummary[] = [];
    const findings: DependencyFindingDraft[] = [];

    const unresolvedDeps = uniqueDeps.filter((d) => !d.resolved);
    for (const dep of unresolvedDeps) {
      checks.push({
        packageName: dep.packageName,
        ecosystem: dep.ecosystem,
        version: dep.version,
        filePath: dep.filePath,
        status: 'VERSION UNRESOLVED',
        advisories: [],
        severityNote: 'Exact version could not be resolved without a lockfile or pinned specifier.',
      });
    }

    const queryableDeps = uniqueDeps.filter((d) => d.resolved);
    if (queryableDeps.length === 0) {
      return {
        agentId: 'agent-3-dependency-analysis',
        agentName: 'Dependency Analysis Agent',
        status: 'Completed',
        findings,
        checks,
        manifestsScanned,
        osvReachable: true,
      };
    }

    // Query OSV in batches of 50
    let osvReachable = true;
    let osvErrorDetail: string | undefined;

    for (let start = 0; start < queryableDeps.length; start += 50) {
      const chunk = queryableDeps.slice(start, start + 50);
      const queries = chunk.map((d) => ({
        version: d.version,
        package: {
          name: d.packageName,
          ecosystem: d.ecosystem,
        },
      }));

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const resp = await fetchImpl('https://api.osv.dev/v1/querybatch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ queries }),
          signal: controller.signal,
        });

        if (resp.status === 429) {
          osvReachable = false;
          osvErrorDetail = 'OSV API rate limit reached (HTTP 429). Lookup unavailable; do not assume packages are safe.';
          for (const dep of chunk) {
            checks.push({
              packageName: dep.packageName,
              ecosystem: dep.ecosystem,
              version: dep.version,
              filePath: dep.filePath,
              status: 'LOOKUP UNAVAILABLE',
              advisories: [],
              severityNote: osvErrorDetail,
            });
          }
          continue;
        }

        if (!resp.ok) {
          throw new Error(`OSV returned HTTP ${resp.status}`);
        }

        const data = (await resp.json()) as OsvBatchResponse;
        const results = data.results || [];

        const vulnerableEntries: Array<{ dep: ExtractedDep; advisoryIds: string[] }> = [];
        for (let idx = 0; idx < chunk.length; idx++) {
          const dep = chunk[idx];
          const vulns = results[idx]?.vulns || [];

          if (vulns.length === 0) {
            checks.push({
              packageName: dep.packageName,
              ecosystem: dep.ecosystem,
              version: dep.version,
              filePath: dep.filePath,
              status: 'NO MATCHING ADVISORY RETURNED',
              advisories: [],
            });
            continue;
          }
          vulnerableEntries.push({ dep, advisoryIds: vulns.map((v) => v.id) });
        }

        // Fetch advisory details in bounded parallel batches of 5 (3.5s timeout each)
        const detailsByAdvisoryId = new Map<string, OsvVulnDetail>();
        const uniquePrimaryIds = Array.from(new Set(vulnerableEntries.map((v) => v.advisoryIds[0])));
        for (let dStart = 0; dStart < uniquePrimaryIds.length; dStart += 5) {
          const idSlice = uniquePrimaryIds.slice(dStart, dStart + 5);
          await Promise.all(
            idSlice.map(async (advId) => {
              const detailCtrl = new AbortController();
              const detailTimeout = setTimeout(() => detailCtrl.abort(), 3500);
              try {
                const detailResp = await fetchImpl(`https://api.osv.dev/v1/vulns/${encodeURIComponent(advId)}`, {
                  signal: detailCtrl.signal,
                });
                if (detailResp.ok) {
                  const detailJson = (await detailResp.json()) as OsvVulnDetail;
                  detailsByAdvisoryId.set(advId, detailJson);
                }
              } catch {
                // Preserve vulnerability confirmation even if detail endpoint times out
              } finally {
                clearTimeout(detailTimeout);
              }
            })
          );
        }

        for (const { dep, advisoryIds } of vulnerableEntries) {
          const primaryDetail = detailsByAdvisoryId.get(advisoryIds[0]);
          const sevInfo = mapOsvSeverity(primaryDetail);
          const aliasText = primaryDetail?.aliases?.length ? ` (${primaryDetail.aliases.slice(0, 3).join(', ')})` : '';
          const advisorySummary = primaryDetail?.summary || `Public security advisory ${advisoryIds[0]} matched in OSV.`;

          checks.push({
            packageName: dep.packageName,
            ecosystem: dep.ecosystem,
            version: dep.version,
            filePath: dep.filePath,
            status: 'VULNERABLE',
            advisories: advisoryIds.slice(0, 10),
            severityNote: sevInfo.note,
          });

          findings.push({
            ruleId: 'CS-DEP-001',
            name: `Vulnerable Dependency: ${dep.packageName}@${dep.version}`,
            severityHint: sevInfo.severity,
            filePath: dep.filePath,
            lineNumber: dep.lineNumber,
            explanation: `${advisorySummary} Advisory reference: ${advisoryIds[0]}${aliasText}. Total OSV advisories returned for this version: ${advisoryIds.length}.`,
            impact: `${sevInfo.note}. Using a package version with known public advisories can expose the application to upstream security weaknesses.`,
            confidence: 'High',
            evidence: `${dep.ecosystem} package ${dep.packageName}==${dep.version} matched OSV advisories: ${advisoryIds.slice(0, 5).join(', ')}`,
            advisoryRef: advisoryIds[0],
            packageName: dep.packageName,
            packageVersion: dep.version,
            dependencyStatus: 'VULNERABLE',
            remediation: `Upgrade ${dep.packageName} in ${dep.filePath} to a non-affected release listed in OSV advisory ${advisoryIds[0]} and regenerate your lockfile.`,
            saferExample: dep.ecosystem === 'npm'
              ? `npm install ${dep.packageName}@latest`
              : `pip install --upgrade ${dep.packageName}`,
            whyFixWorks: 'Upgrading to a patched upstream version removes the vulnerable code path documented by the OSV advisory.',
          });
        }
      } catch (err) {
        osvReachable = false;
        osvErrorDetail = `OSV vulnerability lookup unavailable: ${err instanceof Error ? err.message : 'network error'}. Unverified packages are NOT marked safe.`;
        for (const dep of chunk) {
          checks.push({
            packageName: dep.packageName,
            ecosystem: dep.ecosystem,
            version: dep.version,
            filePath: dep.filePath,
            status: 'LOOKUP UNAVAILABLE',
            advisories: [],
            severityNote: osvErrorDetail,
          });
        }
      } finally {
        clearTimeout(timeout);
      }
    }

    return {
      agentId: 'agent-3-dependency-analysis',
      agentName: 'Dependency Analysis Agent',
      status: osvReachable ? 'Completed' : 'Failed',
      findings,
      checks,
      manifestsScanned,
      osvReachable,
      errorDetails: osvErrorDetail,
    };
  } catch (err) {
    return {
      agentId: 'agent-3-dependency-analysis',
      agentName: 'Dependency Analysis Agent',
      status: 'Failed',
      findings: [],
      checks: [],
      manifestsScanned: 0,
      osvReachable: false,
      errorDetails: err instanceof Error ? err.message : 'Unexpected error in Dependency Analysis Agent',
    };
  }
}
