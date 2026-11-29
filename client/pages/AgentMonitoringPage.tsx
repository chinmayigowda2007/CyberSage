import React from 'react';
import { Activity, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import { NavPage } from '../components/Sidebar';
import { useScanData } from '../context/ScanDataContext';

interface AgentMonitoringPageProps {
  onNavigate: (page: NavPage) => void;
}

export function AgentMonitoringPage({ onNavigate }: AgentMonitoringPageProps) {
  const { scans, activeScan, activeAgents, selectScanById } = useScanData();

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Multi-Agent Execution Monitor
          </h2>
          <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-1">
            Real execution records from the 5-agent orchestrator. Statuses and timestamps reflect actual backend completion.
          </p>
        </div>

        {scans.length > 0 && (
          <select
            aria-label="Select scan to monitor"
            value={activeScan?.scanId || ''}
            onChange={(e) => selectScanById(e.target.value)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] text-[#0F172A] dark:text-[#F8FAFC]"
          >
            {scans.map((s) => (
              <option key={s.scanId} value={s.scanId}>
                {s.projectName} ({s.sourceType === 'demo' ? 'DEMO' : 'LIVE'}) · {new Date(s.timestamp).toLocaleTimeString()}
              </option>
            ))}
          </select>
        )}
      </div>

      {!activeScan || activeAgents.length === 0 ? (
        <div className="p-10 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] text-center space-y-3">
          <Activity className="w-8 h-8 mx-auto text-[#475569] dark:text-[#CBD5E1]" />
          <div className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]">
            No agent execution records loaded
          </div>
          <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
            Run a live scan or demonstration scan to view real agent execution metrics.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('new-scan')}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A]"
          >
            Go to New Scan
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#171B23] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <span className="text-[#475569] dark:text-[#CBD5E1]">Active Scan: </span>
              <span className="font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                {activeScan.projectName}
              </span>
              <span className="mx-2 text-[#475569] dark:text-[#CBD5E1]">·</span>
              <span className="font-mono">{activeScan.sourceType === 'demo' ? 'DEMO SCAN' : 'LIVE SCAN'}</span>
            </div>
            <div className="font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
              Scan status: <strong className="text-[#0F172A] dark:text-[#F8FAFC] capitalize">{activeScan.status}</strong>
            </div>
          </div>

          <div className="space-y-3">
            {activeAgents.map((agent, idx) => (
              <div
                key={agent.agentId}
                className="p-5 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-mono text-[#475569] dark:text-[#CBD5E1]">
                      0{idx + 1}.
                    </span>
                    <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                      {agent.name}
                    </h3>
                  </div>

                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                    <span className="text-[#475569] dark:text-[#CBD5E1]">
                      Findings: <strong className="text-[#0F172A] dark:text-[#F8FAFC]">{agent.findingsCount}</strong>
                    </span>
                    <span
                      className={`flex items-center gap-1 font-semibold ${
                        agent.status === 'Completed'
                          ? 'text-[#059669] dark:text-[#34D399]'
                          : agent.status === 'Failed'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-[#2563EB] dark:text-[#60A5FA]'
                      }`}
                    >
                      {agent.status === 'Completed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : agent.status === 'Failed' ? (
                        <AlertCircle className="w-3.5 h-3.5" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      <span>{agent.status}</span>
                    </span>
                  </div>
                </div>

                {agent.responsibility && (
                  <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                    {agent.responsibility}
                  </p>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#E2E8F0] dark:border-[#333B49] text-xs">
                  <div>
                    <div className="text-[#475569] dark:text-[#CBD5E1] font-medium mb-0.5">Input Summary</div>
                    <div className="text-[#0F172A] dark:text-[#F8FAFC]">{agent.inputSummary || 'N/A'}</div>
                  </div>
                  <div>
                    <div className="text-[#475569] dark:text-[#CBD5E1] font-medium mb-0.5">Output Summary</div>
                    <div className="text-[#0F172A] dark:text-[#F8FAFC]">{agent.outputSummary || 'N/A'}</div>
                  </div>
                </div>

                {agent.errorDetails && (
                  <div className="p-2.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-200">
                    Error: {agent.errorDetails}
                  </div>
                )}

                <div className="flex flex-wrap gap-4 text-[11px] font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
                  <span>Started: {agent.startTimestamp ? new Date(agent.startTimestamp).toLocaleTimeString() : '—'}</span>
                  <span>Ended: {agent.endTimestamp ? new Date(agent.endTimestamp).toLocaleTimeString() : '—'}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
