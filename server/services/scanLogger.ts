export type ScanStageEvent = 'start' | 'complete' | 'fail' | 'skip';

export interface ScanLogEntry {
  scanId: string;
  uid?: string;
  stage: string;
  event: ScanStageEvent;
  durationMs?: number;
  detail?: string;
  meta?: Record<string, string | number | boolean | undefined>;
}

const SENSITIVE_LOG_RE =
  /(Bearer\s+[A-Za-z0-9\-._~+/]+=*|AIza[0-9A-Za-z_-]{10,}|sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{10,}|-----BEGIN[^-]+-----|password\s*[:=]\s*[^\s,;]+)/gi;

export function sanitizeLogDetail(text: string): string {
  return text.replace(SENSITIVE_LOG_RE, '********REDACTED').slice(0, 300);
}

export function logScanStage(entry: ScanLogEntry): void {
  const parts: string[] = [
    `[CyberSage][Scan:${entry.scanId}]`,
    `stage=${entry.stage}`,
    `event=${entry.event}`,
  ];

  if (entry.uid) {
    parts.push(`uid=${entry.uid}`);
  }
  if (typeof entry.durationMs === 'number') {
    parts.push(`durationMs=${entry.durationMs}`);
  }
  if (entry.meta) {
    for (const [k, v] of Object.entries(entry.meta)) {
      if (v !== undefined) {
        parts.push(`${k}=${String(v)}`);
      }
    }
  }
  if (entry.detail) {
    parts.push(`detail="${sanitizeLogDetail(entry.detail)}"`);
  }

  const line = parts.join(' ');
  if (entry.event === 'fail') {
    console.error(line);
  } else {
    console.log(line);
  }
}
