import { initializeApp, FirebaseApp } from 'firebase/app';
import { getAuth, Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  Firestore,
} from 'firebase/firestore';
import {
  doc as liteDoc,
  getDoc as liteGetDoc,
  getFirestore as getLiteFirestore,
  Firestore as LiteFirestore,
} from 'firebase/firestore/lite';
import appletConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

interface FirebaseRuntimeConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  firestoreDatabaseId?: string;
}

function resolveFirebaseConfig(): FirebaseRuntimeConfig | null {
  const envApiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  const envAuthDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
  const envAppId = import.meta.env.VITE_FIREBASE_APP_ID;
  const envDbId = import.meta.env.VITE_FIREBASE_DATABASE_ID;

  if (envApiKey && envProjectId && envAppId) {
    return {
      apiKey: envApiKey,
      authDomain: envAuthDomain || `${envProjectId}.firebaseapp.com`,
      projectId: envProjectId,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: envAppId,
      firestoreDatabaseId: envDbId || '(default)',
    };
  }

  if (
    appletConfig &&
    appletConfig.projectId &&
    appletConfig.projectId !== 'remixed-project-id' &&
    appletConfig.apiKey
  ) {
    return appletConfig as FirebaseRuntimeConfig;
  }

  return null;
}

const envOverrideActive = Boolean(
  import.meta.env.VITE_FIREBASE_API_KEY &&
    import.meta.env.VITE_FIREBASE_PROJECT_ID &&
    import.meta.env.VITE_FIREBASE_APP_ID
);

const resolvedConfig = resolveFirebaseConfig();

export const firebaseConfigured = Boolean(resolvedConfig);
export const isUsingCustomEnvConfig = envOverrideActive;
export const activeFirebaseProjectId = resolvedConfig?.projectId || null;
export const activeFirebaseAuthDomain = resolvedConfig?.authDomain || null;
export const activeFirestoreDatabaseId = resolvedConfig?.firestoreDatabaseId || '(default)';

export type FirestoreConnectionReason =
  | 'api-disabled'
  | 'db-missing'
  | 'rules-denied'
  | 'offline'
  | 'unconfigured';

export interface FirestoreConnectionStatus {
  ok: boolean;
  checked: boolean;
  error?: string;
  mode?: 'primary' | 'rest';
  reason?: FirestoreConnectionReason;
  projectId?: string;
  databaseId?: string;
  enableUrl?: string;
}

let app: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let liteDbInstance: LiteFirestore | null = null;
let authInstance: Auth | null = null;

if (resolvedConfig) {
  app = initializeApp(resolvedConfig);
  const dbId = resolvedConfig.firestoreDatabaseId;
  const targetDbId = dbId && dbId !== '(default)' ? dbId : undefined;

  // Use experimentalForceLongPolling to avoid WebChannel streaming hangs in proxied/iframe environments
  try {
    dbInstance = initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      targetDbId
    );
  } catch {
    dbInstance = targetDbId ? getFirestore(app, targetDbId) : getFirestore(app);
  }

  // Stateless REST Firestore fallback (never stalls in an offline write queue)
  liteDbInstance = targetDbId ? getLiteFirestore(app, targetDbId) : getLiteFirestore(app);
  authInstance = getAuth(app);
}

export const db = dbInstance as Firestore;
export const liteDb = liteDbInstance as LiteFirestore;
export const auth = authInstance as Auth;

