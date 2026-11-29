import React from 'react';

interface SeverityChartProps {
  critical: number;
  high: number;
  medium: number;
  low: number;
}

export function SeverityChart({ critical, high, medium, low }: SeverityChartProps) {
  const total = critical + high + medium + low;
  const rows = [
    { label: 'Critical', count: critical, color: '#DC2626' },
    { label: 'High', count: high, color: '#EA580C' },
    { label: 'Medium', count: medium, color: '#D97706' },
    { label: 'Low', count: low, color: '#2563EB' },
  ];

  const maxCount = Math.max(1, critical, high, medium, low);

  if (total === 0) {
    return (
      <div className="py-8 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
        No severity findings recorded yet. Run a live scan or demonstration scan to populate this chart.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {rows.map((row) => {
        const pct = Math.round((row.count / maxCount) * 100);
        const share = Math.round((row.count / total) * 100);
        return (
          <div key={row.label} className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">{row.label}</span>
              <span className="font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
                {row.count} ({share}%)
              </span>
            </div>
            <div className="h-2.5 w-full rounded-md bg-[#F1F5F9] dark:bg-[#202631] overflow-hidden">
              <div
                className="h-full rounded-md transition-all duration-300"
                style={{ width: `${pct}%`, backgroundColor: row.color }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
