import express, { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import aiRoutes from './routes/aiRoutes.js';
import demoRoutes from './routes/demoRoutes.js';
import healthRoutes from './routes/healthRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import sampleRoutes from './routes/sampleRoutes.js';
import scanRoutes from './routes/scanRoutes.js';

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers compatible with iframe preview & Firebase Auth popups
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      frameguard: false,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  const generalApiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please wait a moment and try again.' },
  });

  const scanLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Scan rate limit reached. Please wait a minute before starting another scan.' },
  });

  app.use('/api', generalApiLimiter);
  app.use('/api/health', healthRoutes);
  app.use('/api/demos', demoRoutes);
  app.use('/api/scans', scanLimiter, scanRoutes);
  app.use('/api/samples', sampleRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/reports', reportRoutes);

  // Unknown API routes return safe JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global safe error handler (never expose stack traces or secrets)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof SyntaxError ? 400 : 500;
    const message =
      err instanceof SyntaxError
        ? 'Malformed JSON request payload.'
        : 'An unexpected server error occurred.';
    res.status(status).json({ error: message });
  });

  return app;
}
