import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, authorize } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { logAuditEvent } from '../lib/audit.js';

const router = Router();
router.use(authenticate);

const wageSettingsSchema = z.object({
  workerId: z.string(),
  dailyWage: z.string(),
  overtimeMultiplier: z.string().optional(), // e.g., "1.5"
  effectiveFrom: z.string(),
});

const wageRunSchema = z.object({
  workerId: z.string(),
  projectId: z.string().optional(),
  weekStart: z.string(),
  weekEnd: z.string(),
  notes: z.string().optional(),
});

const wageApproveSchema = z.object({
  workerId: z.string().min(1),
  projectId: z.string().optional(),
  weekStart: z.string().min(1),
  weekEnd: z.string().min(1),
  grossWage: z.string().optional(),
  totalAdvances: z.string().optional(),
  netWage: z.string().optional(),
  notes: z.string().optional(),
});

const advanceSchema = z.object({
  workerId: z.string(),
  amount: z.string(),
  date: z.string(),
  notes: z.string().optional(),
});

export interface WageBreakdown {
  normalDays: number;
  halfDays: number;
  overtimeDays: number;
  absentDays: number;
  grossWagePaise: number;
  grossWage: string;
  totalAdvancesPaise: number;
  totalAdvances: string;
  netWagePaise: number;
  netWage: string;
}

// Server-authoritative wage calculation using safe integer paise (1 INR = 100 paise)
// Preserves: 9 AM-6 PM = 1.0x D, 6 AM-6 PM = 1.5x D, Half-day = 0.5x D, Absent = 0
export function computeAuthoritativeWages(params: {
  dailyWage: number | string;
  overtimeMultiplier?: number | string;
  attendanceRecords: Array<{
    status: string;
    checkIn?: string | null;
    checkOut?: string | null;
  }>;
  pendingAdvances: Array<{
    amount: number | string | { toString(): string };
  }>;
}): WageBreakdown {
  const dailyWagePaise = Math.round(Number(params.dailyWage || 0) * 100);
  const multiplier = Number(params.overtimeMultiplier || 1.5);

  let normalDays = 0;
  let halfDays = 0;
  let overtimeDays = 0;
  let absentDays = 0;
  let grossWagePaise = 0;

  for (const rec of params.attendanceRecords) {
    const status = rec.status?.toLowerCase();
    const checkIn = rec.checkIn?.trim();
    const checkOut = rec.checkOut?.trim();

    if (status === 'absent') {
      absentDays++;
    } else if (status === 'half_day') {
      halfDays++;
      grossWagePaise += Math.round(dailyWagePaise * 0.5);
    } else if (status === 'overtime' || (checkIn === '06:00' && checkOut === '18:00')) {
      // 6 AM - 6 PM is the long day (1.5x D)
      overtimeDays++;
      grossWagePaise += Math.round(dailyWagePaise * multiplier);
    } else {
      // Normal 9 AM - 6 PM (1.0x D)
      normalDays++;
      grossWagePaise += dailyWagePaise;
    }
  }

  let totalAdvancesPaise = 0;
  for (const adv of params.pendingAdvances) {
    const amtStr =
      typeof adv.amount === 'object' && adv.amount !== null && 'toString' in adv.amount
        ? adv.amount.toString()
        : String(adv.amount || '0');
    totalAdvancesPaise += Math.round(Number(amtStr) * 100);
  }

  const netWagePaise = Math.max(0, grossWagePaise - totalAdvancesPaise);

  return {
    normalDays,
    halfDays,
    overtimeDays,
    absentDays,
    grossWagePaise,
    grossWage: (grossWagePaise / 100).toFixed(2),
    totalAdvancesPaise,
    totalAdvances: (totalAdvancesPaise / 100).toFixed(2),
    netWagePaise,
    netWage: (netWagePaise / 100).toFixed(2),
  };
}

// Backward-compatible calculateWages function
function calculateWages(params: {
  attendanceRecords: Array<{ status: string; checkIn?: string | null; checkOut?: string | null }>;
  dailyWage: number;
  overtimeMultiplier: number;
}) {
  const result = computeAuthoritativeWages({
    dailyWage: params.dailyWage,
    overtimeMultiplier: params.overtimeMultiplier,
    attendanceRecords: params.attendanceRecords,
    pendingAdvances: [],
  });

  return {
    normalDays: result.normalDays,
    halfDays: result.halfDays,
    overtimeDays: result.overtimeDays,
    absentDays: result.absentDays,
    normalEarnings: (result.normalDays * params.dailyWage).toFixed(2),
    halfEarnings: (result.halfDays * params.dailyWage * 0.5).toFixed(2),
    overtimeEarnings: (result.overtimeDays * params.dailyWage * params.overtimeMultiplier).toFixed(2),
    grossWage: result.grossWage,
  };
}

