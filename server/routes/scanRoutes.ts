import crypto from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import { FindingRecord, VerificationResult } from '../../shared/types.js';
import { verifyFindingsAgainstUpdatedArchive } from '../agents/fixVerificationAgent.js';
import { runMultiAgentScan } from '../orchestrator/scanOrchestrator.js';
import {
  AuthenticatedRequest,
  acquireScanSlot,
  isValidResourceId,
  releaseScanSlot,
  requireAuth,
} from '../security/authMiddleware.js';
import { ZIP_LIMITS, validateAndInspectZip } from '../security/zipValidator.js';
import {
  canUseAdminFirestore,
  deleteScanServerSide,
  getScanDetailServerSide,
  getUserScansServerSide,
  persistScanBundleServerSide,
  updateFindingVerificationServerSide,
} from '../services/firebaseAdminService.js';
import { logScanStage } from '../services/scanLogger.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: ZIP_LIMITS.MAX_COMPRESSED_BYTES,
    files: 1,
  },
});

const SERVER_FIRESTORE_TIMEOUT_MS = 12000;

async function withServerTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

router.post('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const scanId = `scan-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const reqStartMs = Date.now();
  const uid = req.authUser!.uid;

  logScanStage({ scanId, uid, stage: 'upload', event: 'start' });

  upload.single('archive')(req, res, async (uploadErr) => {
    if (uploadErr) {
      const msg =
        uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded ZIP exceeds maximum allowed compressed size of 10 MB.'
          : 'Invalid file upload request.';
      logScanStage({ scanId, uid, stage: 'upload', event: 'fail', durationMs: Date.now() - reqStartMs, detail: msg });
      if (!res.headersSent) res.status(400).json({ error: msg, scanId });
      return;
    }

    if (!req.file || !req.file.buffer) {
      logScanStage({ scanId, uid, stage: 'upload', event: 'fail', durationMs: Date.now() - reqStartMs, detail: 'Missing archive buffer' });
      if (!res.headersSent) res.status(400).json({ error: 'Please select a ZIP archive to scan.', scanId });
      return;
    }

    logScanStage({
      scanId,
      uid,
      stage: 'upload',
      event: 'complete',
      durationMs: Date.now() - reqStartMs,
      meta: { compressedBytes: req.file.buffer.length },
    });

    const rawName = String(req.body?.projectName || req.file.originalname || 'Uploaded Project').trim();
    const projectName = rawName.replace(/\.zip$/i, '').slice(0, 200) || 'Uploaded Project';

    if (!acquireScanSlot(uid)) {
      logScanStage({ scanId, uid, stage: 'concurrency_gate', event: 'fail', detail: 'Max concurrent scans reached' });
      if (!res.headersSent) {
        res.status(429).json({
          error: 'You already have 2 scans running concurrently. Please wait for completion.',
          scanId,
        });
      }
      return;
    }

    try {
      const bundle = await runMultiAgentScan({
        scanId,
        uid,
        projectName,
        zipBuffer: req.file.buffer,
        sourceType: 'live',
      });

      if (canUseAdminFirestore()) {
        const fsStartMs = Date.now();
        logScanStage({ scanId, uid, stage: 'firestore_server_save', event: 'start' });
        try {
          bundle.persistedOnServer = await withServerTimeout(
            persistScanBundleServerSide(bundle),
            SERVER_FIRESTORE_TIMEOUT_MS,
            'Server Firestore save'
          );
          logScanStage({
            scanId,
            uid,
            stage: 'firestore_server_save',
            event: bundle.persistedOnServer ? 'complete' : 'skip',
            durationMs: Date.now() - fsStartMs,
          });
        } catch (fsErr) {
          bundle.persistedOnServer = false;
          logScanStage({
            scanId,
            uid,
            stage: 'firestore_server_save',
            event: 'fail',
            durationMs: Date.now() - fsStartMs,
            detail: fsErr instanceof Error ? fsErr.message : 'Server Firestore write failed',
          });
        }
      } else {
        bundle.persistedOnServer = false;
        logScanStage({
          scanId,
          uid,
          stage: 'firestore_server_save',
          event: 'skip',
          detail: 'Admin Firestore not configured; client Web SDK persistence will handle save.',
        });
      }

      logScanStage({
        scanId,
        uid,
        stage: 'response',
        event: 'complete',
        durationMs: Date.now() - reqStartMs,
        meta: { status: bundle.scan.status, persistedOnServer: bundle.persistedOnServer },
      });

      if (!res.headersSent) {
        res.status(201).json(bundle);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete security scan.';
      logScanStage({
        scanId,
        uid,
        stage: 'response',
        event: 'fail',
        durationMs: Date.now() - reqStartMs,
        detail: msg,
      });
      if (!res.headersSent) {
        res.status(400).json({ error: msg, scanId });
      }
    } finally {
      releaseScanSlot(uid);
    }
  });
});

router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  if (!canUseAdminFirestore()) {
    res.json({
      serverFirestoreEnabled: false,
      scans: [],
    });
    return;
  }

  try {
    const scans = await getUserScansServerSide(uid);
    res.json({
      serverFirestoreEnabled: true,
      scans: scans || [],
    });
  } catch {
    res.status(500).json({ error: 'Failed to retrieve scan history from Firestore.' });
  }
});

