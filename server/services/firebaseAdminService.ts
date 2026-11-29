import fs from 'fs';
import path from 'path';
import { cert, getApp, getApps, initializeApp, App } from 'firebase-admin/app';
import { getAuth, DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, Firestore } from 'firebase-admin/firestore';
import { Request } from 'express';
import {
  AgentRunRecord,
  FindingRecord,
  ReportMetadataRecord,
  SampleRecord,
  ScanBundle,
  ScanRecord,
} from '../../shared/types.js';

interface AppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function readAppletConfig(): AppletConfig {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as AppletConfig;
      if (raw.projectId && raw.projectId !== 'remixed-project-id') {
        return raw;
      }
    }
  } catch {
    // Ignore read errors
  }
  return {};
}

let adminApp: App | null = null;
let hasServiceAccountCredentials = false;
let configuredProjectId: string | undefined;
let configuredDatabaseId: string | undefined;

export function initFirebaseAdmin(): void {
  if (adminApp) return;

  const appletCfg = readAppletConfig();
  configuredDatabaseId = process.env.FIREBASE_DATABASE_ID || appletCfg.firestoreDatabaseId;

  const saJsonRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (saJsonRaw && saJsonRaw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(saJsonRaw) as { project_id?: string };
      configuredProjectId = parsed.project_id || appletCfg.projectId;
      adminApp = getApps().length
        ? getApp()
        : initializeApp({
            credential: cert(parsed as Parameters<typeof cert>[0]),
            projectId: configuredProjectId,
          });
      hasServiceAccountCredentials = true;
      return;
    } catch (err) {
      console.error('Invalid FIREBASE_SERVICE_ACCOUNT_JSON format:', err instanceof Error ? err.message : 'parse error');
    }
  }

  configuredProjectId = process.env.VITE_FIREBASE_PROJECT_ID || appletCfg.projectId;
  if (configuredProjectId) {
    adminApp = getApps().length ? getApp() : initializeApp({ projectId: configuredProjectId });
  }
}

initFirebaseAdmin();

export function isFirebaseTokenVerificationReady(): boolean {
  return Boolean(adminApp && configuredProjectId);
}

export function canUseAdminFirestore(): boolean {
  return Boolean(adminApp && hasServiceAccountCredentials);
}

export function getAdminFirestore(): Firestore | null {
  if (!canUseAdminFirestore() || !adminApp) return null;
  if (configuredDatabaseId && configuredDatabaseId !== '(default)') {
    return getFirestore(adminApp, configuredDatabaseId);
  }
  return getFirestore(adminApp);
}

export async function verifyBearerToken(req: Request): Promise<DecodedIdToken | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token || !adminApp) {
    return null;
  }
  try {
    return await getAuth(adminApp).verifyIdToken(token);
  } catch {
    return null;
  }
}

// Persist scan bundle via Admin SDK when FIREBASE_SERVICE_ACCOUNT_JSON is configured
export async function persistScanBundleServerSide(bundle: ScanBundle): Promise<boolean> {
  const db = getAdminFirestore();
  if (!db) return false;

  const uid = bundle.scan.uid;
  const scanRef = db.collection('users').doc(uid).collection('scans').doc(bundle.scan.scanId);

  // Batch writes in safe chunks <= 250 operations
  const ops: Array<{ ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown> }> = [];
  ops.push({ ref: scanRef, data: { ...bundle.scan } });

  for (const agent of bundle.agentRuns) {
    ops.push({
      ref: scanRef.collection('agentRuns').doc(agent.agentId),
      data: { ...agent },
    });
  }

  for (const finding of bundle.findings) {
    ops.push({
      ref: scanRef.collection('findings').doc(finding.findingId),
      data: { ...finding },
    });
  }

  ops.push({
    ref: db.collection('users').doc(uid).collection('reports').doc(bundle.report.reportId),
    data: { ...bundle.report },
  });

  const projectSlug = bundle.scan.projectName
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'project';
  const projRef = db.collection('users').doc(uid).collection('projects').doc(projectSlug);
  const existingProj = await projRef.get();
  const prevCount = existingProj.exists ? Number(existingProj.data()?.scanCount || 0) : 0;

  ops.push({
    ref: projRef,
    data: {
      projectId: projectSlug,
      uid,
      name: bundle.scan.projectName,
      lastScanId: bundle.scan.scanId,
      lastScannedAt: bundle.scan.timestamp,
      scanCount: prevCount + 1,
      lastRiskLevel: bundle.scan.overallRisk,
    },
  });

  for (let i = 0; i < ops.length; i += 250) {
    const chunk = ops.slice(i, i + 250);
    const batch = db.batch();
    for (const item of chunk) {
      batch.set(item.ref, item.data, { merge: true });
    }
    await batch.commit();
  }

  return true;
}

