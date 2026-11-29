import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  AgentRunRecord,
  FindingRecord,
  ProjectRecord,
  ReportMetadataRecord,
  ScanBundle,
  ScanRecord,
  VerificationStatus,
} from '../../shared/types';
import { deleteScanServerApi } from '../services/apiClient';
import { formatFirestoreErrorMessage } from '../services/firebaseClient';
import {
  deleteAllUserHistoryClient,
  deleteScanClientSide,
  fetchImportedSampleIds,
  fetchScanDetailsClient,
  fetchUserProjects,
  fetchUserScans,
  persistScanBundleClientSide,
  updateFindingsVerificationClient,
} from '../services/firestoreService';
import { useAuth } from './AuthContext';

export interface SaveOutcome {
  persisted: boolean;
  error?: string;
}

interface ScanDataContextValue {
  scans: ScanRecord[];
  projects: ProjectRecord[];
  activeScan: ScanRecord | null;
  activeFindings: FindingRecord[];
  activeAgents: AgentRunRecord[];
  activeReport: ReportMetadataRecord | null;
  pendingSaveBundle: ScanBundle | null;
  saveError: string | null;
  loadingHistory: boolean;
  historyError: string | null;
  importedSampleIds: Set<string>;
  refreshHistory: () => Promise<void>;
  refreshSampleStatus: () => Promise<void>;
  handleCompletedScanBundle: (bundle: ScanBundle) => Promise<SaveOutcome>;
  retryPendingFirestoreSave: () => Promise<SaveOutcome>;
  selectScanById: (scanId: string) => Promise<void>;
  removeScan: (scanId: string) => Promise<void>;
  clearAllHistory: () => Promise<number>;
  applyVerificationResults: (
    scanId: string,
    updates: Array<{ findingId: string; status: VerificationStatus }>
  ) => Promise<void>;
  setImportedSampleIds: React.Dispatch<React.SetStateAction<Set<string>>>;
}

const ScanDataContext = createContext<ScanDataContextValue | undefined>(undefined);

