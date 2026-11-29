import React from 'react';
import { ArrowRight, Play, ScanSearch, ShieldAlert } from 'lucide-react';
import { NavPage } from '../components/Sidebar';
import { SeverityChart } from '../components/SeverityChart';
import { useAuth } from '../context/AuthContext';
import { useScanData } from '../context/ScanDataContext';

interface DashboardPageProps {
  onNavigate: (page: NavPage) => void;
  onRunQuickDemo: () => void;
}

export function DashboardPage({ onNavigate, onRunQuickDemo }: DashboardPageProps) {
  const { user, isGuestDemo } = useAuth();
  const { scans, activeAgents, importedSampleIds, selectScanById, loadingHistory } = useScanData();

  const totalProjectsScanned = new Set(scans.map((s) => s.projectName)).size;
  const totalLiveScans = scans.filter((s) => s.sourceType === 'live').length;
  const totalDemoScans = scans.filter((s) => s.sourceType === 'demo').length;
  const totalFindings = scans.reduce((acc, s) => acc + s.totalFindings, 0);
  const criticalCount = scans.reduce((acc, s) => acc + s.criticalCount, 0);
  const highCount = scans.reduce((acc, s) => acc + s.highCount, 0);
  const mediumCount = scans.reduce((acc, s) => acc + s.mediumCount, 0);
  const lowCount = scans.reduce((acc, s) => acc + s.lowCount, 0);

  return (
    <div className="space-y-8 max-w-6xl">
      {/* Context Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-[#E2E8F0] dark:border-[#333B49]">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Security Overview
          </h2>
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">
            {user
              ? 'All statistics reflect your verified Firestore scan records. Educational sample records are tracked separately.'
              : isGuestDemo
              ? 'Guest Demo Mode: explore demo scans in this session. Sign in to upload private projects and save scan history.'
              : 'Sign in or start a demo scan to analyze code, secrets, and dependencies.'}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onRunQuickDemo}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#171B23] text-[#0F172A] dark:text-[#F8FAFC] hover:bg-[#F1F5F9] dark:hover:bg-[#202631] whitespace-nowrap"
          >
            <Play className="w-4 h-4 text-[#059669] dark:text-[#34D399]" />
            <span>Try Demo Scan</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('new-scan')}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A] hover:opacity-95 whitespace-nowrap"
          >
            <ScanSearch className="w-4 h-4" />
            <span>Start New Scan</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#171B23]">
          <div className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
            Projects Scanned
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
            {totalProjectsScanned}
          </div>
          <div className="mt-1 text-xs text-[#475569] dark:text-[#CBD5E1] font-mono tabular-nums">
            {totalLiveScans} LIVE SCAN · {totalDemoScans} DEMO SCAN
          </div>
        </div>

        <div className="p-5 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#171B23]">
          <div className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
            Total Findings
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
            {totalFindings}
          </div>
          <div className="mt-1 text-xs text-[#475569] dark:text-[#CBD5E1]">
            Across all recorded scans
          </div>
        </div>

        <div className="p-5 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#171B23]">
          <div className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
            Critical / High Findings
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#DC2626] dark:text-red-400">
            {criticalCount} / {highCount}
          </div>
          <div className="mt-1 text-xs text-[#475569] dark:text-[#CBD5E1]">
            Critical · High priority
          </div>
        </div>

        <div className="p-5 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#171B23]">
          <div className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
            Medium / Low Findings
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
            {mediumCount} / {lowCount}
          </div>
          <div className="mt-1 text-xs text-[#475569] dark:text-[#CBD5E1]">
            {importedSampleIds.size} / 100 EDUCATIONAL SAMPLE DATA
          </div>
        </div>
      </div>

      {/* Main Split: Chart + Agent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Severity Distribution
            </h3>
            <span className="text-xs text-[#475569] dark:text-[#CBD5E1] font-mono tabular-nums">
              {totalFindings} total
            </span>
          </div>
          <SeverityChart
            critical={criticalCount}
            high={highCount}
            medium={mediumCount}
            low={lowCount}
          />
        </section>

        <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Latest Agent Activity
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('agents')}
              className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline flex items-center gap-1"
            >
              <span>Inspect agents</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {activeAgents.length === 0 ? (
            <div className="py-8 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
              No active scan selected. Run a demo or upload a project ZIP to inspect the five security agents.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#333B49]">
              {activeAgents.map((agent) => (
                <div key={agent.agentId} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium text-[#0F172A] dark:text-[#F8FAFC] truncate">
                      {agent.name}
                    </div>
                    <div className="text-xs text-[#475569] dark:text-[#CBD5E1] truncate">
                      {agent.outputSummary || agent.responsibility}
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-xs font-mono tabular-nums">
                    <div
                      className={
                        agent.status === 'Completed'
                          ? 'text-[#059669] dark:text-[#34D399] font-medium'
                          : agent.status === 'Failed'
                          ? 'text-red-600 dark:text-red-400 font-medium'
                          : 'text-[#475569] dark:text-[#CBD5E1]'
                      }
                    >
                      {agent.status}
                    </div>
                    <div className="text-[#475569] dark:text-[#CBD5E1]">
                      {agent.findingsCount} items
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Scan History */}
      <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Recent Scan History
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline flex items-center gap-1"
          >
            <span>View all history</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {loadingHistory ? (
          <div className="py-8 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
            Loading scan records from Firestore...
          </div>
        ) : scans.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <ShieldAlert className="w-8 h-8 mx-auto text-[#475569] dark:text-[#CBD5E1]" />
            <div className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]">
              No scans recorded yet
            </div>
            <p className="text-xs text-[#475569] dark:text-[#CBD5E1] max-w-md mx-auto">
              Start by uploading a project ZIP archive or running one of the built-in demonstration scans. Educational sample records do not count as real scan findings.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#333B49] text-xs text-[#475569] dark:text-[#CBD5E1]">
                  <th className="py-2.5 pr-4 font-medium">Project</th>
                  <th className="py-2.5 pr-4 font-medium">Type</th>
                  <th className="py-2.5 pr-4 font-medium">Risk</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Findings</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 text-right font-medium">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#333B49]">
                {scans.slice(0, 6).map((scan) => (
                  <tr
                    key={scan.scanId}
                    onClick={() => {
                      selectScanById(scan.scanId);
                      onNavigate('findings');
                    }}
                    className="cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#202631] transition-colors"
                  >
                    <td className="py-3 pr-4 font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                      {scan.projectName}
                    </td>
                    <td className="py-3 pr-4 text-xs font-mono text-[#475569] dark:text-[#CBD5E1]">
                      {scan.sourceType === 'demo' ? 'DEMO SCAN' : 'LIVE SCAN'}
                    </td>
                    <td className="py-3 pr-4 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                      {scan.overallRisk}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                      {scan.totalFindings}
                    </td>
                    <td className="py-3 pr-4 text-xs text-[#475569] dark:text-[#CBD5E1] capitalize">
                      {scan.status}
                    </td>
                    <td className="py-3 text-right text-xs font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
                      {new Date(scan.timestamp).toLocaleString()}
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