// GET /api/v1/wages
router.get('/', async (req: Request, res: Response) => {
  try {
    const { role, userId } = req.user!;

    // Clients cannot access internal company workforce wages
    if (role === 'client') {
      res.status(403).json({ error: 'Forbidden: Clients cannot access internal workforce wages' });
      return;
    }

    const { workerId, projectId, weekStart, weekEnd, page = '1', limit = '20' } =
      req.query as Record<string, string>;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

    const where: Record<string, unknown> = { isDemo: Boolean(req.user!.isDemo) };
    if (projectId) where.projectId = projectId;
    if (weekStart) where.weekStart = { gte: new Date(weekStart) };
    if (weekEnd) where.weekEnd = { lte: new Date(weekEnd) };

    if (role === 'worker') {
      const worker = await prisma.worker.findFirst({ where: { userId } });
      if (worker) where.workerId = worker.id;
      else {
        res.json({ wages: [], total: 0 });
        return;
      }
    } else {
      if (role === 'supervisor') {
        where.project = { assignments: { some: { userId } } };
      }
      if (workerId) {
        where.workerId = workerId;
      }
    }

    const [wages, total] = await Promise.all([
      prisma.wage.findMany({
        where,
        skip,
        take,
        include: { worker: { select: { id: true, name: true } } },
        orderBy: { weekStart: 'desc' },
      }),
      prisma.wage.count({ where }),
    ]);

    res.json({ wages, total });
  } catch (err) {
    console.error('[wages/GET]', err);
    res.status(500).json({ error: 'Failed to fetch wages' });
  }
});

// POST /api/v1/wages/calculate — calculate but don't save
router.post(
  '/calculate',
  authorize('owner', 'admin', 'supervisor'),
  validate(wageRunSchema),
  async (req: Request, res: Response) => {
    try {
      const { workerId, projectId, weekStart, weekEnd } = req.body as z.infer<typeof wageRunSchema>;

      const worker = await prisma.worker.findFirst({
        where: { id: workerId, isDemo: Boolean(req.user!.isDemo) },
      });
      if (!worker) {
        res.status(404).json({ error: 'Worker not found' });
        return;
      }

      const attendanceRecords = await prisma.attendance.findMany({
        where: {
          workerId,
          ...(projectId ? { projectId } : {}),
          date: { gte: new Date(weekStart), lte: new Date(weekEnd) },
        },
      });

      const dailyWage = parseFloat(worker.dailyWage?.toString() ?? '0');
      const overtimeMultiplier = parseFloat(worker.overtimeMultiplier?.toString() ?? '1.5');

      const breakdown = calculateWages({ attendanceRecords, dailyWage, overtimeMultiplier });

      // Pending advances
      const advances = await prisma.advance.findMany({
        where: { workerId, status: 'pending' },
      });
      const totalAdvances = advances.reduce(
        (sum: number, a: any) => sum + parseFloat(a.amount?.toString() || '0'),
        0
      );

      const netWage = Math.max(0, parseFloat(breakdown.grossWage) - totalAdvances);

      res.json({
        workerId,
        workerName: worker.name,
        weekStart,
        weekEnd,
        dailyWage,
        ...breakdown,
        totalAdvances: totalAdvances.toFixed(2),
        netWage: netWage.toFixed(2),
        attendanceCount: attendanceRecords.length,
      });
    } catch (err) {
      console.error('[wages/calculate]', err);
      res.status(500).json({ error: 'Failed to calculate wages' });
    }
  }
);

