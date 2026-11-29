import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, ExternalLink, LogOut, RefreshCw, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useScanData } from '../context/ScanDataContext';
import { ThemeMode, useTheme } from '../context/ThemeContext';
import {
  activeFirebaseProjectId,
  activeFirestoreDatabaseId,
  formatFirestoreErrorMessage,
  isUsingCustomEnvConfig,
} from '../services/firebaseClient';
import { updateUserProfileName } from '../services/firestoreService';

export function SettingsPage({ onRequestAuthModal }: { onRequestAuthModal: () => void }) {
  const { user, profile, isGuestDemo, logout, refreshProfile, connectionStatus, retryConnection } = useAuth();
  const { themeMode, setThemeMode } = useTheme();
  const { importedSampleIds, scans, clearAllHistory, refreshHistory, refreshSampleStatus } = useScanData();

  const [displayName, setDisplayName] = useState(profile?.displayName || user?.displayName || '');
  const [savingName, setSavingName] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [retryingConn, setRetryingConn] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingName(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await updateUserProfileName(user.uid, displayName, user.email || '');
      refreshProfile(displayName.trim());
      setStatusMsg('Profile display name updated in Firestore.');
    } catch (err) {
      setErrorMsg(formatFirestoreErrorMessage(err, 'Unable to update profile.'));
    } finally {
      setSavingName(false);
    }
  };

  const handleClearHistory = async () => {
    setClearing(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const removed = await clearAllHistory();
      setConfirmClear(false);
      setStatusMsg(`Deleted ${removed} personal scan records from Firestore.`);
    } catch (err) {
      setErrorMsg(formatFirestoreErrorMessage(err, 'Unable to delete scan history.'));
    } finally {
      setClearing(false);
    }
  };

  const handleRetryConnection = async () => {
    setRetryingConn(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const status = await retryConnection();
      if (status.ok) {
        setStatusMsg(`Connected to Cloud Firestore (${status.projectId} / ${status.databaseId}).`);
        await Promise.all([refreshHistory(), refreshSampleStatus()]);
      } else {
        setErrorMsg(status.error || 'Firestore connection is still unavailable.');
      }
    } finally {
      setRetryingConn(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      {statusMsg && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Theme Selection */}
      <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-4">
        <div>
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">Appearance</h3>
          <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-1">
            Choose Light (default), Dark, or follow your System appearance preference.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {(['light', 'dark', 'system'] as ThemeMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setThemeMode(mode)}
              className={`py-2.5 px-4 rounded-lg text-sm font-medium capitalize border transition-colors ${
                themeMode === mode
                  ? 'border-[#2563EB] dark:border-[#60A5FA] bg-[#2563EB]/10 dark:bg-[#60A5FA]/15 text-[#2563EB] dark:text-[#60A5FA]'
                  : 'border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#202631] text-[#0F172A] dark:text-[#F8FAFC]'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </section>

      {/* Firebase & Firestore Status */}
      <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Firebase & Firestore Status
          </h3>
          <button
            type="button"
            disabled={retryingConn}
            onClick={handleRetryConnection}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[#E2E8F0] dark:border-[#333B49] hover:bg-[#F1F5F9] dark:hover:bg-[#202631] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${retryingConn ? 'animate-spin' : ''}`} />
            <span>{retryingConn ? 'Checking...' : 'Test Connection'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <div className="text-[#475569] dark:text-[#CBD5E1] mb-1">Project ID</div>
            <div className="font-mono text-[#0F172A] dark:text-[#F8FAFC]">
              {connectionStatus.projectId || activeFirebaseProjectId || 'Not configured'}
            </div>
          </div>
          <div>
            <div className="text-[#475569] dark:text-[#CBD5E1] mb-1">Database ID</div>
            <div className="font-mono text-[#0F172A] dark:text-[#F8FAFC] truncate">
              {connectionStatus.databaseId || activeFirestoreDatabaseId}
            </div>
          </div>
          <div>
            <div className="text-[#475569] dark:text-[#CBD5E1] mb-1">Config Source</div>
            <div className="font-mono text-[#0F172A] dark:text-[#F8FAFC]">
              {isUsingCustomEnvConfig ? 'VITE_FIREBASE_* env' : 'firebase-applet-config.json'}
            </div>
          </div>
        </div>

        {connectionStatus.checked && !connectionStatus.ok && (
          <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 space-y-2">
            <div>{connectionStatus.error}</div>
            {connectionStatus.enableUrl && (
              <a
                href={connectionStatus.enableUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold underline"
              >
                <span>Open Google Cloud / Firebase Console</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
      </section>

      {/* User Profile & Account Settings */}
      <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-4">
        <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
          Profile & Account
        </h3>

        {user ? (
          <form onSubmit={handleSaveName} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <div className="text-[#475569] dark:text-[#CBD5E1] mb-1">Email</div>
                <div className="font-mono text-[#0F172A] dark:text-[#F8FAFC]">{user.email || '—'}</div>
              </div>
              <div>
                <div className="text-[#475569] dark:text-[#CBD5E1] mb-1">Firebase UID</div>
                <div className="font-mono text-[#0F172A] dark:text-[#F8FAFC] truncate">{user.uid}</div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Display Name
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="flex-1 px-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC]"
                />
                <button
                  type="submit"
                  disabled={savingName}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A]"
                >
                  {savingName ? 'Saving...' : 'Save Name'}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className="space-y-3 text-xs text-[#475569] dark:text-[#CBD5E1]">
            <p>
              {isGuestDemo
                ? 'Currently exploring in Guest Demo Mode. Sign in with Firebase Authentication to manage a personal profile and persistent history.'
                : 'You are not signed in.'}
            </p>
            <button
              type="button"
              onClick={onRequestAuthModal}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A]"
            >
              Sign In / Register
            </button>
          </div>
        )}
      </section>

      {/* Sample Dataset Status & Data Management */}
      <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-4">
        <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
          Dataset & History Management
        </h3>

        <div className="text-xs text-[#475569] dark:text-[#CBD5E1] font-mono tabular-nums space-y-1">
          <div>Educational Sample Records Imported: {user ? `${importedSampleIds.size} / 100` : 'Sign in required'}</div>
          <div>Saved Scan Records: {scans.length}</div>
        </div>

        {user && (
          <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#333B49] flex flex-wrap items-center justify-between gap-3">
            {confirmClear ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-red-600 dark:text-red-400 font-medium">
                  Delete all {scans.length} scans permanently?
                </span>
                <button
                  type="button"
                  disabled={clearing}
                  onClick={handleClearHistory}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 text-white"
                >
                  {clearing ? 'Deleting...' : 'Confirm Delete All'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-1.5 rounded-lg text-xs border border-[#E2E8F0] dark:border-[#333B49]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={scans.length === 0}
                onClick={() => setConfirmClear(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Personal Scan History</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => logout()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[#E2E8F0] dark:border-[#333B49] hover:bg-[#F1F5F9] dark:hover:bg-[#202631]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
