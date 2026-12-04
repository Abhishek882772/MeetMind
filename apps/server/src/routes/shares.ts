import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { SharedMeetingPayload } from '@meetmind/shared';
import { env } from '../config/env';
import { db } from '../db/store';
import { AuthedRequest, requireAuth } from '../middleware/auth';

export const sharesRouter = Router();

const param = (v: string | string[]) => (Array.isArray(v) ? v[0] : v);

sharesRouter.get('/:token', async (req, res) => {
  const token = param(req.params.token);
  const share = await db.findShareByRawToken(token);
  if (!share || !share.isActive) {
    res.status(404).json({ error: 'Shared meeting link is invalid or has been revoked' });
    return;
  }
  if (share.expiresAt && new Date(share.expiresAt).getTime() < Date.now()) {
    res.status(410).json({ error: 'This shared meeting link has expired' });
    return;
  }

  const meeting = await db.getMeetingById(share.meetingId);
  if (!meeting) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }

  const [speakers, segments, notes, highlights] = await Promise.all([
    db.getSpeakers(meeting.id),
    db.getSegments(meeting.id),
    db.getNotes(meeting.id),
    db.getHighlights(meeting.id),
  ]);

  const payload: SharedMeetingPayload = {
    meeting: {
      id: meeting.id,
      title: meeting.title,
      language: meeting.language,
      status: meeting.status,
      startedAt: meeting.startedAt,
      endedAt: meeting.endedAt,
      durationSeconds: meeting.durationSeconds,
      hasAudio: Boolean(share.includeAudio && meeting.audioFilename),
    },
    audioUrl: share.includeAudio && meeting.audioFilename ? `/api/share/${param(req.params.token)}/audio` : null,
    speakers,
    segments,
    notes,
    highlights,
  };

  res.json(payload);
});

sharesRouter.get('/:token/audio', async (req, res) => {
  const share = await db.findShareByRawToken(param(req.params.token));
  if (!share || !share.isActive || !share.includeAudio) {
    res.status(403).json({ error: 'Audio playback is not enabled for this share link' });
    return;
  }
  if (share.expiresAt && new Date(share.expiresAt).getTime() < Date.now()) {
    res.status(410).json({ error: 'Share link expired' });
    return;
  }
  const meeting = await db.getMeetingById(share.meetingId);
  if (!meeting?.audioFilename) {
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

sharesRouter.delete('/:token', requireAuth, async (req: AuthedRequest, res) => {
  const revoked = await db.revokeShareByToken(param(req.params.token), req.auth!.userId);
  if (!revoked) {
    res.status(404).json({ error: 'Share link not found or unauthorized' });
    return;
  }
  res.json({ revoked: true });
});
