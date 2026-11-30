/**
 * BuildFlow Frontend API Client
 * Connects frontend UI modules to Express REST endpoints (/api/v1/*).
 * All requests include credentials (HTTP-only cookies) and handle JSON parsing and errors.
 */

const rawApiUrl = (import.meta as any).env?.VITE_API_URL as string | undefined;
const BASE_URL = rawApiUrl ? rawApiUrl.trim().replace(/\/+$/, '') : '';

export class ApiError extends Error {
  constructor(public status: number, message: string, public issues?: any[]) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(
  endpoint: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const url = `${BASE_URL}${endpoint}`;
  const isFormData = options.body instanceof FormData;
  const { timeoutMs = 20000, ...fetchOptions } = options;

  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...((fetchOptions.headers as Record<string, string>) || {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, {
      credentials: 'include', // Include HTTP-only cookie
      ...fetchOptions,
      headers,
      signal: fetchOptions.signal ?? controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    let errorMsg = `Request failed: ${response.status} ${response.statusText}`;
    let issues: any[] | undefined;
    try {
      const errJson = await response.json();
      if (errJson.error) errorMsg = errJson.error;
      if (errJson.issues) issues = errJson.issues;
    } catch {
      // Non-JSON response
    }
    throw new ApiError(response.status, errorMsg, issues);
  }

  // 204 No Content
  if (response.status === 204) {
    return {} as T;
  }

  return response.json();
}

function buildQuery(params?: Record<string, string | number | boolean | undefined>): string {
  if (!params) return '';
  const searchParams = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== '') {
      searchParams.set(key, String(val));
    }
  }
  const str = searchParams.toString();
  return str ? `?${str}` : '';
}

// ── Auth API ─────────────────────────────────────────────────────────────────
export const authApi = {
  login: (data: { email: string; password: string; rememberMe?: boolean }) =>
    request<{ user: { id: string; email: string; name: string; role: string; isDemo?: boolean } }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
      timeoutMs: 45000,
    }),

  logout: () =>
    request<{ message: string }>('/api/v1/auth/logout', {
      method: 'POST',
    }),

  forgotPassword: (data: { email: string }) =>
    request<{ message: string; procedure?: string }>('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getMe: () =>
    request<{ user: { userId: string; role: string; email: string; isDemo?: boolean } }>('/api/v1/auth/me', {
      timeoutMs: 6000,
    }),

  verifyInvitation: (token: string) =>
    request<{ invitation: { email: string; name: string; role: string; expiresAt: string } }>(
      `/api/v1/auth/invitation/${encodeURIComponent(token)}`
    ),

  acceptInvite: (data: { token: string; password: string }) =>
    request<{ message: string; email: string; role: string }>('/api/v1/auth/accept-invite', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

// ── Projects API ─────────────────────────────────────────────────────────────
export const projectsApi = {
  list: (params?: { status?: string; search?: string; page?: number; limit?: number }) =>
    request<{ projects: any[]; total: number }>(`/api/v1/projects${buildQuery(params)}`),

  get: (id: string) =>
    request<{ project: any }>(`/api/v1/projects/${id}`),

  create: (data: any) =>
    request<{ project: any }>('/api/v1/projects', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: any) =>
    request<{ project: any }>(`/api/v1/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    request<{ message: string }>(`/api/v1/projects/${id}`, {
      method: 'DELETE',
    }),
};

// ── Clients API ──────────────────────────────────────────────────────────────
export const clientsApi = {
  list: (params?: { search?: string; page?: number; limit?: number }) =>
    request<{ clients: any[]; total: number }>(`/api/v1/clients${buildQuery(params)}`),

  get: (id: string) =>
    request<{ client: any }>(`/api/v1/clients/${id}`),

  create: (data: any) =>
    request<{ client: any }>('/api/v1/clients', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: any) =>
    request<{ client: any }>(`/api/v1/clients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    request<{ message: string }>(`/api/v1/clients/${id}`, {
      method: 'DELETE',
    }),
};

// ── Workers API ──────────────────────────────────────────────────────────────
export const workersApi = {
  list: (params?: { search?: string; page?: number; limit?: number }) =>
    request<{ workers: any[]; total: number }>(`/api/v1/workers${buildQuery(params)}`),

  get: (id: string) =>
    request<{ worker: any }>(`/api/v1/workers/${id}`),

  create: (data: any) =>
    request<{ worker: any }>('/api/v1/workers', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: any) =>
    request<{ worker: any }>(`/api/v1/workers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    request<{ message: string }>(`/api/v1/workers/${id}`, {
      method: 'DELETE',
    }),
};

// ── Attendance API ───────────────────────────────────────────────────────────
export const attendanceApi = {
  list: (params?: {
    projectId?: string;
    workerId?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
  }) => request<{ attendance: any[]; total: number }>(`/api/v1/attendance${buildQuery(params)}`),

  record: (data: {
    workerId: string;
    projectId: string;
    date: string;
    status: 'present' | 'absent' | 'half_day' | 'overtime';
    checkIn?: string;
    checkOut?: string;
    notes?: string;
  }) =>
    request<{ record: any }>('/api/v1/attendance', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  recordBulk: (data: {
    projectId: string;
    date: string;
    records: Array<{
      workerId: string;
      status: 'present' | 'absent' | 'half_day' | 'overtime';
      checkIn?: string;
      checkOut?: string;
      notes?: string;
    }>;
  }) =>
    request<{ saved: number }>('/api/v1/attendance/bulk', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

// ── Wages & Payroll API ──────────────────────────────────────────────────────
export const wagesApi = {
  list: (params?: {
    workerId?: string;
    projectId?: string;
    weekStart?: string;
    weekEnd?: string;
    page?: number;
    limit?: number;
  }) => request<{ wages: any[]; total: number }>(`/api/v1/wages${buildQuery(params)}`),

  calculate: (data: {
    workerId: string;
    projectId?: string;
    weekStart: string;
    weekEnd: string;
  }) =>
    request<any>('/api/v1/wages/calculate', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  approve: (data: {
    workerId: string;
    projectId?: string;
    weekStart: string;
    weekEnd: string;
    grossWage: string;
    totalAdvances: string;
    netWage: string;
    notes?: string;
  }) =>
    request<{ wage: any }>('/api/v1/wages/approve', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  recordAdvance: (data: {
    workerId: string;
    amount: string;
    date: string;
    notes?: string;
  }) =>
    request<{ advance: any }>('/api/v1/wages/advances', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getSettings: (workerId: string) =>
    request<{ settings: any }>(`/api/v1/wages/settings/${workerId}`),

  updateSettings: (workerId: string, data: { dailyWage?: string; overtimeMultiplier?: string }) =>
    request<{ settings: any }>(`/api/v1/wages/settings/${workerId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  pay: (id: string) =>
    request<{ wage: any }>(`/api/v1/wages/${id}/pay`, {
      method: 'POST',
    }),

  getRoleConfigs: () =>
    request<{ roles: any[] }>('/api/v1/wages/config/roles'),

  updateRoleConfig: (role: string, data: { defaultDailySalary: number | string; description?: string }) =>
    request<{ roleConfig: any }>(`/api/v1/wages/config/roles/${encodeURIComponent(role)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getShiftRules: () =>
    request<{ shifts: any[] }>('/api/v1/wages/config/shifts'),

  createShiftRule: (data: any) =>
    request<{ shiftRule: any }>('/api/v1/wages/config/shifts', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateShiftRule: (id: string, data: any) =>
    request<{ shiftRule: any }>(`/api/v1/wages/config/shifts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  toggleShiftRule: (id: string) =>
    request<{ shiftRule: any }>(`/api/v1/wages/config/shifts/${id}/toggle`, {
      method: 'PATCH',
    }),
};

// ── Expenses API ─────────────────────────────────────────────────────────────
export const expensesApi = {
  list: (params?: {
    projectId?: string;
    category?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
  }) => request<{ expenses: any[]; total: number }>(`/api/v1/expenses${buildQuery(params)}`),

  create: (data: any) =>
    request<{ expense: any }>('/api/v1/expenses', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: any) =>
    request<{ expense: any }>(`/api/v1/expenses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    request<{ message: string }>(`/api/v1/expenses/${id}`, {
      method: 'DELETE',
    }),
};

// ── Materials API ────────────────────────────────────────────────────────────
export const materialsApi = {
  list: (params?: { search?: string; category?: string; page?: number; limit?: number }) =>
    request<{ materials: any[]; total: number }>(`/api/v1/materials${buildQuery(params)}`),

  listTransactions: (materialId: string, params?: { page?: number; limit?: number }) =>
    request<{ transactions: any[] }>(`/api/v1/materials/${materialId}/transactions${buildQuery(params)}`),

  create: (data: any) =>
    request<{ material: any }>('/api/v1/materials', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  recordTransaction: (data: any) =>
    request<{ transaction: any }>('/api/v1/materials/transactions', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: any) =>
    request<{ material: any }>(`/api/v1/materials/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
};

// ── Suppliers API ────────────────────────────────────────────────────────────
export const suppliersApi = {
  list: (params?: { search?: string; category?: string; page?: number; limit?: number }) =>
    request<{ suppliers: any[]; total: number }>(`/api/v1/suppliers${buildQuery(params)}`),

  create: (data: any) =>
    request<{ supplier: any }>('/api/v1/suppliers', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: any) =>
    request<{ supplier: any }>(`/api/v1/suppliers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  listPayments: (params?: { supplierId?: string; page?: number; limit?: number }) =>
    request<{ payments: any[]; total: number }>(`/api/v1/suppliers/payments${buildQuery(params)}`),

  recordPayment: (data: any) =>
    request<{ payment: any }>('/api/v1/suppliers/payments', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  listRates: (params?: { supplierId?: string; materialName?: string; category?: string; unit?: string; projectId?: string; page?: number; limit?: number }) =>
    request<{ rates: any[]; total: number }>(`/api/v1/suppliers/rates${buildQuery(params)}`),

  createRate: (data: any) =>
    request<{ rate: any }>('/api/v1/suppliers/rates', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  compareRates: (params?: { materialName?: string; unit?: string }) =>
    request<{ comparisons: any[] }>(`/api/v1/suppliers/rates/compare${buildQuery(params)}`),
};

// ── Orders API (Material Purchase Orders) ───────────────────────────────────
export const ordersApi = {
  list: (params?: { projectId?: string; supplierId?: string; status?: string; search?: string; page?: number; limit?: number }) =>
    request<{ orders: any[]; total: number }>(`/api/v1/orders${buildQuery(params)}`),

  get: (id: string) =>
    request<{ order: any }>(`/api/v1/orders/${id}`),

  create: (data: any) =>
    request<{ order: any }>('/api/v1/orders', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  recordDelivery: (id: string, data: { actualDeliveryDate?: string; notes?: string; items: { itemId: string; receivedQuantity: number; isDelta?: boolean }[] }) =>
    request<{ order: any }>(`/api/v1/orders/${id}/deliveries`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: any) =>
    request<{ order: any }>(`/api/v1/orders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
};

// ── Customer Payments API ────────────────────────────────────────────────────
export const paymentsApi = {
  list: (params?: { projectId?: string; clientId?: string; status?: string; page?: number; limit?: number }) =>
    request<{ payments: any[]; total: number }>(`/api/v1/payments${buildQuery(params)}`),

  create: (data: any) =>
    request<{ payment: any }>('/api/v1/payments', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: any) =>
    request<{ payment: any }>(`/api/v1/payments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
};

// ── Reports API ──────────────────────────────────────────────────────────────
export const reportsApi = {
  listProgress: (params?: { projectId?: string; supervisorId?: string; page?: number; limit?: number }) =>
    request<{ reports: any[]; total: number }>(`/api/v1/reports/progress${buildQuery(params)}`),

  createProgress: (data: any) =>
    request<{ report: any }>('/api/v1/reports/progress', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  approveProgress: (id: string) =>
    request<{ report: any }>(`/api/v1/reports/progress/${id}/approve`, {
      method: 'PATCH',
    }),

  financialSummary: (params?: { projectId?: string; startDate?: string; endDate?: string }) =>
    request<{
      totalExpenses: number;
      totalIncome: number;
      totalWages: number;
      netProfit: number;
      expenseCount: number;
      paymentCount: number;
    }>(`/api/v1/reports/financial-summary${buildQuery(params)}`),

  constructionAnalytics: (params?: { projectId?: string; startDate?: string; endDate?: string }) =>
    request<{
      meta: { title: string; purpose: string; timestamp: string };
      summary: {
        totalRecordedOrderValue: number;
        totalRecordedLabourCost: number;
        totalRecordedExpenses: number;
        totalEstimatedCost: number;
      };
      projectBreakdown: any[];
      monthlyCostTrends: any[];
      supplierAnalytics: any[];
      materialAnalytics: any[];
      outstandingDeliveries: any[];
      labourAnalytics: any;
    }>(`/api/v1/reports/construction-analytics${buildQuery(params)}`),
};

// ── Documents API ────────────────────────────────────────────────────────────
export const documentsApi = {
  list: (params?: {
    projectId?: string;
    category?: string;
    search?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
  }) => request<{ documents: any[]; total: number }>(`/api/v1/documents${buildQuery(params)}`),

  upload: (formData: FormData) =>
    request<{ document: any }>('/api/v1/documents', {
      method: 'POST',
      body: formData,
    }),

  delete: (id: string) =>
    request<{ message: string }>(`/api/v1/documents/${id}`, {
      method: 'DELETE',
    }),
};

// ── Owner User Management & Invitations API ──────────────────────────────────
export const usersApi = {
  list: () => request<{ users: any[] }>('/api/v1/users'),

  invite: (data: {
    name: string;
    email: string;
    phone?: string;
    role: 'supervisor' | 'worker' | 'client';
    projectIds?: string[];
    workerDetails?: { tradeRole?: string; dailyWage?: string | number };
    clientDetails?: { existingClientId?: string; address?: string; gstNumber?: string };
  }) =>
    request<{
      user: any;
      invitation: { id: string; expiresAt: string; invitePath: string };
    }>('/api/v1/users/invite', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (
    id: string,
    data: {
      name?: string;
      phone?: string | null;
      role?: 'supervisor' | 'worker' | 'client';
      projectIds?: string[];
    }
  ) =>
    request<{ user: any }>(`/api/v1/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  setStatus: (id: string, isActive: boolean) =>
    request<{ user: any }>(`/api/v1/users/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),

  revokeSessions: (id: string) =>
    request<{ message: string; sessionsRevoked: number }>(`/api/v1/users/${id}/revoke-sessions`, {
      method: 'POST',
    }),

  resetAccess: (id: string) =>
    request<{
      message: string;
      invitation: { id: string; expiresAt: string; invitePath: string };
    }>(`/api/v1/users/${id}/reset-access`, {
      method: 'POST',
    }),

  listInvitations: () => request<{ invitations: any[] }>('/api/v1/users/invitations'),

  revokeInvitation: (id: string) =>
    request<{ message: string }>(`/api/v1/users/invitations/${id}/revoke`, {
      method: 'POST',
    }),
};

// ── Persistent Audit Logs API (Owner/Admin Read-Only) ────────────────────────
export const auditLogsApi = {
  list: (params?: { action?: string; projectId?: string; actorId?: string; limit?: number }) =>
    request<{ logs: any[] }>(`/api/v1/audit-logs${buildQuery(params)}`),
};

// ── System & Storage Usage API (Owner-Only) ──────────────────────────────────
export const systemApi = {
  getUsage: () => request<any>('/api/v1/system/usage'),
};
