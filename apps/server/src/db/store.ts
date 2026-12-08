import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import mongoose from 'mongoose';
import {
  AudioSource,
  HighlightDTO,
  MeetingDTO,
  MeetingNoteDTO,
  MeetingStatus,
  ShareLinkDTO,
  SPEAKER_PALETTE,
  SpeakerDTO,
  TranscriptSegmentDTO,
  UserDTO,
} from '@meetmind/shared';
import { env } from '../config/env';
import {
  HighlightModel,
  MeetingModel,
  MeetingNoteModel,
  ShareModel,
  SpeakerModel,
  TranscriptSegmentModel,
  UserModel,
} from './models';

export interface StoredUser extends UserDTO {
  passwordHash: string;
}

export interface StoredMeeting extends MeetingDTO {
  audioFilename: string | null;
}

export interface StoredShare extends ShareLinkDTO {
  tokenHash: string;
}

interface JsonDatabase {
  users: StoredUser[];
  meetings: StoredMeeting[];
  segments: TranscriptSegmentDTO[];
  speakers: SpeakerDTO[];
  notes: MeetingNoteDTO[];
  highlights: HighlightDTO[];
  shares: StoredShare[];
}

const DB_FILE = path.join(env.dataDir, 'meetmind-db.json');

let useMongo = false;
let jsonCache: JsonDatabase = {
  users: [],
  meetings: [],
  segments: [],
  speakers: [],
  notes: [],
  highlights: [],
  shares: [],
};

function ensureDirs() {
  if (!fs.existsSync(env.dataDir)) fs.mkdirSync(env.dataDir, { recursive: true });
  if (!fs.existsSync(env.uploadsDir)) fs.mkdirSync(env.uploadsDir, { recursive: true });
}

function loadJsonDb() {
  ensureDirs();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<JsonDatabase>;
      jsonCache = {
        users: parsed.users || [],
        meetings: parsed.meetings || [],
        segments: parsed.segments || [],
        speakers: parsed.speakers || [],
        notes: parsed.notes || [],
        highlights: parsed.highlights || [],
        shares: parsed.shares || [],
      };
    } catch {
      saveJsonDb();
    }
  } else {
    saveJsonDb();
  }
}

function saveJsonDb() {
  ensureDirs();
  fs.writeFileSync(DB_FILE, JSON.stringify(jsonCache, null, 2), 'utf8');
}

export async function initDatabase(): Promise<'mongodb' | 'local-json'> {
  ensureDirs();
  if (env.mongodbUri) {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        mongoose.connect(env.mongodbUri, { serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000 }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('MongoDB connection timed out after 6000ms')), 6000);
        }),
      ]);
      if (timer) clearTimeout(timer);
      useMongo = true;
      console.log('[DB] Connected to MongoDB');
      return 'mongodb';
    } catch (err) {
      if (timer) clearTimeout(timer);
      void mongoose.disconnect().catch(() => undefined);
      console.warn('[DB] MongoDB connection failed, falling back to local JSON store:', (err as Error).message);
    }
  }
  loadJsonDb();
  useMongo = false;
  console.log(`[DB] Using persistent local JSON store at ${DB_FILE}`);
  return 'local-json';
}

export function getDbMode(): 'mongodb' | 'local-json' {
  return useMongo ? 'mongodb' : 'local-json';
}

