import { Router, Request, Response } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, authorize } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { logAuditEvent } from '../lib/audit.js';

const router = Router();

// All user management endpoints require authenticated Real Owner or Admin (demo accounts blocked)
router.use(authenticate, authorize('owner', 'admin'), (req: Request, res: Response, next) => {
  if (req.user?.isDemo) {
    res.status(403).json({ error: 'Demo accounts cannot access workspace user management.' });
    return;
  }
  next();
});

const INVITABLE_ROLES = ['supervisor', 'worker', 'client'] as const;

const inviteUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(30).optional().nullable(),
  role: z.enum(INVITABLE_ROLES),
  projectIds: z.array(z.string().min(1)).optional().default([]),
  workerDetails: z
    .object({
      tradeRole: z.string().trim().max(80).optional(),
      dailyWage: z.union([z.number().nonnegative(), z.string()]).optional(),
    })
    .optional(),
  clientDetails: z
    .object({
      existingClientId: z.string().optional(),
      address: z.string().trim().max(300).optional(),
      gstNumber: z.string().trim().max(30).optional(),
    })
    .optional(),
});

const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  role: z.enum(INVITABLE_ROLES).optional(),
  projectIds: z.array(z.string().min(1)).optional(),
});

const statusSchema = z.object({
  isActive: z.boolean(),
});

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

// GET /api/v1/users
router.get('/', async (_req: Request, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      where: { isDemo: false },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        phone: true,
        createdAt: true,
        updatedAt: true,
        worker: { select: { id: true, name: true, role: true, dailyWage: true } },
        client: { select: { id: true, name: true, phone: true } },
        _count: { select: { sessions: true } },
        invitations: {
          where: { acceptedAt: null, revokedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, expiresAt: true, createdAt: true },
        },
      },
    });

    const userIds = users.map((u) => u.id);
    const assignments = userIds.length > 0
      ? await prisma.projectAssignment.findMany({
          where: { userId: { in: userIds } },
          include: { project: { select: { id: true, name: true, status: true } } },
        })
      : [];

    const assignmentsByUser = new Map<string, Array<{ projectId: string; projectName: string; status: string }>>();
    for (const a of assignments) {
      const list = assignmentsByUser.get(a.userId) ?? [];
      list.push({ projectId: a.projectId, projectName: a.project.name, status: a.project.status });
      assignmentsByUser.set(a.userId, list);
    }

    const enriched = users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      isActive: u.isActive,
      phone: u.phone,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
      activeSessions: u._count.sessions,
      pendingInvitation: u.invitations[0] ?? null,
      assignedProjects: assignmentsByUser.get(u.id) ?? [],
      workerProfile: u.worker,
      clientProfile: u.client,
    }));

    res.json({ users: enriched });
  } catch (err) {
    console.error('[users/list]', err);
    res.status(500).json({ error: 'Failed to load users' });
  }
});

