'use client';

import Link from 'next/link';
import { LogOut, Sparkles } from 'lucide-react';
import { SystemCapabilities, UserDTO } from '@meetmind/shared';

interface NavbarProps {
  user: UserDTO | null;
  capabilities?: SystemCapabilities | null;
  onLogout?: () => void;
}

export function Navbar({ user, capabilities, onLogout }: NavbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-lg">
              Meet<span className="text-indigo-600 dark:text-indigo-400">Mind</span>
            </span>
          </Link>
          {capabilities && (
            <div className="hidden md:flex items-center gap-1.5 text-xs text-subtle">
              <span className="rounded-full border border-slate-200 dark:border-slate-800 px-2.5 py-0.5">
                STT:{' '}
                {capabilities.sttProvider === 'deepgram'
                  ? 'Deepgram Live'
                  : capabilities.sttProvider === 'gemini-chunked-and-web-speech'
                    ? 'Gemini Tab + Web Speech'
                    : 'Web Speech + Demo'}
              </span>
              <span className="rounded-full border border-slate-200 dark:border-slate-800 px-2.5 py-0.5">
                AI: {capabilities.llmProvider}
              </span>
              <span className="rounded-full border border-slate-200 dark:border-slate-800 px-2.5 py-0.5">
                DB: {capabilities.database}
              </span>
            </div>
          )}
        </div>

        <nav aria-label="Primary" className="flex items-center gap-3">
          {user ? (
            <>
              <span className="hidden sm:inline text-sm text-subtle">{user.name}</span>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              )}
            </>
          ) : (
            <span className="text-xs font-medium text-subtle">Zero-install browser intelligence</span>
          )}
        </nav>
      </div>
    </header>
  );
}
