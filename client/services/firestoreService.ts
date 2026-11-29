import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  collection as liteCollection,
  deleteDoc as liteDeleteDoc,
  doc as liteDoc,
  getDoc as liteGetDoc,
  getDocs as liteGetDocs,
  query as liteQuery,
  setDoc as liteSetDoc,
  updateDoc as liteUpdateDoc,
  where as liteWhere,
  writeBatch as liteWriteBatch,
} from 'firebase/firestore/lite';
import {
  AgentRunRecord,
  FindingRecord,
  ProjectRecord,
  ReportMetadataRecord,
  SampleRecord,
  ScanBundle,
  ScanRecord,
  UserProfileRecord,
  VerificationStatus,
} from '../../shared/types';
import {
  db,
  firebaseConfigured,
  handleFirestoreError,
  liteDb,
  OperationType,
} from './firebaseClient';

const FIRESTORE_OP_TIMEOUT_MS = 12000;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s because Firestore did not respond.`)),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isOfflineOrTimeoutError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const code = ((err as { code?: string })?.code || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('client is offline') ||
    msg.includes('timed out') ||
    msg.includes('unavailable') ||
    msg.includes('failed to get document')
  );
}

async function runWithRestFallback<T>(
  label: string,
  primaryFn: () => Promise<T>,
  liteFn: () => Promise<T>
): Promise<T> {
  if (db) {
    try {
      return await withTimeout(primaryFn(), FIRESTORE_OP_TIMEOUT_MS, label);
    } catch (err) {
      if (!liteDb || !isOfflineOrTimeoutError(err)) {
        throw err;
      }
      console.warn(`[CyberSage] Primary Firestore unavailable for "${label}", switching to stateless REST fallback.`);
    }
  }
  if (liteDb) {
    return await withTimeout(liteFn(), FIRESTORE_OP_TIMEOUT_MS, `${label} (REST)`);
  }
  throw new Error('Firestore is not configured.');
}

function clampString(val: string | undefined, maxLen: number): string | undefined {
  if (val === undefined) return undefined;
  return val.length > maxLen ? val.slice(0, maxLen) : val;
}

function sanitizeScanForRules(scan: ScanRecord): Record<string, unknown> {
  return stripUndefined({
    scanId: scan.scanId.slice(0, 128),
    uid: scan.uid.slice(0, 128),
    projectName: (scan.projectName || 'Uploaded Project').slice(0, 200),
    timestamp: scan.timestamp.slice(0, 64),
    sourceType: scan.sourceType,
    status: scan.status,
    totalFindings: Math.max(0, Math.min(50000, Math.trunc(scan.totalFindings))),
    criticalCount: Math.max(0, Math.min(50000, Math.trunc(scan.criticalCount))),
    highCount: Math.max(0, Math.min(50000, Math.trunc(scan.highCount))),
    mediumCount: Math.max(0, Math.min(50000, Math.trunc(scan.mediumCount))),
    lowCount: Math.max(0, Math.min(50000, Math.trunc(scan.lowCount))),
    overallRisk: scan.overallRisk,
    fileCount: scan.fileCount !== undefined ? Math.max(0, Math.min(5000, Math.trunc(scan.fileCount))) : undefined,
    demoType: clampString(scan.demoType, 64),
    summary: clampString(scan.summary, 4000),
  });
}

function sanitizeAgentForRules(agent: AgentRunRecord): Record<string, unknown> {
  return stripUndefined({
    agentId: agent.agentId.slice(0, 128),
    scanId: agent.scanId.slice(0, 128),
    uid: agent.uid.slice(0, 128),
    name: agent.name.slice(0, 120),
    responsibility: clampString(agent.responsibility, 500),
    status: agent.status,
    startTimestamp: clampString(agent.startTimestamp, 64),
    endTimestamp: clampString(agent.endTimestamp, 64),
    findingsCount: Math.max(0, Math.min(50000, Math.trunc(agent.findingsCount))),
    inputSummary: clampString(agent.inputSummary, 1000),
    outputSummary: clampString(agent.outputSummary, 1000),
    errorDetails: clampString(agent.errorDetails, 1000),
  });
}

function sanitizeFindingForRules(f: FindingRecord): Record<string, unknown> {
  return stripUndefined({
    findingId: f.findingId.slice(0, 128),
    scanId: f.scanId.slice(0, 128),
    uid: f.uid.slice(0, 128),
    ruleId: f.ruleId.slice(0, 80),
    name: (f.name || f.ruleId).slice(0, 200),
    severity: f.severity,
    category: f.category,
    filePath: (f.filePath || 'unknown').slice(0, 500),
    lineNumber: Math.max(0, Math.min(1000000, Math.trunc(f.lineNumber))),
    explanation: (f.explanation || '').slice(0, 3000),
    impact: (f.impact || '').slice(0, 2000),
    confidence: f.confidence,
    remediation: (f.remediation || '').slice(0, 3000),
    saferExample: clampString(f.saferExample, 3000),
    whyFixWorks: clampString(f.whyFixWorks, 2000),
    verificationStatus: f.verificationStatus,
    evidence: clampString(f.evidence, 1000),
    advisoryRef: clampString(f.advisoryRef, 200),
    packageName: clampString(f.packageName, 200),
    packageVersion: clampString(f.packageVersion, 100),
    dependencyStatus: clampString(f.dependencyStatus, 64),
  });
}

function sanitizeReportForRules(report: ReportMetadataRecord): Record<string, unknown> {
  return stripUndefined({
    reportId: report.reportId.slice(0, 128),
    scanId: report.scanId.slice(0, 128),
    uid: report.uid.slice(0, 128),
    projectName: clampString(report.projectName, 200),
    sourceType: report.sourceType,
    generatedTimestamp: report.generatedTimestamp.slice(0, 64),
    reportFormat: report.reportFormat.slice(0, 32),
    overallRisk: report.overallRisk,
    summary: (report.summary || '').slice(0, 4000),
  });
}

export async function ensureUserProfile(
  uid: string,
  displayName: string,
  email: string
): Promise<UserProfileRecord | null> {
  if (!firebaseConfigured || (!db && !liteDb)) return null;
  const path = `users/${uid}/profile/main`;
  const profile: UserProfileRecord = {
    uid,
    displayName: (displayName || 'CyberSage User').slice(0, 120),
    email: (email || '').slice(0, 254),
    createdAt: new Date().toISOString(),
  };

  try {
    return await runWithRestFallback(
      'Load/create user profile',
      async () => {
        const ref = doc(db, 'users', uid, 'profile', 'main');
        const snap = await getDoc(ref);
        if (snap.exists()) return snap.data() as UserProfileRecord;
        await setDoc(ref, profile);
        return profile;
      },
      async () => {
        const ref = liteDoc(liteDb, 'users', uid, 'profile', 'main');
        const snap = await liteGetDoc(ref);
        if (snap.exists()) return snap.data() as UserProfileRecord;
        await liteSetDoc(ref, profile);
        return profile;
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserProfileName(
  uid: string,
  displayName: string,
  email: string
): Promise<void> {
  if (!firebaseConfigured || (!db && !liteDb)) return;
  const path = `users/${uid}/profile/main`;
  const cleanName = displayName.trim().slice(0, 120) || 'CyberSage User';
  const cleanEmail = email.slice(0, 254);
  const payload = {
    displayName: cleanName,
    email: cleanEmail,
  };
  try {
    await runWithRestFallback(
      'Update user profile',
      async () => {
        const ref = doc(db, 'users', uid, 'profile', 'main');
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          await setDoc(ref, {
            uid,
            displayName: cleanName,
            email: cleanEmail,
            createdAt: new Date().toISOString(),
          });
        } else {
          await updateDoc(ref, payload);
        }
      },
      async () => {
        const ref = liteDoc(liteDb, 'users', uid, 'profile', 'main');
        const snap = await liteGetDoc(ref);
        if (!snap.exists()) {
          await liteSetDoc(ref, {
            uid,
            displayName: cleanName,
            email: cleanEmail,
            createdAt: new Date().toISOString(),
          });
        } else {
          await liteUpdateDoc(ref, payload);
        }
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function persistScanBundleClientSide(bundle: ScanBundle): Promise<void> {
  if (!firebaseConfigured || (!db && !liteDb)) {
    throw new Error('Firestore is not configured.');
  }
  const uid = bundle.scan.uid;
  const scanId = bundle.scan.scanId;

  const projectSlug =
    bundle.scan.projectName
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'project';

  const scanPayload = sanitizeScanForRules(bundle.scan);
  const reportPayload = sanitizeReportForRules(bundle.report);
  const agentPayloads = bundle.agentRuns.map((a) => ({
    agentId: a.agentId,
    data: sanitizeAgentForRules(a),
  }));
  const findingPayloads = bundle.findings.map((f) => ({
    findingId: f.findingId,
    data: sanitizeFindingForRules(f),
  }));

  const buildProjectPayload = (prevCount: number): ProjectRecord => ({
    projectId: projectSlug,
    uid,
    name: bundle.scan.projectName.slice(0, 200),
    lastScanId: scanId,
    lastScannedAt: bundle.scan.timestamp,
    scanCount: prevCount + 1,
    lastRiskLevel: bundle.scan.overallRisk,
  });

  const commitPrimary = async () => {
    const scanRef = doc(db, 'users', uid, 'scans', scanId);
    const reportRef = doc(db, 'users', uid, 'reports', bundle.report.reportId);
    const projectRef = doc(db, 'users', uid, 'projects', projectSlug);

    let prevCount = 0;
    try {
      const existingProj = await withTimeout(getDoc(projectRef), 5000, 'Read project summary');
      if (existingProj.exists()) {
        prevCount = Number(existingProj.data()?.scanCount || 0);
      }
    } catch {
      // Ignore read failure; treat as new project
    }

    const firstBatch = writeBatch(db);
    firstBatch.set(scanRef, scanPayload);
    for (const agent of agentPayloads) {
      firstBatch.set(doc(db, 'users', uid, 'scans', scanId, 'agentRuns', agent.agentId), agent.data);
    }
    firstBatch.set(reportRef, reportPayload);
    firstBatch.set(projectRef, stripUndefined(buildProjectPayload(prevCount)));

    for (const finding of findingPayloads.slice(0, 150)) {
      firstBatch.set(doc(db, 'users', uid, 'scans', scanId, 'findings', finding.findingId), finding.data);
    }

    await withTimeout(firstBatch.commit(), FIRESTORE_OP_TIMEOUT_MS, 'Save scan batch');

    for (let i = 150; i < findingPayloads.length; i += 200) {
      const chunk = findingPayloads.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const finding of chunk) {
        batch.set(doc(db, 'users', uid, 'scans', scanId, 'findings', finding.findingId), finding.data);
      }
      await withTimeout(batch.commit(), FIRESTORE_OP_TIMEOUT_MS, 'Save additional findings');
    }
  };

  const commitLite = async () => {
    const scanRef = liteDoc(liteDb, 'users', uid, 'scans', scanId);
    const reportRef = liteDoc(liteDb, 'users', uid, 'reports', bundle.report.reportId);
    const projectRef = liteDoc(liteDb, 'users', uid, 'projects', projectSlug);

    let prevCount = 0;
    try {
      const existingProj = await withTimeout(liteGetDoc(projectRef), 5000, 'Read project summary (REST)');
      if (existingProj.exists()) {
        prevCount = Number(existingProj.data()?.scanCount || 0);
      }
    } catch {
      // Ignore read failure; treat as new project
    }

    const firstBatch = liteWriteBatch(liteDb);
    firstBatch.set(scanRef, scanPayload);
    for (const agent of agentPayloads) {
      firstBatch.set(liteDoc(liteDb, 'users', uid, 'scans', scanId, 'agentRuns', agent.agentId), agent.data);
    }
    firstBatch.set(reportRef, reportPayload);
    firstBatch.set(projectRef, stripUndefined(buildProjectPayload(prevCount)));

    for (const finding of findingPayloads.slice(0, 150)) {
      firstBatch.set(liteDoc(liteDb, 'users', uid, 'scans', scanId, 'findings', finding.findingId), finding.data);
    }

    await withTimeout(firstBatch.commit(), FIRESTORE_OP_TIMEOUT_MS, 'Save scan batch (REST)');

    for (let i = 150; i < findingPayloads.length; i += 200) {
      const chunk = findingPayloads.slice(i, i + 200);
      const batch = liteWriteBatch(liteDb);
      for (const finding of chunk) {
        batch.set(liteDoc(liteDb, 'users', uid, 'scans', scanId, 'findings', finding.findingId), finding.data);
      }
      await withTimeout(batch.commit(), FIRESTORE_OP_TIMEOUT_MS, 'Save additional findings (REST)');
    }
  };

  try {
    await runWithRestFallback(`Save scan ${scanId}`, commitPrimary, commitLite);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/scans/${scanId}`);
  }
}

