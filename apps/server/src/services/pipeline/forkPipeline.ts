import { AudioSource, MeetingDTO, MeetingNoteDTO, SpeakerDTO, TranscriptSegmentDTO } from '@meetmind/shared';
import { db } from '../../db/store';
import { generateMeetingIntelligence } from '../ai/intelligence';
import { vectorMemory } from './vectorMemory';

/**
 * Serializes async jobs per key so persistence and intelligence queues
 * preserve chronological ordering without blocking real-time WebSocket I/O.
 */
class KeyedAsyncQueue {
  private readonly tails = new Map<string, Promise<unknown>>();

  enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) || Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    const tail = next.finally(() => {
      if (this.tails.get(key) === tail) {
        this.tails.delete(key);
      }
    });
    this.tails.set(key, tail);
    return next;
  }
}

const persistenceQueue = new KeyedAsyncQueue();
const intelligenceQueue = new KeyedAsyncQueue();

const FILLER_ONLY_REGEX = /^(um+|uh+|ah+|er+|hm+|mm+|ok|okay|yeah|yep|right)\.?$/i;

/**
 * Database Filter (Right Fork): removes empty utterances, pure filler words,
 * and immediate duplicate phrases before sending segments to the LLM or Vector Index.
 */
export function filterSegmentsForIntelligence(segments: TranscriptSegmentDTO[]): TranscriptSegmentDTO[] {
  const filtered: TranscriptSegmentDTO[] = [];
  for (const seg of segments) {
    const text = seg.text.trim();
    if (text.length < 3 || FILLER_ONLY_REGEX.test(text)) continue;
    const prev = filtered[filtered.length - 1];
    if (
      prev &&
      prev.speakerKey === seg.speakerKey &&
      prev.text.toLowerCase() === text.toLowerCase() &&
      Math.abs(seg.startTime - prev.startTime) < 2
    ) {
      continue;
    }
    filtered.push(seg);
  }
  return filtered;
}

export interface ForkedSegmentResult {
  segment: TranscriptSegmentDTO;
  speakers: SpeakerDTO[];
}

/**
 * Gateway Fork 1: On every finalized transcript utterance:
 * - Left Fork: enqueue durable write to MongoDB (via persistenceQueue)
 * - Right Fork: filter & index into Semantic Vector Memory (via intelligenceQueue)
 */
export async function ingestFinalizedSegment(input: {
  ownerId: string;
  meetingId: string;
  meetingTitle: string;
  meetingDate: string;
  speakerKey: string;
  source: AudioSource;
  text: string;
  startTime: number;
  endTime: number;
  confidence?: number;
}): Promise<ForkedSegmentResult> {
  // Left Fork: Persistence Queue -> MongoDB
  const persisted = await persistenceQueue.enqueue(input.meetingId, async () => {
    const segment = await db.addSegment({
      meetingId: input.meetingId,
      speakerKey: input.speakerKey,
      source: input.source,
      text: input.text,
      startTime: input.startTime,
      endTime: input.endTime,
      confidence: input.confidence,
    });
    const speakers = await db.getSpeakers(input.meetingId);
    return { segment, speakers };
  });

  // Right Fork (non-blocking): Database Filter -> Intelligence Queue -> Vector Index
  void intelligenceQueue.enqueue(input.meetingId, async () => {
    const accepted = filterSegmentsForIntelligence([persisted.segment]);
    if (accepted.length > 0) {
      vectorMemory.indexSegments(
        input.ownerId,
        input.meetingId,
        input.meetingTitle,
        input.meetingDate,
        accepted
      );
    }
  });

  return persisted;
}

/**
 * Gateway Fork 2: When a meeting ends, runs Database Filter + LLM Intelligence
 * in parallel with final Persistence state updates, then populates Cache + Vector Index.
 */
export async function finalizeMeetingPipeline(input: {
  meetingId: string;
  durationSeconds?: number;
}): Promise<{ meeting: MeetingDTO | null; notes: MeetingNoteDTO }> {
  const existing = await db.getMeetingById(input.meetingId);
  if (!existing) {
    throw new Error('Meeting not found');
  }

  // Mark processing on Left Fork
  await persistenceQueue.enqueue(existing.id, () =>
    db.updateMeeting(existing.id, {
      status: 'processing',
      endedAt: new Date().toISOString(),
      ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
    })
  );

  // Fetch durable segments & speakers
  const [rawSegments, speakers] = await Promise.all([
    db.getSegments(existing.id),
    db.getSpeakers(existing.id),
  ]);

  // Right Fork: Database Filter -> Intelligence Queue -> LLM -> Cache & Vector Store
  const notes = await intelligenceQueue.enqueue(existing.id, async () => {
    const filteredSegments = filterSegmentsForIntelligence(rawSegments);
    const segmentsForLlm = filteredSegments.length > 0 ? filteredSegments : rawSegments;

    const generated = await generateMeetingIntelligence(existing.id, segmentsForLlm, speakers);
    vectorMemory.cacheNotes(existing.id, generated);
    vectorMemory.indexSegments(
      existing.ownerId,
      existing.id,
      existing.title,
      existing.startedAt || existing.createdAt,
      segmentsForLlm
    );
    return generated;
  });

  // Left Fork: Persist generated notes & mark completed in MongoDB
  const updatedMeeting = await persistenceQueue.enqueue(existing.id, async () => {
    await db.saveNotes(notes);
    return db.updateMeeting(existing.id, { status: 'completed' });
  });

  return { meeting: updatedMeeting, notes };
}