export function ScanDataProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady, isGuestDemo, connectionStatus, retryConnection } = useAuth();
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activeScan, setActiveScan] = useState<ScanRecord | null>(null);
  const [activeFindings, setActiveFindings] = useState<FindingRecord[]>([]);
  const [activeAgents, setActiveAgents] = useState<AgentRunRecord[]>([]);
  const [activeReport, setActiveReport] = useState<ReportMetadataRecord | null>(null);
  const [pendingSaveBundle, setPendingSaveBundle] = useState<ScanBundle | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [importedSampleIds, setImportedSampleIds] = useState<Set<string>>(new Set());

  // Guest-only ephemeral session store (never persisted as DB)
  const [guestBundles, setGuestBundles] = useState<Record<string, ScanBundle>>({});

  const firestoreBlocked =
    connectionStatus.checked &&
    !connectionStatus.ok &&
    (connectionStatus.reason === 'api-disabled' ||
      connectionStatus.reason === 'db-missing' ||
      connectionStatus.reason === 'unconfigured');

  const refreshSampleStatus = useCallback(async () => {
    if (!user || firestoreBlocked) {
      if (!user) setImportedSampleIds(new Set());
      return;
    }
    try {
      const ids = await fetchImportedSampleIds(user.uid);
      setImportedSampleIds(ids);
    } catch {
      // ignore non-fatal count read failure
    }
  }, [user, firestoreBlocked]);

  const refreshHistory = useCallback(async () => {
    if (!user) {
      setScans([]);
      setProjects([]);
      setHistoryError(null);
      return;
    }
    if (firestoreBlocked) {
      setHistoryError(connectionStatus.error || 'Firestore is not enabled for this Firebase project.');
      return;
    }
    setLoadingHistory(true);
    setHistoryError(null);
    try {
      const [scanList, projList] = await Promise.all([
        fetchUserScans(user.uid),
        fetchUserProjects(user.uid),
      ]);
      setScans(scanList);
      setProjects(projList);
      if (scanList.length > 0 && !activeScan) {
        const latest = scanList[0];
        const details = await fetchScanDetailsClient(user.uid, latest.scanId);
        setActiveScan(latest);
        setActiveFindings(details.findings);
        setActiveAgents(details.agentRuns);
        setActiveReport(details.report);
      }
    } catch (err) {
      setHistoryError(
        formatFirestoreErrorMessage(err, 'Unable to load scan history from Firestore.')
      );
    } finally {
      setLoadingHistory(false);
    }
  }, [user, activeScan, firestoreBlocked, connectionStatus.error]);

  useEffect(() => {
    if (!authReady || !connectionStatus.checked) return;
    if (user) {
      setGuestBundles({});
      if (firestoreBlocked) {
        setHistoryError(connectionStatus.error || 'Firestore is not enabled for this Firebase project.');
        return;
      }
      refreshHistory();
      refreshSampleStatus();
    } else if (!isGuestDemo) {
      setScans([]);
      setProjects([]);
      setActiveScan(null);
      setActiveFindings([]);
      setActiveAgents([]);
      setActiveReport(null);
      setPendingSaveBundle(null);
      setSaveError(null);
      setHistoryError(null);
      setImportedSampleIds(new Set());
    }
  }, [authReady, user, isGuestDemo, connectionStatus.checked, connectionStatus.ok, firestoreBlocked]);

  const handleCompletedScanBundle = async (bundle: ScanBundle): Promise<SaveOutcome> => {
    // Always display scan results immediately so results are never lost
    setActiveScan(bundle.scan);
    setActiveFindings(bundle.findings);
    setActiveAgents(bundle.agentRuns);
    setActiveReport(bundle.report);
    setSaveError(null);

    if (!user) {
      // Guest Demo Mode: keep strictly in memory for the current demo session
      setGuestBundles((prev) => ({ ...prev, [bundle.scan.scanId]: bundle }));
      setScans((prev) => [bundle.scan, ...prev.filter((s) => s.scanId !== bundle.scan.scanId)]);
      return { persisted: true };
    }

    if (bundle.persistedOnServer) {
      setPendingSaveBundle(null);
      setScans((prev) => [bundle.scan, ...prev.filter((s) => s.scanId !== bundle.scan.scanId)]);
      refreshHistory().catch(() => {});
      return { persisted: true };
    }

    // Persist via authenticated Firebase Web SDK (with timeout + REST fallback)
    try {
      await persistScanBundleClientSide(bundle);
      setPendingSaveBundle(null);
      setScans((prev) => [bundle.scan, ...prev.filter((s) => s.scanId !== bundle.scan.scanId)]);
      if (!connectionStatus.ok) {
        retryConnection().catch(() => {});
      }
      refreshHistory().catch(() => {});
      return { persisted: true };
    } catch (err) {
      const readable = formatFirestoreErrorMessage(
        err,
        'Scan completed, but saving to Firestore failed. You can retry saving without losing results.'
      );
      setPendingSaveBundle(bundle);
      setSaveError(readable);
      setScans((prev) => [bundle.scan, ...prev.filter((s) => s.scanId !== bundle.scan.scanId)]);
      return { persisted: false, error: readable };
    }
  };

  const retryPendingFirestoreSave = async (): Promise<SaveOutcome> => {
    if (!pendingSaveBundle || !user) {
      return { persisted: false, error: 'No pending scan results to save.' };
    }
    setSaveError(null);
    try {
      await persistScanBundleClientSide(pendingSaveBundle);
      setPendingSaveBundle(null);
      await retryConnection().catch(() => {});
      refreshHistory().catch(() => {});
      return { persisted: true };
    } catch (err) {
      const readable = formatFirestoreErrorMessage(
        err,
        'Retry failed while writing scan records to Firestore.'
      );
      setSaveError(readable);
      return { persisted: false, error: readable };
    }
  };

  const selectScanById = async (scanId: string) => {
    if (!user) {
      const guest = guestBundles[scanId];
      if (guest) {
        setActiveScan(guest.scan);
        setActiveFindings(guest.findings);
        setActiveAgents(guest.agentRuns);
        setActiveReport(guest.report);
      }
      return;
    }
    const found = scans.find((s) => s.scanId === scanId) || null;
    if (found) setActiveScan(found);
    const details = await fetchScanDetailsClient(user.uid, scanId);
    setActiveFindings(details.findings);
    setActiveAgents(details.agentRuns);
    setActiveReport(details.report);
  };

  const removeScan = async (scanId: string) => {
    if (!user) {
      setScans((prev) => prev.filter((s) => s.scanId !== scanId));
      if (activeScan?.scanId === scanId) {
        setActiveScan(null);
        setActiveFindings([]);
        setActiveAgents([]);
        setActiveReport(null);
      }
      return;
    }

    await deleteScanServerApi(scanId);
    await deleteScanClientSide(user.uid, scanId);
    setScans((prev) => prev.filter((s) => s.scanId !== scanId));
    if (activeScan?.scanId === scanId) {
      setActiveScan(null);
      setActiveFindings([]);
      setActiveAgents([]);
      setActiveReport(null);
    }
  };

  const clearAllHistory = async (): Promise<number> => {
    if (!user) return 0;
    const deleted = await deleteAllUserHistoryClient(user.uid);
    setScans([]);
    setProjects([]);
    setActiveScan(null);
    setActiveFindings([]);
    setActiveAgents([]);
    setActiveReport(null);
    return deleted;
  };

  const applyVerificationResults = async (
    scanId: string,
    updates: Array<{ findingId: string; status: VerificationStatus }>
  ) => {
    const map = new Map(updates.map((u) => [u.findingId, u.status]));
    setActiveFindings((prev) =>
      prev.map((f) => (map.has(f.findingId) ? { ...f, verificationStatus: map.get(f.findingId)! } : f))
    );
    if (user) {
      await updateFindingsVerificationClient(user.uid, scanId, updates);
    }
  };

  return (
    <ScanDataContext.Provider
      value={{
        scans,
        projects,
        activeScan,
        activeFindings,
        activeAgents,
        activeReport,
        pendingSaveBundle,
        saveError,
        loadingHistory,
        historyError,
        importedSampleIds,
        refreshHistory,
        refreshSampleStatus,
        handleCompletedScanBundle,
        retryPendingFirestoreSave,
        selectScanById,
        removeScan,
        clearAllHistory,
        applyVerificationResults,
        setImportedSampleIds,
      }}
    >
      {children}
    </ScanDataContext.Provider>
  );
}

export function useScanData() {
  const ctx = useContext(ScanDataContext);
  if (!ctx) throw new Error('useScanData must be used within ScanDataProvider');
  return ctx;
}
