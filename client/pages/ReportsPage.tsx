import React, { useState } from 'react';
import { Download, FileText, Printer, Sparkles } from 'lucide-react';
import { NavPage } from '../components/Sidebar';
import { useScanData } from '../context/ScanDataContext';
import { downloadReportApi, requestAiExplanationApi } from '../services/apiClient';

interface ReportsPageProps {
  onNavigate: (page: NavPage) => void;
}

export function ReportsPage({ onNavigate }: ReportsPageProps) {
  const { scans, activeScan, activeFindings, activeAgents, selectScanById } = useScanData();
  const [downloading, setDownloading] = useState<'json' | 'html' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummary, setAiSummary] = useState<{ available: boolean; text: string } | null>(null);

  const affectedFiles = Array.from(new Set(activeFindings.map((f) => f.filePath)));
  const dependencyFindings = activeFindings.filter((f) => f.category === 'Dependency Analysis');

  const handleDownload = async (format: 'json' | 'html') => {
    if (!activeScan) return;
    setDownloading(format);
    setError(null);
    try {
      await downloadReportApi(activeScan, activeFindings, activeAgents, format, activeScan.scanId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download report.');
    } finally {
      setDownloading(null);
    }
  };

  const handleGenerateAiSummary = async () => {
    if (!activeScan) return;
    setAiLoading(true);
    try {
      const res = await requestAiExplanationApi({
        mode: 'executive_summary',
        consentConfirmed: true,
        scan: {
          projectName: activeScan.projectName,
          sourceType: activeScan.sourceType,
          overallRisk: activeScan.overallRisk,
          totalFindings: activeScan.totalFindings,
          criticalCount: activeScan.criticalCount,
          highCount: activeScan.highCount,
          mediumCount: activeScan.mediumCount,
          lowCount: activeScan.lowCount,
          summary: activeScan.summary,
        },
      });
      setAiSummary({
        available: res.available,
        text: res.available ? res.explanation || '' : res.reason || 'AI summary unavailable.',
      });
    } catch (err) {
      setAiSummary({
        available: false,
        text: err instanceof Error ? err.message : 'Unable to generate AI executive summary.',
      });
    } finally {
      setAiLoading(false);
      setConsentOpen(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Controls */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Security Reports
          </h2>
          <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-1">
            Generated strictly from persisted scan findings. Raw credentials and complete source files are never included.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {scans.length > 0 && (
            <select
              aria-label="Select scan report"
              value={activeScan?.scanId || ''}
              onChange={(e) => {
                setAiSummary(null);
                selectScanById(e.target.value);
              }}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] text-[#0F172A] dark:text-[#F8FAFC]"
            >
              {scans.map((s) => (
                <option key={s.scanId} value={s.scanId}>
                  {s.projectName} ({s.sourceType === 'demo' ? 'DEMO' : 'LIVE'})
                </option>
              ))}
            </select>
          )}

          {activeScan && (
            <>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() => handleDownload('json')}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] hover:bg-[#F1F5F9] dark:hover:bg-[#202631]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloading === 'json' ? 'Exporting...' : 'JSON'}</span>
              </button>

              <button
                type="button"
                disabled={downloading !== null}
                onClick={() => handleDownload('html')}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] hover:bg-[#F1F5F9] dark:hover:bg-[#202631]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloading === 'html' ? 'Exporting...' : 'HTML'}</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A]"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / Save PDF</span>
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {!activeScan ? (
        <div className="p-10 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] text-center space-y-3">
          <FileText className="w-8 h-8 mx-auto text-[#475569] dark:text-[#CBD5E1]" />
          <div className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]">
            No scan selected for reporting
          </div>
          <button
            type="button"
            onClick={() => onNavigate('new-scan')}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A]"
          >
            Run a Scan
          </button>
        </div>
      ) : (
        <article className="p-6 sm:p-8 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-8">
          {/* Header Metadata */}
          <div className="pb-6 border-b border-[#E2E8F0] dark:border-[#333B49] space-y-2">
            <div className="text-xs font-mono text-[#2563EB] dark:text-[#60A5FA]">
              {activeScan.sourceType === 'demo' ? 'DEMO SCAN REPORT' : 'LIVE SCAN REPORT'} · {activeScan.scanId}
            </div>
            <h3 className="text-xl font-bold text-[#0F172A] dark:text-[#F8FAFC]">
              {activeScan.projectName}
            </h3>
            <div className="text-xs text-[#475569] dark:text-[#CBD5E1] font-mono tabular-nums">
              Scanned: {new Date(activeScan.timestamp).toLocaleString()} · Overall Risk: {activeScan.overallRisk} · Status: {activeScan.status}
            </div>
          </div>

          {/* Executive Summary */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Executive Summary
              </h4>
              <div className="no-print">
                {consentOpen ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[#475569] dark:text-[#CBD5E1]">Send sanitized summary counts to Gemini?</span>
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={handleGenerateAiSummary}
                      className="px-2.5 py-1 rounded bg-[#2563EB] text-white font-medium"
                    >
                      {aiLoading ? 'Generating...' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConsentOpen(false)}
                      className="px-2 py-1 rounded border border-[#E2E8F0] dark:border-[#333B49]"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConsentOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[#E2E8F0] dark:border-[#333B49] hover:bg-[#F1F5F9] dark:hover:bg-[#202631]"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                    <span>Generate AI Explanation</span>
                  </button>
                )}
              </div>
            </div>
            <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
              {activeScan.summary || 'Automated multi-agent security inspection completed.'}
            </p>
            {aiSummary && (
              <div className="p-4 rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#202631] text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-pre-wrap">
                <strong className="block text-[#0F172A] dark:text-[#F8FAFC] mb-1">
                  {aiSummary.available ? 'AI Executive Summary' : 'AI Summary Unavailable'}
                </strong>
                {aiSummary.text}
              </div>
            )}
          </section>

          {/* Severity Counts */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Critical', val: activeScan.criticalCount },
              { label: 'High', val: activeScan.highCount },
              { label: 'Medium', val: activeScan.mediumCount },
              { label: 'Low', val: activeScan.lowCount },
            ].map((item) => (
              <div
                key={item.label}
                className="p-3 rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#202631]"
              >
                <div className="text-xs text-[#475569] dark:text-[#CBD5E1]">{item.label}</div>
                <div className="text-xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                  {item.val}
                </div>
              </div>
            ))}
          </section>

          {/* Prioritized Findings & Fixes */}
          <section className="space-y-3">
            <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Prioritised Findings & Verification Outcomes ({activeFindings.length})
            </h4>
            {activeFindings.length === 0 ? (
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">No findings recorded.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#333B49] text-[#475569] dark:text-[#CBD5E1]">
                      <th className="py-2 pr-3 font-medium">Rule</th>
                      <th className="py-2 pr-3 font-medium">Severity</th>
                      <th className="py-2 pr-3 font-medium">Issue & Recommended Fix</th>
                      <th className="py-2 pr-3 font-medium">Location</th>
                      <th className="py-2 font-medium">Verification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#333B49]">
                    {activeFindings.map((f) => (
                      <tr key={f.findingId}>
                        <td className="py-2.5 pr-3 font-mono">{f.ruleId}</td>
                        <td className="py-2.5 pr-3 font-semibold">{f.severity}</td>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">{f.name}</div>
                          <div className="text-[#475569] dark:text-[#CBD5E1] mt-0.5">{f.remediation}</div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono">{f.filePath}:{f.lineNumber}</td>
                        <td className="py-2.5">{f.verificationStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Affected Files & Dependency Advisories */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <section className="space-y-2">
              <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Affected Files ({affectedFiles.length})
              </h4>
              {affectedFiles.length === 0 ? (
                <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">None.</p>
              ) : (
                <ul className="space-y-1 text-xs font-mono text-[#475569] dark:text-[#CBD5E1]">
                  {affectedFiles.map((file) => (
                    <li key={file}>{file}</li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-2">
              <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Dependency Advisories ({dependencyFindings.length})
              </h4>
              {dependencyFindings.length === 0 ? (
                <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                  No confirmed OSV advisories in findings.
                </p>
              ) : (
                <ul className="space-y-1 text-xs font-mono text-[#475569] dark:text-[#CBD5E1]">
                  {dependencyFindings.map((d) => (
                    <li key={d.findingId}>
                      {d.packageName}@{d.packageVersion} — {d.advisoryRef || 'OSV'}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Agent Execution Summary */}
          <section className="space-y-2">
            <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Agent Execution Summary
            </h4>
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#333B49] text-xs">
              {activeAgents.map((a) => (
                <div key={a.agentId} className="py-2 flex items-center justify-between gap-4">
                  <span className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">{a.name}</span>
                  <span className="text-[#475569] dark:text-[#CBD5E1] flex-1 truncate">{a.outputSummary}</span>
                  <span className="font-mono tabular-nums">{a.status} ({a.findingsCount})</span>
                </div>
              ))}
            </div>
          </section>

          {/* Limitations & Disclaimer */}
          <section className="p-4 rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#202631] text-xs text-[#475569] dark:text-[#CBD5E1] space-y-1">
            <div className="font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Limitations & Security Disclaimer
            </div>
            <p>
              CyberSage uses deterministic pattern inspection, masked secret scanning, and live OSV API lookups without executing uploaded code. It does not replace comprehensive manual code audits or penetration testing. Unavailable OSV lookups never indicate that a dependency is safe.
            </p>
          </section>
        </article>
      )}
    </div>
  );
}