// POST /api/v1/wages/approve — server-authoritative payroll approval
router.post(
  '/approve',
  authorize('owner', 'admin'),
  validate(wageApproveSchema),
  async (req: Request, res: Response) => {
    try {
      const { workerId, projectId, weekStart, weekEnd, notes } =
        req.body as z.infer<typeof wageApproveSchema>;

      const wStart = new Date(weekStart);
      const wEnd = new Date(weekEnd);

      if (isNaN(wStart.getTime()) || isNaN(wEnd.getTime()) || wStart > wEnd) {
        res.status(400).json({ error: 'Invalid payroll weekStart or weekEnd date range' });
        return;
      }

      // Check for worker existence
      const worker = await prisma.worker.findFirst({
        where: { id: workerId, isDemo: Boolean(req.user!.isDemo) },
      });
      if (!worker) {
        res.status(404).json({ error: 'Worker not found' });
        return;
      }

      // Prevent duplicate approval for the same worker and week period
      const existing = await prisma.wage.findFirst({
        where: {
          workerId,
          weekStart: wStart,
          weekEnd: wEnd,
          status: { in: ['approved', 'paid'] },
        },
      });

      if (existing) {
        res.status(409).json({
          error: 'Duplicate approval: Payroll for this worker and week period has already been approved',
          wageId: existing.id,
        });
        return;
      }

      // Atomically calculate authoritatively inside transaction and commit wage + advances
      const wage = await prisma.$transaction(async (tx: any) => {
        // Load attendance records from database for this week
        const attendanceRecords = await tx.attendance.findMany({
          where: {
            workerId,
            ...(projectId ? { projectId } : {}),
            date: { gte: wStart, lte: wEnd },
          },
        });

        // Load pending advances for this worker
        const pendingAdvances = await tx.advance.findMany({
          where: { workerId, status: 'pending' },
        });

        // Recalculate authoritative wage breakdown from database truth
        const breakdown = computeAuthoritativeWages({
          dailyWage: worker.dailyWage?.toString() ?? '0',
          overtimeMultiplier: worker.overtimeMultiplier?.toString() ?? '1.5',
          attendanceRecords,
          pendingAdvances,
        });

        // Create the wage record with server-calculated amounts (ignoring any client-supplied totals)
        const record = await tx.wage.create({
          data: {
            workerId,
            projectId: projectId || null,
            weekStart: wStart,
            weekEnd: wEnd,
            normalDays: breakdown.normalDays,
            halfDays: breakdown.halfDays,
            overtimeDays: breakdown.overtimeDays,
            grossWage: breakdown.grossWage,
            deductions: breakdown.totalAdvances,
            netWage: breakdown.netWage,
            status: 'approved',
            approvedById: req.user!.userId,
            notes,
          },
        });

        // Mark pending advances as deducted atomically linked to this wage
        if (pendingAdvances.length > 0) {
          const advanceIds = pendingAdvances.map((a: any) => a.id);
          await tx.advance.updateMany({
            where: { id: { in: advanceIds }, status: 'pending' },
            data: { status: 'deducted', wageId: record.id },
          });
        }

        return record;
      });

      await logAuditEvent({
        actorId: req.user?.userId,
        actorEmail: req.user?.email,
        actorRole: req.user?.role,
        action: 'WAGE_APPROVED',
        targetType: 'wage',
        targetId: wage.id,
        projectId: projectId || null,
        ipAddress: req.ip,
        metadata: { workerId, weekStart, weekEnd, netWage: wage.netWage?.toString() },
      });

      res.status(201).json({ wage });
    } catch (err) {
      console.error('[wages/approve]', err);
      res.status(500).json({ error: 'Failed to approve wage' });
    }
  }
);

// POST /api/v1/wages/advances
router.post(
  '/advances',
  authorize('owner', 'admin', 'supervisor'),
  validate(advanceSchema),
  async (req: Request, res: Response) => {
    try {
      const advance = await prisma.advance.create({
        data: {
          workerId: req.body.workerId,
          amount: req.body.amount,
          date: new Date(req.body.date),
          notes: req.body.notes,
          recordedById: req.user!.userId,
          status: 'pending',
        },
        include: { worker: { select: { id: true, name: true } } },
      });
      res.status(201).json({ advance });
    } catch (err) {
      console.error('[wages/advances]', err);
      res.status(500).json({ error: 'Failed to record advance' });
    }
  }
);

