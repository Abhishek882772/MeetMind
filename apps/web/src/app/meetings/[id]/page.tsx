'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { MeetingDetailDTO, SystemCapabilities, UserDTO } from '@meetmind/shared';
import { api, clearAuthSession, getStoredToken, getStoredUser } from '@/lib/api';
import { MeetingWorkspace } from '@/components/MeetingWorkspace';
import { Navbar } from '@/components/Navbar';

export default function MeetingDetailPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();

  const [user, setUser] = useState<UserDTO | null>(null);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [detail, setDetail] = useState<MeetingDetailDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const seekParam = searchParams.get('t');
  const segParam = searchParams.get('seg');
  const initialSeekSeconds = seekParam ? Number(seekParam) : null;

  useEffect(() => {
    void api.getCapabilities().then(setCapabilities).catch(() => null);
    const token = getStoredToken();
    const storedUser = getStoredUser();
    if (!token || !storedUser) {
      router.replace('/');
      return;
    }
    setUser(storedUser);

    void api
      .getMeeting(params.id)
      .then(setDetail)
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [params.id, router]);

  function handleLogout() {
    clearAuthSession();
    router.replace('/');
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} capabilities={capabilities} onLogout={handleLogout} />
      <main id="main-content" tabIndex={-1} className="flex-1 mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
        {loading ? (
          <div className="py-24 text-center text-sm text-subtle">Loading meeting studio…</div>
        ) : error || !detail ? (
          <div className="surface-card rounded-2xl p-8 text-center max-w-lg mx-auto space-y-3">
            <h1 className="text-lg font-bold">Unable to open meeting</h1>
            <p className="text-sm text-subtle">{error || 'Meeting not found'}</p>
            <Link
              href="/"
              className="inline-block rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
            >
              Back to Dashboard
            </Link>
          </div>
        ) : (
          <MeetingWorkspace
            initialDetail={detail}
            initialSeekSeconds={Number.isFinite(initialSeekSeconds) ? initialSeekSeconds : null}
            initialHighlightSegmentId={segParam}
          />
        )}
      </main>
    </div>
  );
}
