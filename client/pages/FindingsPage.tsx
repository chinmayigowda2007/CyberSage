import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import { FindingCategory, FindingRecord, Severity } from '../../shared/types';
import { NavPage } from '../components/Sidebar';
import { useAuth } from '../context/AuthContext';
import { useScanData } from '../context/ScanDataContext';
import { requestAiExplanationApi, verifyFixZipApi } from '../services/apiClient';
import { formatFirestoreErrorMessage } from '../services/firebaseClient';

interface FindingsPageProps {
  onNavigate: (page: NavPage) => void;
}

const SEVERITY_RANK: Record<Severity, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

export function FindingsPage({ onNavigate }: FindingsPageProps) {
  const { user } = useAuth();
  const { scans, activeScan, activeFindings, selectScanById, applyVerificationResults } = useScanData();
  const verifyInputRef = useRef<HTMLInputElement | null>(null);

  const [severityFilter, setSeverityFilter] = useState<'All' | Severity>('All');
  const [categoryFilter, setCategoryFilter] = useState<'All' | FindingCategory>('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'severity' | 'file' | 'rule'>('severity');
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Gemini consent & response state per finding
  const [consentFindingId, setConsentFindingId] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiExplanations, setAiExplanations] = useState<Record<string, { available: boolean; text: string }>>({});

  // Fix verification state
  const [verifying, setVerifying] = useState(false);
  const [verifySummary, setVerifySummary] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const filteredFindings = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const list = activeFindings.filter((f) => {
      if (severityFilter !== 'All' && f.severity !== severityFilter) return false;
      if (categoryFilter !== 'All' && f.category !== categoryFilter) return false;
      if (term) {
        const match =
          f.name.toLowerCase().includes(term) ||
          f.ruleId.toLowerCase().includes(term) ||
          f.filePath.toLowerCase().includes(term) ||
          f.explanation.toLowerCase().includes(term);
        if (!match) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'severity') return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
      if (sortBy === 'file') return a.filePath.localeCompare(b.filePath);
      return a.ruleId.localeCompare(b.ruleId);
    });
  }, [activeFindings, severityFilter, categoryFilter, searchTerm, sortBy]);

  const selectedFinding: FindingRecord | null =
    filteredFindings.find((f) => f.findingId === selectedFindingId) || filteredFindings[0] || null;

  const handleCopySuggestion = async (finding: FindingRecord) => {
    const text = [finding.remediation, finding.saferExample ? `\n${finding.saferExample}` : ''].join('');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(finding.findingId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const handleGenerateAi = async (finding: FindingRecord) => {
    setAiLoading(true);
    try {
      const res = await requestAiExplanationApi({
        mode: 'finding',
        consentConfirmed: true,
        finding: {
          ruleId: finding.ruleId,
          name: finding.name,
          severity: finding.severity,
          category: finding.category,
          filePath: finding.filePath,
          lineNumber: finding.lineNumber,
          confidence: finding.confidence,
          evidence: finding.evidence,
          remediation: finding.remediation,
          sourceType: activeScan?.sourceType || 'live',
        },
      });
      setAiExplanations((prev) => ({
        ...prev,
        [finding.findingId]: {
          available: res.available,
          text: res.available
            ? res.explanation || ''
            : res.reason || 'AI explanation unavailable.',
        },
      }));
    } catch (err) {
      setAiExplanations((prev) => ({
        ...prev,
        [finding.findingId]: {
          available: false,
          text: err instanceof Error ? err.message : 'Unable to reach AI explanation service.',
        },
      }));
    } finally {
      setAiLoading(false);
      setConsentFindingId(null);
    }
  };

  const handleVerifyUpload = async (file: File | null) => {
    if (!file || !activeScan) return;
    setVerifyError(null);
    setVerifySummary(null);
    setVerifying(true);
    try {
      const res = await verifyFixZipApi(activeScan.scanId, file, activeFindings);
      await applyVerificationResults(
        activeScan.scanId,
        res.results.map((r) => ({ findingId: r.findingId, status: r.newStatus }))
      );
      setVerifySummary(
        `Verification checked ${res.results.length} findings: ${res.resolvedCount} Resolved, ${res.unresolvedCount} Unresolved, ${res.notVerifiedCount} Not verified.`
      );
    } catch (err) {
      setVerifyError(formatFirestoreErrorMessage(err, 'Fix verification failed.'));
    } finally {
      setVerifying(false);
      if (verifyInputRef.current) verifyInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6 max-w-7xl">
      {/* Header + Scan Selector + Fix Verification Upload */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Vulnerability Findings
          </h2>
          <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-1">
            {activeScan
              ? `${activeScan.projectName} · ${activeScan.sourceType === 'demo' ? 'DEMO SCAN' : 'LIVE SCAN'} · ${activeFindings.length} findings`
              : 'Select or run a scan to inspect findings.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {scans.length > 0 && (
            <select
              aria-label="Select scan"
              value={activeScan?.scanId || ''}
              onChange={(e) => selectScanById(e.target.value)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] text-[#0F172A] dark:text-[#F8FAFC]"
            >
              {scans.map((s) => (
                <option key={s.scanId} value={s.scanId}>
                  {s.projectName} ({s.sourceType === 'demo' ? 'DEMO' : 'LIVE'}) · {s.totalFindings} findings
                </option>
              ))}
            </select>
          )}

          {activeScan && activeFindings.length > 0 && user && (
            <>
              <input
                ref={verifyInputRef}
                type="file"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(e) => handleVerifyUpload(e.target.files?.[0] || null)}
              />
              <button
                type="button"
                disabled={verifying}
                onClick={() => verifyInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#059669] dark:bg-[#34D399] text-white dark:text-[#0F172A] hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{verifying ? 'Verifying ZIP...' : 'Verify Fix (Upload Updated ZIP)'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {verifySummary && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{verifySummary}</span>
        </div>
      )}

      {verifyError && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{verifyError}</span>
        </div>
      )}

      {!activeScan ? (
        <div className="p-10 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] text-center space-y-3">
          <div className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]">
            No scan selected
          </div>
          <button
            type="button"
            onClick={() => onNavigate('new-scan')}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A]"
          >
            Start or Run Demo Scan
          </button>
        </div>
      ) : activeFindings.length === 0 ? (
        <div className="p-10 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 mx-auto text-[#059669] dark:text-[#34D399]" />
          <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            No confirmed vulnerabilities detected in this scan
          </div>
          <p className="text-xs text-[#475569] dark:text-[#CBD5E1] max-w-md mx-auto">
            {activeScan.summary}
          </p>
        </div>
      ) : (
        <>
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-3 p-4 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#171B23]">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#475569] dark:text-[#CBD5E1]" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search findings, rules, or files..."
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC]"
              />
            </div>

            <select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'All' | Severity)}
              className="px-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC]"
            >
              <option value="All">All Severities</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'All' | FindingCategory)}
              className="px-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC]"
            >
              <option value="All">All Categories</option>
              <option value="Code Analysis">Code Analysis</option>
              <option value="Data Protection">Data Protection</option>
              <option value="Dependency Analysis">Dependency Analysis</option>
            </select>

            <select
              aria-label="Sort findings"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'severity' | 'file' | 'rule')}
              className="px-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC]"
            >
              <option value="severity">Sort by Severity</option>
              <option value="file">Sort by File</option>
              <option value="rule">Sort by Rule ID</option>
            </select>
          </div>

          {/* Two-Column Findings List & Detail Panel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] divide-y divide-[#E2E8F0] dark:divide-[#333B49] max-h-[680px] overflow-y-auto">
              {filteredFindings.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#475569] dark:text-[#CBD5E1]">
                  No findings match your current filters.
                </div>
              ) : (
                filteredFindings.map((f) => {
                  const selected = selectedFinding?.findingId === f.findingId;
                  return (
                    <button
                      key={f.findingId}
                      type="button"
                      onClick={() => setSelectedFindingId(f.findingId)}
                      className={`w-full text-left p-4 transition-colors ${
                        selected
                          ? 'bg-[#2563EB]/8 dark:bg-[#60A5FA]/15'
                          : 'hover:bg-[#F8FAFC] dark:hover:bg-[#202631]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-mono mb-1">
                        <span
                          className={
                            f.severity === 'Critical'
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : f.severity === 'High'
                              ? 'text-orange-600 dark:text-orange-400 font-semibold'
                              : f.severity === 'Medium'
                              ? 'text-amber-600 dark:text-amber-400 font-semibold'
                              : 'text-[#2563EB] dark:text-[#60A5FA] font-semibold'
                          }
                        >
                          {f.severity}
                        </span>
                        <span className="text-[#475569] dark:text-[#CBD5E1]">{f.ruleId}</span>
                      </div>
                      <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                        {f.name}
                      </div>
                      <div className="mt-1 text-xs text-[#475569] dark:text-[#CBD5E1] font-mono truncate">
                        {f.filePath}:{f.lineNumber} · {f.verificationStatus}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {selectedFinding && (
              <div className="lg:col-span-7 p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-5">
                <div className="space-y-1 pb-4 border-b border-[#E2E8F0] dark:border-[#333B49]">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#475569] dark:text-[#CBD5E1]">
                    <span>{selectedFinding.ruleId}</span>
                    <span>·</span>
                    <span>{selectedFinding.severity} Severity</span>
                    <span>·</span>
                    <span>{selectedFinding.category}</span>
                    <span>·</span>
                    <span>Confidence: {selectedFinding.confidence}</span>
                    <span>·</span>
                    <span>Verification: {selectedFinding.verificationStatus}</span>
                  </div>
                  <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                    {selectedFinding.name}
                  </h3>
                  <div className="text-xs font-mono text-[#2563EB] dark:text-[#60A5FA]">
                    {selectedFinding.filePath} (line {selectedFinding.lineNumber})
                  </div>
                </div>

                {selectedFinding.evidence && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                      Scanner Evidence (Sanitised)
                    </div>
                    <pre className="p-3 rounded-lg bg-[#F1F5F9] dark:bg-[#111318] border border-[#E2E8F0] dark:border-[#333B49] text-xs overflow-x-auto text-[#0F172A] dark:text-[#F8FAFC]">
                      {selectedFinding.evidence}
                    </pre>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                    Explanation & Risk Reasoning
                  </div>
                  <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                    {selectedFinding.explanation}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                    Potential Impact
                  </div>
                  <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                    {selectedFinding.impact}
                  </p>
                </div>

                <div className="space-y-2 pt-2 border-t border-[#E2E8F0] dark:border-[#333B49]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                      Recommended Fix
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopySuggestion(selectedFinding)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-[#E2E8F0] dark:border-[#333B49] hover:bg-[#F1F5F9] dark:hover:bg-[#202631]"
                    >
                      {copiedId === selectedFinding.findingId ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#059669]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Suggestion</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">
                    {selectedFinding.remediation}
                  </p>
                  {selectedFinding.saferExample && (
                    <pre className="p-3 rounded-lg bg-[#F1F5F9] dark:bg-[#111318] border border-[#E2E8F0] dark:border-[#333B49] text-xs overflow-x-auto text-[#0F172A] dark:text-[#F8FAFC]">
                      {selectedFinding.saferExample}
                    </pre>
                  )}
                  {selectedFinding.whyFixWorks && (
                    <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                      Why this works: {selectedFinding.whyFixWorks}
                    </p>
                  )}
                </div>

                {/* Optional Gemini Explanation with Explicit User Consent */}
                <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#333B49] space-y-3">
                  {consentFindingId === selectedFinding.findingId ? (
                    <div className="p-4 rounded-lg border border-[#2563EB]/40 bg-[#2563EB]/5 dark:bg-[#60A5FA]/10 space-y-3">
                      <p className="text-xs text-[#0F172A] dark:text-[#F8FAFC]">
                        Only sanitised finding metadata (rule ID, severity, file path, redacted evidence, and fix suggestion) will be sent to the server-side Gemini model. No complete source files or raw secrets are transmitted.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={aiLoading}
                          onClick={() => handleGenerateAi(selectedFinding)}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A]"
                        >
                          {aiLoading ? 'Generating...' : 'Confirm & Generate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConsentFindingId(null)}
                          className="px-3 py-1.5 rounded-md text-xs border border-[#E2E8F0] dark:border-[#333B49]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConsentFindingId(selectedFinding.findingId)}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#202631] text-[#0F172A] dark:text-[#F8FAFC] hover:bg-[#F1F5F9] dark:hover:bg-[#2A3241]"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                      <span>Generate AI Explanation</span>
                    </button>
                  )}

                  {aiExplanations[selectedFinding.findingId] && (
                    <div className="p-4 rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#202631] space-y-1.5">
                      <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                        {aiExplanations[selectedFinding.findingId].available
                          ? 'Gemini AI Contextual Explanation'
                          : 'AI Explanation Unavailable'}
                      </div>
                      <p className="text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-pre-wrap leading-relaxed">
                        {aiExplanations[selectedFinding.findingId].text}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
