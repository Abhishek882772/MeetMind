'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Clock, Lock, Sparkles } from 'lucide-react';
import { SharedMeetingPayload, formatTimestamp } from '@meetmind/shared';
import { API_BASE, api } from '@/lib/api';
import { MeetingIntelligenceBoard } from '@/components/MeetingIntelligenceBoard';

export default function SharedMeetingPage() {
  const params = useParams<{ token: string }>();
  const [payload, setPayload] = useState<SharedMeetingPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void api
      .getSharedMeeting(params.token)
      .then(setPayload)
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [params.token]);

  const audioUrl = payload?.audioUrl ? `${API_BASE}${payload.audioUrl}` : null;

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>MeetMind</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-800 px-3 py-1 text-xs font-medium text-subtle">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Read-only shared intelligence</span>
          </span>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
        {loading ? (
          <div className="py-24 text-center text-sm text-subtle">Loading shared meeting notes…</div>
        ) : error || !payload ? (
          <div className="surface-card rounded-2xl p-8 max-w-lg mx-auto text-center space-y-3">
            <h1 className="text-xl font-bold">Link Unavailable</h1>
            <p className="text-sm text-subtle">
              {error || 'This shared meeting link is invalid, expired, or has been revoked.'}
            </p>
            <Link
              href="/"
              className="inline-block rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
            >
              Open MeetMind
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="surface-card rounded-2xl p-5 space-y-2">
              <h1 className="text-2xl font-bold tracking-tight">{payload.meeting.title}</h1>
              <div className="flex flex-wrap items-center gap-3 text-xs text-subtle">
                {payload.meeting.startedAt && (
                  <span>{new Date(payload.meeting.startedAt).toLocaleString()}</span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  {formatTimestamp(payload.meeting.durationSeconds)}
                </span>
                <span className="uppercase">{payload.meeting.language}</span>
              </div>
            </div>

            <MeetingIntelligenceBoard
              segments={payload.segments}
              speakers={payload.speakers}
              notes={payload.notes}
              highlights={payload.highlights}
              audioUrl={audioUrl}
              readOnly
            />
          </div>
        )}
      </main>
    </div>
  );
}
