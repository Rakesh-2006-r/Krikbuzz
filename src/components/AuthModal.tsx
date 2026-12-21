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
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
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
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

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
              {mode === 'login' ? 'Sign in to Krikbuzz Live' : 'Create a fan account'}
            </h2>
            <p className="text-xs text-[#526059] mt-0.5">
              Unlock over predictions, live leaderboard ranking, and fan chat.
            </p>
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

        <div className="flex gap-1 p-1 bg-[#F1F3EE] rounded-lg" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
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
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
              mode === 'signup' ? 'bg-white text-[#111915] shadow-xs' : 'text-[#526059]'
            }`}
          >
            Sign up
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {mode === 'signup' && (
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

          <div className="space-y-1">
            <label htmlFor="auth-password" className="text-xs font-medium text-[#111915]">
              Password
            </label>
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
                : 'Creating account…'
              : mode === 'login'
                ? 'Sign in'
                : 'Create account'}
          </button>
        </form>

        <p className="text-[11px] text-[#526059] leading-relaxed border-t border-[#ECEFEA] pt-3">
          New sign-ups receive the standard fan role enforced server-side. Admin simulator access is
          restricted to authorized director accounts.
        </p>
      </div>
    </div>
  );
}
