import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  INITIAL_ACTIVITIES,
  INITIAL_CUSTOMERS,
  INITIAL_DELIVERIES,
  INITIAL_DOCUMENTS,
  INITIAL_EXPENSES,
  INITIAL_MATERIALS,
  INITIAL_MILESTONES,
  INITIAL_PAYMENTS,
  INITIAL_PROGRESS_REPORTS,
  INITIAL_PROJECTS,
  INITIAL_QUOTATIONS,
  INITIAL_SUPPLIERS,
} from '@/src/data/mockData';
import {
  EXTENDED_QUOTATIONS,
  INITIAL_CATALOGUE_MATERIALS,
  INITIAL_PURCHASE_ORDERS,
  INITIAL_STOCK_MOVEMENTS,
  INITIAL_SUPPLIER_PAYMENTS,
  INITIAL_SUPPLIER_RATES,
} from '@/src/data/extendedMockData';
import {
  INITIAL_CLIENT_CREDENTIALS,
  INITIAL_CLIENT_VARIATIONS,
  INITIAL_DETAILED_ATTENDANCE,
  INITIAL_ROLE_WAGE_CONFIGS,
  INITIAL_SHIFT_RULES,
  INITIAL_SITE_ISSUES,
  INITIAL_SITE_PHOTOS,
  INITIAL_SITE_UPLOADS,
  INITIAL_WORKFORCE_ADVANCES,
  INITIAL_WORKFORCE_WAGE_PAYMENTS,
  WORKFORCE_MASTER_WORKERS,
} from '@/src/data/workforceMockData';
import {
  computeWorkerPayrollSummary,
  resolveEffectiveDailySalary,
  type WorkerPayrollSummary,
} from '@/src/lib/wageCalculations';
import type {
  ActivityEvent,
  AttendanceRecord,
  AttendanceStatus,
  ClientCredentialAccount,
  ClientVariationItem,
  Customer,
  CustomerPayment,
  DefaultWorkerRole,
  Expense,
  ExpenseApprovalStatus,
  ExpenseCategory,
  MaterialCatalogueItem,
  MaterialCategory,
  MaterialDelivery,
  MaterialStock,
  MilestoneStatus,
  PaymentMode,
  Project,
  ProjectDocument,
  ProjectFormValues,
  ProjectMilestone,
  ProjectQuotation,
  ProjectStatus,
  PurchaseOrder,
  ReviewStatus,
  RoleWageConfig,
  ShiftRule,
  SiteIssueRecord,
  SitePhotoEntry,
  SiteProgressReport,
  SiteUploadRecord,
  StockMovement,
  Supplier,
  SupplierMaterialRate,
  SupplierPayment,
  PurchaseOrderStatus,
  WagePayment,
  Worker,
  WorkerAccountStatus,
  WorkerAdvance,
  WorkerRole,
} from '@/src/types';
import {
  projectsApi,
  clientsApi,
  workersApi,
  attendanceApi,
  wagesApi,
  materialsApi,
  suppliersApi,
  ordersApi,
  expensesApi,
  paymentsApi,
  reportsApi,
  documentsApi,
  ApiError,
} from '@/src/services/apiClient';
import { isDemoAuthEnabled, useAuth } from '@/src/context/AuthContext';

export function backendProjectToFrontend(bp: any): Project {
  const statusMap: Record<string, ProjectStatus> = {
    planning: 'Planning',
    active: 'In Progress',
    on_hold: 'On Hold',
    completed: 'Completed',
    cancelled: 'On Hold',
  };

  const startDateStr = bp.startDate
    ? (typeof bp.startDate === 'string' ? bp.startDate.slice(0, 10) : new Date(bp.startDate).toISOString().slice(0, 10))
    : '2026-12-01';

  const endDateStr = bp.endDate
    ? (typeof bp.endDate === 'string' ? bp.endDate.slice(0, 10) : new Date(bp.endDate).toISOString().slice(0, 10))
    : '2027-09-30';

  const contractValue = bp.budget ? Number(bp.budget) : 0;
  const status: ProjectStatus = statusMap[bp.status] ?? 'Planning';

  return {
    id: bp.id,
    code: bp.code ?? `BF-${bp.id.slice(-6).toUpperCase()}`,
    name: bp.name,
    customerId: bp.clientId ?? bp.client?.id ?? '',
    customerName: bp.client?.name ?? 'Client',
    customerPhone: bp.client?.phone ?? '',
    siteAddress: bp.address ?? '',
    city: bp.city ?? 'Bengaluru',
    projectType: bp.projectType ?? 'Independent House',
    builtUpAreaSqFt: bp.builtUpAreaSqFt ?? 2400,
    floors: bp.floors ?? 2,
    contractValue,
    pricingMethod: bp.pricingMethod ?? 'Per Sq.Ft Turnkey',
    startDate: startDateStr,
    estimatedCompletionDate: endDateStr,
    status,
    siteManager: bp.siteManager ?? 'Prakash Gowda',
    progressPercent: bp.progressPercent ?? (status === 'Completed' ? 100 : status === 'Planning' ? 5 : 25),
    notes: bp.description ?? bp.notes ?? '',
    createdAt: bp.createdAt ? (typeof bp.createdAt === 'string' ? bp.createdAt.slice(0, 10) : new Date(bp.createdAt).toISOString().slice(0, 10)) : '2026-11-25',
    updatedAt: bp.updatedAt ? (typeof bp.updatedAt === 'string' ? bp.updatedAt.slice(0, 10) : new Date(bp.updatedAt).toISOString().slice(0, 10)) : '2026-11-25',
  };
}

export function frontendProjectToBackendPayload(
  values: ProjectFormValues & { progressPercent?: number },
  clientId: string,
) {
  const statusReverseMap: Record<ProjectStatus, string> = {
    Planning: 'planning',
    'In Progress': 'active',
    'On Hold': 'on_hold',
    Completed: 'completed',
  };

  return {
    name: values.name.trim(),
    clientId,
    status: statusReverseMap[values.status] ?? 'planning',
    startDate: values.startDate ? new Date(values.startDate).toISOString() : undefined,
    endDate: values.estimatedCompletionDate ? new Date(values.estimatedCompletionDate).toISOString() : undefined,
    budget: values.contractValue ? String(values.contractValue) : '0',
    address: values.siteAddress ? `${values.siteAddress}, ${values.city}` : values.city,
    description: values.notes?.trim() || undefined,
  };
}

export function backendClientToCustomer(bc: any): Customer {
  return {
    id: bc.id,
    name: bc.name,
    phone: bc.phone ?? '',
    email: bc.email ?? '',
    address: bc.address ?? '',
    gstNumber: bc.gstNumber ?? undefined,
  };
}

export function backendClientToCredential(
  bc: any,
  assignedProjectIds: string[] = [],
): ClientCredentialAccount {
  const cleanName = bc.name?.trim().toLowerCase().replace(/\s+/g, '.') || 'client';
  return {
    id: bc.id,
    customerId: bc.id,
    customerName: bc.name,
    username: bc.user?.name?.toLowerCase() || bc.email?.split('@')[0] || cleanName,
    email: bc.email ?? '',
    phone: bc.phone ?? '',
    assignedProjectIds: assignedProjectIds.length > 0 ? assignedProjectIds : (bc.projects ? bc.projects.map((p: any) => p.id) : []),
    accountStatus: bc.isActive !== false ? 'Active' : 'Disabled',
    createdAt: bc.createdAt ? (typeof bc.createdAt === 'string' ? bc.createdAt.slice(0, 10) : new Date(bc.createdAt).toISOString().slice(0, 10)) : '2026-11-25',
    notes: bc.notes ?? undefined,
  };
}

export function backendWorkerToFrontend(bw: any): Worker {
  const dailyWage = bw.dailyWage ? Number(bw.dailyWage) : 750;
  const joinDate = bw.joinDate
    ? (typeof bw.joinDate === 'string' ? bw.joinDate.slice(0, 10) : new Date(bw.joinDate).toISOString().slice(0, 10))
    : '2026-01-15';

  return {
    id: bw.id,
    name: bw.name,
    role: (bw.role || 'General Labour') as WorkerRole,
    phone: bw.phone || '+91 98450 00000',
    dailyWage,
    individualDailySalary: dailyWage,
    joinedDate: joinDate,
    assignedProjectId: bw.assignedProjectId || 'proj-1',
    assignedProjectIds: bw.assignedProjectIds || ['proj-1'],
    active: bw.isActive !== false,
    accountStatus: bw.isActive !== false ? 'Active' : 'Disabled',
    attendanceToday: 'Present',
    daysWorkedThisMonth: 0,
    pendingWages: 0,
    aadhaarLast4: bw.aadhaarLast4 ?? null,
    alternativeWorkerId: bw.alternativeWorkerId ?? null,
    notes: bw.notes || '',
  };
}

export function frontendWorkerToBackendPayload(values: WorkerCreatePayload) {
  return {
    name: values.name.trim(),
    role: values.role,
    phone: values.phone.trim() || undefined,
    dailyWage:
      values.individualDailySalary != null && values.individualDailySalary > 0
        ? String(values.individualDailySalary)
        : values.dailyWage != null
        ? String(values.dailyWage)
        : '750',
    joinDate: values.joinedDate ? new Date(values.joinedDate).toISOString() : undefined,
    aadhaarLast4: values.aadhaarLast4 ? values.aadhaarLast4.trim() : null,
    alternativeWorkerId: values.alternativeWorkerId ? values.alternativeWorkerId.trim() : null,
    notes: values.notes?.trim() || undefined,
  };
}

export function backendAttendanceToFrontend(
  ba: any,
  workersList: Worker[] = [],
): AttendanceRecord {
  const dateStr = ba.date
    ? (typeof ba.date === 'string' ? ba.date.slice(0, 10) : new Date(ba.date).toISOString().slice(0, 10))
    : '2026-11-25';

  const statusMap: Record<string, AttendanceStatus> = {
    present: 'Present',
    absent: 'Absent',
    half_day: 'Half Day',
    overtime: 'Present',
  };

  const status: AttendanceStatus = statusMap[ba.status] ?? 'Present';
  const worker = workersList.find((w) => w.id === ba.workerId);
  const rate = worker?.dailyWage ?? 750;
  const mult =
    ba.status === 'half_day' ? 0.5 : ba.status === 'overtime' ? 1.5 : status === 'Present' ? 1.0 : 0;

  return {
    id: ba.id,
    workerId: ba.workerId,
    projectId: ba.projectId,
    date: dateStr,
    status,
    shiftName:
      ba.status === 'overtime'
        ? 'Long Working Day (6 AM - 6 PM)'
        : ba.status === 'half_day'
        ? 'Half Day'
        : 'Normal Working Day',
    startTime: ba.checkIn || (ba.status === 'overtime' ? '06:00' : '09:00'),
    endTime: ba.checkOut || '18:00',
    breakDurationMinutes: 60,
    attendanceUnits: mult,
    wageMultiplier: mult,
    effectiveDailyRate: rate,
    calculatedWage: Math.round(rate * mult),
    submissionStatus: 'Verified',
    notes: ba.notes || undefined,
  };
}

export function backendMaterialToFrontend(
  bm: any,
): MaterialCatalogueItem & { backendCurrentStock?: number } {
  const minStock = bm.minimumStock ? Number(bm.minimumStock) : 50;
  return {
    id: bm.id,
    code: `MAT-${String(bm.id).slice(-4).toUpperCase()}`,
    name: bm.name,
    category: (bm.category || 'Cement') as MaterialCategory,
    unit: bm.unit || 'Bags',
    defaultSupplierId: 'sup-1',
    minimumStock: minStock,
    reorderPoint: Math.round(minStock * 1.5),
    standardUnitCost: bm.unitCost ? Number(bm.unitCost) : 0,
    backendCurrentStock: bm.currentStock != null ? Number(bm.currentStock) : 0,
  };
}

export function backendSupplierToFrontend(bs: any): Supplier {
  return {
    id: bs.id,
    name: bs.name,
    category: (bs.category || 'Cement') as MaterialCategory,
    contactPerson: bs.contactPerson || '',
    phone: bs.phone || '',
    email: bs.email || '',
    city: bs.address ? bs.address.split(',').pop()?.trim() || 'Bengaluru' : 'Bengaluru',
    address: bs.address || '',
    gstNumber: bs.gstNumber || '',
    outstandingBalance: 0,
    totalSupplied: 0,
  };
}

export function backendOrderToFrontend(bo: any): PurchaseOrder {
  const statusMap: Record<string, PurchaseOrderStatus> = {
    draft: 'Draft',
    ordered: 'Ordered',
    partially_received: 'Partially Delivered',
    received: 'Delivered',
    cancelled: 'Cancelled',
  };

  const status = statusMap[bo.status] || bo.status || 'Draft';

  return {
    id: bo.id,
    poNumber: bo.orderNumber || bo.poNumber || `PO-${bo.id.slice(-6).toUpperCase()}`,
    orderNumber: bo.orderNumber,
    supplierId: bo.supplierId,
    supplierName: bo.supplier?.name || bo.supplierName || 'Supplier',
    projectId: bo.projectId,
    projectName: bo.project?.name || bo.projectName,
    orderDate: bo.orderDate
      ? typeof bo.orderDate === 'string'
        ? bo.orderDate.slice(0, 10)
        : new Date(bo.orderDate).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10),
    expectedDeliveryDate: bo.expectedDeliveryDate
      ? typeof bo.expectedDeliveryDate === 'string'
        ? bo.expectedDeliveryDate.slice(0, 10)
        : new Date(bo.expectedDeliveryDate).toISOString().slice(0, 10)
      : bo.orderDate
      ? typeof bo.orderDate === 'string'
        ? bo.orderDate.slice(0, 10)
        : new Date(bo.orderDate).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10),
    actualDeliveryDate: bo.actualDeliveryDate
      ? typeof bo.actualDeliveryDate === 'string'
        ? bo.actualDeliveryDate.slice(0, 10)
        : new Date(bo.actualDeliveryDate).toISOString().slice(0, 10)
      : undefined,
    status,
    items: (bo.items || []).map((it: any) => ({
      id: it.id,
      orderId: it.orderId,
      materialId: it.materialId || it.id,
      materialName: it.materialName,
      category: it.category,
      unit: it.unit,
      orderedQuantity: Number(it.quantity ?? it.orderedQuantity ?? 0),
      quantity: Number(it.quantity ?? it.orderedQuantity ?? 0),
      receivedQuantity: Number(it.quantityReceived ?? it.receivedQuantity ?? 0),
      quantityReceived: Number(it.quantityReceived ?? it.receivedQuantity ?? 0),
      remainingQuantity: Number(it.remainingQuantity ?? 0),
      unitPrice: Number(it.rate ?? it.unitPrice ?? 0),
      rate: Number(it.rate ?? it.unitPrice ?? 0),
      lineTotal: Number(
        it.lineTotal ??
          Number(it.quantity ?? it.orderedQuantity ?? 0) *
            Number(it.rate ?? it.unitPrice ?? 0),
      ),
    })),
    totalAmount: Number(bo.totalAmount || 0),
    supplierBillAttachment: bo.attachmentUrl || bo.supplierBillAttachment,
    attachmentUrl: bo.attachmentUrl,
    notes: bo.notes || undefined,
  };
}

