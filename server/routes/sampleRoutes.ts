import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { SampleRecord } from '../../shared/types.js';
import { AuthenticatedRequest, requireAuth } from '../security/authMiddleware.js';
import { canUseAdminFirestore, importSamplesServerSide } from '../services/firebaseAdminService.js';

const router = Router();

let cachedSamples: SampleRecord[] | null = null;

export function loadSampleRecords(): SampleRecord[] {
  if (cachedSamples) return cachedSamples;
  const filePath = path.resolve(process.cwd(), 'server/data/cybersage-samples.json');
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw) as SampleRecord[];
  cachedSamples = parsed;
  return parsed;
}

router.get('/', (_req, res) => {
  try {
    const samples = loadSampleRecords();
    res.json({
      total: samples.length,
      records: samples,
    });
  } catch {
    res.status(500).json({ error: 'Unable to load educational sample library.' });
  }
});

router.post('/import', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const samples = loadSampleRecords();
    const uid = req.authUser!.uid;

    if (canUseAdminFirestore()) {
      const outcome = await importSamplesServerSide(uid, samples);
      if (outcome) {
        res.json({
          persistedOnServer: true,
          total: samples.length,
          ...outcome,
        });
        return;
      }
    }

    // When Admin SDK Firestore is not configured (Starter Tier), return validated records for authenticated client SDK batch import
    res.json({
      persistedOnServer: false,
      total: samples.length,
      records: samples,
    });
  } catch {
    res.status(500).json({ error: 'Failed to prepare sample library import.' });
  }
});

export default router;
