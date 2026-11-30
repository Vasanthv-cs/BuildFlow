import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, authorize } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { OrderStatus } from '@prisma/client';

const router = Router();
router.use(authenticate);

const orderItemSchema = z.object({
  materialId: z.string().optional().nullable(),
  materialName: z.string().min(1, 'Material name is required'),
  category: z.string().optional().nullable(),
  unit: z.string().min(1, 'Unit is required'),
  quantity: z.coerce.number().positive('Quantity must be greater than 0'),
  rate: z.coerce.number().nonnegative('Rate must be 0 or positive'),
});

const createOrderSchema = z.object({
  orderNumber: z.string().optional(),
  projectId: z.string().min(1, 'Project ID is required'),
  supplierId: z.string().min(1, 'Supplier ID is required'),
  orderDate: z.string().min(1, 'Order date is required'),
  expectedDeliveryDate: z.string().optional().nullable(),
  actualDeliveryDate: z.string().optional().nullable(),
  status: z.enum(['draft', 'ordered', 'partially_received', 'received', 'cancelled']).optional(),
  notes: z.string().optional().nullable(),
  attachmentUrl: z.string().optional().nullable(),
  items: z.array(orderItemSchema).min(1, 'At least one material item is required'),
});

const deliveryItemSchema = z.object({
  itemId: z.string().min(1, 'Item ID is required'),
  receivedQuantity: z.coerce.number().nonnegative('Received quantity cannot be negative'),
  isDelta: z.boolean().optional(),
});

const recordDeliverySchema = z.object({
  actualDeliveryDate: z.string().optional(),
  notes: z.string().optional(),
  items: z.array(deliveryItemSchema).min(1, 'At least one item must be updated'),
});

// GET /api/v1/orders
router.get('/', async (req: Request, res: Response) => {
  try {
    const { role, userId } = req.user!;
    if (role === 'client' || role === 'worker') {
      res.status(403).json({ error: 'Forbidden: Access to material orders is not permitted' });
      return;
    }

    const {
      projectId,
      supplierId,
      status,
      search,
      page = '1',
      limit = '50',
    } = req.query as Record<string, string>;

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const take = parseInt(limit, 10);

    const where: Record<string, unknown> = { isDemo: Boolean(req.user!.isDemo) };

    if (role === 'supervisor') {
      if (projectId) {
        const assignment = await prisma.projectAssignment.findUnique({
          where: {
            projectId_userId: {
              projectId,
              userId,
            },
          },
        });
        if (!assignment) {
          res.status(403).json({ error: 'Forbidden: You are not assigned to this project' });
          return;
        }
        where.projectId = projectId;
      } else {
        where.project = { assignments: { some: { userId } } };
      }
    } else if (projectId) {
      where.projectId = projectId;
    }

    if (supplierId) where.supplierId = supplierId;
    if (status && Object.values(OrderStatus).includes(status as OrderStatus)) {
      where.status = status as OrderStatus;
    }

    if (search) {
      where.OR = [
        { orderNumber: { contains: search, mode: 'insensitive' } },
        { supplier: { name: { contains: search, mode: 'insensitive' } } },
        { project: { name: { contains: search, mode: 'insensitive' } } },
        {
          items: {
            some: {
              materialName: { contains: search, mode: 'insensitive' },
            },
          },
        },
      ];
    }

    const [orders, total] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where,
        skip,
        take,
        include: {
          project: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true, phone: true } },
          items: true,
        },
        orderBy: { orderDate: 'desc' },
      }),
      prisma.purchaseOrder.count({ where }),
    ]);

    res.json({ orders, total });
  } catch (err) {
    console.error('[orders/GET]', err);
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

// GET /api/v1/orders/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { role, userId } = req.user!;
    if (role === 'client' || role === 'worker') {
      res.status(403).json({ error: 'Forbidden: Access to material orders is not permitted' });
      return;
    }

    const order = await prisma.purchaseOrder.findFirst({
      where: { id: req.params.id, isDemo: Boolean(req.user!.isDemo) },
      include: {
        project: { select: { id: true, name: true } },
        supplier: { select: { id: true, name: true, phone: true } },
        items: true,
      },
    });

    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    if (role === 'supervisor') {
      const assignment = await prisma.projectAssignment.findUnique({
        where: {
          projectId_userId: {
            projectId: order.projectId,
            userId,
          },
        },
      });
      if (!assignment) {
        res.status(403).json({ error: 'Forbidden: You are not assigned to this project' });
        return;
      }
    }

    res.json({ order });
  } catch (err) {
    console.error('[orders/:id/GET]', err);
    res.status(500).json({ error: 'Failed to fetch order details' });
  }
});

