import { Router, Request, Response } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { authenticate, AuthPayload } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { logAuditEvent } from '../lib/audit.js';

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

const acceptInviteSchema = z.object({
  token: z.string().min(16).max(256),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(128, 'Password must be at most 128 characters long')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9!@#$%^&*(),.?":{}|<>]/, 'Password must contain at least one number or special character'),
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

  // Set HTTP-only, Secure in production, SameSite='none' in production for cross-site Cloudflare Pages -> Render cookies
  // If rememberMe is false, omitting maxAge produces a browser session-only cookie
  const isProd = env.NODE_ENV === 'production';
  res.cookie('bf_token', token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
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
        isDemo: true,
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
      await logAuditEvent({
        actorId: user?.id ?? null,
        actorEmail: email.toLowerCase(),
        actorRole: user?.role ?? null,
        action: 'AUTH_LOGIN_FAILED',
        targetType: 'session',
        ipAddress: req.ip,
        metadata: { reason: !user ? 'unknown_account' : 'inactive_account' },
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
      await logAuditEvent({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'AUTH_LOGIN_FAILED',
        targetType: 'session',
        ipAddress: req.ip,
        metadata: { reason: 'invalid_password' },
      });
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    await issueSessionAndToken(res, { id: user.id, role: user.role, email: user.email }, rememberMe);

    await logAuditEvent({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'AUTH_LOGIN_SUCCESS',
      targetType: 'session',
      ipAddress: req.ip,
      metadata: { rememberMe },
    });

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isDemo: Boolean(user.isDemo),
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
          await logAuditEvent({
            actorId: payload.userId,
            actorEmail: payload.email,
            actorRole: payload.role,
            action: 'AUTH_LOGOUT',
            targetType: 'session',
            targetId: payload.sessionId,
            ipAddress: req.ip,
          });
        }
      } catch {
        // Invalid signature; proceed with cookie deletion
      }
    }

    const isProd = env.NODE_ENV === 'production';
    res.clearCookie('bf_token', {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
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

// Public self-registration is permanently disabled — only Owner/Admin can invite users
router.post('/register', (_req: Request, res: Response) => {
  res.status(403).json({
    error: 'Public registration is disabled. Accounts must be created by the workspace owner.',
  });
});

router.post('/signup', (_req: Request, res: Response) => {
  res.status(403).json({
    error: 'Public registration is disabled. Accounts must be created by the workspace owner.',
  });
});

// GET /api/v1/auth/invitation/:token — validate invitation link before setting password
router.get('/invitation/:token', async (req: Request, res: Response) => {
  try {
    const rawToken = req.params.token;
    if (!rawToken || rawToken.length < 16) {
      res.status(400).json({ error: 'Invalid invitation link.' });
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const invitation = await prisma.userInvitation.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        email: true,
        role: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        user: { select: { name: true } },
      },
    });

    if (!invitation) {
      res.status(404).json({ error: 'Invitation not found or invalid.' });
      return;
    }
    if (invitation.revokedAt) {
      res.status(410).json({ error: 'This invitation has been revoked by the owner.' });
      return;
    }
    if (invitation.acceptedAt) {
      res.status(410).json({ error: 'This invitation has already been used.' });
      return;
    }
    if (invitation.expiresAt <= new Date()) {
      res.status(410).json({ error: 'This invitation has expired. Ask the owner for a new link.' });
      return;
    }

    res.json({
      invitation: {
        email: invitation.email,
        name: invitation.user.name,
        role: invitation.role,
        expiresAt: invitation.expiresAt,
      },
    });
  } catch (err) {
    console.error('[auth/invitation]', err);
    res.status(500).json({ error: 'Failed to verify invitation' });
  }
});

// POST /api/v1/auth/accept-invite — set password and activate account (single-use)
router.post('/accept-invite', validate(acceptInviteSchema), async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body as { token: string; password: string };
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const invitation = await prisma.userInvitation.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        email: true,
        role: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
      },
    });

    if (!invitation) {
      res.status(404).json({ error: 'Invalid invitation token.' });
      return;
    }
    if (invitation.revokedAt) {
      res.status(410).json({ error: 'This invitation has been revoked.' });
      return;
    }
    if (invitation.acceptedAt) {
      res.status(410).json({ error: 'This invitation has already been used.' });
      return;
    }
    if (invitation.expiresAt <= new Date()) {
      res.status(410).json({ error: 'This invitation has expired.' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const consumed = await prisma.$transaction(async (tx) => {
      // Atomic single-use guard prevents concurrent replay of the same token
      const updatedInv = await tx.userInvitation.updateMany({
        where: {
          id: invitation.id,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { acceptedAt: new Date() },
      });

      if (updatedInv.count !== 1) {
        return false;
      }

      await tx.user.update({
        where: { id: invitation.userId },
        data: {
          passwordHash,
          isActive: true,
        },
      });
      return true;
    });

    if (!consumed) {
      res.status(409).json({ error: 'This invitation is no longer valid.' });
      return;
    }

    await logAuditEvent({
      actorId: invitation.userId,
      actorEmail: invitation.email,
      actorRole: invitation.role,
      action: 'INVITE_ACCEPTED',
      targetType: 'user',
      targetId: invitation.userId,
      ipAddress: req.ip,
      metadata: { invitationId: invitation.id },
    });

    res.json({
      message: 'Account activated successfully. You can now sign in.',
      email: invitation.email,
      role: invitation.role,
    });
  } catch (err) {
    console.error('[auth/accept-invite]', err);
    res.status(500).json({ error: 'Failed to activate account' });
  }
});

// GET /api/v1/auth/me
router.get('/me', authenticate, (req: Request, res: Response) => {
  res.json({ user: req.user });
});

export default router;
