import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, authorize } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';

const router = Router();
router.use(authenticate);

const reportSchema = z.object({
  projectId: z.string().optional(),
  supervisorId: z.string().optional(),
  weekStart: z.string(),
  weekEnd: z.string(),
  progressPercent: z.number().min(0).max(100),
  workDone: z.string().min(1),
  issuesFound: z.string().optional(),
  nextWeekPlan: z.string().optional(),
  weatherConditions: z.string().optional(),
  labourCount: z.number().optional(),
  notes: z.string().optional(),
});

// GET /api/v1/reports/progress
router.get('/progress', async (req: Request, res: Response) => {
  try {
    const { role, userId } = req.user!;
    if (role === 'worker') {
      res.status(403).json({ error: 'Forbidden: Workers cannot access project progress reports' });
      return;
    }

    const { projectId, supervisorId, page = '1', limit = '20' } =
      req.query as Record<string, string>;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

    const where: Record<string, unknown> = { isDemo: Boolean(req.user!.isDemo) };
    if (projectId) where.projectId = projectId;

    if (role === 'supervisor') {
      where.project = { assignments: { some: { userId } } };
    } else if (supervisorId) {
      where.supervisorId = supervisorId;
    }

    if (role === 'client') {
      const client = await prisma.client.findFirst({ where: { userId } });
      if (client) {
        where.project = { clientId: client.id };
        where.isApproved = true; // clients only see approved reports
      } else {
        res.json({ reports: [], total: 0 });
        return;
      }
    }

    const [reports, total] = await Promise.all([
      prisma.progressReport.findMany({
        where,
        skip,
        take,
        include: {
          project: { select: { id: true, name: true } },
          supervisor: { select: { id: true, name: true } },
          _count: { select: { photos: true } },
        },
        orderBy: { weekStart: 'desc' },
      }),
      prisma.progressReport.count({ where }),
    ]);

    res.json({ reports, total });
  } catch (err) {
    console.error('[reports/progress/GET]', err);
    res.status(500).json({ error: 'Failed to fetch progress reports' });
  }
});

// POST /api/v1/reports/progress
router.post(
  '/progress',
  authorize('owner', 'admin', 'supervisor'),
  validate(reportSchema),
  async (req: Request, res: Response) => {
    try {
      const { role, userId } = req.user!;
      if (role === 'supervisor' && req.body.projectId) {
        const assignment = await prisma.projectAssignment.findUnique({
          where: {
            projectId_userId: {
              projectId: req.body.projectId,
              userId,
            },
          },
        });
        if (!assignment) {
          res.status(403).json({ error: 'Forbidden: You are not assigned to this project' });
          return;
        }
      }

      let supervisorId = req.body.supervisorId;
      if (!supervisorId && role === 'supervisor') {
        const sup = await prisma.worker.findFirst({ where: { userId } });
        supervisorId = sup?.id;
      }

      const report = await prisma.progressReport.create({
        data: {
          ...req.body,
          isDemo: Boolean(req.user!.isDemo),
          supervisorId,
          weekStart: new Date(req.body.weekStart),
          weekEnd: new Date(req.body.weekEnd),
          isApproved: false,
          submittedById: req.user!.userId,
        },
        include: {
          project: { select: { id: true, name: true } },
          supervisor: { select: { id: true, name: true } },
        },
      });
      res.status(201).json({ report });
    } catch (err) {
      console.error('[reports/progress/POST]', err);
      res.status(500).json({ error: 'Failed to create progress report' });
    }
  }
);

// PATCH /api/v1/reports/progress/:id/approve
router.patch(
  '/progress/:id/approve',
  authorize('owner', 'admin'),
  async (req: Request, res: Response) => {
    try {
      const report = await prisma.progressReport.update({
        where: { id: req.params.id },
        data: { isApproved: true, approvedById: req.user!.userId, approvedAt: new Date() },
      });
      res.json({ report });
    } catch (err) {
      console.error('[reports/progress/approve]', err);
      res.status(500).json({ error: 'Failed to approve report' });
    }
  }
);

