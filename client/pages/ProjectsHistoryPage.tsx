import React, { useState } from 'react';
import { AlertCircle, Eye, FolderGit2, Trash2 } from 'lucide-react';
import { NavPage } from '../components/Sidebar';
import { useAuth } from '../context/AuthContext';
import { useScanData } from '../context/ScanDataContext';
import { formatFirestoreErrorMessage } from '../services/firebaseClient';

interface ProjectsHistoryPageProps {
  onNavigate: (page: NavPage) => void;
}

export function ProjectsHistoryPage({ onNavigate }: ProjectsHistoryPageProps) {
  const { user, isGuestDemo } = useAuth();
  const { scans, projects, selectScanById, removeScan, loadingHistory, historyError } = useScanData();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleInspect = async (scanId: string, dest: NavPage) => {
    await selectScanById(scanId);
    onNavigate(dest);
  };

  const handleDelete = async (scanId: string) => {
    setDeletingId(scanId);
    setError(null);
    try {
      await removeScan(scanId);
      setConfirmDeleteId(null);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to delete scan record.'));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-8 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Projects & Scan History
          </h2>
          <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-1">
            {user
              ? 'Stored privately under your Firebase UID in Cloud Firestore.'
              : isGuestDemo
              ? 'Showing demo scans run in this browser session. Sign in to view persistent personal scan history.'
              : 'Sign in to inspect your saved projects and scan history.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('new-scan')}
          className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A] shrink-0"
        >
          New Scan
        </button>
      </div>

      {(error || historyError) && (
        <div className="flex items-start gap-2 p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error || historyError}</span>
        </div>
      )}

      {/* Projects Summary */}
      {projects.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Tracked Projects ({projects.length})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((proj) => (
              <div
                key={proj.projectId}
                className="p-4 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#171B23] space-y-1.5"
              >
                <div className="flex items-center gap-2 font-medium text-sm text-[#0F172A] dark:text-[#F8FAFC]">
                  <FolderGit2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                  <span className="truncate">{proj.name}</span>
                </div>
                <div className="text-xs text-[#475569] dark:text-[#CBD5E1] font-mono tabular-nums">
                  {proj.scanCount} scans · Last risk: {proj.lastRiskLevel}
                </div>
                <div className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                  Last scanned: {new Date(proj.lastScannedAt).toLocaleDateString()}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Scans Table */}
      <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23]">
        {loadingHistory ? (
          <div className="py-10 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
            Loading scan history...
          </div>
        ) : scans.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <div className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]">
              No scan records found
            </div>
            <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
              Upload a ZIP archive or run a demonstration scan to create your first record.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#333B49] text-xs text-[#475569] dark:text-[#CBD5E1]">
                  <th className="py-2.5 pr-4 font-medium">Project</th>
                  <th className="py-2.5 pr-4 font-medium">Scan Type</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Risk</th>
                  <th className="py-2.5 pr-4 font-medium">C / H / M / L</th>
                  <th className="py-2.5 pr-4 font-medium">Date</th>
                  <th className="py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#333B49]">
                {scans.map((scan) => (
                  <tr key={scan.scanId} className="hover:bg-[#F8FAFC] dark:hover:bg-[#202631]">
                    <td className="py-3 pr-4 font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                      {scan.projectName}
                    </td>
                    <td className="py-3 pr-4 text-xs font-mono text-[#475569] dark:text-[#CBD5E1]">
                      {scan.sourceType === 'demo' ? 'DEMO SCAN' : 'LIVE SCAN'}
                    </td>
                    <td className="py-3 pr-4 text-xs capitalize text-[#475569] dark:text-[#CBD5E1]">
                      {scan.status}
                    </td>
                    <td className="py-3 pr-4 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                      {scan.overallRisk}
                    </td>
                    <td className="py-3 pr-4 text-xs font-mono tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                      {scan.criticalCount} / {scan.highCount} / {scan.mediumCount} / {scan.lowCount}
                    </td>
                    <td className="py-3 pr-4 text-xs font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
                      {new Date(scan.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleInspect(scan.scanId, 'findings')}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-[#E2E8F0] dark:border-[#333B49] hover:bg-[#F1F5F9] dark:hover:bg-[#202631]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Inspect</span>
                        </button>

                        {confirmDeleteId === scan.scanId ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === scan.scanId}
                              onClick={() => handleDelete(scan.scanId)}
                              className="px-2.5 py-1 rounded-md text-xs font-medium bg-red-600 text-white"
                            >
                              {deletingId === scan.scanId ? 'Deleting...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-md text-xs border border-[#E2E8F0] dark:border-[#333B49]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(scan.scanId)}
                            aria-label={`Delete scan ${scan.projectName}`}
                            className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
