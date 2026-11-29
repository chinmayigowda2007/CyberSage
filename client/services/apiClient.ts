import {
  DemoType,
  SampleRecord,
  ScanBundle,
  VerificationResult,
} from '../../shared/types';
import { auth } from './firebaseClient';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth?.currentUser;
  if (!user) return {};
  const token = await Promise.race([
    user.getIdToken(),
    new Promise<string>((_, reject) =>
      setTimeout(() => reject(new Error('Authentication token retrieval timed out.')), 10000)
    ),
  ]);
  return { Authorization: `Bearer ${token}` };
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number,
  timeoutMessage: string
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new Error(timeoutMessage);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function safeReadJson<T = Record<string, unknown>>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return { error: `Unexpected server response (HTTP ${res.status}).` } as T;
  }
}

export async function fetchHealthStatus(): Promise<{
  status: string;
  firebaseTokenVerification: boolean;
  serverFirestoreAdmin: boolean;
  geminiConfigured: boolean;
}> {
  const res = await fetchWithTimeout('/api/health', {}, 10000, 'Health check timed out.');
  if (!res.ok) throw new Error('Unable to check server health.');
  return safeReadJson(res);
}

export async function uploadAndScanZip(
  file: File,
  projectName: string
): Promise<ScanBundle> {
  const headers = await getAuthHeaders();
  if (!headers.Authorization) {
    throw new Error('Please sign in to scan and persist your own project archives.');
  }

  const formData = new FormData();
  formData.append('archive', file);
  formData.append('projectName', projectName);

  const res = await fetchWithTimeout(
    '/api/scans',
    {
      method: 'POST',
      headers,
      body: formData,
    },
    45000,
    'Scan request timed out after 45 seconds. Please retry with a smaller or valid source archive.'
  );

  const data = await safeReadJson<ScanBundle & { error?: string }>(res);
  if (!res.ok) {
    throw new Error(data.error || `Security scan failed (HTTP ${res.status}).`);
  }
  return data as ScanBundle;
}

export async function runDemoScanApi(type: DemoType): Promise<ScanBundle> {
  const headers = await getAuthHeaders();
  const res = await fetchWithTimeout(
    `/api/demos/${encodeURIComponent(type)}/scan`,
    {
      method: 'POST',
      headers,
    },
    30000,
    'Demo scan request timed out after 30 seconds.'
  );
  const data = await safeReadJson<ScanBundle & { error?: string }>(res);
  if (!res.ok) {
    throw new Error(data.error || `Demo scan failed (HTTP ${res.status}).`);
  }
  return data as ScanBundle;
}

export async function verifyFixZipApi(
  scanId: string,
  file: File,
  initialFindings: unknown[]
): Promise<VerificationResult> {
  const headers = await getAuthHeaders();
  if (!headers.Authorization) {
    throw new Error('Authentication is required to verify fixes.');
  }

  const formData = new FormData();
  formData.append('archive', file);
  formData.append('findings', JSON.stringify(initialFindings));

  const res = await fetchWithTimeout(
    `/api/scans/${encodeURIComponent(scanId)}/verify`,
    {
      method: 'POST',
      headers,
      body: formData,
    },
    45000,
    'Fix verification timed out after 45 seconds.'
  );

  const data = await safeReadJson<VerificationResult & { error?: string }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'Fix verification failed.');
  }
  return data as VerificationResult;
}

export async function deleteScanServerApi(scanId: string): Promise<void> {
  const headers = await getAuthHeaders();
  if (!headers.Authorization) return;
  await fetchWithTimeout(
    `/api/scans/${encodeURIComponent(scanId)}`,
    {
      method: 'DELETE',
      headers,
    },
    12000,
    'Delete request timed out.'
  );
}

export async function fetchSamplesApi(): Promise<SampleRecord[]> {
  const res = await fetchWithTimeout('/api/samples', {}, 15000, 'Sample library request timed out.');
  const data = await safeReadJson<{ records?: SampleRecord[]; error?: string }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load sample library.');
  }
  return (data.records || []) as SampleRecord[];
}

export async function requestSampleImportApi(): Promise<{
  persistedOnServer: boolean;
  total: number;
  imported?: number;
  skippedDuplicates?: number;
  failed?: number;
  records?: SampleRecord[];
}> {
  const headers = await getAuthHeaders();
  if (!headers.Authorization) {
    throw new Error('Please sign in to import sample records into Firestore.');
  }
  const res = await fetchWithTimeout(
    '/api/samples/import',
    {
      method: 'POST',
      headers,
    },
    20000,
    'Sample import request timed out.'
  );
  const data = await safeReadJson<{
    persistedOnServer: boolean;
    total: number;
    imported?: number;
    skippedDuplicates?: number;
    failed?: number;
    records?: SampleRecord[];
    error?: string;
  }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'Sample import request failed.');
  }
  return data;
}

export async function requestAiExplanationApi(payload: {
  mode: 'finding' | 'executive_summary';
  consentConfirmed: boolean;
  finding?: Record<string, unknown>;
  scan?: Record<string, unknown>;
}): Promise<{ available: boolean; explanation?: string; reason?: string }> {
  const headers = await getAuthHeaders();
  const res = await fetchWithTimeout(
    '/api/ai/explain',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(payload),
    },
    25000,
    'AI explanation request timed out.'
  );
  const data = await safeReadJson<{ available: boolean; explanation?: string; reason?: string; error?: string }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'Failed to request AI explanation.');
  }
  return data;
}

export async function downloadReportApi(
  scan: unknown,
  findings: unknown[],
  agentRuns: unknown[],
  format: 'json' | 'html',
  scanId: string
): Promise<void> {
  const res = await fetchWithTimeout(
    '/api/reports/render',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scan, findings, agentRuns, format }),
    },
    20000,
    'Report generation timed out.'
  );

  if (!res.ok) {
    throw new Error('Failed to generate downloadable report.');
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cybersage-report-${scanId}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