router.get('/:scanId', requireAuth, async (req: AuthenticatedRequest, res) => {
  const { scanId } = req.params;
  if (!isValidResourceId(scanId)) {
    res.status(400).json({ error: 'Invalid scan identifier.' });
    return;
  }
  if (!canUseAdminFirestore()) {
    res.status(404).json({
      serverFirestoreEnabled: false,
      error: 'Server Firestore Admin is not configured; load scan details from client Firestore.',
    });
    return;
  }

  try {
    const detail = await getScanDetailServerSide(req.authUser!.uid, scanId);
    if (!detail) {
      res.status(404).json({ error: 'Scan record not found.' });
      return;
    }
    res.json(detail);
  } catch {
    res.status(500).json({ error: 'Failed to load scan record.' });
  }
});

router.delete('/:scanId', requireAuth, async (req: AuthenticatedRequest, res) => {
  const { scanId } = req.params;
  if (!isValidResourceId(scanId)) {
    res.status(400).json({ error: 'Invalid scan identifier.' });
    return;
  }
  if (!canUseAdminFirestore()) {
    res.json({ deletedOnServer: false });
    return;
  }

  try {
    const ok = await deleteScanServerSide(req.authUser!.uid, scanId);
    if (!ok) {
      res.status(404).json({ error: 'Scan record not found or access denied.' });
      return;
    }
    res.json({ deletedOnServer: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete scan record.' });
  }
});

router.post('/:scanId/verify', requireAuth, (req: AuthenticatedRequest, res) => {
  upload.single('archive')(req, res, async (uploadErr) => {
    if (uploadErr) {
      if (!res.headersSent) res.status(400).json({ error: 'Invalid verification archive upload (max 10 MB).' });
      return;
    }

    const { scanId } = req.params;
    const uid = req.authUser!.uid;
    const startMs = Date.now();
    if (!isValidResourceId(scanId)) {
      if (!res.headersSent) res.status(400).json({ error: 'Invalid scan identifier.' });
      return;
    }
    if (!req.file?.buffer) {
      if (!res.headersSent) res.status(400).json({ error: 'Please upload the updated ZIP archive to verify fixes.' });
      return;
    }

    logScanStage({ scanId, uid, stage: 'verify_fixes', event: 'start' });

    try {
      const validation = await validateAndInspectZip(req.file.buffer);
      if (!validation.valid) {
        logScanStage({
          scanId,
          uid,
          stage: 'verify_fixes',
          event: 'fail',
          durationMs: Date.now() - startMs,
          detail: validation.error || 'Updated ZIP failed validation',
        });
        if (!res.headersSent) {
          res.status(400).json({ error: validation.error || 'Updated ZIP failed security validation.' });
        }
        return;
      }

      let initialFindings: FindingRecord[] = [];
      if (canUseAdminFirestore()) {
        const detail = await getScanDetailServerSide(uid, scanId);
        if (!detail) {
          if (!res.headersSent) res.status(404).json({ error: 'Original scan record not found.' });
          return;
        }
        initialFindings = detail.findings;
      } else {
        const rawFindings = req.body?.findings;
        if (typeof rawFindings !== 'string') {
          if (!res.headersSent) res.status(400).json({ error: 'Initial findings context is required for verification.' });
          return;
        }
        const parsed = JSON.parse(rawFindings) as unknown;
        if (!Array.isArray(parsed)) {
          if (!res.headersSent) res.status(400).json({ error: 'Invalid findings payload.' });
          return;
        }
        initialFindings = parsed.slice(0, 500) as FindingRecord[];
      }

      const items = await verifyFindingsAgainstUpdatedArchive(initialFindings, validation.files);

      let persistedOnServer = false;
      if (canUseAdminFirestore() && items.length > 0) {
        try {
          persistedOnServer = await withServerTimeout(
            updateFindingVerificationServerSide(
              uid,
              scanId,
              items.map((item) => ({ findingId: item.findingId, status: item.newStatus }))
            ),
            SERVER_FIRESTORE_TIMEOUT_MS,
            'Server verification update'
          );
        } catch {
          persistedOnServer = false;
        }
      }

      const response: VerificationResult = {
        scanId,
        checkedAt: new Date().toISOString(),
        resolvedCount: items.filter((i) => i.newStatus === 'Resolved').length,
        unresolvedCount: items.filter((i) => i.newStatus === 'Unresolved').length,
        notVerifiedCount: items.filter((i) => i.newStatus === 'Not verified').length,
        results: items,
        persistedOnServer,
      };

      logScanStage({
        scanId,
        uid,
        stage: 'verify_fixes',
        event: 'complete',
        durationMs: Date.now() - startMs,
        meta: {
          resolved: response.resolvedCount,
          unresolved: response.unresolvedCount,
          notVerified: response.notVerifiedCount,
        },
      });

      if (!res.headersSent) res.json(response);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Fix verification failed.';
      logScanStage({ scanId, uid, stage: 'verify_fixes', event: 'fail', durationMs: Date.now() - startMs, detail: msg });
      if (!res.headersSent) res.status(400).json({ error: msg });
    }
  });
});

export default router;
