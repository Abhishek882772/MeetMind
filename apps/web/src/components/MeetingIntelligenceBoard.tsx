'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Clock,
  Edit3,
  Highlighter,
  ListChecks,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  HighlightDTO,
  LiveTranscriptEvent,
  MeetingNoteDTO,
  SpeakerDTO,
  TranscriptSegmentDTO,
  formatTimestamp,
} from '@meetmind/shared';

interface MeetingIntelligenceBoardProps {
  segments: TranscriptSegmentDTO[];
  speakers: SpeakerDTO[];
  notes: MeetingNoteDTO | null;
  highlights: HighlightDTO[];
  partialEvent?: LiveTranscriptEvent | null;
  audioUrl?: string | null;
  initialSeekSeconds?: number | null;
  initialHighlightSegmentId?: string | null;
  isProcessing?: boolean;
  readOnly?: boolean;
  onRenameSpeaker?: (speakerKey: string, displayName: string) => Promise<void>;
  onOpenWebhook?: () => void;
}

export function MeetingIntelligenceBoard({
  segments,
  speakers,
  notes,
  highlights,
  partialEvent,
  audioUrl,
  initialSeekSeconds,
  initialHighlightSegmentId,
  isProcessing = false,
  readOnly = false,
  onRenameSpeaker,
  onOpenWebhook,
}: MeetingIntelligenceBoardProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const segmentRefs = useRef<Record<string, HTMLLIElement | null>>({});
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  const [focusedSegmentId, setFocusedSegmentId] = useState<string | null>(initialHighlightSegmentId || null);
  const [editingSpeakerKey, setEditingSpeakerKey] = useState<string | null>(null);
  const [speakerDraft, setSpeakerDraft] = useState('');

  const speakerMap = new Map(speakers.map((s) => [s.speakerKey, s]));

  // Auto-scroll live transcript when new finalized segments arrive during recording
  useEffect(() => {
    if (!initialHighlightSegmentId && partialEvent) {
      transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [segments.length, partialEvent, initialHighlightSegmentId]);

  // Handle deep-link ?t=<sec>&seg=<id>
  useEffect(() => {
    if (initialHighlightSegmentId && segmentRefs.current[initialHighlightSegmentId]) {
      segmentRefs.current[initialHighlightSegmentId]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFocusedSegmentId(initialHighlightSegmentId);
    }
    if (typeof initialSeekSeconds === 'number' && audioRef.current) {
      audioRef.current.currentTime = initialSeekSeconds;
    }
  }, [initialHighlightSegmentId, initialSeekSeconds, segments.length]);

  function jumpToMoment(timestamp: number, segmentId?: string) {
    if (segmentId) {
      setFocusedSegmentId(segmentId);
      const el = segmentRefs.current[segmentId];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } else {
      // Find nearest segment by timestamp
      const nearest = segments.reduce<TranscriptSegmentDTO | null>((best, seg) => {
        if (!best) return seg;
        return Math.abs(seg.startTime - timestamp) < Math.abs(best.startTime - timestamp) ? seg : best;
      }, null);
      if (nearest && segmentRefs.current[nearest.id]) {
        setFocusedSegmentId(nearest.id);
        segmentRefs.current[nearest.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }

    if (audioRef.current) {
      audioRef.current.currentTime = Math.max(0, timestamp);
      void audioRef.current.play().catch(() => {
        // Autoplay may be blocked without user gesture if invoked programmatically
      });
    }
  }

  async function submitSpeakerRename(speakerKey: string) {
    if (!onRenameSpeaker || !speakerDraft.trim()) {
      setEditingSpeakerKey(null);
      return;
    }
    await onRenameSpeaker(speakerKey, speakerDraft.trim());
    setEditingSpeakerKey(null);
  }

  return (
    <div className="space-y-6">
      {audioUrl && (
        <div className="surface-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2 text-sm font-medium shrink-0">
            <Volume2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <span>Call Recording</span>
          </div>
          <audio ref={audioRef} controls src={audioUrl} className="w-full h-10" preload="metadata" />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live / Traceable Transcript */}
        <section aria-labelledby="transcript-heading" className="lg:col-span-7 surface-card rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 id="transcript-heading" className="text-base font-bold">
                Speaker-Attributed Transcript
              </h2>
              <p className="text-xs text-subtle mt-0.5">
                {segments.length} segment(s) • Click any timestamp to jump to that recording moment
              </p>
            </div>

            {speakers.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {speakers.map((spk) => (
                  <div key={spk.speakerKey} className="inline-flex items-center">
                    {editingSpeakerKey === spk.speakerKey ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void submitSpeakerRename(spk.speakerKey);
                        }}
                        className="inline-flex items-center gap-1"
                      >
                        <input
                          type="text"
                          aria-label={`Rename ${spk.displayName}`}
                          value={speakerDraft}
                          onChange={(e) => setSpeakerDraft(e.target.value)}
                          onBlur={() => void submitSpeakerRename(spk.speakerKey)}
                          autoFocus
                          className="w-28 rounded-lg border border-indigo-500 bg-transparent px-2 py-0.5 text-xs"
                        />
                      </form>
                    ) : (
                      <button
                        type="button"
                        disabled={readOnly || !onRenameSpeaker}
                        onClick={() => {
                          if (!readOnly && onRenameSpeaker) {
                            setEditingSpeakerKey(spk.speakerKey);
                            setSpeakerDraft(spk.displayName);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 px-2.5 py-0.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:hover:bg-transparent"
                        title={readOnly ? spk.displayName : 'Click to rename speaker'}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: spk.color }}
                          aria-hidden="true"
                        />
                        <span>{spk.displayName}</span>
                        {!readOnly && onRenameSpeaker && (
                          <Edit3 className="h-3 w-3 text-subtle" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 max-h-[600px] overflow-y-auto pr-1 space-y-2.5">
            {segments.length === 0 && !partialEvent ? (
              <div className="py-16 text-center text-sm text-subtle">
                <p>No words captured yet.</p>
                <p className="mt-1 text-xs">
                  Start recording with your microphone/shared tab, or click &ldquo;Run 2-Person Demo&rdquo; above.
                </p>
              </div>
            ) : (
              <ol className="space-y-2.5">
                {segments.map((seg) => {
                  const spk = speakerMap.get(seg.speakerKey);
                  const isFocused = focusedSegmentId === seg.id;
                  return (
                    <li
                      key={seg.id}
                      ref={(el) => {
                        segmentRefs.current[seg.id] = el;
                      }}
                      className={`rounded-xl p-3.5 transition-all border ${
                        isFocused
                          ? 'border-indigo-500 bg-indigo-500/10 ring-2 ring-indigo-500/30'
                          : 'border-transparent surface-muted hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: spk?.color || '#6366F1' }}
                            aria-hidden="true"
                          />
                          <span className="text-xs font-semibold">
                            {spk?.displayName || (seg.source === 'mic' ? 'You' : seg.speakerKey)}
                          </span>
                          <span className="text-[11px] uppercase tracking-wider text-subtle">
                            {seg.source === 'mic' ? 'Mic' : 'Tab'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => jumpToMoment(seg.startTime, seg.id)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-mono text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10"
                        >
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>{formatTimestamp(seg.startTime)}</span>
                        </button>
                      </div>
                      <p className="text-sm leading-relaxed">{seg.text}</p>
                    </li>
                  );
                })}
              </ol>
            )}

            {partialEvent && (
              <div className="rounded-xl border border-dashed border-indigo-400/60 bg-indigo-500/5 p-3.5 animate-pulse">
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                    {speakerMap.get(partialEvent.speakerKey)?.displayName ||
                      (partialEvent.source === 'mic' ? 'You' : partialEvent.speakerKey)}{' '}
                    (live)
                  </span>
                  <span className="font-mono text-subtle">{formatTimestamp(partialEvent.startTime)}</span>
                </div>
                <p className="text-sm italic text-subtle">{partialEvent.text}…</p>
              </div>
            )}
            <div ref={transcriptEndRef} />
          </div>
        </section>

        {/* Right: Decision Traceability Intelligence + Highlights */}
        <section aria-labelledby="intelligence-heading" className="lg:col-span-5 space-y-5">
          {isProcessing && (
            <div className="surface-card rounded-2xl p-5 border-indigo-500/40 bg-indigo-500/5">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-indigo-600 dark:text-indigo-400">
                <Sparkles className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Generating structured meeting intelligence &amp; decision links…</span>
              </div>
            </div>
          )}

          {/* Highlights */}
          {highlights.length > 0 && (
            <div className="surface-card rounded-2xl p-5">
              <h2 className="text-sm font-bold flex items-center gap-2 mb-3">
                <Highlighter className="h-4 w-4 text-amber-500" aria-hidden="true" />
                <span>Live Highlights ({highlights.length})</span>
              </h2>
              <ul className="space-y-2">
                {highlights.map((hl) => (
                  <li key={hl.id}>
                    <button
                      type="button"
                      onClick={() => jumpToMoment(hl.timestamp, hl.segmentId)}
                      className="w-full text-left rounded-xl surface-muted p-2.5 hover:ring-1 hover:ring-amber-500/50 transition-all flex items-start justify-between gap-3"
                    >
                      <span className="text-xs font-medium">{hl.note}</span>
                      <span className="text-xs font-mono text-amber-600 dark:text-amber-400 shrink-0">
                        {formatTimestamp(hl.timestamp)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Intelligence Card */}
          <div className="surface-card rounded-2xl p-5 space-y-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 id="intelligence-heading" className="text-base font-bold flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                <span>Meeting Intelligence</span>
              </h2>
              {notes && (
                <span className="text-[11px] rounded-full surface-muted px-2.5 py-0.5 text-subtle">
                  {notes.provider}
                </span>
              )}
            </div>

            {!notes ? (
              <div className="py-10 text-center text-sm text-subtle">
                <p>Summary, confirmed decisions, and owner-attributed action items appear automatically when the call ends.</p>
              </div>
            ) : (
              <>
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle mb-1.5">
                    Executive Summary
                  </h3>
                  <p className="text-sm leading-relaxed">{notes.summary}</p>
                </div>

                {notes.keyPoints.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle mb-1.5">
                      Key Discussion Points
                    </h3>
                    <ul className="list-disc pl-5 space-y-1 text-sm">
                      {notes.keyPoints.map((pt, i) => (
                        <li key={i}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Decisions with Traceability */}
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle mb-2 flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                    <span>Traceable Decisions ({notes.decisions.length})</span>
                  </h3>
                  {notes.decisions.length === 0 ? (
                    <p className="text-xs text-subtle">No explicit decisions detected.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {notes.decisions.map((dec) => (
                        <li key={dec.id} className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold">{dec.text}</p>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                dec.status === 'confirmed'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {dec.status}
                            </span>
                          </div>
                          {dec.quote && (
                            <p className="text-xs text-subtle italic">&ldquo;{dec.quote}&rdquo;</p>
                          )}
                          <button
                            type="button"
                            onClick={() => jumpToMoment(dec.timestamp, dec.segmentId)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            <Bookmark className="h-3 w-3" aria-hidden="true" />
                            <span>
                              Jump to source · {formatTimestamp(dec.timestamp)}
                              {dec.speakerName ? ` · ${dec.speakerName}` : ''}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Action Items */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle flex items-center gap-1.5">
                      <ListChecks className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
                      <span>Action Items ({notes.actionItems.length})</span>
                    </h3>
                    {!readOnly && onOpenWebhook && notes.actionItems.length > 0 && (
                      <button
                        type="button"
                        onClick={onOpenWebhook}
                        className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        Send to Jira / Azure DevOps
                      </button>
                    )}
                  </div>

                  {notes.actionItems.length === 0 ? (
                    <p className="text-xs text-subtle">No explicit action items detected.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {notes.actionItems.map((item) => (
                        <li key={item.id} className="rounded-xl surface-muted p-3 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium">{item.task}</p>
                            {item.status === 'exported' && (
                              <span className="shrink-0 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-300">
                                Exported ({item.exportTarget})
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-subtle">
                            <span>Owner: {item.owner || 'Unassigned'}</span>
                            <span>Deadline: {item.deadline || 'None stated'}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => jumpToMoment(item.timestamp, item.segmentId)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            <span>Source · {formatTimestamp(item.timestamp)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
