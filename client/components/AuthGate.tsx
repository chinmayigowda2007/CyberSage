import React, { useState } from 'react';
import { AlertCircle, ArrowRight, Check, CheckCircle2, Copy, Lock, Mail, Moon, Sun, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { activeFirebaseAuthDomain, activeFirebaseProjectId } from '../services/firebaseClient';
import { BrandLogo } from './BrandLogo';

type AuthMode = 'login' | 'register' | 'reset';

interface AuthGateProps {
  onClose?: () => void;
  isModal?: boolean;
}

export function AuthGate({ onClose, isModal = false }: AuthGateProps) {
  const { login, register, loginWithGoogle, sendResetEmail, enterGuestDemo, firebaseReady } = useAuth();
  const { resolvedTheme, setThemeMode } = useTheme();
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [copiedDiag, setCopiedDiag] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const authDomain = activeFirebaseAuthDomain || 'Not configured';
  const projectId = activeFirebaseProjectId || 'Not configured';

  const handleCopyDiagnostics = async () => {
    const text = [
      `window.location.origin: ${origin}`,
      `window.location.hostname: ${hostname}`,
      `Firebase authDomain: ${authDomain}`,
      `Firebase projectId: ${projectId}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDiag(true);
      setTimeout(() => setCopiedDiag(false), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    if (mode !== 'reset' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'register' && !name.trim()) {
      setError('Please enter your display name.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        await login(email, password);
        if (onClose) onClose();
      } else if (mode === 'register') {
        await register(name, email, password);
        if (onClose) onClose();
      } else {
        await sendResetEmail(email);
        setInfo('Password reset link sent if an account exists for that email.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setBusy(true);
    try {
      await loginWithGoogle();
      if (onClose) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={
        isModal
          ? 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60'
          : 'min-h-screen flex flex-col justify-center items-center p-6 bg-[#F8FAFC] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC]'
      }
    >
      <div className="w-full max-w-md rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <BrandLogo size="lg" showTagline />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setThemeMode(resolvedTheme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-[#E2E8F0] dark:border-[#333B49] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#202631]"
            >
              {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {isModal && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E2E8F0] dark:border-[#333B49] text-[#475569] dark:text-[#CBD5E1]"
              >
                Close
              </button>
            )}
          </div>
        </div>

        {!firebaseReady && (
          <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200">
            Firebase configuration is missing. You can explore Guest Demo Mode or configure VITE_FIREBASE_* variables.
          </div>
        )}

        {/* Mode Switcher */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#F1F5F9] dark:bg-[#202631]">
          {(
            [
              { id: 'login', label: 'Sign In' },
              { id: 'register', label: 'Register' },
              { id: 'reset', label: 'Reset' },
            ] as Array<{ id: AuthMode; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                setError(null);
                setInfo(null);
              }}
              className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors ${
                mode === tab.id
                  ? 'bg-[#FFFFFF] dark:bg-[#171B23] text-[#0F172A] dark:text-[#F8FAFC] shadow-xs'
                  : 'text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-[#F8FAFC]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {info && (
          <div className="flex items-start gap-2 p-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{info}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Full Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#475569] dark:text-[#CBD5E1]" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#2563EB] dark:focus:ring-[#60A5FA]"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#475569] dark:text-[#CBD5E1]" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="developer@example.com"
                required
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#2563EB] dark:focus:ring-[#60A5FA]"
              />
            </div>
          </div>

          {mode !== 'reset' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#475569] dark:text-[#CBD5E1]" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  required
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#111318] text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#2563EB] dark:focus:ring-[#60A5FA]"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !firebaseReady}
            className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#0F172A] hover:opacity-95 disabled:opacity-50 transition-opacity"
          >
            {busy
              ? 'Please wait...'
              : mode === 'login'
              ? 'Sign In'
              : mode === 'register'
              ? 'Create Account'
              : 'Send Password Reset Email'}
          </button>
        </form>

        <div className="space-y-3 pt-2 border-t border-[#E2E8F0] dark:border-[#333B49]">
          <button
            type="button"
            disabled={busy || !firebaseReady}
            onClick={handleGoogle}
            className="w-full py-2 px-4 rounded-lg text-sm font-medium border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#202631] text-[#0F172A] dark:text-[#F8FAFC] hover:bg-[#F1F5F9] dark:hover:bg-[#2A3241] disabled:opacity-50 transition-colors"
          >
            Continue with Google
          </button>

          {!isModal && (
            <button
              type="button"
              onClick={enterGuestDemo}
              className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-lg text-sm font-medium text-[#059669] dark:text-[#34D399] border border-[#059669]/30 dark:border-[#34D399]/30 hover:bg-[#059669]/5 dark:hover:bg-[#34D399]/10 transition-colors"
            >
              <span>Explore in Guest Demo Mode</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>

        <p className="text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
          Guest Demo Mode lets you explore the dashboard, download sample ZIPs, and run built-in demo scans. Sign in to upload your own code and save scan history to Firestore.
        </p>

        {/* Temporary Browser & Firebase Domain Diagnostics */}
        <div className="p-3 rounded-lg border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#111318] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#CBD5E1]">
              Diagnostic Info (Temporary)
            </span>
            <button
              type="button"
              onClick={handleCopyDiagnostics}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] text-[#0F172A] dark:text-[#F8FAFC] hover:bg-[#F1F5F9] dark:hover:bg-[#202631]"
            >
              {copiedDiag ? (
                <>
                  <Check className="w-3 h-3 text-[#059669] dark:text-[#34D399]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <dl className="space-y-1 text-[11px] font-mono text-[#0F172A] dark:text-[#F8FAFC] select-all">
            <div className="break-all">
              <dt className="inline text-[#475569] dark:text-[#CBD5E1]">window.location.origin: </dt>
              <dd className="inline">{origin}</dd>
            </div>
            <div className="break-all">
              <dt className="inline text-[#475569] dark:text-[#CBD5E1]">window.location.hostname: </dt>
              <dd className="inline">{hostname}</dd>
            </div>
            <div className="break-all">
              <dt className="inline text-[#475569] dark:text-[#CBD5E1]">Firebase authDomain: </dt>
              <dd className="inline">{authDomain}</dd>
            </div>
            <div className="break-all">
              <dt className="inline text-[#475569] dark:text-[#CBD5E1]">Firebase projectId: </dt>
              <dd className="inline">{projectId}</dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}
