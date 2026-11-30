import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, authorize } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';

const router = Router();
router.use(authenticate);

const supplierSchema = z.object({
  name: z.string().min(1),
  contactPerson: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  address: z.string().optional(),
  gstNumber: z.string().optional(),
  category: z.string().optional(),
  bankDetails: z.string().optional(),
  notes: z.string().optional(),
});

const supplierPaymentSchema = z.object({
  supplierId: z.string(),
  amount: z.string(),
  date: z.string(),
  paymentMethod: z.enum(['cash', 'bank_transfer', 'upi', 'cheque', 'other']).optional(),
  referenceNumber: z.string().optional(),
  invoiceNumber: z.string().optional(),
  notes: z.string().optional(),
});

const supplierRateSchema = z.object({
  supplierId: z.string().min(1, 'Supplier ID is required'),
  materialId: z.string().optional().nullable(),
  materialName: z.string().min(1, 'Material name is required'),
  category: z.string().optional().nullable(),
  rate: z.coerce.number().positive('Rate must be greater than 0'),
  unit: z.string().min(1, 'Unit is required'),
  rateDate: z.string().optional().nullable(),
  projectId: z.string().optional().nullable(),
  location: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  attachmentUrl: z.string().optional().nullable(),
});

// GET /api/v1/suppliers
router.get('/', async (req: Request, res: Response) => {
  try {
    const { role } = req.user!;
    if (role === 'client' || role === 'worker') {
      res.status(403).json({ error: 'Forbidden: Access to supplier directory is not permitted' });
      return;
    }

    const { search, category, page = '1', limit = '20' } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

    const isDemo = Boolean(req.user!.isDemo);
    const where: Record<string, unknown> = { isDemo };
    if (category) where.category = category;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { contactPerson: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search } },
      ];
    }

    const [suppliers, total] = await Promise.all([
      prisma.supplier.findMany({
        where,
        skip,
        take,
        include: {
          _count: { select: { payments: true } },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.supplier.count({ where }),
    ]);

    res.json({ suppliers, total });
  } catch (err) {
    console.error('[suppliers/GET]', err);
    res.status(500).json({ error: 'Failed to fetch suppliers' });
  }
});

// POST /api/v1/suppliers
router.post(
  '/',
  authorize('owner', 'admin'),
  validate(supplierSchema),
  async (req: Request, res: Response) => {
    try {
      const supplier = await prisma.supplier.create({
        data: { ...req.body, isDemo: Boolean(req.user!.isDemo) },
      });
      res.status(201).json({ supplier });
    } catch (err) {
      console.error('[suppliers/POST]', err);
      res.status(500).json({ error: 'Failed to create supplier' });
    }
  }
);

// ─── SUPPLIER RATE HISTORY & COMPARISON ─────────────────────────────────────

// GET /api/v1/suppliers/rates/compare
router.get('/rates/compare', async (req: Request, res: Response) => {
  try {
    const { role } = req.user!;
    if (role === 'client' || role === 'worker') {
      res.status(403).json({ error: 'Forbidden: Access to supplier rates is not permitted' });
      return;
    }

    const { materialName, unit } = req.query as Record<string, string>;

    const isDemo = Boolean(req.user!.isDemo);
    const where: Record<string, unknown> = { isDemo };
    if (materialName) {
      where.materialName = { contains: materialName, mode: 'insensitive' };
    }
    if (unit) {
      where.unit = { equals: unit, mode: 'insensitive' };
    }

    const rates = await prisma.supplierRate.findMany({
      where,
      include: {
        supplier: { select: { id: true, name: true, phone: true } },
        project: { select: { id: true, name: true } },
      },
      orderBy: { rateDate: 'desc' },
    });

    // Group rates by normalized material and unit
    const materialGroups = new Map<string, typeof rates>();
    for (const r of rates) {
      const key = `${r.materialName.toLowerCase().trim()}|${r.unit.toLowerCase().trim()}`;
      if (!materialGroups.has(key)) {
        materialGroups.set(key, []);
      }
      materialGroups.get(key)!.push(r);
    }

    const comparisons = Array.from(materialGroups.entries()).map(([key, groupRates]) => {
      const [matName, matUnit] = key.split('|');

      // Sort by date descending so the latest quote per supplier is guaranteed first
      groupRates.sort((a, b) => new Date(b.rateDate).getTime() - new Date(a.rateDate).getTime());

      // Group by supplier to find latest quote
      const supplierMap = new Map<string, (typeof rates)[0]>();
      for (const r of groupRates) {
        if (!supplierMap.has(r.supplierId)) {
          supplierMap.set(r.supplierId, r);
        }
      }

      const latestPerSupplier = Array.from(supplierMap.values()).map((r) => ({
        supplierId: r.supplierId,
        supplierName: r.supplier.name,
        supplierPhone: r.supplier.phone,
        rate: Number(r.rate),
        unit: r.unit,
        rateDate: r.rateDate,
        projectId: r.projectId,
        projectName: r.project?.name || null,
        location: r.location,
        notes: r.notes,
        attachmentUrl: r.attachmentUrl,
      }));

      const numRates = latestPerSupplier.map((s) => s.rate);
      const minRate = numRates.length ? Math.min(...numRates) : 0;
      const maxRate = numRates.length ? Math.max(...numRates) : 0;
      const avgRate = numRates.length
        ? Math.round((numRates.reduce((a, b) => a + b, 0) / numRates.length) * 100) / 100
        : 0;

      const lowestSupplier = latestPerSupplier.find((s) => s.rate === minRate) || null;
      const highestSupplier = latestPerSupplier.find((s) => s.rate === maxRate) || null;

      const history = groupRates.map((r) => ({
        id: r.id,
        supplierId: r.supplierId,
        supplierName: r.supplier.name,
        rate: Number(r.rate),
        unit: r.unit,
        rateDate: r.rateDate,
        projectId: r.projectId,
        projectName: r.project?.name || null,
        location: r.location,
        notes: r.notes,
        attachmentUrl: r.attachmentUrl,
      }));

      return {
        materialName: groupRates[0].materialName,
        category: groupRates[0].category,
        unit: groupRates[0].unit,
        suppliersCount: latestPerSupplier.length,
        minRate,
        maxRate,
        avgRate,
        lowestSupplier,
        highestSupplier,
        suppliers: latestPerSupplier.sort((a, b) => a.rate - b.rate),
        history,
      };
    });

    res.json({ comparisons });
  } catch (err) {
    console.error('[suppliers/rates/compare]', err);
    res.status(500).json({ error: 'Failed to compare supplier rates' });
  }
});

