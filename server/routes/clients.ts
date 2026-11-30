import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, authorize } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';

const router = Router();
router.use(authenticate);

const createClientSchema = z.object({
  name: z.string().min(1),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().optional(),
  address: z.string().optional(),
  gstNumber: z.string().optional(),
  notes: z.string().optional(),
});

const updateClientSchema = createClientSchema.partial();

// GET /api/v1/clients
router.get('/', async (req: Request, res: Response) => {
  try {
    const { role, userId } = req.user!;
    const isDemo = Boolean(req.user!.isDemo);

    // Workers cannot access client directories
    if (role === 'worker') {
      res.status(403).json({ error: 'Forbidden: Workers cannot access client directories' });
      return;
    }

    // Clients can only access their own client profile
    if (role === 'client') {
      const client = await prisma.client.findFirst({
        where: { userId },
        include: { _count: { select: { projects: true } } },
      });
      res.json({ clients: client ? [client] : [], total: client ? 1 : 0 });
      return;
    }

    const { search, page = '1', limit = '20' } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

    const where: Record<string, unknown> = { isDemo };

    // Supervisors only see clients for projects assigned to them
    if (role === 'supervisor') {
      where.projects = { some: { assignments: { some: { userId } } } };
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' as const } },
        { email: { contains: search, mode: 'insensitive' as const } },
        { phone: { contains: search } },
      ];
    }

    const [clients, total] = await Promise.all([
      prisma.client.findMany({
        where,
        skip,
        take,
        include: { _count: { select: { projects: true } } },
        orderBy: { name: 'asc' },
      }),
      prisma.client.count({ where }),
    ]);

    res.json({ clients, total });
  } catch (err) {
    console.error('[clients/GET]', err);
    res.status(500).json({ error: 'Failed to fetch clients' });
  }
});

// GET /api/v1/clients/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { role, userId } = req.user!;
    const isDemo = Boolean(req.user!.isDemo);

    if (role === 'worker') {
      res.status(403).json({ error: 'Forbidden: Workers cannot access client details' });
      return;
    }

    const client = await prisma.client.findFirst({
      where: { id: req.params.id, isDemo },
      include: {
        projects: {
          select: { id: true, name: true, status: true, budget: true },
        },
        payments: { orderBy: { date: 'desc' }, take: 10 },
      },
    });

    if (!client) {
      res.status(404).json({ error: 'Client not found' });
      return;
    }

    // Client can only view their own record
    if (role === 'client' && client.userId !== userId) {
      res.status(403).json({ error: 'Forbidden: You do not have access to this client record' });
      return;
    }

    // Supervisor must be assigned to at least one project for this client
    if (role === 'supervisor') {
      const hasAssignment = await prisma.projectAssignment.findFirst({
        where: {
          userId,
          project: { clientId: req.params.id },
        },
      });
      if (!hasAssignment) {
        res.status(403).json({ error: 'Forbidden: You are not assigned to any projects for this client' });
        return;
      }
    }

    res.json({ client });
  } catch (err) {
    console.error('[clients/GET/:id]', err);
    res.status(500).json({ error: 'Failed to fetch client' });
  }
});

// POST /api/v1/clients (Owner & Admin only)
router.post('/', authorize('owner', 'admin'), validate(createClientSchema), async (req: Request, res: Response) => {
  try {
    const client = await prisma.client.create({
      data: { ...req.body, isDemo: Boolean(req.user!.isDemo) },
    });
    res.status(201).json({ client });
  } catch (err) {
    console.error('[clients/POST]', err);
    res.status(500).json({ error: 'Failed to create client' });
  }
});

// PATCH /api/v1/clients/:id (Owner & Admin only)
router.patch('/:id', authorize('owner', 'admin'), validate(updateClientSchema), async (req: Request, res: Response) => {
  try {
    const existing = await prisma.client.findFirst({
      where: { id: req.params.id, isDemo: Boolean(req.user!.isDemo) },
      select: { id: true },
    });
    if (!existing) {
      res.status(404).json({ error: 'Client not found' });
      return;
    }
    const client = await prisma.client.update({
      where: { id: req.params.id },
      data: req.body,
    });
    res.json({ client });
  } catch (err) {
    console.error('[clients/PATCH/:id]', err);
    res.status(500).json({ error: 'Failed to update client' });
  }
});

// DELETE /api/v1/clients/:id
router.delete('/:id', authorize('owner', 'admin'), async (req: Request, res: Response) => {
  try {
    const existing = await prisma.client.findFirst({
      where: { id: req.params.id, isDemo: Boolean(req.user!.isDemo) },
      select: { id: true },
    });
    if (!existing) {
      res.status(404).json({ error: 'Client not found' });
      return;
    }
    await prisma.client.delete({ where: { id: req.params.id } });
    res.json({ message: 'Client deleted' });
  } catch (err) {
    console.error('[clients/DELETE/:id]', err);
    res.status(500).json({ error: 'Failed to delete client' });
  }
});

export default router;
