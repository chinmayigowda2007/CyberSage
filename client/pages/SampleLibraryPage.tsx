import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Database, RefreshCw, Search, X } from 'lucide-react';
import { SampleRecord } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { useScanData } from '../context/ScanDataContext';
import { fetchSamplesApi, requestSampleImportApi } from '../services/apiClient';
import { formatFirestoreErrorMessage } from '../services/firebaseClient';
import { importSamplesClientBatched } from '../services/firestoreService';

const CATEGORIES = [
  'All',
  'A: Code Analysis',
  'B: Data Protection',
  'C: Dependency',
  'D: Risk Analysis',
  'E: Remediation',
] as const;

export function SampleLibraryPage({ onRequestAuthModal }: { onRequestAuthModal: () => void }) {
  const { user } = useAuth();
  const { importedSampleIds, setImportedSampleIds, refreshSampleStatus } = useScanData();

  const [samples, setSamples] = useState<SampleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [search, setSearch] = useState('');
  const [selectedRecord, setSelectedRecord] = useState<SampleRecord | null>(null);

  // Import state
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{
    processed: number;
    total: number;
    imported: number;
    skipped: number;
    failed: number;
  } | null>(null);
  const [failedRecords, setFailedRecords] = useState<SampleRecord[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  useEffect(() => {
    fetchSamplesApi()
      .then((records) => {
        setSamples(records);
        setLoading(false);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to load sample records.');
        setLoading(false);
      });
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return samples.filter((r) => {
      if (category !== 'All' && r.category !== category) return false;
      if (q) {
        return (
          r.title.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q) ||
          r.recordId.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [samples, category, search]);

  const runImport = async (recordsToAttempt: SampleRecord[]) => {
    if (!user) {
      onRequestAuthModal();
      return;
    }

    setImporting(true);
    setImportError(null);
    setImportMessage(null);

    try {
      const serverRes = await requestSampleImportApi();
      if (serverRes.persistedOnServer) {
        const imported = serverRes.imported || 0;
        const skipped = serverRes.skippedDuplicates || 0;
        const failed = serverRes.failed || 0;
        setProgress({
          processed: imported + skipped + failed,
          total: serverRes.total,
          imported,
          skipped,
          failed,
        });
        setImportMessage(
          `Server import completed: ${imported} imported, ${skipped} already existed, ${failed} failed.`
        );
        await refreshSampleStatus();
        return;
      }

      const sourceList = recordsToAttempt.length > 0 ? recordsToAttempt : serverRes.records || samples;
      const result = await importSamplesClientBatched(user.uid, sourceList, (p) => {
        setProgress(p);
      });

      setFailedRecords(result.failedRecords);
      await refreshSampleStatus();

      if (result.failedRecords.length > 0) {
        setImportError(
          `Imported ${result.importedCount} records (${result.skippedCount} skipped), but ${result.failedRecords.length} records failed. You can retry failed writes.`
        );
      } else {
        setImportMessage(
          `Successfully imported ${result.importedCount} sample records into your Firestore sampleLibrary (${result.skippedCount} existing duplicates skipped).`
        );
      }
    } catch (err) {
      setImportError(formatFirestoreErrorMessage(err, 'Failed to import sample records.'));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header & Import Control */}
      <div className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-mono text-[#059669] dark:text-[#34D399]">
            EDUCATIONAL SAMPLE DATA · {samples.length} SYNTHETIC RECORDS
          </div>
          <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            CyberSage Educational Sample Library
          </h2>
          <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
            100 unique synthetic examples for learning secure coding, secret hygiene, dependency auditing, risk reasoning, and remediation. Never counted in actual scan statistics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {user && (
            <span className="text-xs font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
              Imported: {importedSampleIds.size} / 100
            </span>
          )}
          <button
            type="button"
            disabled={importing || loading}
            onClick={() => runImport(samples)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A] hover:opacity-95 disabled:opacity-50"
          >
            <Database className="w-4 h-4" />
            <span>{importing ? 'Importing...' : 'Import 100 Sample Records'}</span>
          </button>
        </div>
      </div>

      {/* Real Progress & Feedback */}
      {progress && (
        <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#171B23] space-y-2">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span>
              Progress: {progress.processed} / {progress.total}
            </span>
            <span>
              Imported: {progress.imported} · Skipped: {progress.skipped} · Failed: {progress.failed}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-[#E2E8F0] dark:bg-[#202631] overflow-hidden">
            <div
              className="h-full bg-[#059669] dark:bg-[#34D399] transition-all"
              style={{
                width: `${progress.total > 0 ? Math.round((progress.processed / progress.total) * 100) : 0}%`,
              }}
            />
          </div>
        </div>
      )}

      {importError && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{importError}</span>
          </div>
          {failedRecords.length > 0 && (
            <button
              type="button"
              disabled={importing}
              onClick={() => runImport(failedRecords)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-600 text-white font-medium shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Failed ({failedRecords.length})</span>
            </button>
          )}
        </div>
      )}

      {importMessage && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{importMessage}</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                category === cat
                  ? 'bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A]'
                  : 'border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] text-[#475569] dark:text-[#CBD5E1]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#475569] dark:text-[#CBD5E1]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search samples..."
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] text-[#0F172A] dark:text-[#F8FAFC]"
          />
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
          Loading 100 educational sample records...
        </div>
      ) : loadError ? (
        <div className="p-4 rounded-lg border border-red-300 text-xs text-red-700">{loadError}</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((rec) => {
            const isImported = importedSampleIds.has(rec.recordId);
            return (
              <button
                key={rec.recordId}
                type="button"
                onClick={() => setSelectedRecord(rec)}
                className="text-left p-5 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] hover:border-[#2563EB] dark:hover:border-[#60A5FA] transition-colors flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="text-[11px] font-mono text-[#059669] dark:text-[#34D399]">
                    SYNTHETIC EDUCATIONAL EXAMPLE · {rec.recordId}
                  </div>
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                    {rec.title}
                  </h3>
                  <p className="text-xs text-[#475569] dark:text-[#CBD5E1] line-clamp-2">
                    {rec.description}
                  </p>
                </div>
                <div className="text-[11px] font-mono text-[#475569] dark:text-[#CBD5E1] pt-2 border-t border-[#E2E8F0] dark:border-[#333B49] flex items-center justify-between">
                  <span>{rec.category}</span>
                  {isImported && <span className="text-[#059669] dark:text-[#34D399]">In Firestore</span>}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Detail Modal */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60">
          <div className="max-w-2xl w-full max-h-[85vh] overflow-y-auto rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-[#E2E8F0] dark:border-[#333B49]">
              <div>
                <div className="text-xs font-mono text-[#059669] dark:text-[#34D399]">
                  SYNTHETIC EDUCATIONAL EXAMPLE · {selectedRecord.recordId} · {selectedRecord.category}
                </div>
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC] mt-1">
                  {selectedRecord.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                aria-label="Close detail"
                className="p-1.5 rounded-lg hover:bg-[#F1F5F9] dark:hover:bg-[#202631]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">Description</div>
              <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{selectedRecord.description}</p>
            </div>

            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">Example</div>
              <pre className="p-3 rounded-lg bg-[#F1F5F9] dark:bg-[#111318] border border-[#E2E8F0] dark:border-[#333B49] text-xs overflow-x-auto">
                {selectedRecord.example}
              </pre>
            </div>

            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">Learning Explanation</div>
              <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{selectedRecord.learningExplanation}</p>
            </div>

            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">Recommended Solution</div>
              <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{selectedRecord.recommendedSolution}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
