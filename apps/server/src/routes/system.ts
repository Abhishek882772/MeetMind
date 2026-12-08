import { Router } from 'express';
import { SystemCapabilities } from '@meetmind/shared';
import { getDbMode } from '../db/store';
import { getActiveLlmProvider } from '../services/ai/intelligence';
import { ChunkedSttSession } from '../services/stt/chunkedStt';
import { DeepgramLiveSession } from '../services/stt/deepgramStream';

export const systemRouter = Router();

systemRouter.get('/capabilities', (_req, res) => {
  const sttProvider: SystemCapabilities['sttProvider'] = DeepgramLiveSession.isConfigured()
    ? 'deepgram'
    : ChunkedSttSession.isConfigured()
      ? 'gemini-chunked-and-web-speech'
      : 'browser-speech-fallback';

  const caps: SystemCapabilities = {
    database: getDbMode(),
    sttProvider,
    llmProvider: getActiveLlmProvider(),
    supportsDemoSimulation: true,
  };
  res.json(caps);
});
