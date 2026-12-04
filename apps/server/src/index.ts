import http from 'http';
import express from 'express';
import cors from 'cors';
import { env } from './config/env';
import { initDatabase } from './db/store';
import { authRouter } from './routes/auth';
import { meetingsRouter } from './routes/meetings';
import { sharesRouter } from './routes/shares';
import { systemRouter } from './routes/system';
import { attachMeetingSocket } from './sockets/meetingSocket';

async function bootstrap() {
  await initDatabase();

  const app = express();
  app.use(
    cors({
      origin: env.clientOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '10mb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'meetmind-server', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/meetings', meetingsRouter);
  app.use('/api/share', sharesRouter);
  app.use('/api/system', systemRouter);

  const server = http.createServer(app);
  attachMeetingSocket(server);

  server.listen(env.port, () => {
    console.log(`[MeetMind Server] Listening on http://localhost:${env.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('[MeetMind Server] Fatal startup error:', err);
  process.exit(1);
});