// POST /api/v1/orders
router.post(
  '/',
  authorize('owner', 'admin', 'supervisor'),
  validate(createOrderSchema),
  async (req: Request, res: Response) => {
    try {
      const { role, userId } = req.user!;
      const {
        orderNumber: inputOrderNumber,
        projectId,
        supplierId,
        orderDate,
        expectedDeliveryDate,
        actualDeliveryDate,
        status = 'ordered',
        notes,
        attachmentUrl,
        items,
      } = req.body;

      if (role === 'supervisor') {
        const assignment = await prisma.projectAssignment.findUnique({
          where: {
            projectId_userId: {
              projectId,
              userId,
            },
          },
        });
        if (!assignment) {
          res.status(403).json({ error: 'Forbidden: You cannot create orders for an unassigned project' });
          return;
        }
      }

      const isDemo = Boolean(req.user!.isDemo);
      const [projExists, supExists] = await Promise.all([
        prisma.project.findFirst({ where: { id: projectId, isDemo }, select: { id: true } }),
        prisma.supplier.findFirst({ where: { id: supplierId, isDemo }, select: { id: true } }),
      ]);
      if (!projExists || !supExists) {
        res.status(404).json({ error: 'Project or supplier not found in your workspace' });
        return;
      }

      // Generate order number if not specified
      let orderNumber = inputOrderNumber?.trim();
      if (!orderNumber) {
        const count = await prisma.purchaseOrder.count();
        const year = new Date().getFullYear();
        orderNumber = `PO-${year}-${String(count + 1).padStart(3, '0')}`;
      }

      // Check unique orderNumber
      const existing = await prisma.purchaseOrder.findUnique({
        where: { orderNumber },
      });
      if (existing) {
        res.status(409).json({ error: `Order number ${orderNumber} already exists` });
        return;
      }

      // Calculate Line Totals and Order Total
      const itemsToCreate = items.map((it: z.infer<typeof orderItemSchema>) => {
        const qty = Number(it.quantity);
        const rate = Number(it.rate);
        const lineTotal = Math.round(qty * rate * 100) / 100;
        return {
          materialId: it.materialId || null,
          materialName: it.materialName.trim(),
          category: it.category?.trim() || null,
          unit: it.unit.trim(),
          quantity: qty,
          rate,
          lineTotal,
          quantityReceived: 0,
          remainingQuantity: qty,
        };
      });

      const totalAmount = itemsToCreate.reduce(
        (sum: number, it: { lineTotal: number }) => sum + it.lineTotal,
        0
      );

      const order = await prisma.purchaseOrder.create({
        data: {
          orderNumber,
          projectId,
          supplierId,
          isDemo,
          orderDate: new Date(orderDate),
          expectedDeliveryDate: expectedDeliveryDate ? new Date(expectedDeliveryDate) : null,
          actualDeliveryDate: actualDeliveryDate ? new Date(actualDeliveryDate) : null,
          status: status as OrderStatus,
          totalAmount,
          notes: notes?.trim() || null,
          attachmentUrl: attachmentUrl?.trim() || null,
          items: {
            create: itemsToCreate,
          },
        },
        include: {
          project: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
          items: true,
        },
      });

      res.status(201).json({ order });
    } catch (err) {
      console.error('[orders/POST]', err);
      res.status(500).json({ error: 'Failed to record material order' });
    }
  }
);