function classifyFirestoreError(
  err: unknown,
  projectId: string,
  databaseId: string
): {
  reason: FirestoreConnectionReason;
  error: string;
  enableUrl?: string;
} {
  const rawMsg = err instanceof Error ? err.message : String(err);
  const msg = rawMsg.toLowerCase();
  const code = ((err as { code?: string })?.code || '').toLowerCase();

  if (
    msg.includes('firestore.googleapis.com') ||
    msg.includes('has not been used in project') ||
    msg.includes('api has not been used') ||
    (msg.includes('is disabled') && msg.includes('project'))
  ) {
    const urlMatch = rawMsg.match(/https:\/\/console\.developers\.google\.com\/[^\s"']+/);
    const enableUrl =
      urlMatch?.[0] ||
      `https://console.developers.google.com/apis/api/firestore.googleapis.com/overview?project=${encodeURIComponent(projectId)}`;
    return {
      reason: 'api-disabled',
      enableUrl,
      error: `Cloud Firestore API is disabled in Firebase project "${projectId}". Enable Cloud Firestore API, create the Firestore database, and deploy firestore.rules to store and load persistent data.`,
    };
  }

  if (
    (msg.includes('database') && (msg.includes('does not exist') || msg.includes('not found'))) ||
    code === 'not-found'
  ) {
    return {
      reason: 'db-missing',
      enableUrl: `https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/firestore`,
      error: `Firestore database "${databaseId}" does not exist yet in project "${projectId}". Create it in Firebase Console and deploy firestore.rules.`,
    };
  }

  if (code === 'permission-denied' || msg.includes('missing or insufficient permissions')) {
    return {
      reason: 'rules-denied',
      enableUrl: `https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/firestore/rules`,
      error: `Firestore security rules blocked the startup check on project "${projectId}". Deploy the project's firestore.rules file to Firebase.`,
    };
  }

  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('client is offline') ||
    msg.includes('timed out') ||
    msg.includes('network') ||
    msg.includes('unavailable') ||
    msg.includes('failed to fetch')
  ) {
    return {
      reason: 'offline',
      error: `Firestore client for project "${projectId}" is offline or unreachable. Check Firebase configuration and network.`,
    };
  }

  return {
    reason: 'offline',
    error: rawMsg || `Unable to connect to Firestore for project "${projectId}".`,
  };
}

export async function testConnection(): Promise<FirestoreConnectionStatus> {
  const projectId = resolvedConfig?.projectId || 'unknown';
  const databaseId = resolvedConfig?.firestoreDatabaseId || '(default)';

  if (!dbInstance && !liteDbInstance) {
    return {
      ok: false,
      checked: true,
      reason: 'unconfigured',
      projectId,
      databaseId,
      error: 'Firebase configuration is missing.',
    };
  }

  // Try primary Firestore client with a strict 4s timeout first
  if (dbInstance) {
    try {
      await Promise.race([
        getDocFromServer(doc(dbInstance, 'test', 'connection')),
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error('Primary Firestore connection timed out (the client is offline).')),
            4000
          )
        ),
      ]);
      return { ok: true, checked: true, mode: 'primary', projectId, databaseId };
    } catch (error) {
      const classified = classifyFirestoreError(error, projectId, databaseId);
      if (classified.reason === 'api-disabled' || classified.reason === 'db-missing' || classified.reason === 'rules-denied') {
        console.error(`Firestore configuration issue (${classified.reason}): ${classified.error}`);
        return {
          ok: false,
          checked: true,
          mode: 'primary',
          projectId,
          databaseId,
          ...classified,
        };
      }
      // Fall through to stateless REST check if primary timed out or looked offline
    }
  }

  if (liteDbInstance) {
    try {
      await Promise.race([
        liteGetDoc(liteDoc(liteDbInstance, 'test', 'connection')),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Firestore REST endpoint timed out.')), 8000)
        ),
      ]);
      return { ok: true, checked: true, mode: 'rest', projectId, databaseId };
    } catch (restErr) {
      const classified = classifyFirestoreError(restErr, projectId, databaseId);
      console.error(`Firestore REST check failed (${classified.reason}): ${classified.error}`);
      return {
        ok: false,
        checked: true,
        mode: 'rest',
        projectId,
        databaseId,
        ...classified,
      };
    }
  }

  return {
    ok: false,
    checked: true,
    reason: 'unconfigured',
    projectId,
    databaseId,
    error: 'Firestore configuration is missing.',
  };
}

let startupConnectionPromise: Promise<FirestoreConnectionStatus> | null = null;

export function getStartupConnectionCheck(): Promise<FirestoreConnectionStatus> {
  if (!startupConnectionPromise) {
    startupConnectionPromise = testConnection();
  }
  return startupConnectionPromise;
}

export function formatFirestoreErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  let inner = raw || fallback;
  let pathSuffix = '';

  if (inner.startsWith('{')) {
    try {
      const parsed = JSON.parse(inner) as { error?: string; path?: string };
      if (parsed.error) {
        inner = parsed.error;
        if (parsed.path) pathSuffix = ` (path: ${parsed.path})`;
      }
    } catch {
      // fall through
    }
  }

  const projectId = resolvedConfig?.projectId || 'your Firebase project';
  const databaseId = resolvedConfig?.firestoreDatabaseId || '(default)';
  const lower = inner.toLowerCase();
  if (
    lower.includes('firestore.googleapis.com') ||
    lower.includes('has not been used in project') ||
    (lower.includes('is disabled') && lower.includes('project'))
  ) {
    return `${classifyFirestoreError(new Error(inner), projectId, databaseId).error}${pathSuffix}`;
  }

  return `${inner}${pathSuffix}`;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = authInstance?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
