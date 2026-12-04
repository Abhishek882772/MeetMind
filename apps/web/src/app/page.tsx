'use client';

import { FormEvent, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Brain,
  Clock,
  Mic,
  Plus,
  Search,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  MeetingDTO,
  MeetingMemoryAnswer,
  SystemCapabilities,
  UserDTO,
  formatTimestamp,
} from '@meetmind/shared';
import { api, clearAuthSession, getStoredToken, getStoredUser } from '@/lib/api';
import { AuthForm } from '@/components/AuthForm';
import { Navbar } from '@/components/Navbar';

export default function HomePage() {
  const router = useRouter();
  const [user, setUser] = useState<UserDTO | null>(null);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [meetings, setMeetings] = useState<MeetingDTO[]>([]);
  const [loading, setLoading] = useState(true);

  const [newTitle, setNewTitle] = useState('');
  const [newLang, setNewLang] = useState('en');
  const [creating, setCreating] = useState(false);

  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [memoryAnswer, setMemoryAnswer] = useState<MeetingMemoryAnswer | null>(null);
  const [memoryError, setMemoryError] = useState<string | null>(null);

  const titleInputId = useId();
  const langInputId = useId();
  const askInputId = useId();

  useEffect(() => {
    void api.getCapabilities().then(setCapabilities).catch(() => null);
    const token = getStoredToken();
    const storedUser = getStoredUser();
    if (!token || !storedUser) {
      setLoading(false);
      return;
    }

    setUser(storedUser);
    void api
      .listMeetings()
      .then((res) => setMeetings(res.meetings))
      .catch(() => {
        clearAuthSession();
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleAuthenticated(authedUser: UserDTO) {
    setUser(authedUser);
    setLoading(true);
    try {
      const res = await api.listMeetings();
      setMeetings(res.meetings);
    } finally {
      setLoading(false);
    }
  }

  function handleLogout() {
    clearAuthSession();
    setUser(null);
    setMeetings([]);
    setMemoryAnswer(null);
  }

  async function handleCreateMeeting(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await api.createMeeting({
        title: newTitle.trim() || undefined,
        language: newLang,
      });
      router.push(`/meetings/${res.meeting.id}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    await api.deleteMeeting(id);
    setMeetings((prev) => prev.filter((m) => m.id !== id));
  }

  async function handleAsk(e: FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setAsking(true);
    setMemoryError(null);
    try {
      const ans = await api.askMeetings(question.trim());
      setMemoryAnswer(ans);
    } catch (err) {
      setMemoryError((err as Error).message);
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} capabilities={capabilities} onLogout={handleLogout} />

      <main id="main-content" tabIndex={-1} className="flex-1 mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
        {loading ? (
          <div className="py-24 text-center text-sm text-subtle">Loading MeetMind workspace…</div>
        ) : !user ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center py-6 sm:py-12">
            <div className="lg:col-span-7 space-y-6">
              <span className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Browser-first AI Meeting Intelligence · Zero Install</span>
              </span>

              <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.1]">
                From live conversations to{' '}
                <span className="text-indigo-600 dark:text-indigo-400">traceable decisions</span>.
              </h1>

              <p className="text-base sm:text-lg text-subtle max-w-2xl leading-relaxed">
                Open a link, capture your microphone and shared browser tab, stream live speaker-attributed
                transcripts under 2 seconds, and share clean notes before your next call starts.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                <div className="surface-card rounded-2xl p-4 space-y-1.5">
                  <Mic className="h-5 w-5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                  <h2 className="text-sm font-bold">Dual-Channel Capture</h2>
                  <p className="text-xs text-subtle">
                    Separates local Mic (&ldquo;You&rdquo;) from Tab audio (&ldquo;Speaker 1..N&rdquo;) for cleaner attribution.
                  </p>
                </div>
                <div className="surface-card rounded-2xl p-4 space-y-1.5">
                  <Brain className="h-5 w-5 text-emerald-500" aria-hidden="true" />
                  <h2 className="text-sm font-bold">Decision Traceability</h2>
                  <p className="text-xs text-subtle">
                    Every decision &amp; action item links straight back to its exact transcript timestamp &amp; audio moment.
                  </p>
                </div>
                <div className="surface-card rounded-2xl p-4 space-y-1.5">
                  <Share2 className="h-5 w-5 text-cyan-500" aria-hidden="true" />
                  <h2 className="text-sm font-bold">Instant Read-Only Links</h2>
                  <p className="text-xs text-subtle">
                    Share structured outcomes with teammates without forcing anyone to create an account.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              <AuthForm onSuccess={handleAuthenticated} />
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Meeting Intelligence Hub</h1>
                <p className="text-sm text-subtle mt-1">
                  Start a live recording session, review traceable decisions, or query your Meeting Memory.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* New Meeting Card */}
              <section aria-labelledby="new-meeting-heading" className="lg:col-span-5 surface-card rounded-2xl p-5">
                <h2 id="new-meeting-heading" className="text-base font-bold mb-3 flex items-center gap-2">
                  <Plus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                  <span>Start a New Meeting</span>
                </h2>
                <form onSubmit={handleCreateMeeting} className="space-y-3">
                  <div>
                    <label htmlFor={titleInputId} className="block text-xs font-medium text-subtle mb-1">
                      Meeting title (optional)
                    </label>
                    <input
                      id={titleInputId}
                      type="text"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="e.g., Q4 Dashboard Launch & Pricing"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor={langInputId} className="block text-xs font-medium text-subtle mb-1">
                      Primary language
                    </label>
                    <select
                      id={langInputId}
                      value={newLang}
                      onChange={(e) => setNewLang(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
                    >
                      <option value="en">English (en)</option>
                      <option value="hi">Hindi (hi)</option>
                      <option value="hinglish">Hinglish (hi/en)</option>
                      <option value="es">Spanish (es)</option>
                      <option value="auto">Auto-detect (Multi)</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={creating}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
                  >
                    <Mic className="h-4 w-4" aria-hidden="true" />
                    <span>{creating ? 'Creating room…' : 'Open Recording Studio'}</span>
                  </button>
                </form>
              </section>

              {/* Meeting Memory: Ask Your Meetings */}
              <section aria-labelledby="memory-heading" className="lg:col-span-7 surface-card rounded-2xl p-5 flex flex-col justify-between">
                <div>
                  <h2 id="memory-heading" className="text-base font-bold mb-1 flex items-center gap-2">
                    <Brain className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                    <span>Meeting Memory — Ask Past Calls</span>
                  </h2>
                  <p className="text-xs text-subtle mb-3">
                    Search across all finalized transcripts and jump straight to the supporting speaker &amp; timestamp.
                  </p>

                  <search>
                    <form onSubmit={handleAsk} className="flex flex-col sm:flex-row gap-2">
                      <label htmlFor={askInputId} className="visually-hidden">
                        Ask a question across past meetings
                      </label>
                      <input
                        id={askInputId}
                        type="search"
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        placeholder='Try: "What did we decide on pricing?"'
                        className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={asking}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
                      >
                        <Search className="h-4 w-4" aria-hidden="true" />
                        <span>{asking ? 'Searching…' : 'Ask'}</span>
                      </button>
                    </form>
                  </search>
                </div>

                <div className="mt-4" aria-live="polite">
                  {memoryError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400">{memoryError}</p>
                  )}
                  {memoryAnswer && (
                    <div className="rounded-xl surface-muted p-4 space-y-3">
                      <p className="text-sm font-medium leading-relaxed">{memoryAnswer.answer}</p>
                      {memoryAnswer.citations.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] uppercase tracking-wider font-semibold text-subtle">
                            Grounded Citations
                          </p>
                          <ul className="space-y-1.5">
                            {memoryAnswer.citations.map((cit) => (
                              <li key={cit.segmentId}>
                                <Link
                                  href={`/meetings/${cit.meetingId}?t=${Math.floor(cit.timestamp)}&seg=${cit.segmentId}`}
                                  className="block rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs hover:border-indigo-500 transition-colors"
                                >
                                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                                    {cit.meetingTitle} · {formatTimestamp(cit.timestamp)} · {cit.speakerName}
                                  </span>
                                  <span className="block text-subtle mt-0.5 line-clamp-1">
                                    &ldquo;{cit.quote}&rdquo;
                                  </span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>
            </div>

            {/* Meetings History */}
            <section aria-labelledby="history-heading" className="surface-card rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 id="history-heading" className="text-base font-bold">
                  Your Meetings ({meetings.length})
                </h2>
              </div>

              {meetings.length === 0 ? (
                <div className="py-12 text-center text-sm text-subtle">
                  <p>No meetings recorded yet.</p>
                  <p className="text-xs mt-1">
                    Create a meeting above and try &ldquo;Run 2-Person Demo&rdquo; or record your microphone and tab audio.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                  {meetings.map((m) => (
                    <li key={m.id} className="py-3.5 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1">
                        <Link
                          href={`/meetings/${m.id}`}
                          className="text-sm font-semibold hover:text-indigo-600 dark:hover:text-indigo-400 inline-flex items-center gap-1.5"
                        >
                          <span>{m.title}</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-subtle">
                          <span>{new Date(m.createdAt).toLocaleString()}</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatTimestamp(m.durationSeconds)}
                          </span>
                          <span className="uppercase font-medium">{m.status}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <Link
                          href={`/meetings/${m.id}`}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Open
                        </Link>
                        <button
                          type="button"
                          aria-label={`Delete ${m.title}`}
                          onClick={() => void handleDelete(m.id)}
                          className="rounded-lg p-1.5 text-subtle hover:text-rose-600 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