// GET /api/v1/suppliers/rates
router.get('/rates', async (req: Request, res: Response) => {
  try {
    const { role } = req.user!;
    if (role === 'client' || role === 'worker') {
      res.status(403).json({ error: 'Forbidden: Access to supplier rates is not permitted' });
      return;
    }

    const {
      supplierId,
      materialName,
      category,
      unit,
      projectId,
      page = '1',
      limit = '50',
    } = req.query as Record<string, string>;

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const take = parseInt(limit, 10);

    const isDemo = Boolean(req.user!.isDemo);
    const where: Record<string, unknown> = { isDemo };
    if (supplierId) where.supplierId = supplierId;
    if (projectId) where.projectId = projectId;
    if (category) where.category = category;
    if (unit) where.unit = { equals: unit, mode: 'insensitive' };
    if (materialName) {
      where.materialName = { contains: materialName, mode: 'insensitive' };
    }

    const [rates, total] = await Promise.all([
      prisma.supplierRate.findMany({
        where,
        skip,
        take,
        include: {
          supplier: { select: { id: true, name: true, phone: true } },
          project: { select: { id: true, name: true } },
        },
        orderBy: { rateDate: 'desc' },
      }),
      prisma.supplierRate.count({ where }),
    ]);

    res.json({ rates, total });
  } catch (err) {
    console.error('[suppliers/rates/GET]', err);
    res.status(500).json({ error: 'Failed to fetch supplier rates' });
  }
});

// POST /api/v1/suppliers/rates
router.post(
  '/rates',
  authorize('owner', 'admin', 'supervisor'),
  validate(supplierRateSchema),
  async (req: Request, res: Response) => {
    try {
      const {
        supplierId,
        materialId,
        materialName,
        category,
        rate,
        unit,
        rateDate,
        projectId,
        location,
        notes,
        attachmentUrl,
      } = req.body;

      const createdRate = await prisma.supplierRate.create({
        data: {
          supplierId,
          materialId: materialId || null,
          materialName: materialName.trim(),
          category: category?.trim() || null,
          rate: Number(rate),
          unit: unit.trim(),
          rateDate: rateDate ? new Date(rateDate) : new Date(),
          projectId: projectId || null,
          location: location?.trim() || null,
          notes: notes?.trim() || null,
          attachmentUrl: attachmentUrl?.trim() || null,
        },
        include: {
          supplier: { select: { id: true, name: true } },
          project: { select: { id: true, name: true } },
        },
      });

      res.status(201).json({ rate: createdRate });
    } catch (err) {
      console.error('[suppliers/rates/POST]', err);
      res.status(500).json({ error: 'Failed to record supplier rate' });
    }
  }
);

// PATCH /api/v1/suppliers/:id
router.patch(
  '/:id',
  authorize('owner', 'admin'),
  validate(supplierSchema.partial()),
  async (req: Request, res: Response) => {
    try {
      const supplier = await prisma.supplier.update({
        where: { id: req.params.id },
        data: req.body,
      });
      res.json({ supplier });
    } catch (err) {
      console.error('[suppliers/PATCH/:id]', err);
      res.status(500).json({ error: 'Failed to update supplier' });
    }
  }
);

// GET /api/v1/suppliers/payments
router.get('/payments', async (req: Request, res: Response) => {
  try {
    const { role } = req.user!;
    if (role === 'client' || role === 'worker') {
      res.status(403).json({ error: 'Forbidden: Access to supplier payments is not permitted' });
      return;
    }

    const { supplierId, page = '1', limit = '50' } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

    const isDemo = Boolean(req.user!.isDemo);
    const where: Record<string, unknown> = { isDemo };
    if (supplierId) where.supplierId = supplierId;

    const [payments, total] = await Promise.all([
      prisma.supplierPayment.findMany({
        where,
        skip,
        take,
        include: { supplier: { select: { id: true, name: true } } },
        orderBy: { date: 'desc' },
      }),
      prisma.supplierPayment.count({ where }),
    ]);

    res.json({ payments, total });
  } catch (err) {
    console.error('[suppliers/payments/GET]', err);
    res.status(500).json({ error: 'Failed to fetch supplier payments' });
  }
});

// POST /api/v1/suppliers/payments
router.post(
  '/payments',
  authorize('owner', 'admin'),
  validate(supplierPaymentSchema),
  async (req: Request, res: Response) => {
    try {
      const payment = await prisma.supplierPayment.create({
        data: {
          ...req.body,
          date: new Date(req.body.date),
          recordedById: req.user!.userId,
        },
        include: { supplier: { select: { id: true, name: true } } },
      });
      res.status(201).json({ payment });
    } catch (err) {
      console.error('[suppliers/payments/POST]', err);
      res.status(500).json({ error: 'Failed to record supplier payment' });
    }
  }
);

export default router;
