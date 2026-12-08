'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Socket } from 'socket.io-client';
import {
  AudioSource,
  HighlightDTO,
  LiveTranscriptEvent,
  MeetingDTO,
  MeetingNoteDTO,
  SpeakerDTO,
  TranscriptSegmentDTO,
} from '@meetmind/shared';
import { api, createMeetingSocket, getStoredToken } from '@/lib/api';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function floatTo16BitPCM(float32Array: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(float32Array.length * 2);
  const view = new DataView(buffer);
  let offset = 0;
  for (let i = 0; i < float32Array.length; i += 1, offset += 2) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

function computeRms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    sum += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 3.5);
}

export interface UseMeetingRecorderOptions {
  meetingId: string;
  initialLanguage: string;
  onSegmentFinal: (segment: TranscriptSegmentDTO) => void;
  onSpeakersSync: (speakers: SpeakerDTO[]) => void;
  onHighlightAdded: (highlight: HighlightDTO) => void;
  onCompleted: (payload: { meeting: MeetingDTO; notes: MeetingNoteDTO }) => void;
}

export function useMeetingRecorder({
  meetingId,
  initialLanguage,
  onSegmentFinal,
  onSpeakersSync,
  onHighlightAdded,
  onCompleted,
}: UseMeetingRecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDemoRunning, setIsDemoRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sttMode, setSttMode] = useState<'deepgram' | 'browser-speech-fallback'>('browser-speech-fallback');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [micActive, setMicActive] = useState(false);
  const [tabActive, setTabActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [tabLevel, setTabLevel] = useState(0);
  const [partialEvent, setPartialEvent] = useState<LiveTranscriptEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mixDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const tabStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsedRef = useRef(0);
  const pausedRef = useRef(false);
  const recordingRef = useRef(false);
  const demoTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const callbacksRef = useRef({ onSegmentFinal, onSpeakersSync, onHighlightAdded, onCompleted });
  callbacksRef.current = { onSegmentFinal, onSpeakersSync, onHighlightAdded, onCompleted };
  const startFallbackRef = useRef<(lang: string) => void>(() => {});

  const ensureSocket = useCallback(() => {
    if (socketRef.current?.connected) return socketRef.current;
    const token = getStoredToken();
    if (!token) throw new Error('Authentication token missing');

    const socket = createMeetingSocket(token);
    socket.on('transcript:event', (evt: LiveTranscriptEvent) => {
      if (evt.latencyMs) setLatencyMs(evt.latencyMs);
      if (!evt.isFinal) {
        setPartialEvent(evt);
        return;
      }
      setPartialEvent(null);
      callbacksRef.current.onSegmentFinal({
        id: evt.segmentId || `seg_${Date.now()}`,
        meetingId: evt.meetingId,
        speakerKey: evt.speakerKey,
        source: evt.source,
        text: evt.text,
        startTime: evt.startTime,
        endTime: evt.endTime,
        isFinal: true,
        createdAt: new Date().toISOString(),
      });
    });

    socket.on('speakers:sync', (speakers: SpeakerDTO[]) => {
      callbacksRef.current.onSpeakersSync(speakers);
    });

    socket.on('highlight:added', (hl: HighlightDTO) => {
      callbacksRef.current.onHighlightAdded(hl);
    });

    socket.on('session:status', (payload: { status: string }) => {
      if (payload.status === 'processing') setIsProcessing(true);
    });

    socket.on('session:completed', (payload: { meeting: MeetingDTO; notes: MeetingNoteDTO }) => {
      setIsProcessing(false);
      setIsDemoRunning(false);
      callbacksRef.current.onCompleted(payload);
    });

    socket.on('session:error', (payload: { message: string }) => {
      setError(payload.message);
      setIsProcessing(false);
    });

    socket.on(
      'stt:status',
      (payload: { source: AudioSource; mode: string; provider?: string; chunkedTabActive?: boolean; message?: string }) => {
        if (payload.mode === 'chunked-ai') {
          setWarning(`Shared tab audio is transcribing via ${payload.provider === 'groq-whisper' ? 'Groq Whisper' : 'Gemini Audio'} (~3s chunks).`);
          return;
        }
        if (payload.mode === 'fallback') {
          setSttMode('browser-speech-fallback');
          const tabMsg = payload.chunkedTabActive ? ' Tab audio switched to Gemini Audio.' : '';
          setWarning(
            `${payload.message || 'Deepgram unavailable'} — switched mic to Chrome/Edge Web Speech.${tabMsg}`
          );
          if (recordingRef.current && !pausedRef.current && micStreamRef.current && !speechRecRef.current) {
            startFallbackRef.current(initialLanguage);
          }
        }
      }
    );

    socketRef.current = socket;
    return socket;
  }, [initialLanguage]);

  const attachAudioStream = useCallback(
    (stream: MediaStream, source: AudioSource) => {
      const ctx = audioCtxRef.current;
      const dest = mixDestRef.current;
      if (!ctx || !dest) return;

      const mediaSource = ctx.createMediaStreamSource(stream);
      mediaSource.connect(dest);

      // Separate PCM16 16kHz processor per source to keep Mic ("You") separate from Tab ("Speaker 1..N")
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = (event) => {
        if (!recordingRef.current || pausedRef.current) return;
        const input = event.inputBuffer.getChannelData(0);
        const level = computeRms(input);
        if (source === 'mic') setMicLevel(level);
        else setTabLevel(level);

        if (socketRef.current?.connected) {
          const pcm16 = floatTo16BitPCM(input);
          socketRef.current.emit('audio:chunk', {
            meetingId,
            source,
            pcm16,
          });
        }
      };

      mediaSource.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
    },
    [meetingId]
  );

  const startBrowserSpeechFallback = useCallback(
    (language: string) => {
      const win = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      };
      const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (!SpeechCtor) {
        setWarning(
          'Deepgram API key is not set and this browser lacks Web Speech fallback. Use "Run 2-Person Demo" or add DEEPGRAM_API_KEY in .env.'
        );
        return;
      }

      const rec = new SpeechCtor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = language === 'hi' ? 'hi-IN' : language === 'es' ? 'es-ES' : 'en-US';

      let segmentStart = elapsedRef.current;

      rec.onresult = (event) => {
        if (!recordingRef.current || pausedRef.current) return;
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result[0]?.transcript?.trim();
          if (!text) continue;

          const now = elapsedRef.current;
          socketRef.current?.emit('transcript:client-segment', {
            meetingId,
            speakerKey: 'you',
            source: 'mic',
            text,
            startTime: segmentStart,
            endTime: Math.max(segmentStart + 0.5, now),
            isFinal: result.isFinal,
            sentAtMs: Date.now(),
          });

          if (result.isFinal) {
            segmentStart = now;
          }
        }
      };

      rec.onerror = (evt) => {
        if (evt.error !== 'no-speech' && evt.error !== 'aborted') {
          setWarning(`Browser speech recognition notice: ${evt.error}`);
        }
      };

      rec.onend = () => {
        if (recordingRef.current && !pausedRef.current) {
          try {
            rec.start();
          } catch {
            // ignore restart race
          }
        }
      };

      try {
        rec.start();
        speechRecRef.current = rec;
      } catch {
        // ignore
      }
    },
    [meetingId]
  );

  startFallbackRef.current = startBrowserSpeechFallback;

  const cleanupMedia = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      speechRecRef.current?.stop();
    } catch {
      // ignore
    }
    speechRecRef.current = null;

    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    tabStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    tabStreamRef.current = null;

    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close();
    }
    audioCtxRef.current = null;
    mixDestRef.current = null;

    setMicActive(false);
    setTabActive(false);
    setMicLevel(0);
    setTabLevel(0);
    recordingRef.current = false;
    pausedRef.current = false;
    setIsRecording(false);
    setIsPaused(false);
  }, []);

  const requestTabAudioStream = useCallback(async (): Promise<MediaStream | null> => {
    const displayOptions = {
      video: { displaySurface: 'browser' },
      audio: true,
      systemAudio: 'include',
      selfBrowserSurface: 'exclude',
    } as DisplayMediaStreamOptions;

    const displayStream = await navigator.mediaDevices.getDisplayMedia(displayOptions);
    const audioTracks = displayStream.getAudioTracks();
    // We only need audio; stop the display video tracks cleanly after inspecting audio
    displayStream.getVideoTracks().forEach((t) => t.stop());

    if (audioTracks.length === 0) {
      return null;
    }

    const tabStream = new MediaStream(audioTracks);
    tabStreamRef.current = tabStream;
    setTabActive(true);
    audioTracks[0].onended = () => {
      setTabActive(false);
      setTabLevel(0);
      setWarning('Shared tab audio stopped.');
    };
    return tabStream;
  }, []);

  const startRecording = useCallback(
    async (opts: { captureMic: boolean; captureTab: boolean; language?: string }) => {
      setError(null);
      setWarning(null);
      const language = opts.language || initialLanguage || 'en';

      try {
        const socket = ensureSocket();
        const sources: AudioSource[] = [];

        let micStream: MediaStream | null = null;
        if (opts.captureMic) {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          micStreamRef.current = micStream;
          setMicActive(true);
          sources.push('mic');
        }

        let tabStream: MediaStream | null = null;
        if (opts.captureTab) {
          tabStream = await requestTabAudioStream();
          if (tabStream) {
            sources.push('tab');
          } else if (micStream) {
            setWarning(
              'No tab audio was shared (only your mic is recording). In Chrome/Edge, select a Browser Tab and enable "Also share tab audio".'
            );
          }
        }

        if (!micStream && !tabStream) {
          throw new Error(
            'No audio track was captured. In the Chrome/Edge popup, pick the "Chrome Tab / Edge Tab" tab, select your YouTube or meeting tab, and switch "Also share tab audio" ON.'
          );
        }

        const ctx = new AudioContext({ sampleRate: 16000 });
        audioCtxRef.current = ctx;
        const mixDest = ctx.createMediaStreamDestination();
        mixDestRef.current = mixDest;

        recordingRef.current = true;
        pausedRef.current = false;
        setIsRecording(true);
        setIsPaused(false);
        elapsedRef.current = 0;
        setElapsedSeconds(0);

        if (micStream) attachAudioStream(micStream, 'mic');
        if (tabStream) attachAudioStream(tabStream, 'tab');

        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';
        const recorder = new MediaRecorder(mixDest.stream, { mimeType });
        recordedChunksRef.current = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) recordedChunksRef.current.push(e.data);
        };
        recorder.start(500);
        mediaRecorderRef.current = recorder;

        timerRef.current = setInterval(() => {
          if (!pausedRef.current) {
            elapsedRef.current += 1;
            setElapsedSeconds(elapsedRef.current);
          }
        }, 1000);

        socket.once('session:ready', (ready: { sttMode: 'deepgram' | 'browser-speech-fallback' }) => {
          setSttMode(ready.sttMode);
          if (ready.sttMode === 'browser-speech-fallback' && micStream) {
            startBrowserSpeechFallback(language);
          }
        });

        socket.emit('session:start', {
          meetingId,
          language,
          sources,
        });
      } catch (err) {
        cleanupMedia();
        setError((err as Error).message || 'Could not start recording');
      }
    },
    [attachAudioStream, cleanupMedia, ensureSocket, initialLanguage, meetingId, requestTabAudioStream, startBrowserSpeechFallback]
  );

  const addTabSource = useCallback(async () => {
    setError(null);
    setWarning(null);
    try {
      const tabStream = await requestTabAudioStream();
      if (!tabStream) {
        setWarning(
          'No audio track detected. In the browser popup, pick a Browser Tab and switch "Also share tab audio" ON.'
        );
        return;
      }
      attachAudioStream(tabStream, 'tab');
    } catch (err) {
      setError((err as Error).message);
    }
  }, [attachAudioStream, requestTabAudioStream]);

  const togglePause = useCallback(() => {
    if (!isRecording) return;
    const next = !isPaused;
    pausedRef.current = next;
    setIsPaused(next);

    if (next) {
      mediaRecorderRef.current?.pause();
      void audioCtxRef.current?.suspend();
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
    } else {
      mediaRecorderRef.current?.resume();
      void audioCtxRef.current?.resume();
      if (sttMode === 'browser-speech-fallback' && micStreamRef.current) {
        startBrowserSpeechFallback(initialLanguage);
      }
    }
  }, [initialLanguage, isPaused, isRecording, startBrowserSpeechFallback, sttMode]);

  const stopRecording = useCallback(async () => {
    if (!recordingRef.current && !isDemoRunning) return;
    setIsProcessing(true);

    demoTimersRef.current.forEach((t) => clearTimeout(t));
    demoTimersRef.current = [];

    const finalDuration = elapsedRef.current;

    const audioBlob = await new Promise<Blob | null>((resolve) => {
      const rec = mediaRecorderRef.current;
      if (!rec || rec.state === 'inactive') {
        resolve(null);
        return;
      }
      rec.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: rec.mimeType || 'audio/webm' });
        resolve(blob.size > 0 ? blob : null);
      };
      rec.stop();
    });

    cleanupMedia();

    if (audioBlob) {
      try {
        await api.uploadAudio(meetingId, audioBlob);
      } catch (err) {
        setWarning(`Audio upload warning: ${(err as Error).message}`);
      }
    }

    if (socketRef.current?.connected) {
      socketRef.current.emit('session:stop', {
        meetingId,
        durationSeconds: finalDuration,
      });
    } else {
      const res = await api.stopMeeting(meetingId, finalDuration);
      setIsProcessing(false);
      callbacksRef.current.onCompleted(res);
    }
  }, [cleanupMedia, isDemoRunning, meetingId]);

  const addHighlight = useCallback(
    async (note?: string, segmentId?: string) => {
      const ts = elapsedRef.current;
      if (socketRef.current?.connected) {
        socketRef.current.emit('highlight:add', {
          meetingId,
          timestamp: ts,
          note: note || 'Key moment',
          segmentId,
        });
      } else {
        const res = await api.addHighlight(meetingId, {
          timestamp: ts,
          note: note || 'Key moment',
          segmentId,
        });
        callbacksRef.current.onHighlightAdded(res.highlight);
      }
    },
    [meetingId]
  );

  const renameSpeaker = useCallback(
    async (speakerKey: string, displayName: string) => {
      if (socketRef.current?.connected) {
        socketRef.current.emit('speaker:rename', { meetingId, speakerKey, displayName });
      } else {
        await api.renameSpeaker(meetingId, speakerKey, displayName);
        const detail = await api.getMeeting(meetingId);
        callbacksRef.current.onSpeakersSync(detail.speakers);
      }
    },
    [meetingId]
  );

  const runShowcaseDemo = useCallback(
    (language = 'en') => {
      setError(null);
      setWarning(null);
      const socket = ensureSocket();
      setIsDemoRunning(true);
      elapsedRef.current = 0;
      setElapsedSeconds(0);

      socket.emit('session:start', { meetingId, language, sources: ['mic'] });

      timerRef.current = setInterval(() => {
        elapsedRef.current += 1;
        setElapsedSeconds(elapsedRef.current);
      }, 1000);

      const script: Array<{
        delayMs: number;
        speakerKey: string;
        source: AudioSource;
        text: string;
        start: number;
        end: number;
        renameTo?: string;
      }> = [
        {
          delayMs: 900,
          speakerKey: 'you',
          source: 'mic',
          text: 'Thanks everyone for joining. Today we need to lock the Q4 dashboard launch date and enterprise pricing tier.',
          start: 1,
          end: 5,
        },
        {
          delayMs: 3200,
          speakerKey: 'tab_0',
          source: 'tab',
          renameTo: 'Rahul (Engineering)',
          text: 'Engineering finished the streaming WebSocket pipeline. Let us launch the new dashboard next Friday.',
          start: 6,
          end: 11,
        },
        {
          delayMs: 5600,
          speakerKey: 'you',
          source: 'mic',
          text: 'Agreed, launch next Friday is confirmed. Rahul will complete dashboard end-to-end testing before Thursday.',
          start: 12,
          end: 17,
        },
        {
          delayMs: 8000,
          speakerKey: 'tab_1',
          source: 'tab',
          renameTo: 'Priya (Product)',
          text: 'On pricing, we decided to keep the Pro plan at $29 per seat and introduce a team tier at $79.',
          start: 18,
          end: 23,
        },
        {
          delayMs: 10200,
          speakerKey: 'tab_1',
          source: 'tab',
          text: 'I will send the updated pricing deck to the enterprise leads by Monday.',
          start: 24,
          end: 28,
        },
      ];

      script.forEach((line) => {
        const partialTimer = setTimeout(() => {
          const words = line.text.split(' ');
          const partialText = words.slice(0, Math.max(3, Math.floor(words.length / 2))).join(' ');
          socket.emit('transcript:client-segment', {
            meetingId,
            speakerKey: line.speakerKey,
            source: line.source,
            text: partialText,
            startTime: line.start,
            endTime: line.start + 1.5,
            isFinal: false,
            sentAtMs: Date.now() - 85,
          });
        }, line.delayMs - 450);

        const finalTimer = setTimeout(() => {
          socket.emit('transcript:client-segment', {
            meetingId,
            speakerKey: line.speakerKey,
            source: line.source,
            text: line.text,
            startTime: line.start,
            endTime: line.end,
            isFinal: true,
            sentAtMs: Date.now() - 110,
          });
          if (line.renameTo) {
            setTimeout(() => {
              socket.emit('speaker:rename', {
                meetingId,
                speakerKey: line.speakerKey,
                displayName: line.renameTo!,
              });
            }, 150);
          }
        }, line.delayMs);

        demoTimersRef.current.push(partialTimer, finalTimer);
      });

      const hlTimer = setTimeout(() => {
        socket.emit('highlight:add', {
          meetingId,
          timestamp: 12,
          note: 'Launch Friday & testing deadline confirmed',
        });
      }, 6100);

      const stopTimer = setTimeout(() => {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setIsProcessing(true);
        socket.emit('session:stop', {
          meetingId,
          durationSeconds: 30,
        });
      }, 12200);

      demoTimersRef.current.push(hlTimer, stopTimer);
    },
    [ensureSocket, meetingId]
  );

  useEffect(() => {
    return () => {
      demoTimersRef.current.forEach((t) => clearTimeout(t));
      cleanupMedia();
      socketRef.current?.disconnect();
    };
  }, [cleanupMedia]);

  return {
    isRecording,
    isPaused,
    isProcessing,
    isDemoRunning,
    elapsedSeconds,
    sttMode,
    latencyMs,
    micActive,
    tabActive,
    micLevel,
    tabLevel,
    partialEvent,
    error,
    warning,
    startRecording,
    addTabSource,
    togglePause,
    stopRecording,
    addHighlight,
    renameSpeaker,
    runShowcaseDemo,
  };
}
