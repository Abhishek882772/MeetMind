import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import { SpeakerDTO } from '@meetmind/shared';
import { env } from '../config/env';
import { db } from '../db/store';
import { AuthedRequest, requireAuth } from '../middleware/auth';
import { answerMeetingQuestion, generateMeetingIntelligence } from '../services/ai/intelligence';
import { dispatchActionItemsWebhook } from '../services/webhook';

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(env.uploadsDir)) fs.mkdirSync(env.uploadsDir, { recursive: true });
    cb(null, env.uploadsDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.webm';
    cb(null, `${req.params.id}-${Date.now()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 },
});

export const meetingsRouter = Router();

const param = (v: string | string[]) => (Array.isArray(v) ? v[0] : v);

meetingsRouter.use(requireAuth);

meetingsRouter.get('/', async (req: AuthedRequest, res) => {
  const meetings = await db.listMeetingsByOwner(req.auth!.userId);
  res.json({ meetings });
});

meetingsRouter.post('/', async (req: AuthedRequest, res) => {
  const { title, language } = req.body as { title?: string; language?: string };
  const meeting = await db.createMeeting({
    ownerId: req.auth!.userId,
    title: title || `Team Sync — ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    language: language || 'en',
  });
  res.status(201).json({ meeting });
});

meetingsRouter.post('/ask', async (req: AuthedRequest, res) => {
  try {
    const { question } = req.body as { question?: string };
    if (!question || !question.trim()) {
      res.status(400).json({ error: 'Question is required' });
      return;
    }

    const allSegments = await db.getAllSegmentsForOwner(req.auth!.userId);
    const meetingIds = Array.from(new Set(allSegments.map((s) => s.meetingId)));
    const speakersByMeeting = new Map<string, SpeakerDTO[]>();
    await Promise.all(
      meetingIds.map(async (id) => {
        speakersByMeeting.set(id, await db.getSpeakers(id));
      })
    );

    const answer = await answerMeetingQuestion(question.trim(), allSegments, speakersByMeeting);
    res.json(answer);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

meetingsRouter.get('/:id', async (req: AuthedRequest, res) => {
  const meeting = await db.getMeetingById(param(req.params.id));
  if (!meeting || meeting.ownerId !== req.auth!.userId) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }

  const [speakers, segments, notes, highlights, activeShare] = await Promise.all([
    db.getSpeakers(meeting.id),
    db.getSegments(meeting.id),
    db.getNotes(meeting.id),
    db.getHighlights(meeting.id),
    db.getActiveShareForMeeting(meeting.id),
  ]);

  res.json({ meeting, speakers, segments, notes, highlights, activeShare });
});

meetingsRouter.patch('/:id', async (req: AuthedRequest, res) => {
  const meeting = await db.getMeetingById(param(req.params.id));
  if (!meeting || meeting.ownerId !== req.auth!.userId) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }
  const { title, language } = req.body as { title?: string; language?: string };
  const updated = await db.updateMeeting(meeting.id, {
    ...(title !== undefined ? { title } : {}),
    ...(language !== undefined ? { language } : {}),
  });
  res.json({ meeting: updated });
});

meetingsRouter.delete('/:id', async (req: AuthedRequest, res) => {
  const meeting = await db.getMeetingById(param(req.params.id));
  if (!meeting || meeting.ownerId !== req.auth!.userId) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }
  if (meeting.audioFilename) {
    const filePath = path.join(env.uploadsDir, meeting.audioFilename);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  await db.deleteMeeting(meeting.id);
  res.json({ deleted: true });
});

meetingsRouter.post('/:id/audio', upload.single('audio'), async (req: AuthedRequest, res) => {
  const meeting = await db.getMeetingById(param(req.params.id));
  if (!meeting || meeting.ownerId !== req.auth!.userId) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: 'Audio file is required' });
    return;
  }
  const updated = await db.updateMeeting(meeting.id, { audioFilename: req.file.filename });
  res.json({ meeting: updated });
});

meetingsRouter.get('/:id/audio', async (req: AuthedRequest, res) => {
  const meeting = await db.getMeetingById(param(req.params.id));
  if (!meeting || meeting.ownerId !== req.auth!.userId || !meeting.audioFilename) {
    res.status(404).json({ error: 'Audio recording not found' });
    return;
  }
  const filePath = path.join(env.uploadsDir, meeting.audioFilename);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Audio file missing on disk' });
    return;
  }
  res.sendFile(filePath);
});

