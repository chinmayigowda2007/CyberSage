import { NextFunction, Request, Response } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { verifyBearerToken } from '../services/firebaseAdminService.js';
import { logScanStage } from '../services/scanLogger.js';

export interface AuthenticatedRequest extends Request {
  authUser?: DecodedIdToken;
}

const activeScansByUid = new Map<string, number>();
const MAX_CONCURRENT_SCANS_PER_USER = 2;

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const decoded = await verifyBearerToken(req);
  if (!decoded) {
    logScanStage({
      scanId: 'auth-check',
      stage: 'auth',
      event: 'fail',
      detail: `Rejected unauthenticated request to ${req.method} ${req.originalUrl}`,
    });
    res.status(401).json({
      error: 'Authentication required. Please sign in with your Firebase account.',
    });
    return;
  }
  req.authUser = decoded;
  next();
}

export async function optionalAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const decoded = await verifyBearerToken(req);
  if (decoded) {
    req.authUser = decoded;
  }
  next();
}

export function acquireScanSlot(uid: string): boolean {
  const current = activeScansByUid.get(uid) || 0;
  if (current >= MAX_CONCURRENT_SCANS_PER_USER) {
    return false;
  }
  activeScansByUid.set(uid, current + 1);
  return true;
}

export function releaseScanSlot(uid: string): void {
  const current = activeScansByUid.get(uid) || 0;
  if (current <= 1) {
    activeScansByUid.delete(uid);
  } else {
    activeScansByUid.set(uid, current - 1);
  }
}

export function isValidResourceId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}
