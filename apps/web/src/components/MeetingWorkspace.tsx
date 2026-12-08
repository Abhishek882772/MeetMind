'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Highlighter,
  Languages,
  Mic,
  MonitorSpeaker,
  Pause,
  Play,
  Share2,
  Sparkles,
  Square,
} from 'lucide-react';
import {
  HighlightDTO,
  MeetingDTO,
  MeetingDetailDTO,
  MeetingNoteDTO,
  ShareLinkDTO,
  SpeakerDTO,
  TranscriptSegmentDTO,
  formatTimestamp,
} from '@meetmind/shared';
import { api } from '@/lib/api';
import { useMeetingRecorder } from '@/hooks/useMeetingRecorder';
import { AudioWaveform } from './AudioWaveform';
import { MeetingIntelligenceBoard } from './MeetingIntelligenceBoard';
import { ShareDialog } from './ShareDialog';
import { WebhookDialog } from './WebhookDialog';

interface MeetingWorkspaceProps {
  initialDetail: MeetingDetailDTO;
  initialSeekSeconds?: number | null;
  initialHighlightSegmentId?: string | null;
}

export function MeetingWorkspace({
  initialDetail,
  initialSeekSeconds,
  initialHighlightSegmentId,
}: MeetingWorkspaceProps) {
  const [meeting, setMeeting] = useState<MeetingDTO>(initialDetail.meeting);
  const [speakers, setSpeakers] = useState<SpeakerDTO[]>(initialDetail.speakers);
  const [segments, setSegments] = useState<TranscriptSegmentDTO[]>(initialDetail.segments);
  const [notes, setNotes] = useState<MeetingNoteDTO | null>(initialDetail.notes);
  const [highlights, setHighlights] = useState<HighlightDTO[]>(initialDetail.highlights);
  const [activeShare, setActiveShare] = useState<ShareLinkDTO | null>(initialDetail.activeShare || null);

  const [language, setLanguage] = useState(initialDetail.meeting.language || 'en');
  const [shareOpen, setShareOpen] = useState(false);
  const [webhookOpen, setWebhookOpen] = useState(false);
  const [highlightNote, setHighlightNote] = useState('');

  const langSelectId = useId();
  const hlInputId = useId();

  const handleSegmentFinal = useCallback((seg: TranscriptSegmentDTO) => {
    setSegments((prev) => (prev.some((s) => s.id === seg.id) ? prev : [...prev, seg]));
  }, []);

  const handleHighlightAdded = useCallback((hl: HighlightDTO) => {
    setHighlights((prev) => (prev.some((h) => h.id === hl.id) ? prev : [...prev, hl]));
  }, []);

  const handleCompleted = useCallback(
    async (payload: { meeting: MeetingDTO; notes: MeetingNoteDTO }) => {
      setMeeting(payload.meeting);
      setNotes(payload.notes);
      // Refresh full detail to ensure audioUrl & speakers are synced
      try {
        const fresh = await api.getMeeting(payload.meeting.id);
        setMeeting(fresh.meeting);
        setSpeakers(fresh.speakers);
        setSegments(fresh.segments);
        setNotes(fresh.notes);
        setHighlights(fresh.highlights);
      } catch {
        // ignore transient refresh error
      }
    },
    []
  );

  const recorder = useMeetingRecorder({
    meetingId: meeting.id,
    initialLanguage: language,
    onSegmentFinal: handleSegmentFinal,
    onSpeakersSync: setSpeakers,
    onHighlightAdded: handleHighlightAdded,
    onCompleted: handleCompleted,
  });

  // Keyboard shortcut: press H while recording to bookmark a highlight
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!recorder.isRecording) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key.toLowerCase() === 'h') {
        e.preventDefault();
        void recorder.addHighlight('Bookmarked moment');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [recorder]);

  const audioUrl = meeting.hasAudio ? api.getAuthorizedAudioUrl(meeting.id) : null;

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="surface-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-subtle hover:text-indigo-600 dark:hover:text-indigo-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>All Meetings</span>
            </Link>
            <h1 className="text-2xl font-bold tracking-tight">{meeting.title}</h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ${
                  recorder.isRecording || recorder.isDemoRunning
                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                    : meeting.status === 'completed'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'surface-muted'
                }`}
              >
                {recorder.isRecording || recorder.isDemoRunning ? (
                  <>
                    <span className="h-2 w-2 rounded-full bg-rose-500 animate-ping" aria-hidden="true" />
                    <span>LIVE · {formatTimestamp(recorder.elapsedSeconds)}</span>
                  </>
                ) : (
                  <span>
                    {meeting.status.toUpperCase()}
                    {meeting.durationSeconds > 0 ? ` · ${formatTimestamp(meeting.durationSeconds)}` : ''}
                  </span>
                )}
              </span>

              {recorder.latencyMs !== null && (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-emerald-700 dark:text-emerald-300">
                  Stream lag: {recorder.latencyMs}ms
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label htmlFor={langSelectId} className="visually-hidden">
                Transcription language
              </label>
              <Languages className="h-4 w-4 text-subtle" aria-hidden="true" />
              <select
                id={langSelectId}
                disabled={recorder.isRecording || recorder.isDemoRunning}
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="en">English (en)</option>
                <option value="hi">Hindi (hi)</option>
                <option value="hinglish">Hinglish (hi/en)</option>
                <option value="es">Spanish (es)</option>
                <option value="auto">Auto-detect (Multi)</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              <span>{activeShare?.isActive ? 'Shared Link Active' : 'Share Notes'}</span>
            </button>
          </div>
        </div>

        {/* Recording Controls */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
          {!recorder.isRecording && !recorder.isDemoRunning ? (
            <>
              <button
                type="button"
                disabled={recorder.isProcessing}
                onClick={() => void recorder.startRecording({ captureMic: true, captureTab: false, language })}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
                <span>Record Microphone</span>
              </button>

              <button
                type="button"
                disabled={recorder.isProcessing}
                onClick={() => void recorder.startRecording({ captureMic: false, captureTab: true, language })}
                className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2.5 text-sm font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-60"
              >
                <MonitorSpeaker className="h-4 w-4" aria-hidden="true" />
                <span>Record Tab (YouTube / Call)</span>
              </button>

              <button
                type="button"
                disabled={recorder.isProcessing}
                onClick={() => void recorder.startRecording({ captureMic: true, captureTab: true, language })}
                className="inline-flex items-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-2.5 text-sm font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-60"
              >
                <MonitorSpeaker className="h-4 w-4" aria-hidden="true" />
                <span>Record Mic + Shared Tab</span>
              </button>

              <button
                type="button"
                disabled={recorder.isProcessing}
                onClick={() => recorder.runShowcaseDemo(language)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4 text-amber-500" aria-hidden="true" />
                <span>Run 2-Person Demo</span>
              </button>
            </>
          ) : (
            <>
              {recorder.isRecording && (
                <>
                  {!recorder.tabActive && (
                    <button
                      type="button"
                      onClick={() => void recorder.addTabSource()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <MonitorSpeaker className="h-4 w-4" aria-hidden="true" />
                      <span>Add Tab Audio</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={recorder.togglePause}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {recorder.isPaused ? (
                      <>
                        <Play className="h-4 w-4" aria-hidden="true" />
                        <span>Resume</span>
                      </>
                    ) : (
                      <>
                        <Pause className="h-4 w-4" aria-hidden="true" />
                        <span>Pause</span>
                      </>
                    )}
                  </button>
                </>
              )}

              <div className="flex items-center gap-1.5">
                <label htmlFor={hlInputId} className="visually-hidden">
                  Highlight note
                </label>
                <input
                  id={hlInputId}
                  type="text"
                  value={highlightNote}
                  onChange={(e) => setHighlightNote(e.target.value)}
                  placeholder="Optional highlight note (shortcut: H)"
                  className="w-52 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    void recorder.addHighlight(highlightNote || 'Key moment');
                    setHighlightNote('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                >
                  <Highlighter className="h-4 w-4" aria-hidden="true" />
                  <span>Highlight</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => void recorder.stopRecording()}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 ml-auto"
              >
                <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>Stop &amp; Generate Notes</span>
              </button>
            </>
          )}
        </div>

        {/* Live Waveform Indicators */}
        {recorder.isRecording && (
          <div className="flex flex-wrap items-center gap-3">
            <AudioWaveform
              label="Mic (You)"
              active={recorder.micActive && !recorder.isPaused}
              level={recorder.micLevel}
              accentClass="bg-indigo-500"
            />
            <AudioWaveform
              label="Tab Audio"
              active={recorder.tabActive && !recorder.isPaused}
              level={recorder.tabLevel}
              accentClass="bg-cyan-500"
            />
          </div>
        )}

        {/* Live Notices */}
        <div aria-live="polite" className="space-y-1">
          {recorder.error && (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-600 dark:text-rose-400">
              {recorder.error}
            </p>
          )}
          {recorder.warning && (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-700 dark:text-amber-300">
              {recorder.warning}
            </p>
          )}
        </div>
      </div>

      <MeetingIntelligenceBoard
        segments={segments}
        speakers={speakers}
        notes={notes}
        highlights={highlights}
        partialEvent={recorder.partialEvent}
        audioUrl={audioUrl}
        initialSeekSeconds={initialSeekSeconds}
        initialHighlightSegmentId={initialHighlightSegmentId}
        isProcessing={recorder.isProcessing}
        onRenameSpeaker={recorder.renameSpeaker}
        onOpenWebhook={() => setWebhookOpen(true)}
      />

      <ShareDialog
        open={shareOpen}
        meetingId={meeting.id}
        activeShare={activeShare}
        onClose={() => setShareOpen(false)}
        onUpdated={setActiveShare}
      />

      <WebhookDialog
        open={webhookOpen}
        meetingId={meeting.id}
        actionItems={notes?.actionItems || []}
        onClose={() => setWebhookOpen(false)}
        onExported={(updatedNotes) => setNotes(updatedNotes)}
      />
    </div>
  );
}
