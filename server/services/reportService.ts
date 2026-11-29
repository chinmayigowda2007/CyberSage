import { AgentRunRecord, FindingRecord, ScanRecord } from '../../shared/types.js';

export function escapeHtml(input: unknown): string {
  const str = String(input ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface FullReportPayload {
  scan: ScanRecord;
  findings: FindingRecord[];
  agentRuns: AgentRunRecord[];
  generatedAt: string;
  disclaimer: string;
}

export const REPORT_DISCLAIMER =
  'CyberSage performs deterministic static pattern inspection, masked secret detection, and public OSV dependency lookups. It does not execute uploaded code, does not replace comprehensive manual penetration testing, and never persists raw source code or unmasked secrets.';

export function buildJsonReport(
  scan: ScanRecord,
  findings: FindingRecord[],
  agentRuns: AgentRunRecord[]
): FullReportPayload {
  return {
    scan,
    findings,
    agentRuns,
    generatedAt: new Date().toISOString(),
    disclaimer: REPORT_DISCLAIMER,
  };
}

export function buildHtmlReport(
  scan: ScanRecord,
  findings: FindingRecord[],
  agentRuns: AgentRunRecord[]
): string {
  const scanLabel = scan.sourceType === 'demo' ? 'DEMO SCAN' : 'LIVE SCAN';
  const affectedFiles = Array.from(new Set(findings.map((f) => f.filePath)));
  const depFindings = findings.filter((f) => f.category === 'Dependency Analysis');

  const findingsRows = findings
    .map(
      (f) => `
      <tr>
        <td><code>${escapeHtml(f.ruleId)}</code></td>
        <td><strong>${escapeHtml(f.name)}</strong><br/><small>${escapeHtml(f.explanation)}</small></td>
        <td><span class="sev sev-${escapeHtml(f.severity.toLowerCase())}">${escapeHtml(f.severity)}</span></td>
        <td>${escapeHtml(f.category)}</td>
        <td><code>${escapeHtml(f.filePath)}:${escapeHtml(f.lineNumber)}</code></td>
        <td>${escapeHtml(f.confidence)}</td>
        <td>${escapeHtml(f.verificationStatus)}</td>
        <td>${escapeHtml(f.remediation)}</td>
      </tr>`
    )
    .join('\n');

  const agentRows = agentRuns
    .map(
      (a) => `
      <tr>
        <td><strong>${escapeHtml(a.name)}</strong></td>
        <td>${escapeHtml(a.status)}</td>
        <td>${escapeHtml(a.findingsCount)}</td>
        <td>${escapeHtml(a.outputSummary || a.errorDetails || '-')}</td>
      </tr>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CyberSage Security Report - ${escapeHtml(scan.projectName)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0F172A; margin: 32px; line-height: 1.5; }
    h1, h2 { color: #0F172A; }
    .meta { background: #F8FAFC; border: 1px solid #E2E8F0; padding: 16px; border-radius: 8px; margin-bottom: 24px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
    .box { border: 1px solid #E2E8F0; padding: 12px; border-radius: 6px; background: #FFFFFF; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 13px; }
    th, td { border: 1px solid #E2E8F0; padding: 8px 10px; text-align: left; vertical-align: top; }
    th { background: #F1F5F9; font-weight: 600; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    .sev { font-weight: 600; }
    .sev-critical { color: #B91C1C; }
    .sev-high { color: #C2410C; }
    .sev-medium { color: #B45309; }
    .sev-low { color: #1D4ED8; }
    .disclaimer { background: #F1F5F9; border: 1px solid #E2E8F0; padding: 14px; border-radius: 6px; font-size: 12px; color: #475569; }
  </style>
</head>
<body>
  <h1>CyberSage Security Report</h1>
  <div class="meta">
    <p><strong>Project:</strong> ${escapeHtml(scan.projectName)}</p>
    <p><strong>Scan Type:</strong> ${escapeHtml(scanLabel)}</p>
    <p><strong>Scan ID:</strong> <code>${escapeHtml(scan.scanId)}</code></p>
    <p><strong>Scan Timestamp:</strong> ${escapeHtml(scan.timestamp)}</p>
    <p><strong>Overall Risk Classification:</strong> ${escapeHtml(scan.overallRisk)}</p>
    <p><strong>Executive Summary:</strong> ${escapeHtml(scan.summary || 'Completed automated multi-agent analysis.')}</p>
  </div>

  <h2>Severity Distribution</h2>
  <div class="grid">
    <div class="box"><strong>Critical</strong><div>${escapeHtml(scan.criticalCount)}</div></div>
    <div class="box"><strong>High</strong><div>${escapeHtml(scan.highCount)}</div></div>
    <div class="box"><strong>Medium</strong><div>${escapeHtml(scan.mediumCount)}</div></div>
    <div class="box"><strong>Low</strong><div>${escapeHtml(scan.lowCount)}</div></div>
  </div>

  <h2>Prioritised Findings (${escapeHtml(findings.length)})</h2>
  ${
    findings.length === 0
      ? '<p>No confirmed findings detected during this scan.</p>'
      : `<table>
    <thead>
      <tr>
        <th>Rule</th>
        <th>Finding</th>
        <th>Severity</th>
        <th>Category</th>
        <th>Location</th>
        <th>Confidence</th>
        <th>Verification</th>
        <th>Recommended Fix</th>
      </tr>
    </thead>
    <tbody>${findingsRows}</tbody>
  </table>`
  }

  <h2>Affected Files (${escapeHtml(affectedFiles.length)})</h2>
  ${
    affectedFiles.length === 0
      ? '<p>None.</p>'
      : `<ul>${affectedFiles.map((f) => `<li><code>${escapeHtml(f)}</code></li>`).join('')}</ul>`
  }

  <h2>Dependency Advisories (${escapeHtml(depFindings.length)})</h2>
  ${
    depFindings.length === 0
      ? '<p>No confirmed dependency advisories in findings.</p>'
      : `<ul>${depFindings.map((d) => `<li><code>${escapeHtml(d.packageName)}@${escapeHtml(d.packageVersion)}</code> — ${escapeHtml(d.advisoryRef || 'OSV Advisory')}</li>`).join('')}</ul>`
  }

  <h2>Agent Execution Summary</h2>
  <table>
    <thead>
      <tr><th>Agent</th><th>Status</th><th>Findings</th><th>Summary</th></tr>
    </thead>
    <tbody>${agentRows}</tbody>
  </table>

  <h2>Limitations & Disclaimer</h2>
  <div class="disclaimer">${escapeHtml(REPORT_DISCLAIMER)}</div>
</body>
</html>`;
}
