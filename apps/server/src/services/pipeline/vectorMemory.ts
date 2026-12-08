import { MeetingNoteDTO, TranscriptSegmentDTO } from '@meetmind/shared';

interface IndexedSegment {
  ownerId: string;
  meetingId: string;
  meetingTitle: string;
  meetingDate: string;
  segment: TranscriptSegmentDTO;
  vector: Map<string, number>;
  norm: number;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was',
  'one', 'our', 'out', 'has', 'have', 'this', 'that', 'with', 'they', 'from', 'what',
  'about', 'which', 'when', 'will', 'your', 'just', 'like', 'know', 'into', 'then',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length > 2 && !STOP_WORDS.has(tok));
}

function buildTermVector(tokens: string[]): { vector: Map<string, number>; norm: number } {
  const vector = new Map<string, number>();
  for (const tok of tokens) {
    vector.set(tok, (vector.get(tok) || 0) + 1);
  }
  let sq = 0;
  for (const v of vector.values()) sq += v * v;
  return { vector, norm: Math.sqrt(sq) || 1 };
}

function cosineSimilarity(a: Map<string, number>, aNorm: number, b: Map<string, number>, bNorm: number): number {
  let dot = 0;
  for (const [term, weight] of a.entries()) {
    const other = b.get(term);
    if (other) dot += weight * other;
  }
  return dot / (aNorm * bNorm);
}

class SemanticCacheAndVectorStore {
  private readonly notesCache = new Map<string, MeetingNoteDTO>();
  private readonly segmentIndex = new Map<string, IndexedSegment>();

  cacheNotes(meetingId: string, notes: MeetingNoteDTO): void {
    this.notesCache.set(meetingId, notes);
  }

  getCachedNotes(meetingId: string): MeetingNoteDTO | null {
    return this.notesCache.get(meetingId) || null;
  }

  invalidateMeeting(meetingId: string): void {
    this.notesCache.delete(meetingId);
    for (const [segId, entry] of this.segmentIndex.entries()) {
      if (entry.meetingId === meetingId) this.segmentIndex.delete(segId);
    }
  }

  indexSegments(
    ownerId: string,
    meetingId: string,
    meetingTitle: string,
    meetingDate: string,
    segments: TranscriptSegmentDTO[]
  ): number {
    let indexed = 0;
    for (const seg of segments) {
      const tokens = tokenize(seg.text);
      if (tokens.length === 0) continue;
      const { vector, norm } = buildTermVector(tokens);
      this.segmentIndex.set(seg.id, {
        ownerId,
        meetingId,
        meetingTitle,
        meetingDate,
        segment: seg,
        vector,
        norm,
      });
      indexed += 1;
    }
    return indexed;
  }

  search(
    ownerId: string,
    query: string,
    limit = 12
  ): Array<TranscriptSegmentDTO & { meetingTitle: string; meetingDate: string; score: number }> {
    const queryTokens = tokenize(query);
    if (queryTokens.length === 0) return [];
    const { vector: qVec, norm: qNorm } = buildTermVector(queryTokens);

    const matches: Array<TranscriptSegmentDTO & { meetingTitle: string; meetingDate: string; score: number }> = [];
    for (const entry of this.segmentIndex.values()) {
      if (entry.ownerId !== ownerId) continue;
      const sim = cosineSimilarity(qVec, qNorm, entry.vector, entry.norm);
      if (sim <= 0) continue;
      const decisionBoost = /\b(decided|agreed|launch|price|pricing|deadline|budget|ship|approve)\b/i.test(
        entry.segment.text
      )
        ? 0.15
        : 0;
      matches.push({
        ...entry.segment,
        meetingTitle: entry.meetingTitle,
        meetingDate: entry.meetingDate,
        score: sim + decisionBoost,
      });
    }

    return matches.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

export const vectorMemory = new SemanticCacheAndVectorStore();