// POST /api/v1/wages/:id/pay — disburse approved wage
router.post(
  '/:id/pay',
  authorize('owner', 'admin'),
  async (req: Request, res: Response) => {
    try {
      const wage = await prisma.wage.findFirst({
        where: { id: req.params.id, isDemo: Boolean(req.user!.isDemo) },
      });
      if (!wage) {
        res.status(404).json({ error: 'Wage record not found' });
        return;
      }
      if (wage.status !== 'approved') {
        res.status(400).json({ error: `Cannot pay wage with status '${wage.status}'. Only 'approved' wages can be paid.` });
        return;
      }
      const updated = await prisma.wage.update({
        where: { id: req.params.id },
        data: {
          status: 'paid',
          paidAt: new Date(),
        },
      });
      res.json({ wage: updated });
    } catch (err) {
      console.error('[wages/pay]', err);
      res.status(500).json({ error: 'Failed to record wage payment' });
    }
  }
);

// GET /api/v1/wages/settings/:workerId
router.get('/settings/:workerId', authorize('owner', 'admin'), async (req: Request, res: Response) => {
  try {
    const worker = await prisma.worker.findUnique({
      where: { id: req.params.workerId },
      select: { id: true, name: true, dailyWage: true, overtimeMultiplier: true },
    });
    if (!worker) {
      res.status(404).json({ error: 'Worker not found' });
      return;
    }
    res.json({ settings: worker });
  } catch (err) {
    console.error('[wages/settings]', err);
    res.status(500).json({ error: 'Failed to fetch wage settings' });
  }
});

// PATCH /api/v1/wages/settings/:workerId
router.patch(
  '/settings/:workerId',
  authorize('owner', 'admin'),
  validate(wageSettingsSchema.partial()),
  async (req: Request, res: Response) => {
    try {
      const worker = await prisma.worker.update({
        where: { id: req.params.workerId },
        data: {
          dailyWage: req.body.dailyWage,
          overtimeMultiplier: req.body.overtimeMultiplier,
        },
        select: { id: true, name: true, dailyWage: true, overtimeMultiplier: true },
      });
      res.json({ settings: worker });
    } catch (err) {
      console.error('[wages/settings/PATCH]', err);
      res.status(500).json({ error: 'Failed to update wage settings' });
    }
  }
);

// ─── WAGE CONFIGURATION ENDPOINTS (STAGE 18C) ────────────────────────────────

const roleWageUpdateSchema = z.object({
  defaultDailySalary: z.union([z.number(), z.string()]).refine((val) => {
    const num = Number(val);
    return !isNaN(num) && num >= 100;
  }, { message: 'Daily salary must be at least ₹100' }),
  description: z.string().optional(),
});

const shiftRuleCreateSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  code: z.string().min(2, 'Code must be at least 2 characters'),
  startTime: z.string().min(3),
  endTime: z.string().min(3),
  breakDurationMinutes: z.number().int().min(0).default(60),
  attendanceUnits: z.union([z.number(), z.string()]).refine((v) => Number(v) > 0 && Number(v) <= 3),
  wageMultiplier: z.union([z.number(), z.string()]).refine((v) => Number(v) > 0 && Number(v) <= 5),
  active: z.boolean().default(true),
  isDefaultNormal: z.boolean().default(false),
  description: z.string().optional(),
});

// GET /api/v1/wages/config/roles — list all role default daily salaries
router.get('/config/roles', async (_req: Request, res: Response) => {
  try {
    const roles = await prisma.roleWageConfig.findMany({
      orderBy: { role: 'asc' },
    });
    res.json({ roles });
  } catch (err) {
    console.error('[wages/config/roles/GET]', err);
    res.status(500).json({ error: 'Failed to fetch role wage configurations' });
  }
});

// PUT /api/v1/wages/config/roles/:role — update role default salary (owner/admin only)
router.put(
  '/config/roles/:role',
  authorize('owner', 'admin'),
  validate(roleWageUpdateSchema),
  async (req: Request, res: Response) => {
    try {
      const role = decodeURIComponent(req.params.role);
      const { defaultDailySalary, description } = req.body;
      const salaryStr = String(defaultDailySalary);

      const updated = await prisma.roleWageConfig.upsert({
        where: { role },
        update: {
          defaultDailySalary: salaryStr,
          description: description || undefined,
          updatedBy: req.user!.email,
        },
        create: {
          role,
          defaultDailySalary: salaryStr,
          description: description || undefined,
          updatedBy: req.user!.email,
        },
      });

      res.json({ roleConfig: updated });
    } catch (err) {
      console.error('[wages/config/roles/PUT]', err);
      res.status(500).json({ error: 'Failed to update role wage configuration' });
    }
  }
);

