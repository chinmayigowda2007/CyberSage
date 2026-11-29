import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { UserProfileRecord } from '../../shared/types';
import {
  activeFirebaseProjectId,
  activeFirestoreDatabaseId,
  auth,
  firebaseConfigured,
  FirestoreConnectionStatus,
  getStartupConnectionCheck,
  testConnection,
} from '../services/firebaseClient';
import { ensureUserProfile } from '../services/firestoreService';

interface AuthContextValue {
  user: User | null;
  profile: UserProfileRecord | null;
  authReady: boolean;
  isGuestDemo: boolean;
  firebaseReady: boolean;
  connectionStatus: FirestoreConnectionStatus;
  retryConnection: () => Promise<FirestoreConnectionStatus>;
  register: (name: string, email: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  enterGuestDemo: () => void;
  exitGuestDemo: () => void;
  refreshProfile: (displayName: string) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function isFirestoreSetupBlocked(status: FirestoreConnectionStatus): boolean {
  return (
    !status.ok &&
    (status.reason === 'api-disabled' ||
      status.reason === 'db-missing' ||
      status.reason === 'unconfigured')
  );
}

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in the Firebase Console for this project. You can sign in with Google, use Guest Demo Mode, or enable Email/Password under Authentication > Sign-in method.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completion.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes before trying again.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isGuestDemo, setIsGuestDemo] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<FirestoreConnectionStatus>({
    ok: true,
    checked: false,
    projectId: activeFirebaseProjectId || undefined,
    databaseId: activeFirestoreDatabaseId,
  });

  const syncProfileForUser = useCallback(async (firebaseUser: User, status: FirestoreConnectionStatus) => {
    const fallbackProfile: UserProfileRecord = {
      uid: firebaseUser.uid,
      displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'CyberSage User',
      email: firebaseUser.email || '',
      createdAt: new Date().toISOString(),
    };

    if (isFirestoreSetupBlocked(status)) {
      setProfile(fallbackProfile);
      return;
    }

    try {
      const prof = await ensureUserProfile(
        firebaseUser.uid,
        fallbackProfile.displayName,
        fallbackProfile.email
      );
      setProfile(prof || fallbackProfile);
    } catch {
      setProfile(fallbackProfile);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const startupCheck = getStartupConnectionCheck()
      .then((status) => {
        if (!cancelled) setConnectionStatus(status);
        return status;
      })
      .catch(
        (): FirestoreConnectionStatus => ({
          ok: false,
          checked: true,
          reason: 'offline',
          projectId: activeFirebaseProjectId || undefined,
          databaseId: activeFirestoreDatabaseId,
          error: 'Unable to verify Firestore connection.',
        })
      );

    if (!firebaseConfigured || !auth) {
      setAuthReady(true);
      return () => {
        cancelled = true;
      };
    }

    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        setProfile(null);
        if (!cancelled) setAuthReady(true);
        return;
      }

      setIsGuestDemo(false);
      const status = await startupCheck;
      if (cancelled) return;
      await syncProfileForUser(firebaseUser, status);
      if (!cancelled) {
        setAuthReady(true);
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [syncProfileForUser]);

  const retryConnection = useCallback(async (): Promise<FirestoreConnectionStatus> => {
    const status = await testConnection();
    setConnectionStatus(status);
    if (status.ok && auth?.currentUser) {
      await syncProfileForUser(auth.currentUser, status);
    }
    return status;
  }, [syncProfileForUser]);

  const register = async (name: string, email: string, password: string) => {
    if (!auth) throw new Error('Firebase Authentication is not configured.');
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      const status = await getStartupConnectionCheck();
      if (!isFirestoreSetupBlocked(status)) {
        try {
          const prof = await ensureUserProfile(cred.user.uid, name.trim(), email.trim());
          setProfile(prof);
        } catch {
          setProfile({
            uid: cred.user.uid,
            displayName: name.trim(),
            email: email.trim(),
            createdAt: new Date().toISOString(),
          });
        }
      }
      setIsGuestDemo(false);
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  };

  const login = async (email: string, password: string) => {
    if (!auth) throw new Error('Firebase Authentication is not configured.');
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      setIsGuestDemo(false);
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  };

  const loginWithGoogle = async () => {
    if (!auth) throw new Error('Firebase Authentication is not configured.');
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      setIsGuestDemo(false);
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  };

  const sendResetEmail = async (email: string) => {
    if (!auth) throw new Error('Firebase Authentication is not configured.');
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  };

  const logout = async () => {
    setIsGuestDemo(false);
    if (auth && auth.currentUser) {
      await signOut(auth);
    }
    setUser(null);
    setProfile(null);
  };

  const enterGuestDemo = () => {
    setIsGuestDemo(true);
  };

  const exitGuestDemo = () => {
    setIsGuestDemo(false);
  };

  const refreshProfile = (displayName: string) => {
    setProfile((prev) => (prev ? { ...prev, displayName } : prev));
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        isGuestDemo,
        firebaseReady: firebaseConfigured,
        connectionStatus,
        retryConnection,
        register,
        login,
        loginWithGoogle,
        sendResetEmail,
        logout,
        enterGuestDemo,
        exitGuestDemo,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
