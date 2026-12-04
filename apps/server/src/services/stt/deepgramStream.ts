import WebSocket from 'ws';
import { AudioSource, LiveTranscriptEvent } from '@meetmind/shared';
import { env } from '../../config/env';

interface DeepgramWord {
  word: string;
  punctuated_word?: string;
  start: number;
  end: number;
  confidence?: number;
  speaker?: number;
}

interface DeepgramResultMessage {
  type: string;
  is_final?: boolean;
  speech_final?: boolean;
  start?: number;
  duration?: number;
  channel?: {
    alternatives?: Array<{
      transcript?: string;
      confidence?: number;
      words?: DeepgramWord[];
    }>;
  };
}

export interface StreamHandlers {
  onTranscript: (event: Omit<LiveTranscriptEvent, 'segmentId'> & { confidence?: number }) => void;
  onError: (err: Error) => void;
  onStatus?: (status: 'connected' | 'closed' | 'reconnecting') => void;
}

export class DeepgramLiveSession {
  private ws: WebSocket | null = null;
  private keepAliveTimer: NodeJS.Timeout | null = null;
  private lastChunkSentAt = 0;
  private closedByClient = false;
  private pendingAudioQueue: Buffer[] = [];

  constructor(
    private readonly meetingId: string,
    private readonly source: AudioSource,
    private readonly language: string,
    private readonly handlers: StreamHandlers
  ) {}

  static isConfigured(): boolean {
    return Boolean(env.deepgramApiKey && env.deepgramApiKey.trim().length > 0);
  }

  connect(): void {
    if (!DeepgramLiveSession.isConfigured()) {
      this.handlers.onError(new Error('DEEPGRAM_API_KEY is not configured'));
      return;
    }

    const params = new URLSearchParams({
      model: env.deepgramModel || 'nova-2',
      encoding: 'linear16',
      sample_rate: '16000',
      channels: '1',
      interim_results: 'true',
      punctuate: 'true',
      smart_format: 'true',
      diarize: this.source === 'tab' ? 'true' : 'false',
      endpointing: '300',
      utterance_end_ms: '1000',
    });

    if (this.language && this.language !== 'auto') {
      params.set('language', this.language === 'hinglish' ? 'hi' : this.language);
    } else {
      params.set('language', 'multi');
    }

    const url = `wss://api.deepgram.com/v1/listen?${params.toString()}`;
    this.ws = new WebSocket(url, {
      headers: {
        Authorization: `Token ${env.deepgramApiKey}`,
      },
    });

    this.ws.on('open', () => {
      this.handlers.onStatus?.('connected');
      while (this.pendingAudioQueue.length > 0 && this.ws?.readyState === WebSocket.OPEN) {
        const buf = this.pendingAudioQueue.shift();
        if (buf) this.ws.send(buf);
      }
      this.keepAliveTimer = setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'KeepAlive' }));
        }
      }, 8000);
    });

    this.ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as DeepgramResultMessage;
        if (msg.type !== 'Results') return;

        const alt = msg.channel?.alternatives?.[0];
        const transcript = (alt?.transcript || '').trim();
        if (!transcript) return;

        const words = alt?.words || [];
        const firstWord = words[0];
        const lastWord = words[words.length - 1];
        const startTime = firstWord?.start ?? msg.start ?? 0;
        const endTime = lastWord?.end ?? startTime + (msg.duration ?? 0.5);

        let speakerKey = 'you';
        if (this.source === 'tab') {
          const speakerIdx = words.find((w) => typeof w.speaker === 'number')?.speaker ?? 0;
          speakerKey = `tab_${speakerIdx}`;
        }

        const isFinal = Boolean(msg.is_final);
        const latencyMs = this.lastChunkSentAt > 0 ? Math.max(20, Date.now() - this.lastChunkSentAt) : undefined;

        this.handlers.onTranscript({
          type: isFinal ? 'transcript.final' : 'transcript.partial',
          meetingId: this.meetingId,
          speakerKey,
          source: this.source,
          text: transcript,
          startTime,
          endTime,
          confidence: alt?.confidence,
          isFinal,
          latencyMs,
        });
      } catch (err) {
        this.handlers.onError(err as Error);
      }
    });

    this.ws.on('unexpected-response', (_req, res) => {
      if (res.statusCode === 401 || res.statusCode === 403) {
        this.closedByClient = true;
      }
      this.handlers.onError(new Error(`Deepgram rejected connection (HTTP ${res.statusCode})`));
    });

    this.ws.on('error', (err) => {
      this.handlers.onError(err);
    });

    this.ws.on('close', () => {
      if (this.keepAliveTimer) clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
      this.handlers.onStatus?.('closed');
      if (!this.closedByClient) {
        this.handlers.onStatus?.('reconnecting');
        setTimeout(() => {
          if (!this.closedByClient) this.connect();
        }, 1200);
      }
    });
  }

  sendAudio(pcmBuffer: Buffer): void {
    this.lastChunkSentAt = Date.now();
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(pcmBuffer);
    } else if (!this.closedByClient) {
      if (this.pendingAudioQueue.length > 50) {
        this.pendingAudioQueue.shift();
      }
      this.pendingAudioQueue.push(pcmBuffer);
    }
  }

  close(): void {
    this.closedByClient = true;
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'CloseStream' }));
      } catch {
        // ignore
      }
      this.ws.close();
    }
    this.ws = null;
  }
}