export function backendSupplierRateToFrontend(br: any): SupplierMaterialRate {
  return {
    id: br.id,
    supplierId: br.supplierId,
    supplierName: br.supplier?.name || br.supplierName,
    materialId: br.materialId || br.id,
    materialName: br.materialName,
    category: br.category,
    unit: br.unit,
    unitPrice: Number(br.rate ?? br.unitPrice ?? 0),
    rate: Number(br.rate ?? br.unitPrice ?? 0),
    leadTimeDays: 3,
    lastQuotedDate: br.rateDate
      ? typeof br.rateDate === 'string'
        ? br.rateDate.slice(0, 10)
        : new Date(br.rateDate).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10),
    rateDate: br.rateDate
      ? typeof br.rateDate === 'string'
        ? br.rateDate.slice(0, 10)
        : new Date(br.rateDate).toISOString().slice(0, 10)
      : undefined,
    projectId: br.projectId,
    projectName: br.project?.name || br.projectName,
    location: br.location,
    notes: br.notes,
    attachmentUrl: br.attachmentUrl,
  };
}

const PAYMENT_METHOD_TO_FRONTEND: Record<string, PaymentMode> = {
  cash: 'Cash',
  bank_transfer: 'Bank Transfer',
  upi: 'UPI',
  cheque: 'Cheque',
  other: 'Other',
};

export const PAYMENT_MODE_TO_BACKEND: Record<
  PaymentMode,
  'cash' | 'bank_transfer' | 'upi' | 'cheque' | 'other'
> = {
  Cash: 'cash',
  'Bank Transfer': 'bank_transfer',
  'NEFT / RTGS': 'bank_transfer',
  UPI: 'upi',
  Cheque: 'cheque',
  Other: 'other',
};

export function backendSupplierPaymentToFrontend(bsp: any): SupplierPayment {
  const dateStr = bsp.date
    ? typeof bsp.date === 'string'
      ? bsp.date.slice(0, 10)
      : new Date(bsp.date).toISOString().slice(0, 10)
    : '2026-11-25';
  return {
    id: bsp.id,
    supplierId: bsp.supplierId,
    billNumber: bsp.invoiceNumber || `BILL-${String(bsp.id).slice(-4).toUpperCase()}`,
    amount: Number(bsp.amount || 0),
    date: dateStr,
    mode: PAYMENT_METHOD_TO_FRONTEND[bsp.paymentMethod] || 'Bank Transfer',
    referenceNo: bsp.referenceNumber || '',
    notes: bsp.notes || undefined,
  };
}

export function backendExpenseToFrontend(be: any): Expense {
  const dateStr = be.date
    ? typeof be.date === 'string'
      ? be.date.slice(0, 10)
      : new Date(be.date).toISOString().slice(0, 10)
    : '2026-11-25';
  const amount = Number(be.amount || 0);
  return {
    id: be.id,
    projectId: be.projectId,
    date: dateStr,
    category: (be.category || 'Materials') as ExpenseCategory,
    description: be.description || '',
    vendorName: be.vendorName || 'Site Vendor',
    amount,
    paidAmount: amount,
    paymentMode: PAYMENT_METHOD_TO_FRONTEND[be.paymentMethod] || 'Bank Transfer',
    paymentStatus: 'Paid',
    approvalStatus: 'Approved',
    billNumber: be.billNumber || '',
  };
}

export function backendPaymentToFrontend(bp: any): CustomerPayment {
  const dateStr = bp.date
    ? typeof bp.date === 'string'
      ? bp.date.slice(0, 10)
      : new Date(bp.date).toISOString().slice(0, 10)
    : '2026-11-25';
  const statusMap: Record<string, CustomerPayment['status']> = {
    received: 'Received',
    pending: 'Pending',
    overdue: 'Overdue',
  };
  return {
    id: bp.id,
    projectId: bp.projectId,
    customerName: bp.client?.name || 'Client',
    invoiceNumber: bp.invoiceNumber || `INV-${String(bp.id).slice(-4).toUpperCase()}`,
    receiptNumber: bp.status === 'received' ? `RCP-${String(bp.id).slice(-4).toUpperCase()}` : undefined,
    stage: bp.notes || 'Milestone Payment',
    amount: Number(bp.amount || 0),
    dueDate: dateStr,
    paidDate: bp.status === 'received' ? dateStr : undefined,
    mode: PAYMENT_METHOD_TO_FRONTEND[bp.paymentMethod] || 'Bank Transfer',
    referenceNo: bp.referenceNumber || undefined,
    notes: bp.notes || undefined,
    status: statusMap[bp.status] || 'Pending',
  };
}

export function backendProgressReportToFrontend(br: any): SiteProgressReport {
  const weekStart = br.weekStart
    ? typeof br.weekStart === 'string'
      ? br.weekStart.slice(0, 10)
      : new Date(br.weekStart).toISOString().slice(0, 10)
    : '2026-11-18';
  const weekEnd = br.weekEnd
    ? typeof br.weekEnd === 'string'
      ? br.weekEnd.slice(0, 10)
      : new Date(br.weekEnd).toISOString().slice(0, 10)
    : '2026-11-25';
  return {
    id: br.id,
    projectId: br.projectId || 'proj-1',
    reportDate: weekEnd,
    weekStartDate: weekStart,
    weekEndDate: weekEnd,
    weekLabel: `Week of ${weekStart} – ${weekEnd}`,
    submittedBy: br.supervisor?.name || 'Site Supervisor',
    stage: 'Site Execution',
    summary: br.workDone || '',
    workCompleted: br.workDone || '',
    workPlanned: br.nextWeekPlan || undefined,
    problemsOrDelays: br.issuesFound || undefined,
    workersOnSite: Number(br.labourCount || 0),
    weather: br.weatherConditions || 'Clear',
    completionDeltaPercent: 5,
    progressPercent: typeof br.progressPercent === 'number' ? br.progressPercent : Number(br.progressPercent || 0),
    reviewStatus: br.isApproved ? 'Reviewed' : 'Submitted',
  };
}

export function backendDocumentToFrontend(bd: any): ProjectDocument {
  const createdStr = bd.createdAt
    ? typeof bd.createdAt === 'string'
      ? bd.createdAt.slice(0, 10)
      : new Date(bd.createdAt).toISOString().slice(0, 10)
    : '2026-11-25';
  const sizeKb = bd.size ? `${Math.max(1, Math.round(Number(bd.size) / 1024))} KB` : '120 KB';
  return {
    id: bd.id,
    projectId: bd.projectId || 'proj-1',
    title: bd.name || bd.originalName || 'Document',
    category: (bd.category || 'Permit / Legal') as ProjectDocument['category'],
    fileName: bd.originalName || bd.name || 'document.pdf',
    fileSize: sizeKb,
    uploadedBy: 'Site Team',
    uploadedDate: createdStr,
    version: 'v1.0',
    storageKey: bd.storageKey || undefined,
  };
}

export type ComputedWorkerWageSummary = WorkerPayrollSummary;

export interface ComputedCatalogueStockItem {
  material: MaterialCatalogueItem;
  currentStock: number;
  averagePurchaseCost: number;
  isLowStock: boolean;
  isBelowMinimum: boolean;
}

function normalizeProjectId(pid?: string): string {
  if (!pid) return '';
  if (pid === 'prj-1') return 'proj-1';
  if (pid === 'prj-2') return 'proj-2';
  if (pid === 'prj-3') return 'proj-3';
  return pid;
}

const NORMALIZED_STOCK_MOVEMENTS: StockMovement[] = INITIAL_STOCK_MOVEMENTS.map((m) => ({
  ...m,
  projectId: m.projectId ? normalizeProjectId(m.projectId) : undefined,
  targetProjectId: m.targetProjectId ? normalizeProjectId(m.targetProjectId) : undefined,
}));

const NORMALIZED_PURCHASE_ORDERS: PurchaseOrder[] = INITIAL_PURCHASE_ORDERS.map((po) => ({
  ...po,
  projectId: normalizeProjectId(po.projectId),
}));

const NORMALIZED_SUPPLIER_PAYMENTS: SupplierPayment[] = INITIAL_SUPPLIER_PAYMENTS.map((sp) => ({
  ...sp,
  projectId: sp.projectId ? normalizeProjectId(sp.projectId) : undefined,
}));

const COMBINED_QUOTATIONS: ProjectQuotation[] = [
  ...INITIAL_QUOTATIONS,
  ...EXTENDED_QUOTATIONS.filter((q) => q.id !== 'quo-1').map((q) => ({
    ...q,
    projectId: normalizeProjectId(q.projectId),
    convertedProjectId: q.convertedProjectId
      ? normalizeProjectId(q.convertedProjectId)
      : undefined,
  })),
];

export interface WorkerCreatePayload {
  name: string;
  phone: string;
  role: WorkerRole;
  dailyWage?: number;
  individualDailySalary?: number | null;
  joinedDate: string;
  assignedProjectId: string;
  assignedProjectIds?: string[];
  active?: boolean;
  loginUsername?: string;
  aadhaarLast4?: string | null;
  alternativeWorkerId?: string | null;
  accountStatus?: WorkerAccountStatus;
  notes?: string;
}

export interface BuildFlowContextValue {
  projects: Project[];
  customers: Customer[];
  payments: CustomerPayment[];
  expenses: Expense[];
  materials: MaterialStock[];
  materialStock: MaterialStock[];
  deliveries: MaterialDelivery[];
  suppliers: Supplier[];
  workers: Worker[];
  milestones: ProjectMilestone[];
  quotations: ProjectQuotation[];
  progressReports: SiteProgressReport[];
  documents: ProjectDocument[];
  activities: ActivityEvent[];

  // Stage 7 Inventory / Suppliers / Workforce Payroll
  catalogueMaterials: MaterialCatalogueItem[];
  computedCatalogueStock: ComputedCatalogueStockItem[];
  stockMovements: StockMovement[];
  purchaseOrders: PurchaseOrder[];
  supplierPayments: SupplierPayment[];
  supplierRates: SupplierMaterialRate[];
  attendanceRecords: AttendanceRecord[];
  workerAdvances: WorkerAdvance[];
  wagePayments: WagePayment[];
  rawWages: any[];

  // Stage 8 & 9 Workforce, Role Wages, Shift Rules & Site Photos
  roleWageConfigs: RoleWageConfig[];
  shiftRules: ShiftRule[];
  sitePhotos: SitePhotoEntry[];
  siteUploads: SiteUploadRecord[];
  siteIssues: SiteIssueRecord[];
  clientVariations: ClientVariationItem[];
  clientCredentials: ClientCredentialAccount[];

  // API Loading, Error & Refresh States (Stage 16A, 16B & 16C)
  projectsLoading: boolean;
  projectsError: string | null;
  clientsLoading: boolean;
  clientsError: string | null;
  workersLoading: boolean;
  workersError: string | null;
  attendanceLoading: boolean;
  attendanceError: string | null;
  wagesLoading: boolean;
  wagesError: string | null;
  materialsLoading: boolean;
  materialsError: string | null;
  suppliersLoading: boolean;
  suppliersError: string | null;
  expensesLoading: boolean;
  expensesError: string | null;
  paymentsLoading: boolean;
  paymentsError: string | null;
  reportsLoading: boolean;
  reportsError: string | null;
  documentsLoading: boolean;
  documentsError: string | null;
  refreshProjects: () => Promise<void>;
  refreshClients: () => Promise<void>;
  refreshWorkers: () => Promise<void>;
  refreshAttendance: (params?: { projectId?: string; workerId?: string }) => Promise<void>;
  refreshWages: () => Promise<void>;
  refreshWageConfigs: () => Promise<void>;
  refreshMaterials: () => Promise<void>;
  refreshSuppliers: () => Promise<void>;
  refreshExpenses: (params?: { projectId?: string }) => Promise<void>;
  refreshPayments: (params?: { projectId?: string }) => Promise<void>;
  refreshReports: (params?: { projectId?: string }) => Promise<void>;
  refreshDocuments: (params?: { projectId?: string }) => Promise<void>;
  approveWageRun: (payload: {
    workerId: string;
    projectId?: string;
    weekStart: string;
    weekEnd: string;
    grossWage?: string;
    totalAdvances?: string;
    netWage?: string;
    notes?: string;
  }) => Promise<any>;
  markWagePaid: (wageId: string) => Promise<any>;

  // Project actions
  getProjectById: (id: string) => Project | undefined;
  getProjectFinancials: (projectId: string) => {
    contractValue: number;
    amountReceived: number;
    outstandingCustomerBalance: number;
    overdueAmount: number;
    recordedExpenses: number;
    pendingSupplierBills: number;
    estimatedRemainingCost: number;
    projectedMargin: number;
  };
  createProject: (values: ProjectFormValues) => Promise<Project>;
  updateProject: (
    id: string,
    values: ProjectFormValues & { progressPercent?: number },
  ) => Promise<Project | undefined>;
  assignProjectRoles: (
    projectId: string,
    supervisorName: string,
    clientCredentialId?: string,
  ) => ClientCredentialAccount | undefined;
  markPaymentReceived: (paymentId: string) => Promise<void>;
  toggleMilestoneStatus: (milestoneId: string) => void;
  addProgressReport: (report: Omit<SiteProgressReport, 'id'>) => Promise<void>;
  submitProgressReport: (report: Omit<SiteProgressReport, 'id'>) => Promise<void>;
  updateProgressReport: (id: string, patch: Partial<SiteProgressReport>) => void;
  reviewProgressReport: (
    id: string,
    reviewStatus: ReviewStatus,
    ownerReviewNotes?: string,
    reviewedBy?: string,
  ) => Promise<void>;
  updateMilestoneProgress: (
    milestoneId: string,
    actualProgressPercent: number,
    status: MilestoneStatus,
    notes?: string,
  ) => void;
  updateMilestoneDetails: (
    milestoneId: string,
    patch: Partial<ProjectMilestone>,
  ) => void;

  // Finance & Quotation actions
  recordCustomerPayment: (payload: {
    projectId: string;
    existingPaymentId?: string;
    stage: string;
    amount: number;
    date: string;
    mode: PaymentMode;
    referenceNo: string;
    notes?: string;
  }) => Promise<CustomerPayment>;
  recordExpense: (payload: {
    projectId: string;
    date: string;
    category: Expense['category'];
    description: string;
    vendorName: string;
    supplierId?: string;
    amount: number;
    paidAmount: number;
    paymentMode: PaymentMode;
    paymentStatus?: Expense['paymentStatus'];
    billNumber: string;
    approvalStatus?: ExpenseApprovalStatus;
    receiptAttachmentName?: string;
  }) => Promise<Expense>;
  updateExpenseApproval: (expenseId: string, status: ExpenseApprovalStatus) => void;
  createQuotation: (payload: Omit<ProjectQuotation, 'id' | 'quotationNumber'>) => ProjectQuotation;
  updateQuotation: (
    id: string,
    patch: Partial<ProjectQuotation>,
    revisionSummary?: string,
  ) => void;
  convertQuotationToProject: (quotationId: string) => Promise<Project | undefined>;

