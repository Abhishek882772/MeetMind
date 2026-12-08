export type AudioSource = 'mic' | 'tab';

export type MeetingStatus = 'idle' | 'recording' | 'processing' | 'completed' | 'failed';

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface SpeakerDTO {
  id: string;
  meetingId: string;
  speakerKey: string;
  displayName: string;
  source: AudioSource;
  color: string;
}

export interface TranscriptSegmentDTO {
  id: string;
  meetingId: string;
  speakerKey: string;
  source: AudioSource;
  text: string;
  startTime: number;
  endTime: number;
  confidence?: number;
  isFinal: boolean;
  createdAt: string;
}

export interface LiveTranscriptEvent {
  type: 'transcript.partial' | 'transcript.final';
  meetingId: string;
  segmentId?: string;
  speakerKey: string;
  source: AudioSource;
  text: string;
  startTime: number;
  endTime: number;
  isFinal: boolean;
  latencyMs?: number;
}

export interface DecisionItem {
  id: string;
  text: string;
  status: 'confirmed' | 'tentative';
  speakerKey: string;
  speakerName?: string;
  segmentId: string;
  timestamp: number;
  quote: string;
}

export interface ActionItem {
  id: string;
  task: string;
  owner: string | null;
  deadline: string | null;
  status: 'pending' | 'approved' | 'exported';
  speakerKey?: string;
  segmentId: string;
  timestamp: number;
  quote: string;
  exportedAt?: string | null;
  exportTarget?: string | null;
}

export interface MeetingNoteDTO {
  id: string;
  meetingId: string;
  summary: string;
  keyPoints: string[];
  decisions: DecisionItem[];
  actionItems: ActionItem[];
  provider: 'gemini' | 'openai' | 'local-extractive';
  generatedAt: string;
}

export interface HighlightDTO {
  id: string;
  meetingId: string;
  timestamp: number;
  note: string;
  segmentId?: string;
  createdAt: string;
}

export interface ShareLinkDTO {
  id: string;
  meetingId: string;
  includeAudio: boolean;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export interface MeetingDTO {
  id: string;
  ownerId: string;
  title: string;
  language: string;
  status: MeetingStatus;
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number;
  hasAudio: boolean;
  audioUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingDetailDTO {
  meeting: MeetingDTO;
  speakers: SpeakerDTO[];
  segments: TranscriptSegmentDTO[];
  notes: MeetingNoteDTO | null;
  highlights: HighlightDTO[];
  activeShare?: ShareLinkDTO | null;
}

export interface SharedMeetingPayload {
  meeting: Pick<MeetingDTO, 'id' | 'title' | 'language' | 'status' | 'startedAt' | 'endedAt' | 'durationSeconds' | 'hasAudio'>;
  audioUrl: string | null;
  speakers: SpeakerDTO[];
  segments: TranscriptSegmentDTO[];
  notes: MeetingNoteDTO | null;
  highlights: HighlightDTO[];
}

export interface MeetingMemoryCitation {
  meetingId: string;
  meetingTitle: string;
  meetingDate: string;
  segmentId: string;
  speakerName: string;
  timestamp: number;
  quote: string;
}

export interface MeetingMemoryAnswer {
  answer: string;
  citations: MeetingMemoryCitation[];
  provider: 'gemini' | 'openai' | 'local-search';
}

export interface SystemCapabilities {
  database: 'mongodb' | 'local-json';
  sttProvider: 'deepgram' | 'gemini-chunked-and-web-speech' | 'browser-speech-fallback';
  llmProvider: 'gemini' | 'openai' | 'local-extractive';
  supportsDemoSimulation: boolean;
}

export const SPEAKER_PALETTE = [
  '#4F46E5', // Indigo (You)
  '#0891B2', // Cyan
  '#059669', // Emerald
  '#D97706', // Amber
  '#DB2777', // Pink
  '#7C3AED', // Violet
];

export function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
