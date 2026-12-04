import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { AudioSource, LiveTranscriptEvent } from '@meetmind/shared';
import { env } from '../config/env';
import { db } from '../db/store';
import { verifyToken } from '../middleware/auth';
import { DeepgramLiveSession } from '../services/stt/deepgramStream';
import { generateMeetingIntelligence } from '../services/ai/intelligence';

interface ActiveMeetingStreams {
  meetingId: string;
  mic?: DeepgramLiveSession;
  tab?: DeepgramLiveSession;
  startedAtMs: number;
}

export function attachMeetingSocket(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: env.clientOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    },
    maxHttpBufferSize: 5 * 1024 * 1024,
  });

  const activeStreams = new Map<string, ActiveMeetingStreams>();

  io.use((socket, next) => {
    const token =
      (typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token) ||
      (typeof socket.handshake.query?.token === 'string' && socket.handshake.query.token) ||
      '';
    const payload = verifyToken(token);
    if (!payload) {
      return next(new Error('Unauthorized socket connection'));
    }
    socket.data.auth = payload;
    next();
  });

  io.on('connection', (socket: Socket) => {
    const userId = socket.data.auth.userId as string;

    const getOrCreateDeepgram = (
      session: ActiveMeetingStreams,
      source: AudioSource,
      language: string
    ): DeepgramLiveSession | null => {
      if (!DeepgramLiveSession.isConfigured()) return null;
      if (source === 'mic' && session.mic) return session.mic;
      if (source === 'tab' && session.tab) return session.tab;

      const dg = new DeepgramLiveSession(session.meetingId, source, language, {
        onTranscript: async (evt) => {
          if (!evt.isFinal) {
            io.to(`meeting:${session.meetingId}`).emit('transcript:event', evt satisfies LiveTranscriptEvent);
            return;
          }
          const saved = await db.addSegment({
            meetingId: session.meetingId,
            speakerKey: evt.speakerKey,
            source: evt.source,
            text: evt.text,
            startTime: evt.startTime,
            endTime: evt.endTime,
            confidence: evt.confidence,
          });
          const speakers = await db.getSpeakers(session.meetingId);
          io.to(`meeting:${session.meetingId}`).emit('speakers:sync', speakers);
          io.to(`meeting:${session.meetingId}`).emit('transcript:event', {
            type: 'transcript.final',
            meetingId: session.meetingId,
            segmentId: saved.id,
            speakerKey: saved.speakerKey,
            source: saved.source,
            text: saved.text,
            startTime: saved.startTime,
            endTime: saved.endTime,
            isFinal: true,
            latencyMs: evt.latencyMs,
          } satisfies LiveTranscriptEvent);
        },
        onError: (err) => {
          socket.emit('stt:status', {
            source,
            mode: 'fallback',
            message: err.message,
          });
        },
        onStatus: (status) => {
          socket.emit('stt:status', {
            source,
            mode: 'deepgram',
            status,
          });
        },
      });
      dg.connect();
      if (source === 'mic') session.mic = dg;
      else session.tab = dg;
      return dg;
    };

    socket.on('session:start', async (payload: { meetingId: string; language?: string; sources?: AudioSource[] }) => {
      try {
        const meeting = await db.getMeetingById(payload.meetingId);
        if (!meeting || meeting.ownerId !== userId) {
          socket.emit('session:error', { message: 'Meeting not found or unauthorized' });
          return;
        }

        await socket.join(`meeting:${meeting.id}`);

        const startedAt = meeting.startedAt || new Date().toISOString();
        await db.updateMeeting(meeting.id, {
          status: 'recording',
          startedAt,
          language: payload.language || meeting.language,
        });

        const existing = activeStreams.get(meeting.id);
        if (existing) {
          existing.mic?.close();
          existing.tab?.close();
        }

        const session: ActiveMeetingStreams = {
          meetingId: meeting.id,
          startedAtMs: Date.now(),
        };
        activeStreams.set(meeting.id, session);

        const sttMode = DeepgramLiveSession.isConfigured() ? 'deepgram' : 'browser-speech-fallback';
        if (sttMode === 'deepgram') {
          for (const src of payload.sources || ['mic']) {
            getOrCreateDeepgram(session, src, payload.language || meeting.language);
          }
        }

        socket.emit('session:ready', {
          meetingId: meeting.id,
          sttMode,
          startedAt,
        });
      } catch (err) {
        socket.emit('session:error', { message: (err as Error).message });
      }
    });

    socket.on('audio:chunk', (payload: { meetingId: string; source: AudioSource; pcm16: ArrayBuffer | Buffer }) => {
      const session = activeStreams.get(payload.meetingId);
      if (!session || !DeepgramLiveSession.isConfigured()) return;

      const stream = getOrCreateDeepgram(session, payload.source, 'en');
      if (!stream) return;

      const buf = Buffer.isBuffer(payload.pcm16) ? payload.pcm16 : Buffer.from(payload.pcm16);
      if (buf.length > 0) {
        stream.sendAudio(buf);
      }
    });

    socket.on(
      'transcript:client-segment',
      async (payload: {
        meetingId: string;
        speakerKey: string;
        source: AudioSource;
        text: string;
        startTime: number;
        endTime: number;
        isFinal: boolean;
        sentAtMs?: number;
      }) => {
        try {
          const meeting = await db.getMeetingById(payload.meetingId);
          if (!meeting || meeting.ownerId !== userId) return;
          const cleanText = (payload.text || '').trim();
          if (!cleanText) return;

          const latencyMs = payload.sentAtMs ? Math.max(15, Date.now() - payload.sentAtMs) : 120;

          if (!payload.isFinal) {
            io.to(`meeting:${meeting.id}`).emit('transcript:event', {
              type: 'transcript.partial',
              meetingId: meeting.id,
              speakerKey: payload.speakerKey,
              source: payload.source,
              text: cleanText,
              startTime: payload.startTime,
              endTime: payload.endTime,
              isFinal: false,
              latencyMs,
            } satisfies LiveTranscriptEvent);
            return;
          }

          const saved = await db.addSegment({
            meetingId: meeting.id,
            speakerKey: payload.speakerKey,
            source: payload.source,
            text: cleanText,
            startTime: payload.startTime,
            endTime: payload.endTime,
          });
          const speakers = await db.getSpeakers(meeting.id);
          io.to(`meeting:${meeting.id}`).emit('speakers:sync', speakers);
          io.to(`meeting:${meeting.id}`).emit('transcript:event', {
            type: 'transcript.final',
            meetingId: meeting.id,
            segmentId: saved.id,
            speakerKey: saved.speakerKey,
            source: saved.source,
            text: saved.text,
            startTime: saved.startTime,
            endTime: saved.endTime,
            isFinal: true,
            latencyMs,
          } satisfies LiveTranscriptEvent);
        } catch (err) {
          socket.emit('session:error', { message: (err as Error).message });
        }
      }
    );

    socket.on('highlight:add', async (payload: { meetingId: string; timestamp: number; note?: string; segmentId?: string }) => {
      const meeting = await db.getMeetingById(payload.meetingId);
      if (!meeting || meeting.ownerId !== userId) return;
      const highlight = await db.addHighlight({
        meetingId: meeting.id,
        timestamp: payload.timestamp,
        note: payload.note || 'Key moment',
        segmentId: payload.segmentId,
      });
      io.to(`meeting:${meeting.id}`).emit('highlight:added', highlight);
    });

    socket.on('speaker:rename', async (payload: { meetingId: string; speakerKey: string; displayName: string }) => {
      const meeting = await db.getMeetingById(payload.meetingId);
      if (!meeting || meeting.ownerId !== userId) return;
      await db.renameSpeaker(meeting.id, payload.speakerKey, payload.displayName);
      const speakers = await db.getSpeakers(meeting.id);
      io.to(`meeting:${meeting.id}`).emit('speakers:sync', speakers);
    });

    socket.on('session:stop', async (payload: { meetingId: string; durationSeconds?: number }) => {
      try {
        const meeting = await db.getMeetingById(payload.meetingId);
        if (!meeting || meeting.ownerId !== userId) return;

        const session = activeStreams.get(meeting.id);
        if (session) {
          session.mic?.close();
          session.tab?.close();
          activeStreams.delete(meeting.id);
        }

        await db.updateMeeting(meeting.id, {
          status: 'processing',
          endedAt: new Date().toISOString(),
          durationSeconds: payload.durationSeconds ?? meeting.durationSeconds,
        });
        io.to(`meeting:${meeting.id}`).emit('session:status', { status: 'processing' });

        // Give Deepgram final flush 400ms if active
        await new Promise((r) => setTimeout(r, 400));

        const [segments, speakers] = await Promise.all([
          db.getSegments(meeting.id),
          db.getSpeakers(meeting.id),
        ]);

        const notes = await generateMeetingIntelligence(meeting.id, segments, speakers);
        await db.saveNotes(notes);
        const updated = await db.updateMeeting(meeting.id, { status: 'completed' });

        io.to(`meeting:${meeting.id}`).emit('session:completed', {
          meeting: updated,
          notes,
        });
      } catch (err) {
        await db.updateMeeting(payload.meetingId, { status: 'failed' });
        socket.emit('session:error', { message: (err as Error).message });
      }
    });

    socket.on('disconnect', () => {
      // Do not destroy meeting data on transient disconnects; streams close cleanly if client leaves
    });
  });

  return io;
}
