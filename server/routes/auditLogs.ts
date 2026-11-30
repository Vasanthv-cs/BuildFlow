import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma.js';
import { authenticate, authorize } from '../middleware/authenticate.js';

const router = Router();

router.use(authenticate, authorize('owner', 'admin'), (req: Request, res: Response, next) => {
  if (req.user?.isDemo) {
    res.status(403).json({ error: 'Demo accounts cannot access workspace audit logs.' });
    return;
  }
  next();
});

// GET /api/v1/audit-logs (read-only)
router.get('/', async (req: Request, res: Response) => {
  try {
    const { action, projectId, actorId, limit } = req.query as {
      action?: string;
      projectId?: string;
      actorId?: string;
      limit?: string;
    };

    const take = Math.min(Math.max(Number(limit) || 100, 1), 200);

    const logs = await prisma.auditLog.findMany({
      where: {
        ...(action ? { action } : {}),
        ...(projectId ? { projectId } : {}),
        ...(actorId ? { actorId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take,
    });

    res.json({ logs });
  } catch (err) {
    console.error('[audit-logs/list]', err);
    res.status(500).json({ error: 'Failed to load audit logs' });
  }
});

export default router;