  // Materials & Suppliers actions
  addCatalogueMaterial: (payload: Omit<MaterialCatalogueItem, 'id' | 'code'>) => Promise<void>;
  recordStockMovement: (payload: Omit<StockMovement, 'id'>) => Promise<void>;
  createPurchaseOrder: (payload: {
    orderNumber?: string;
    supplierId: string;
    projectId: string;
    orderDate?: string;
    expectedDeliveryDate?: string;
    actualDeliveryDate?: string;
    status?: string;
    items: Array<{
      materialId?: string;
      materialName: string;
      category?: string;
      unit: string;
      orderedQuantity: number;
      unitPrice: number;
      rate?: number;
    }>;
    supplierBillAttachment?: string;
    attachmentUrl?: string;
    notes?: string;
  }) => Promise<PurchaseOrder | void> | void;
  recordPurchaseOrderDelivery: (
    poId: string,
    receivedByItemId: Record<string, number>,
    deliveryDate: string,
    notes?: string,
  ) => Promise<void> | void;
  recordSupplierRate: (payload: {
    supplierId: string;
    materialId?: string;
    materialName: string;
    category?: string;
    rate: number;
    unit: string;
    rateDate?: string;
    projectId?: string;
    location?: string;
    notes?: string;
    attachmentUrl?: string;
  }) => Promise<void>;
  recordSupplierPayment: (payload: Omit<SupplierPayment, 'id'>) => Promise<void>;
  createSupplier: (payload: {
    name: string;
    contactPerson?: string;
    phone?: string;
    email?: string;
    address?: string;
    category?: string;
    gstNumber?: string;
    notes?: string;
  }) => Promise<Supplier>;
  updateSupplier: (
    id: string,
    patch: Partial<{
      name: string;
      contactPerson?: string;
      phone?: string;
      email?: string;
      address?: string;
      category?: string;
      gstNumber?: string;
      notes?: string;
    }>,
  ) => Promise<void>;
  refreshOrders: () => Promise<void>;
  refreshSupplierRates: () => Promise<void>;

  // Workforce, Wage Config, Shift Rules & Daily Attendance actions
  createWorker: (payload: WorkerCreatePayload) => Promise<Worker>;
  updateWorker: (id: string, patch: Partial<WorkerCreatePayload>) => Promise<void>;
  toggleWorkerActive: (id: string) => Promise<void>;
  updateRoleWageConfig: (role: DefaultWorkerRole, newDefaultDailySalary: number, updatedBy: string) => Promise<void>;
  addShiftRule: (rule: Omit<ShiftRule, 'id'>) => Promise<ShiftRule>;
  updateShiftRule: (id: string, patch: Partial<Omit<ShiftRule, 'id'>>) => Promise<void>;
  toggleShiftRuleActive: (id: string) => Promise<void>;
  upsertAttendanceEntries: (entries: Array<Omit<AttendanceRecord, 'id'> & { id?: string }>) => Promise<void>;
  verifyAttendanceRecords: (recordIds: string[]) => void;
  recordBulkAttendance: (
    projectId: string,
    date: string,
    statusInput:
      | Record<string, AttendanceStatus>
      | Array<{ workerId: string; status: AttendanceStatus }>,
  ) => Promise<{ created: number; updated: number }>;
  recordWorkerAdvance: (payload: Omit<WorkerAdvance, 'id'>) => Promise<void>;
  recordWagePayment: (payload: Omit<WagePayment, 'id'>) => Promise<void>;
  getWorkerWageSummary: (workerId: string) => ComputedWorkerWageSummary;
  addSitePhoto: (photo: Omit<SitePhotoEntry, 'id'>) => void;
  addSiteUpload: (upload: Omit<SiteUploadRecord, 'id'>) => SiteUploadRecord;
  updateSiteUpload: (id: string, patch: Partial<SiteUploadRecord>) => void;
  reviewSiteUpload: (
    id: string,
    reviewStatus: ReviewStatus,
    reviewNotes?: string,
    reviewedBy?: string,
  ) => void;
  addSiteIssue: (issue: Omit<SiteIssueRecord, 'id'>) => SiteIssueRecord;
  updateSiteIssueStatus: (id: string, status: SiteIssueRecord['status']) => void;
  createClientCredential: (
    payload: Omit<ClientCredentialAccount, 'id' | 'createdAt'>,
  ) => Promise<ClientCredentialAccount>;
  updateClientCredential: (
    id: string,
    patch: Partial<ClientCredentialAccount>,
  ) => Promise<void>;
}

const BuildFlowContext = createContext<BuildFlowContextValue | null>(null);

