import crypto from 'crypto';
import {
  ActionItem,
  DecisionItem,
  MeetingMemoryAnswer,
  MeetingMemoryCitation,
  MeetingNoteDTO,
  SpeakerDTO,
  TranscriptSegmentDTO,
  formatTimestamp,
} from '@meetmind/shared';
import { env } from '../../config/env';

export function getActiveLlmProvider(): 'gemini' | 'openai' | 'local-extractive' {
  if (env.geminiApiKey) return 'gemini';
  if (env.openaiApiKey) return 'openai';
  return 'local-extractive';
}

interface RawLlmExtraction {
  summary: string;
  keyPoints: string[];
  decisions: Array<{
    text: string;
    status?: 'confirmed' | 'tentative';
    segmentId: string;
    quote?: string;
  }>;
  actionItems: Array<{
    task: string;
    owner?: string | null;
    deadline?: string | null;
    segmentId: string;
    quote?: string;
  }>;
}

function buildTranscriptLines(segments: TranscriptSegmentDTO[], speakerMap: Map<string, SpeakerDTO>): string {
  return segments
    .map((seg) => {
      const spk = speakerMap.get(seg.speakerKey)?.displayName || seg.speakerKey;
      return `[segmentId=${seg.id}] [${formatTimestamp(seg.startTime)}] ${spk}: ${seg.text}`;
    })
    .join('\n');
}

async function callJsonLlm(systemPrompt: string, userPrompt: string): Promise<{ data: unknown; provider: 'gemini' | 'openai' }> {
  if (env.geminiApiKey) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      env.geminiModel
    )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Gemini API error (${response.status}): ${await response.text()}`);
    }
    const json = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    return { data: JSON.parse(text), provider: 'gemini' };
  }

  if (env.openaiApiKey) {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.openaiApiKey}`,
      },
      body: JSON.stringify({
        model: env.openaiModel,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!response.ok) {
      throw new Error(`OpenAI API error (${response.status}): ${await response.text()}`);
    }
    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content || '{}';
    return { data: JSON.parse(text), provider: 'openai' };
  }

  throw new Error('No external LLM API key configured');
}

