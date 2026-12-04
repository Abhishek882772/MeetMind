'use client';

import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import { ActionItem, MeetingNoteDTO } from '@meetmind/shared';
import { api } from '@/lib/api';

interface WebhookDialogProps {
  open: boolean;
  meetingId: string;
  actionItems: ActionItem[];
  onClose: () => void;
  onExported: (notes: MeetingNoteDTO) => void;
}

export function WebhookDialog({ open, meetingId, actionItems, onClose, onExported }: WebhookDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const targetId = useId();
  const urlId = useId();

  const [target, setTarget] = useState<'jira' | 'azure-devops' | 'generic'>('jira');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.exportWebhook(meetingId, {
        webhookUrl,
        target,
        itemIds: actionItems.map((a) => a.id),
      });
      setStatusMsg(`Exported ${res.result.exportedCount} action item(s) to ${target} (HTTP ${res.result.webhookStatus}).`);
      onExported(res.notes);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <dialog ref={dialogRef} aria-labelledby={titleId} onClose={onClose} className="p-0">
      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 id={titleId} className="text-lg font-bold">
              Export Action Items via Webhook
            </h1>
            <p className="text-sm text-subtle mt-1">
              Dispatch {actionItems.length} extracted action item(s) with timestamps and quotes to Jira, Azure DevOps, or any automation webhook.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close webhook dialog"
            onClick={() => dialogRef.current?.close()}
            className="rounded-lg p-1.5 text-subtle hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div>
          <label htmlFor={targetId} className="block text-sm font-medium mb-1">
            Payload format
          </label>
          <select
            id={targetId}
            value={target}
            onChange={(e) => setTarget(e.target.value as 'jira' | 'azure-devops' | 'generic')}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
          >
            <option value="jira">Jira Issue Webhook</option>
            <option value="azure-devops">Azure DevOps Work Item Webhook</option>
            <option value="generic">Generic JSON Webhook (n8n / Zapier / Slack)</option>
          </select>
        </div>

        <div>
          <label htmlFor={urlId} className="block text-sm font-medium mb-1">
            Webhook endpoint URL
          </label>
          <input
            id={urlId}
            type="url"
            required
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="https://hooks.example.com/services/..."
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
          />
        </div>

        <div aria-live="polite">
          {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          {statusMsg && <p className="text-sm text-emerald-600 dark:text-emerald-400">{statusMsg}</p>}
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium"
          >
            Close
          </button>
          <button
            type="submit"
            disabled={loading || actionItems.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>{loading ? 'Sending...' : 'Send Action Items'}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