// GET /api/v1/wages/config/shifts — list all shift rules
router.get('/config/shifts', async (_req: Request, res: Response) => {
  try {
    const shifts = await prisma.shiftRule.findMany({
      orderBy: { createdAt: 'asc' },
    });
    res.json({ shifts });
  } catch (err) {
    console.error('[wages/config/shifts/GET]', err);
    res.status(500).json({ error: 'Failed to fetch shift rules' });
  }
});

// POST /api/v1/wages/config/shifts — create new shift rule (owner/admin only)
router.post(
  '/config/shifts',
  authorize('owner', 'admin'),
  validate(shiftRuleCreateSchema),
  async (req: Request, res: Response) => {
    try {
      const {
        name,
        code,
        startTime,
        endTime,
        breakDurationMinutes,
        attendanceUnits,
        wageMultiplier,
        active,
        isDefaultNormal,
        description,
      } = req.body;

      const created = await prisma.shiftRule.create({
        data: {
          name: name.trim(),
          code: code.trim().toUpperCase(),
          startTime,
          endTime,
          breakDurationMinutes: Number(breakDurationMinutes) || 60,
          attendanceUnits: String(attendanceUnits),
          wageMultiplier: String(wageMultiplier),
          active: active !== false,
          isDefaultNormal: Boolean(isDefaultNormal),
          description: description?.trim() || null,
        },
      });

      res.status(201).json({ shiftRule: created });
    } catch (err: any) {
      console.error('[wages/config/shifts/POST]', err);
      if (err?.code === 'P2002') {
        res.status(409).json({ error: 'A shift rule with this code already exists' });
        return;
      }
      res.status(500).json({ error: 'Failed to create shift rule' });
    }
  }
);

// PUT /api/v1/wages/config/shifts/:id — update shift rule (owner/admin only)
router.put(
  '/config/shifts/:id',
  authorize('owner', 'admin'),
  validate(shiftRuleCreateSchema.partial()),
  async (req: Request, res: Response) => {
    try {
      const existing = await prisma.shiftRule.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        res.status(404).json({ error: 'Shift rule not found' });
        return;
      }

      const {
        name,
        code,
        startTime,
        endTime,
        breakDurationMinutes,
        attendanceUnits,
        wageMultiplier,
        active,
        isDefaultNormal,
        description,
      } = req.body;

      const updated = await prisma.shiftRule.update({
        where: { id: req.params.id },
        data: {
          ...(name ? { name: name.trim() } : {}),
          ...(code ? { code: code.trim().toUpperCase() } : {}),
          ...(startTime ? { startTime } : {}),
          ...(endTime ? { endTime } : {}),
          ...(breakDurationMinutes !== undefined ? { breakDurationMinutes: Number(breakDurationMinutes) } : {}),
          ...(attendanceUnits !== undefined ? { attendanceUnits: String(attendanceUnits) } : {}),
          ...(wageMultiplier !== undefined ? { wageMultiplier: String(wageMultiplier) } : {}),
          ...(active !== undefined ? { active: Boolean(active) } : {}),
          ...(isDefaultNormal !== undefined ? { isDefaultNormal: Boolean(isDefaultNormal) } : {}),
          ...(description !== undefined ? { description: description?.trim() || null } : {}),
        },
      });

      res.json({ shiftRule: updated });
    } catch (err: any) {
      console.error('[wages/config/shifts/PUT]', err);
      if (err?.code === 'P2002') {
        res.status(409).json({ error: 'A shift rule with this code already exists' });
        return;
      }
      res.status(500).json({ error: 'Failed to update shift rule' });
    }
  }
);

// PATCH /api/v1/wages/config/shifts/:id/toggle — toggle shift rule active (owner/admin only)
router.patch(
  '/config/shifts/:id/toggle',
  authorize('owner', 'admin'),
  async (req: Request, res: Response) => {
    try {
      const existing = await prisma.shiftRule.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        res.status(404).json({ error: 'Shift rule not found' });
        return;
      }

      const updated = await prisma.shiftRule.update({
        where: { id: req.params.id },
        data: { active: !existing.active },
      });

      res.json({ shiftRule: updated });
    } catch (err) {
      console.error('[wages/config/shifts/toggle]', err);
      res.status(500).json({ error: 'Failed to toggle shift rule active status' });
    }
  }
);

export default router;
