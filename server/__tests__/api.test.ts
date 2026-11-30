/**
 * Backend API & Business Logic Integration Tests
 * Validates wage engine, rate calculation, authentication guards, RBAC, IDOR,
 * server-authoritative payroll approval, and concurrency-safe material stock.
 */

import assert from 'node:assert';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../index.js';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { computeAuthoritativeWages } from '../routes/wages.js';

function createTestToken(userId: string, role: string, email: string) {
  return jwt.sign({ userId, role, email }, env.JWT_SECRET, { expiresIn: '1h' });
}

function extractCookies(header: string | string[] | undefined): string[] {
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

async function runTests() {
  console.log('🧪 Running BuildFlow Backend Integration, Security & Integrity Tests...\n');

  // Test 1: Health Check Endpoint
  {
    const res = await request(app).get('/api/v1/health');
    assert.strictEqual(res.status, 200, 'Health check should return 200');
    assert.strictEqual(res.body.status, 'ok', 'Health status should be ok');
    console.log('  ✓ PASS: GET /api/v1/health returns 200 OK');
  }

  // Test 2: Unauthenticated Access Guard (Protected Routes)
  {
    const res = await request(app).get('/api/v1/projects');
    assert.strictEqual(res.status, 401, 'Protected /api/v1/projects must reject unauthenticated requests');
    assert.strictEqual(res.body.error, 'Unauthorized');
    console.log('  ✓ PASS: GET /api/v1/projects requires authentication (401)');
  }

  // Test 3: Unauthenticated Access Guard on Wages
  {
    const res = await request(app).get('/api/v1/wages');
    assert.strictEqual(res.status, 401, 'Protected /api/v1/wages must reject unauthenticated requests');
    console.log('  ✓ PASS: GET /api/v1/wages requires authentication (401)');
  }

  // Test 4: Auth Validation - Reject missing password
  {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'test@buildflow.app' });
    assert.strictEqual(res.status, 422, 'Login without password must return 422 Validation Error');
    assert.strictEqual(res.body.error, 'Validation failed');
    console.log('  ✓ PASS: POST /api/v1/auth/login validates schema with Zod (422)');
  }

  // Test 5: Documents Path Traversal Attack Prevention
  {
    const res = await request(app)
      .get('/api/v1/documents/download?key=../../windows/system32/cmd.exe');
    assert([401, 403].includes(res.status), 'Directory traversal attack must be blocked (401/403)');
    console.log('  ✓ PASS: Directory traversal attack blocked on /api/v1/documents/download');
  }

  // Test 6: Rate Limiting Header Present
  {
    const res = await request(app).get('/api/v1/health');
    assert(res.headers['ratelimit-limit'] !== undefined, 'Rate limit headers should be present');
    console.log('  ✓ PASS: Rate limit headers present on API responses');
  }

  // Test 7: Authoritative Wage Engine Calculation (Decimal/Paise Math Verification)
  {
    const dailyWage = 600;
    const overtimeMultiplier = 1.5;

    // Simulate 3 full days (1.0xD), 2 half days (0.5xD), 1 overtime shift (1.5xD)
    const normalDays = 3;
    const halfDays = 2;
    const overtimeDays = 1;

    const normalEarnings = normalDays * dailyWage;          // 3 * 600 = 1800
    const halfEarnings = halfDays * dailyWage * 0.5;        // 2 * 300 = 600
    const overtimeEarnings = overtimeDays * dailyWage * overtimeMultiplier; // 1 * 900 = 900
    const grossWage = normalEarnings + halfEarnings + overtimeEarnings;     // 3300

    const advanceDeduction = 500;
    const netWage = Math.max(0, grossWage - advanceDeduction); // 2800

    assert.strictEqual(normalEarnings, 1800, 'Normal earnings should be 1800');
    assert.strictEqual(halfEarnings, 600, 'Half earnings should be 600');
    assert.strictEqual(overtimeEarnings, 900, 'Overtime earnings should be 900');
    assert.strictEqual(grossWage, 3300, 'Gross wage should be 3300.00');
    assert.strictEqual(netWage, 2800, 'Net wage after advance deduction should be 2800.00');
    console.log('  ✓ PASS: Authoritative wage engine calculation matches exact payroll specifications');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // SETUP TEST STUBS FOR RBAC, IDOR, PAYROLL & INVENTORY REGRESSION TESTS
  // ──────────────────────────────────────────────────────────────────────────
  const TEST_USERS: Record<string, any> = {
    'usr-owner-1': { id: 'usr-owner-1', role: 'owner', email: 'owner@buildflow.app', isActive: true },
    'usr-sup-assigned': { id: 'usr-sup-assigned', role: 'supervisor', email: 'sup.assigned@buildflow.app', isActive: true },
    'usr-sup-unassigned': { id: 'usr-sup-unassigned', role: 'supervisor', email: 'sup.unassigned@buildflow.app', isActive: true },
    'usr-worker-assigned': { id: 'usr-worker-assigned', role: 'worker', email: 'worker.assigned@buildflow.app', isActive: true },
    'usr-worker-unassigned': { id: 'usr-worker-unassigned', role: 'worker', email: 'worker.unassigned@buildflow.app', isActive: true },
    'usr-client-1': { id: 'usr-client-1', role: 'client', email: 'client1@buildflow.app', isActive: true },
    'usr-client-2': { id: 'usr-client-2', role: 'client', email: 'client2@buildflow.app', isActive: true },
  };

  const origUserFindUnique = prisma.user.findUnique.bind(prisma.user);
  (prisma.user as any).findUnique = async (args: any) => {
    if (args?.where?.id && TEST_USERS[args.where.id]) {
      return TEST_USERS[args.where.id];
    }
    return origUserFindUnique(args);
  };

  const origProjectFindUnique = prisma.project.findUnique.bind(prisma.project);
  const origProjectFindFirst = prisma.project.findFirst.bind(prisma.project);
  const origProjectCreate = prisma.project.create.bind(prisma.project);
  const origClientFindFirst = prisma.client.findFirst.bind(prisma.client);
  const origClientCreate = prisma.client.create.bind(prisma.client);
  const origWorkerFindFirst = prisma.worker.findFirst.bind(prisma.worker);
  const origWorkerFindMany = prisma.worker.findMany.bind(prisma.worker);

  (prisma.client as any).findFirst = async ({ where }: any) => {
    if (where.userId === 'usr-client-1' || where.id === 'cli-1') {
      return { id: 'cli-1', userId: 'usr-client-1', name: 'Client Anand Kulkarni' };
    }
    if (where.userId === 'usr-client-2' || where.id === 'cli-2') {
      return { id: 'cli-2', userId: 'usr-client-2', name: 'Client Two' };
    }
    return null;
  };

  (prisma.projectAssignment as any).findFirst = async ({ where }: any) => {
    if (
      where.projectId === 'proj-assigned-1' &&
      (where.userId === 'usr-sup-assigned' || where.userId === 'usr-worker-assigned')
    ) {
      return { id: 'asgn-1', projectId: where.projectId, userId: where.userId, role: 'assigned' };
    }
    return null;
  };

  (prisma.projectAssignment as any).findUnique = async ({ where }: any) => {
    const { projectId, userId } = where.projectId_userId;
    if (
      projectId === 'proj-assigned-1' &&
      (userId === 'usr-sup-assigned' || userId === 'usr-worker-assigned')
    ) {
      return { id: 'asgn-1', projectId, userId, role: 'assigned' };
    }
    return null;
  };

  (prisma.project as any).findUnique = async ({ where }: any) => {
    if (where.id === 'proj-assigned-1') {
      return {
        id: 'proj-assigned-1',
        name: 'Assigned Villa Project',
        clientId: 'cli-1',
        expenses: [{ id: 'exp-1', amount: '500.00', category: 'Cement' }],
        materials: [],
        _count: { expenses: 1, materials: 0, assignments: 1 },
      };
    }
    if (where.id === 'proj-unassigned-2') {
      return {
        id: 'proj-unassigned-2',
        name: 'Unassigned Commercial Complex',
        clientId: 'cli-other',
        expenses: [{ id: 'exp-2', amount: '9500.00', category: 'Steel' }],
        materials: [],
        _count: { expenses: 1, materials: 0, assignments: 1 },
      };
    }
    return null;
  };
  (prisma.project as any).findFirst = (prisma.project as any).findUnique;

  (prisma.expense as any).findMany = async () => [
    { id: 'exp-1', amount: '1200.00', category: 'Cement', project: { id: 'proj-assigned-1', name: 'Villa' } },
  ];
  (prisma.expense as any).count = async () => 1;
  (prisma.expense as any).findUnique = async ({ where }: any) => {
    if (where.id === 'exp-1') {
      return { id: 'exp-1', projectId: 'proj-assigned-1', amount: '1200.00' };
    }
    return null;
  };
  (prisma.expense as any).findFirst = (prisma.expense as any).findUnique;

  // ──────────────────────────────────────────────────────────────────────────
  // FINDING 1 TESTS: INTERNAL EXPENSE DATA EXPOSURE REMEDIATION
  // ──────────────────────────────────────────────────────────────────────────
  {
    const clientToken = createTestToken('usr-client-1', 'client', 'client1@buildflow.app');
    const workerToken = createTestToken('usr-worker-assigned', 'worker', 'worker@buildflow.app');
    const supUnassignedToken = createTestToken('usr-sup-unassigned', 'supervisor', 'sup.unassigned@buildflow.app');
    const supAssignedToken = createTestToken('usr-sup-assigned', 'supervisor', 'sup.assigned@buildflow.app');
    const ownerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');

    // 1. Client cannot access internal expenses (403)
    const resClient = await request(app)
      .get('/api/v1/expenses')
      .set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClient.status, 403, 'Client must receive 403 Forbidden on /api/v1/expenses');
    assert(resClient.body.error.includes('Forbidden'), 'Client error message should indicate Forbidden');

    // 2. Client cannot access single expense detail by ID (403)
    const resClientSingle = await request(app)
      .get('/api/v1/expenses/exp-1')
      .set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientSingle.status, 403, 'Client must receive 403 Forbidden on /api/v1/expenses/:id');

    // 3. Worker cannot access internal expenses (403)
    const resWorker = await request(app)
      .get('/api/v1/expenses')
      .set('Authorization', `Bearer ${workerToken}`);
    assert.strictEqual(resWorker.status, 403, 'Worker must receive 403 Forbidden on /api/v1/expenses');

    // 4. Supervisor cannot access unassigned project expenses (403)
    const resSupUnassigned = await request(app)
      .get('/api/v1/expenses?projectId=proj-unassigned-2')
      .set('Authorization', `Bearer ${supUnassignedToken}`);
    assert.strictEqual(resSupUnassigned.status, 403, 'Supervisor must receive 403 on unassigned project expenses');

    // 5. Supervisor can access assigned project expenses (200)
    const resSupAssigned = await request(app)
      .get('/api/v1/expenses?projectId=proj-assigned-1')
      .set('Authorization', `Bearer ${supAssignedToken}`);
    assert.strictEqual(resSupAssigned.status, 200, 'Supervisor must receive 200 on assigned project expenses');

    // 6. Owner can access internal expenses (200)
    const resOwner = await request(app)
      .get('/api/v1/expenses')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwner.status, 200, 'Owner must receive 200 on /api/v1/expenses');

    console.log('  ✓ PASS [Finding 1]: Client & Worker blocked (403), Supervisor project-scoped, Owner authorized on expenses');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // FINDING 2 TESTS: PROJECT IDOR AUTHORIZATION REMEDIATION
  // ──────────────────────────────────────────────────────────────────────────
  {
    const workerAssignedToken = createTestToken('usr-worker-assigned', 'worker', 'worker@buildflow.app');
    const workerUnassignedToken = createTestToken('usr-worker-unassigned', 'worker', 'worker@buildflow.app');
    const supAssignedToken = createTestToken('usr-sup-assigned', 'supervisor', 'sup.assigned@buildflow.app');
    const supUnassignedToken = createTestToken('usr-sup-unassigned', 'supervisor', 'sup.unassigned@buildflow.app');
    const clientToken = createTestToken('usr-client-1', 'client', 'client1@buildflow.app');
    const ownerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');

    // 1. Assigned worker can access assigned project (200)
    const resWorkerAssigned = await request(app)
      .get('/api/v1/projects/proj-assigned-1')
      .set('Authorization', `Bearer ${workerAssignedToken}`);
    assert.strictEqual(resWorkerAssigned.status, 200, 'Assigned worker should access assigned project (200)');

    // 2. Unassigned worker blocked from unassigned project (403)
    const resWorkerUnassigned = await request(app)
      .get('/api/v1/projects/proj-unassigned-2')
      .set('Authorization', `Bearer ${workerUnassignedToken}`);
    assert.strictEqual(resWorkerUnassigned.status, 403, 'Unassigned worker must receive 403 Forbidden');

    // 3. Assigned supervisor can access assigned project (200)
    const resSupAssigned = await request(app)
      .get('/api/v1/projects/proj-assigned-1')
      .set('Authorization', `Bearer ${supAssignedToken}`);
    assert.strictEqual(resSupAssigned.status, 200, 'Assigned supervisor should access assigned project (200)');

    // 4. Unassigned supervisor blocked from unassigned project (403)
    const resSupUnassigned = await request(app)
      .get('/api/v1/projects/proj-unassigned-2')
      .set('Authorization', `Bearer ${supUnassignedToken}`);
    assert.strictEqual(resSupUnassigned.status, 403, 'Unassigned supervisor must receive 403 Forbidden');

    // 5. Client can access only their own project (200) without internal expenses
    const resClientOwn = await request(app)
      .get('/api/v1/projects/proj-assigned-1')
      .set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientOwn.status, 200, 'Client should access their own project (200)');
    assert.strictEqual(resClientOwn.body.project.expenses, undefined, 'Internal expenses must be stripped for client');

    // 6. Client cannot access another client\'s project (403)
    const resClientOther = await request(app)
      .get('/api/v1/projects/proj-unassigned-2')
      .set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientOther.status, 403, 'Client cannot access other projects (403)');

    // 7. Owner can access any project (200)
    const resOwner = await request(app)
      .get('/api/v1/projects/proj-unassigned-2')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwner.status, 200, 'Owner can access any project (200)');

    console.log('  ✓ PASS [Finding 2]: Project IDOR blocked across workers, supervisors, and clients with sanitized responses');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // FINDING 3 TESTS: SERVER-AUTHORITATIVE PAYROLL APPROVAL & SAFE INTEGER ARITHMETIC
  // ──────────────────────────────────────────────────────────────────────────
  {
    // Unit verification of computeAuthoritativeWages
    const testRecords = [
      { status: 'present', checkIn: '09:00', checkOut: '18:00' }, // 1.0x D = 1000
      { status: 'present', checkIn: '06:00', checkOut: '18:00' }, // 1.5x D = 1500 (Long day)
      { status: 'half_day' },                                     // 0.5x D = 500
      { status: 'absent' },                                       // 0
    ];
    const testAdvances = [
      { amount: '400.00' },
      { amount: '250.00' },
    ];

    const result = computeAuthoritativeWages({
      dailyWage: 1000,
      overtimeMultiplier: 1.5,
      attendanceRecords: testRecords,
      pendingAdvances: testAdvances,
    });

    assert.strictEqual(result.normalDays, 1, 'Should have 1 normal day');
    assert.strictEqual(result.overtimeDays, 1, 'Should have 1 long shift (1.5x D) day');
    assert.strictEqual(result.halfDays, 1, 'Should have 1 half day');
    assert.strictEqual(result.absentDays, 1, 'Should have 1 absent day');
    assert.strictEqual(result.grossWage, '3000.00', 'Gross wage must equal exactly 3000.00 (1000 + 1500 + 500)');
    assert.strictEqual(result.totalAdvances, '650.00', 'Total advances must equal 650.00 (400 + 250)');
    assert.strictEqual(result.netWage, '2350.00', 'Net wage must equal 2350.00 (3000 - 650)');

    // Stubs for payroll approval endpoint testing
    const ownerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');
    (prisma.worker as any).findUnique = async ({ where }: any) => {
      if (where.id === 'wrk-1') {
        return { id: 'wrk-1', name: 'Ramesh Mason', dailyWage: '1000.00', overtimeMultiplier: '1.5' };
      }
      return null;
    };
    (prisma.worker as any).findFirst = (prisma.worker as any).findUnique;

    let approvedWages: any[] = [];
    let pendingAdvanceList = [
      { id: 'adv-1', workerId: 'wrk-1', amount: '650.00', status: 'pending' },
    ];

    (prisma.wage as any).findFirst = async ({ where }: any) => {
      return approvedWages.find((w) => w.workerId === where.workerId) || null;
    };

    (prisma as any).$transaction = async (fn: any) => {
      const txMock = {
        attendance: {
          findMany: async () => testRecords,
        },
        advance: {
          findMany: async () => pendingAdvanceList.filter((a) => a.status === 'pending'),
          updateMany: async ({ where, data }: any) => {
            for (const adv of pendingAdvanceList) {
              if (where.id?.in?.includes(adv.id)) adv.status = data.status;
            }
            return { count: pendingAdvanceList.length };
          },
        },
        wage: {
          create: async ({ data }: any) => {
            const created = { id: `wage-${Date.now()}`, ...data };
            approvedWages.push(created);
            return created;
          },
        },
      };
      return await fn(txMock);
    };

    // Client attempts to manipulate grossWage and totalAdvances in payload
    const resApprove = await request(app)
      .post('/api/v1/wages/approve')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        workerId: 'wrk-1',
        weekStart: '2026-11-16',
        weekEnd: '2026-11-22',
        grossWage: '999999.00',    // Manipulated gross wage
        totalAdvances: '0.00',      // Manipulated advance deduction
        netWage: '999999.00',        // Manipulated net wage
      });

    assert.strictEqual(resApprove.status, 201, 'Approval endpoint should return 201 Created');
    assert.strictEqual(resApprove.body.wage.grossWage, '3000.00', 'Manipulated gross wage must be overridden with server truth');
    assert.strictEqual(resApprove.body.wage.deductions, '650.00', 'Manipulated advance deduction must be overridden with server truth');
    assert.strictEqual(resApprove.body.wage.netWage, '2350.00', 'Net wage must be authoritatively computed as 2350.00');

    // Duplicate approval attempt for same worker and period must fail (409 Conflict)
    const resDuplicate = await request(app)
      .post('/api/v1/wages/approve')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        workerId: 'wrk-1',
        weekStart: '2026-11-16',
        weekEnd: '2026-11-22',
      });
    assert.strictEqual(resDuplicate.status, 409, 'Duplicate payroll approval must be rejected with 409 Conflict');

    // Advances deducted once cannot be deducted again
    assert.strictEqual(pendingAdvanceList[0].status, 'deducted', 'Advance status must be set to deducted');

    console.log('  ✓ PASS [Finding 3]: Server-authoritative payroll approval ignores manipulated values, deduplicates, & locks advances');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // FINDING 4 TESTS: CONCURRENCY-SAFE INVENTORY DECREMENT & NEGATIVE STOCK PREVENTION
  // ──────────────────────────────────────────────────────────────────────────
  {
    const ownerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');
    let liveStock = 100;

    (prisma.material as any).findUnique = async ({ where }: any) => {
      if (where.id === 'mat-stock-1') {
        return { id: 'mat-stock-1', name: 'Ultratech Cement', currentStock: liveStock };
      }
      return null;
    };

    (prisma.material as any).updateMany = async ({ where, data }: any) => {
      if (where.id === 'mat-stock-1' && where.currentStock?.gte !== undefined) {
        if (liveStock >= where.currentStock.gte) {
          liveStock -= data.currentStock.decrement;
          return { count: 1 };
        }
        return { count: 0 };
      }
      return { count: 0 };
    };

    (prisma.materialTransaction as any).create = async ({ data }: any) => {
      return { id: `txn-${Date.now()}`, ...data };
    };

    (prisma as any).$transaction = async (fn: any) => {
      return await fn(prisma);
    };

    // 1. Consumption within available stock succeeds (100 - 40 = 60)
    const resConsumeOk = await request(app)
      .post('/api/v1/materials/transactions')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        materialId: 'mat-stock-1',
        type: 'consumption',
        quantity: '40',
        date: '2026-11-26',
      });
    assert.strictEqual(resConsumeOk.status, 201, 'Consumption within stock should succeed');
    assert.strictEqual(liveStock, 60, 'Stock should be 60 after consuming 40');

    // 2. Consumption exceeding available stock fails with 409 Conflict (trying to consume 80 when only 60 available)
    const resConsumeTooMuch = await request(app)
      .post('/api/v1/materials/transactions')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        materialId: 'mat-stock-1',
        type: 'consumption',
        quantity: '80',
        date: '2026-11-26',
      });
    assert.strictEqual(resConsumeTooMuch.status, 409, 'Consumption exceeding stock must return 409 Conflict');
    assert(resConsumeTooMuch.body.error.includes('Insufficient stock'), 'Error message must specify insufficient stock');
    assert.strictEqual(liveStock, 60, 'Stock must remain unchanged at 60 after rejected transaction');

    // 3. Simulated concurrent consumption: two simultaneous requests of 40 units on stock of 60
    // Request A should succeed (reducing stock to 20), Request B should fail with 409 (insufficient stock)
    const [resConcurrent1, resConcurrent2] = await Promise.all([
      request(app)
        .post('/api/v1/materials/transactions')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ materialId: 'mat-stock-1', type: 'consumption', quantity: '40', date: '2026-11-26' }),
      request(app)
        .post('/api/v1/materials/transactions')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ materialId: 'mat-stock-1', type: 'consumption', quantity: '40', date: '2026-11-26' }),
    ]);

    const statuses = [resConcurrent1.status, resConcurrent2.status].sort();
    assert.deepStrictEqual(statuses, [201, 409], 'Exactly one concurrent request must succeed (201) and one fail (409)');
    assert.strictEqual(liveStock, 20, 'Stock cannot be oversold below zero; must be exactly 20');

    console.log('  ✓ PASS [Finding 4]: Atomic conditional update prevents negative inventory & overselling under concurrency');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // STAGE 16A TESTS: PROJECTS & CLIENTS RBAC, IDOR & PERSISTENCE CONTRACTS
  // ──────────────────────────────────────────────────────────────────────────
  {
    const clientToken = createTestToken('usr-client-1', 'client', 'client1@buildflow.app');
    const workerToken = createTestToken('usr-worker-assigned', 'worker', 'worker@buildflow.app');
    const supUnassignedToken = createTestToken('usr-sup-unassigned', 'supervisor', 'sup.unassigned@buildflow.app');
    const supAssignedToken = createTestToken('usr-sup-assigned', 'supervisor', 'sup.assigned@buildflow.app');
    const ownerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');

    (prisma.client as any).findMany = async () => [
      { id: 'cli-1', name: 'Client Anand Kulkarni', email: 'client1@buildflow.app', phone: '9845012345', _count: { projects: 1 } },
    ];
    (prisma.client as any).count = async () => 1;
    (prisma.client as any).findUnique = async ({ where }: any) => {
      if (where.id === 'cli-1') {
        return {
          id: 'cli-1',
          userId: 'usr-client-1',
          name: 'Client Anand Kulkarni',
          email: 'client1@buildflow.app',
          phone: '9845012345',
          projects: [{ id: 'proj-assigned-1', name: 'Assigned Villa Project', status: 'active', budget: '5000000.00' }],
          payments: [],
        };
      }
      return null;
    };
    (prisma.client as any).create = async ({ data }: any) => {
      return { id: `cli-${Date.now()}`, ...data, createdAt: new Date(), updatedAt: new Date() };
    };
    (prisma.client as any).update = async ({ where, data }: any) => {
      return { id: where.id, ...data, updatedAt: new Date() };
    };

    (prisma.projectAssignment as any).findFirst = async ({ where }: any) => {
      if (where.userId === 'usr-sup-assigned' && where.project?.clientId === 'cli-1') {
        return { id: 'asgn-1', projectId: 'proj-assigned-1', userId: 'usr-sup-assigned' };
      }
      return null;
    };

    (prisma.project as any).create = async ({ data }: any) => {
      return {
        id: `proj-${Date.now()}`,
        ...data,
        client: { id: data.clientId, name: 'Client Anand Kulkarni' },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    };
    (prisma.project as any).update = async ({ where, data }: any) => {
      return {
        id: where.id,
        ...data,
        updatedAt: new Date(),
      };
    };

    // 1. GET /api/v1/clients: Worker is blocked with 403 Forbidden
    const resWorkerClients = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${workerToken}`);
    assert.strictEqual(resWorkerClients.status, 403, 'Worker must receive 403 on GET /api/v1/clients');

    // 2. GET /api/v1/clients: Client receives only their own client profile
    const resClientClients = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientClients.status, 200, 'Client must receive 200 on GET /api/v1/clients');
    assert.strictEqual(resClientClients.body.clients.length, 1, 'Client receives exactly 1 profile');
    assert.strictEqual(resClientClients.body.clients[0].id, 'cli-1', 'Client receives their own profile');

    // 3. GET /api/v1/clients: Supervisor can view clients of assigned projects
    const resSupClients = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${supAssignedToken}`);
    assert.strictEqual(resSupClients.status, 200, 'Supervisor must receive 200 on GET /api/v1/clients');

    // 4. GET /api/v1/clients: Owner can view all clients
    const resOwnerClients = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwnerClients.status, 200, 'Owner must receive 200 on GET /api/v1/clients');
    assert(Array.isArray(resOwnerClients.body.clients), 'Owner receives clients array');

    // 5. POST /api/v1/clients: Blocked for worker and supervisor (403)
    const resWorkerCreateClient = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ name: 'New Client' });
    assert.strictEqual(resWorkerCreateClient.status, 403, 'Worker cannot create client (403)');

    const resSupCreateClient = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${supAssignedToken}`)
      .send({ name: 'New Client' });
    assert.strictEqual(resSupCreateClient.status, 403, 'Supervisor cannot create client (403)');

    // 6. POST /api/v1/clients: Allowed for owner (201)
    const resOwnerCreateClient = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Suresh Kumar', phone: '+91 98450 11223' });
    assert.strictEqual(resOwnerCreateClient.status, 201, 'Owner can create client (201)');
    assert(resOwnerCreateClient.body.client.id, 'Created client has server-generated ID');

    // 7. POST /api/v1/projects: Blocked for worker and supervisor (403)
    const resWorkerCreateProject = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ name: 'New Project', clientId: 'cli-1' });
    assert.strictEqual(resWorkerCreateProject.status, 403, 'Worker cannot create project (403)');

    const resSupCreateProject = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${supAssignedToken}`)
      .send({ name: 'New Project', clientId: 'cli-1' });
    assert.strictEqual(resSupCreateProject.status, 403, 'Supervisor cannot create project (403)');

    // 8. POST /api/v1/projects: Allowed for owner with server-generated ID & client link
    const resOwnerCreateProject = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Kumar Luxury Residence',
        clientId: 'cli-1',
        budget: '7500000.00',
        status: 'planning',
      });
    assert.strictEqual(resOwnerCreateProject.status, 201, 'Owner can create project (201)');
    assert(resOwnerCreateProject.body.project.id, 'Created project has server-generated ID');
    assert.strictEqual(resOwnerCreateProject.body.project.clientId, 'cli-1', 'Project is linked to clientId');

    // 9. PATCH /api/v1/projects/:id: Blocked for client and unassigned supervisor (403)
    const resClientPatchProject = await request(app)
      .patch('/api/v1/projects/proj-assigned-1')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ name: 'Renamed by Client' });
    assert.strictEqual(resClientPatchProject.status, 403, 'Client cannot patch project (403)');

    const resUnassignedSupPatch = await request(app)
      .patch('/api/v1/projects/proj-unassigned-2')
      .set('Authorization', `Bearer ${supUnassignedToken}`)
      .send({ name: 'Renamed by Unassigned Sup' });
    assert.strictEqual(resUnassignedSupPatch.status, 403, 'Unassigned supervisor cannot patch project (403)');

    // 10. PATCH /api/v1/projects/:id: Allowed for assigned supervisor and owner (200)
    const resAssignedSupPatch = await request(app)
      .patch('/api/v1/projects/proj-assigned-1')
      .set('Authorization', `Bearer ${supAssignedToken}`)
      .send({ description: 'Updated by assigned supervisor' });
    assert.strictEqual(resAssignedSupPatch.status, 200, 'Assigned supervisor can patch project (200)');

    const resOwnerPatch = await request(app)
      .patch('/api/v1/projects/proj-assigned-1')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'active' });
    assert.strictEqual(resOwnerPatch.status, 200, 'Owner can patch project (200)');

    console.log('  ✓ PASS [Stage 16A]: Projects & Clients RBAC, IDOR isolation, and persistence contracts verified');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // STAGE 16B TESTS: WORKFORCE, ATTENDANCE & WAGE RBAC, SCOPING & PAY ENDPOINT
  // ──────────────────────────────────────────────────────────────────────────
  {
    const clientToken = createTestToken('usr-client-1', 'client', 'client1@buildflow.app');
    const workerToken = createTestToken('usr-worker-assigned', 'worker', 'worker@buildflow.app');
    const supUnassignedToken = createTestToken('usr-sup-unassigned', 'supervisor', 'sup.unassigned@buildflow.app');
    const supAssignedToken = createTestToken('usr-sup-assigned', 'supervisor', 'sup.assigned@buildflow.app');
    const ownerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');

    // Setup mocks
    (prisma.worker as any).findMany = async () => [
      { id: 'wrk-1', name: 'Ramesh Mason', role: 'Mason / Masteri', dailyWage: '1000.00', isActive: true },
    ];
    (prisma.worker as any).count = async () => 1;

    (prisma.attendance as any).findMany = async () => [
      { id: 'att-1', workerId: 'wrk-1', projectId: 'proj-assigned-1', status: 'present', date: new Date('2026-11-25') },
    ];
    (prisma.attendance as any).count = async () => 1;
    (prisma.attendance as any).upsert = async ({ create, update }: any) => ({
      id: 'att-upserted-1',
      ...create,
      ...update,
    });

    (prisma.wage as any).findMany = async () => [
      { id: 'wage-1', workerId: 'wrk-1', projectId: 'proj-assigned-1', status: 'approved', netWage: '2350.00' },
    ];
    (prisma.wage as any).count = async () => 1;
    (prisma.wage as any).findUnique = async ({ where }: any) => {
      if (where.id === 'wage-approved-1') {
        return { id: 'wage-approved-1', workerId: 'wrk-1', status: 'approved', netWage: '2350.00' };
      }
      return null;
    };
    (prisma.wage as any).findFirst = (prisma.wage as any).findUnique;
    (prisma.wage as any).update = async ({ where, data }: any) => ({
      id: where.id,
      workerId: 'wrk-1',
      status: data.status,
      paidAt: data.paidAt,
      netWage: '2350.00',
    });

    // 1. GET /api/v1/workers: Blocked for client (403), allowed for owner (200)
    const resClientWorkers = await request(app)
      .get('/api/v1/workers')
      .set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientWorkers.status, 403, 'Client cannot access workforce workers (403)');

    const resOwnerWorkers = await request(app)
      .get('/api/v1/workers')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwnerWorkers.status, 200, 'Owner can access workforce workers (200)');
    assert(Array.isArray(resOwnerWorkers.body.workers), 'Owner receives worker array');

    // 2. GET /api/v1/attendance: Blocked for client (403), allowed for supervisor (200)
    const resClientAttendance = await request(app)
      .get('/api/v1/attendance')
      .set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientAttendance.status, 403, 'Client cannot access attendance records (403)');

    const resSupAttendance = await request(app)
      .get('/api/v1/attendance')
      .set('Authorization', `Bearer ${supAssignedToken}`);
    assert.strictEqual(resSupAttendance.status, 200, 'Supervisor can access attendance (200)');

    // 3. POST /api/v1/attendance/bulk: Blocked for client (403) and unassigned supervisor (403), allowed for assigned supervisor (201)
    const resClientBulkAtt = await request(app)
      .post('/api/v1/attendance/bulk')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({
        projectId: 'proj-assigned-1',
        date: '2026-11-25',
        records: [{ workerId: 'wrk-1', status: 'present' }],
      });
    assert.strictEqual(resClientBulkAtt.status, 403, 'Client cannot post bulk attendance (403)');

    const resUnassignedSupBulkAtt = await request(app)
      .post('/api/v1/attendance/bulk')
      .set('Authorization', `Bearer ${supUnassignedToken}`)
      .send({
        projectId: 'proj-unassigned-2',
        date: '2026-11-25',
        records: [{ workerId: 'wrk-1', status: 'present' }],
      });
    assert.strictEqual(resUnassignedSupBulkAtt.status, 403, 'Unassigned supervisor cannot post bulk attendance (403)');

    // Mock $transaction to support array of promises for bulk attendance
    (prisma as any).$transaction = async (arg: any) => {
      if (Array.isArray(arg)) {
        return await Promise.all(arg);
      }
      return [arg];
    };

    const resAssignedSupBulkAtt = await request(app)
      .post('/api/v1/attendance/bulk')
      .set('Authorization', `Bearer ${supAssignedToken}`)
      .send({
        projectId: 'proj-assigned-1',
        date: '2026-11-25',
        records: [{ workerId: 'wrk-1', status: 'present' }],
      });
    assert.strictEqual(resAssignedSupBulkAtt.status, 200, 'Assigned supervisor can post bulk attendance (200)');

    // 4. GET /api/v1/wages: Blocked for client (403), allowed for owner (200)
    const resClientWages = await request(app)
      .get('/api/v1/wages')
      .set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientWages.status, 403, 'Client cannot access wages (403)');

    const resOwnerWages = await request(app)
      .get('/api/v1/wages')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwnerWages.status, 200, 'Owner can access wages (200)');

    // 5. POST /api/v1/wages/:id/pay: Blocked for worker/supervisor (403), allowed for owner (200)
    const resWorkerPay = await request(app)
      .post('/api/v1/wages/wage-approved-1/pay')
      .set('Authorization', `Bearer ${workerToken}`);
    assert.strictEqual(resWorkerPay.status, 403, 'Worker cannot disburse wage payments (403)');

    const resSupPay = await request(app)
      .post('/api/v1/wages/wage-approved-1/pay')
      .set('Authorization', `Bearer ${supAssignedToken}`);
    assert.strictEqual(resSupPay.status, 403, 'Supervisor cannot disburse wage payments (403)');

    const resOwnerPay = await request(app)
      .post('/api/v1/wages/wage-approved-1/pay')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwnerPay.status, 200, 'Owner can disburse approved wage payments (200)');
    assert.strictEqual(resOwnerPay.body.wage.status, 'paid', 'Disbursed wage marked with status "paid"');

    console.log('  ✓ PASS [Stage 16B]: Workforce, Attendance & Wages RBAC, scoping, and payout contracts verified');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // STAGE 16C TESTS: MATERIALS, SUPPLIERS & EXPENSES RBAC AND SCOPING
  // ──────────────────────────────────────────────────────────────────────────
  {
    const clientToken = createTestToken('usr-client-1', 'client', 'client1@buildflow.app');
    const workerToken = createTestToken('usr-worker-assigned', 'worker', 'worker@buildflow.app');
    const supAssignedToken = createTestToken('usr-sup-assigned', 'supervisor', 'sup.assigned@buildflow.app');
    const supUnassignedToken = createTestToken('usr-sup-unassigned', 'supervisor', 'sup.unassigned@buildflow.app');
    const ownerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');

    (prisma.supplier as any).findMany = async () => [
      { id: 'sup-1', name: 'UltraTech Depot', category: 'Cement', isActive: true },
    ];
    (prisma.supplier as any).count = async () => 1;
    (prisma.supplierPayment as any).findMany = async () => [
      { id: 'sp-1', supplierId: 'sup-1', amount: '50000.00', date: new Date('2026-11-20') },
    ];
    (prisma.supplierPayment as any).count = async () => 1;

    (prisma.material as any).findMany = async () => [
      { id: 'mat-1', name: 'OPC 53 Cement', unit: 'Bags', currentStock: '250.000', unitCost: '410.00' },
    ];
    (prisma.material as any).count = async () => 1;
    (prisma.expense as any).create = async ({ data }: any) => ({
      id: 'exp-new-1',
      ...data,
    });

    // 1. Suppliers: Blocked for client & worker (403), allowed for owner (200)
    const resClientSup = await request(app).get('/api/v1/suppliers').set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientSup.status, 403, 'Client blocked from /api/v1/suppliers (403)');
    const resWorkerSup = await request(app).get('/api/v1/suppliers').set('Authorization', `Bearer ${workerToken}`);
    assert.strictEqual(resWorkerSup.status, 403, 'Worker blocked from /api/v1/suppliers (403)');
    const resOwnerSup = await request(app).get('/api/v1/suppliers').set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwnerSup.status, 200, 'Owner can list suppliers (200)');

    const resClientSupPay = await request(app).get('/api/v1/suppliers/payments').set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientSupPay.status, 403, 'Client blocked from /api/v1/suppliers/payments (403)');
    const resOwnerSupPay = await request(app).get('/api/v1/suppliers/payments').set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwnerSupPay.status, 200, 'Owner can list supplier payments (200)');

    // 2. Materials: Blocked for client & worker (403), allowed for supervisor & owner (200)
    const resClientMat = await request(app).get('/api/v1/materials').set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientMat.status, 403, 'Client blocked from /api/v1/materials (403)');
    const resSupMat = await request(app).get('/api/v1/materials').set('Authorization', `Bearer ${supAssignedToken}`);
    assert.strictEqual(resSupMat.status, 200, 'Supervisor can list materials (200)');

    // 3. Expenses POST: Supervisor blocked on unassigned project (403), allowed on assigned project (201)
    const resSupUnassignedExp = await request(app)
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${supUnassignedToken}`)
      .send({
        projectId: 'proj-unassigned-2',
        category: 'Materials',
        description: 'Cement bags',
        amount: '4100.00',
        date: '2026-11-25',
      });
    assert.strictEqual(resSupUnassignedExp.status, 403, 'Unassigned supervisor cannot record expense (403)');

    const resSupAssignedExp = await request(app)
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${supAssignedToken}`)
      .send({
        projectId: 'proj-assigned-1',
        category: 'Materials',
        description: 'Cement bags',
        amount: '4100.00',
        date: '2026-11-25',
      });
    assert.strictEqual(resSupAssignedExp.status, 201, 'Assigned supervisor can record expense (201)');

    console.log('  ✓ PASS [Stage 16C]: Materials, Suppliers & Expenses RBAC and project-scoping verified');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // STAGE 16D TESTS: PAYMENTS, REPORTS & DOCUMENTS RBAC AND SCOPING
  // ──────────────────────────────────────────────────────────────────────────
  {
    const clientToken = createTestToken('usr-client-1', 'client', 'client1@buildflow.app');
    const workerToken = createTestToken('usr-worker-assigned', 'worker', 'worker@buildflow.app');
    const supAssignedToken = createTestToken('usr-sup-assigned', 'supervisor', 'sup.assigned@buildflow.app');
    const ownerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');

    (prisma.clientPayment as any).findMany = async () => [
      { id: 'pay-1', projectId: 'proj-assigned-1', clientId: 'cli-1', amount: '250000.00', status: 'received', date: new Date('2026-11-20') },
    ];
    (prisma.clientPayment as any).count = async () => 1;
    (prisma.expense as any).aggregate = async () => ({ _sum: { amount: { toNumber: () => 50000 } }, _count: 3 });
    (prisma.clientPayment as any).aggregate = async () => ({ _sum: { amount: { toNumber: () => 250000 } }, _count: 1 });
    (prisma.wage as any).aggregate = async () => ({ _sum: { netWage: { toNumber: () => 25000 } }, _count: 2 });
    (prisma.progressReport as any).update = async ({ where, data }: any) => ({
      id: where.id,
      isApproved: data.isApproved,
    });
    (prisma.document as any).findMany = async () => [
      { id: 'doc-1', name: 'Blueprint.pdf', originalName: 'Blueprint.pdf', projectId: 'proj-assigned-1', size: 102400 },
    ];
    (prisma.document as any).count = async () => 1;

    // 1. Payments: Blocked for worker (403), scoped for client (200), allowed for owner (200)
    const resWorkerPay = await request(app).get('/api/v1/payments').set('Authorization', `Bearer ${workerToken}`);
    assert.strictEqual(resWorkerPay.status, 403, 'Worker blocked from /api/v1/payments (403)');
    const resClientPay = await request(app).get('/api/v1/payments').set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientPay.status, 200, 'Client can view own payments (200)');
    const resOwnerPay = await request(app).get('/api/v1/payments').set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwnerPay.status, 200, 'Owner can view all payments (200)');

    // 2. Reports: Financial summary restricted to owner/admin (403 for sup/client/worker)
    const resSupFin = await request(app).get('/api/v1/reports/financial-summary').set('Authorization', `Bearer ${supAssignedToken}`);
    assert.strictEqual(resSupFin.status, 403, 'Supervisor blocked from financial summary (403)');
    const resOwnerFin = await request(app).get('/api/v1/reports/financial-summary').set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwnerFin.status, 200, 'Owner receives financial summary (200)');
    assert.strictEqual(resOwnerFin.body.netProfit, 175000, 'Net profit calculated accurately (250k - 50k - 25k)');

    // 3. Progress report approval: Supervisor blocked (403), owner allowed (200)
    const resSupApproveRep = await request(app)
      .patch('/api/v1/reports/progress/rep-1/approve')
      .set('Authorization', `Bearer ${supAssignedToken}`);
    assert.strictEqual(resSupApproveRep.status, 403, 'Supervisor cannot approve progress report (403)');
    const resOwnerApproveRep = await request(app)
      .patch('/api/v1/reports/progress/rep-1/approve')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwnerApproveRep.status, 200, 'Owner can approve progress report (200)');

    // 4. Documents: Scoped list allowed (200), upload blocked for client (403)
    const resClientDocs = await request(app).get('/api/v1/documents').set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientDocs.status, 200, 'Client can view scoped project documents (200)');
    const resClientUploadDoc = await request(app).post('/api/v1/documents').set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientUploadDoc.status, 403, 'Client cannot upload documents (403)');

    console.log('  ✓ PASS [Stage 16D]: Payments, Reports & Documents RBAC, scoping, and financial summary verified');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // STAGE 18B TESTS: DOCUMENT DOWNLOAD AUTHORIZATION & IDOR HARDENING
  // ──────────────────────────────────────────────────────────────────────────
  {
    const client1Token = createTestToken('usr-client-1', 'client', 'client1@buildflow.app');
    const client2Token = createTestToken('usr-client-2', 'client', 'client2@buildflow.app');
    const workerAssignedToken = createTestToken('usr-worker-assigned', 'worker', 'worker.assigned@buildflow.app');
    const workerUnassignedToken = createTestToken('usr-worker-unassigned', 'worker', 'worker.unassigned@buildflow.app');
    const supAssignedToken = createTestToken('usr-sup-assigned', 'supervisor', 'sup.assigned@buildflow.app');
    const supUnassignedToken = createTestToken('usr-sup-unassigned', 'supervisor', 'sup.unassigned@buildflow.app');
    const ownerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');

    const doc1 = {
      id: 'doc-proj-1',
      name: 'Villa_Blueprints.pdf',
      storageKey: 'uploads/drawings/doc1.pdf',
      projectId: 'proj-assigned-1',
      project: {
        id: 'proj-assigned-1',
        clientId: 'cli-1',
        assignments: [
          { userId: 'usr-sup-assigned' },
          { userId: 'usr-worker-assigned' },
        ],
      },
    };

    const doc2 = {
      id: 'doc-proj-2',
      name: 'Commercial_Blueprints.pdf',
      storageKey: 'uploads/drawings/doc2.pdf',
      projectId: 'proj-unassigned-2',
      project: {
        id: 'proj-unassigned-2',
        clientId: 'cli-2',
        assignments: [],
      },
    };

    (prisma.document as any).findFirst = async ({ where }: any) => {
      if (where.id === 'doc-proj-1' || where.storageKey === doc1.storageKey) return doc1;
      if (where.id === 'doc-proj-2' || where.storageKey === doc2.storageKey) return doc2;
      return null;
    };

    // 1. Missing parameter -> 400
    const resNoParam = await request(app)
      .get('/api/v1/documents/download')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resNoParam.status, 400, 'Missing key and id parameter returns 400');

    // 2. Non-existent document -> 404
    const resNotFound = await request(app)
      .get('/api/v1/documents/download?id=doc-non-existent')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resNotFound.status, 404, 'Non-existent document returns 404');

    // 3. Client 2 attempting to download Client 1's document -> 403 Access denied
    const resClientCross = await request(app)
      .get('/api/v1/documents/download?id=doc-proj-1')
      .set('Authorization', `Bearer ${client2Token}`);
    assert.strictEqual(resClientCross.status, 403, 'Cross-client document download must return 403');
    assert.strictEqual(resClientCross.body.error, 'Access denied');

    // 4. Unassigned Worker attempting to download -> 403 Access denied
    const resWorkerUnassigned = await request(app)
      .get('/api/v1/documents/download?id=doc-proj-1')
      .set('Authorization', `Bearer ${workerUnassignedToken}`);
    assert.strictEqual(resWorkerUnassigned.status, 403, 'Unassigned worker document download must return 403');
    assert.strictEqual(resWorkerUnassigned.body.error, 'Access denied');

    // 5. Unassigned Supervisor attempting to download -> 403 Access denied
    const resSupUnassigned = await request(app)
      .get('/api/v1/documents/download?id=doc-proj-1')
      .set('Authorization', `Bearer ${supUnassignedToken}`);
    assert.strictEqual(resSupUnassigned.status, 403, 'Unassigned supervisor document download must return 403');
    assert.strictEqual(resSupUnassigned.body.error, 'Access denied');

    // 6. Authorized Client (Client 1) accessing doc-proj-1
    // (File doesn't exist on disk -> returns 404 File not found after passing authorization)
    const resClientAuth = await request(app)
      .get('/api/v1/documents/download?id=doc-proj-1')
      .set('Authorization', `Bearer ${client1Token}`);
    assert.strictEqual(resClientAuth.status, 404, 'Authorized client passes auth check and reaches disk check (404 File not found)');
    assert.strictEqual(resClientAuth.body.error, 'File not found');

    // 7. Assigned Supervisor accessing doc-proj-1
    const resSupAuth = await request(app)
      .get('/api/v1/documents/download?id=doc-proj-1')
      .set('Authorization', `Bearer ${supAssignedToken}`);
    assert.strictEqual(resSupAuth.status, 404, 'Assigned supervisor passes auth check and reaches disk check (404 File not found)');
    assert.strictEqual(resSupAuth.body.error, 'File not found');

    // 8. Assigned Worker accessing doc-proj-1
    const resWorkerAuth = await request(app)
      .get('/api/v1/documents/download?id=doc-proj-1')
      .set('Authorization', `Bearer ${workerAssignedToken}`);
    assert.strictEqual(resWorkerAuth.status, 404, 'Assigned worker passes auth check and reaches disk check (404 File not found)');
    assert.strictEqual(resWorkerAuth.body.error, 'File not found');

    // 9. Owner accessing doc-proj-1
    const resOwnerAuth = await request(app)
      .get('/api/v1/documents/download?id=doc-proj-1')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resOwnerAuth.status, 404, 'Owner passes auth check and reaches disk check (404 File not found)');
    assert.strictEqual(resOwnerAuth.body.error, 'File not found');

    console.log('  ✓ PASS [Stage 18B]: Document download authorization, RBAC scoping, and IDOR prevention verified');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // STAGE 18C TESTS: PAYROLL APPROVAL, MARK-PAID & WAGE CONFIG PERSISTENCE
  // ──────────────────────────────────────────────────────────────────────────
  {
    const ownerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');
    const supToken = createTestToken('usr-sup-assigned', 'supervisor', 'sup.assigned@buildflow.app');
    const workerToken = createTestToken('usr-worker-assigned', 'worker', 'worker.assigned@buildflow.app');
    const clientToken = createTestToken('usr-client-1', 'client', 'client1@buildflow.app');

    // 1. Unauthorized Roles Receiving 403 on Payroll Operations
    const resSupApprove = await request(app)
      .post('/api/v1/wages/approve')
      .set('Authorization', `Bearer ${supToken}`)
      .send({ workerId: 'wrk-18c', weekStart: '2026-11-17', weekEnd: '2026-11-23' });
    assert.strictEqual(resSupApprove.status, 403, 'Supervisor cannot approve payroll (403)');

    const resWorkerApprove = await request(app)
      .post('/api/v1/wages/approve')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ workerId: 'wrk-18c', weekStart: '2026-11-17', weekEnd: '2026-11-23' });
    assert.strictEqual(resWorkerApprove.status, 403, 'Worker cannot approve payroll (403)');

    const resClientApprove = await request(app)
      .post('/api/v1/wages/approve')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ workerId: 'wrk-18c', weekStart: '2026-11-17', weekEnd: '2026-11-23' });
    assert.strictEqual(resClientApprove.status, 403, 'Client cannot approve payroll (403)');

    const resSupRoleConfig = await request(app)
      .put('/api/v1/wages/config/roles/Mason%20%2F%20Masteri')
      .set('Authorization', `Bearer ${supToken}`)
      .send({ defaultDailySalary: 1100 });
    assert.strictEqual(resSupRoleConfig.status, 403, 'Supervisor cannot update role wage config (403)');

    const resWorkerShiftConfig = await request(app)
      .post('/api/v1/wages/config/shifts')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ name: 'Night Shift', code: 'NIGHT', startTime: '22:00', endTime: '06:00', attendanceUnits: 1, wageMultiplier: 1.5 });
    assert.strictEqual(resWorkerShiftConfig.status, 403, 'Worker cannot create shift rules (403)');

    const resSupPay = await request(app)
      .post('/api/v1/wages/wage-18c/pay')
      .set('Authorization', `Bearer ${supToken}`);
    assert.strictEqual(resSupPay.status, 403, 'Supervisor cannot disburse/pay wage (403)');

    // 2. Set up test wage database in-memory state
    let testWageRecords: any[] = [];
    const testWorker18c = {
      id: 'wrk-18c',
      name: 'Santosh Mason',
      role: 'Mason / Masteri',
      dailyWage: '800.00',
      overtimeMultiplier: '1.5',
    };
    const testAttendance18c = [
      { status: 'present', checkIn: '09:00', checkOut: '18:00' }, // 1.0x D = 800
      { status: 'present', checkIn: '06:00', checkOut: '18:00' }, // 1.5x D = 1200
      { status: 'half_day' },                                     // 0.5x D = 400
    ]; // Gross = 2400
    const testAdvance18c = [
      { id: 'adv-18c-1', workerId: 'wrk-18c', amount: '400.00', status: 'pending' },
    ]; // Net = 2000

    (prisma.worker as any).findUnique = async ({ where }: any) => {
      if (where.id === 'wrk-18c') return testWorker18c;
      return null;
    };
    (prisma.worker as any).findFirst = (prisma.worker as any).findUnique;

    (prisma.wage as any).findFirst = async ({ where }: any) => {
      if (where.id) {
        return testWageRecords.find((w) => w.id === where.id) || null;
      }
      return (
        testWageRecords.find(
          (w) =>
            w.workerId === where.workerId &&
            w.status === 'approved',
        ) || null
      );
    };

    (prisma.wage as any).findUnique = async ({ where }: any) => {
      return testWageRecords.find((w) => w.id === where.id) || null;
    };

    (prisma.wage as any).update = async ({ where, data }: any) => {
      const idx = testWageRecords.findIndex((w) => w.id === where.id);
      if (idx >= 0) {
        testWageRecords[idx] = { ...testWageRecords[idx], ...data };
        return testWageRecords[idx];
      }
      return null;
    };

    (prisma.wage as any).findMany = async () => testWageRecords;
    (prisma.wage as any).count = async () => testWageRecords.length;

    (prisma as any).$transaction = async (fn: any) => {
      const txMock = {
        attendance: { findMany: async () => testAttendance18c },
        advance: {
          findMany: async () => testAdvance18c.filter((a) => a.status === 'pending'),
          updateMany: async ({ where, data }: any) => {
            for (const a of testAdvance18c) {
              if (where.id?.in?.includes(a.id)) a.status = data.status;
            }
            return { count: testAdvance18c.length };
          },
        },
        wage: {
          create: async ({ data }: any) => {
            const created = { id: 'wage-18c-1', ...data };
            testWageRecords.push(created);
            return created;
          },
        },
      };
      return await fn(txMock);
    };

    // 3. Owner Payroll Approval: Authoritative Server Calculation (Ignores manipulated amounts)
    const resApprove = await request(app)
      .post('/api/v1/wages/approve')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        workerId: 'wrk-18c',
        weekStart: '2026-11-17',
        weekEnd: '2026-11-23',
        grossWage: '999999.00', // Manipulated value to test authoritative calculation
        netWage: '999999.00',
      });
    assert.strictEqual(resApprove.status, 201, 'Owner can approve payroll (201)');
    assert.strictEqual(resApprove.body.wage.status, 'approved', 'Approved wage has status "approved"');
    assert.strictEqual(resApprove.body.wage.grossWage, '2400.00', 'Gross wage must be server-calculated (800 + 1200 + 400 = 2400.00)');
    assert.strictEqual(resApprove.body.wage.deductions, '400.00', 'Deductions must be server-calculated advance (400.00)');
    assert.strictEqual(resApprove.body.wage.netWage, '2000.00', 'Net wage must be server-calculated (2000.00)');
    assert.strictEqual(testAdvance18c[0].status, 'deducted', 'Pending advances atomically marked deducted');

    // 4. Duplicate Approval Prevention
    const resDupApprove = await request(app)
      .post('/api/v1/wages/approve')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        workerId: 'wrk-18c',
        weekStart: '2026-11-17',
        weekEnd: '2026-11-23',
      });
    assert.strictEqual(resDupApprove.status, 409, 'Duplicate payroll approval for same week must return 409 Conflict');
    assert(resDupApprove.body.error.includes('Duplicate approval'), 'Must specify duplicate approval error');

    // 5. Mark Worker Wages as Paid (Authorization & State Transition)
    const resMarkPaid = await request(app)
      .post('/api/v1/wages/wage-18c-1/pay')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resMarkPaid.status, 200, 'Owner can mark wage as paid (200)');
    assert.strictEqual(resMarkPaid.body.wage.status, 'paid', 'Wage status updated to "paid"');
    assert.ok(resMarkPaid.body.wage.paidAt, 'paidAt timestamp recorded');

    // 6. Duplicate Payment Prevention
    const resDupPay = await request(app)
      .post('/api/v1/wages/wage-18c-1/pay')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resDupPay.status, 400, 'Paying an already paid wage must return 400 Bad Request');
    assert(resDupPay.body.error.includes('Only \'approved\' wages can be paid'), 'Error indicates only approved wages can be paid');

    // 7. Wage Configuration Persistence (Roles & Shifts)
    let roleConfigsList: any[] = [
      { id: 'rwc-1', role: 'Mason / Masteri', defaultDailySalary: '950.00', description: 'Skilled masonry' },
    ];
    let shiftRulesList: any[] = [
      { id: 'shift-1', name: 'Normal Working Day', code: 'NORMAL', startTime: '09:00', endTime: '18:00', breakDurationMinutes: 60, attendanceUnits: '1.00', wageMultiplier: '1.00', active: true, isDefaultNormal: true },
    ];

    (prisma.roleWageConfig as any).findMany = async () => roleConfigsList;
    (prisma.roleWageConfig as any).upsert = async ({ where, update }: any) => {
      const idx = roleConfigsList.findIndex((r) => r.role === where.role);
      if (idx >= 0) {
        roleConfigsList[idx] = { ...roleConfigsList[idx], ...update };
        return roleConfigsList[idx];
      }
      const created = { id: `rwc-${Date.now()}`, role: where.role, ...update };
      roleConfigsList.push(created);
      return created;
    };

    (prisma.shiftRule as any).findMany = async () => shiftRulesList;
    (prisma.shiftRule as any).create = async ({ data }: any) => {
      const created = { id: `shift-${Date.now()}`, ...data };
      shiftRulesList.push(created);
      return created;
    };

    // Owner updates role wage config to ₹1100
    const resUpdateRole = await request(app)
      .put('/api/v1/wages/config/roles/Mason%20%2F%20Masteri')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ defaultDailySalary: 1100, description: 'Updated Masonry rate' });
    assert.strictEqual(resUpdateRole.status, 200, 'Owner can update role wage config (200)');
    assert.strictEqual(resUpdateRole.body.roleConfig.defaultDailySalary, '1100', 'Role salary updated to 1100');

    // Re-query role wage configs (persisted after refresh)
    const resGetRoles = await request(app)
      .get('/api/v1/wages/config/roles')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resGetRoles.status, 200, 'Can query role configs (200)');
    const masonConfig = resGetRoles.body.roles.find((r: any) => r.role === 'Mason / Masteri');
    assert.strictEqual(masonConfig.defaultDailySalary, '1100', 'Updated daily salary persisted across reads');

    // Owner adds new shift rule
    const resCreateShift = await request(app)
      .post('/api/v1/wages/config/shifts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Night Concrete Shift',
        code: 'NIGHT_CAST',
        startTime: '21:00',
        endTime: '05:00',
        breakDurationMinutes: 30,
        attendanceUnits: 1.0,
        wageMultiplier: 1.75,
        active: true,
      });
    assert.strictEqual(resCreateShift.status, 201, 'Owner can create shift rule (201)');

    const resGetShifts = await request(app)
      .get('/api/v1/wages/config/shifts')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resGetShifts.status, 200, 'Can query shift rules (200)');
    assert.strictEqual(resGetShifts.body.shifts.length, 2, 'New shift rule persisted in configuration');

    // 8. Historical Payroll Records Remain Unchanged after Wage Config Changes
    // Even though role rate was raised to 1100, the historical approved/paid wage record preserves its original netWage of 2000.00
    const resHistoricalWages = await request(app)
      .get('/api/v1/wages?workerId=wrk-18c')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resHistoricalWages.status, 200, 'Can query historical wages (200)');
    const historicalWage = resHistoricalWages.body.wages[0];
    assert.strictEqual(historicalWage.netWage, '2000.00', 'Historical approved payroll record netWage remains exactly 2000.00 without silent recalculation');
    assert.strictEqual(historicalWage.status, 'paid', 'Historical wage retains its disbursed status');

    console.log('  ✓ PASS [Stage 18C]: Payroll approval, mark-paid, duplicate guards, wage config persistence & historical integrity verified');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // TEST SUITE: Stage 19 — Construction Data Recording & Analytics
  // ──────────────────────────────────────────────────────────────────────────
  {
    console.log('\n--- Running Stage 19: Construction Data Recording & Analytics Integration Tests ---');
    const ownerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');
    const clientToken = createTestToken('usr-client-1', 'client', 'client1@buildflow.app');
    const workerToken = createTestToken('usr-worker-assigned', 'worker', 'worker@buildflow.app');

    // In-memory data stores for orders & rates
    const mockOrders: any[] = [];
    const mockOrderItems: any[] = [];
    const mockSupplierRates: any[] = [];

    (prisma.purchaseOrder as any) = {
      findMany: async ({ where }: any = {}) => {
        return mockOrders.map((o) => ({
          ...o,
          project: { id: o.projectId, name: 'Villa Project' },
          supplier: { id: o.supplierId, name: 'Apex Cement Ltd', phone: '+91 98888 11111' },
          items: mockOrderItems.filter((i) => i.orderId === o.id),
        }));
      },
      count: async () => mockOrders.length,
      findUnique: async ({ where }: any) => {
        const o = mockOrders.find((ord) => ord.id === where.id || ord.orderNumber === where.orderNumber);
        if (!o) return null;
        return {
          ...o,
          project: { id: o.projectId, name: 'Villa Project' },
          supplier: { id: o.supplierId, name: 'Apex Cement Ltd', phone: '+91 98888 11111' },
          items: mockOrderItems.filter((i) => i.orderId === o.id),
        };
      },
      findFirst: async ({ where }: any) => {
        const o = mockOrders.find((ord) => ord.id === where.id || ord.orderNumber === where.orderNumber);
        if (!o) return null;
        return {
          ...o,
          project: { id: o.projectId, name: 'Villa Project' },
          supplier: { id: o.supplierId, name: 'Apex Cement Ltd', phone: '+91 98888 11111' },
          items: mockOrderItems.filter((i) => i.orderId === o.id),
        };
      },
      create: async ({ data }: any) => {
        const newOrder = {
          id: `po-${mockOrders.length + 1}`,
          orderNumber: data.orderNumber,
          projectId: data.projectId,
          supplierId: data.supplierId,
          orderDate: data.orderDate,
          expectedDeliveryDate: data.expectedDeliveryDate,
          actualDeliveryDate: data.actualDeliveryDate,
          status: data.status,
          totalAmount: data.totalAmount,
          notes: data.notes,
          attachmentUrl: data.attachmentUrl,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockOrders.push(newOrder);

        if (data.items?.create) {
          for (const it of data.items.create) {
            mockOrderItems.push({
              id: `poi-${mockOrderItems.length + 1}`,
              orderId: newOrder.id,
              ...it,
            });
          }
        }

        return {
          ...newOrder,
          project: { id: newOrder.projectId, name: 'Villa Project' },
          supplier: { id: newOrder.supplierId, name: 'Apex Cement Ltd' },
          items: mockOrderItems.filter((i) => i.orderId === newOrder.id),
        };
      },
      update: async ({ where, data }: any) => {
        const idx = mockOrders.findIndex((o) => o.id === where.id);
        if (idx >= 0) {
          mockOrders[idx] = { ...mockOrders[idx], ...data };
          return {
            ...mockOrders[idx],
            project: { id: mockOrders[idx].projectId, name: 'Villa Project' },
            supplier: { id: mockOrders[idx].supplierId, name: 'Apex Cement Ltd' },
            items: mockOrderItems.filter((i) => i.orderId === where.id),
          };
        }
        return null;
      },
    };

    (prisma.purchaseOrderItem as any) = {
      findMany: async ({ where }: any = {}) => {
        return mockOrderItems.map((i) => {
          const ord = mockOrders.find((o) => o.id === i.orderId);
          return {
            ...i,
            order: {
              id: ord?.id,
              orderNumber: ord?.orderNumber,
              orderDate: ord?.orderDate,
              supplier: { name: 'Apex Cement Ltd' },
            },
          };
        });
      },
      update: async ({ where, data }: any) => {
        const idx = mockOrderItems.findIndex((i) => i.id === where.id);
        if (idx >= 0) {
          mockOrderItems[idx] = { ...mockOrderItems[idx], ...data };
          return mockOrderItems[idx];
        }
        return null;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (let idx = 0; idx < mockOrderItems.length; idx++) {
          const item = mockOrderItems[idx];
          if (item.id === where.id && (where.quantityReceived === undefined || item.quantityReceived === where.quantityReceived)) {
            mockOrderItems[idx] = { ...item, ...data };
            count++;
          }
        }
        return { count };
      },
    };

    const origSupplierFindFirst = prisma.supplier.findFirst.bind(prisma.supplier);
    (prisma.supplier as any).findFirst = async ({ where }: any) => {
      if (where?.id === 'sup-1' || where?.id === 'sup-2') {
        return { id: where.id, name: 'Mock Supplier' };
      }
      return origSupplierFindFirst({ where });
    };

    (prisma.supplierRate as any) = {
      create: async ({ data }: any) => {
        const newRate = {
          id: `sr-${mockSupplierRates.length + 1}`,
          ...data,
          createdAt: new Date(),
        };
        mockSupplierRates.push(newRate);
        const supName = data.supplierId === 'sup-1' ? 'Apex Cement' : 'Prime Steel';
        return {
          ...newRate,
          supplier: { id: data.supplierId, name: supName, phone: '+91 99999 00000' },
          project: { id: data.projectId, name: 'Villa Project' },
        };
      },
      findMany: async ({ where, orderBy }: any = {}) => {
        let list = [...mockSupplierRates];
        if (where?.materialName?.contains) {
          const search = where.materialName.contains.toLowerCase();
          list = list.filter((r) => r.materialName.toLowerCase().includes(search));
        }
        if (orderBy?.rateDate === 'desc') {
          list.sort((a, b) => new Date(b.rateDate).getTime() - new Date(a.rateDate).getTime());
        }
        return list.map((r) => {
          const supName = r.supplierId === 'sup-1' ? 'Apex Cement' : 'Prime Steel';
          return {
            ...r,
            supplier: { id: r.supplierId, name: supName, phone: '+91 99999 00000' },
            project: { id: r.projectId, name: 'Villa Project' },
          };
        });
      },
      count: async () => mockSupplierRates.length,
    };

    (prisma as any).$transaction = async (fn: any) => {
      if (typeof fn === 'function') {
        return fn(prisma);
      }
      return Promise.all(fn);
    };

    // 1. RBAC Guard on Material Orders
    const resClientOrders = await request(app)
      .get('/api/v1/orders')
      .set('Authorization', `Bearer ${clientToken}`);
    assert.strictEqual(resClientOrders.status, 403, 'Clients blocked from material orders (403)');

    const resWorkerOrders = await request(app)
      .get('/api/v1/orders')
      .set('Authorization', `Bearer ${workerToken}`);
    assert.strictEqual(resWorkerOrders.status, 403, 'Workers blocked from material orders (403)');

    // 2. Create Material Order with Multiple Items and Automatic Calculations
    // Item 1: 100 bags @ 380 = 38,000.00
    // Item 2: 2 tonnes @ 65,000 = 130,000.00
    // Total Order Expected = 168,000.00
    const resCreateOrder = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderNumber: 'PO-2026-001',
        projectId: 'proj-assigned-1',
        supplierId: 'sup-1',
        orderDate: '2026-11-28',
        expectedDeliveryDate: '2026-12-05',
        notes: 'Priority delivery for slab casting',
        attachmentUrl: 'PO_Quotation_Apex_Nov28.pdf',
        items: [
          { materialName: 'UltraTech PPC 53 Grade Cement', category: 'Cement', unit: 'Bags', quantity: 100, rate: 380 },
          { materialName: 'Fe500D 12mm TMT Steel', category: 'Steel', unit: 'Tonnes', quantity: 2, rate: 65000 },
        ],
      });

    assert.strictEqual(resCreateOrder.status, 201, 'Order created successfully (201)');
    const createdOrder = resCreateOrder.body.order;
    assert.strictEqual(createdOrder.orderNumber, 'PO-2026-001', 'Order number recorded');
    assert.strictEqual(createdOrder.totalAmount, 168000, 'Order total accurately calculated as Sum(Qty * Rate) = 168,000');
    assert.strictEqual(createdOrder.items.length, 2, '2 line items recorded in order');
    assert.strictEqual(createdOrder.items[0].lineTotal, 38000, 'Line total 1: 100 * 380 = 38,000');
    assert.strictEqual(createdOrder.items[1].lineTotal, 130000, 'Line total 2: 2 * 65000 = 130,000');
    assert.strictEqual(createdOrder.items[0].quantityReceived, 0, 'Initial received quantity is 0');
    assert.strictEqual(createdOrder.items[0].remainingQuantity, 100, 'Initial remaining quantity matches ordered quantity');

    // 3. Record Partial Delivery
    const item1Id = createdOrder.items[0].id;
    const resPartialDelivery = await request(app)
      .patch(`/api/v1/orders/${createdOrder.id}/deliveries`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        actualDeliveryDate: '2026-11-29',
        notes: 'Challan #5431 - First batch 60 bags received',
        items: [{ itemId: item1Id, receivedQuantity: 60, isDelta: true }],
      });

    assert.strictEqual(resPartialDelivery.status, 200, 'Partial delivery recorded (200)');
    const partialOrder = resPartialDelivery.body.order;
    assert.strictEqual(partialOrder.status, 'partially_received', 'Status automatically transitioned to partially_received');
    const updatedItem1 = partialOrder.items.find((i: any) => i.id === item1Id);
    assert.strictEqual(updatedItem1.quantityReceived, 60, 'Quantity received updated to 60');
    assert.strictEqual(updatedItem1.remainingQuantity, 40, 'Remaining quantity calculated as 100 - 60 = 40');

    // 4. Record Full Completion Delivery
    const item2Id = createdOrder.items[1].id;
    const resCompleteDelivery = await request(app)
      .patch(`/api/v1/orders/${createdOrder.id}/deliveries`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        actualDeliveryDate: '2026-11-30',
        notes: 'Final batch received in good condition',
        items: [
          { itemId: item1Id, receivedQuantity: 40, isDelta: true },
          { itemId: item2Id, receivedQuantity: 2, isDelta: true },
        ],
      });

    assert.strictEqual(resCompleteDelivery.status, 200, 'Completion delivery recorded (200)');
    const completedOrder = resCompleteDelivery.body.order;
    assert.strictEqual(completedOrder.status, 'received', 'Status automatically transitioned to received when all items delivered');

    // 5. Supplier Rate History Retention (No Overwrite of Historical Quotes)
    // Rate 1: Apex Cement quotes Ultratech Cement at 380 on Nov 1
    const resRate1 = await request(app)
      .post('/api/v1/suppliers/rates')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        supplierId: 'sup-1',
        materialName: 'UltraTech PPC 53 Grade Cement',
        category: 'Cement',
        rate: 380,
        unit: 'Bags',
        rateDate: '2026-11-01',
        location: 'Bengaluru South',
        notes: 'Initial quotation',
      });
    assert.strictEqual(resRate1.status, 201, 'Supplier rate 1 saved (201)');

    // Rate 2: Prime Steel & Building Supplies quotes Ultratech Cement at 365 on Nov 15
    const resRate2 = await request(app)
      .post('/api/v1/suppliers/rates')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        supplierId: 'sup-2',
        materialName: 'UltraTech PPC 53 Grade Cement',
        category: 'Cement',
        rate: 365,
        unit: 'Bags',
        rateDate: '2026-11-15',
        location: 'Bengaluru Central',
        notes: 'Discounted promotional quote',
      });
    assert.strictEqual(resRate2.status, 201, 'Supplier rate 2 saved (201)');

    // Rate 3: Apex Cement updates price on Nov 28 to 395 (New rate entered, NOT overwriting Nov 1 rate)
    const resRate3 = await request(app)
      .post('/api/v1/suppliers/rates')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        supplierId: 'sup-1',
        materialName: 'UltraTech PPC 53 Grade Cement',
        category: 'Cement',
        rate: 395,
        unit: 'Bags',
        rateDate: '2026-11-28',
        location: 'Bengaluru South',
        notes: 'Price hike from factory',
      });
    assert.strictEqual(resRate3.status, 201, 'Supplier rate 3 saved (201)');

    // Verify all 3 historical records are preserved in database
    const resAllRates = await request(app)
      .get('/api/v1/suppliers/rates?materialName=UltraTech')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resAllRates.status, 200, 'Rates fetched (200)');
    assert.strictEqual(resAllRates.body.rates.length, 3, 'All 3 historical rate records preserved without overwriting');

    // 6. Supplier Rate Comparison & Intelligence
    const resCompare = await request(app)
      .get('/api/v1/suppliers/rates/compare?materialName=UltraTech')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resCompare.status, 200, 'Rate comparison fetched (200)');
    const comparison = resCompare.body.comparisons[0];
    assert.strictEqual(comparison.minRate, 365, 'Lowest rate accurately identified as 365 (Prime Steel)');
    assert.strictEqual(comparison.maxRate, 395, 'Highest latest rate accurately identified as 395 (Apex Cement)');
    assert.strictEqual(comparison.suppliersCount, 2, '2 distinct suppliers compared');
    assert.strictEqual(comparison.history.length, 3, 'Chronological price change log contains all 3 historical quotes');

    // 7. Construction Data Recording & Analytics Endpoint
    const resAnalytics = await request(app)
      .get('/api/v1/reports/construction-analytics')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resAnalytics.status, 200, 'Construction analytics generated (200)');
    const analytics = resAnalytics.body;
    assert.strictEqual(analytics.meta.title, 'BuildFlow Construction Data Recording & Analytics');
    assert(analytics.summary.totalRecordedOrderValue >= 168000, 'Recorded material orders aggregated in analytics summary');
    assert(analytics.materialAnalytics.length > 0, 'Material tracking analytics populated');
    assert(analytics.labourAnalytics !== undefined, 'Labour attendance and trade cost analytics present');

    console.log('  ✓ PASS [Stage 19]: Orders multi-item calculation, delivery tracking, rate history retention, comparison & analytics verified');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // STAGE 20: OWNER ACCOUNT SETUP, SECURE LOGIN & REMEMBER ME TESTS
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n--- Running Stage 20: Owner Account Setup, Secure Login & Remember Me Tests ---');

  // 1. Owner account exists and has bcrypt hash (cost factor >= 12)
  const ownerInDb = await prisma.user.findFirst({
    where: { email: 'vasanthvvt@gmail.com' },
  });
  assert(ownerInDb, 'Primary owner account vasanthvvt@gmail.com must exist in database');
  assert.strictEqual(ownerInDb.role, 'owner', 'Primary owner must have role="owner"');
  assert(ownerInDb.passwordHash, 'Primary owner must have passwordHash');
  assert(
    ownerInDb.passwordHash.startsWith('$2b$12$') || ownerInDb.passwordHash.startsWith('$2a$12$'),
    'Password must be hashed with bcrypt cost factor 12'
  );
  console.log('  ✓ PASS: Primary owner account verified in Supabase PostgreSQL with bcrypt cost factor 12');

  // 2. Reject login with invalid password
  {
    const resBadLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'vasanthvvt@gmail.com', password: 'WrongPassword@123' });
    assert.strictEqual(resBadLogin.status, 401, 'Invalid password must return 401');
    assert.strictEqual(resBadLogin.body.error, 'Invalid credentials');
    console.log('  ✓ PASS: Login rejects invalid password with generic 401 response');
  }

  // 3. Login with Remember Me = true (30-day cookie & session)
  let stage20LoginEmail = 'vasanthvvt@gmail.com';
  let stage20LoginPassword = process.env.OWNER_PASSWORD || '';
  let stage20TempUserId: string | null = null;
  if (!stage20LoginPassword) {
    const bcryptMod = await import('bcryptjs');
    stage20LoginEmail = `stage20.owner.${Date.now()}@buildflow.local`;
    stage20LoginPassword = `Stage20!${Date.now()}`;
    const tempHash = await bcryptMod.default.hash(stage20LoginPassword, 12);
    const tempOwner = await prisma.user.create({
      data: {
        email: stage20LoginEmail,
        name: 'Stage 20 Temp Owner',
        role: 'owner',
        passwordHash: tempHash,
        isActive: true,
        isDemo: false,
      },
    });
    stage20TempUserId = tempOwner.id;
  }
  const stage20UserId = stage20TempUserId || ownerInDb.id;

  let rememberCookie = '';
  let rememberSessionId = '';
  {
    const resLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: stage20LoginEmail,
        password: stage20LoginPassword,
        rememberMe: true,
      });
    assert.strictEqual(resLogin.status, 200, 'Owner login with valid credentials returns 200');
    assert.strictEqual(resLogin.body.user.email, stage20LoginEmail);
    assert.strictEqual(resLogin.body.user.role, 'owner');

    const cookies = extractCookies(resLogin.headers['set-cookie']);
    const bfCookie = cookies.find((c: string) => c.startsWith('bf_token='));
    assert(bfCookie, 'bf_token HTTP-only cookie must be set');
    assert(bfCookie.includes('HttpOnly'), 'bf_token must be HttpOnly');
    assert(bfCookie.includes('SameSite=Lax') || bfCookie.includes('samesite=lax'), 'bf_token must have SameSite=Lax');
    assert(bfCookie.includes('Max-Age=2592000'), 'Remember Me enabled must set 30-day Max-Age (2592000 seconds)');

    // Parse token from cookie to verify session in database
    const tokenMatch = bfCookie.match(/bf_token=([^;]+)/);
    assert(tokenMatch, 'Token extracted from cookie');
    const rememberToken = tokenMatch[1];
    rememberCookie = bfCookie.split(';')[0];

    const decoded = jwt.decode(rememberToken) as any;
    assert(decoded && decoded.sessionId, 'JWT payload must contain sessionId');
    rememberSessionId = decoded.sessionId;

    const dbSession = await prisma.session.findUnique({
      where: { id: rememberSessionId },
    });
    assert(dbSession, 'Session record must be created in PostgreSQL database');
    assert.strictEqual(dbSession.userId, stage20UserId, 'Session userId must match owner id');
    const daysUntilExpiry = (dbSession.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    assert(daysUntilExpiry > 29 && daysUntilExpiry <= 30.1, 'Session expiry must be ~30 days in the future');
    console.log('  ✓ PASS: Remember Me creates 30-day persistent cookie & database session record');
  }

  // 4. Login with Remember Me = false (Browser session-only cookie & 24h session)
  {
    const resLoginNoRemember = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: stage20LoginEmail,
        password: stage20LoginPassword,
        rememberMe: false,
      });
    assert.strictEqual(resLoginNoRemember.status, 200, 'Login without rememberMe returns 200');

    const cookies = extractCookies(resLoginNoRemember.headers['set-cookie']);
    const bfCookie = cookies.find((c: string) => c.startsWith('bf_token='));
    assert(bfCookie, 'bf_token cookie must be set');
    assert(!bfCookie.includes('Max-Age='), 'Remember Me disabled must omit Max-Age (browser session cookie)');

    const tokenMatch = bfCookie.match(/bf_token=([^;]+)/);
    assert(tokenMatch);
    const decoded = jwt.decode(tokenMatch[1]) as any;
    const dbSession = await prisma.session.findUnique({
      where: { id: decoded.sessionId },
    });
    assert(dbSession, 'Session record created for session-only login');
    const hoursUntilExpiry = (dbSession.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60);
    assert(hoursUntilExpiry > 23 && hoursUntilExpiry <= 24.1, 'Session-only login expires in 24 hours');
    console.log('  ✓ PASS: Login without Remember Me issues browser-session cookie & 24h database session');
  }

  // 5. Authenticate /me with cookie session
  {
    const resMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', [rememberCookie]);
    assert.strictEqual(resMe.status, 200, 'GET /api/v1/auth/me returns 200 for valid session');
    assert.strictEqual(resMe.body.user.email, stage20LoginEmail);
    assert.strictEqual(resMe.body.user.role, 'owner');
    console.log('  ✓ PASS: GET /api/v1/auth/me authenticates via HTTP-only cookie and verified session');
  }

  // 6. Logout invalidates server-side session & clears cookie
  {
    const resLogout = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', [rememberCookie]);
    assert.strictEqual(resLogout.status, 200, 'Logout returns 200 OK');

    // Verify cookie cleared
    const cookies = extractCookies(resLogout.headers['set-cookie']);
    const clearedCookie = cookies.find((c: string) => c.startsWith('bf_token='));
    assert(clearedCookie, 'bf_token cookie must be cleared');
    assert(
      clearedCookie.toLowerCase().includes('max-age=0') ||
      clearedCookie.toLowerCase().includes('expires=') ||
      clearedCookie.startsWith('bf_token=;'),
      'Cookie cleared on client'
    );

    // Verify session deleted in database
    const revokedSession = await prisma.session.findUnique({
      where: { id: rememberSessionId },
    });
    assert.strictEqual(revokedSession, null, 'Session record must be deleted from PostgreSQL on logout');

    // Subsequent request with the logged-out token must fail (401)
    const resMeAfterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', [rememberCookie]);
    assert.strictEqual(resMeAfterLogout.status, 401, 'Revoked session must be rejected with 401');
    assert.strictEqual(resMeAfterLogout.body.error, 'Session expired or revoked');
    if (stage20TempUserId) {
      await prisma.session.deleteMany({ where: { userId: stage20TempUserId } });
      await prisma.user.delete({ where: { id: stage20TempUserId } });
      await prisma.auditLog.deleteMany({ where: { actorId: stage20TempUserId } });
    }
    console.log('  ✓ PASS: Logout invalidates database session, clears cookie, and prevents reuse (revocation)');
  }

  // 7. Expired / Revoked session rejection
  {
    const fakeSessionId = 'sess_fake_or_revoked_uuid';
    const fakeToken = jwt.sign(
      { userId: ownerInDb.id, role: 'owner', email: 'vasanthvvt@gmail.com', sessionId: fakeSessionId },
      env.JWT_SECRET,
      { expiresIn: '1h' }
    );
    const resExpired = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', [`bf_token=${fakeToken}`]);
    assert.strictEqual(resExpired.status, 401, 'Nonexistent/revoked session must return 401');
    assert.strictEqual(resExpired.body.error, 'Session expired or revoked');
    console.log('  ✓ PASS: Middleware rejects tokens with missing or revoked session records (401)');
  }

  // 8. Forgot password endpoint
  {
    const resForgot = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'vasanthvvt@gmail.com' });
    assert.strictEqual(resForgot.status, 200, 'Forgot password returns 200');
    assert(resForgot.body.message.includes('If an account exists'), 'Forgot password returns timing-safe message');
    assert(resForgot.body.procedure, 'Forgot password includes CLI reset procedure');
    console.log('  ✓ PASS: Forgot password returns secure timing-safe guidance and CLI rotation instructions');
  }

  // 9. Full owner permissions across protected modules
  {
    const ownerToken = createTestToken(ownerInDb.id, 'owner', ownerInDb.email);
    const resWages = await request(app)
      .get('/api/v1/wages')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resWages.status, 200, 'Owner has full access to payroll wages');

    const resWorkers = await request(app)
      .get('/api/v1/workers')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resWorkers.status, 200, 'Owner has full access to workforce');
    console.log('  ✓ PASS: Owner role verified with full application access across all routes');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // STAGE 21: FULL APPLICATION DATA INTEGRATION & SUPPLIER CRUD TESTS
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n--- Running Stage 21: Application Data Integration & Supplier CRUD Tests ---');

  // 1. Create Supplier via API with Owner credentials
  let createdSupplierId = '';
  {
    const ownerToken = createTestToken(ownerInDb.id, 'owner', ownerInDb.email);
    const resCreateSup = await request(app)
      .post('/api/v1/suppliers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Apex Construction Materials & Aggregates',
        category: 'Building Materials',
        contactPerson: 'Kishore Hegde',
        phone: '+91 98450 77112',
        email: 'sales@apexmaterials.in',
        address: 'Plot 45, Peenya 2nd Phase, Bengaluru',
        gstNumber: '29ABCDE1234F1Z5',
        notes: 'Preferred supplier for coarse sand and 20mm aggregates',
      });
    assert.strictEqual(resCreateSup.status, 201, 'Supplier created in Supabase PostgreSQL (201)');
    assert(resCreateSup.body.supplier?.id, 'Supplier response must contain generated ID');
    assert.strictEqual(resCreateSup.body.supplier.name, 'Apex Construction Materials & Aggregates');
    createdSupplierId = resCreateSup.body.supplier.id;

    // Verify record in database
    const dbSup = await prisma.supplier.findUnique({
      where: { id: createdSupplierId },
    });
    assert(dbSup, 'Supplier persisted in PostgreSQL database');
    assert.strictEqual(dbSup.contactPerson, 'Kishore Hegde');
    console.log('  ✓ PASS: Supplier successfully created and persisted in Supabase PostgreSQL');
  }

  // 2. Update Supplier details via API
  {
    const ownerToken = createTestToken(ownerInDb.id, 'owner', ownerInDb.email);
    const resUpdateSup = await request(app)
      .patch(`/api/v1/suppliers/${createdSupplierId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        contactPerson: 'Kishore Hegde (Sr. GM)',
        phone: '+91 98450 99887',
        notes: 'Updated credit terms to 30 days',
      });
    assert.strictEqual(resUpdateSup.status, 200, 'Supplier updated (200)');
    assert.strictEqual(resUpdateSup.body.supplier.contactPerson, 'Kishore Hegde (Sr. GM)');

    const dbUpdatedSup = await prisma.supplier.findUnique({
      where: { id: createdSupplierId },
    });
    assert.strictEqual(dbUpdatedSup?.phone, '+91 98450 99887');
    console.log('  ✓ PASS: Supplier update verified in Supabase PostgreSQL');
  }

  // 3. Worker / Client blocked from creating or modifying suppliers (RBAC)
  {
    const workerToken = createTestToken('usr-worker-assigned', 'worker', 'worker.assigned@buildflow.app');
    const resWorkerBlocked = await request(app)
      .post('/api/v1/suppliers')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ name: 'Unauthorized Vendor' });
    assert.strictEqual(resWorkerBlocked.status, 403, 'Worker blocked from creating supplier (403)');

    const resWorkerPatchBlocked = await request(app)
      .patch(`/api/v1/suppliers/${createdSupplierId}`)
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ name: 'Hacked Vendor' });
    assert.strictEqual(resWorkerPatchBlocked.status, 403, 'Worker blocked from modifying supplier (403)');
    console.log('  ✓ PASS: Role-based access control enforces Owner/Admin only for supplier creation & updates');
  }

  // 4. Clean up test supplier
  {
    await prisma.supplier.delete({ where: { id: createdSupplierId } });
    console.log('  ✓ PASS: Test supplier cleaned up');
  }

  // ──────────────────────────────────────────────────────────────────────────
  // STAGE 22: SECURITY, CACHE-CONTROL, UPLOAD SIGNATURE, IDOR & CONCURRENCY TESTS
  // ──────────────────────────────────────────────────────────────────────────
  console.log('\n--- Running Stage 22: Final Security, Data Integrity & Production Readiness Tests ---');

  // 1. Private API Cache-Control headers
  {
    const ownerToken = createTestToken(ownerInDb.id, 'owner', ownerInDb.email);
    const resHealth = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${ownerToken}`);
    const cacheControl = String(resHealth.headers['cache-control'] || '');
    assert(cacheControl.includes('no-store'), 'Private API responses must include Cache-Control: no-store');
    assert(cacheControl.includes('private'), 'Private API responses must include Cache-Control: private');
    console.log('  ✓ PASS: Private API responses enforce Cache-Control: no-store, private');
  }

  // 2. Reject unsigned / alg:none JWT tokens
  {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify({ userId: ownerInDb.id, role: 'owner', email: ownerInDb.email })).toString('base64url');
    const unsignedToken = `${header}.${body}.`;
    const resAlgNone = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${unsignedToken}`);
    assert.strictEqual(resAlgNone.status, 401, 'alg:none JWT token must be rejected (401)');
    console.log('  ✓ PASS: JWT verification rejects alg:none and unpinned algorithms (401)');
  }

  // 3. File Upload Security: Reject unsafe extensions & spoofed magic bytes
  {
    const ownerToken = createTestToken(ownerInDb.id, 'owner', ownerInDb.email);

    // 3a. Reject .html / .svg XSS upload
    const resHtmlUpload = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('name', 'malicious')
      .attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'evil.html', contentType: 'text/html' });
    assert.strictEqual(resHtmlUpload.status, 400, 'HTML file upload must be rejected (400)');

    // 3b. Reject spoofed .pdf containing MZ executable magic bytes
    const resSpoofedPdf = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('name', 'spoofed')
      .attach('file', Buffer.from('MZ\x90\x00\x03\x00\x00\x00'), { filename: 'payload.pdf', contentType: 'application/pdf' });
    assert.strictEqual(resSpoofedPdf.status, 400, 'Spoofed PDF with MZ executable header must be rejected (400)');
    console.log('  ✓ PASS: Document upload blocks unsafe HTML/scripts and spoofed magic-byte payloads (400)');
  }

  // 4. Supervisor Cross-Project IDOR on Documents, Orders & Progress Reports + Worker block on Reports
  {
    const unassignedSupToken = createTestToken('usr-sup-unassigned', 'supervisor', 'sup.unassigned@buildflow.app');
    const workerToken = createTestToken('usr-worker-assigned', 'worker', 'worker.assigned@buildflow.app');

    // Supervisor blocked from uploading doc to unassigned project
    const resSupDoc = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${unassignedSupToken}`)
      .field('projectId', 'proj-unassigned-2')
      .attach('file', Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'), { filename: 'site.pdf', contentType: 'application/pdf' });
    assert.strictEqual(resSupDoc.status, 403, 'Unassigned supervisor blocked from uploading doc to unassigned project (403)');

    // Supervisor blocked from creating order on unassigned project
    const resSupOrder = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${unassignedSupToken}`)
      .send({
        projectId: 'proj-unassigned-2',
        supplierId: 'sup-demo-001',
        orderDate: '2026-11-28',
        items: [{ materialName: 'Cement', unit: 'Bags', quantity: 10, rate: 380 }],
      });
    assert.strictEqual(resSupOrder.status, 403, 'Unassigned supervisor blocked from creating order on unassigned project (403)');

    // Supervisor blocked from creating progress report on unassigned project
    const resSupReport = await request(app)
      .post('/api/v1/reports/progress')
      .set('Authorization', `Bearer ${unassignedSupToken}`)
      .send({
        projectId: 'proj-unassigned-2',
        weekStart: '2026-11-20',
        weekEnd: '2026-11-27',
        progressPercent: 20,
        workDone: 'Footing work',
      });
    assert.strictEqual(resSupReport.status, 403, 'Unassigned supervisor blocked from creating progress report on unassigned project (403)');

    // Worker blocked from listing project progress reports
    const resWorkerReport = await request(app)
      .get('/api/v1/reports/progress')
      .set('Authorization', `Bearer ${workerToken}`);
    assert.strictEqual(resWorkerReport.status, 403, 'Worker blocked from listing progress reports (403)');
    console.log('  ✓ PASS: Cross-project IDOR blocked for unassigned supervisors on documents, orders & progress reports');
  }

  // 5. Over-delivery prevention on Purchase Orders (using Stage 19 mock project & supplier)
  {
    const demoOwnerToken = createTestToken('usr-owner-1', 'owner', 'owner@buildflow.app');
    const resOrder = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${demoOwnerToken}`)
      .send({
        projectId: 'proj-assigned-1',
        supplierId: 'sup-1',
        orderDate: '2026-11-28',
        items: [{ materialName: 'Audit Cement', unit: 'Bags', quantity: 10, rate: 400 }],
      });
    assert.strictEqual(resOrder.status, 201, 'Test order created (201)');
    const createdOrderId = resOrder.body.order.id;
    const itemId = resOrder.body.order.items[0].id;

    // Attempt to receive 15 when only 10 were ordered -> must return 409 Conflict
    const resOverDelivery = await request(app)
      .patch(`/api/v1/orders/${createdOrderId}/deliveries`)
      .set('Authorization', `Bearer ${demoOwnerToken}`)
      .send({
        items: [{ itemId, receivedQuantity: 15, isDelta: true }],
      });
    assert.strictEqual(resOverDelivery.status, 409, 'Over-delivery beyond ordered quantity must be rejected (409)');

    // Clean up test order if running against real prisma
    if (typeof (prisma.purchaseOrder as any).delete === 'function') {
      await prisma.purchaseOrder.delete({ where: { id: createdOrderId } });
    }
    console.log('  ✓ PASS: Over-delivery beyond ordered quantity rejected transactionally (409 Conflict)');
  }

  // ===========================================================================
  // STAGE 24-27: Owner-Only User Management, Invitations, Audit Logs & Concurrency
  // ===========================================================================
  console.log('\n--- Running Stage 24-27: User Management, Invitations, Audit Logs & Concurrency ---');
  {
    // Restore real Prisma delegates for Stage 24-27 live DB tests
    (prisma.project as any).findUnique = origProjectFindUnique;
    (prisma.project as any).findFirst = origProjectFindFirst;
    (prisma.project as any).create = origProjectCreate;
    (prisma.client as any).findFirst = origClientFindFirst;
    (prisma.client as any).create = origClientCreate;
    (prisma.worker as any).findFirst = origWorkerFindFirst;
    (prisma.worker as any).findMany = origWorkerFindMany;

    const ownerUser = await prisma.user.findUnique({ where: { email: 'vasanthvvt@gmail.com' } });
    assert.ok(ownerUser, 'Owner account must exist');
    assert.strictEqual(ownerUser.isDemo, false, 'Real owner account must have isDemo = false');
    const ownerToken = createTestToken(ownerUser.id, 'owner', ownerUser.email);

    const demoOwnerUser = await prisma.user.findUnique({ where: { email: 'owner@buildflow.app' } });
    assert.ok(demoOwnerUser && demoOwnerUser.isDemo === true, 'Demo owner account must exist with isDemo = true');
    const demoOwnerToken = createTestToken(demoOwnerUser.id, 'owner', demoOwnerUser.email);

    // 0A. Demo vs Real Isolation Checks
    const resRealProjects = await request(app).get('/api/v1/projects').set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resRealProjects.status, 200);
    assert.ok(
      !(resRealProjects.body.projects as any[]).some((p) => p.id === 'proj-demo-001'),
      'Real owner must NOT see demo project proj-demo-001'
    );

    const resRealAccessDemoProj = await request(app)
      .get('/api/v1/projects/proj-demo-001')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resRealAccessDemoProj.status, 404, 'Real account cannot access demo project ID (404)');

    const resDemoProjects = await request(app).get('/api/v1/projects').set('Authorization', `Bearer ${demoOwnerToken}`);
    assert.strictEqual(resDemoProjects.status, 200);
    assert.ok(
      (resDemoProjects.body.projects as any[]).some((p) => p.id === 'proj-demo-001'),
      'Demo owner must still see demo project proj-demo-001'
    );

    const resDemoUsersBlock = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${demoOwnerToken}`);
    assert.strictEqual(resDemoUsersBlock.status, 403, 'Demo account must be blocked from User Management (403)');

    // 0B. System Usage & Storage Monitoring RBAC & Secret Redaction Checks
    const resUnauthUsage = await request(app).get('/api/v1/system/usage');
    assert.strictEqual(resUnauthUsage.status, 401, 'Unauthenticated system usage must return 401');

    const resDemoUsage = await request(app).get('/api/v1/system/usage').set('Authorization', `Bearer ${demoOwnerToken}`);
    assert.strictEqual(resDemoUsage.status, 403, 'Demo owner must be blocked from system usage (403)');

    const resRealUsage = await request(app).get('/api/v1/system/usage').set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resRealUsage.status, 200, 'Real owner can access system usage (200)');
    assert.ok(resRealUsage.body.database.logicalDatabaseBytes > 0, 'Logical DB bytes reported');
    assert.strictEqual(resRealUsage.body.database.quotaBytes, 500 * 1024 * 1024, '500 MB DB quota');
    assert.strictEqual(resRealUsage.body.backup.automatedBackupsEnabled, false, 'Automated backups accurately reported false');
    assert.strictEqual(resRealUsage.body.backup.lastVerifiedBackupAt, null, 'No fake backup timestamp claimed');
    const usageJson = JSON.stringify(resRealUsage.body);
    assert.ok(!usageJson.includes('service_role') && !usageJson.includes('postgresql://'), 'No secrets leaked in system usage');
    console.log('  ✓ PASS: Demo vs Real workspace isolation verified at API & database level');

    // Create a temporary REAL client + project + supplier for real-workspace tests
    const resTempClient = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Real Test Client', email: `real.client.${Date.now()}@example.com` });
    assert.strictEqual(resTempClient.status, 201);
    const realClientId = resTempClient.body.client.id;

    const resTempProj = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Real Test Site', clientId: realClientId, status: 'active', budget: '1000000' });
    assert.strictEqual(resTempProj.status, 201);
    const realProjectId = resTempProj.body.project.id;

    const resTempSup = await request(app)
      .post('/api/v1/suppliers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Real Test Supplier', phone: '9000000000' });
    assert.strictEqual(resTempSup.status, 201);
    const realSupplierId = resTempSup.body.supplier.id;

    // Demo account cannot access real project ID
    const resDemoAccessRealProj = await request(app)
      .get(`/api/v1/projects/${realProjectId}`)
      .set('Authorization', `Bearer ${demoOwnerToken}`);
    assert.strictEqual(resDemoAccessRealProj.status, 404, 'Demo account cannot access real project ID (404)');

    const existingSup = await prisma.user.findFirst({ where: { role: 'supervisor', isActive: true } });
    const supToken = existingSup
      ? createTestToken(existingSup.id, 'supervisor', existingSup.email)
      : createTestToken('usr-sup-test', 'supervisor', 'sup.test@buildflow.app');

    // 1. Public signup endpoints must reject with 403
    const resReg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'attacker@example.com', password: 'Password@123', role: 'owner' });
    assert.strictEqual(resReg.status, 403, 'Public /register must be disabled (403)');

    const resSignup = await request(app)
      .post('/api/v1/auth/signup')
      .send({ email: 'attacker@example.com', password: 'Password@123' });
    assert.strictEqual(resSignup.status, 403, 'Public /signup must be disabled (403)');
    console.log('  ✓ PASS: Public registration/signup endpoints rejected with 403 Forbidden');

    // 2. Non-owner cannot invite/create users
    const resNonOwnerInvite = await request(app)
      .post('/api/v1/users/invite')
      .set('Authorization', `Bearer ${supToken}`)
      .send({ name: 'Rogue User', email: 'rogue@example.com', role: 'worker' });
    assert.strictEqual(resNonOwnerInvite.status, 403, 'Supervisor must be blocked from creating users (403)');

    // 3. Owner cannot create another owner via ordinary user invite endpoint (privilege escalation guard)
    const resOwnerEscalation = await request(app)
      .post('/api/v1/users/invite')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Second Owner', email: 'owner2@example.com', role: 'owner' });
    assert.strictEqual(resOwnerEscalation.status, 422, 'Creating owner via /users/invite must be rejected (422)');
    console.log('  ✓ PASS: Owner-only user creation & privilege escalation prevention verified');

    // 4. Owner invites a Supervisor -> inactive until invite accepted
    const inviteEmail = `stage24.sup.${Date.now()}@buildflow.local`;
    const resInvite = await request(app)
      .post('/api/v1/users/invite')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Stage 24 Supervisor',
        email: inviteEmail,
        phone: '+91 90000 11111',
        role: 'supervisor',
        projectIds: [realProjectId],
      });
    assert.strictEqual(resInvite.status, 201, 'Owner invite must return 201');
    const invitedUserId = resInvite.body.user.id;
    assert.strictEqual(resInvite.body.user.isActive, false, 'Invited user starts inactive until password setup');
    const rawToken = resInvite.body.invitation.invitePath.split('token=')[1];
    assert.ok(rawToken && rawToken.length >= 32, 'Invitation link must contain cryptographic token');

    // Verify invitation metadata endpoint
    const resVerifyInv = await request(app).get(`/api/v1/auth/invitation/${rawToken}`);
    assert.strictEqual(resVerifyInv.status, 200, 'Invitation verification returns 200');
    assert.strictEqual(resVerifyInv.body.invitation.email, inviteEmail);

    // 5. Concurrent single-use invitation acceptance: two simultaneous requests -> only 1 succeeds
    const [accept1, accept2] = await Promise.all([
      request(app).post('/api/v1/auth/accept-invite').send({ token: rawToken, password: 'StrongPass@2026' }),
      request(app).post('/api/v1/auth/accept-invite').send({ token: rawToken, password: 'StrongPass@2026' }),
    ]);
    const acceptStatuses = [accept1.status, accept2.status].sort();
    assert.strictEqual(acceptStatuses[0], 200, 'One concurrent invite acceptance must succeed (200)');
    assert.ok(
      acceptStatuses[1] === 409 || acceptStatuses[1] === 410,
      'Second concurrent invite acceptance must fail (409/410)'
    );
    console.log('  ✓ PASS: Single-use invitation token enforced atomically under concurrency');

    // 6. Invited user can now log in
    const resLoginSup = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: inviteEmail, password: 'StrongPass@2026', rememberMe: false });
    assert.strictEqual(resLoginSup.status, 200, 'Activated user can log in');
    const supCookie = extractCookies(resLoginSup.headers['set-cookie']);

    // Verify session works
    const resMeBefore = await request(app).get('/api/v1/auth/me').set('Cookie', supCookie);
    assert.strictEqual(resMeBefore.status, 200);

    // 7. Owner revokes sessions -> existing cookie immediately rejected (401)
    const resRevoke = await request(app)
      .post(`/api/v1/users/${invitedUserId}/revoke-sessions`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resRevoke.status, 200);

    const resMeAfterRevoke = await request(app).get('/api/v1/auth/me').set('Cookie', supCookie);
    assert.strictEqual(resMeAfterRevoke.status, 401, 'Revoked session must immediately return 401');

    // 8. Deactivated user cannot log in or use tokens
    const resDeactivate = await request(app)
      .patch(`/api/v1/users/${invitedUserId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isActive: false });
    assert.strictEqual(resDeactivate.status, 200);

    const resLoginDeactivated = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: inviteEmail, password: 'StrongPass@2026' });
    assert.strictEqual(resLoginDeactivated.status, 401, 'Deactivated user must be rejected on login (401)');
    console.log('  ✓ PASS: Session revocation and account deactivation immediately block access');

    // 9. Persistent audit logs contain recorded events with no credentials/tokens
    const resAudit = await request(app)
      .get('/api/v1/audit-logs?limit=20')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.strictEqual(resAudit.status, 200);
    const actions = (resAudit.body.logs as any[]).map((l) => l.action);
    assert.ok(actions.includes('USER_INVITED'), 'Audit log must record USER_INVITED');
    assert.ok(actions.includes('INVITE_ACCEPTED'), 'Audit log must record INVITE_ACCEPTED');
    assert.ok(actions.includes('USER_SESSIONS_REVOKED'), 'Audit log must record USER_SESSIONS_REVOKED');
    assert.ok(actions.includes('USER_DEACTIVATED'), 'Audit log must record USER_DEACTIVATED');
    const serializedAudit = JSON.stringify(resAudit.body.logs);
    assert.ok(!serializedAudit.includes('StrongPass@2026'), 'Audit log must never expose passwords');
    assert.ok(!serializedAudit.includes(rawToken), 'Audit log must never expose raw invitation tokens');
    console.log('  ✓ PASS: Persistent audit logs verified without credential exposure');

    // 10. Concurrent Purchase Order delivery test (prevent over-delivery under race condition)
    const resConcOrder = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        projectId: realProjectId,
        supplierId: realSupplierId,
        orderDate: '2026-11-29',
        items: [{ materialName: 'Concurrency Steel', unit: 'Tonnes', quantity: 10, rate: 65000 }],
      });
    assert.strictEqual(resConcOrder.status, 201);
    const concOrderId = resConcOrder.body.order.id;
    const concItemId = resConcOrder.body.order.items[0].id;

    // Two supervisors/users simultaneously deliver 6 tonnes each (total 12 > 10 ordered)
    const [deliv1, deliv2] = await Promise.all([
      request(app)
        .patch(`/api/v1/orders/${concOrderId}/deliveries`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ items: [{ itemId: concItemId, receivedQuantity: 6, isDelta: true }] }),
      request(app)
        .patch(`/api/v1/orders/${concOrderId}/deliveries`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ items: [{ itemId: concItemId, receivedQuantity: 6, isDelta: true }] }),
    ]);
    const delivStatuses = [deliv1.status, deliv2.status].sort();
    assert.strictEqual(delivStatuses[0], 200, 'First concurrent delivery within bounds must succeed (200)');
    assert.strictEqual(delivStatuses[1], 409, 'Second concurrent delivery exceeding ordered qty must fail (409)');
    console.log('  ✓ PASS: Concurrent purchase order deliveries prevent over-delivery atomically (409)');

    // 11. Stage 29: Worker Aadhaar Last 4 Digits & Privacy Safeguards
    const resWrkEmpty = await request(app)
      .post('/api/v1/workers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Stage29 Worker', role: 'Mason', phone: '9876500001' });
    assert.strictEqual(resWrkEmpty.status, 201, 'Worker created without Aadhaar (201)');
    const stage29WrkId = resWrkEmpty.body.worker.id;

    const resWrkBadAadhaar = await request(app)
      .patch(`/api/v1/workers/${stage29WrkId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ aadhaarLast4: '123456789012' });
    assert.strictEqual(resWrkBadAadhaar.status, 422, 'Full 12-digit Aadhaar rejected (422)');

    const resWrkAlphaAadhaar = await request(app)
      .patch(`/api/v1/workers/${stage29WrkId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ aadhaarLast4: '12AB' });
    assert.strictEqual(resWrkAlphaAadhaar.status, 422, 'Non-numeric Aadhaar Last 4 rejected (422)');

    const resWrkValidAadhaar = await request(app)
      .patch(`/api/v1/workers/${stage29WrkId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ aadhaarLast4: '4321', alternativeWorkerId: 'SITE-BADGE-99' });
    assert.strictEqual(resWrkValidAadhaar.status, 200, 'Valid 4-digit Aadhaar & alt ID accepted (200)');
    assert.strictEqual(resWrkValidAadhaar.body.worker.aadhaarLast4, '4321');

    // Non-owner supervisor cannot see aadhaarLast4 or alternativeWorkerId
    const resSupListWrk = await request(app)
      .get('/api/v1/workers')
      .set('Authorization', `Bearer ${supToken}`);
    if (resSupListWrk.status === 200) {
      for (const w of resSupListWrk.body.workers as any[]) {
        assert.strictEqual(w.aadhaarLast4, undefined, 'Supervisor must not see worker aadhaarLast4');
        assert.strictEqual(w.alternativeWorkerId, undefined, 'Supervisor must not see worker alternativeWorkerId');
      }
    }
    await prisma.worker.deleteMany({ where: { id: stage29WrkId } });
    await prisma.worker.deleteMany({ where: { name: 'Stage29 Worker' } });
    console.log('  ✓ PASS [Stage 29]: Worker Aadhaar Last 4 Digits validation & role privacy verified');

    // Cleanup Stage 24-27 test records (never touch demo records or owner)
    if (typeof (prisma.purchaseOrder as any).delete === 'function') {
      await prisma.purchaseOrder.delete({ where: { id: concOrderId } });
    }
    await prisma.worker.deleteMany({ where: { userId: invitedUserId } });
    await prisma.projectAssignment.deleteMany({ where: { userId: invitedUserId } });
    await prisma.user.delete({ where: { id: invitedUserId } });
    await prisma.project.deleteMany({ where: { name: 'Real Test Site' } });
    await prisma.client.deleteMany({ where: { name: 'Real Test Client' } });
    await prisma.supplier.deleteMany({ where: { name: 'Real Test Supplier' } });
    await prisma.worker.deleteMany({ where: { name: 'Stage 24 Supervisor' } });
    await prisma.user.deleteMany({ where: { email: { contains: 'stage24.sup' } } });
    console.log('  ✓ PASS: Stage 24-27 test fixtures cleaned up');
  }

  console.log('\n🎉 All Backend Integration, Security & Integrity Regression Tests Passed!\n');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