// GET /api/v1/reports/financial-summary
router.get('/financial-summary', authorize('owner', 'admin'), async (req: Request, res: Response) => {
  try {
    const { projectId, startDate, endDate } = req.query as Record<string, string>;

    const where: Record<string, unknown> = { isDemo: Boolean(req.user!.isDemo) };
    if (projectId) where.projectId = projectId;
    if (startDate || endDate) {
      where.date = {
        ...(startDate ? { gte: new Date(startDate) } : {}),
        ...(endDate ? { lte: new Date(endDate) } : {}),
      };
    }

    const [expenses, payments, wages] = await Promise.all([
      prisma.expense.aggregate({ where, _sum: { amount: true }, _count: true }),
      prisma.clientPayment.aggregate({ where, _sum: { amount: true }, _count: true }),
      prisma.wage.aggregate({
        where: {
          isDemo: Boolean(req.user!.isDemo),
          ...(projectId ? { projectId } : {}),
        },
        _sum: { netWage: true },
        _count: true,
      }),
    ]);

    const totalExpenses = expenses._sum.amount?.toNumber() ?? 0;
    const totalIncome = payments._sum.amount?.toNumber() ?? 0;
    const totalWages = wages._sum.netWage?.toNumber() ?? 0;
    const netProfit = totalIncome - totalExpenses - totalWages;

    res.json({
      totalExpenses,
      totalIncome,
      totalWages,
      netProfit,
      expenseCount: expenses._count,
      paymentCount: payments._count,
    });
  } catch (err) {
    console.error('[reports/financial-summary]', err);
    res.status(500).json({ error: 'Failed to generate financial summary' });
  }
});

