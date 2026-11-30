import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, authorize } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';

const router = Router();
router.use(authenticate);

const workerSchema = z.object({
  name: z.string().min(1),
  role: z.string().min(1),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  address: z.string().optional(),
  dailyWage: z.string().optional(), // Decimal string
  overtimeRate: z.string().optional(),
  joinDate: z.string().optional(),
  skills: z.array(z.string()).optional(),
  emergencyContact: z.string().optional(),
  aadhaarLast4: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'Aadhaar Last 4 Digits must be exactly 4 numeric digits')
    .optional()
    .nullable()
    .or(z.literal('')),
  alternativeWorkerId: z.string().trim().max(64).optional().nullable().or(z.literal('')),
  notes: z.string().optional(),
});

function sanitizeWorkerForRole<T extends Record<string, any>>(worker: T, role: string): T {
  if (role === 'owner' || role === 'admin') return worker;
  const { aadhaarLast4: _a, alternativeWorkerId: _alt, ...rest } = worker;
  return rest as T;
}

// GET /api/v1/workers
router.get('/', async (req: Request, res: Response) => {
  try {
    const { role, userId } = req.user!;

    // Clients cannot access internal workforce directories
    if (role === 'client') {
      res.status(403).json({ error: 'Forbidden: Clients cannot access workforce directories' });
      return;
    }

    const { search, page = '1', limit = '20' } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

    // Workers can only see their own profile
    if (role === 'worker') {
      const worker = await prisma.worker.findFirst({
        where: { userId },
        include: { _count: { select: { attendance: true } } },
      });
      res.json({ workers: worker ? [sanitizeWorkerForRole(worker, role)] : [], total: worker ? 1 : 0 });
      return;
    }

    const isDemo = Boolean(req.user!.isDemo);
    const where: Record<string, unknown> = { isDemo };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' as const } },
        { role: { contains: search, mode: 'insensitive' as const } },
        { phone: { contains: search } },
      ];
    }

    const [workers, total] = await Promise.all([
      prisma.worker.findMany({
        where,
        skip,
        take,
        include: {
          _count: { select: { attendance: true } },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.worker.count({ where }),
    ]);

    res.json({ workers: workers.map((w) => sanitizeWorkerForRole(w, role)), total });
  } catch (err) {
    console.error('[workers/GET]', err);
    res.status(500).json({ error: 'Failed to fetch workers' });
  }
});

// GET /api/v1/workers/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { role, userId } = req.user!;

    // Clients cannot access individual worker details
    if (role === 'client') {
      res.status(403).json({ error: 'Forbidden: Clients cannot access worker details' });
      return;
    }

    const worker = await prisma.worker.findFirst({
      where: { id: req.params.id, isDemo: Boolean(req.user!.isDemo) },
      include: {
        attendance: { orderBy: { date: 'desc' }, take: 30 },
        wages: { orderBy: { weekStart: 'desc' }, take: 10 },
      },
    });

    if (!worker) {
      res.status(404).json({ error: 'Worker not found' });
      return;
    }

    // Worker can only see their own record
    if (role === 'worker' && worker.userId !== userId) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    res.json({ worker: sanitizeWorkerForRole(worker, role) });
  } catch (err) {
    console.error('[workers/GET/:id]', err);
    res.status(500).json({ error: 'Failed to fetch worker' });
  }
});

// POST /api/v1/workers
router.post(
  '/',
  authorize('owner', 'admin'),
  validate(workerSchema),
  async (req: Request, res: Response) => {
    try {
      const worker = await prisma.worker.create({
        data: {
          ...req.body,
          isDemo: Boolean(req.user!.isDemo),
          aadhaarLast4: req.body.aadhaarLast4 ? String(req.body.aadhaarLast4).trim() : null,
          alternativeWorkerId: req.body.alternativeWorkerId
            ? String(req.body.alternativeWorkerId).trim()
            : null,
          joinDate: req.body.joinDate ? new Date(req.body.joinDate) : null,
          skills: req.body.skills ?? [],
        },
      });
      res.status(201).json({ worker });
    } catch (err) {
      console.error('[workers/POST]', err);
      res.status(500).json({ error: 'Failed to create worker' });
    }
  }
);

// PATCH /api/v1/workers/:id
router.patch(
  '/:id',
  authorize('owner', 'admin'),
  validate(workerSchema.partial()),
  async (req: Request, res: Response) => {
    try {
      const existing = await prisma.worker.findFirst({
        where: { id: req.params.id, isDemo: Boolean(req.user!.isDemo) },
        select: { id: true },
      });
      if (!existing) {
        res.status(404).json({ error: 'Worker not found' });
        return;
      }
      const worker = await prisma.worker.update({
        where: { id: req.params.id },
        data: {
          ...req.body,
          ...(req.body.aadhaarLast4 !== undefined
            ? { aadhaarLast4: req.body.aadhaarLast4 ? String(req.body.aadhaarLast4).trim() : null }
            : {}),
          ...(req.body.alternativeWorkerId !== undefined
            ? {
                alternativeWorkerId: req.body.alternativeWorkerId
                  ? String(req.body.alternativeWorkerId).trim()
                  : null,
              }
            : {}),
          joinDate: req.body.joinDate ? new Date(req.body.joinDate) : undefined,
        },
      });
      res.json({ worker: sanitizeWorkerForRole(worker, req.user!.role) });
    } catch (err) {
      console.error('[workers/PATCH/:id]', err);
      res.status(500).json({ error: 'Failed to update worker' });
    }
  }
);

// DELETE /api/v1/workers/:id
router.delete('/:id', authorize('owner', 'admin'), async (req: Request, res: Response) => {
  try {
    const existing = await prisma.worker.findFirst({
      where: { id: req.params.id, isDemo: Boolean(req.user!.isDemo) },
      select: { id: true },
    });
    if (!existing) {
      res.status(404).json({ error: 'Worker not found' });
      return;
    }
    await prisma.worker.update({
      where: { id: req.params.id },
      data: { isActive: false },
    });
    res.json({ message: 'Worker deactivated' });
  } catch (err) {
    console.error('[workers/DELETE/:id]', err);
    res.status(500).json({ error: 'Failed to deactivate worker' });
  }
});

export default router;
