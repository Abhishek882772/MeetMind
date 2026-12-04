'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, Link2, ShieldOff, X } from 'lucide-react';
import { ShareLinkDTO } from '@meetmind/shared';
import { api } from '@/lib/api';

interface ShareDialogProps {
  open: boolean;
  meetingId: string;
  activeShare: ShareLinkDTO | null;
  onClose: () => void;
  onUpdated: (share: ShareLinkDTO | null) => void;
}

export function ShareDialog({ open, meetingId, activeShare, onClose, onUpdated }: ShareDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const audioCheckId = useId();
  const expiryId = useId();

  const [includeAudio, setIncludeAudio] = useState(false);
  const [expiresHours, setExpiresHours] = useState<string>('168');
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  async function handleGenerate() {
    setLoading(true);
    setError(null);
    try {
      const hours = expiresHours === 'never' ? null : Number(expiresHours);
      const res = await api.createShare(meetingId, {
        includeAudio,
        expiresInHours: hours,
      });
      const fullUrl = `${window.location.origin}${res.sharePath}`;
      setShareUrl(fullUrl);
      onUpdated(res.share);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRevoke() {
    setLoading(true);
    setError(null);
    try {
      await api.revokeShare(meetingId);
      setShareUrl(null);
      onUpdated(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy() {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="p-0"
    >
      <div className="p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 id={titleId} className="text-lg font-bold">
              Share Read-Only Meeting Notes
            </h1>
            <p className="text-sm text-subtle mt-1">
              Anyone with this link can view the summary, traceable decisions, and transcript without signing in.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close share dialog"
            onClick={() => dialogRef.current?.close()}
            className="rounded-lg p-1.5 text-subtle hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <input
              id={audioCheckId}
              type="checkbox"
              checked={includeAudio}
              onChange={(e) => setIncludeAudio(e.target.checked)}
              className="mt-1 h-4 w-4 rounded"
            />
            <label htmlFor={audioCheckId} className="text-sm">
              <span className="font-medium block">Include recording playback</span>
              <span className="text-subtle text-xs">
                Off by default to keep raw voice audio private unless explicitly shared.
              </span>
            </label>
          </div>

          <div>
            <label htmlFor={expiryId} className="block text-sm font-medium mb-1">
              Link expiration
            </label>
            <select
              id={expiryId}
              value={expiresHours}
              onChange={(e) => setExpiresHours(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            >
              <option value="24">24 hours</option>
              <option value="168">7 days</option>
              <option value="720">30 days</option>
              <option value="never">Never expires (until revoked)</option>
            </select>
          </div>
        </div>

        {shareUrl && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2">
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              Active Read-Only Share Link
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                aria-label="Generated share link"
                value={shareUrl}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        )}

        {!shareUrl && activeShare?.isActive && (
          <p className="text-xs text-subtle rounded-lg surface-muted p-2.5">
            An active share token already exists (stored securely as a SHA-256 hash). Generating a new link rotates the token.
          </p>
        )}

        <div aria-live="polite">
          {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          {activeShare?.isActive ? (
            <button
              type="button"
              disabled={loading}
              onClick={handleRevoke}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-800 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
            >
              <ShieldOff className="h-4 w-4" aria-hidden="true" />
              <span>Revoke link</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Done
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleGenerate}
              autoFocus
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              <Link2 className="h-4 w-4" aria-hidden="true" />
              <span>{shareUrl || activeShare?.isActive ? 'Rotate & Copy Link' : 'Create Share Link'}</span>
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
