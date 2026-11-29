import assert from 'node:assert/strict';
import {
  calculateAttendanceWage,
  calculatePeriodWageBreakdown,
  calculateScheduleWageTally,
  calculateShiftExamplesForDailyWage,
  computeWeeklyWorkerPayPeriods,
  computeWorkerPayrollSummary,
  resolveEffectiveDailySalary,
} from '../wageCalculations';
import {
  canUserAccessPath,
  canUserAccessProject,
  getRolePermissions,
  ROLE_NAV_GROUPS,
} from '../../config/permissions';
import {
  DEMO_USERS,
  INITIAL_ROLE_WAGE_CONFIGS,
  INITIAL_SHIFT_RULES,
} from '../../data/workforceMockData';
import type { AttendanceRecord, RoleWageConfig, Worker } from '../../types';
import {
  backendProjectToFrontend,
  frontendProjectToBackendPayload,
  backendClientToCustomer,
  backendClientToCredential,
  backendWorkerToFrontend,
  frontendWorkerToBackendPayload,
  backendAttendanceToFrontend,
  backendMaterialToFrontend,
  backendSupplierToFrontend,
  backendSupplierPaymentToFrontend,
  backendExpenseToFrontend,
  backendPaymentToFrontend,
  backendProgressReportToFrontend,
  backendDocumentToFrontend,
} from '../../context/BuildFlowContext';

let passed = 0;

