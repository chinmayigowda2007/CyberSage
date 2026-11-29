import { Router } from 'express';
import { AgentRunRecord, FindingRecord, ScanRecord } from '../../shared/types.js';
import {
  AuthenticatedRequest,
  isValidResourceId,
  requireAuth,
} from '../security/authMiddleware.js';
import {
  canUseAdminFirestore,
  getScanDetailServerSide,
} from '../services/firebaseAdminService.js';
import { buildHtmlReport, buildJsonReport } from '../services/reportService.js';

const router = Router();

router.get('/:scanId', requireAuth, async (req: AuthenticatedRequest, res) => {
  const { scanId } = req.params;
  const format = String(req.query.format || 'json').toLowerCase();
  if (!isValidResourceId(scanId)) {
    res.status(400).json({ error: 'Invalid scan identifier.' });
    return;
  }

  if (!canUseAdminFirestore()) {
    res.status(404).json({
      error: 'Server Firestore Admin is not active; use client-side report export endpoint or local scan state.',
    });
    return;
  }

  try {
    const detail = await getScanDetailServerSide(req.authUser!.uid, scanId);
    if (!detail) {
      res.status(404).json({ error: 'Scan not found or access denied.' });
      return;
    }

    if (format === 'html') {
      const html = buildHtmlReport(detail.scan, detail.findings, detail.agentRuns);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="cybersage-report-${scanId}.html"`);
      res.send(html);
      return;
    }

    const jsonReport = buildJsonReport(detail.scan, detail.findings, detail.agentRuns);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="cybersage-report-${scanId}.json"`);
    res.json(jsonReport);
  } catch {
    res.status(500).json({ error: 'Unable to generate security report.' });
  }
});

// Safe server-side HTML/JSON formatter for persisted client Firestore records or demo scan bundles
router.post('/render', (req, res) => {
  const { scan, findings, agentRuns, format } = req.body || {};
  if (!scan || !Array.isArray(findings) || !Array.isArray(agentRuns)) {
    res.status(400).json({ error: 'Invalid report payload.' });
    return;
  }

  const safeScan = scan as ScanRecord;
  const safeFindings = findings as FindingRecord[];
  const safeAgents = agentRuns as AgentRunRecord[];
  const safeId = isValidResourceId(String(safeScan.scanId || '')) ? safeScan.scanId : 'demo-scan';

  if (String(format).toLowerCase() === 'html') {
    const html = buildHtmlReport(safeScan, safeFindings, safeAgents);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="cybersage-report-${safeId}.html"`);
    res.send(html);
    return;
  }

  const jsonReport = buildJsonReport(safeScan, safeFindings, safeAgents);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="cybersage-report-${safeId}.json"`);
  res.json(jsonReport);
});

export default router;