// GET /api/v1/reports/construction-analytics
router.get('/construction-analytics', async (req: Request, res: Response) => {
  try {
    const { role, userId } = req.user!;
    if (role === 'client' || role === 'worker') {
      res.status(403).json({ error: 'Forbidden: Access to construction analytics is not permitted' });
      return;
    }

    const { projectId, startDate, endDate } = req.query as Record<string, string>;

    const dateFilter: Record<string, unknown> = {};
    if (startDate) dateFilter.gte = new Date(startDate);
    if (endDate) dateFilter.lte = new Date(endDate);
    const hasDateFilter = Boolean(startDate || endDate);

    // Supervisor project access scoping
    let projectFilterId = projectId;
    if (role === 'supervisor') {
      if (projectId) {
        const assignment = await prisma.projectAssignment.findUnique({
          where: { projectId_userId: { projectId, userId } },
        });
        if (!assignment) {
          res.status(403).json({ error: 'Forbidden: You are not assigned to this project' });
          return;
        }
      } else {
        const assignments = await prisma.projectAssignment.findMany({
          where: { userId },
          select: { projectId: true },
        });
        const assignedIds = assignments.map((a) => a.projectId);
        if (assignedIds.length === 1) {
          projectFilterId = assignedIds[0];
        }
      }
    }

    const isDemo = Boolean(req.user!.isDemo);
    const orderWhere: Record<string, unknown> = { isDemo };
    const expenseWhere: Record<string, unknown> = { isDemo };
    const wageWhere: Record<string, unknown> = { isDemo };
    const attendanceWhere: Record<string, unknown> = { isDemo };

    if (projectFilterId) {
      orderWhere.projectId = projectFilterId;
      expenseWhere.projectId = projectFilterId;
      wageWhere.projectId = projectFilterId;
      attendanceWhere.projectId = projectFilterId;
    }

    if (hasDateFilter) {
      orderWhere.orderDate = dateFilter;
      expenseWhere.date = dateFilter;
      wageWhere.weekStart = dateFilter;
      attendanceWhere.date = dateFilter;
    }

    // Run parallel queries across all core construction records
    const [orders, expenses, wages, attendanceRecords, orderItems, projects] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where: orderWhere,
        include: {
          project: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
        },
      }),
      prisma.expense.findMany({
        where: expenseWhere,
        include: { project: { select: { id: true, name: true } } },
      }),
      prisma.wage.findMany({
        where: wageWhere,
        include: {
          project: { select: { id: true, name: true } },
          worker: { select: { id: true, name: true, role: true } },
        },
      }),
      prisma.attendance.findMany({
        where: attendanceWhere,
        include: {
          worker: { select: { id: true, name: true, role: true, dailyWage: true } },
          project: { select: { id: true, name: true } },
        },
      }),
      prisma.purchaseOrderItem.findMany({
        where: {
          order: {
            isDemo,
            ...(projectFilterId ? { projectId: projectFilterId } : {}),
          },
        },
        include: {
          order: { select: { id: true, orderNumber: true, orderDate: true, supplier: { select: { name: true } } } },
        },
      }),
      prisma.project.findMany({
        where: { isDemo },
        select: { id: true, name: true, status: true, budget: true },
      }),
    ]);

    // 1. Project Cost Totals
    const totalRecordedOrderValue = orders.reduce((sum, o) => sum + Number(o.totalAmount), 0);
    const totalRecordedExpenses = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
    const totalRecordedLabourCost = wages.reduce((sum, w) => sum + Number(w.grossWage), 0);
    const totalEstimatedCost = Math.round((totalRecordedOrderValue + totalRecordedExpenses + totalRecordedLabourCost) * 100) / 100;

    // Monthly trends
    const monthlyMap = new Map<string, { month: string; orderValue: number; labourCost: number; expenses: number; totalEstimatedCost: number }>();
    const getMonthKey = (d: Date) => {
      const dateObj = new Date(d);
      return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}`;
    };

    for (const o of orders) {
      const m = getMonthKey(o.orderDate);
      if (!monthlyMap.has(m)) monthlyMap.set(m, { month: m, orderValue: 0, labourCost: 0, expenses: 0, totalEstimatedCost: 0 });
      monthlyMap.get(m)!.orderValue += Number(o.totalAmount);
    }
    for (const e of expenses) {
      const m = getMonthKey(e.date);
      if (!monthlyMap.has(m)) monthlyMap.set(m, { month: m, orderValue: 0, labourCost: 0, expenses: 0, totalEstimatedCost: 0 });
      monthlyMap.get(m)!.expenses += Number(e.amount);
    }
    for (const w of wages) {
      const m = getMonthKey(w.weekStart);
      if (!monthlyMap.has(m)) monthlyMap.set(m, { month: m, orderValue: 0, labourCost: 0, expenses: 0, totalEstimatedCost: 0 });
      monthlyMap.get(m)!.labourCost += Number(w.grossWage);
    }

    const monthlyCostTrends = Array.from(monthlyMap.values())
      .map((entry) => ({
        ...entry,
        orderValue: Math.round(entry.orderValue * 100) / 100,
        labourCost: Math.round(entry.labourCost * 100) / 100,
        expenses: Math.round(entry.expenses * 100) / 100,
        totalEstimatedCost: Math.round((entry.orderValue + entry.labourCost + entry.expenses) * 100) / 100,
      }))
      .sort((a, b) => a.month.localeCompare(b.month));

    // Project Breakdown
    const projectBreakdown = projects.map((proj) => {
      const projOrders = orders.filter((o) => o.projectId === proj.id);
      const projExpenses = expenses.filter((e) => e.projectId === proj.id);
      const projWages = wages.filter((w) => w.projectId === proj.id);

      const orderValue = Math.round(projOrders.reduce((s, o) => s + Number(o.totalAmount), 0) * 100) / 100;
      const expenseValue = Math.round(projExpenses.reduce((s, e) => s + Number(e.amount), 0) * 100) / 100;
      const labourValue = Math.round(projWages.reduce((s, w) => s + Number(w.grossWage), 0) * 100) / 100;
      const total = Math.round((orderValue + expenseValue + labourValue) * 100) / 100;

      return {
        projectId: proj.id,
        projectName: proj.name,
        status: proj.status,
        budget: proj.budget ? Number(proj.budget) : null,
        orderValue,
        expenses: expenseValue,
        labourCost: labourValue,
        totalEstimatedCost: total,
      };
    });

    // 2. Supplier Breakdown
    const supplierMap = new Map<string, { supplierId: string; supplierName: string; orderCount: number; totalOrderValue: number }>();
    for (const o of orders) {
      const sid = o.supplierId;
      if (!supplierMap.has(sid)) {
        supplierMap.set(sid, {
          supplierId: sid,
          supplierName: o.supplier.name,
          orderCount: 0,
          totalOrderValue: 0,
        });
      }
      const item = supplierMap.get(sid)!;
      item.orderCount += 1;
      item.totalOrderValue += Number(o.totalAmount);
    }
    const supplierAnalytics = Array.from(supplierMap.values()).map((s) => ({
      ...s,
      totalOrderValue: Math.round(s.totalOrderValue * 100) / 100,
    }));

    // 3. Material Analysis
    const materialSummaryMap = new Map<string, {
      materialName: string;
      category: string | null;
      unit: string;
      totalQuantityOrdered: number;
      totalQuantityReceived: number;
      totalQuantityRemaining: number;
      totalEstimatedSpend: number;
      orderCount: number;
    }>();

    for (const it of orderItems) {
      const key = `${it.materialName.toLowerCase().trim()}|${it.unit.toLowerCase().trim()}`;
      if (!materialSummaryMap.has(key)) {
        materialSummaryMap.set(key, {
          materialName: it.materialName,
          category: it.category,
          unit: it.unit,
          totalQuantityOrdered: 0,
          totalQuantityReceived: 0,
          totalQuantityRemaining: 0,
          totalEstimatedSpend: 0,
          orderCount: 0,
        });
      }
      const m = materialSummaryMap.get(key)!;
      m.totalQuantityOrdered += Number(it.quantity);
      m.totalQuantityReceived += Number(it.quantityReceived);
      m.totalQuantityRemaining += Number(it.remainingQuantity);
      m.totalEstimatedSpend += Number(it.lineTotal);
      m.orderCount += 1;
    }

    const materialAnalytics = Array.from(materialSummaryMap.values())
      .map((m) => ({
        ...m,
        totalEstimatedSpend: Math.round(m.totalEstimatedSpend * 100) / 100,
      }))
      .sort((a, b) => b.totalEstimatedSpend - a.totalEstimatedSpend);

    // Outstanding Deliveries
    const outstandingDeliveries = orderItems
      .filter((it) => Number(it.remainingQuantity) > 0)
      .map((it) => ({
        itemId: it.id,
        orderId: it.order.id,
        orderNumber: it.order.orderNumber,
        supplierName: it.order.supplier.name,
        materialName: it.materialName,
        unit: it.unit,
        orderedQuantity: Number(it.quantity),
        quantityReceived: Number(it.quantityReceived),
        remainingQuantity: Number(it.remainingQuantity),
      }));

    // 4. Labour Analysis
    let totalPresentUnits = 0;
    let totalHalfDayUnits = 0;
    let totalOvertimeUnits = 0;
    let totalAbsentUnits = 0;

    const roleBreakdownMap = new Map<string, { role: string; totalUnits: number; estimatedCost: number; workerCount: Set<string> }>();

    for (const att of attendanceRecords) {
      let units = 0;
      if (att.status === 'present') {
        units = 1;
        totalPresentUnits += 1;
      } else if (att.status === 'half_day') {
        units = 0.5;
        totalHalfDayUnits += 1;
      } else if (att.status === 'overtime') {
        units = 1.5;
        totalOvertimeUnits += 1;
      } else if (att.status === 'absent') {
        totalAbsentUnits += 1;
      }

      const roleName = att.worker?.role || 'Unspecified';
      if (!roleBreakdownMap.has(roleName)) {
        roleBreakdownMap.set(roleName, {
          role: roleName,
          totalUnits: 0,
          estimatedCost: 0,
          workerCount: new Set(),
        });
      }
      const r = roleBreakdownMap.get(roleName)!;
      r.totalUnits += units;
      r.workerCount.add(att.workerId);
      const wagePerDay = att.worker?.dailyWage ? Number(att.worker.dailyWage) : 0;
      r.estimatedCost += units * wagePerDay;
    }

    const labourRoleBreakdown = Array.from(roleBreakdownMap.values()).map((r) => ({
      role: r.role,
      totalUnits: Math.round(r.totalUnits * 10) / 10,
      estimatedCost: Math.round(r.estimatedCost * 100) / 100,
      uniqueWorkers: r.workerCount.size,
    }));

    res.json({
      meta: {
        title: 'BuildFlow Construction Data Recording & Analytics',
        purpose: 'Data recording, material tracking, and operational cost estimation only. No payment processing.',
        timestamp: new Date().toISOString(),
      },
      summary: {
        totalRecordedOrderValue: Math.round(totalRecordedOrderValue * 100) / 100,
        totalRecordedLabourCost: Math.round(totalRecordedLabourCost * 100) / 100,
        totalRecordedExpenses: Math.round(totalRecordedExpenses * 100) / 100,
        totalEstimatedCost,
      },
      projectBreakdown,
      monthlyCostTrends,
      supplierAnalytics,
      materialAnalytics,
      outstandingDeliveries,
      labourAnalytics: {
        totalAttendanceEntries: attendanceRecords.length,
        attendanceUnits: {
          present: totalPresentUnits,
          halfDay: totalHalfDayUnits,
          overtime: totalOvertimeUnits,
          absent: totalAbsentUnits,
          totalWorkedUnits: totalPresentUnits + totalHalfDayUnits * 0.5 + totalOvertimeUnits * 1.5,
        },
        roleBreakdown: labourRoleBreakdown,
      },
    });
  } catch (err) {
    console.error('[reports/construction-analytics]', err);
    res.status(500).json({ error: 'Failed to generate construction analytics' });
  }
});

export default router;