meetingsRouter.post('/:id/stop', async (req: AuthedRequest, res) => {
  try {
    const meeting = await db.getMeetingById(param(req.params.id));
    if (!meeting || meeting.ownerId !== req.auth!.userId) {
      res.status(404).json({ error: 'Meeting not found' });
      return;
    }

    const { durationSeconds } = req.body as { durationSeconds?: number };
    await db.updateMeeting(meeting.id, {
      status: 'processing',
      endedAt: new Date().toISOString(),
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    });

    const [segments, speakers] = await Promise.all([
      db.getSegments(meeting.id),
      db.getSpeakers(meeting.id),
    ]);

    const notes = await generateMeetingIntelligence(meeting.id, segments, speakers);
    await db.saveNotes(notes);
    const updated = await db.updateMeeting(meeting.id, { status: 'completed' });

    res.json({ meeting: updated, notes });
  } catch (err) {
    await db.updateMeeting(param(req.params.id), { status: 'failed' });
    res.status(500).json({ error: (err as Error).message });
  }
});

meetingsRouter.get('/:id/notes', async (req: AuthedRequest, res) => {
  const meeting = await db.getMeetingById(param(req.params.id));
  if (!meeting || meeting.ownerId !== req.auth!.userId) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }
  const notes = await db.getNotes(meeting.id);
  res.json({ notes });
});

meetingsRouter.post('/:id/highlights', async (req: AuthedRequest, res) => {
  const meeting = await db.getMeetingById(param(req.params.id));
  if (!meeting || meeting.ownerId !== req.auth!.userId) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }
  const { timestamp, note, segmentId } = req.body as { timestamp?: number; note?: string; segmentId?: string };
  const highlight = await db.addHighlight({
    meetingId: meeting.id,
    timestamp: timestamp ?? 0,
    note: note || 'Key moment',
    segmentId,
  });
  res.status(201).json({ highlight });
});

meetingsRouter.patch('/:id/speakers/:speakerKey', async (req: AuthedRequest, res) => {
  const meeting = await db.getMeetingById(param(req.params.id));
  if (!meeting || meeting.ownerId !== req.auth!.userId) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }
  const { displayName } = req.body as { displayName?: string };
  if (!displayName?.trim()) {
    res.status(400).json({ error: 'displayName is required' });
    return;
  }
  const speaker = await db.renameSpeaker(meeting.id, param(req.params.speakerKey), displayName);
  if (!speaker) {
    res.status(404).json({ error: 'Speaker not found' });
    return;
  }
  res.json({ speaker });
});

meetingsRouter.post('/:id/share', async (req: AuthedRequest, res) => {
  const meeting = await db.getMeetingById(param(req.params.id));
  if (!meeting || meeting.ownerId !== req.auth!.userId) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }
  const { includeAudio = false, expiresInHours = null } = req.body as {
    includeAudio?: boolean;
    expiresInHours?: number | null;
  };
  const { share, rawToken } = await db.createShareLink({
    meetingId: meeting.id,
    includeAudio,
    expiresInHours,
  });
  res.status(201).json({
    share,
    token: rawToken,
    sharePath: `/share/${rawToken}`,
  });
});

meetingsRouter.delete('/:id/share', async (req: AuthedRequest, res) => {
  const meeting = await db.getMeetingById(param(req.params.id));
  if (!meeting || meeting.ownerId !== req.auth!.userId) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }
  await db.revokeShareByMeeting(meeting.id);
  res.json({ revoked: true });
});

meetingsRouter.post('/:id/export-webhook', async (req: AuthedRequest, res) => {
  try {
    const meeting = await db.getMeetingById(param(req.params.id));
    if (!meeting || meeting.ownerId !== req.auth!.userId) {
      res.status(404).json({ error: 'Meeting not found' });
      return;
    }
    const notes = await db.getNotes(meeting.id);
    if (!notes || notes.actionItems.length === 0) {
      res.status(400).json({ error: 'No action items to export' });
      return;
    }

    const { webhookUrl, target = 'jira', itemIds } = req.body as {
      webhookUrl?: string;
      target?: 'jira' | 'azure-devops' | 'generic';
      itemIds?: string[];
    };

    if (!webhookUrl) {
      res.status(400).json({ error: 'webhookUrl is required' });
      return;
    }

    const selected = itemIds?.length
      ? notes.actionItems.filter((a) => itemIds.includes(a.id))
      : notes.actionItems;

    const result = await dispatchActionItemsWebhook({
      webhookUrl,
      target,
      meeting,
      actionItems: selected,
    });

    const selectedSet = new Set(selected.map((s) => s.id));
    notes.actionItems = notes.actionItems.map((item) =>
      selectedSet.has(item.id)
        ? {
            ...item,
            status: 'exported',
            exportedAt: new Date().toISOString(),
            exportTarget: target,
          }
        : item
    );
    await db.saveNotes(notes);

    res.json({ result, notes });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});