export async function fetchUserScans(uid: string): Promise<ScanRecord[]> {
  if (!firebaseConfigured || (!db && !liteDb)) return [];
  const path = `users/${uid}/scans`;
  const sortDesc = (items: ScanRecord[]) =>
    items.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
  try {
    return await runWithRestFallback(
      'List user scans',
      async () => {
        const q = query(collection(db, 'users', uid, 'scans'), where('uid', '==', uid));
        const snap = await getDocs(q);
        return sortDesc(snap.docs.map((d) => d.data() as ScanRecord));
      },
      async () => {
        const q = liteQuery(liteCollection(liteDb, 'users', uid, 'scans'), liteWhere('uid', '==', uid));
        const snap = await liteGetDocs(q);
        return sortDesc(snap.docs.map((d) => d.data() as ScanRecord));
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchUserProjects(uid: string): Promise<ProjectRecord[]> {
  if (!firebaseConfigured || (!db && !liteDb)) return [];
  const path = `users/${uid}/projects`;
  try {
    return await runWithRestFallback(
      'List user projects',
      async () => {
        const q = query(collection(db, 'users', uid, 'projects'), where('uid', '==', uid));
        const snap = await getDocs(q);
        return snap.docs.map((d) => d.data() as ProjectRecord);
      },
      async () => {
        const q = liteQuery(liteCollection(liteDb, 'users', uid, 'projects'), liteWhere('uid', '==', uid));
        const snap = await liteGetDocs(q);
        return snap.docs.map((d) => d.data() as ProjectRecord);
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchScanDetailsClient(
  uid: string,
  scanId: string
): Promise<{
  findings: FindingRecord[];
  agentRuns: AgentRunRecord[];
  report: ReportMetadataRecord | null;
}> {
  if (!firebaseConfigured || (!db && !liteDb)) {
    return { findings: [], agentRuns: [], report: null };
  }
  const basePath = `users/${uid}/scans/${scanId}`;
  try {
    return await runWithRestFallback(
      `Load scan ${scanId}`,
      async () => {
        const [findingsSnap, agentsSnap, reportSnap] = await Promise.all([
          getDocs(query(collection(db, 'users', uid, 'scans', scanId, 'findings'), where('uid', '==', uid))),
          getDocs(query(collection(db, 'users', uid, 'scans', scanId, 'agentRuns'), where('uid', '==', uid))),
          getDoc(doc(db, 'users', uid, 'reports', `rep-${scanId}`)),
        ]);
        return {
          findings: findingsSnap.docs.map((d) => d.data() as FindingRecord),
          agentRuns: agentsSnap.docs.map((d) => d.data() as AgentRunRecord),
          report: reportSnap.exists() ? (reportSnap.data() as ReportMetadataRecord) : null,
        };
      },
      async () => {
        const [findingsSnap, agentsSnap, reportSnap] = await Promise.all([
          liteGetDocs(liteQuery(liteCollection(liteDb, 'users', uid, 'scans', scanId, 'findings'), liteWhere('uid', '==', uid))),
          liteGetDocs(liteQuery(liteCollection(liteDb, 'users', uid, 'scans', scanId, 'agentRuns'), liteWhere('uid', '==', uid))),
          liteGetDoc(liteDoc(liteDb, 'users', uid, 'reports', `rep-${scanId}`)),
        ]);
        return {
          findings: findingsSnap.docs.map((d) => d.data() as FindingRecord),
          agentRuns: agentsSnap.docs.map((d) => d.data() as AgentRunRecord),
          report: reportSnap.exists() ? (reportSnap.data() as ReportMetadataRecord) : null,
        };
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, basePath);
  }
}

export async function updateFindingsVerificationClient(
  uid: string,
  scanId: string,
  updates: Array<{ findingId: string; status: VerificationStatus }>
): Promise<void> {
  if (!firebaseConfigured || (!db && !liteDb) || updates.length === 0) return;
  try {
    await runWithRestFallback(
      'Update verification status',
      async () => {
        for (let i = 0; i < updates.length; i += 200) {
          const batch = writeBatch(db);
          for (const item of updates.slice(i, i + 200)) {
            batch.update(doc(db, 'users', uid, 'scans', scanId, 'findings', item.findingId), {
              verificationStatus: item.status,
            });
          }
          await batch.commit();
        }
      },
      async () => {
        for (let i = 0; i < updates.length; i += 200) {
          const batch = liteWriteBatch(liteDb);
          for (const item of updates.slice(i, i + 200)) {
            batch.update(liteDoc(liteDb, 'users', uid, 'scans', scanId, 'findings', item.findingId), {
              verificationStatus: item.status,
            });
          }
          await batch.commit();
        }
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/scans/${scanId}/findings`);
  }
}

export async function deleteScanClientSide(uid: string, scanId: string): Promise<void> {
  if (!firebaseConfigured || (!db && !liteDb)) return;
  const path = `users/${uid}/scans/${scanId}`;
  try {
    await runWithRestFallback(
      `Delete scan ${scanId}`,
      async () => {
        const [findingsSnap, agentsSnap] = await Promise.all([
          getDocs(query(collection(db, 'users', uid, 'scans', scanId, 'findings'), where('uid', '==', uid))),
          getDocs(query(collection(db, 'users', uid, 'scans', scanId, 'agentRuns'), where('uid', '==', uid))),
        ]);

        const refs = [
          ...findingsSnap.docs.map((d) => d.ref),
          ...agentsSnap.docs.map((d) => d.ref),
          doc(db, 'users', uid, 'reports', `rep-${scanId}`),
          doc(db, 'users', uid, 'scans', scanId),
        ];

        for (let i = 0; i < refs.length; i += 200) {
          const batch = writeBatch(db);
          for (const ref of refs.slice(i, i + 200)) {
            batch.delete(ref);
          }
          await batch.commit();
        }
      },
      async () => {
        const [findingsSnap, agentsSnap] = await Promise.all([
          liteGetDocs(liteQuery(liteCollection(liteDb, 'users', uid, 'scans', scanId, 'findings'), liteWhere('uid', '==', uid))),
          liteGetDocs(liteQuery(liteCollection(liteDb, 'users', uid, 'scans', scanId, 'agentRuns'), liteWhere('uid', '==', uid))),
        ]);

        const refs = [
          ...findingsSnap.docs.map((d) => d.ref),
          ...agentsSnap.docs.map((d) => d.ref),
          liteDoc(liteDb, 'users', uid, 'reports', `rep-${scanId}`),
          liteDoc(liteDb, 'users', uid, 'scans', scanId),
        ];

        for (let i = 0; i < refs.length; i += 200) {
          const batch = liteWriteBatch(liteDb);
          for (const ref of refs.slice(i, i + 200)) {
            batch.delete(ref);
          }
          await batch.commit();
        }
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteAllUserHistoryClient(uid: string): Promise<number> {
  if (!firebaseConfigured || (!db && !liteDb)) return 0;
  const scans = await fetchUserScans(uid);
  for (const scan of scans) {
    await deleteScanClientSide(uid, scan.scanId);
  }
  try {
    await runWithRestFallback(
      'Delete user projects',
      async () => {
        const projSnap = await getDocs(query(collection(db, 'users', uid, 'projects'), where('uid', '==', uid)));
        for (const d of projSnap.docs) {
          await deleteDoc(d.ref);
        }
      },
      async () => {
        const projSnap = await liteGetDocs(liteQuery(liteCollection(liteDb, 'users', uid, 'projects'), liteWhere('uid', '==', uid)));
        for (const d of projSnap.docs) {
          await liteDeleteDoc(d.ref);
        }
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/projects`);
  }
  return scans.length;
}

export async function fetchImportedSampleIds(uid: string): Promise<Set<string>> {
  if (!firebaseConfigured || (!db && !liteDb)) return new Set();
  const path = `users/${uid}/sampleLibrary`;
  try {
    return await runWithRestFallback(
      'List imported samples',
      async () => {
        const snap = await getDocs(query(collection(db, 'users', uid, 'sampleLibrary'), where('uid', '==', uid)));
        return new Set(snap.docs.map((d) => d.id));
      },
      async () => {
        const snap = await liteGetDocs(liteQuery(liteCollection(liteDb, 'users', uid, 'sampleLibrary'), liteWhere('uid', '==', uid)));
        return new Set(snap.docs.map((d) => d.id));
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function importSamplesClientBatched(
  uid: string,
  records: SampleRecord[],
  onProgress: (info: { processed: number; total: number; imported: number; skipped: number; failed: number }) => void
): Promise<{
  importedCount: number;
  skippedCount: number;
  failedRecords: SampleRecord[];
}> {
  if (!firebaseConfigured || (!db && !liteDb)) {
    throw new Error('Firestore is not configured.');
  }

  const existingIds = await fetchImportedSampleIds(uid);
  const toImport = records.filter((r) => !existingIds.has(r.recordId));
  const skippedCount = records.length - toImport.length;

  let importedCount = 0;
  const failedRecords: SampleRecord[] = [];
  const now = new Date().toISOString();

  onProgress({
    processed: skippedCount,
    total: records.length,
    imported: 0,
    skipped: skippedCount,
    failed: 0,
  });

  // Chunked batch writes (20 records per batch for visible real progress & safe payload sizes)
  for (let i = 0; i < toImport.length; i += 20) {
    const chunk = toImport.slice(i, i + 20);
    try {
      await runWithRestFallback(
        `Import sample batch ${i / 20 + 1}`,
        async () => {
          const batch = writeBatch(db);
          for (const item of chunk) {
            const ref = doc(db, 'users', uid, 'sampleLibrary', item.recordId);
            batch.set(ref, {
              recordId: item.recordId,
              uid,
              category: item.category,
              title: item.title.slice(0, 200),
              description: item.description.slice(0, 2000),
              example: item.example.slice(0, 3000),
              learningExplanation: item.learningExplanation.slice(0, 3000),
              recommendedSolution: item.recommendedSolution.slice(0, 3000),
              isSynthetic: true,
              importedAt: now,
            });
          }
          await batch.commit();
        },
        async () => {
          const batch = liteWriteBatch(liteDb);
          for (const item of chunk) {
            const ref = liteDoc(liteDb, 'users', uid, 'sampleLibrary', item.recordId);
            batch.set(ref, {
              recordId: item.recordId,
              uid,
              category: item.category,
              title: item.title.slice(0, 200),
              description: item.description.slice(0, 2000),
              example: item.example.slice(0, 3000),
              learningExplanation: item.learningExplanation.slice(0, 3000),
              recommendedSolution: item.recommendedSolution.slice(0, 3000),
              isSynthetic: true,
              importedAt: now,
            });
          }
          await batch.commit();
        }
      );
      importedCount += chunk.length;
    } catch {
      failedRecords.push(...chunk);
    }

    onProgress({
      processed: skippedCount + importedCount + failedRecords.length,
      total: records.length,
      imported: importedCount,
      skipped: skippedCount,
      failed: failedRecords.length,
    });
  }

  return { importedCount, skippedCount, failedRecords };
}

function stripUndefined<T extends object>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}
