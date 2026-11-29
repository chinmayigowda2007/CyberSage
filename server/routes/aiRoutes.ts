import { Router } from 'express';
import { AuthenticatedRequest, optionalAuth } from '../security/authMiddleware.js';
import { generateSanitizedAiExplanation } from '../services/geminiService.js';

const router = Router();

router.post('/explain', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const { mode, consentConfirmed, finding, scan } = req.body || {};

  if (consentConfirmed !== true) {
    res.status(400).json({
      error: 'Explicit user confirmation is required before sending sanitized finding metadata to Gemini.',
    });
    return;
  }

  if (mode !== 'finding' && mode !== 'executive_summary') {
    res.status(400).json({ error: 'Invalid AI explanation mode.' });
    return;
  }

  // Live scans require authentication; demo scans allow guest exploration
  if (!req.authUser && scan?.sourceType !== 'demo' && finding?.sourceType !== 'demo') {
    res.status(401).json({
      error: 'Authentication is required for AI explanations on live scan findings.',
    });
    return;
  }

  const result = await generateSanitizedAiExplanation({ mode, finding, scan });
  res.json(result);
});

export default router;
