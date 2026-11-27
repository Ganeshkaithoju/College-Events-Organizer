import { FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { googleSignIn } from '../lib/workspaceAuth';
import GoogleSignInButton from './GoogleSignInButton';

interface AdminAuthGateProps {
  onAuthenticated: (token: string, adminEmail: string) => void;
  onBackToPublic: () => void;
}

interface AdminStatusResponse {
  passcodeConfigured: boolean;
  hasClaimedPasscode: boolean;
  needsFirstRunSetup: boolean;
  googleAdminConfigured: boolean;
}

async function safeParseJson<T = Record<string, unknown>>(
  res: Response
): Promise<T | null> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export default function AdminAuthGate({
  onAuthenticated,
  onBackToPublic,
}: AdminAuthGateProps) {
  const [status, setStatus] = useState<AdminStatusResponse | null>(null);
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [statusWarning, setStatusWarning] = useState('');
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);

    fetch('/api/admin/status', { signal: controller.signal })
      .then(async (res) => {
        const data = await safeParseJson<AdminStatusResponse>(res);
        if (!res.ok || !data) {
          throw new Error(
            `Admin API returned HTTP ${res.status}. Ensure the latest backend deployment is live.`
          );
        }
        if (active) {
          setStatus(data);
          setStatusWarning('');
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setStatusWarning(
            err instanceof Error && err.name === 'AbortError'
              ? 'Admin status check timed out. You can still sign in below once the API responds.'
              : err instanceof Error
              ? err.message
              : 'Unable to check admin authentication status.'
          );
        }
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (active) setStatusLoaded(true);
      });

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, []);

  const handleGoogleAdminSignIn = async () => {
    setErrorMsg('');
    setIsGoogleLoading(true);
    try {
      const { idToken } = await googleSignIn();
      const res = await fetch('/api/admin/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const json = await safeParseJson<{
        token?: string;
        error?: string;
        admin?: { email?: string };
      }>(res);
      if (!json) {
        throw new Error(
          `Admin verification service returned an unexpected response (HTTP ${res.status}). Please use Admin Passcode or try again.`
        );
      }
      if (!res.ok || !json.token) {
        throw new Error(json.error || 'Access denied for this Google account.');
      }
      onAuthenticated(json.token, json.admin?.email || 'admin');
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Google admin verification failed.';
      setErrorMsg(msg);
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handlePasscodeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const isSetup = Boolean(status?.needsFirstRunSetup);
    if (isSetup && password.length < 8) {
      setErrorMsg('Admin password must be at least 8 characters.');
      return;
    }
    if (isSetup && password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setIsLoading(true);
    try {
      const endpoint = isSetup ? '/api/admin/setup' : '/api/admin/login';
      const bodyPayload = isSetup
        ? { password }
        : {
            email: adminEmailInput.trim() || undefined,
            password,
          };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const json = await safeParseJson<{
        token?: string;
        error?: string;
        admin?: { email?: string };
      }>(res);
      if (!json) {
        throw new Error(
          `Authentication service returned an unexpected response (HTTP ${res.status}).`
        );
      }
      if (!res.ok || !json.token) {
        throw new Error(json.error || 'Authentication failed.');
      }
      onAuthenticated(json.token, json.admin?.email || 'admin');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setErrorMsg(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full bg-white rounded-xl p-6 sm:p-8 card-shadow border border-slate-200">
        <div className="flex items-center justify-between mb-6">
          <button
            type="button"
            onClick={onBackToPublic}
            aria-label="Return to Public Registration Site"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Registration Site</span>
          </button>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Admin Only</span>
          </span>
        </div>

        <div className="text-center mb-6">
          <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-3">
            <ShieldCheck className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            EventCMS Admin Authentication
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Only authorized College Events Organizer administrators may view registrations or modify portal settings.
          </p>
        </div>

        {(errorMsg || statusWarning) && (
          <div
            role="alert"
            className="mb-5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700 leading-relaxed"
          >
            {errorMsg || statusWarning}
          </div>
        )}

        {/* Option 1: Authorized Admin Google Sign-In */}
        <div className="space-y-3">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider text-center">
            Authorized Organizer Google Account
          </p>
          <div className="flex justify-center">
            <GoogleSignInButton
              onClick={handleGoogleAdminSignIn}
              disabled={isGoogleLoading || isLoading}
              label={isGoogleLoading ? 'Verifying Admin...' : 'Sign in with Google'}
            />
          </div>
          <p className="text-[11px] text-slate-500 text-center leading-relaxed">
            If Google shows a &ldquo;Testing&rdquo; notice during sign-in, ensure your Google
            account is listed under Test Users in Google Cloud Console or use the Admin Passcode
            below.
          </p>
        </div>

        <div className="my-6 flex items-center gap-3">
          <div className="h-px bg-slate-200 flex-1" />
          <span className="text-xs font-semibold text-slate-400 uppercase">or</span>
          <div className="h-px bg-slate-200 flex-1" />
        </div>

        {/* Option 2: Server-Verified Admin Passcode / First-Run Setup */}
        {!statusLoaded ? (
          <div className="flex justify-center py-4 text-slate-500 text-sm">
            <Loader2 className="w-4 h-4 animate-spin mr-2" aria-hidden="true" />
            <span>Checking admin status...</span>
          </div>
        ) : (
          <form onSubmit={handlePasscodeSubmit} className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <KeyRound className="w-4 h-4 text-indigo-600" aria-hidden="true" />
              <span>
                {status?.needsFirstRunSetup
                  ? 'First-Run Admin Setup (Claim Admin Password)'
                  : 'Sign in with Admin Passcode'}
              </span>
            </div>

            {status?.needsFirstRunSetup && (
              <p className="text-xs text-slate-500 leading-relaxed">
                No admin passcode has been claimed yet. Set an initial administrator password
                (minimum 8 characters) to lock this portal.
              </p>
            )}

            {!status?.needsFirstRunSetup && (
              <div>
                <label
                  htmlFor="admin-email-login"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Admin Email <span className="text-slate-400 font-normal">(Optional for Master Passcode)</span>
                </label>
                <input
                  id="admin-email-login"
                  type="email"
                  placeholder="co-admin@college.edu"
                  value={adminEmailInput}
                  onChange={(e) => setAdminEmailInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="admin-password"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {status?.needsFirstRunSetup ? 'Create Admin Password' : 'Admin Password'}
              </label>
              <input
                id="admin-password"
                type="password"
                required
                minLength={status?.needsFirstRunSetup ? 8 : 1}
                placeholder="Enter admin password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>

            {status?.needsFirstRunSetup && (
              <div>
                <label
                  htmlFor="admin-password-confirm"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Confirm Admin Password
                </label>
                <input
                  id="admin-password-confirm"
                  type="password"
                  required
                  minLength={8}
                  placeholder="Re-enter admin password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading || isGoogleLoading}
              className="w-full inline-flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm px-4 py-2.5 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {isLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>
                {status?.needsFirstRunSetup ? 'Claim Admin & Enter CMS' : 'Unlock EventCMS'}
              </span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
