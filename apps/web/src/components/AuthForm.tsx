'use client';

import { FormEvent, useId, useState } from 'react';
import { Eye, EyeOff, Loader2, Sparkles } from 'lucide-react';
import { UserDTO } from '@meetmind/shared';
import { api, setAuthSession } from '@/lib/api';

interface AuthFormProps {
  onSuccess: (user: UserDTO) => void;
}

export function AuthForm({ onSuccess }: AuthFormProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const hintId = useId();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'register'
          ? await api.register({ name, email, password })
          : await api.login({ email, password });
      setAuthSession(res.token, res.user);
      onSuccess(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoLogin() {
    setError(null);
    setLoading(true);
    try {
      const res = await api.demoLogin();
      setAuthSession(res.token, res.user);
      onSuccess(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="surface-card rounded-2xl p-6 sm:p-8 shadow-lg max-w-md w-full">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            {mode === 'login' ? 'Sign in to MeetMind' : 'Create your workspace'}
          </h2>
          <p className="text-sm text-subtle mt-1">
            Open a link, record your call, share decisions in seconds.
          </p>
        </div>
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={handleDemoLogin}
        className="w-full mb-5 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors disabled:opacity-60"
      >
        <Sparkles className="h-4 w-4" aria-hidden="true" />
        <span>Launch Instant Demo Workspace</span>
      </button>

      <div className="relative my-5 text-center">
        <div className="absolute inset-0 flex items-center" aria-hidden="true">
          <div className="w-full border-t border-slate-200 dark:border-slate-800" />
        </div>
        <span className="relative px-3 text-xs uppercase tracking-wider text-subtle surface-card border-0">
          or continue with email
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === 'register' && (
          <div>
            <label htmlFor={nameId} className="block text-sm font-medium mb-1">
              Full name
            </label>
            <input
              id={nameId}
              name="name"
              type="text"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-base"
              placeholder="Aarav Sharma"
            />
          </div>
        )}

        <div>
          <label htmlFor={emailId} className="block text-sm font-medium mb-1">
            Work email
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            required
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-base"
            placeholder="lead@company.com"
          />
        </div>

        <div>
          <label htmlFor={passwordId} className="block text-sm font-medium mb-1">
            Password
          </label>
          <p id={hintId} className="text-xs text-subtle mb-1.5">
            Minimum 6 characters.
          </p>
          <div className="relative">
            <input
              id={passwordId}
              name="password"
              type={showPwd ? 'text' : 'password'}
              required
              minLength={6}
              aria-describedby={hintId}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 pr-11 text-base"
            />
            <button
              type="button"
              aria-pressed={showPwd}
              aria-label={showPwd ? 'Hide password' : 'Show password'}
              onClick={() => setShowPwd((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-subtle hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div aria-live="polite" className="min-h-[1.25rem]">
          {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          <span>{mode === 'login' ? 'Sign in' : 'Create account'}</span>
        </button>
      </form>

      <div className="mt-5 text-center text-sm text-subtle">
        {mode === 'login' ? (
          <>
            Need an account?{' '}
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              Sign up
            </button>
          </>
        ) : (
          <>
            Already have an account?{' '}
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              Sign in
            </button>
          </>
        )}
      </div>
    </div>
  );
}