// POST /api/v1/users/invite
router.post('/invite', validate(inviteUserSchema), async (req: Request, res: Response) => {
  try {
    const actor = req.user!;
    const {
      name,
      email,
      phone,
      role,
      projectIds,
      workerDetails,
      clientDetails,
    } = req.body as z.infer<typeof inviteUserSchema>;

    const normalizedEmail = email.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      res.status(409).json({ error: 'An account with this email address already exists.' });
      return;
    }

    // Validate projectIds if provided (must belong to real workspace, never demo projects)
    const uniqueProjectIds = Array.from(new Set(projectIds ?? []));
    if (uniqueProjectIds.length > 0) {
      const foundProjects = await prisma.project.findMany({
        where: { id: { in: uniqueProjectIds }, isDemo: false },
        select: { id: true },
      });
      if (foundProjects.length !== uniqueProjectIds.length) {
        res.status(400).json({ error: 'One or more selected projects do not exist in your workspace.' });
        return;
      }
    }

    // Cryptographically random 256-bit single-use token; only SHA-256 hash stored in DB
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000); // 72 hours
    const unloginablePlaceholderHash = `!PENDING_INVITE_${crypto.randomUUID()}`;

    const result = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          email: normalizedEmail,
          name,
          phone: phone || null,
          role,
          passwordHash: unloginablePlaceholderHash,
          isActive: false, // Activated only after user completes invitation setup
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          phone: true,
          createdAt: true,
        },
      });

      const invitation = await tx.userInvitation.create({
        data: {
          userId: createdUser.id,
          email: normalizedEmail,
          role,
          tokenHash,
          expiresAt,
          createdById: actor.userId,
        },
        select: { id: true, expiresAt: true, createdAt: true },
      });

      if (uniqueProjectIds.length > 0) {
        await tx.projectAssignment.createMany({
          data: uniqueProjectIds.map((projectId) => ({
            projectId,
            userId: createdUser.id,
            role,
          })),
          skipDuplicates: true,
        });
      }

      if (role === 'worker' || role === 'supervisor') {
        const dailyWageStr =
          workerDetails?.dailyWage !== undefined && workerDetails.dailyWage !== ''
            ? String(Number(workerDetails.dailyWage))
            : null;
        await tx.worker.create({
          data: {
            userId: createdUser.id,
            name,
            email: normalizedEmail,
            phone: phone || null,
            role: workerDetails?.tradeRole || (role === 'supervisor' ? 'Supervisor' : 'Worker'),
            dailyWage: dailyWageStr,
            isActive: true,
          },
        });
      } else if (role === 'client') {
        if (clientDetails?.existingClientId) {
          const existingClient = await tx.client.findUnique({
            where: { id: clientDetails.existingClientId },
          });
          if (existingClient && !existingClient.userId) {
            await tx.client.update({
              where: { id: existingClient.id },
              data: { userId: createdUser.id },
            });
          } else {
            await tx.client.create({
              data: {
                userId: createdUser.id,
                name,
                email: normalizedEmail,
                phone: phone || null,
                address: clientDetails?.address || null,
                gstNumber: clientDetails?.gstNumber || null,
                isActive: true,
              },
            });
          }
        } else {
          await tx.client.create({
            data: {
              userId: createdUser.id,
              name,
              email: normalizedEmail,
              phone: phone || null,
              address: clientDetails?.address || null,
              gstNumber: clientDetails?.gstNumber || null,
              isActive: true,
            },
          });
        }
      }

      return { createdUser, invitation };
    });

    await logAuditEvent({
      actorId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'USER_INVITED',
      targetType: 'user',
      targetId: result.createdUser.id,
      ipAddress: req.ip,
      metadata: {
        invitedEmail: normalizedEmail,
        role,
        projectIds: uniqueProjectIds,
        invitationId: result.invitation.id,
      },
    });

    res.status(201).json({
      user: result.createdUser,
      invitation: {
        id: result.invitation.id,
        expiresAt: result.invitation.expiresAt,
        invitePath: `/accept-invite?token=${rawToken}`,
      },
    });
  } catch (err) {
    console.error('[users/invite]', err);
    res.status(500).json({ error: 'Failed to create user invitation' });
  }
});

// PATCH /api/v1/users/:id
router.patch('/:id', validate(updateUserSchema), async (req: Request, res: Response) => {
  try {
    const actor = req.user!;
    const { id } = req.params;
    const { name, phone, role, projectIds } = req.body as z.infer<typeof updateUserSchema>;

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target || target.isDemo) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    // Prevent modifying owner accounts or self-role modification
    if (target.role === 'owner' && (role || id !== actor.userId)) {
      res.status(403).json({ error: 'Owner account role cannot be modified via User Management.' });
      return;
    }
    if (id === actor.userId && role && role !== target.role) {
      res.status(403).json({ error: 'Users cannot change their own role.' });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(phone !== undefined ? { phone } : {}),
          ...(role !== undefined && target.role !== 'owner' ? { role } : {}),
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          phone: true,
          updatedAt: true,
        },
      });

      if (projectIds !== undefined) {
        const uniqueIds = Array.from(new Set(projectIds));
        await tx.projectAssignment.deleteMany({ where: { userId: id } });
        if (uniqueIds.length > 0) {
          await tx.projectAssignment.createMany({
            data: uniqueIds.map((projectId) => ({
              projectId,
              userId: id,
              role: user.role,
            })),
            skipDuplicates: true,
          });
        }
      }

      return user;
    });

    await logAuditEvent({
      actorId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'USER_UPDATED',
      targetType: 'user',
      targetId: id,
      ipAddress: req.ip,
      metadata: {
        updatedFields: Object.keys(req.body),
        newRole: updated.role,
        projectIds,
      },
    });

    res.json({ user: updated });
  } catch (err) {
    console.error('[users/update]', err);
    res.status(500).json({ error: 'Failed to update user' });
  }
});

