import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  FileArchive,
  Loader2,
  Play,
  RefreshCw,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { DemoType, ScanBundle } from '../../shared/types';
import { NavPage } from '../components/Sidebar';
import { useAuth } from '../context/AuthContext';
import { useScanData } from '../context/ScanDataContext';
import { runDemoScanApi, uploadAndScanZip } from '../services/apiClient';

interface NewScanPageProps {
  onNavigate: (page: NavPage) => void;
  onRequestAuthModal: () => void;
}

type StageState = 'pending' | 'running' | 'completed' | 'failed';

interface ScanProgressStage {
  id: string;
  label: string;
  state: StageState;
  detail?: string;
}

const MAX_BYTES = 10 * 1024 * 1024;

const DEMO_CARDS: Array<{
  type: DemoType;
  filename: string;
  title: string;
  description: string;
  expected: string;
}> = [
  {
    type: 'secure-starter',
    filename: 'secure-starter.zip',
    title: 'Secure Starter Project',
    description: 'Clean parameterized TypeScript starter verifying the scanner does not fabricate findings.',
    expected: 'Expected: 0 confirmed vulnerabilities.',
  },
  {
    type: 'vulnerable-demo',
    filename: 'vulnerable-demo.zip',
    title: 'Vulnerable Demo Project',
    description: 'Intentionally vulnerable toy code with SQL concatenation, shell exec, eval(), innerHTML, and fake key.',
    expected: 'Expected: Detects code issues & redacted secret.',
  },
  {
    type: 'dependency-demo',
    filename: 'dependency-demo.zip',
    title: 'Dependency Demo Project',
    description: 'Includes package.json, package-lock.json, and requirements.txt for live OSV database lookup.',
    expected: 'Expected: Live OSV advisory check (or unavailable notice).',
  },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildInitialStages(isAuthenticated: boolean): ScanProgressStage[] {
  return [
    { id: 'upload', label: 'Archive upload & ZIP security validation', state: 'running' },
    { id: 'agents-1-3', label: 'Agents 1–3 (Code, Data Protection, OSV Dependencies)', state: 'pending' },
    { id: 'agents-4-5', label: 'Agents 4–5 (Risk Scoring & Fix Guidance)', state: 'pending' },
    {
      id: 'firestore',
      label: isAuthenticated ? 'Saving verified scan results to Firestore' : 'Preparing Guest Demo session results',
      state: 'pending',
    },
    { id: 'report', label: 'Finalizing security report', state: 'pending' },
  ];
}

export function NewScanPage({ onNavigate, onRequestAuthModal }: NewScanPageProps) {
  const { user } = useAuth();
  const { handleCompletedScanBundle, saveError, pendingSaveBundle, retryPendingFirestoreSave } = useScanData();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [projectName, setProjectName] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [retryingSave, setRetryingSave] = useState(false);
  const [scanStageText, setScanStageText] = useState<string | null>(null);
  const [stages, setStages] = useState<ScanProgressStage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [partialSaveNotice, setPartialSaveNotice] = useState<string | null>(null);
  const [runningDemoType, setRunningDemoType] = useState<DemoType | null>(null);

  const handleFilePicked = (file: File | null) => {
    setError(null);
    setSuccessMsg(null);
    setPartialSaveNotice(null);
    setStages([]);
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.zip')) {
      setError('Only .zip archives are supported. Please select a valid ZIP file.');
      return;
    }
    if (file.size === 0) {
      setError('Selected file is empty.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('Selected ZIP exceeds the 10 MB compressed size limit.');
      return;
    }

    setSelectedFile(file);
    if (!projectName.trim()) {
      setProjectName(file.name.replace(/\.zip$/i, ''));
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0] || null;
    handleFilePicked(file);
  };

  const applyServerStageOutcome = (bundle: ScanBundle, firestoreState: StageState, firestoreDetail?: string) => {
    const a13 = bundle.agentRuns.slice(0, 3);
    const a45 = bundle.agentRuns.slice(3, 5);
    const any13Failed = a13.some((a) => a.status === 'Failed');
    const all13Failed = a13.every((a) => a.status === 'Failed');
    const any45Failed = a45.some((a) => a.status === 'Failed');

    setStages([
      {
        id: 'upload',
        label: 'Archive upload & ZIP security validation',
        state: 'completed',
        detail: `${bundle.scan.fileCount ?? 0} scannable files inspected in memory`,
      },
      {
        id: 'agents-1-3',
        label: 'Agents 1–3 (Code, Data Protection, OSV Dependencies)',
        state: all13Failed ? 'failed' : 'completed',
        detail: any13Failed
          ? a13.filter((a) => a.status === 'Failed').map((a) => `${a.name}: ${a.errorDetails || 'Failed'}`).join('; ')
          : `Completed (${a13.map((a) => `${a.findingsCount}`).join(' / ')} raw signals)`,
      },
      {
        id: 'agents-4-5',
        label: 'Agents 4–5 (Risk Scoring & Fix Guidance)',
        state: any45Failed ? 'failed' : 'completed',
        detail: `${bundle.scan.totalFindings} prioritized findings · Risk: ${bundle.scan.overallRisk}`,
      },
      {
        id: 'firestore',
        label: user ? 'Saving verified scan results to Firestore' : 'Preparing Guest Demo session results',
        state: firestoreState,
        detail: firestoreDetail,
      },
      {
        id: 'report',
        label: 'Finalizing security report',
        state: firestoreState === 'completed' ? 'completed' : firestoreState === 'failed' ? 'completed' : 'pending',
        detail:
          firestoreState === 'completed'
            ? `Report ${bundle.report.reportId} saved & ready`
            : firestoreState === 'failed'
            ? 'Report available in memory (save pending)'
            : undefined,
      },
    ]);
  };

  const handleStartLiveScan = async () => {
    if (!user) {
      onRequestAuthModal();
      return;
    }
    if (!selectedFile) {
      setError('Please select a ZIP file before starting a scan.');
      return;
    }

    setError(null);
    setSuccessMsg(null);
    setPartialSaveNotice(null);
    setScanning(true);
    setScanStageText('Uploading archive to memory, validating ZIP, and running 5-agent scan...');
    setStages(buildInitialStages(true));

    try {
      const cleanName = projectName.trim() || selectedFile.name.replace(/\.zip$/i, '');
      const bundle = await uploadAndScanZip(selectedFile, cleanName);

      // Update stages 1-3 from real backend agent results, mark stage 4 actively saving
      setScanStageText('Saving verified scan results to Firestore...');
      applyServerStageOutcome(
        bundle,
        bundle.persistedOnServer ? 'completed' : 'running',
        bundle.persistedOnServer ? 'Confirmed by server Firestore Admin' : 'Writing scan, findings, agent runs, and report...'
      );

      const saveOutcome = await handleCompletedScanBundle(bundle);
      if (saveOutcome.persisted) {
        applyServerStageOutcome(bundle, 'completed', 'Confirmed saved to Cloud Firestore');
        setSuccessMsg(
          `LIVE SCAN completed and saved for "${bundle.scan.projectName}" (${bundle.scan.totalFindings} findings, overall risk: ${bundle.scan.overallRisk}).`
        );
        setSelectedFile(null);
        setProjectName('');
        if (inputRef.current) inputRef.current.value = '';
      } else {
        const errDetail = saveOutcome.error || 'Firestore write was not confirmed.';
        applyServerStageOutcome(bundle, 'failed', errDetail);
        setPartialSaveNotice(
          `Scan completed (${bundle.scan.totalFindings} findings, risk: ${bundle.scan.overallRisk}), but saving to Firestore failed: ${errDetail}`
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to complete live scan.';
      setError(message);
      setStages([
        { id: 'upload', label: 'Archive upload & ZIP security validation', state: 'failed', detail: message },
        { id: 'agents-1-3', label: 'Agents 1–3 (Code, Data Protection, OSV Dependencies)', state: 'pending' },
        { id: 'agents-4-5', label: 'Agents 4–5 (Risk Scoring & Fix Guidance)', state: 'pending' },
        { id: 'firestore', label: 'Saving verified scan results to Firestore', state: 'pending' },
        { id: 'report', label: 'Finalizing security report', state: 'pending' },
      ]);
    } finally {
      setScanning(false);
      setScanStageText(null);
    }
  };

  const handleRetryFirestoreSave = async () => {
    setRetryingSave(true);
    setPartialSaveNotice(null);
    const outcome = await retryPendingFirestoreSave();
    setRetryingSave(false);

    if (outcome.persisted) {
      setStages((prev) =>
        prev.map((s) =>
          s.id === 'firestore'
            ? { ...s, state: 'completed', detail: 'Confirmed saved to Cloud Firestore' }
            : s.id === 'report'
            ? { ...s, state: 'completed', detail: 'Report saved & ready' }
            : s
        )
      );
      setSuccessMsg('Scan results and security report successfully saved to Cloud Firestore.');
    } else {
      setPartialSaveNotice(`Firestore retry failed: ${outcome.error || 'Unknown database error.'}`);
    }
  };

  const handleRunDemoScan = async (type: DemoType) => {
    setError(null);
    setSuccessMsg(null);
    setPartialSaveNotice(null);
    setRunningDemoType(type);
    setScanStageText(`Running 5-agent pipeline on ${type}.zip...`);
    setStages(buildInitialStages(Boolean(user)));

    try {
      const bundle = await runDemoScanApi(type);
      setScanStageText(user ? 'Saving verified demo scan results to Firestore...' : 'Loading demo scan results...');
      applyServerStageOutcome(bundle, user ? 'running' : 'completed');

      const saveOutcome = await handleCompletedScanBundle(bundle);
      if (saveOutcome.persisted) {
        applyServerStageOutcome(
          bundle,
          'completed',
          user ? 'Confirmed saved to Cloud Firestore' : 'Stored in Guest Demo session memory'
        );
        setSuccessMsg(
          `DEMO SCAN completed for "${bundle.scan.projectName}" (${bundle.scan.totalFindings} findings, status: ${bundle.scan.status}).`
        );
      } else {
        const errDetail = saveOutcome.error || 'Firestore write was not confirmed.';
        applyServerStageOutcome(bundle, 'failed', errDetail);
        setPartialSaveNotice(
          `DEMO SCAN completed (${bundle.scan.totalFindings} findings), but saving to Firestore failed: ${errDetail}`
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Demo scan failed.';
      setError(message);
      setStages([]);
    } finally {
      setRunningDemoType(null);
      setScanStageText(null);
    }
  };

  return (
    <div className="space-y-8 max-w-5xl">
      {/* Live Scan Upload Section */}
      <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Upload Project Archive (LIVE SCAN)
            </h2>
            <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-1">
              Archives are inspected strictly in memory (max 10 MB compressed, 300 entries, 1 MB/file). Uploaded code is never executed or stored on disk.
            </p>
          </div>
          {!user && (
            <button
              type="button"
              onClick={onRequestAuthModal}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A] shrink-0"
            >
              Sign in to scan your code
            </button>
          )}
        </div>

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
            dragOver
              ? 'border-[#2563EB] dark:border-[#60A5FA] bg-[#2563EB]/5 dark:bg-[#60A5FA]/10'
              : 'border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#111318]'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
          />

          <Upload className="w-8 h-8 mx-auto text-[#475569] dark:text-[#CBD5E1] mb-3" />
          <p className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]">
            Drag and drop a .zip source archive here, or select a file
          </p>
          <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-1">
            Rejects symlinks, encrypted archives, path traversal, nested archives, and binaries.
          </p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-4 px-4 py-2 rounded-lg text-xs font-medium border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#202631] text-[#0F172A] dark:text-[#F8FAFC] hover:bg-[#F1F5F9] dark:hover:bg-[#2A3241]"
          >
            Choose ZIP File
          </button>
        </div>

        {selectedFile && (
          <div className="p-4 rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#202631] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <FileArchive className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC] truncate">
                  {selectedFile.name}
                </div>
                <div className="text-xs font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
                  {formatBytes(selectedFile.size)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Project name"
                className="px-3 py-1.5 text-sm rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC]"
              />
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  if (inputRef.current) inputRef.current.value = '';
                }}
                aria-label="Remove selected file"
                className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#475569] dark:text-[#CBD5E1]">
            {scanStageText ? scanStageText : '5-agent pipeline: Code · Data Protection · OSV Dependency · Risk · Fix'}
          </div>
          <button
            type="button"
            disabled={scanning || !selectedFile}
            onClick={handleStartLiveScan}
            className="px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A] hover:opacity-95 disabled:opacity-50"
          >
            {scanning ? 'Scanning Archive...' : 'Start Scan'}
          </button>
        </div>

        {/* Stage-by-stage Progress Tracker */}
        {stages.length > 0 && (
          <div className="p-4 rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#111318] space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#475569] dark:text-[#CBD5E1]">
              Scan Execution Stages
            </div>
            <div className="space-y-2">
              {stages.map((stage) => (
                <div key={stage.id} className="flex items-start gap-2.5 text-xs">
                  {stage.state === 'completed' && (
                    <CheckCircle2 className="w-4 h-4 text-[#059669] dark:text-[#34D399] shrink-0 mt-0.5" />
                  )}
                  {stage.state === 'running' && (
                    <Loader2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] animate-spin shrink-0 mt-0.5" />
                  )}
                  {stage.state === 'failed' && (
                    <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  )}
                  {stage.state === 'pending' && (
                    <Clock className="w-4 h-4 text-[#475569] dark:text-[#CBD5E1] opacity-60 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">{stage.label}</div>
                    {stage.detail && (
                      <div className="text-[#475569] dark:text-[#CBD5E1] break-words mt-0.5">
                        {stage.detail}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            {selectedFile && !scanning && (
              <button
                type="button"
                onClick={handleStartLiveScan}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium bg-red-600 text-white shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Scan</span>
              </button>
            )}
          </div>
        )}

        {(partialSaveNotice || (saveError && pendingSaveBundle)) && (
          <div className="flex flex-col gap-3 p-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{partialSaveNotice || saveError}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {pendingSaveBundle && (
                <button
                  type="button"
                  disabled={retryingSave}
                  onClick={handleRetryFirestoreSave}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium bg-amber-600 text-white disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${retryingSave ? 'animate-spin' : ''}`} />
                  <span>{retryingSave ? 'Retrying Save...' : 'Retry Save to Firestore'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('findings')}
                className="px-3 py-1.5 rounded-md font-medium border border-amber-600/40 text-amber-900 dark:text-amber-100"
              >
                Review Findings (In Memory)
              </button>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="px-3 py-1.5 rounded-md font-medium border border-amber-600/40 text-amber-900 dark:text-amber-100"
              >
                View Report
              </button>
            </div>
          </div>
        )}

        {successMsg && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-900 dark:text-emerald-200">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('findings')}
                className="px-3 py-1 rounded-md font-medium bg-[#059669] dark:bg-[#34D399] text-white dark:text-[#0F172A]"
              >
                Review Findings
              </button>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="px-3 py-1 rounded-md font-medium border border-emerald-600/40 text-emerald-900 dark:text-emerald-100"
              >
                View Report
              </button>
              <button
                type="button"
                onClick={() => onNavigate('agents')}
                className="px-3 py-1 rounded-md font-medium border border-emerald-600/40 text-emerald-900 dark:text-emerald-100"
              >
                Agent Runs
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Downloadable Demonstration Projects */}
      <section className="space-y-4">
        <div>
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Demonstration ZIP Projects (DEMO SCAN)
          </h3>
          <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-1">
            Generated in memory on demand. Demo scans execute the exact same 5-agent pipeline and are labeled DEMO SCAN separately from live scans.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {DEMO_CARDS.map((card) => {
            const isRunning = runningDemoType === card.type;
            return (
              <div
                key={card.type}
                className="p-5 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="text-xs font-mono text-[#059669] dark:text-[#34D399]">
                    {card.filename}
                  </div>
                  <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                    {card.title}
                  </h4>
                  <p className="text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                    {card.description}
                  </p>
                  <p className="text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                    {card.expected}
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#333B49]">
                  <a
                    href={`/api/demos/${card.type}/download`}
                    download={card.filename}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#202631] text-[#0F172A] dark:text-[#F8FAFC] hover:bg-[#F1F5F9] dark:hover:bg-[#2A3241]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </a>

                  <button
                    type="button"
                    disabled={Boolean(runningDemoType) || scanning}
                    onClick={() => handleRunDemoScan(card.type)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold bg-[#059669] dark:bg-[#34D399] text-white dark:text-[#0F172A] hover:opacity-95 disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{isRunning ? 'Running...' : 'Run Demo'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