export async function getUserScansServerSide(uid: string): Promise<ScanRecord[] | null> {
  const db = getAdminFirestore();
  if (!db) return null;
  const snap = await db
    .collection('users')
    .doc(uid)
    .collection('scans')
    .orderBy('timestamp', 'desc')
    .limit(100)
    .get();
  return snap.docs.map((d) => d.data() as ScanRecord);
}

export async function getScanDetailServerSide(
  uid: string,
  scanId: string
): Promise<{
  scan: ScanRecord;
  findings: FindingRecord[];
  agentRuns: AgentRunRecord[];
  report: ReportMetadataRecord | null;
} | null> {
  const db = getAdminFirestore();
  if (!db) return null;

  const scanRef = db.collection('users').doc(uid).collection('scans').doc(scanId);
  const scanSnap = await scanRef.get();
  if (!scanSnap.exists) return null;
  const scan = scanSnap.data() as ScanRecord;
  if (scan.uid !== uid) return null;

  const [findingsSnap, agentsSnap, reportSnap] = await Promise.all([
    scanRef.collection('findings').get(),
    scanRef.collection('agentRuns').get(),
    db.collection('users').doc(uid).collection('reports').doc(`rep-${scanId}`).get(),
  ]);

  return {
    scan,
    findings: findingsSnap.docs.map((d) => d.data() as FindingRecord),
    agentRuns: agentsSnap.docs.map((d) => d.data() as AgentRunRecord),
    report: reportSnap.exists ? (reportSnap.data() as ReportMetadataRecord) : null,
  };
}

export async function deleteScanServerSide(uid: string, scanId: string): Promise<boolean> {
  const db = getAdminFirestore();
  if (!db) return false;

  const scanRef = db.collection('users').doc(uid).collection('scans').doc(scanId);
  const scanSnap = await scanRef.get();
  if (!scanSnap.exists) return false;
  if ((scanSnap.data() as ScanRecord).uid !== uid) return false;

  const [findingsSnap, agentsSnap] = await Promise.all([
    scanRef.collection('findings').get(),
    scanRef.collection('agentRuns').get(),
  ]);

  const refs: FirebaseFirestore.DocumentReference[] = [
    ...findingsSnap.docs.map((d) => d.ref),
    ...agentsSnap.docs.map((d) => d.ref),
    db.collection('users').doc(uid).collection('reports').doc(`rep-${scanId}`),
    scanRef,
  ];

  for (let i = 0; i < refs.length; i += 250) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + 250)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
  return true;
}

export async function updateFindingVerificationServerSide(
  uid: string,
  scanId: string,
  updates: Array<{ findingId: string; status: string }>
): Promise<boolean> {
  const db = getAdminFirestore();
  if (!db) return false;
  const scanRef = db.collection('users').doc(uid).collection('scans').doc(scanId);

  for (let i = 0; i < updates.length; i += 250) {
    const batch = db.batch();
    for (const u of updates.slice(i, i + 250)) {
      batch.update(scanRef.collection('findings').doc(u.findingId), {
        verificationStatus: u.status,
      });
    }
    await batch.commit();
  }
  return true;
}

export async function importSamplesServerSide(
  uid: string,
  samples: SampleRecord[]
): Promise<{ imported: number; skippedDuplicates: number; failed: number } | null> {
  const db = getAdminFirestore();
  if (!db) return null;

  const colRef = db.collection('users').doc(uid).collection('sampleLibrary');
  const existingSnap = await colRef.select().get();
  const existingIds = new Set(existingSnap.docs.map((d) => d.id));

  const toWrite = samples.filter((s) => !existingIds.has(s.recordId));
  const skippedDuplicates = samples.length - toWrite.length;
  let imported = 0;
  let failed = 0;
  const now = new Date().toISOString();

  for (let i = 0; i < toWrite.length; i += 200) {
    const chunk = toWrite.slice(i, i + 200);
    try {
      const batch = db.batch();
      for (const item of chunk) {
        batch.set(colRef.doc(item.recordId), {
          recordId: item.recordId,
          uid,
          category: item.category,
          title: item.title,
          description: item.description,
          example: item.example,
          learningExplanation: item.learningExplanation,
          recommendedSolution: item.recommendedSolution,
          isSynthetic: true,
          importedAt: now,
        });
      }
      await batch.commit();
      imported += chunk.length;
    } catch {
      failed += chunk.length;
    }
  }

  return { imported, skippedDuplicates, failed };
}
