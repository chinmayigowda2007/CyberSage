import crypto from 'crypto';
import { Router } from 'express';
import {
  AuthenticatedRequest,
  acquireScanSlot,
  optionalAuth,
  releaseScanSlot,
} from '../security/authMiddleware.js';
import { runMultiAgentScan } from '../orchestrator/scanOrchestrator.js';
import {
  DEMO_PROJECTS,
  generateDemoZipBuffer,
  isValidDemoType,
} from '../services/demoProjectsService.js';
import { canUseAdminFirestore, persistScanBundleServerSide } from '../services/firebaseAdminService.js';
import { logScanStage } from '../services/scanLogger.js';

const router = Router();

router.get('/', (_req, res) => {
  res.json({ demos: Object.values(DEMO_PROJECTS) });
});

router.get('/:type/download', async (req, res) => {
  const { type } = req.params;
  if (!isValidDemoType(type)) {
    res.status(404).json({ error: 'Unknown demonstration project type.' });
    return;
  }

  try {
    const meta = DEMO_PROJECTS[type];
    const buffer = await generateDemoZipBuffer(type);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${meta.filename}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch {
    res.status(500).json({ error: 'Unable to generate demonstration archive.' });
  }
});

router.post('/:type/scan', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const { type } = req.params;
  if (!isValidDemoType(type)) {
    res.status(404).json({ error: 'Unknown demonstration project type.' });
    return;
  }

  const scanId = `scan-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const startMs = Date.now();
  const uid = req.authUser?.uid || 'guest-demo';

  if (!acquireScanSlot(uid)) {
    logScanStage({ scanId, uid, stage: 'demo_concurrency_gate', event: 'fail', detail: 'Too many concurrent scans' });
    res.status(429).json({
      error: 'Too many concurrent scans running. Please wait for an active scan to finish.',
    });
    return;
  }

  try {
    logScanStage({ scanId, uid, stage: 'demo_generate', event: 'start', meta: { demoType: type } });
    const meta = DEMO_PROJECTS[type];
    const zipBuffer = await generateDemoZipBuffer(type);
    const bundle = await runMultiAgentScan({
      scanId,
      uid,
      projectName: meta.projectName,
      zipBuffer,
      sourceType: 'demo',
      demoType: type,
    });

    if (req.authUser?.uid && canUseAdminFirestore()) {
      try {
        bundle.persistedOnServer = await persistScanBundleServerSide(bundle);
      } catch {
        // Keep bundle intact even if server persistence fails
        bundle.persistedOnServer = false;
      }
    }

    logScanStage({
      scanId,
      uid,
      stage: 'demo_response',
      event: 'complete',
      durationMs: Date.now() - startMs,
      meta: { totalFindings: bundle.scan.totalFindings },
    });

    res.json(bundle);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Demo scan failed.';
    logScanStage({ scanId, uid, stage: 'demo_response', event: 'fail', durationMs: Date.now() - startMs, detail: msg });
    res.status(400).json({ error: msg });
  } finally {
    releaseScanSlot(uid);
  }
});

export default router;
