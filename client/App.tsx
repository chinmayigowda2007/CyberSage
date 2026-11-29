import React, { useState } from 'react';
import { AlertTriangle, ExternalLink, RefreshCw, X } from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NavPage, Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ScanDataProvider, useScanData } from './context/ScanDataContext';
import { ThemeProvider } from './context/ThemeContext';
import { AboutPage } from './pages/AboutPage';
import { AgentMonitoringPage } from './pages/AgentMonitoringPage';
import { DashboardPage } from './pages/DashboardPage';
import { FindingsPage } from './pages/FindingsPage';
import { NewScanPage } from './pages/NewScanPage';
import { ProjectsHistoryPage } from './pages/ProjectsHistoryPage';
import { ReportsPage } from './pages/ReportsPage';
import { SampleLibraryPage } from './pages/SampleLibraryPage';
import { SettingsPage } from './pages/SettingsPage';
import { runDemoScanApi } from './services/apiClient';

function CyberSageShell() {
  const { user, authReady, isGuestDemo, connectionStatus, retryConnection } = useAuth();
  const { handleCompletedScanBundle, refreshHistory, refreshSampleStatus } = useScanData();
  const [currentPage, setCurrentPage] = useState<NavPage>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [quickDemoBusy, setQuickDemoBusy] = useState(false);
  const [quickDemoError, setQuickDemoError] = useState<string | null>(null);
  const [retryingConn, setRetryingConn] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FFFFFF] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC] text-sm">
        Initializing CyberSage...
      </div>
    );
  }

  if (!user && !isGuestDemo) {
    return <AuthGate />;
  }

  const handleQuickDemo = async () => {
    setQuickDemoBusy(true);
    setQuickDemoError(null);
    try {
      const bundle = await runDemoScanApi('vulnerable-demo');
      await handleCompletedScanBundle(bundle);
      setCurrentPage('findings');
    } catch (err) {
      setQuickDemoError(err instanceof Error ? err.message : 'Unable to run demonstration scan.');
    } finally {
      setQuickDemoBusy(false);
    }
  };

  const handleRetryConnection = async () => {
    setRetryingConn(true);
    try {
      const status = await retryConnection();
      if (status.ok) {
        setBannerDismissed(false);
        await Promise.all([refreshHistory(), refreshSampleStatus()]);
      }
    } finally {
      setRetryingConn(false);
    }
  };

  const showFirestoreBanner =
    Boolean(user) && connectionStatus.checked && !connectionStatus.ok && !bannerDismissed;

  return (
    <div className="min-h-screen flex bg-[#FFFFFF] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC]">
      <Sidebar
        currentPage={currentPage}
        onNavigate={setCurrentPage}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          currentPage={currentPage}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onRequestAuthModal={() => setAuthModalOpen(true)}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto bg-[#F8FAFC] dark:bg-[#111318]">
          {showFirestoreBanner && (
            <div className="mb-5 p-4 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-950 dark:text-amber-100 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold">
                      Cloud Firestore Setup Needed ({connectionStatus.projectId || 'Firebase Project'})
                    </div>
                    <p className="leading-relaxed text-amber-900 dark:text-amber-200">
                      {connectionStatus.error}
                    </p>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300">
                      You can still upload ZIPs and run scans in memory right now; enable Firestore API, create the database, and deploy <code className="font-mono">firestore.rules</code> to persist history.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBannerDismissed(true)}
                  aria-label="Dismiss Firestore notice"
                  className="p-1 rounded hover:bg-amber-200/50 dark:hover:bg-amber-900/50"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-6">
                {connectionStatus.enableUrl && (
                  <a
                    href={connectionStatus.enableUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold bg-amber-600 text-white hover:bg-amber-700"
                  >
                    <span>
                      {connectionStatus.reason === 'api-disabled'
                        ? 'Enable Firestore API'
                        : 'Open Firebase Console'}
                    </span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                <button
                  type="button"
                  disabled={retryingConn}
                  onClick={handleRetryConnection}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium border border-amber-600/40 bg-white/70 dark:bg-[#171B23] text-amber-950 dark:text-amber-100 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${retryingConn ? 'animate-spin' : ''}`} />
                  <span>{retryingConn ? 'Checking...' : 'Retry Connection'}</span>
                </button>
              </div>
            </div>
          )}

          {quickDemoBusy && (
            <div className="mb-4 p-3 rounded-lg border border-[#2563EB]/30 bg-[#2563EB]/5 dark:bg-[#60A5FA]/10 text-xs text-[#0F172A] dark:text-[#F8FAFC]">
              Running 5-agent demonstration scan on vulnerable-demo.zip...
            </div>
          )}
          {quickDemoError && (
            <div className="mb-4 p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
              {quickDemoError}
            </div>
          )}

          {currentPage === 'dashboard' && (
            <DashboardPage onNavigate={setCurrentPage} onRunQuickDemo={handleQuickDemo} />
          )}
          {currentPage === 'new-scan' && (
            <NewScanPage
              onNavigate={setCurrentPage}
              onRequestAuthModal={() => setAuthModalOpen(true)}
            />
          )}
          {currentPage === 'history' && <ProjectsHistoryPage onNavigate={setCurrentPage} />}
          {currentPage === 'agents' && <AgentMonitoringPage onNavigate={setCurrentPage} />}
          {currentPage === 'findings' && <FindingsPage onNavigate={setCurrentPage} />}
          {currentPage === 'reports' && <ReportsPage onNavigate={setCurrentPage} />}
          {currentPage === 'samples' && (
            <SampleLibraryPage onRequestAuthModal={() => setAuthModalOpen(true)} />
          )}
          {currentPage === 'about' && <AboutPage />}
          {currentPage === 'settings' && (
            <SettingsPage onRequestAuthModal={() => setAuthModalOpen(true)} />
          )}
        </main>
      </div>

      {authModalOpen && <AuthGate isModal onClose={() => setAuthModalOpen(false)} />}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <ScanDataProvider>
            <CyberSageShell />
          </ScanDataProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