export function BuildFlowProvider({ children }: { children: React.ReactNode }) {
  const { currentUser } = useAuth();
  // Demo mock data is ONLY loaded if the authenticated user is an explicit demo user (isDemo === true)
  // Real owner (vasanthvvt@gmail.com) and non-demo accounts MUST NEVER receive sample mock data.
  const isDemo = Boolean(currentUser?.isDemo);
  const [projects, setProjects] = useState<Project[]>(() => (isDemo ? INITIAL_PROJECTS : []));
  const [customers, setCustomers] = useState<Customer[]>(() => (isDemo ? INITIAL_CUSTOMERS : []));
  const [rawWorkers, setRawWorkers] = useState<Worker[]>(() => (isDemo ? WORKFORCE_MASTER_WORKERS : []));
  const [rawAttendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>(() =>
    isDemo ? INITIAL_DETAILED_ATTENDANCE : [],
  );
  const [workerAdvances, setWorkerAdvances] = useState<WorkerAdvance[]>(() =>
    isDemo ? INITIAL_WORKFORCE_ADVANCES : [],
  );
  const [wagePayments, setWagePayments] = useState<WagePayment[]>(() =>
    isDemo ? INITIAL_WORKFORCE_WAGE_PAYMENTS : [],
  );
  const [rawWages, setRawWages] = useState<any[]>([]);

  const [projectsLoading, setProjectsLoading] = useState<boolean>(!isDemo);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [clientsLoading, setClientsLoading] = useState<boolean>(!isDemo);
  const [clientsError, setClientsError] = useState<string | null>(null);
  const [workersLoading, setWorkersLoading] = useState<boolean>(!isDemo);
  const [workersError, setWorkersError] = useState<string | null>(null);
  const [attendanceLoading, setAttendanceLoading] = useState<boolean>(!isDemo);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);
  const [wagesLoading, setWagesLoading] = useState<boolean>(!isDemo);
  const [wagesError, setWagesError] = useState<string | null>(null);
  const [materialsLoading, setMaterialsLoading] = useState<boolean>(!isDemo);
  const [materialsError, setMaterialsError] = useState<string | null>(null);
  const [suppliersLoading, setSuppliersLoading] = useState<boolean>(!isDemo);
  const [suppliersError, setSuppliersError] = useState<string | null>(null);
  const [expensesLoading, setExpensesLoading] = useState<boolean>(!isDemo);
  const [expensesError, setExpensesError] = useState<string | null>(null);
  const [paymentsLoading, setPaymentsLoading] = useState<boolean>(!isDemo);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [reportsLoading, setReportsLoading] = useState<boolean>(!isDemo);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [documentsLoading, setDocumentsLoading] = useState<boolean>(!isDemo);
  const [documentsError, setDocumentsError] = useState<string | null>(null);

  const refreshProjects = useCallback(async () => {
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const res = await projectsApi.list({ limit: 100 });
      if (res && Array.isArray(res.projects)) {
        const mapped = res.projects.map(backendProjectToFrontend);
        setProjects(mapped);
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load projects from API:', err);
      if (isDemoAuthEnabled()) {
        setProjects((prev) => (prev.length > 0 ? prev : INITIAL_PROJECTS));
      } else {
        setProjectsError(err.message || 'Failed to load projects from server');
      }
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  const refreshClients = useCallback(async () => {
    setClientsLoading(true);
    setClientsError(null);
    try {
      const res = await clientsApi.list({ limit: 100 });
      if (res && Array.isArray(res.clients)) {
        const mappedCustomers = res.clients.map(backendClientToCustomer);
        setCustomers(mappedCustomers);
        const mappedCredentials = res.clients.map((c: any) =>
          backendClientToCredential(
            c,
            c.projects ? c.projects.map((p: any) => p.id) : [],
          ),
        );
        setClientCredentials(mappedCredentials);
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load clients from API:', err);
      if (isDemoAuthEnabled()) {
        setCustomers((prev) => (prev.length > 0 ? prev : INITIAL_CUSTOMERS));
        setClientCredentials((prev) => (prev.length > 0 ? prev : INITIAL_CLIENT_CREDENTIALS));
      } else {
        setClientsError(err.message || 'Failed to load clients from server');
      }
    } finally {
      setClientsLoading(false);
    }
  }, []);

  const refreshWorkers = useCallback(async () => {
    setWorkersLoading(true);
    setWorkersError(null);
    try {
      const res = await workersApi.list({ limit: 100 });
      if (res && Array.isArray(res.workers)) {
        const mapped = res.workers.map(backendWorkerToFrontend);
        setRawWorkers(mapped);
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load workers from API:', err);
      if (isDemoAuthEnabled()) {
        setRawWorkers((prev) => (prev.length > 0 ? prev : WORKFORCE_MASTER_WORKERS));
      } else {
        setWorkersError(err.message || 'Failed to load workers from server');
      }
    } finally {
      setWorkersLoading(false);
    }
  }, []);

  const refreshAttendance = useCallback(
    async (params?: { projectId?: string; workerId?: string }) => {
      setAttendanceLoading(true);
      setAttendanceError(null);
      try {
        const res = await attendanceApi.list({ limit: 200, ...params });
        if (res && Array.isArray(res.attendance)) {
          const mapped = res.attendance.map((a: any) => backendAttendanceToFrontend(a, rawWorkers));
          setAttendanceRecords(mapped);
        }
      } catch (err: any) {
        console.error('[BuildFlowContext] Failed to load attendance from API:', err);
        if (isDemoAuthEnabled()) {
          setAttendanceRecords((prev) => (prev.length > 0 ? prev : INITIAL_DETAILED_ATTENDANCE));
        } else {
          setAttendanceError(err.message || 'Failed to load attendance from server');
        }
      } finally {
        setAttendanceLoading(false);
      }
    },
    [rawWorkers],
  );

  const refreshWages = useCallback(async () => {
    setWagesLoading(true);
    setWagesError(null);
    try {
      const res = await wagesApi.list({ limit: 100 });
      if (res && Array.isArray(res.wages)) {
        setRawWages(res.wages);
        const mappedPayments: WagePayment[] = res.wages
          .filter((w: any) => w.status === 'paid')
          .map((w: any) => ({
            id: w.id,
            workerId: w.workerId,
            projectId: w.projectId || 'proj-1',
            date: w.paidAt
              ? typeof w.paidAt === 'string'
                ? w.paidAt.slice(0, 10)
                : new Date(w.paidAt).toISOString().slice(0, 10)
              : typeof w.weekEnd === 'string'
              ? w.weekEnd.slice(0, 10)
              : new Date(w.weekEnd).toISOString().slice(0, 10),
            amount: Number(w.netWage || 0),
            mode: 'Bank Transfer' as PaymentMode,
            referenceNo: `WAG-${w.id.slice(0, 8).toUpperCase()}`,
            periodLabel: `Week of ${
              typeof w.weekStart === 'string'
                ? w.weekStart.slice(0, 10)
                : new Date(w.weekStart).toISOString().slice(0, 10)
            }`,
            notes: w.notes || undefined,
          }));
        if (mappedPayments.length > 0 || !isDemoAuthEnabled()) {
          setWagePayments(mappedPayments);
        }
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load wages from API:', err);
      if (isDemoAuthEnabled()) {
        setWagePayments((prev) => (prev.length > 0 ? prev : INITIAL_WORKFORCE_WAGE_PAYMENTS));
      } else {
        setWagesError(err.message || 'Failed to load wages from server');
      }
    } finally {
      setWagesLoading(false);
    }
  }, []);

  const refreshWageConfigs = useCallback(async () => {
    try {
      const [roleRes, shiftRes] = await Promise.all([
        wagesApi.getRoleConfigs().catch(() => ({ roles: [] })),
        wagesApi.getShiftRules().catch(() => ({ shifts: [] })),
      ]);

      if (roleRes && Array.isArray(roleRes.roles) && roleRes.roles.length > 0) {
        setRoleWageConfigs(
          roleRes.roles.map((r: any) => ({
            id: r.id,
            role: r.role,
            description: r.description || '',
            defaultDailySalary: Number(r.defaultDailySalary || 0),
            updatedAt: r.updatedAt ? String(r.updatedAt).slice(0, 10) : '2026-11-25',
            updatedBy: r.updatedBy || 'Owner',
          })),
        );
      }

      if (shiftRes && Array.isArray(shiftRes.shifts) && shiftRes.shifts.length > 0) {
        setShiftRules(
          shiftRes.shifts.map((s: any) => ({
            id: s.id,
            name: s.name,
            code: s.code,
            startTime: s.startTime,
            endTime: s.endTime,
            breakDurationMinutes: Number(s.breakDurationMinutes || 0),
            attendanceUnits: Number(s.attendanceUnits || 1),
            wageMultiplier: Number(s.wageMultiplier || 1),
            active: s.active !== false,
            isDefaultNormal: Boolean(s.isDefaultNormal),
            description: s.description || undefined,
          })),
        );
      }
    } catch (err) {
      console.error('[BuildFlowContext] Failed to load wage configs:', err);
    }
  }, []);

  const refreshMaterials = useCallback(async () => {
    setMaterialsLoading(true);
    setMaterialsError(null);
    try {
      const res = await materialsApi.list({ limit: 100 });
      if (res && Array.isArray(res.materials)) {
        const mapped = res.materials.map(backendMaterialToFrontend);
        setCatalogueMaterials(mapped);
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load materials from API:', err);
      if (isDemoAuthEnabled()) {
        setCatalogueMaterials((prev) => (prev.length > 0 ? prev : INITIAL_CATALOGUE_MATERIALS));
      } else {
        setMaterialsError(err.message || 'Failed to load materials from server');
      }
    } finally {
      setMaterialsLoading(false);
    }
  }, []);

  const refreshSuppliers = useCallback(async () => {
    setSuppliersLoading(true);
    setSuppliersError(null);
    try {
      const [supRes, payRes, rateRes] = await Promise.all([
        suppliersApi.list({ limit: 100 }),
        suppliersApi.listPayments({ limit: 100 }).catch(() => ({ payments: [] })),
        suppliersApi.listRates({ limit: 200 }).catch(() => ({ rates: [] })),
      ]);
      if (supRes && Array.isArray(supRes.suppliers)) {
        setSuppliers(supRes.suppliers.map(backendSupplierToFrontend));
      }
      if (payRes && Array.isArray(payRes.payments)) {
        setSupplierPayments(payRes.payments.map(backendSupplierPaymentToFrontend));
      }
      if (rateRes && Array.isArray(rateRes.rates)) {
        setSupplierRates(rateRes.rates.map(backendSupplierRateToFrontend));
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load suppliers from API:', err);
      if (isDemoAuthEnabled()) {
        setSuppliers((prev) => (prev.length > 0 ? prev : INITIAL_SUPPLIERS));
        setSupplierPayments((prev) => (prev.length > 0 ? prev : NORMALIZED_SUPPLIER_PAYMENTS));
        setSupplierRates((prev) => (prev.length > 0 ? prev : INITIAL_SUPPLIER_RATES));
      } else {
        setSuppliersError(err.message || 'Failed to load suppliers from server');
      }
    } finally {
      setSuppliersLoading(false);
    }
  }, []);

  const refreshSupplierRates = useCallback(async () => {
    try {
      const res = await suppliersApi.listRates({ limit: 200 });
      if (res && Array.isArray(res.rates)) {
        setSupplierRates(res.rates.map(backendSupplierRateToFrontend));
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load supplier rates from API:', err);
    }
  }, []);

  const refreshOrders = useCallback(async (params?: { projectId?: string }) => {
    try {
      const res = await ordersApi.list({ limit: 100, ...params });
      if (res && Array.isArray(res.orders)) {
        setPurchaseOrders(res.orders.map(backendOrderToFrontend));
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load orders from API:', err);
      if (isDemoAuthEnabled()) {
        setPurchaseOrders((prev) => (prev.length > 0 ? prev : NORMALIZED_PURCHASE_ORDERS));
      }
    }
  }, []);

  const refreshExpenses = useCallback(async (params?: { projectId?: string }) => {
    setExpensesLoading(true);
    setExpensesError(null);
    try {
      const res = await expensesApi.list({ limit: 100, ...params });
      if (res && Array.isArray(res.expenses)) {
        setExpenses(res.expenses.map(backendExpenseToFrontend));
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load expenses from API:', err);
      if (isDemoAuthEnabled()) {
        setExpenses((prev) => (prev.length > 0 ? prev : INITIAL_EXPENSES));
      } else {
        setExpensesError(err.message || 'Failed to load expenses from server');
      }
    } finally {
      setExpensesLoading(false);
    }
  }, []);

  const refreshPayments = useCallback(async (params?: { projectId?: string }) => {
    setPaymentsLoading(true);
    setPaymentsError(null);
    try {
      const res = await paymentsApi.list({ limit: 100, ...params });
      if (res && Array.isArray(res.payments)) {
        setPayments(res.payments.map(backendPaymentToFrontend));
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load payments from API:', err);
      if (isDemoAuthEnabled()) {
        setPayments((prev) => (prev.length > 0 ? prev : INITIAL_PAYMENTS));
      } else {
        setPaymentsError(err.message || 'Failed to load payments from server');
      }
    } finally {
      setPaymentsLoading(false);
    }
  }, []);

  const refreshReports = useCallback(async (params?: { projectId?: string }) => {
    setReportsLoading(true);
    setReportsError(null);
    try {
      const res = await reportsApi.listProgress({ limit: 100, ...params });
      if (res && Array.isArray(res.reports)) {
        setProgressReports(res.reports.map(backendProgressReportToFrontend));
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load reports from API:', err);
      if (isDemoAuthEnabled()) {
        setProgressReports((prev) => (prev.length > 0 ? prev : INITIAL_PROGRESS_REPORTS));
      } else {
        setReportsError(err.message || 'Failed to load progress reports from server');
      }
    } finally {
      setReportsLoading(false);
    }
  }, []);

  const refreshDocuments = useCallback(async (params?: { projectId?: string }) => {
    setDocumentsLoading(true);
    setDocumentsError(null);
    try {
      const res = await documentsApi.list({ limit: 100, ...params });
      if (res && Array.isArray(res.documents)) {
        setDocuments(res.documents.map(backendDocumentToFrontend));
      }
    } catch (err: any) {
      console.error('[BuildFlowContext] Failed to load documents from API:', err);
      if (isDemoAuthEnabled()) {
        setDocuments((prev) => (prev.length > 0 ? prev : INITIAL_DOCUMENTS));
      } else {
        setDocumentsError(err.message || 'Failed to load documents from server');
      }
    } finally {
      setDocumentsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshProjects();
    refreshClients();
    refreshWorkers();
    refreshAttendance();
    refreshWages();
    refreshWageConfigs();
    refreshMaterials();
    refreshSuppliers();
    refreshExpenses();
    refreshPayments();
    refreshReports();
    refreshDocuments();
    refreshOrders();
  }, [
    refreshProjects,
    refreshClients,
    refreshWorkers,
    refreshAttendance,
    refreshWages,
    refreshWageConfigs,
    refreshMaterials,
    refreshSuppliers,
    refreshExpenses,
    refreshPayments,
    refreshReports,
    refreshDocuments,
    refreshOrders,
  ]);
  const [payments, setPayments] = useState<CustomerPayment[]>(() => (isDemo ? INITIAL_PAYMENTS : []));
  const [expenses, setExpenses] = useState<Expense[]>(() => (isDemo ? INITIAL_EXPENSES : []));
  const [materials] = useState<MaterialStock[]>(() => (isDemo ? INITIAL_MATERIALS : []));
  const [deliveries] = useState<MaterialDelivery[]>(() => (isDemo ? INITIAL_DELIVERIES : []));
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => (isDemo ? INITIAL_SUPPLIERS : []));
  const [milestones, setMilestones] = useState<ProjectMilestone[]>(() => (isDemo ? INITIAL_MILESTONES : []));
  const [quotations, setQuotations] = useState<ProjectQuotation[]>(() => (isDemo ? COMBINED_QUOTATIONS : []));
  const [progressReports, setProgressReports] = useState<SiteProgressReport[]>(() =>
    isDemo ? INITIAL_PROGRESS_REPORTS : [],
  );
  const [documents, setDocuments] = useState<ProjectDocument[]>(() => (isDemo ? INITIAL_DOCUMENTS : []));
  const [activities, setActivities] = useState<ActivityEvent[]>(() => (isDemo ? INITIAL_ACTIVITIES : []));

  // Stage 7 states
  const [catalogueMaterials, setCatalogueMaterials] = useState<MaterialCatalogueItem[]>(() =>
    isDemo ? INITIAL_CATALOGUE_MATERIALS : [],
  );
  const [stockMovements, setStockMovements] = useState<StockMovement[]>(() =>
    isDemo ? NORMALIZED_STOCK_MOVEMENTS : [],
  );
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>(() =>
    isDemo ? NORMALIZED_PURCHASE_ORDERS : [],
  );
  const [supplierPayments, setSupplierPayments] = useState<SupplierPayment[]>(() =>
    isDemo ? NORMALIZED_SUPPLIER_PAYMENTS : [],
  );
  const [supplierRates, setSupplierRates] = useState<SupplierMaterialRate[]>(() => (isDemo ? INITIAL_SUPPLIER_RATES : []));

  // Stage 8 & 9 Workforce, Wages, Shift Rules, Attendance & Photos states
  const [roleWageConfigs, setRoleWageConfigs] = useState<RoleWageConfig[]>(() =>
    isDemo ? INITIAL_ROLE_WAGE_CONFIGS : [],
  );
  const [shiftRules, setShiftRules] = useState<ShiftRule[]>(() =>
    isDemo ? INITIAL_SHIFT_RULES : [],
  );
  const [sitePhotos, setSitePhotos] = useState<SitePhotoEntry[]>(() => (isDemo ? INITIAL_SITE_PHOTOS : []));
  const [siteUploads, setSiteUploads] = useState<SiteUploadRecord[]>(() => (isDemo ? INITIAL_SITE_UPLOADS : []));
  const [siteIssues, setSiteIssues] = useState<SiteIssueRecord[]>(() => (isDemo ? INITIAL_SITE_ISSUES : []));
  const [clientVariations] = useState<ClientVariationItem[]>(() => (isDemo ? INITIAL_CLIENT_VARIATIONS : []));
  const [clientCredentials, setClientCredentials] = useState<ClientCredentialAccount[]>(() =>
    isDemo ? INITIAL_CLIENT_CREDENTIALS : [],
  );

  // Dynamically derive effectiveDailyRate & calculatedWage on every attendance record whenever role defaults or worker overrides change
  const attendanceRecords = useMemo<AttendanceRecord[]>(() => {
    return rawAttendanceRecords.map((rec) => {
      const worker = rawWorkers.find((w) => w.id === rec.workerId);
      if (!worker) return rec;
      const resolved = resolveEffectiveDailySalary(worker, roleWageConfigs);
      const isWorked =
        rec.status === 'Present' ||
        rec.status === 'Half Day' ||
        rec.status === 'Pending verification';
      const regularMult = isWorked ? (rec.wageMultiplier ?? rec.attendanceUnits ?? 1) : 0;
      const addUnits = isWorked ? Math.max(0, Number(rec.additionalWageUnits) || 0) : 0;
      return {
        ...rec,
        effectiveDailyRate: resolved.dailySalary,
        calculatedWage: Math.round(resolved.dailySalary * (regularMult + addUnits)),
      };
    });
  }, [rawAttendanceRecords, rawWorkers, roleWageConfigs]);

  // Derive effective dailyWage & payroll figures for every worker dynamically whenever role rates change
  const workers = useMemo<Worker[]>(() => {
    return rawWorkers.map((w) => {
      const resolved = resolveEffectiveDailySalary(w, roleWageConfigs);
      const payroll = computeWorkerPayrollSummary(
        { ...w, dailyWage: resolved.dailySalary },
        roleWageConfigs,
        attendanceRecords,
        workerAdvances,
        wagePayments,
      );
      return {
        ...w,
        dailyWage: resolved.dailySalary,
        daysWorkedThisMonth: payroll.totalUnits,
        pendingWages: payroll.netPayable,
      };
    });
  }, [rawWorkers, roleWageConfigs, attendanceRecords, workerAdvances, wagePayments]);

  const computedCatalogueStock = useMemo<ComputedCatalogueStockItem[]>(() => {
    return catalogueMaterials.map((material) => {
      const related = stockMovements.filter((m) => m.materialId === material.id);
      let currentStock = 0;
      let totalCost = 0;
      let totalPurchasedQty = 0;

      for (const mv of related) {
        if (mv.movementType === 'Purchase Receipt' || mv.movementType === 'Material Return') {
          currentStock += mv.quantity;
          if (mv.movementType === 'Purchase Receipt' && mv.unitCost) {
            totalCost += mv.quantity * mv.unitCost;
            totalPurchasedQty += mv.quantity;
          }
        } else if (
          mv.movementType === 'Material Issue to Project' ||
          mv.movementType === 'Damaged or Wasted'
        ) {
          currentStock -= mv.quantity;
        } else if (mv.movementType === 'Stock Adjustment') {
          currentStock += mv.quantity;
        }
      }

      const backendStock = (material as any).backendCurrentStock;
      const effectiveStock =
        typeof backendStock === 'number' && related.length === 0 ? backendStock : currentStock;
      const roundedStock = Math.max(0, Math.round(effectiveStock * 100) / 100);
      const averagePurchaseCost =
        totalPurchasedQty > 0
          ? Math.round(totalCost / totalPurchasedQty)
          : material.standardUnitCost;

      return {
        material,
        currentStock: roundedStock,
        averagePurchaseCost,
        isLowStock: roundedStock <= material.reorderPoint,
        isBelowMinimum: roundedStock < material.minimumStock,
      };
    });
  }, [catalogueMaterials, stockMovements]);

  const getProjectById = useCallback(
    (id: string): Project | undefined => projects.find((p) => p.id === id),
    [projects],
  );

  const getProjectFinancials = useCallback(
    (projectId: string) => {
      const proj = projects.find((p) => p.id === projectId);
      const contractValue = proj?.contractValue ?? 0;
      const projPayments = payments.filter((p) => p.projectId === projectId);
      const amountReceived = projPayments
        .filter((p) => p.status === 'Received')
        .reduce((s, p) => s + p.amount, 0);
      const overdueAmount = projPayments
        .filter((p) => p.status === 'Overdue')
        .reduce((s, p) => s + p.amount, 0);
      const outstandingCustomerBalance = Math.max(0, contractValue - amountReceived);

      const projExpenses = expenses.filter((e) => e.projectId === projectId);
      const recordedExpenses = projExpenses.reduce((s, e) => s + e.amount, 0);
      const pendingSupplierBills = projExpenses.reduce(
        (s, e) => s + Math.max(0, e.amount - e.paidAmount),
        0,
      );

      const progressRatio = Math.max(0.05, (proj?.progressPercent ?? 0) / 100);
      const estTotalCost =
        recordedExpenses > 0
          ? Math.round(recordedExpenses / progressRatio)
          : Math.round(contractValue * 0.82);
      const estimatedRemainingCost = Math.max(0, estTotalCost - recordedExpenses);
      const projectedMargin = contractValue - (recordedExpenses + estimatedRemainingCost);

      return {
        contractValue,
        amountReceived,
        outstandingCustomerBalance,
        overdueAmount,
        recordedExpenses,
        pendingSupplierBills,
        estimatedRemainingCost,
        projectedMargin,
      };
    },
    [projects, payments, expenses],
  );

  const createProject = useCallback(
    async (values: ProjectFormValues): Promise<Project> => {
      const today = '2026-11-25';
      let clientId = '';

      // Check if client exists in local state
      const existingCustomer = customers.find(
        (c) => c.name.toLowerCase() === values.customerName.trim().toLowerCase(),
      );

      if (existingCustomer) {
        clientId = existingCustomer.id;
      }

      // If clientId not found, attempt backend client creation first
      if (!clientId) {
        try {
          const clientRes = await clientsApi.create({
            name: values.customerName.trim(),
            phone: values.customerPhone.trim(),
            address: values.siteAddress.trim(),
          });
          if (clientRes?.client?.id) {
            clientId = clientRes.client.id;
            const newCustomer = backendClientToCustomer(clientRes.client);
            setCustomers((prev) => [...prev, newCustomer]);
          }
        } catch (clientErr) {
          console.warn('[BuildFlowContext] clientsApi.create failed, checking fallback:', clientErr);
          if (!isDemoAuthEnabled()) {
            throw clientErr;
          }
          // In demo mode fallback
          clientId = `cust-${Date.now()}`;
          setCustomers((prev) => [
            ...prev,
            {
              id: clientId,
              name: values.customerName.trim(),
              phone: values.customerPhone.trim(),
              email: '',
              address: values.siteAddress.trim(),
            },
          ]);
        }
      }

      // Now create project on backend
      try {
        const backendPayload = frontendProjectToBackendPayload(values, clientId);
        const projectRes = await projectsApi.create(backendPayload);
        if (projectRes?.project) {
          const newProject = backendProjectToFrontend(projectRes.project);
          newProject.customerName = values.customerName.trim();
          newProject.customerPhone = values.customerPhone.trim();
          newProject.siteAddress = values.siteAddress.trim();
          newProject.city = values.city.trim() || 'Bengaluru';
          newProject.projectType = values.projectType;
          newProject.builtUpAreaSqFt = values.builtUpAreaSqFt;
          newProject.floors = values.floors;
          newProject.contractValue = values.contractValue;
          newProject.pricingMethod = values.pricingMethod;
          newProject.siteManager = values.siteManager;

          setProjects((prev) => [newProject, ...prev]);

          setMilestones((prev) => [
            ...prev,
            {
              id: `ms-${Date.now()}-1`,
              projectId: newProject.id,
              title: 'Site Clearing, Layout & Excavation',
              stageOrder: 1,
              plannedDate: values.startDate,
              weightPercent: 15,
              status: values.status === 'Planning' ? 'Upcoming' : 'In Progress',
            },
            {
              id: `ms-${Date.now()}-2`,
              projectId: newProject.id,
              title: 'Footing, Columns & Plinth Beam',
              stageOrder: 2,
              plannedDate: values.estimatedCompletionDate,
              weightPercent: 25,
              status: 'Upcoming',
            },
          ]);

          setPayments((prev) => [
            ...prev,
            {
              id: `pay-${Date.now()}-1`,
              projectId: newProject.id,
              customerName: values.customerName.trim(),
              invoiceNumber: `INV-2026-${155 + prev.length}`,
              stage: 'Booking & Mobilisation Advance (15%)',
              amount: Math.round(values.contractValue * 0.15),
              dueDate: values.startDate,
              status: 'Pending',
            },
          ]);

          setActivities((prev) => [
            {
              id: `act-${Date.now()}`,
              projectId: newProject.id,
              type: 'project_updated',
              title: `New project created — ${newProject.name}`,
              description: `${newProject.projectType} (${newProject.builtUpAreaSqFt.toLocaleString('en-IN')} sq.ft) assigned to ${newProject.siteManager}.`,
              date: today,
              amount: newProject.contractValue,
              actor: 'Vikram Menon',
            },
            ...prev,
          ]);

          return newProject;
        }
      } catch (projErr) {
        console.warn('[BuildFlowContext] projectsApi.create failed:', projErr);
        if (!isDemoAuthEnabled()) {
          throw projErr;
        }
      }

      // Demo auth mode fallback
      const nextNum = projects.length + 1;
      const newProjectId = `proj-${Date.now()}`;
      const fallbackProject: Project = {
        ...values,
        id: newProjectId,
        code: `BF-2026-${String(nextNum).padStart(2, '0')}`,
        customerId: clientId,
        progressPercent:
          values.status === 'Completed' ? 100 : values.status === 'Planning' ? 5 : 15,
        createdAt: today,
        updatedAt: today,
      };

      setProjects((prev) => [fallbackProject, ...prev]);

      setMilestones((prev) => [
        ...prev,
        {
          id: `ms-${Date.now()}-1`,
          projectId: newProjectId,
          title: 'Site Clearing, Layout & Excavation',
          stageOrder: 1,
          plannedDate: values.startDate,
          weightPercent: 15,
          status: values.status === 'Planning' ? 'Upcoming' : 'In Progress',
        },
        {
          id: `ms-${Date.now()}-2`,
          projectId: newProjectId,
          title: 'Footing, Columns & Plinth Beam',
          stageOrder: 2,
          plannedDate: values.estimatedCompletionDate,
          weightPercent: 25,
          status: 'Upcoming',
        },
      ]);

      setPayments((prev) => [
        ...prev,
        {
          id: `pay-${Date.now()}-1`,
          projectId: newProjectId,
          customerName: values.customerName.trim(),
          invoiceNumber: `INV-2026-${155 + prev.length}`,
          stage: 'Booking & Mobilisation Advance (15%)',
          amount: Math.round(values.contractValue * 0.15),
          dueDate: values.startDate,
          status: 'Pending',
        },
      ]);

      setActivities((prev) => [
        {
          id: `act-${Date.now()}`,
          projectId: newProjectId,
          type: 'project_updated',
          title: `New project created — ${fallbackProject.name}`,
          description: `${fallbackProject.projectType} (${fallbackProject.builtUpAreaSqFt.toLocaleString('en-IN')} sq.ft) assigned to ${fallbackProject.siteManager}.`,
          date: today,
          amount: fallbackProject.contractValue,
          actor: 'Vikram Menon',
        },
        ...prev,
      ]);

      return fallbackProject;
    },
    [customers, projects.length],
  );

  const updateProject = useCallback(
    async (
      id: string,
      values: ProjectFormValues & { progressPercent?: number },
    ): Promise<Project | undefined> => {
      const today = '2026-11-25';
      const currentProject = projects.find((p) => p.id === id);

      if (currentProject) {
        try {
          const payload = frontendProjectToBackendPayload(values, currentProject.customerId);
          await projectsApi.update(id, payload);
        } catch (err) {
          console.warn('[BuildFlowContext] projectsApi.update failed:', err);
          if (!isDemoAuthEnabled()) {
            throw err;
          }
        }
      }

      let updatedProject: Project | undefined;

      setProjects((prev) =>
        prev.map((project) => {
          if (project.id !== id) return project;
          updatedProject = {
            ...project,
            ...values,
            progressPercent:
              values.progressPercent !== undefined
                ? values.progressPercent
                : values.status === 'Completed'
                ? 100
                : project.progressPercent,
            updatedAt: today,
          };
          return updatedProject;
        }),
      );

      if (updatedProject) {
        setActivities((prev) => [
          {
            id: `act-${Date.now()}`,
            projectId: id,
            type: 'project_updated',
            title: `Project updated — ${values.name}`,
            description: `Contract terms and site details updated (Status: ${values.status}).`,
            date: today,
            actor: 'Vikram Menon',
          },
          ...prev,
        ]);
      }

      return updatedProject;
    },
    [projects],
  );

  const assignProjectRoles = useCallback(
    (
      projectId: string,
      supervisorName: string,
      clientCredentialId?: string,
    ): ClientCredentialAccount | undefined => {
      const today = '2026-11-25';
      if (supervisorName.trim()) {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId
              ? { ...p, siteManager: supervisorName.trim(), updatedAt: today }
              : p,
          ),
        );
      }

      let updatedCred: ClientCredentialAccount | undefined;
      if (clientCredentialId) {
        setClientCredentials((prev) =>
          prev.map((cred) => {
            if (cred.id !== clientCredentialId) return cred;
            const nextProjects = Array.from(
              new Set([...cred.assignedProjectIds, projectId]),
            );
            updatedCred = { ...cred, assignedProjectIds: nextProjects };
            return updatedCred;
          }),
        );
      }
      return updatedCred;
    },
    [],
  );

  const markPaymentReceived = useCallback(async (paymentId: string): Promise<void> => {
    const today = '2026-11-25';
    try {
      await paymentsApi.update(paymentId, { status: 'received', date: today });
    } catch (err) {
      console.warn('[BuildFlowContext] paymentsApi.update failed:', err);
      if (!isDemoAuthEnabled()) {
        throw err;
      }
    }
    setPayments((prev) =>
      prev.map((p) => {
        if (p.id !== paymentId) return p;
        const next: CustomerPayment = {
          ...p,
          status: 'Received',
          paidDate: today,
          mode: p.mode ?? 'NEFT / RTGS',
          referenceNo:
            p.referenceNo ?? `NEFT20261125${Math.floor(1000 + Math.random() * 9000)}`,
        };
        setActivities((acts) => [
          {
            id: `act-${Date.now()}`,
            projectId: p.projectId,
            type: 'payment_received',
            title: `Customer payment received — ${p.invoiceNumber}`,
            description: `${p.stage} marked as received from ${p.customerName}.`,
            date: today,
            amount: p.amount,
            actor: 'Accounts Desk',
          },
          ...acts,
        ]);
        return next;
      }),
    );
  }, []);

  const recordCustomerPayment = useCallback(
    async (payload: {
      projectId: string;
      existingPaymentId?: string;
      stage: string;
      amount: number;
      date: string;
      mode: PaymentMode;
      referenceNo: string;
      notes?: string;
    }): Promise<CustomerPayment> => {
      const proj = projects.find((p) => p.id === payload.projectId);
      const receiptNo = `RCPT-2026-${Math.floor(100 + Math.random() * 899)}`;
      const clientId = proj?.customerId || customers[0]?.id || 'cli-1';

      if (payload.existingPaymentId) {
        try {
          await paymentsApi.update(payload.existingPaymentId, {
            amount: String(payload.amount),
            date: payload.date,
            paymentMethod: PAYMENT_MODE_TO_BACKEND[payload.mode] || 'bank_transfer',
            referenceNumber: payload.referenceNo,
            notes: payload.notes || payload.stage,
            status: 'received',
          });
        } catch (err) {
          console.warn('[BuildFlowContext] paymentsApi.update failed:', err);
          if (!isDemoAuthEnabled()) {
            throw err;
          }
        }
        let updated: CustomerPayment | undefined;
        setPayments((prev) =>
          prev.map((p) => {
            if (p.id !== payload.existingPaymentId) return p;
            updated = {
              ...p,
              status: 'Received',
              paidDate: payload.date,
              mode: payload.mode,
              referenceNo: payload.referenceNo,
              receiptNumber: receiptNo,
              notes: payload.notes,
              amount: payload.amount,
            };
            return updated;
          }),
        );
        return (
          updated ?? {
            id: payload.existingPaymentId,
            projectId: payload.projectId,
            customerName: proj?.customerName ?? 'Customer',
            invoiceNumber: `INV-2026-${Math.floor(200 + Math.random() * 700)}`,
            receiptNumber: receiptNo,
            stage: payload.stage,
            amount: payload.amount,
            dueDate: payload.date,
            paidDate: payload.date,
            mode: payload.mode,
            referenceNo: payload.referenceNo,
            notes: payload.notes,
            status: 'Received',
          }
        );
      }

      let createdId = `pay-${Date.now()}`;
      try {
        const res = await paymentsApi.create({
          projectId: payload.projectId,
          clientId,
          amount: String(payload.amount),
          date: payload.date,
          paymentMethod: PAYMENT_MODE_TO_BACKEND[payload.mode] || 'bank_transfer',
          referenceNumber: payload.referenceNo,
          notes: payload.notes || payload.stage,
          status: 'received',
        });
        if (res?.payment?.id) {
          createdId = res.payment.id;
        }
      } catch (err) {
        console.warn('[BuildFlowContext] paymentsApi.create failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }

      const created: CustomerPayment = {
        id: createdId,
        projectId: payload.projectId,
        customerName: proj?.customerName ?? 'Customer',
        invoiceNumber: `INV-2026-${160 + payments.length}`,
        receiptNumber: receiptNo,
        stage: payload.stage,
        amount: payload.amount,
        dueDate: payload.date,
        paidDate: payload.date,
        mode: payload.mode,
        referenceNo: payload.referenceNo,
        notes: payload.notes,
        status: 'Received',
      };
      setPayments((prev) => [created, ...prev]);
      setActivities((prev) => [
        {
          id: `act-${Date.now()}`,
          projectId: payload.projectId,
          type: 'payment_received',
          title: `Payment recorded — ${created.invoiceNumber}`,
          description: `${payload.stage} received via ${payload.mode}.`,
          date: payload.date,
          amount: payload.amount,
          actor: 'Accounts Desk',
        },
        ...prev,
      ]);
      return created;
    },
    [projects, customers, payments.length],
  );

  const recordExpense = useCallback(
    async (payload: {
      projectId: string;
      date: string;
      category: Expense['category'];
      description: string;
      vendorName: string;
      supplierId?: string;
      amount: number;
      paidAmount: number;
      paymentMode: PaymentMode;
      paymentStatus?: Expense['paymentStatus'];
      billNumber: string;
      approvalStatus?: ExpenseApprovalStatus;
      receiptAttachmentName?: string;
    }): Promise<Expense> => {
      let createdId = `exp-${Date.now()}`;
      try {
        const res = await expensesApi.create({
          projectId: payload.projectId,
          category: payload.category,
          description: payload.description,
          amount: String(payload.amount),
          date: payload.date,
          paymentMethod: PAYMENT_MODE_TO_BACKEND[payload.paymentMode] || 'bank_transfer',
          vendorName: payload.vendorName,
          billNumber: payload.billNumber,
        });
        if (res?.expense?.id) {
          createdId = res.expense.id;
        }
      } catch (err) {
        console.warn('[BuildFlowContext] expensesApi.create failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }

      const paymentStatus: Expense['paymentStatus'] =
        payload.paymentStatus ??
        (payload.paidAmount >= payload.amount
          ? 'Paid'
          : payload.paidAmount > 0
          ? 'Partial'
          : 'Pending');

      const created: Expense = {
        id: createdId,
        ...payload,
        paymentStatus,
        approvalStatus: payload.approvalStatus ?? 'Pending Approval',
      };
      setExpenses((prev) => [created, ...prev]);
      setActivities((prev) => [
        {
          id: `act-${Date.now()}`,
          projectId: payload.projectId,
          type: 'expense_recorded',
          title: `Expense recorded — ${payload.vendorName}`,
          description: payload.description,
          date: payload.date,
          amount: payload.amount,
          actor: 'Site Operations',
        },
        ...prev,
      ]);
      return created;
    },
    [],
  );

  const updateExpenseApproval = useCallback(
    (expenseId: string, status: ExpenseApprovalStatus) => {
      setExpenses((prev) =>
        prev.map((e) => (e.id === expenseId ? { ...e, approvalStatus: status } : e)),
      );
    },
    [],
  );

  const toggleMilestoneStatus = useCallback((milestoneId: string) => {
    const today = '2026-11-25';
    setMilestones((prev) =>
      prev.map((m) => {
        if (m.id !== milestoneId) return m;
        if (m.status === 'Completed') {
          return {
            ...m,
            status: 'In Progress',
            actualDate: undefined,
            actualProgressPercent: 60,
          };
        }
        return {
          ...m,
          status: 'Completed',
          actualDate: today,
          actualProgressPercent: 100,
        };
      }),
    );
  }, []);

  const updateMilestoneProgress = useCallback(
    (
      milestoneId: string,
      actualProgressPercent: number,
      status: MilestoneStatus,
      notes?: string,
    ) => {
      const today = '2026-11-25';
      setMilestones((prev) =>
        prev.map((m) =>
          m.id === milestoneId
            ? {
                ...m,
                actualProgressPercent,
                status,
                actualDate: status === 'Completed' ? today : m.actualDate,
                notes: notes ?? m.notes,
              }
            : m,
        ),
      );
    },
    [],
  );

  const addProgressReport = useCallback(
    async (report: Omit<SiteProgressReport, 'id'>): Promise<void> => {
      let id = `prg-${Date.now()}`;
      try {
        const res = await reportsApi.createProgress({
          projectId: report.projectId,
          weekStart: report.weekStartDate || report.reportDate,
          weekEnd: report.weekEndDate || report.reportDate,
          progressPercent: report.progressPercent ?? report.completionDeltaPercent ?? 0,
          workDone: report.workCompleted || report.summary,
          issuesFound: report.problemsOrDelays,
          nextWeekPlan: report.workPlanned || report.nextDayPlan,
        });
        if (res?.report?.id) {
          id = res.report.id;
        }
      } catch (err) {
        console.warn('[BuildFlowContext] reportsApi.createProgress failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }

      setProgressReports((prev) => [{ ...report, id }, ...prev]);

      setProjects((prev) =>
        prev.map((proj) => {
          if (proj.id !== report.projectId) return proj;
          const nextPct = Math.min(100, proj.progressPercent + report.completionDeltaPercent);
          return { ...proj, progressPercent: nextPct, updatedAt: report.reportDate };
        }),
      );

      const projName = projects.find((p) => p.id === report.projectId)?.name ?? 'Project';
      setActivities((prev) => [
        {
          id: `act-${Date.now()}`,
          projectId: report.projectId,
          type: 'progress_report',
          title: `Progress report submitted — ${projName}`,
          description: report.summary,
          date: report.reportDate,
          actor: report.submittedBy,
        },
        ...prev,
      ]);
    },
    [projects],
  );

  const createQuotation = useCallback(
    (payload: Omit<ProjectQuotation, 'id' | 'quotationNumber'>): ProjectQuotation => {
      const created: ProjectQuotation = {
        ...payload,
        id: `quo-${Date.now()}`,
        quotationNumber: `QTN-BF-2026-${String(quotations.length + 40).padStart(3, '0')}`,
      };
      setQuotations((prev) => [created, ...prev]);
      return created;
    },
    [quotations.length],
  );

  const updateQuotation = useCallback(
    (id: string, patch: Partial<ProjectQuotation>, revisionSummary?: string) => {
      setQuotations((prev) =>
        prev.map((q) => {
          if (q.id !== id) return q;
          const nextTotal = patch.totalAmount ?? q.totalAmount;
          const history = revisionSummary
            ? [
                ...(q.versionHistory ?? []),
                {
                  version: patch.version ?? q.version,
                  date: '2026-11-25',
                  author: 'Vikram Menon',
                  summary: revisionSummary,
                  totalAmount: nextTotal,
                },
              ]
            : q.versionHistory;
          return { ...q, ...patch, versionHistory: history };
        }),
      );
    },
    [],
  );

  const convertQuotationToProject = useCallback(
    async (quotationId: string): Promise<Project | undefined> => {
      const q = quotations.find((item) => item.id === quotationId);
      if (!q) return undefined;
      const created = await createProject({
        name: q.title ?? `${q.customerName ?? 'New'} Residence`,
        customerName: q.customerName ?? 'Homeowner',
        customerPhone: q.customerPhone ?? '+91 98450 00000',
        siteAddress: q.siteAddress ?? 'Bengaluru',
        city: 'Bengaluru',
        projectType: q.projectType ?? 'Independent House',
        builtUpAreaSqFt: q.builtUpAreaSqFt ?? 2400,
        floors: q.floors ?? 2,
        contractValue: q.totalAmount,
        pricingMethod: 'Per Sq.Ft Turnkey',
        startDate: '2026-12-01',
        estimatedCompletionDate: '2027-10-31',
        status: 'Planning',
        siteManager: 'Prakash Gowda',
        notes: q.notes ?? `Converted from ${q.quotationNumber}.`,
      });
      setQuotations((prev) =>
        prev.map((item) =>
          item.id === quotationId
            ? { ...item, status: 'Converted', convertedProjectId: created.id, projectId: created.id }
            : item,
        ),
      );
      return created;
    },
    [quotations, createProject],
  );

  const addCatalogueMaterial = useCallback(
    async (payload: Omit<MaterialCatalogueItem, 'id' | 'code'>): Promise<void> => {
      let createdItem: MaterialCatalogueItem = {
        ...payload,
        id: `cat-${Date.now()}`,
        code: `MAT-${String(catalogueMaterials.length + 11).padStart(3, '0')}`,
      };
      try {
        const res = await materialsApi.create({
          name: payload.name,
          unit: payload.unit,
          category: payload.category,
          minimumStock: String(payload.minimumStock),
          currentStock: '0',
          unitCost: String(payload.standardUnitCost),
        });
        if (res?.material) {
          createdItem = backendMaterialToFrontend(res.material);
        }
      } catch (err) {
        console.warn('[BuildFlowContext] materialsApi.create failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }
      setCatalogueMaterials((prev) => [...prev, createdItem]);
    },
    [catalogueMaterials.length],
  );

  const recordStockMovement = useCallback(
    async (payload: Omit<StockMovement, 'id'>): Promise<void> => {
      const txnTypeMap: Record<
        StockMovement['movementType'],
        'purchase' | 'consumption' | 'return' | 'adjustment'
      > = {
        'Purchase Receipt': 'purchase',
        'Material Issue to Project': 'consumption',
        'Material Return': 'return',
        'Stock Adjustment': 'adjustment',
        'Transfer Between Projects': 'adjustment',
        'Damaged or Wasted': 'adjustment',
      };
      let createdId = `sm-${Date.now()}`;
      try {
        const res = await materialsApi.recordTransaction({
          materialId: payload.materialId,
          projectId: payload.projectId,
          type: txnTypeMap[payload.movementType] || 'adjustment',
          quantity: String(payload.quantity),
          unitCost: payload.unitCost != null ? String(payload.unitCost) : undefined,
          totalCost:
            payload.unitCost != null
              ? String(Math.round(payload.quantity * payload.unitCost))
              : undefined,
          date: payload.date,
          notes: payload.notes,
        });
        if (res?.transaction?.id) {
          createdId = res.transaction.id;
        }
        await refreshMaterials();
      } catch (err) {
        console.warn('[BuildFlowContext] materialsApi.recordTransaction failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }
      setStockMovements((prev) => [{ ...payload, id: createdId }, ...prev]);
    },
    [refreshMaterials],
  );

  const createPurchaseOrder = useCallback(
    async (payload: {
      orderNumber?: string;
      supplierId: string;
      projectId: string;
      orderDate?: string;
      expectedDeliveryDate?: string;
      actualDeliveryDate?: string;
      status?: string;
      items: Array<{
        materialId?: string;
        materialName: string;
        category?: string;
        unit: string;
        orderedQuantity: number;
        unitPrice: number;
        rate?: number;
      }>;
      supplierBillAttachment?: string;
      attachmentUrl?: string;
      notes?: string;
    }) => {
      const sup = suppliers.find((s) => s.id === payload.supplierId);
      const proj = projects.find((p) => p.id === payload.projectId);
      const totalAmount = payload.items.reduce(
        (sum, i) => sum + Math.round(i.orderedQuantity * (i.rate ?? i.unitPrice)),
        0,
      );

      if (!isDemoAuthEnabled()) {
        try {
          const res = await ordersApi.create({
            orderNumber: payload.orderNumber,
            supplierId: payload.supplierId,
            projectId: payload.projectId,
            orderDate: payload.orderDate || new Date().toISOString().slice(0, 10),
            expectedDeliveryDate: payload.expectedDeliveryDate || payload.orderDate || new Date().toISOString().slice(0, 10),
            actualDeliveryDate: payload.actualDeliveryDate,
            status: payload.status?.toLowerCase().replace(/\s+/g, '_') || 'ordered',
            notes: payload.notes,
            attachmentUrl: payload.attachmentUrl || payload.supplierBillAttachment,
            items: payload.items.map((it) => ({
              materialId: it.materialId,
              materialName: it.materialName,
              category: it.category,
              unit: it.unit,
              quantity: it.orderedQuantity,
              rate: it.rate ?? it.unitPrice,
            })),
          });

          if (res?.order) {
            const created = backendOrderToFrontend(res.order);
            setPurchaseOrders((prev) => [created, ...prev]);
            return created;
          }
        } catch (err) {
          console.error('[BuildFlowContext] ordersApi.create failed:', err);
          if (!isDemoAuthEnabled()) {
            throw err;
          }
        }
      }

      const po: PurchaseOrder = {
        id: `po-${Date.now()}`,
        poNumber: payload.orderNumber || `PO-2026-${String(purchaseOrders.length + 87).padStart(3, '0')}`,
        orderNumber: payload.orderNumber,
        supplierId: payload.supplierId,
        supplierName: sup?.name ?? 'Supplier',
        projectId: payload.projectId,
        projectName: proj?.name,
        orderDate: payload.orderDate || new Date().toISOString().slice(0, 10),
        expectedDeliveryDate: payload.expectedDeliveryDate || payload.orderDate || new Date().toISOString().slice(0, 10),
        actualDeliveryDate: payload.actualDeliveryDate,
        status: (payload.status as any) || 'Ordered',
        items: payload.items.map((item, idx) => ({
          id: `poi-${Date.now()}-${idx}`,
          materialId: item.materialId || `mat-${idx}`,
          materialName: item.materialName,
          category: item.category,
          unit: item.unit,
          orderedQuantity: item.orderedQuantity,
          quantity: item.orderedQuantity,
          receivedQuantity: 0,
          quantityReceived: 0,
          remainingQuantity: item.orderedQuantity,
          unitPrice: item.rate ?? item.unitPrice,
          rate: item.rate ?? item.unitPrice,
          lineTotal: Math.round(item.orderedQuantity * (item.rate ?? item.unitPrice) * 100) / 100,
        })),
        totalAmount,
        supplierBillAttachment: payload.attachmentUrl || payload.supplierBillAttachment,
        attachmentUrl: payload.attachmentUrl || payload.supplierBillAttachment,
        notes: payload.notes,
      };
      setPurchaseOrders((prev) => [po, ...prev]);
      return po;
    },
    [suppliers, projects, purchaseOrders.length],
  );

  const recordPurchaseOrderDelivery = useCallback(
    async (
      poId: string,
      receivedByItemId: Record<string, number>,
      deliveryDate: string,
      notes?: string,
    ) => {
      const targetPo = purchaseOrders.find((p) => p.id === poId);
      if (!targetPo) return;

      if (!isDemoAuthEnabled()) {
        try {
          const deliveryUpdates = Object.entries(receivedByItemId)
            .filter(([_, qty]) => Number(qty) > 0)
            .map(([itemId, qty]) => ({
              itemId,
              receivedQuantity: Number(qty),
              isDelta: true,
            }));

          if (deliveryUpdates.length > 0) {
            const res = await ordersApi.recordDelivery(poId, {
              actualDeliveryDate: deliveryDate,
              notes,
              items: deliveryUpdates,
            });
            if (res?.order) {
              const updated = backendOrderToFrontend(res.order);
              setPurchaseOrders((prev) => prev.map((p) => (p.id === poId ? updated : p)));
              return;
            }
          }
        } catch (err) {
          console.error('[BuildFlowContext] ordersApi.recordDelivery failed:', err);
          if (!isDemoAuthEnabled()) {
            throw err;
          }
        }
      }

      const updatedItems = targetPo.items.map((item) => {
        const added = Math.max(0, Number(receivedByItemId[item.id]) || 0);
        const newReceived = Math.min(item.orderedQuantity, item.receivedQuantity + added);
        return {
          ...item,
          receivedQuantity: newReceived,
          quantityReceived: newReceived,
          remainingQuantity: Math.max(0, item.orderedQuantity - newReceived),
        };
      });

      const allDelivered = updatedItems.every((i) => i.receivedQuantity >= i.orderedQuantity);
      const anyDelivered = updatedItems.some((i) => i.receivedQuantity > 0);
      const nextStatus: PurchaseOrder['status'] = allDelivered
        ? 'Delivered'
        : anyDelivered
        ? 'Partially Delivered'
        : targetPo.status;

      setPurchaseOrders((prev) =>
        prev.map((po) =>
          po.id === poId ? { ...po, items: updatedItems, status: nextStatus, actualDeliveryDate: deliveryDate } : po,
        ),
      );

      // Record Purchase Receipt stock movements for received quantities
      const newMovements: StockMovement[] = [];
      for (const item of targetPo.items) {
        const added = Math.max(0, Number(receivedByItemId[item.id]) || 0);
        if (added > 0) {
          newMovements.push({
            id: `sm-${Date.now()}-${item.id}`,
            materialId: item.materialId || item.id,
            movementType: 'Purchase Receipt',
            quantity: added,
            unit: item.unit,
            unitCost: item.unitPrice,
            date: deliveryDate,
            projectId: targetPo.projectId,
            purchaseOrderId: poId,
            notes: notes || `Received against ${targetPo.poNumber}`,
            recordedBy: 'Site Store',
          });
        }
      }
      if (newMovements.length > 0) {
        setStockMovements((prev) => [...newMovements, ...prev]);
      }
    },
    [purchaseOrders],
  );

  const recordSupplierRate = useCallback(
    async (payload: {
      supplierId: string;
      materialId?: string;
      materialName: string;
      category?: string;
      rate: number;
      unit: string;
      rateDate?: string;
      projectId?: string;
      location?: string;
      notes?: string;
      attachmentUrl?: string;
    }) => {
      if (!isDemoAuthEnabled()) {
        try {
          const res = await suppliersApi.createRate(payload);
          if (res?.rate) {
            setSupplierRates((prev) => [backendSupplierRateToFrontend(res.rate), ...prev]);
            return;
          }
        } catch (err) {
          console.error('[BuildFlowContext] suppliersApi.createRate failed:', err);
          if (!isDemoAuthEnabled()) {
            throw err;
          }
        }
      }

      const sup = suppliers.find((s) => s.id === payload.supplierId);
      const proj = projects.find((p) => p.id === payload.projectId);
      const newRate: SupplierMaterialRate = {
        id: `sr-${Date.now()}`,
        supplierId: payload.supplierId,
        supplierName: sup?.name,
        materialId: payload.materialId,
        materialName: payload.materialName,
        category: payload.category,
        unitPrice: payload.rate,
        rate: payload.rate,
        unit: payload.unit,
        leadTimeDays: 3,
        lastQuotedDate: payload.rateDate || new Date().toISOString().slice(0, 10),
        rateDate: payload.rateDate || new Date().toISOString().slice(0, 10),
        projectId: payload.projectId,
        projectName: proj?.name,
        location: payload.location,
        notes: payload.notes,
        attachmentUrl: payload.attachmentUrl,
      };
      setSupplierRates((prev) => [newRate, ...prev]);
    },
    [suppliers, projects],
  );

  const recordSupplierPayment = useCallback(
    async (payload: Omit<SupplierPayment, 'id'>): Promise<void> => {
      let createdId = `sp-${Date.now()}`;
      try {
        const res = await suppliersApi.recordPayment({
          supplierId: payload.supplierId,
          amount: String(payload.amount),
          date: payload.date,
          paymentMethod: PAYMENT_MODE_TO_BACKEND[payload.mode] || 'bank_transfer',
          referenceNumber: payload.referenceNo,
          invoiceNumber: payload.billNumber,
          notes: payload.notes,
        });
        if (res?.payment?.id) {
          createdId = res.payment.id;
        }
      } catch (err) {
        console.warn('[BuildFlowContext] suppliersApi.recordPayment failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }
      setSupplierPayments((prev) => [{ ...payload, id: createdId }, ...prev]);
      setSuppliers((prev) =>
        prev.map((s) =>
          s.id === payload.supplierId
            ? { ...s, outstandingBalance: Math.max(0, s.outstandingBalance - payload.amount) }
            : s,
        ),
      );
    },
    [],
  );

  const createSupplier = useCallback(
    async (payload: {
      name: string;
      contactPerson?: string;
      phone?: string;
      email?: string;
      address?: string;
      category?: string;
      gstNumber?: string;
      notes?: string;
    }): Promise<Supplier> => {
      try {
        const res = await suppliersApi.create(payload);
        if (res?.supplier) {
          const created = backendSupplierToFrontend(res.supplier);
          setSuppliers((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
          return created;
        }
      } catch (err) {
        console.warn('[BuildFlowContext] suppliersApi.create failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }

      const fallback: Supplier = {
        id: `sup-${Date.now()}`,
        name: payload.name.trim(),
        category: (payload.category || 'Cement') as MaterialCategory,
        contactPerson: payload.contactPerson || 'Vendor Rep',
        phone: payload.phone || '+91 98450 00000',
        email: payload.email,
        city: payload.address ? payload.address.split(',').pop()?.trim() || 'Bengaluru' : 'Bengaluru',
        address: payload.address || 'Central Industrial Area',
        gstNumber: payload.gstNumber || '',
        outstandingBalance: 0,
        totalSupplied: 0,
      };
      setSuppliers((prev) => [fallback, ...prev]);
      return fallback;
    },
    [],
  );

  const updateSupplier = useCallback(
    async (
      id: string,
      patch: Partial<{
        name: string;
        contactPerson?: string;
        phone?: string;
        email?: string;
        address?: string;
        category?: string;
        gstNumber?: string;
        notes?: string;
      }>,
    ): Promise<void> => {
      try {
        await suppliersApi.update(id, patch);
      } catch (err) {
        console.warn('[BuildFlowContext] suppliersApi.update failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }

      setSuppliers((prev) =>
        prev.map((s) => (s.id === id ? {
          ...s,
          ...patch,
          category: (patch.category as MaterialCategory) || s.category,
        } : s)),
      );
    },
    [],
  );

  /* ---------- Stage 9 Workforce, Role Wages, Shift Rules & Daily Attendance ---------- */

  const createWorker = useCallback(
    async (payload: WorkerCreatePayload): Promise<Worker> => {
      let createdWorker: Worker;
      try {
        const backendPayload = frontendWorkerToBackendPayload(payload);
        const res = await workersApi.create(backendPayload);
        createdWorker = backendWorkerToFrontend(res.worker);
        setRawWorkers((prev) => [createdWorker, ...prev.filter((w) => w.id !== createdWorker.id)]);
        return createdWorker;
      } catch (err) {
        console.warn('[BuildFlowContext] workersApi.create failed, falling back to local state:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
        const nextCode = `WRK-${String(rawWorkers.length + 1).padStart(3, '0')}`;
        const overrideVal =
          typeof payload.individualDailySalary === 'number' && payload.individualDailySalary > 0
            ? Math.round(payload.individualDailySalary)
            : null;
        const roleCfg = roleWageConfigs.find((r) => r.role === payload.role);
        const effectiveWage =
          overrideVal ?? roleCfg?.defaultDailySalary ?? Math.round(payload.dailyWage || 0);

        createdWorker = {
          id: `wrk-${Date.now()}`,
          workerCode: nextCode,
          name: payload.name.trim(),
          phone: payload.phone.trim(),
          role: payload.role,
          dailyWage: effectiveWage,
          individualDailySalary: overrideVal,
          joinedDate: payload.joinedDate,
          assignedProjectId: payload.assignedProjectId,
          assignedProjectIds: payload.assignedProjectIds ?? [payload.assignedProjectId],
          active: payload.active ?? true,
          loginUsername:
            payload.loginUsername?.trim() ||
            `${payload.name.trim().toLowerCase().split(/\s+/)[0]}.wrk`,
          accountStatus: payload.accountStatus ?? 'Invited',
          notes: payload.notes?.trim() ?? '',
          attendanceToday: 'Present',
          daysWorkedThisMonth: 0,
          pendingWages: 0,
        };
        setRawWorkers((prev) => [createdWorker, ...prev]);
        return createdWorker;
      }
    },
    [rawWorkers.length, roleWageConfigs],
  );

  const updateWorker = useCallback(
    async (id: string, patch: Partial<WorkerCreatePayload>): Promise<void> => {
      try {
        const backendPayload: any = {};
        if (patch.name) backendPayload.name = patch.name.trim();
        if (patch.role) backendPayload.role = patch.role;
        if (patch.phone) backendPayload.phone = patch.phone.trim();
        if (patch.individualDailySalary != null) {
          backendPayload.dailyWage = String(patch.individualDailySalary);
        } else if (patch.dailyWage != null) {
          backendPayload.dailyWage = String(patch.dailyWage);
        }
        if (patch.aadhaarLast4 !== undefined) backendPayload.aadhaarLast4 = patch.aadhaarLast4;
        if (patch.alternativeWorkerId !== undefined) {
          backendPayload.alternativeWorkerId = patch.alternativeWorkerId;
        }
        if (patch.notes !== undefined) backendPayload.notes = patch.notes.trim();

        await workersApi.update(id, backendPayload);
      } catch (err) {
        console.warn('[BuildFlowContext] workersApi.update failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }

      setRawWorkers((prev) =>
        prev.map((w) => {
          if (w.id !== id) return w;
          const nextOverride =
            patch.individualDailySalary !== undefined
              ? patch.individualDailySalary && patch.individualDailySalary > 0
                ? Math.round(patch.individualDailySalary)
                : null
              : w.individualDailySalary;

          const nextRole = patch.role ?? w.role;
          const roleCfg = roleWageConfigs.find((r) => r.role === nextRole);
          const nextDailyWage =
            nextOverride ??
            roleCfg?.defaultDailySalary ??
            patch.dailyWage ??
            w.dailyWage;

          const nextAssignedProjectId = patch.assignedProjectId ?? w.assignedProjectId;

          return {
            ...w,
            ...patch,
            role: nextRole,
            individualDailySalary: nextOverride,
            dailyWage: nextDailyWage,
            assignedProjectId: nextAssignedProjectId,
            assignedProjectIds:
              patch.assignedProjectIds ??
              Array.from(new Set([...(w.assignedProjectIds ?? []), nextAssignedProjectId])),
          };
        }),
      );
    },
    [roleWageConfigs],
  );

  const toggleWorkerActive = useCallback(
    async (id: string): Promise<void> => {
      const target = rawWorkers.find((w) => w.id === id);
      const nextActive = !(target?.active ?? true);
      try {
        await workersApi.update(id, { isActive: nextActive });
      } catch (err) {
        console.warn('[BuildFlowContext] workersApi.update isActive failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }
      setRawWorkers((prev) =>
        prev.map((w) => {
          if (w.id !== id) return w;
          return {
            ...w,
            active: nextActive,
            accountStatus: nextActive
              ? w.accountStatus === 'Disabled'
                ? 'Active'
                : w.accountStatus
              : 'Disabled',
          };
        }),
      );
    },
    [rawWorkers],
  );

  const updateRoleWageConfig = useCallback(
    async (role: DefaultWorkerRole, newDefaultDailySalary: number, updatedBy: string) => {
      const sanitized = Math.max(100, Math.round(newDefaultDailySalary));
      try {
        await wagesApi.updateRoleConfig(role, { defaultDailySalary: sanitized });
      } catch (err) {
        console.warn('[BuildFlowContext] wagesApi.updateRoleConfig failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }
      const today = new Date().toISOString().slice(0, 10);
      setRoleWageConfigs((prev) =>
        prev.map((cfg) =>
          cfg.role === role
            ? {
                ...cfg,
                defaultDailySalary: sanitized,
                updatedAt: today,
                updatedBy,
              }
            : cfg,
        ),
      );
    },
    [],
  );

  const addShiftRule = useCallback(
    async (rule: Omit<ShiftRule, 'id'>): Promise<ShiftRule> => {
      let createdId = `shift-${Date.now()}`;
      try {
        const res = await wagesApi.createShiftRule(rule);
        if (res?.shiftRule?.id) {
          createdId = res.shiftRule.id;
        }
      } catch (err) {
        console.warn('[BuildFlowContext] wagesApi.createShiftRule failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }
      const created: ShiftRule = {
        ...rule,
        id: createdId,
      };
      setShiftRules((prev) => [...prev, created]);
      return created;
    },
    [],
  );

  const updateShiftRule = useCallback(
    async (id: string, patch: Partial<Omit<ShiftRule, 'id'>>) => {
      try {
        await wagesApi.updateShiftRule(id, patch);
      } catch (err) {
        console.warn('[BuildFlowContext] wagesApi.updateShiftRule failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }
      setShiftRules((prev) =>
        prev.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      );
    },
    [],
  );

  const toggleShiftRuleActive = useCallback(
    async (id: string) => {
      try {
        await wagesApi.toggleShiftRule(id);
      } catch (err) {
        console.warn('[BuildFlowContext] wagesApi.toggleShiftRule failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }
      setShiftRules((prev) =>
        prev.map((r) => (r.id === id ? { ...r, active: !r.active } : r)),
      );
    },
    [],
  );

  const upsertAttendanceEntries = useCallback(
    async (entries: Array<Omit<AttendanceRecord, 'id'> & { id?: string }>) => {
      const statusMapReverse: Record<AttendanceStatus, 'present' | 'absent' | 'half_day' | 'overtime'> = {
        Present: 'present',
        Absent: 'absent',
        'Half Day': 'half_day',
        Leave: 'absent',
        'Pending verification': 'present',
      };
      for (const entry of entries) {
        try {
          await attendanceApi.record({
            workerId: entry.workerId,
            projectId: entry.projectId,
            date: entry.date,
            status: statusMapReverse[entry.status] ?? 'present',
            checkIn: entry.startTime || undefined,
            checkOut: entry.endTime || undefined,
            notes: entry.notes || undefined,
          });
        } catch (err) {
          console.warn('[BuildFlowContext] attendanceApi.record failed:', err);
          if (!isDemoAuthEnabled()) {
            throw err;
          }
        }
      }
      setAttendanceRecords((prev) => {
        const next = [...prev];
        for (const entry of entries) {
          const existingIndex = next.findIndex(
            (r) =>
              (entry.id && r.id === entry.id) ||
              (r.workerId === entry.workerId &&
                r.projectId === entry.projectId &&
                r.date === entry.date),
          );
          if (existingIndex >= 0) {
            next[existingIndex] = {
              ...next[existingIndex],
              ...entry,
              id: next[existingIndex].id,
            };
          } else {
            next.unshift({
              ...entry,
              id: entry.id || `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            });
          }
        }
        return next;
      });
    },
    [],
  );

  const verifyAttendanceRecords = useCallback((recordIds: string[]) => {
    const idSet = new Set(recordIds);
    setAttendanceRecords((prev) =>
      prev.map((rec) => {
        if (!idSet.has(rec.id)) return rec;
        return {
          ...rec,
          status: rec.status === 'Pending verification' ? 'Present' : rec.status,
          submissionStatus: 'Verified',
        };
      }),
    );
  }, []);

  const recordBulkAttendance = useCallback(
    async (
      projectId: string,
      date: string,
      statusInput:
        | Record<string, AttendanceStatus>
        | Array<{ workerId: string; status: AttendanceStatus }>,
    ): Promise<{ created: number; updated: number }> => {
      const statusMapReverse: Record<AttendanceStatus, 'present' | 'absent' | 'half_day' | 'overtime'> = {
        Present: 'present',
        Absent: 'absent',
        'Half Day': 'half_day',
        Leave: 'absent',
        'Pending verification': 'present',
      };

      const pairs: Array<[string, AttendanceStatus]> = Array.isArray(statusInput)
        ? statusInput.map((item) => [item.workerId, item.status])
        : Object.entries(statusInput);

      let created = 0;
      let updated = 0;

      try {
        const recordsToPost = pairs.map(([workerId, status]) => ({
          workerId,
          status: statusMapReverse[status] ?? 'present',
          notes: `Bulk entry via daily attendance for ${date}`,
        }));

        await attendanceApi.recordBulk({
          projectId,
          date,
          records: recordsToPost,
        });

        await refreshAttendance({ projectId });
        return { created: recordsToPost.length, updated: 0 };
      } catch (err) {
        console.warn('[BuildFlowContext] attendanceApi.recordBulk failed, fallback to local:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }

        const normalRule =
          shiftRules.find((r) => r.isDefaultNormal && r.active) ?? shiftRules[0];
        const halfRule = shiftRules.find((r) => r.wageMultiplier === 0.5 && r.active);

        const entries: Array<Omit<AttendanceRecord, 'id'>> = pairs.map(
          ([workerId, status]) => {
            const exists = attendanceRecords.some(
              (r) =>
                r.workerId === workerId &&
                r.projectId === projectId &&
                r.date === date,
            );
            if (exists) updated += 1;
            else created += 1;

            const worker = workers.find((w) => w.id === workerId);
            const rate = worker?.dailyWage ?? 0;
            const isHalf = status === 'Half Day';
            const isPresent = status === 'Present' || status === 'Pending verification';
            const mult = isHalf
              ? halfRule?.wageMultiplier ?? 0.5
              : isPresent
              ? normalRule?.wageMultiplier ?? 1.0
              : 0;
            const units = isHalf
              ? halfRule?.attendanceUnits ?? 0.5
              : isPresent
              ? normalRule?.attendanceUnits ?? 1.0
              : 0;

            return {
              workerId,
              projectId,
              date,
              status,
              shiftRuleId: isHalf ? halfRule?.id : isPresent ? normalRule?.id : undefined,
              shiftName: isHalf
                ? halfRule?.name ?? 'Half Day'
                : isPresent
                ? normalRule?.name ?? 'Normal Working Day'
                : status,
              startTime: isHalf
                ? halfRule?.startTime ?? '09:00'
                : isPresent
                ? normalRule?.startTime ?? '09:00'
                : '',
              endTime: isHalf
                ? halfRule?.endTime ?? '13:30'
                : isPresent
                ? normalRule?.endTime ?? '18:00'
                : '',
              breakDurationMinutes: isPresent ? normalRule?.breakDurationMinutes ?? 60 : 0,
              attendanceUnits: units,
              wageMultiplier: mult,
              effectiveDailyRate: rate,
              calculatedWage: Math.round(rate * mult),
              submissionStatus: 'Submitted',
              submittedBy: 'Vikram Menon',
              submittedAt: `${date} 18:00`,
            };
          },
        );

        upsertAttendanceEntries(entries);
        return { created, updated };
      }
    },
    [shiftRules, workers, attendanceRecords, upsertAttendanceEntries, refreshAttendance],
  );

  const recordWorkerAdvance = useCallback(
    async (payload: Omit<WorkerAdvance, 'id'>): Promise<void> => {
      try {
        await wagesApi.recordAdvance({
          workerId: payload.workerId,
          amount: String(payload.amount),
          date: payload.date ? new Date(payload.date).toISOString() : new Date().toISOString(),
          notes: payload.reason || undefined,
        });
      } catch (err) {
        console.warn('[BuildFlowContext] wagesApi.recordAdvance failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }
      setWorkerAdvances((prev) => [{ ...payload, id: `adv-${Date.now()}` }, ...prev]);
    },
    [],
  );

  const approveWageRun = useCallback(
    async (payload: {
      workerId: string;
      projectId?: string;
      weekStart: string;
      weekEnd: string;
      grossWage?: string;
      totalAdvances?: string;
      netWage?: string;
      notes?: string;
    }) => {
      try {
        const gross = payload.grossWage || '0';
        const net = payload.netWage || gross;
        const res = await wagesApi.approve({
          workerId: payload.workerId,
          projectId: payload.projectId,
          weekStart: payload.weekStart,
          weekEnd: payload.weekEnd,
          grossWage: gross,
          totalAdvances: payload.totalAdvances || '0',
          netWage: net,
          notes: payload.notes,
        });
        await refreshWages();
        return res;
      } catch (err) {
        console.warn('[BuildFlowContext] wagesApi.approve failed:', err);
        throw err;
      }
    },
    [refreshWages],
  );

  const markWagePaid = useCallback(
    async (wageId: string) => {
      try {
        const res = await wagesApi.pay(wageId);
        await refreshWages();
        return res;
      } catch (err) {
        console.error('[BuildFlowContext] wagesApi.pay failed:', err);
        throw err;
      }
    },
    [refreshWages],
  );

  const recordWagePayment = useCallback(
    async (payload: Omit<WagePayment, 'id'>): Promise<void> => {
      try {
        if (payload.referenceNo && !payload.referenceNo.startsWith('WAG-MANUAL')) {
          // If referencing an id, attempt pay call
        }
      } catch (err) {
        console.warn('[BuildFlowContext] recordWagePayment backend call failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }
      setWagePayments((prev) => [{ ...payload, id: `wp-${Date.now()}` }, ...prev]);
    },
    [],
  );

  const getWorkerWageSummary = useCallback(
    (workerId: string): ComputedWorkerWageSummary => {
      const worker = workers.find((w) => w.id === workerId) ?? workers[0];
      return computeWorkerPayrollSummary(
        worker,
        roleWageConfigs,
        attendanceRecords,
        workerAdvances,
        wagePayments,
      );
    },
    [workers, roleWageConfigs, attendanceRecords, workerAdvances, wagePayments],
  );

  const addSitePhoto = useCallback((photo: Omit<SitePhotoEntry, 'id'>) => {
    const id = `pho-${Date.now()}`;
    setSitePhotos((prev) => [{ ...photo, id }, ...prev]);
    setSiteUploads((prev) => [
      {
        id: `upl-${Date.now()}`,
        projectId: photo.projectId,
        title: photo.title,
        category: photo.category ?? 'Progress photo',
        fileName: photo.fileName,
        fileSize: '1.8 MB',
        uploadDate: photo.capturedDate,
        uploadedBy: photo.uploadedBy,
        stage: photo.stage,
        weekLabel: photo.weekLabel ?? 'Week of 23 Nov – 29 Nov 2026',
        description: photo.caption,
        clientVisible: photo.clientVisible,
        reviewStatus: photo.reviewStatus ?? 'Submitted',
      },
      ...prev,
    ]);
  }, []);

  const updateProgressReport = useCallback(
    (id: string, patch: Partial<SiteProgressReport>) => {
      setProgressReports((prev) =>
        prev.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      );
    },
    [],
  );

  const reviewProgressReport = useCallback(
    async (
      id: string,
      reviewStatus: ReviewStatus,
      ownerReviewNotes?: string,
      reviewedBy = 'Vikram Menon',
    ): Promise<void> => {
      if (reviewStatus === 'Reviewed') {
        try {
          await reportsApi.approveProgress(id);
        } catch (err) {
          console.warn('[BuildFlowContext] reportsApi.approveProgress failed:', err);
          if (!isDemoAuthEnabled()) {
            throw err;
          }
        }
      }

      let targetReport: SiteProgressReport | undefined;
      setProgressReports((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          targetReport = {
            ...r,
            reviewStatus,
            ownerReviewNotes: ownerReviewNotes ?? r.ownerReviewNotes,
            reviewedBy,
          };
          return targetReport;
        }),
      );

      if (reviewStatus === 'Reviewed' && targetReport) {
        const approved = targetReport;
        setProjects((prev) =>
          prev.map((proj) => {
            if (proj.id !== approved.projectId) return proj;
            const nextPct =
              typeof approved.progressPercent === 'number'
                ? Math.min(100, Math.max(proj.progressPercent, approved.progressPercent))
                : Math.min(100, proj.progressPercent + (approved.completionDeltaPercent || 0));
            return {
              ...proj,
              progressPercent: nextPct,
              updatedAt: '2026-11-25',
            };
          }),
        );
      }
    },
    [],
  );

  const updateMilestoneDetails = useCallback(
    (milestoneId: string, patch: Partial<ProjectMilestone>) => {
      const today = '2026-11-25';
      setMilestones((prev) =>
        prev.map((m) =>
          m.id === milestoneId
            ? {
                ...m,
                ...patch,
                actualDate:
                  patch.status === 'Completed' ? m.actualDate ?? today : m.actualDate,
              }
            : m,
        ),
      );
    },
    [],
  );

  const addSiteUpload = useCallback(
    (upload: Omit<SiteUploadRecord, 'id'>): SiteUploadRecord => {
      const created: SiteUploadRecord = {
        ...upload,
        id: `upl-${Date.now()}`,
      };
      setSiteUploads((prev) => [created, ...prev]);

      if (
        upload.category === 'Progress photo' ||
        upload.category === 'Site issue photo'
      ) {
        setSitePhotos((prev) => [
          {
            id: `pho-${Date.now()}`,
            projectId: upload.projectId,
            title: upload.title,
            stage: upload.stage,
            weekLabel: upload.weekLabel,
            capturedDate: upload.uploadDate,
            uploadedBy: upload.uploadedBy,
            caption: upload.description,
            fileName: upload.fileName,
            clientVisible: upload.clientVisible,
            category: upload.category,
            reviewStatus: upload.reviewStatus,
          },
          ...prev,
        ]);
      }
      return created;
    },
    [],
  );

  const updateSiteUpload = useCallback(
    (id: string, patch: Partial<SiteUploadRecord>) => {
      setSiteUploads((prev) =>
        prev.map((u) => (u.id === id ? { ...u, ...patch } : u)),
      );
    },
    [],
  );

  const reviewSiteUpload = useCallback(
    (
      id: string,
      reviewStatus: ReviewStatus,
      reviewNotes?: string,
      reviewedBy = 'Vikram Menon',
    ) => {
      let targetUpload: SiteUploadRecord | undefined;
      setSiteUploads((prev) =>
        prev.map((u) => {
          if (u.id !== id) return u;
          targetUpload = {
            ...u,
            reviewStatus,
            reviewNotes: reviewNotes ?? u.reviewNotes,
            reviewedBy,
          };
          return targetUpload;
        }),
      );

      if (targetUpload) {
        const reviewed = targetUpload;
        setSitePhotos((prev) =>
          prev.map((p) =>
            p.projectId === reviewed.projectId && p.fileName === reviewed.fileName
              ? { ...p, reviewStatus }
              : p,
          ),
        );

        if (
          reviewStatus === 'Reviewed' &&
          reviewed.category !== 'Progress photo' &&
          reviewed.category !== 'Site issue photo'
        ) {
          setDocuments((prev) => {
            const exists = prev.some(
              (d) => d.projectId === reviewed.projectId && d.title === reviewed.title,
            );
            if (exists) return prev;
            const docCategory: ProjectDocument['category'] =
              reviewed.category === 'Bill' || reviewed.category === 'Receipt'
                ? 'Invoice'
                : 'Other';
            return [
              {
                id: `doc-upl-${reviewed.id}`,
                projectId: reviewed.projectId,
                title: reviewed.title,
                category: docCategory,
                fileName: reviewed.fileName,
                version: 'v1.0',
                uploadedDate: reviewed.uploadDate,
                fileSize: reviewed.fileSize,
                uploadedBy: reviewed.uploadedBy,
              },
              ...prev,
            ];
          });
        }
      }
    },
    [],
  );

  const addSiteIssue = useCallback(
    (issue: Omit<SiteIssueRecord, 'id'>): SiteIssueRecord => {
      const created: SiteIssueRecord = {
        ...issue,
        id: `iss-${Date.now()}`,
      };
      setSiteIssues((prev) => [created, ...prev]);
      return created;
    },
    [],
  );

  const updateSiteIssueStatus = useCallback(
    (id: string, status: SiteIssueRecord['status']) => {
      setSiteIssues((prev) =>
        prev.map((iss) => (iss.id === id ? { ...iss, status } : iss)),
      );
    },
    [],
  );

  const createClientCredential = useCallback(
    async (
      payload: Omit<ClientCredentialAccount, 'id' | 'createdAt'>,
    ): Promise<ClientCredentialAccount> => {
      let clientId = `cred-${Date.now()}`;
      try {
        const res = await clientsApi.create({
          name: payload.customerName.trim(),
          email: payload.email.trim() || undefined,
          phone: payload.phone.trim() || undefined,
          notes: payload.notes?.trim() || undefined,
        });
        if (res?.client?.id) {
          clientId = res.client.id;
        }
      } catch (err) {
        console.warn('[BuildFlowContext] clientsApi.create failed for credential:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }

      const created: ClientCredentialAccount = {
        ...payload,
        id: clientId,
        customerId: clientId,
        createdAt: '2026-11-25',
      };
      setClientCredentials((prev) => [created, ...prev]);

      setCustomers((prev) => {
        if (prev.some((c) => c.id === clientId || c.name.toLowerCase() === payload.customerName.toLowerCase())) {
          return prev;
        }
        return [
          ...prev,
          {
            id: clientId,
            name: payload.customerName,
            phone: payload.phone,
            email: payload.email,
            address: '',
          },
        ];
      });

      return created;
    },
    [],
  );

  const updateClientCredential = useCallback(
    async (id: string, patch: Partial<ClientCredentialAccount>): Promise<void> => {
      try {
        await clientsApi.update(id, {
          name: patch.customerName?.trim() || undefined,
          email: patch.email?.trim() || undefined,
          phone: patch.phone?.trim() || undefined,
          notes: patch.notes?.trim() || undefined,
        });
      } catch (err) {
        console.warn('[BuildFlowContext] clientsApi.update failed:', err);
        if (!isDemoAuthEnabled()) {
          throw err;
        }
      }

      setClientCredentials((prev) =>
        prev.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      );
    },
    [],
  );

  const value = useMemo<BuildFlowContextValue>(
    () => ({
      projects,
      customers,
      payments,
      expenses,
      materials,
      materialStock: materials,
      deliveries,
      suppliers,
      workers,
      milestones,
      quotations,
      progressReports,
      documents,
      activities,
      catalogueMaterials,
      computedCatalogueStock,
      stockMovements,
      purchaseOrders,
      supplierPayments,
      supplierRates,
      attendanceRecords,
      workerAdvances,
      wagePayments,
      rawWages,
      roleWageConfigs,
      shiftRules,
      sitePhotos,
      siteUploads,
      siteIssues,
      clientVariations,
      clientCredentials,
      projectsLoading,
      projectsError,
      clientsLoading,
      clientsError,
      workersLoading,
      workersError,
      attendanceLoading,
      attendanceError,
      wagesLoading,
      wagesError,
      materialsLoading,
      materialsError,
      suppliersLoading,
      suppliersError,
      expensesLoading,
      expensesError,
      paymentsLoading,
      paymentsError,
      reportsLoading,
      reportsError,
      documentsLoading,
      documentsError,
      refreshProjects,
      refreshClients,
      refreshWorkers,
      refreshAttendance,
      refreshWages,
      refreshWageConfigs,
      refreshMaterials,
      refreshSuppliers,
      refreshExpenses,
      refreshPayments,
      refreshReports,
      refreshDocuments,
      approveWageRun,
      markWagePaid,
      getProjectById,
      getProjectFinancials,
      createProject,
      updateProject,
      assignProjectRoles,
      markPaymentReceived,
      toggleMilestoneStatus,
      addProgressReport,
      submitProgressReport: addProgressReport,
      updateProgressReport,
      reviewProgressReport,
      updateMilestoneProgress,
      updateMilestoneDetails,
      recordCustomerPayment,
      recordExpense,
      updateExpenseApproval,
      createQuotation,
      updateQuotation,
      convertQuotationToProject,
      addCatalogueMaterial,
      recordStockMovement,
      createPurchaseOrder,
      recordPurchaseOrderDelivery,
      recordSupplierRate,
      recordSupplierPayment,
      createSupplier,
      updateSupplier,
      refreshOrders,
      refreshSupplierRates,
      createWorker,
      updateWorker,
      toggleWorkerActive,
      updateRoleWageConfig,
      addShiftRule,
      updateShiftRule,
      toggleShiftRuleActive,
      upsertAttendanceEntries,
      verifyAttendanceRecords,
      recordBulkAttendance,
      recordWorkerAdvance,
      recordWagePayment,
      getWorkerWageSummary,
      addSitePhoto,
      addSiteUpload,
      updateSiteUpload,
      reviewSiteUpload,
      addSiteIssue,
      updateSiteIssueStatus,
      createClientCredential,
      updateClientCredential,
    }),
    [
      projects,
      customers,
      payments,
      expenses,
      materials,
      deliveries,
      suppliers,
      workers,
      milestones,
      quotations,
      progressReports,
      documents,
      activities,
      catalogueMaterials,
      computedCatalogueStock,
      stockMovements,
      purchaseOrders,
      supplierPayments,
      supplierRates,
      attendanceRecords,
      workerAdvances,
      wagePayments,
      rawWages,
      roleWageConfigs,
      shiftRules,
      sitePhotos,
      siteUploads,
      siteIssues,
      clientVariations,
      clientCredentials,
      projectsLoading,
      projectsError,
      clientsLoading,
      clientsError,
      workersLoading,
      workersError,
      attendanceLoading,
      attendanceError,
      wagesLoading,
      wagesError,
      materialsLoading,
      materialsError,
      suppliersLoading,
      suppliersError,
      expensesLoading,
      expensesError,
      paymentsLoading,
      paymentsError,
      reportsLoading,
      reportsError,
      documentsLoading,
      documentsError,
      refreshProjects,
      refreshClients,
      refreshWorkers,
      refreshAttendance,
      refreshWages,
      refreshWageConfigs,
      refreshMaterials,
      refreshSuppliers,
      refreshExpenses,
      refreshPayments,
      refreshReports,
      refreshDocuments,
      approveWageRun,
      markWagePaid,
      getProjectById,
      getProjectFinancials,
      createProject,
      updateProject,
      assignProjectRoles,
      markPaymentReceived,
      toggleMilestoneStatus,
      addProgressReport,
      updateProgressReport,
      reviewProgressReport,
      updateMilestoneProgress,
      updateMilestoneDetails,
      recordCustomerPayment,
      recordExpense,
      updateExpenseApproval,
      createQuotation,
      updateQuotation,
      convertQuotationToProject,
      addCatalogueMaterial,
      recordStockMovement,
      createPurchaseOrder,
      recordPurchaseOrderDelivery,
      recordSupplierRate,
      recordSupplierPayment,
      createSupplier,
      updateSupplier,
      refreshOrders,
      refreshSupplierRates,
      createWorker,
      updateWorker,
      toggleWorkerActive,
      updateRoleWageConfig,
      addShiftRule,
      updateShiftRule,
      toggleShiftRuleActive,
      upsertAttendanceEntries,
      verifyAttendanceRecords,
      recordBulkAttendance,
      recordWorkerAdvance,
      recordWagePayment,
      getWorkerWageSummary,
      addSitePhoto,
      addSiteUpload,
      updateSiteUpload,
      reviewSiteUpload,
      addSiteIssue,
      updateSiteIssueStatus,
      createClientCredential,
      updateClientCredential,
    ],
  );

  return (
    <BuildFlowContext.Provider value={value}>
      {children}
    </BuildFlowContext.Provider>
  );
}

export function useBuildFlow() {
  const ctx = useContext(BuildFlowContext);
  if (!ctx) {
    throw new Error('useBuildFlow must be used inside BuildFlowProvider');
  }
  return ctx;
}
