import { Router } from 'express';
import {
  canUseAdminFirestore,
  isFirebaseTokenVerificationReady,
} from '../services/firebaseAdminService.js';

const router = Router();

router.get('/', (_req, res) => {
  const geminiConfigured = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );
  res.json({
    status: 'ok',
    service: 'cybersage',
    timestamp: new Date().toISOString(),
    firebaseTokenVerification: isFirebaseTokenVerificationReady(),
    serverFirestoreAdmin: canUseAdminFirestore(),
    geminiConfigured,
  });
});

export default router;