function toMeetingDTO(doc: {
  id: string;
  ownerId: string;
  title: string;
  language: string;
  status: MeetingStatus;
  startedAt: Date | string | null;
  endedAt: Date | string | null;
  durationSeconds: number;
  audioFilename: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}): StoredMeeting {
  const audioFilename = doc.audioFilename || null;
  return {
    id: doc.id,
    ownerId: doc.ownerId,
    title: doc.title,
    language: doc.language,
    status: doc.status,
    startedAt: doc.startedAt ? new Date(doc.startedAt).toISOString() : null,
    endedAt: doc.endedAt ? new Date(doc.endedAt).toISOString() : null,
    durationSeconds: doc.durationSeconds || 0,
    hasAudio: Boolean(audioFilename),
    audioUrl: audioFilename ? `/api/meetings/${doc.id}/audio` : null,
    audioFilename,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

export const db = {
  // ---- Users ----
  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const normalized = email.trim().toLowerCase();
    if (useMongo) {
      const doc = await UserModel.findOne({ email: normalized }).lean();
      if (!doc) return null;
      return {
        id: doc.id,
        name: doc.name,
        email: doc.email,
        passwordHash: doc.passwordHash,
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    return jsonCache.users.find((u) => u.email === normalized) || null;
  },

  async findUserById(id: string): Promise<StoredUser | null> {
    if (useMongo) {
      const doc = await UserModel.findOne({ id }).lean();
      if (!doc) return null;
      return {
        id: doc.id,
        name: doc.name,
        email: doc.email,
        passwordHash: doc.passwordHash,
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    return jsonCache.users.find((u) => u.id === id) || null;
  },

  async createUser(input: { name: string; email: string; passwordHash: string }): Promise<StoredUser> {
    const user: StoredUser = {
      id: `usr_${crypto.randomUUID()}`,
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      passwordHash: input.passwordHash,
      createdAt: new Date().toISOString(),
    };
    if (useMongo) {
      await UserModel.create(user);
      return user;
    }
    jsonCache.users.push(user);
    saveJsonDb();
    return user;
  },

  // ---- Meetings ----
  async createMeeting(input: { ownerId: string; title: string; language: string }): Promise<StoredMeeting> {
    const now = new Date().toISOString();
    const meeting: StoredMeeting = {
      id: `mtg_${crypto.randomUUID().slice(0, 12)}`,
      ownerId: input.ownerId,
      title: input.title.trim() || 'Untitled Meeting',
      language: input.language || 'en',
      status: 'idle',
      startedAt: null,
      endedAt: null,
      durationSeconds: 0,
      hasAudio: false,
      audioUrl: null,
      audioFilename: null,
      createdAt: now,
      updatedAt: now,
    };
    if (useMongo) {
      await MeetingModel.create({
        id: meeting.id,
        ownerId: meeting.ownerId,
        title: meeting.title,
        language: meeting.language,
        status: meeting.status,
        durationSeconds: 0,
      });
      return meeting;
    }
    jsonCache.meetings.unshift(meeting);
    saveJsonDb();
    return meeting;
  },

  async listMeetingsByOwner(ownerId: string): Promise<StoredMeeting[]> {
    if (useMongo) {
      const docs = await MeetingModel.find({ ownerId }).sort({ createdAt: -1 }).lean();
      return docs.map((d) => toMeetingDTO(d as never));
    }
    return jsonCache.meetings
      .filter((m) => m.ownerId === ownerId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  async getMeetingById(meetingId: string): Promise<StoredMeeting | null> {
    if (useMongo) {
      const doc = await MeetingModel.findOne({ id: meetingId }).lean();
      return doc ? toMeetingDTO(doc as never) : null;
    }
    return jsonCache.meetings.find((m) => m.id === meetingId) || null;
  },

  async updateMeeting(
    meetingId: string,
    patch: Partial<{
      title: string;
      language: string;
      status: MeetingStatus;
      startedAt: string | null;
      endedAt: string | null;
      durationSeconds: number;
      audioFilename: string | null;
    }>
  ): Promise<StoredMeeting | null> {
    if (useMongo) {
      const doc = await MeetingModel.findOneAndUpdate(
        { id: meetingId },
        { $set: { ...patch, updatedAt: new Date() } },
        { new: true }
      ).lean();
      return doc ? toMeetingDTO(doc as never) : null;
    }
    const idx = jsonCache.meetings.findIndex((m) => m.id === meetingId);
    if (idx === -1) return null;
    const current = jsonCache.meetings[idx];
    const audioFilename = patch.audioFilename !== undefined ? patch.audioFilename : current.audioFilename;
    const updated: StoredMeeting = {
      ...current,
      ...patch,
      audioFilename,
      hasAudio: Boolean(audioFilename),
      audioUrl: audioFilename ? `/api/meetings/${meetingId}/audio` : null,
      updatedAt: new Date().toISOString(),
    };
    jsonCache.meetings[idx] = updated;
    saveJsonDb();
    return updated;
  },

  async deleteMeeting(meetingId: string): Promise<boolean> {
    if (useMongo) {
      const res = await MeetingModel.deleteOne({ id: meetingId });
      await Promise.all([
        TranscriptSegmentModel.deleteMany({ meetingId }),
        SpeakerModel.deleteMany({ meetingId }),
        MeetingNoteModel.deleteMany({ meetingId }),
        HighlightModel.deleteMany({ meetingId }),
        ShareModel.deleteMany({ meetingId }),
      ]);
      return res.deletedCount > 0;
    }
    const before = jsonCache.meetings.length;
    jsonCache.meetings = jsonCache.meetings.filter((m) => m.id !== meetingId);
    jsonCache.segments = jsonCache.segments.filter((s) => s.meetingId !== meetingId);
    jsonCache.speakers = jsonCache.speakers.filter((s) => s.meetingId !== meetingId);
    jsonCache.notes = jsonCache.notes.filter((n) => n.meetingId !== meetingId);
    jsonCache.highlights = jsonCache.highlights.filter((h) => h.meetingId !== meetingId);
    jsonCache.shares = jsonCache.shares.filter((sh) => sh.meetingId !== meetingId);
    saveJsonDb();
    return jsonCache.meetings.length < before;
  },

  // ---- Speakers ----
  async ensureSpeaker(meetingId: string, speakerKey: string, source: AudioSource): Promise<SpeakerDTO> {
    const existing = await this.getSpeakers(meetingId);
    const found = existing.find((s) => s.speakerKey === speakerKey);
    if (found) return found;

    const index = existing.length;
    const defaultName =
      speakerKey === 'you'
        ? 'You (Mic)'
        : speakerKey.startsWith('tab_')
          ? `Speaker ${index === 0 ? 1 : index + (existing.some((s) => s.speakerKey === 'you') ? 0 : 1)}`
          : `Speaker ${index + 1}`;

    const speaker: SpeakerDTO = {
      id: `spk_${crypto.randomUUID().slice(0, 10)}`,
      meetingId,
      speakerKey,
      displayName: defaultName,
      source,
      color: SPEAKER_PALETTE[index % SPEAKER_PALETTE.length],
    };

    if (useMongo) {
      try {
        await SpeakerModel.create(speaker);
      } catch {
        const retry = await SpeakerModel.findOne({ meetingId, speakerKey }).lean();
        if (retry) {
          return {
            id: retry.id,
            meetingId: retry.meetingId,
            speakerKey: retry.speakerKey,
            displayName: retry.displayName,
            source: retry.source,
            color: retry.color,
          };
        }
      }
      return speaker;
    }

    jsonCache.speakers.push(speaker);
    saveJsonDb();
    return speaker;
  },

  async getSpeakers(meetingId: string): Promise<SpeakerDTO[]> {
    if (useMongo) {
      const docs = await SpeakerModel.find({ meetingId }).lean();
      return docs.map((d) => ({
        id: d.id,
        meetingId: d.meetingId,
        speakerKey: d.speakerKey,
        displayName: d.displayName,
        source: d.source,
        color: d.color,
      }));
    }
    return jsonCache.speakers.filter((s) => s.meetingId === meetingId);
  },

  async renameSpeaker(meetingId: string, speakerKey: string, displayName: string): Promise<SpeakerDTO | null> {
    const clean = displayName.trim();
    if (!clean) return null;
    if (useMongo) {
      const doc = await SpeakerModel.findOneAndUpdate(
        { meetingId, speakerKey },
        { $set: { displayName: clean } },
        { new: true }
      ).lean();
      if (!doc) return null;
      return {
        id: doc.id,
        meetingId: doc.meetingId,
        speakerKey: doc.speakerKey,
        displayName: doc.displayName,
        source: doc.source,
        color: doc.color,
      };
    }
    const idx = jsonCache.speakers.findIndex((s) => s.meetingId === meetingId && s.speakerKey === speakerKey);
    if (idx === -1) return null;
    jsonCache.speakers[idx] = { ...jsonCache.speakers[idx], displayName: clean };
    saveJsonDb();
    return jsonCache.speakers[idx];
  },

  // ---- Transcript Segments ----
  async addSegment(input: {
    meetingId: string;
    speakerKey: string;
    source: AudioSource;
    text: string;
    startTime: number;
    endTime: number;
    confidence?: number;
  }): Promise<TranscriptSegmentDTO> {
    await this.ensureSpeaker(input.meetingId, input.speakerKey, input.source);
    const segment: TranscriptSegmentDTO = {
      id: `seg_${crypto.randomUUID().slice(0, 12)}`,
      meetingId: input.meetingId,
      speakerKey: input.speakerKey,
      source: input.source,
      text: input.text.trim(),
      startTime: Number(input.startTime.toFixed(2)),
      endTime: Number(input.endTime.toFixed(2)),
      confidence: input.confidence,
      isFinal: true,
      createdAt: new Date().toISOString(),
    };
    if (useMongo) {
      await TranscriptSegmentModel.create(segment);
      return segment;
    }
    jsonCache.segments.push(segment);
    saveJsonDb();
    return segment;
  },

  async getSegments(meetingId: string): Promise<TranscriptSegmentDTO[]> {
    if (useMongo) {
      const docs = await TranscriptSegmentModel.find({ meetingId }).sort({ startTime: 1 }).lean();
      return docs.map((d) => ({
        id: d.id,
        meetingId: d.meetingId,
        speakerKey: d.speakerKey,
        source: d.source,
        text: d.text,
        startTime: d.startTime,
        endTime: d.endTime,
        confidence: d.confidence,
        isFinal: d.isFinal,
        createdAt: new Date(d.createdAt).toISOString(),
      }));
    }
    return jsonCache.segments
      .filter((s) => s.meetingId === meetingId)
      .sort((a, b) => a.startTime - b.startTime);
  },

  async getAllSegmentsForOwner(ownerId: string): Promise<Array<TranscriptSegmentDTO & { meetingTitle: string; meetingDate: string }>> {
    const meetings = await this.listMeetingsByOwner(ownerId);
    const meetingMap = new Map(meetings.map((m) => [m.id, m]));
    const ids = Array.from(meetingMap.keys());
    if (ids.length === 0) return [];

    let segments: TranscriptSegmentDTO[];
    if (useMongo) {
      const docs = await TranscriptSegmentModel.find({ meetingId: { $in: ids } }).sort({ startTime: 1 }).lean();
      segments = docs.map((d) => ({
        id: d.id,
        meetingId: d.meetingId,
        speakerKey: d.speakerKey,
        source: d.source,
        text: d.text,
        startTime: d.startTime,
        endTime: d.endTime,
        confidence: d.confidence,
        isFinal: d.isFinal,
        createdAt: new Date(d.createdAt).toISOString(),
      }));
    } else {
      segments = jsonCache.segments.filter((s) => meetingMap.has(s.meetingId));
    }

    return segments.map((seg) => {
      const mtg = meetingMap.get(seg.meetingId)!;
      return {
        ...seg,
        meetingTitle: mtg.title,
        meetingDate: mtg.startedAt || mtg.createdAt,
      };
    });
  },

  // ---- Notes ----
  async saveNotes(note: MeetingNoteDTO): Promise<MeetingNoteDTO> {
    if (useMongo) {
      await MeetingNoteModel.findOneAndUpdate(
        { meetingId: note.meetingId },
        { $set: note },
        { upsert: true, new: true }
      );
      return note;
    }
    const idx = jsonCache.notes.findIndex((n) => n.meetingId === note.meetingId);
    if (idx >= 0) jsonCache.notes[idx] = note;
    else jsonCache.notes.push(note);
    saveJsonDb();
    return note;
  },

  async getNotes(meetingId: string): Promise<MeetingNoteDTO | null> {
    if (useMongo) {
      const doc = await MeetingNoteModel.findOne({ meetingId }).lean();
      if (!doc) return null;
      return {
        id: doc.id,
        meetingId: doc.meetingId,
        summary: doc.summary,
        keyPoints: doc.keyPoints || [],
        decisions: (doc.decisions || []) as MeetingNoteDTO['decisions'],
        actionItems: (doc.actionItems || []) as MeetingNoteDTO['actionItems'],
        provider: (doc.provider || 'local-extractive') as MeetingNoteDTO['provider'],
        generatedAt: new Date(doc.generatedAt).toISOString(),
      };
    }
    return jsonCache.notes.find((n) => n.meetingId === meetingId) || null;
  },

  // ---- Highlights ----
  async addHighlight(input: {
    meetingId: string;
    timestamp: number;
    note: string;
    segmentId?: string;
  }): Promise<HighlightDTO> {
    const highlight: HighlightDTO = {
      id: `hl_${crypto.randomUUID().slice(0, 10)}`,
      meetingId: input.meetingId,
      timestamp: Number(input.timestamp.toFixed(2)),
      note: input.note.trim() || 'Key moment',
      segmentId: input.segmentId,
      createdAt: new Date().toISOString(),
    };
    if (useMongo) {
      await HighlightModel.create(highlight);
      return highlight;
    }
    jsonCache.highlights.push(highlight);
    saveJsonDb();
    return highlight;
  },

  async getHighlights(meetingId: string): Promise<HighlightDTO[]> {
    if (useMongo) {
      const docs = await HighlightModel.find({ meetingId }).sort({ timestamp: 1 }).lean();
      return docs.map((d) => ({
        id: d.id,
        meetingId: d.meetingId,
        timestamp: d.timestamp,
        note: d.note,
        segmentId: d.segmentId,
        createdAt: new Date(d.createdAt).toISOString(),
      }));
    }
    return jsonCache.highlights
      .filter((h) => h.meetingId === meetingId)
      .sort((a, b) => a.timestamp - b.timestamp);
  },

  // ---- Share Links ----
  async createShareLink(input: {
    meetingId: string;
    includeAudio: boolean;
    expiresInHours?: number | null;
  }): Promise<{ share: ShareLinkDTO; rawToken: string }> {
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt =
      input.expiresInHours && input.expiresInHours > 0
        ? new Date(Date.now() + input.expiresInHours * 3600 * 1000).toISOString()
        : null;

    // Deactivate prior active shares for cleanliness or keep single active link
    if (useMongo) {
      await ShareModel.updateMany({ meetingId: input.meetingId, isActive: true }, { $set: { isActive: false } });
    } else {
      jsonCache.shares.forEach((s) => {
        if (s.meetingId === input.meetingId && s.isActive) s.isActive = false;
      });
    }

    const stored: StoredShare = {
      id: `shr_${crypto.randomUUID().slice(0, 10)}`,
      meetingId: input.meetingId,
      tokenHash,
      includeAudio: input.includeAudio,
      isActive: true,
      expiresAt,
      createdAt: new Date().toISOString(),
    };

    if (useMongo) {
      await ShareModel.create(stored);
    } else {
      jsonCache.shares.push(stored);
      saveJsonDb();
    }

    const { tokenHash: _, ...share } = stored;
    return { share, rawToken };
  },

  async getActiveShareForMeeting(meetingId: string): Promise<ShareLinkDTO | null> {
    if (useMongo) {
      const doc = await ShareModel.findOne({ meetingId, isActive: true }).sort({ createdAt: -1 }).lean();
      if (!doc) return null;
      return {
        id: doc.id,
        meetingId: doc.meetingId,
        includeAudio: doc.includeAudio,
        isActive: doc.isActive,
        expiresAt: doc.expiresAt ? new Date(doc.expiresAt).toISOString() : null,
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const found = jsonCache.shares.find((s) => s.meetingId === meetingId && s.isActive);
    if (!found) return null;
    const { tokenHash: _, ...rest } = found;
    return rest;
  },

  async findShareByRawToken(rawToken: string): Promise<StoredShare | null> {
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    if (useMongo) {
      const doc = await ShareModel.findOne({ tokenHash }).lean();
      if (!doc) return null;
      return {
        id: doc.id,
        meetingId: doc.meetingId,
        tokenHash: doc.tokenHash,
        includeAudio: doc.includeAudio,
        isActive: doc.isActive,
        expiresAt: doc.expiresAt ? new Date(doc.expiresAt).toISOString() : null,
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    return jsonCache.shares.find((s) => s.tokenHash === tokenHash) || null;
  },

  async revokeShareByMeeting(meetingId: string): Promise<void> {
    if (useMongo) {
      await ShareModel.updateMany({ meetingId, isActive: true }, { $set: { isActive: false } });
      return;
    }
    jsonCache.shares.forEach((s) => {
      if (s.meetingId === meetingId) s.isActive = false;
    });
    saveJsonDb();
  },

  async revokeShareByToken(rawToken: string, ownerId: string): Promise<boolean> {
    const found = await this.findShareByRawToken(rawToken);
    if (!found) return false;
    const meeting = await this.getMeetingById(found.meetingId);
    if (!meeting || meeting.ownerId !== ownerId) return false;
    if (useMongo) {
      await ShareModel.updateOne({ id: found.id }, { $set: { isActive: false } });
      return true;
    }
    const idx = jsonCache.shares.findIndex((s) => s.id === found.id);
    if (idx >= 0) {
      jsonCache.shares[idx].isActive = false;
      saveJsonDb();
    }
    return true;
  },
};
