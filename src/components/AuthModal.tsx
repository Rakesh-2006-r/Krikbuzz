import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, ApiError, setStoredToken } from '../lib/api';
import type { PublicUser } from '../lib/types';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: PublicUser) => void;
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'reset'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [devCodePreview, setDevCodePreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const switchMode = (next: 'login' | 'signup' | 'forgot' | 'reset', keepInfo = false) => {
    setMode(next);
    setError(null);
    if (!keepInfo) {
      setInfoMessage(null);
    }
    if (next === 'login' || next === 'signup') {
      setDevCodePreview(null);
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'forgot') {
      if (!email.trim() || name.trim().length < 2) {
        setError('Please enter both your email address and display name.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.forgotPassword({ email: email.trim(), name: name.trim() });
        setInfoMessage(res.message);
        setDevCodePreview(res.resetCode ?? null);
        setResetCode(res.resetCode ?? '');
        setMode('reset');
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Could not request a reset code.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (!email.trim() || !/^\d{6}$/.test(resetCode.trim())) {
        setError('Enter your email and the 6-digit reset code.');
        return;
      }
      if (newPassword.length < 6) {
        setError('New password must be at least 6 characters.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('New passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.resetPassword({
          email: email.trim(),
          code: resetCode.trim(),
          newPassword,
        });
        setPassword('');
        setResetCode('');
        setNewPassword('');
        setConfirmPassword('');
        setDevCodePreview(null);
        setInfoMessage(res.message);
        setMode('login');
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Could not reset password.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!email.trim() || !password) {
      setError('Please enter both email and password.');
      return;
    }
    if (mode === 'signup' && name.trim().length < 2) {
      setError('Please enter your display name (at least 2 characters).');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const res =
        mode === 'signup'
          ? await api.signup({ email: email.trim(), password, name: name.trim() })
          : await api.login({ email: email.trim(), password });
      setStoredToken(res.token);
      onAuthenticated(res.user);
      setPassword('');
      setInfoMessage(null);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const title =
    mode === 'login'
      ? 'Sign in to Krikbuzz Live'
      : mode === 'signup'
        ? 'Create a fan account'
        : mode === 'forgot'
          ? 'Forgot password'
          : 'Reset your password';

  const subtitle =
    mode === 'forgot'
      ? 'Verify your email and display name to get a one-time 6-digit reset code.'
      : mode === 'reset'
        ? 'Enter your 6-digit code and choose a new password.'
        : 'Unlock over predictions, live leaderboard ranking, and fan chat.';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#E1E4DF] p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-semibold text-[#111915]">
              {title}
            </h2>
            <p className="text-xs text-[#526059] mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-2 -mr-2 -mt-2 text-[#526059] hover:text-[#111915] rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {(mode === 'login' || mode === 'signup') && (
          <div className="flex gap-1 p-1 bg-[#F1F3EE] rounded-lg" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                mode === 'login' ? 'bg-white text-[#111915] shadow-xs' : 'text-[#526059]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                mode === 'signup' ? 'bg-white text-[#111915] shadow-xs' : 'text-[#526059]'
              }`}
            >
              Sign up
            </button>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {infoMessage && (
            <div
              role="status"
              className="rounded-xl bg-[#ECFDF3] border border-[#BBF7D0] px-3.5 py-2.5 text-xs text-[#166534] space-y-1"
            >
              <p>{infoMessage}</p>
              {devCodePreview && (
                <p className="text-[#14532D]">
                  One-time reset code:{' '}
                  <span className="font-mono font-bold tracking-wider">{devCodePreview}</span>
                </p>
              )}
            </div>
          )}

          {(mode === 'signup' || mode === 'forgot') && (
            <div className="space-y-1">
              <label htmlFor="auth-name" className="text-xs font-medium text-[#111915]">
                Display name
              </label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Arjun Verma"
                className="w-full h-11 px-3.5 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915] focus:outline-none focus:ring-2 focus:ring-[#0E1F19]/25 focus:border-[#0E1F19]"
              />
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="auth-email" className="text-xs font-medium text-[#111915]">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="w-full h-11 px-3.5 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915] focus:outline-none focus:ring-2 focus:ring-[#0E1F19]/25 focus:border-[#0E1F19]"
            />
          </div>

          {(mode === 'login' || mode === 'signup') && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="text-xs font-medium text-[#111915]">
                  Password
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-medium text-[#0E1F19] hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signup' ? 'At least 6 characters' : 'Enter password'}
                className="w-full h-11 px-3.5 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915] focus:outline-none focus:ring-2 focus:ring-[#0E1F19]/25 focus:border-[#0E1F19]"
              />
            </div>
          )}

          {mode === 'reset' && (
            <>
              <div className="space-y-1">
                <label htmlFor="auth-reset-code" className="text-xs font-medium text-[#111915]">
                  6-digit reset code
                </label>
                <input
                  id="auth-reset-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="w-full h-11 px-3.5 text-sm font-mono tracking-widest bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915] focus:outline-none focus:ring-2 focus:ring-[#0E1F19]/25 focus:border-[#0E1F19]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="auth-new-password" className="text-xs font-medium text-[#111915]">
                  New password
                </label>
                <input
                  id="auth-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full h-11 px-3.5 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915] focus:outline-none focus:ring-2 focus:ring-[#0E1F19]/25 focus:border-[#0E1F19]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="auth-confirm-password" className="text-xs font-medium text-[#111915]">
                  Confirm new password
                </label>
                <input
                  id="auth-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full h-11 px-3.5 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915] focus:outline-none focus:ring-2 focus:ring-[#0E1F19]/25 focus:border-[#0E1F19]"
                />
              </div>
            </>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-[#B91C1C]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-xl bg-[#0E1F19] text-white text-sm font-semibold hover:bg-[#162E25] disabled:opacity-60 transition-colors"
          >
            {submitting
              ? mode === 'login'
                ? 'Signing in…'
                : mode === 'signup'
                  ? 'Creating account…'
                  : mode === 'forgot'
                    ? 'Sending code…'
                    : 'Updating password…'
              : mode === 'login'
                ? 'Sign in'
                : mode === 'signup'
                  ? 'Create account'
                  : mode === 'forgot'
                    ? 'Send reset code'
                    : 'Update password'}
          </button>

          {(mode === 'forgot' || mode === 'reset') && (
            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-medium text-[#526059] hover:text-[#111915]"
              >
                Back to sign in
              </button>
              {mode === 'reset' && (
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="font-medium text-[#0E1F19] hover:underline"
                >
                  Request a new code
                </button>
              )}
            </div>
          )}
        </form>

        <p className="text-[11px] text-[#526059] leading-relaxed border-t border-[#ECEFEA] pt-3">
          {mode === 'forgot' || mode === 'reset'
            ? 'Reset codes expire after 10 minutes, work once, and apply to fan accounts only. Admin credentials are managed via server secrets.'
            : 'New sign-ups receive the standard fan role enforced server-side. Admin simulator access is restricted to authorized director accounts.'}
        </p>
      </div>
    </div>
  );
}