function chunkSegments(segments: TranscriptSegmentDTO[], maxChars = 11000): TranscriptSegmentDTO[][] {
  const chunks: TranscriptSegmentDTO[][] = [];
  let current: TranscriptSegmentDTO[] = [];
  let chars = 0;

  for (const seg of segments) {
    const len = seg.text.length + 60;
    if (current.length > 0 && chars + len > maxChars) {
      chunks.push(current);
      current = [];
      chars = 0;
    }
    current.push(seg);
    chars += len;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

const EXTRACTION_SYSTEM_PROMPT = `You are MeetMind, an AI meeting intelligence assistant focused on strict Decision Traceability.
Analyze the provided timestamped transcript where every line has a segmentId.

Return ONLY valid JSON matching this schema:
{
  "summary": "2-4 sentence concise executive summary grounded strictly in the transcript.",
  "keyPoints": ["Key discussion point 1", "Key discussion point 2"],
  "decisions": [
    {
      "text": "Clear statement of what was decided",
      "status": "confirmed" | "tentative",
      "segmentId": "exact segmentId from transcript supporting this decision",
      "quote": "short verbatim quote from that segment"
    }
  ],
  "actionItems": [
    {
      "task": "Specific actionable task",
      "owner": "Person name ONLY if explicitly stated in transcript, otherwise null",
      "deadline": "Deadline ONLY if explicitly stated, otherwise null",
      "segmentId": "exact segmentId from transcript supporting this task",
      "quote": "short verbatim quote from that segment"
    }
  ]
}

Critical Rules:
- Never invent decisions, owners, or deadlines.
- Distinguish tentative suggestions from confirmed decisions.
- Every decision and actionItem MUST reference a valid segmentId from the transcript.`;

function buildLocalExtractiveNotes(
  meetingId: string,
  segments: TranscriptSegmentDTO[],
  speakers: SpeakerDTO[]
): MeetingNoteDTO {
  const speakerMap = new Map(speakers.map((s) => [s.speakerKey, s]));
  const decisions: DecisionItem[] = [];
  const actionItems: ActionItem[] = [];
  const keyPoints: string[] = [];

  const decisionRegex = /\b(decided|agreed|finalize|finalise|confirmed|confirm|let's|we will|ship|launch|approve|approved|go with)\b/i;
  const actionRegex = /\b(i'll|i will|we'll|will take|action item|todo|need to|complete|send|prepare|review|deploy|test|follow up|by (monday|tuesday|wednesday|thursday|friday|tomorrow|next week|eod))\b/i;
  const deadlineRegex = /\b(by\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|next\s+\w+|end of \w+|eod)|before\s+(?:monday|tuesday|wednesday|thursday|friday|tomorrow)|next\s+(?:friday|monday|week))\b/i;

  for (const seg of segments) {
    const spk = speakerMap.get(seg.speakerKey)?.displayName || seg.speakerKey;
    if (seg.text.split(/\s+/).length >= 5 && keyPoints.length < 5) {
      keyPoints.push(`${spk}: ${seg.text}`);
    }

    if (decisionRegex.test(seg.text)) {
      decisions.push({
        id: `dec_${crypto.randomUUID().slice(0, 8)}`,
        text: seg.text,
        status: /\b(agreed|confirmed|finalize|finalise|approved|let's)\b/i.test(seg.text)
          ? 'confirmed'
          : 'tentative',
        speakerKey: seg.speakerKey,
        speakerName: spk,
        segmentId: seg.id,
        timestamp: seg.startTime,
        quote: seg.text,
      });
    }

    if (actionRegex.test(seg.text)) {
      const deadlineMatch = seg.text.match(deadlineRegex);
      const ownerMatch = seg.text.match(/\b([A-Z][a-z]{2,15})\s+(?:will|to)\b/);
      let owner: string | null = ownerMatch ? ownerMatch[1] : null;
      if (!owner && /\b(i'll|i will|my)\b/i.test(seg.text)) {
        owner = spk;
      }
      actionItems.push({
        id: `act_${crypto.randomUUID().slice(0, 8)}`,
        task: seg.text,
        owner,
        deadline: deadlineMatch ? deadlineMatch[0] : null,
        status: 'pending',
        speakerKey: seg.speakerKey,
        segmentId: seg.id,
        timestamp: seg.startTime,
        quote: seg.text,
      });
    }
  }

  const totalSpeakers = new Set(segments.map((s) => s.speakerKey)).size;
  const summary =
    segments.length === 0
      ? 'No transcript segments were recorded for this meeting.'
      : `Captured ${segments.length} transcript segments across ${totalSpeakers} participant(s). Identified ${decisions.length} decision(s) and ${actionItems.length} action item(s) linked to exact conversation timestamps.`;

  return {
    id: `note_${crypto.randomUUID().slice(0, 10)}`,
    meetingId,
    summary,
    keyPoints,
    decisions,
    actionItems,
    provider: 'local-extractive',
    generatedAt: new Date().toISOString(),
  };
}

function hydrateExtraction(
  meetingId: string,
  raw: RawLlmExtraction,
  segments: TranscriptSegmentDTO[],
  speakers: SpeakerDTO[],
  provider: 'gemini' | 'openai'
): MeetingNoteDTO {
  const segMap = new Map(segments.map((s) => [s.id, s]));
  const speakerMap = new Map(speakers.map((s) => [s.speakerKey, s]));
  const fallbackSeg = segments[0];

  const decisions: DecisionItem[] = (raw.decisions || [])
    .filter((d) => d && d.text)
    .map((d) => {
      const matched = segMap.get(d.segmentId) || fallbackSeg;
      const spk = matched ? speakerMap.get(matched.speakerKey)?.displayName || matched.speakerKey : 'Speaker';
      return {
        id: `dec_${crypto.randomUUID().slice(0, 8)}`,
        text: d.text,
        status: d.status === 'tentative' ? 'tentative' : 'confirmed',
        speakerKey: matched?.speakerKey || 'unknown',
        speakerName: spk,
        segmentId: matched?.id || '',
        timestamp: matched?.startTime ?? 0,
        quote: d.quote || matched?.text || '',
      };
    });

  const actionItems: ActionItem[] = (raw.actionItems || [])
    .filter((a) => a && a.task)
    .map((a) => {
      const matched = segMap.get(a.segmentId) || fallbackSeg;
      return {
        id: `act_${crypto.randomUUID().slice(0, 8)}`,
        task: a.task,
        owner: a.owner ?? null,
        deadline: a.deadline ?? null,
        status: 'pending',
        speakerKey: matched?.speakerKey,
        segmentId: matched?.id || '',
        timestamp: matched?.startTime ?? 0,
        quote: a.quote || matched?.text || '',
      };
    });

  return {
    id: `note_${crypto.randomUUID().slice(0, 10)}`,
    meetingId,
    summary: raw.summary || 'Meeting completed.',
    keyPoints: Array.isArray(raw.keyPoints) ? raw.keyPoints.slice(0, 8) : [],
    decisions,
    actionItems,
    provider,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateMeetingIntelligence(
  meetingId: string,
  segments: TranscriptSegmentDTO[],
  speakers: SpeakerDTO[]
): Promise<MeetingNoteDTO> {
  if (segments.length === 0) {
    return buildLocalExtractiveNotes(meetingId, segments, speakers);
  }

  const activeProvider = getActiveLlmProvider();
  if (activeProvider === 'local-extractive') {
    return buildLocalExtractiveNotes(meetingId, segments, speakers);
  }

  try {
    const speakerMap = new Map(speakers.map((s) => [s.speakerKey, s]));
    const chunks = chunkSegments(segments, 11000);

    if (chunks.length === 1) {
      const transcriptText = buildTranscriptLines(chunks[0], speakerMap);
      const { data, provider } = await callJsonLlm(EXTRACTION_SYSTEM_PROMPT, transcriptText);
      return hydrateExtraction(meetingId, data as RawLlmExtraction, segments, speakers, provider);
    }

    // Map-reduce for long meetings
    const partialNotes: RawLlmExtraction[] = [];
    let usedProvider: 'gemini' | 'openai' = activeProvider;

    for (const chunk of chunks) {
      const transcriptText = buildTranscriptLines(chunk, speakerMap);
      const { data, provider } = await callJsonLlm(EXTRACTION_SYSTEM_PROMPT, transcriptText);
      usedProvider = provider;
      partialNotes.push(data as RawLlmExtraction);
    }

    const reducePrompt = `Combine these ${partialNotes.length} chronological meeting chunk extractions into one cohesive summary and deduplicated keyPoints while preserving the exact segmentId references for decisions and actionItems:\n\n${JSON.stringify(
      partialNotes
    )}`;
    const { data: reduced, provider } = await callJsonLlm(EXTRACTION_SYSTEM_PROMPT, reducePrompt);
    usedProvider = provider;
    return hydrateExtraction(meetingId, reduced as RawLlmExtraction, segments, speakers, usedProvider);
  } catch (err) {
    console.warn('[AI] External LLM failed, falling back to local extractive analyzer:', (err as Error).message);
    return buildLocalExtractiveNotes(meetingId, segments, speakers);
  }
}

export async function answerMeetingQuestion(
  question: string,
  allSegments: Array<TranscriptSegmentDTO & { meetingTitle: string; meetingDate: string }>,
  speakersByMeeting: Map<string, SpeakerDTO[]>
): Promise<MeetingMemoryAnswer> {
  const tokens = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2);

  const scored = allSegments
    .map((seg) => {
      const lower = seg.text.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (lower.includes(tok)) score += 2;
      }
      if (/\b(decided|agreed|launch|price|pricing|deadline|budget|ship|approve)\b/i.test(seg.text)) {
        score += 0.5;
      }
      return { seg, score };
    })
    .filter((item) => item.score > 0 || tokens.length === 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);

  if (scored.length === 0) {
    return {
      answer: 'No relevant moments were found across your recorded meetings for that question.',
      citations: [],
      provider: 'local-search',
    };
  }

  const citations: MeetingMemoryCitation[] = scored.slice(0, 5).map(({ seg }) => {
    const spks = speakersByMeeting.get(seg.meetingId) || [];
    const speakerName = spks.find((s) => s.speakerKey === seg.speakerKey)?.displayName || seg.speakerKey;
    return {
      meetingId: seg.meetingId,
      meetingTitle: seg.meetingTitle,
      meetingDate: seg.meetingDate,
      segmentId: seg.id,
      speakerName,
      timestamp: seg.startTime,
      quote: seg.text,
    };
  });

  if (getActiveLlmProvider() === 'local-extractive') {
    const top = citations[0];
    return {
      answer: `Based on "${top.meetingTitle}" at ${formatTimestamp(top.timestamp)}, ${top.speakerName} said: "${top.quote}"`,
      citations,
      provider: 'local-search',
    };
  }

  try {
    const context = scored
      .map(({ seg }) => {
        const spks = speakersByMeeting.get(seg.meetingId) || [];
        const speakerName = spks.find((s) => s.speakerKey === seg.speakerKey)?.displayName || seg.speakerKey;
        return `[segmentId=${seg.id}] [${seg.meetingTitle} | ${formatTimestamp(seg.startTime)}] ${speakerName}: ${seg.text}`;
      })
      .join('\n');

    const { data, provider } = await callJsonLlm(
      `Answer the user's question about past meetings using ONLY the provided transcript excerpts. Return JSON: { "answer": string, "citedSegmentIds": string[] }`,
      `Question: ${question}\n\nExcerpts:\n${context}`
    );

    const parsed = data as { answer?: string; citedSegmentIds?: string[] };
    const citedIds = new Set(parsed.citedSegmentIds || []);
    const filteredCitations = citations.filter((c) => citedIds.has(c.segmentId));

    return {
      answer: parsed.answer || citations[0].quote,
      citations: filteredCitations.length > 0 ? filteredCitations : citations.slice(0, 3),
      provider,
    };
  } catch {
    const top = citations[0];
    return {
      answer: `From "${top.meetingTitle}" (${formatTimestamp(top.timestamp)}), ${top.speakerName}: "${top.quote}"`,
      citations,
      provider: 'local-search',
    };
  }
}
