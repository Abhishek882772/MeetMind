import { AudioSource, LiveTranscriptEvent } from '@meetmind/shared';
import { env } from '../../config/env';

function pcm16ToWav(pcm: Buffer, sampleRate = 16000): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function computePcm16Rms(pcm: Buffer): number {
  const sampleCount = Math.floor(pcm.length / 2);
  if (sampleCount === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const val = pcm.readInt16LE(i * 2) / 32768;
    sumSq += val * val;
  }
  return Math.sqrt(sumSq / sampleCount);
}

async function transcribeWithGroq(wav: Buffer, language: string): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'chunk.wav');
  form.append('model', 'whisper-large-v3-turbo');
  if (language && language !== 'auto' && language !== 'hinglish') {
    form.append('language', language);
  }
  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.groqApiKey}` },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`Groq Whisper error (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as { text?: string };
  return (json.text || '').trim();
}

async function transcribeWithGemini(wav: Buffer, language: string): Promise<string> {
  const langHint =
    language === 'hi'
      ? 'Hindi'
      : language === 'hinglish'
        ? 'Hindi/English (Hinglish)'
        : language === 'es'
          ? 'Spanish'
          : language === 'auto'
            ? 'auto-detected language'
            : 'English';

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    env.geminiModel
  )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Transcribe the spoken words in this audio clip (${langHint}) verbatim. Return JSON: {"transcript": "..."}. If the audio has only silence, background noise, or instrumental music with no spoken words, return {"transcript": ""}. Never output timestamps like 00:00.`,
            },
            {
              inlineData: {
                mimeType: 'audio/wav',
                data: wav.toString('base64'),
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini Audio STT error (${res.status}): ${await res.text()}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const raw = json.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  try {
    const parsed = JSON.parse(raw) as { transcript?: string };
    const clean = (parsed.transcript || '').trim();
    if (/^\d{1,2}:\d{2}$/.test(clean)) return '';
    return clean;
  } catch {
    return '';
  }
}

export interface ChunkedSttHandlers {
  onTranscript: (event: Omit<LiveTranscriptEvent, 'segmentId'>) => void;
  onError: (err: Error) => void;
}

/**
 * Free fallback speech-to-text session for shared browser tabs (YouTube, calls)
 * and microphones when Deepgram is unavailable. Buffers ~3s of 16kHz PCM16 audio,
 * gates silence via RMS, and transcribes with Groq Whisper or Gemini Audio.
 */
export class ChunkedSttSession {
  private readonly chunkBytesTarget = 96000; // 3.0 seconds @ 16kHz * 2 bytes
  private bufferQueue: Buffer[] = [];
  private bufferedBytes = 0;
  private totalSeconds = 0;
  private workChain: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    private readonly meetingId: string,
    private readonly source: AudioSource,
    private readonly language: string,
    private readonly handlers: ChunkedSttHandlers
  ) {}

  static isConfigured(): boolean {
    return Boolean(env.groqApiKey || env.geminiApiKey);
  }

  static getProviderName(): 'groq-whisper' | 'gemini-audio' | 'none' {
    if (env.groqApiKey) return 'groq-whisper';
    if (env.geminiApiKey) return 'gemini-audio';
    return 'none';
  }

  sendAudio(pcmBuffer: Buffer): void {
    if (this.closed || pcmBuffer.length === 0) return;
    this.bufferQueue.push(pcmBuffer);
    this.bufferedBytes += pcmBuffer.length;

    if (this.bufferedBytes >= this.chunkBytesTarget) {
      this.flushBuffered();
    }
  }

  private flushBuffered(): void {
    if (this.bufferedBytes === 0) return;
    const pcm = Buffer.concat(this.bufferQueue, this.bufferedBytes);
    this.bufferQueue = [];
    this.bufferedBytes = 0;

    const durationSec = pcm.length / 32000;
    const startTime = this.totalSeconds;
    const endTime = startTime + durationSec;
    this.totalSeconds = endTime;

    const rms = computePcm16Rms(pcm);
    if (rms < 0.008) {
      // Skip silent chunk
      return;
    }

    const speakerKey = this.source === 'mic' ? 'you' : 'tab_0';

    // Show immediate partial indicator while chunk transcribes
    this.handlers.onTranscript({
      type: 'transcript.partial',
      meetingId: this.meetingId,
      speakerKey,
      source: this.source,
      text: this.source === 'tab' ? 'Listening to tab audio' : 'Listening',
      startTime,
      endTime,
      isFinal: false,
    });

    const sentAt = Date.now();
    this.workChain = this.workChain
      .then(async () => {
        const wav = pcm16ToWav(pcm, 16000);
        const text = env.groqApiKey
          ? await transcribeWithGroq(wav, this.language)
          : await transcribeWithGemini(wav, this.language);

        if (!text) return;

        this.handlers.onTranscript({
          type: 'transcript.final',
          meetingId: this.meetingId,
          speakerKey,
          source: this.source,
          text,
          startTime,
          endTime,
          isFinal: true,
          latencyMs: Math.max(80, Date.now() - sentAt),
        });
      })
      .catch((err) => {
        this.handlers.onError(err as Error);
      });
  }

  async close(): Promise<void> {
    this.closed = true;
    this.flushBuffered();
    await this.workChain;
  }
}