// PATCH /api/v1/users/:id/status
router.patch('/:id/status', validate(statusSchema), async (req: Request, res: Response) => {
  try {
    const actor = req.user!;
    const { id } = req.params;
    const { isActive } = req.body as { isActive: boolean };

    if (id === actor.userId && !isActive) {
      res.status(400).json({ error: 'You cannot deactivate your own active owner account.' });
      return;
    }

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target || target.isDemo) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (target.role === 'owner' && !isActive) {
      res.status(403).json({ error: 'Owner accounts cannot be deactivated here.' });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: { isActive },
        select: { id: true, email: true, name: true, role: true, isActive: true },
      });
      if (!isActive) {
        // Immediately revoke all active sessions when deactivating
        await tx.session.deleteMany({ where: { userId: id } });
      }
      return user;
    });

    await logAuditEvent({
      actorId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      targetType: 'user',
      targetId: id,
      ipAddress: req.ip,
      metadata: { targetEmail: updated.email, isActive },
    });

    res.json({ user: updated });
  } catch (err) {
    console.error('[users/status]', err);
    res.status(500).json({ error: 'Failed to update account status' });
  }
});

// POST /api/v1/users/:id/revoke-sessions
router.post('/:id/revoke-sessions', async (req: Request, res: Response) => {
  try {
    const actor = req.user!;
    const { id } = req.params;

    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, isDemo: true },
    });
    if (!target || target.isDemo) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const deleted = await prisma.session.deleteMany({ where: { userId: id } });

    await logAuditEvent({
      actorId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'USER_SESSIONS_REVOKED',
      targetType: 'user',
      targetId: id,
      ipAddress: req.ip,
      metadata: { targetEmail: target.email, sessionsRevoked: deleted.count },
    });

    res.json({ message: 'All active sessions revoked', sessionsRevoked: deleted.count });
  } catch (err) {
    console.error('[users/revoke-sessions]', err);
    res.status(500).json({ error: 'Failed to revoke sessions' });
  }
});

// POST /api/v1/users/:id/reset-access
router.post('/:id/reset-access', async (req: Request, res: Response) => {
  try {
    const actor = req.user!;
    const { id } = req.params;

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target || target.isDemo) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (target.role === 'owner') {
      res.status(403).json({ error: 'Owner password must be rotated via the secure CLI script.' });
      return;
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

    const invitation = await prisma.$transaction(async (tx) => {
      // Revoke active sessions and prior unaccepted invitations
      await tx.session.deleteMany({ where: { userId: id } });
      await tx.userInvitation.updateMany({
        where: { userId: id, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      return tx.userInvitation.create({
        data: {
          userId: id,
          email: target.email,
          role: target.role,
          tokenHash,
          expiresAt,
          createdById: actor.userId,
        },
        select: { id: true, expiresAt: true },
      });
    });

    await logAuditEvent({
      actorId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'USER_ACCESS_RESET',
      targetType: 'user',
      targetId: id,
      ipAddress: req.ip,
      metadata: { targetEmail: target.email, invitationId: invitation.id },
    });

    res.json({
      message: 'Sessions revoked and fresh setup link generated.',
      invitation: {
        id: invitation.id,
        expiresAt: invitation.expiresAt,
        invitePath: `/accept-invite?token=${rawToken}`,
      },
    });
  } catch (err) {
    console.error('[users/reset-access]', err);
    res.status(500).json({ error: 'Failed to reset account access' });
  }
});

// GET /api/v1/users/invitations
router.get('/invitations', async (_req: Request, res: Response) => {
  try {
    const invitations = await prisma.userInvitation.findMany({
      where: { user: { isDemo: false } },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        userId: true,
        email: true,
        role: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        createdAt: true,
        user: { select: { name: true, isActive: true } },
      },
    });
    res.json({ invitations });
  } catch (err) {
    console.error('[users/invitations]', err);
    res.status(500).json({ error: 'Failed to load invitations' });
  }
});

// POST /api/v1/users/invitations/:id/revoke
router.post('/invitations/:id/revoke', async (req: Request, res: Response) => {
  try {
    const actor = req.user!;
    const { id } = req.params;

    const inv = await prisma.userInvitation.findUnique({ where: { id } });
    if (!inv) {
      res.status(404).json({ error: 'Invitation not found' });
      return;
    }
    if (inv.acceptedAt) {
      res.status(400).json({ error: 'Invitation has already been accepted.' });
      return;
    }

    await prisma.userInvitation.update({
      where: { id },
      data: { revokedAt: new Date() },
    });

    await logAuditEvent({
      actorId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'INVITE_REVOKED',
      targetType: 'invitation',
      targetId: id,
      ipAddress: req.ip,
      metadata: { email: inv.email, role: inv.role },
    });

    res.json({ message: 'Invitation revoked' });
  } catch (err) {
    console.error('[users/invitations/revoke]', err);
    res.status(500).json({ error: 'Failed to revoke invitation' });
  }
});

export default router;
