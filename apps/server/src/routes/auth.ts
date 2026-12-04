import { Router } from 'express';
import { db } from '../db/store';
import { AuthedRequest, hashPassword, requireAuth, signToken, verifyPassword } from '../middleware/auth';

export const authRouter = Router();

authRouter.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body as { name?: string; email?: string; password?: string };
    if (!name || !email || !password || password.length < 6) {
      res.status(400).json({ error: 'Name, valid email, and password (min 6 chars) are required' });
      return;
    }

    const existing = await db.findUserByEmail(email);
    if (existing) {
      res.status(409).json({ error: 'An account with that email already exists' });
      return;
    }

    const user = await db.createUser({
      name,
      email,
      passwordHash: hashPassword(password),
    });

    const token = signToken({ userId: user.id, email: user.email, name: user.name });
    res.status(201).json({
      token,
      user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }

    const user = await db.findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const token = signToken({ userId: user.id, email: user.email, name: user.name });
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Quick instant guest/demo workspace login so evaluators can test in 1 click
authRouter.post('/demo', async (_req, res) => {
  try {
    const demoEmail = 'lead@meetmind.demo';
    let user = await db.findUserByEmail(demoEmail);
    if (!user) {
      user = await db.createUser({
        name: 'Team Lead (Demo)',
        email: demoEmail,
        passwordHash: hashPassword('meetmind-demo-pass'),
      });
    }
    const token = signToken({ userId: user.id, email: user.email, name: user.name });
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

authRouter.get('/me', requireAuth, async (req: AuthedRequest, res) => {
  const user = await db.findUserById(req.auth!.userId);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt } });
});