// PATCH /api/v1/orders/:id/deliveries
router.patch(
  '/:id/deliveries',
  authorize('owner', 'admin', 'supervisor'),
  validate(recordDeliverySchema),
  async (req: Request, res: Response) => {
    try {
      const { role, userId } = req.user!;
      const { actualDeliveryDate, notes, items: deliveryUpdates } = req.body;
      const updateMap = new Map<string, { receivedQuantity: number; isDelta?: boolean }>();
      for (const upd of deliveryUpdates) {
        updateMap.set(upd.itemId, upd);
      }

      const txResult = await prisma.$transaction(async (tx) => {
        const order = await tx.purchaseOrder.findFirst({
          where: { id: req.params.id, isDemo: Boolean(req.user!.isDemo) },
          include: { items: true },
        });

        if (!order) {
          return { status: 404 as const, error: 'Order not found' };
        }

        if (role === 'supervisor') {
          const assignment = await tx.projectAssignment.findUnique({
            where: {
              projectId_userId: {
                projectId: order.projectId,
                userId,
              },
            },
          });
          if (!assignment) {
            return { status: 403 as const, error: 'Forbidden: You are not assigned to this project' };
          }
        }

        if (order.status === 'cancelled') {
          return { status: 409 as const, error: 'Cannot record deliveries for a cancelled order' };
        }

        for (const item of order.items) {
          const upd = updateMap.get(item.id);
          if (!upd) continue;

          const currentReceived = Number(item.quantityReceived);
          const orderedQty = Number(item.quantity);

          const newReceived = upd.isDelta
            ? currentReceived + upd.receivedQuantity
            : upd.receivedQuantity;

          if (newReceived > orderedQty) {
            return {
              status: 409 as const,
              error: `Received quantity (${newReceived}) cannot exceed ordered quantity (${orderedQty}) for ${item.materialName}`,
            };
          }

          const cappedReceived = Math.max(0, newReceived);
          const remaining = Math.max(0, orderedQty - cappedReceived);

          // Atomic conditional update guarded by expected quantityReceived to prevent concurrent lost updates
          const updatedCount = await tx.purchaseOrderItem.updateMany({
            where: {
              id: item.id,
              quantityReceived: item.quantityReceived,
            },
            data: {
              quantityReceived: cappedReceived,
              remainingQuantity: remaining,
            },
          });

          if (updatedCount.count === 0) {
            return {
              status: 409 as const,
              error: 'Concurrent delivery update detected. Please refresh and retry.',
            };
          }
        }

        // Re-read items to calculate order delivery status
        const updatedItems = await tx.purchaseOrderItem.findMany({
          where: { orderId: order.id },
        });

        const allCompleted = updatedItems.every(
          (it) => Number(it.remainingQuantity) <= 0 && Number(it.quantityReceived) > 0
        );
        const anyReceived = updatedItems.some((it) => Number(it.quantityReceived) > 0);

        let newStatus: OrderStatus = order.status;
        if (allCompleted) {
          newStatus = 'received';
        } else if (anyReceived) {
          newStatus = 'partially_received';
        }

        const deliveryDateObj = actualDeliveryDate ? new Date(actualDeliveryDate) : new Date();

        await tx.purchaseOrder.update({
          where: { id: order.id },
          data: {
            status: newStatus,
            actualDeliveryDate: anyReceived ? deliveryDateObj : order.actualDeliveryDate,
            notes: notes ? (order.notes ? `${order.notes}\n${notes}` : notes) : order.notes,
          },
        });

        return { status: 200 as const, orderId: order.id };
      });

      if (txResult.status !== 200) {
        res.status(txResult.status).json({ error: txResult.error });
        return;
      }

      const updatedOrder = await prisma.purchaseOrder.findUnique({
        where: { id: txResult.orderId },
        include: {
          project: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
          items: true,
        },
      });

      res.json({ order: updatedOrder });
    } catch (err) {
      console.error('[orders/:id/deliveries]', err);
      res.status(500).json({ error: 'Failed to record delivery' });
    }
  }
);

// PATCH /api/v1/orders/:id
router.patch(
  '/:id',
  authorize('owner', 'admin', 'supervisor'),
  async (req: Request, res: Response) => {
    try {
      const { role, userId } = req.user!;
      const existingOrder = await prisma.purchaseOrder.findFirst({
        where: { id: req.params.id, isDemo: Boolean(req.user!.isDemo) },
        select: { id: true, projectId: true },
      });
      if (!existingOrder) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }

      if (role === 'supervisor') {
        const assignment = await prisma.projectAssignment.findUnique({
          where: {
            projectId_userId: {
              projectId: existingOrder.projectId,
              userId,
            },
          },
        });
        if (!assignment) {
          res.status(403).json({ error: 'Forbidden: You are not assigned to this project' });
          return;
        }
      }

      const { status, expectedDeliveryDate, actualDeliveryDate, notes, attachmentUrl } = req.body;

      const data: Record<string, unknown> = {};
      if (status && Object.values(OrderStatus).includes(status)) {
        data.status = status;
      }
      if (expectedDeliveryDate !== undefined) {
        data.expectedDeliveryDate = expectedDeliveryDate ? new Date(expectedDeliveryDate) : null;
      }
      if (actualDeliveryDate !== undefined) {
        data.actualDeliveryDate = actualDeliveryDate ? new Date(actualDeliveryDate) : null;
      }
      if (notes !== undefined) data.notes = notes;
      if (attachmentUrl !== undefined) data.attachmentUrl = attachmentUrl;

      const order = await prisma.purchaseOrder.update({
        where: { id: req.params.id },
        data,
        include: {
          project: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
          items: true,
        },
      });

      res.json({ order });
    } catch (err) {
      console.error('[orders/:id/PATCH]', err);
      res.status(500).json({ error: 'Failed to update order' });
    }
  }
);

export default router;
