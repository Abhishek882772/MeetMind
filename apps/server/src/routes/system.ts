import { Router } from 'express';
import { SystemCapabilities } from '@meetmind/shared';
import { getDbMode } from '../db/store';
import { getActiveLlmProvider } from '../services/ai/intelligence';
import { DeepgramLiveSession } from '../services/stt/deepgramStream';

export const systemRouter = Router();

systemRouter.get('/capabilities', (_req, res) => {
  const caps: SystemCapabilities = {
    database: getDbMode(),
    sttProvider: DeepgramLiveSession.isConfigured() ? 'deepgram' : 'browser-speech-fallback',
    llmProvider: getActiveLlmProvider(),
    supportsDemoSimulation: true,
  };
  res.json(caps);
});