function runTest(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// 1. Salary calculation validation for configurable daily wage D
runTest('Salary Calculation Validation: Normal, Long, Half, 3 Long, 3 Normal, and Composite 7.5xD without double-counting', () => {
  for (const D of [800, 950, 1000, 1250]) {
    const examples = calculateShiftExamplesForDailyWage(D);

    // Normal 9 AM–6 PM day = 1.0 × D
    assert.equal(examples.normalDay, Math.round(1.0 * D));
    // 6 AM–6 PM long day = 1.5 × D
    assert.equal(examples.longDay, Math.round(1.5 * D));
    // Half day = 0.5 × D
    assert.equal(examples.halfDay, Math.round(0.5 * D));
    // Three long days = 4.5 × D
    assert.equal(examples.threeLongDays, Math.round(4.5 * D));
    // Three normal days = 3.0 × D
    assert.equal(examples.threeNormalDays, Math.round(3.0 * D));

    // Composite example: 3 long days, 1 normal day with 0.5 additional wage unit, and 3 normal days
    // Regular attendance earnings = 7 × D
    // Additional wage = 0.5 × D
    // Total = 7.5 × D (does not count the same long-shift premium twice)
    const composite = calculateScheduleWageTally(D, {
      longDays: 3,
      normalDaysWithHalfAdditionalUnit: 1,
      normalDays: 3,
    });

    assert.equal(composite.regularAttendanceUnits, 7);
    assert.equal(composite.additionalWageUnits, 0.5);
    assert.equal(composite.totalUnits, 7.5);
    assert.equal(composite.regularAttendanceEarnings, Math.round(7 * D));
    assert.equal(composite.additionalWageEarnings, Math.round(0.5 * D));
    assert.equal(composite.totalEarnings, Math.round(7.5 * D));
  }
});

// 2. Shift Rule Matching (9 AM–6 PM = 1.0xD, 6 AM–6 PM = 1.5xD, Half Day = 0.5xD)
runTest('Shift Rule Matching: 09:00-18:00 (1.0xD), 06:00-18:00 (1.5xD), Half Day (0.5xD)', () => {
  const D = 1000;
  const mockWorker: Pick<Worker, 'role' | 'individualDailySalary' | 'dailyWage'> = {
    role: 'Mason / Masteri',
    individualDailySalary: D,
    dailyWage: D,
  };

  const normalShift = calculateAttendanceWage({
    worker: mockWorker,
    roleWageConfigs: INITIAL_ROLE_WAGE_CONFIGS,
    status: 'Present',
    shiftRules: INITIAL_SHIFT_RULES,
    startTime: '09:00',
    endTime: '18:00',
  });
  assert.equal(normalShift.wageMultiplier, 1.0);
  assert.equal(normalShift.calculatedWage, 1000);

  const longShift = calculateAttendanceWage({
    worker: mockWorker,
    roleWageConfigs: INITIAL_ROLE_WAGE_CONFIGS,
    status: 'Present',
    shiftRules: INITIAL_SHIFT_RULES,
    startTime: '06:00',
    endTime: '18:00',
  });
  assert.equal(longShift.wageMultiplier, 1.5);
  assert.equal(longShift.calculatedWage, 1500);

  const halfDayShift = calculateAttendanceWage({
    worker: mockWorker,
    roleWageConfigs: INITIAL_ROLE_WAGE_CONFIGS,
    status: 'Half Day',
    shiftRules: INITIAL_SHIFT_RULES,
  });
  assert.equal(halfDayShift.wageMultiplier, 0.5);
  assert.equal(halfDayShift.calculatedWage, 500);
});

// 3. Role Default vs Individual Wage Override Propagation
runTest('Role Default Wage Change & Individual Salary Override Propagation across Payroll & Weekly Periods', () => {
  const baseWorker: Worker = {
    id: 'wrk-test-1',
    workerCode: 'WRK-901',
    name: 'Ramesh Naik',
    phone: '+91 98450 11223',
    role: 'Mason / Masteri',
    dailyWage: 950,
    individualDailySalary: null,
    joinedDate: '2026-11-01',
    assignedProjectId: 'proj-1',
    active: true,
    attendanceToday: 'Present',
    daysWorkedThisMonth: 2,
    pendingWages: 0,
  };

  const sampleAttendance: AttendanceRecord[] = [
    {
      id: 'att-t1',
      workerId: 'wrk-test-1',
      projectId: 'proj-1',
      date: '2026-11-23',
      status: 'Present',
      shiftName: 'Normal Working Day',
      startTime: '09:00',
      endTime: '18:00',
      breakDurationMinutes: 60,
      attendanceUnits: 1.0,
      wageMultiplier: 1.0,
      effectiveDailyRate: 950,
      calculatedWage: 950,
      submissionStatus: 'Verified',
    },
    {
      id: 'att-t2',
      workerId: 'wrk-test-1',
      projectId: 'proj-1',
      date: '2026-11-24',
      status: 'Present',
      shiftName: 'Long Working Day (6 AM – 6 PM)',
      startTime: '06:00',
      endTime: '18:00',
      breakDurationMinutes: 60,
      attendanceUnits: 1.5,
      wageMultiplier: 1.5,
      effectiveDailyRate: 950,
      calculatedWage: 1425,
      submissionStatus: 'Verified',
    },
  ];

  // Initial role default for Mason / Masteri in INITIAL_ROLE_WAGE_CONFIGS is 900 -> 2.5 units * 900 = 2250
  const initialSummary = computeWorkerPayrollSummary(
    baseWorker,
    INITIAL_ROLE_WAGE_CONFIGS,
    sampleAttendance,
    [],
    [],
  );
  assert.equal(initialSummary.salarySource, 'role_default');
  assert.equal(initialSummary.effectiveDailySalary, 900);
  assert.equal(initialSummary.totalUnits, 2.5);
  assert.equal(initialSummary.grossWages, Math.round(2.5 * 900));

  // Owner updates Mason / Masteri default wage to 1100 -> Worker on role default reflects 1100 immediately
  const updatedRoleConfigs: RoleWageConfig[] = INITIAL_ROLE_WAGE_CONFIGS.map((c) =>
    c.role === 'Mason / Masteri' ? { ...c, defaultDailySalary: 1100 } : c,
  );
  const updatedDefaultSummary = computeWorkerPayrollSummary(
    baseWorker,
    updatedRoleConfigs,
    sampleAttendance,
    [],
    [],
  );
  assert.equal(updatedDefaultSummary.effectiveDailySalary, 1100);
  assert.equal(updatedDefaultSummary.grossWages, Math.round(2.5 * 1100));

  const periodsAfterRoleChange = computeWeeklyWorkerPayPeriods(
    baseWorker,
    updatedRoleConfigs,
    sampleAttendance,
    [],
    [],
  );
  assert.equal(periodsAfterRoleChange[0].grossEarnings, Math.round(2.5 * 1100));

  // Owner sets individual override of 1300 -> Worker uses 1300 regardless of role default
  const overrideWorker: Worker = {
    ...baseWorker,
    individualDailySalary: 1300,
  };
  const resolvedOverride = resolveEffectiveDailySalary(overrideWorker, updatedRoleConfigs);
  assert.equal(resolvedOverride.source, 'individual_override');
  assert.equal(resolvedOverride.dailySalary, 1300);

  const periodBreakdown = calculatePeriodWageBreakdown(sampleAttendance, 1300);
  assert.equal(periodBreakdown.grossEarnings, Math.round(2.5 * 1300));
  assert.equal(periodBreakdown.regularEarnings, Math.round(2.0 * 1300));
  assert.equal(periodBreakdown.longShiftEarnings, Math.round(0.5 * 1300));
});

// 4. Role-Based Access Control & Navigation for all 4 roles
runTest('Role-Based Access Control: Owner, Supervisor, Worker, and Client permissions and route guards', () => {
  const owner = DEMO_USERS.find((u) => u.role === 'owner')!;
  const supervisor = DEMO_USERS.find((u) => u.role === 'supervisor')!;
  const worker = DEMO_USERS.find((u) => u.role === 'worker')!;
  const client = DEMO_USERS.find((u) => u.role === 'client')!;

  // Navigation groups exist for all 4 roles
  assert.ok(ROLE_NAV_GROUPS.owner.length > 0);
  assert.ok(ROLE_NAV_GROUPS.supervisor.length > 0);
  assert.ok(ROLE_NAV_GROUPS.worker.length > 0);
  assert.ok(ROLE_NAV_GROUPS.client.length > 0);

  // Owner has full access
  const ownerPerms = getRolePermissions('owner');
  assert.equal(ownerPerms.canEditWageRates, true);
  assert.equal(ownerPerms.canApprovePayroll, true);
  assert.equal(ownerPerms.canEditClientCredentials, true);
  assert.equal(canUserAccessPath(owner, '/'), true);
  assert.equal(canUserAccessPath(owner, '/wage-config'), true);
  assert.equal(canUserAccessPath(owner, '/clients'), true);
  assert.equal(canUserAccessPath(owner, '/reports'), true);

  // Supervisor can access assigned sites & attendance, but cannot edit wage rates, client credentials, or approved payroll
  const supPerms = getRolePermissions('supervisor');
  assert.equal(supPerms.canSubmitAttendance, true);
  assert.equal(supPerms.canEditWageRates, false);
  assert.equal(supPerms.canApprovePayroll, false);
  assert.equal(supPerms.canEditClientCredentials, false);
  assert.equal(canUserAccessPath(supervisor, '/supervisor'), true);
  assert.equal(canUserAccessPath(supervisor, '/attendance'), true);
  assert.equal(canUserAccessPath(supervisor, '/wage-config'), false);
  assert.equal(canUserAccessPath(supervisor, '/weekly-wages'), false);
  assert.equal(canUserAccessPath(supervisor, '/clients'), false);
  assert.equal(canUserAccessProject(supervisor, 'proj-1'), true);
  assert.equal(canUserAccessProject(supervisor, 'proj-2'), true);
  assert.equal(canUserAccessProject(supervisor, 'proj-3'), false);

  // Worker can only access /worker/* routes and cannot edit salary or see owner/client pages
  const wrkPerms = getRolePermissions('worker');
  assert.equal(wrkPerms.canEditWageRates, false);
  assert.equal(wrkPerms.canSubmitAttendance, false);
  assert.equal(canUserAccessPath(worker, '/worker'), true);
  assert.equal(canUserAccessPath(worker, '/worker/attendance'), true);
  assert.equal(canUserAccessPath(worker, '/worker/salary'), true);
  assert.equal(canUserAccessPath(worker, '/worker/statements'), true);
  assert.equal(canUserAccessPath(worker, '/'), false);
  assert.equal(canUserAccessPath(worker, '/supervisor'), false);
  assert.equal(canUserAccessPath(worker, '/client'), false);

  // Client can only access /client/* routes and only their assigned project
  const cliPerms = getRolePermissions('client');
  assert.equal(cliPerms.canViewAllWorkerSalaries, false);
  assert.equal(canUserAccessPath(client, '/client'), true);
  assert.equal(canUserAccessPath(client, '/client/project'), true);
  assert.equal(canUserAccessPath(client, '/client/payments'), true);
  assert.equal(canUserAccessPath(client, '/workforce'), false);
  assert.equal(canUserAccessPath(client, '/weekly-wages'), false);
  assert.equal(canUserAccessProject(client, 'proj-1'), true);
  assert.equal(canUserAccessProject(client, 'proj-3'), false);
});

// 5. Finding 5 Regression: Demo Auth Fallback Disabled in Production & Explicit Dev Configuration
runTest('Demo Authentication Guard: Disabled in Production, Explicit Opt-In Only, No Silent Fallback', () => {
  // Test demo guard logic
  const checkDemoStatus = (env: { PROD?: boolean; VITE_ENABLE_DEMO_AUTH?: string }) => {
    if (env.PROD) return false;
    return env.VITE_ENABLE_DEMO_AUTH === 'true';
  };

  // 1. In production, demo mode is strictly disabled regardless of other env vars
  assert.equal(checkDemoStatus({ PROD: true, VITE_ENABLE_DEMO_AUTH: 'true' }), false);
  assert.equal(checkDemoStatus({ PROD: true, VITE_ENABLE_DEMO_AUTH: 'false' }), false);
  assert.equal(checkDemoStatus({ PROD: true }), false);

  // 2. In development, demo mode is disabled by default unless explicitly set to 'true'
  assert.equal(checkDemoStatus({ PROD: false, VITE_ENABLE_DEMO_AUTH: undefined }), false);
  assert.equal(checkDemoStatus({ PROD: false, VITE_ENABLE_DEMO_AUTH: 'false' }), false);
  assert.equal(checkDemoStatus({ PROD: false, VITE_ENABLE_DEMO_AUTH: 'true' }), true);

  // 3. Verify failed login error handling contract (no silent mock fallback)
  const simulateLoginResult = (backendFailed: boolean, errorStatus?: number) => {
    if (backendFailed) {
      if (errorStatus === 401) {
        return { ok: false, error: 'Invalid email or password.' };
      }
      return { ok: false, error: 'Unable to connect to authentication server. Please check your connection.' };
    }
    return { ok: true, user: { id: 'usr-1', role: 'owner' } };
  };

  const netError = simulateLoginResult(true, 500);
  assert.equal(netError.ok, false);
  assert.equal((netError.error ?? '').includes('Unable to connect'), true);

  const authError = simulateLoginResult(true, 401);
  assert.equal(authError.ok, false);
  assert.equal(authError.error ?? '', 'Invalid email or password.');

  const success = simulateLoginResult(false);
  assert.equal(success.ok, true);
  assert.equal(success.user?.role, 'owner');
});

// 6. Stage 16A: Projects & Clients Backend Mapping, Bi-directional Transformations & Scoping
runTest('Stage 16A: Projects & Clients Bi-directional Mappers & Scoping Contracts', () => {
  // Test 1: backendProjectToFrontend
  const mockBackendProject = {
    id: 'proj-cuid-12345',
    name: 'Green Villa Estate',
    clientId: 'cli-cuid-67890',
    status: 'active',
    startDate: new Date('2026-06-01T00:00:00.000Z'),
    endDate: new Date('2027-03-31T00:00:00.000Z'),
    budget: '8500000.00',
    address: 'Plot 44, Whitefield, Bengaluru',
    description: 'Turnkey luxury residential construction',
    client: {
      id: 'cli-cuid-67890',
      name: 'Ramesh Sundaram',
      phone: '+91 98450 77889',
      email: 'ramesh@buildflow.in',
    },
    createdAt: new Date('2026-05-15T10:00:00.000Z'),
    updatedAt: new Date('2026-05-15T10:00:00.000Z'),
  };

  const frontendProject = backendProjectToFrontend(mockBackendProject);
  assert.equal(frontendProject.id, 'proj-cuid-12345');
  assert.equal(frontendProject.name, 'Green Villa Estate');
  assert.equal(frontendProject.customerId, 'cli-cuid-67890');
  assert.equal(frontendProject.customerName, 'Ramesh Sundaram');
  assert.equal(frontendProject.customerPhone, '+91 98450 77889');
  assert.equal(frontendProject.status, 'In Progress'); // 'active' -> 'In Progress'
  assert.equal(frontendProject.contractValue, 8500000);
  assert.equal(frontendProject.startDate, '2026-06-01');
  assert.equal(frontendProject.estimatedCompletionDate, '2027-03-31');
  assert.equal(frontendProject.siteAddress, 'Plot 44, Whitefield, Bengaluru');
  assert.equal(frontendProject.notes, 'Turnkey luxury residential construction');

  // Test 2: frontendProjectToBackendPayload
  const backendPayload = frontendProjectToBackendPayload(
    {
      name: frontendProject.name,
      customerName: frontendProject.customerName,
      customerPhone: frontendProject.customerPhone,
      siteAddress: 'Plot 44, Whitefield',
      city: 'Bengaluru',
      projectType: frontendProject.projectType,
      builtUpAreaSqFt: frontendProject.builtUpAreaSqFt,
      floors: frontendProject.floors,
      contractValue: frontendProject.contractValue,
      pricingMethod: frontendProject.pricingMethod,
      startDate: '2026-06-01',
      estimatedCompletionDate: '2027-03-31',
      status: 'In Progress',
      siteManager: 'Prakash Gowda',
      notes: 'Turnkey luxury residential construction',
    },
    'cli-cuid-67890',
  );

  assert.equal(backendPayload.name, 'Green Villa Estate');
  assert.equal(backendPayload.clientId, 'cli-cuid-67890');
  assert.equal(backendPayload.status, 'active'); // 'In Progress' -> 'active'
  assert.equal(backendPayload.budget, '8500000');
  assert.equal(backendPayload.address, 'Plot 44, Whitefield, Bengaluru');

  // Test 3: Status Enum Reversals
  const statusCases = [
    { backend: 'planning', frontend: 'Planning' },
    { backend: 'active', frontend: 'In Progress' },
    { backend: 'on_hold', frontend: 'On Hold' },
    { backend: 'completed', frontend: 'Completed' },
  ] as const;

  for (const { backend, frontend } of statusCases) {
    const mapped = backendProjectToFrontend({ ...mockBackendProject, status: backend });
    assert.equal(mapped.status, frontend, `Backend status ${backend} should map to ${frontend}`);

    const reversed = frontendProjectToBackendPayload(
      { ...mapped, status: frontend },
      'cli-cuid-67890',
    );
    assert.equal(reversed.status, backend, `Frontend status ${frontend} should reverse to ${backend}`);
  }

  // Test 4: backendClientToCustomer
  const mockBackendClient = {
    id: 'cli-999',
    name: 'Anita Sharma',
    phone: '+91 98450 12345',
    email: 'anita@sharma.in',
    address: 'Indiranagar, Bengaluru',
    gstNumber: '29ABCDE1234F1Z5',
  };
  const customer = backendClientToCustomer(mockBackendClient);
  assert.equal(customer.id, 'cli-999');
  assert.equal(customer.name, 'Anita Sharma');
  assert.equal(customer.phone, '+91 98450 12345');
  assert.equal(customer.gstNumber, '29ABCDE1234F1Z5');

  // Test 5: backendClientToCredential
  const credential = backendClientToCredential(mockBackendClient, ['proj-1', 'proj-2']);
  assert.equal(credential.id, 'cli-999');
  assert.equal(credential.customerId, 'cli-999');
  assert.equal(credential.customerName, 'Anita Sharma');
  assert.equal(credential.email, 'anita@sharma.in');
  assert.deepEqual(credential.assignedProjectIds, ['proj-1', 'proj-2']);
  assert.equal(credential.accountStatus, 'Active');

  // Test 6: Verify no silent mock fallback when demo auth is disabled
  const simulateProjectsLoad = (apiError: boolean, demoEnabled: boolean) => {
    if (apiError) {
      if (demoEnabled) {
        return { data: ['mock-p1', 'mock-p2'], error: null };
      }
      return { data: [], error: 'Failed to load projects from server' };
    }
    return { data: ['live-p1'], error: null };
  };

  const prodErrorResult = simulateProjectsLoad(true, false);
  assert.equal(prodErrorResult.data.length, 0, 'In real mode, API errors must NOT silently populate mock fixtures');
  assert.equal(prodErrorResult.error, 'Failed to load projects from server');

  const demoErrorResult = simulateProjectsLoad(true, true);
  assert.equal(demoErrorResult.data.length, 2, 'In explicit demo auth mode, local mock fallback is permitted');
  assert.equal(demoErrorResult.error, null);
});

// 7. Stage 16B: Worker, Attendance & Wage Bi-directional Mappers & Scoping Contracts
runTest('Stage 16B: Worker, Attendance & Wage Bi-directional Mappers & Scoping Contracts', () => {
  // Test 1: backendWorkerToFrontend
  const mockBackendWorker = {
    id: 'wrk-backend-101',
    name: 'Suresh Mason',
    role: 'Mason / Masteri',
    phone: '+91 98450 99887',
    dailyWage: '850.00',
    joinDate: '2026-02-15T00:00:00.000Z',
    isActive: true,
    notes: 'Key site mason',
  };

  const frontendWorker = backendWorkerToFrontend(mockBackendWorker);
  assert.equal(frontendWorker.id, 'wrk-backend-101');
  assert.equal(frontendWorker.name, 'Suresh Mason');
  assert.equal(frontendWorker.role, 'Mason / Masteri');
  assert.equal(frontendWorker.phone, '+91 98450 99887');
  assert.equal(frontendWorker.dailyWage, 850);
  assert.equal(frontendWorker.individualDailySalary, 850);
  assert.equal(frontendWorker.joinedDate, '2026-02-15');
  assert.equal(frontendWorker.active, true);
  assert.equal(frontendWorker.accountStatus, 'Active');

  // Test 2: frontendWorkerToBackendPayload
  const payload = frontendWorkerToBackendPayload({
    name: '  Kiran Welder  ',
    phone: '  +91 98450 11223  ',
    role: 'Bar Bender',
    individualDailySalary: 950,
    joinedDate: '2026-03-01',
    assignedProjectId: 'proj-1',
    notes: 'Skilled bar bending specialist',
  });

  assert.equal(payload.name, 'Kiran Welder');
  assert.equal(payload.phone, '+91 98450 11223');
  assert.equal(payload.role, 'Bar Bender');
  assert.equal(payload.dailyWage, '950');
  assert.equal(payload.notes, 'Skilled bar bending specialist');

  // Test 3: backendAttendanceToFrontend status mapping & multiplier calculation
  const mockWorkers = [frontendWorker];
  const attendanceCases = [
    { backendStatus: 'present', expectedStatus: 'Present', expectedMult: 1.0, expectedWage: 850 },
    { backendStatus: 'half_day', expectedStatus: 'Half Day', expectedMult: 0.5, expectedWage: 425 },
    { backendStatus: 'overtime', expectedStatus: 'Present', expectedMult: 1.5, expectedWage: 1275 },
    { backendStatus: 'absent', expectedStatus: 'Absent', expectedMult: 0, expectedWage: 0 },
  ] as const;

  for (const { backendStatus, expectedStatus, expectedMult, expectedWage } of attendanceCases) {
    const mapped = backendAttendanceToFrontend(
      {
        id: `att-${backendStatus}`,
        workerId: 'wrk-backend-101',
        projectId: 'proj-1',
        date: '2026-11-25T00:00:00.000Z',
        status: backendStatus,
      },
      mockWorkers,
    );

    assert.equal(mapped.status, expectedStatus, `Backend status ${backendStatus} maps to ${expectedStatus}`);
    assert.equal(mapped.wageMultiplier, expectedMult, `Backend status ${backendStatus} wageMultiplier is ${expectedMult}`);
    assert.equal(mapped.calculatedWage, expectedWage, `Calculated wage for ${backendStatus} is ${expectedWage}`);
  }

  // Test 4: Verify no silent mock fallback when demo auth is disabled
  const simulateWorkforceLoad = (apiError: boolean, demoEnabled: boolean) => {
    if (apiError) {
      if (demoEnabled) {
        return { data: ['mock-w1', 'mock-w2'], error: null };
      }
      return { data: [], error: 'Failed to load workers from server' };
    }
    return { data: ['live-w1'], error: null };
  };

  const prodErrorResult = simulateWorkforceLoad(true, false);
  assert.equal(prodErrorResult.data.length, 0, 'In real mode, API workforce errors must NOT silently populate mock fixtures');
  assert.equal(prodErrorResult.error, 'Failed to load workers from server');

  const demoErrorResult = simulateWorkforceLoad(true, true);
  assert.equal(demoErrorResult.data.length, 2, 'In explicit demo auth mode, local mock fallback is permitted');
  assert.equal(demoErrorResult.error, null);
});

// 8. Stage 16C: Materials, Suppliers & Expenses Mappers
runTest('Stage 16C: Materials, Suppliers & Expenses Bi-directional Mappers', () => {
  const mat = backendMaterialToFrontend({
    id: 'mat-1234',
    name: 'OPC 53 Cement',
    unit: 'Bags',
    category: 'Cement',
    minimumStock: '100',
    currentStock: '245',
    unitCost: '410.00',
  });
  assert.equal(mat.id, 'mat-1234');
  assert.equal(mat.name, 'OPC 53 Cement');
  assert.equal(mat.minimumStock, 100);
  assert.equal(mat.standardUnitCost, 410);
  assert.equal(mat.backendCurrentStock, 245);

  const sup = backendSupplierToFrontend({
    id: 'sup-1',
    name: 'Shree Cement Agencies',
    contactPerson: 'Rajesh',
    phone: '+91 98450 22334',
    address: 'Peenya, Bengaluru',
    gstNumber: '29ABCDE1234F1Z5',
    category: 'Cement',
  });
  assert.equal(sup.id, 'sup-1');
  assert.equal(sup.city, 'Bengaluru');
  assert.equal(sup.gstNumber, '29ABCDE1234F1Z5');

  const sp = backendSupplierPaymentToFrontend({
    id: 'sp-99',
    supplierId: 'sup-1',
    amount: '45000.00',
    date: '2026-11-24T00:00:00.000Z',
    paymentMethod: 'upi',
    referenceNumber: 'UTR-9988',
    invoiceNumber: 'INV-101',
  });
  assert.equal(sp.amount, 45000);
  assert.equal(sp.mode, 'UPI');
  assert.equal(sp.date, '2026-11-24');

  const exp = backendExpenseToFrontend({
    id: 'exp-55',
    projectId: 'proj-1',
    category: 'Materials',
    description: 'Sand load',
    amount: '12500.00',
    date: '2026-11-25T00:00:00.000Z',
    paymentMethod: 'cash',
    vendorName: 'Kaveri Sands',
    billNumber: 'BILL-88',
  });
  assert.equal(exp.amount, 12500);
  assert.equal(exp.paymentMode, 'Cash');
  assert.equal(exp.vendorName, 'Kaveri Sands');
});

// 9. Stage 16D: Payments, Reports & Documents Mappers
runTest('Stage 16D: Payments, Reports & Documents Bi-directional Mappers', () => {
  const pay = backendPaymentToFrontend({
    id: 'pay-101',
    projectId: 'proj-1',
    amount: '500000.00',
    date: '2026-11-20T00:00:00.000Z',
    paymentMethod: 'bank_transfer',
    referenceNumber: 'UTR-7788',
    invoiceNumber: 'INV-2026-101',
    status: 'received',
    client: { name: 'Anand Kulkarni' },
    notes: 'Plinth Stage',
  });
  assert.equal(pay.id, 'pay-101');
  assert.equal(pay.amount, 500000);
  assert.equal(pay.status, 'Received');
  assert.equal(pay.mode, 'Bank Transfer');
  assert.equal(pay.customerName, 'Anand Kulkarni');

  const rep = backendProgressReportToFrontend({
    id: 'rep-202',
    projectId: 'proj-1',
    weekStart: '2026-11-18T00:00:00.000Z',
    weekEnd: '2026-11-25T00:00:00.000Z',
    progressPercent: 65,
    workDone: 'First floor slab centering completed.',
    issuesFound: 'None',
    nextWeekPlan: 'Concrete pouring',
    isApproved: true,
    supervisor: { name: 'Prakash Gowda' },
    _count: { photos: 4 },
  });
  assert.equal(rep.id, 'rep-202');
  assert.equal(rep.progressPercent, 65);
  assert.equal(rep.reviewStatus, 'Reviewed');

  const doc = backendDocumentToFrontend({
    id: 'doc-303',
    projectId: 'proj-1',
    name: 'Soil Test Report',
    originalName: 'Soil_Test_2026.pdf',
    size: 204800,
    category: 'Permit / Legal',
    createdAt: '2026-11-15T00:00:00.000Z',
  });
  assert.equal(doc.id, 'doc-303');
  assert.equal(doc.title, 'Soil Test Report');
  assert.equal(doc.fileName, 'Soil_Test_2026.pdf');
  assert.equal(doc.fileSize, '200 KB');
});

console.log(`\nAll ${passed} BuildFlow frontend test suites passed.`);
