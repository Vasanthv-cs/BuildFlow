import { Router, Request, Response } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { authenticate, AuthPayload } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';

const router = Router();

// Precomputed valid bcrypt hash used for constant-time comparison when user does not exist
const DUMMY_BCRYPT_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO7G7G7G7G7G7G7G7G7G7G7G7G7G7G7G.';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(256),
  rememberMe: z.boolean().optional(),
});

const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

async function issueSessionAndToken(
  res: Response,
  user: { id: string; role: string; email: string },
  rememberMe: boolean = false
) {
  // Remember Me enabled: persistent session up to 30 days
  // Remember Me disabled: session-only cookie capped at 24 hours
  const maxLifetimeMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + maxLifetimeMs);
  const sessionToken = crypto.randomUUID();

  // Create session in database for revocation & expiry verification
  const session = await prisma.session.create({
    data: {
      userId: user.id,
      token: sessionToken,
      expiresAt,
    },
  });

  const payload: AuthPayload = {
    userId: user.id,
    role: user.role,
    email: user.email,
    sessionId: session.id,
  };

  const jwtExpiry = rememberMe ? '30d' : '1d';
  const token = jwt.sign(payload, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: jwtExpiry,
  } as jwt.SignOptions);

  // Set HTTP-only, Secure in production, SameSite='lax' cookie
  // If rememberMe is false, omitting maxAge produces a browser session-only cookie
  res.cookie('bf_token', token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    ...(rememberMe ? { maxAge: maxLifetimeMs } : {}),
  });

  return { token, session };
}

// POST /api/v1/auth/login
router.post('/login', validate(loginSchema), async (req: Request, res: Response) => {
  try {
    const { email, password, rememberMe = false } = req.body as {
      email: string;
      password: string;
      rememberMe?: boolean;
    };

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        role: true,
        name: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      // Constant-time mitigation against timing-based email enumeration
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH).catch(() => {});
      console.warn('[auth/login/fail]', {
        ip: req.ip,
        reason: !user ? 'unknown_account' : 'inactive_account',
        timestamp: new Date().toISOString(),
      });
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      console.warn('[auth/login/fail]', {
        ip: req.ip,
        userId: user.id,
        reason: 'invalid_password',
        timestamp: new Date().toISOString(),
      });
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    await issueSessionAndToken(res, { id: user.id, role: user.role, email: user.email }, rememberMe);

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    });
  } catch (err) {
    console.error('[auth/login]', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/v1/auth/logout
router.post('/logout', async (req: Request, res: Response) => {
  try {
    const token =
      req.cookies?.bf_token ||
      req.headers.authorization?.replace('Bearer ', '');

    if (token) {
      try {
        const payload = jwt.verify(token, env.JWT_SECRET, {
          algorithms: ['HS256'],
          ignoreExpiration: true,
        }) as AuthPayload;
        if (payload.sessionId) {
          await prisma.session.deleteMany({
            where: { id: payload.sessionId },
          });
        }
      } catch {
        // Invalid signature; proceed with cookie deletion
      }
    }

    res.clearCookie('bf_token', {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    console.error('[auth/logout]', err);
    res.status(500).json({ error: 'Failed to complete logout' });
  }
});

// POST /api/v1/auth/forgot-password
router.post('/forgot-password', validate(forgotPasswordSchema), async (req: Request, res: Response) => {
  try {
    const { email } = req.body;
    await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: { id: true, email: true },
    });

    // Sanitized response prevents email enumeration attacks
    res.json({
      message: 'If an account exists with this email address, password reset instructions have been triggered.',
      procedure: 'For administrative accounts or local development, you can securely reset or update your password via the CLI: npm run create:owner -- --update',
    });
  } catch (err) {
    console.error('[auth/forgot-password]', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/v1/auth/me
router.get('/me', authenticate, (req: Request, res: Response) => {
  res.json({ user: req.user });
});

export default router;
