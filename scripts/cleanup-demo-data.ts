/**
 * BuildFlow Safe Demo Data Cleanup Script
 *
 * Identifies confirmed seed/demo records from prisma/seed.ts and leftover test fixtures.
 * Defaults to DRY-RUN mode (read-only).
 * Requires explicit --confirm-production-cleanup flag to execute deletions.
 *
 * Usage:
 *   npx tsx scripts/cleanup-demo-data.ts --dry-run
 *   npx tsx scripts/cleanup-demo-data.ts --confirm-production-cleanup
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const PROTECTED_OWNER_EMAIL = 'vasanthvvt@gmail.com';

const DEMO_USER_EMAILS = [
  'owner@buildflow.app',
  'admin@buildflow.app',
  'supervisor@buildflow.app',
  'worker@buildflow.app',
  'client@buildflow.app',
];

const DEMO_PROJECT_IDS = ['proj-demo-001'];
const DEMO_SUPPLIER_IDS = ['sup-demo-001'];
const DEMO_MATERIAL_IDS = ['mat-demo-001'];

interface CleanupItem {
  table: string;
  count: number;
  ids: string[];
  reason: string;
  relatedAffected: string;
  proposedAction: string;
}

async function main() {
  const args = process.argv.slice(2);
  const isExecute = args.includes('--confirm-production-cleanup');
  const isDryRun = !isExecute || args.includes('--dry-run');

  console.log('====================================================================');
  console.log(isDryRun
    ? '🔍 BuildFlow Demo Data Cleanup — DRY RUN (NO DATA WILL BE DELETED)'
    : '⚠️  BuildFlow Demo Data Cleanup — EXECUTING CONFIRMED CLEANUP');
  console.log('====================================================================\n');

  // 1. Verify protected owner account exists and will NEVER be touched
  const protectedOwner = await prisma.user.findUnique({
    where: { email: PROTECTED_OWNER_EMAIL },
    select: { id: true, email: true, role: true, isActive: true },
  });

  if (!protectedOwner || protectedOwner.role !== 'owner') {
    throw new Error(`SAFETY ABORT: Protected owner account ${PROTECTED_OWNER_EMAIL} not found or invalid role.`);
  }
  console.log(`🛡️  Protected Owner Verified: ${protectedOwner.email} (id: ${protectedOwner.id}, role: ${protectedOwner.role})\n`);

  // 2. Identify confirmed demo users (never matching protected owner)
  const demoUsers = await prisma.user.findMany({
    where: {
      email: { in: DEMO_USER_EMAILS.filter((e) => e !== PROTECTED_OWNER_EMAIL) },
    },
    select: { id: true, email: true, name: true, role: true },
  });
  const demoUserIds = demoUsers.map((u) => u.id);

  // 3. Identify sessions belonging strictly to demo users
  const demoSessions = demoUserIds.length > 0
    ? await prisma.session.findMany({
        where: { userId: { in: demoUserIds } },
        select: { id: true },
      })
    : [];

  // 4. Identify demo clients linked to demo users
  const demoClients = demoUserIds.length > 0
    ? await prisma.client.findMany({
        where: { userId: { in: demoUserIds } },
        select: { id: true, name: true, email: true },
      })
    : [];
  const demoClientIds = demoClients.map((c) => c.id);

  // 5. Identify demo workers linked to demo users
  const demoWorkers = demoUserIds.length > 0
    ? await prisma.worker.findMany({
        where: { userId: { in: demoUserIds } },
        select: { id: true, name: true, role: true },
      })
    : [];
  const demoWorkerIds = demoWorkers.map((w) => w.id);

  // 6. Identify demo projects (explicit demo ID or belonging to demo client)
  const demoProjects = await prisma.project.findMany({
    where: {
      OR: [
        { id: { in: DEMO_PROJECT_IDS } },
        ...(demoClientIds.length > 0 ? [{ clientId: { in: demoClientIds } }] : []),
      ],
    },
    select: { id: true, name: true },
  });
  const demoProjectIds = demoProjects.map((p) => p.id);

  // 7. Identify demo suppliers (explicit seed ID + leftover integration test supplier)
  const demoSuppliers = await prisma.supplier.findMany({
    where: {
      OR: [
        { id: { in: DEMO_SUPPLIER_IDS } },
        {
          AND: [
            { name: 'Apex Construction Materials & Aggregates' },
            { email: 'sales@apexmaterials.in' },
          ],
        },
      ],
    },
    select: { id: true, name: true, email: true },
  });
  const demoSupplierIds = demoSuppliers.map((s) => s.id);

  // 8. Identify demo materials
  const demoMaterials = await prisma.material.findMany({
    where: { id: { in: DEMO_MATERIAL_IDS } },
    select: { id: true, name: true },
  });
  const demoMaterialIds = demoMaterials.map((m) => m.id);

  // 9. Safety check: verify zero unexpected child business records are attached to these demo parents
  const [
    attCount,
    expCount,
    wageCount,
    advCount,
    poCount,
    docCount,
    repCount,
    cpCount,
    txnCount,
    rateCount,
    spCount,
  ] = await Promise.all([
    prisma.attendance.count({
      where: { OR: [{ projectId: { in: demoProjectIds } }, { workerId: { in: demoWorkerIds } }] },
    }),
    prisma.expense.count({ where: { projectId: { in: demoProjectIds } } }),
    prisma.wage.count({
      where: { OR: [{ projectId: { in: demoProjectIds } }, { workerId: { in: demoWorkerIds } }] },
    }),
    prisma.advance.count({ where: { workerId: { in: demoWorkerIds } } }),
    prisma.purchaseOrder.count({
      where: { OR: [{ projectId: { in: demoProjectIds } }, { supplierId: { in: demoSupplierIds } }] },
    }),
    prisma.document.count({ where: { projectId: { in: demoProjectIds } } }),
    prisma.progressReport.count({
      where: { OR: [{ projectId: { in: demoProjectIds } }, { supervisorId: { in: demoWorkerIds } }] },
    }),
    prisma.clientPayment.count({
      where: { OR: [{ projectId: { in: demoProjectIds } }, { clientId: { in: demoClientIds } }] },
    }),
    prisma.materialTransaction.count({
      where: {
        OR: [
          { projectId: { in: demoProjectIds } },
          { supplierId: { in: demoSupplierIds } },
          { materialId: { in: demoMaterialIds } },
        ],
      },
    }),
    prisma.supplierRate.count({
      where: {
        OR: [
          { projectId: { in: demoProjectIds } },
          { supplierId: { in: demoSupplierIds } },
          { materialId: { in: demoMaterialIds } },
        ],
      },
    }),
    prisma.supplierPayment.count({ where: { supplierId: { in: demoSupplierIds } } }),
  ]);

  const childRecordTotal =
    attCount + expCount + wageCount + advCount + poCount + docCount + repCount + cpCount + txnCount + rateCount + spCount;

  if (childRecordTotal > 0) {
    console.warn('⚠️  WARNING: Child business records exist attached to demo parents:');
    console.warn({ attCount, expCount, wageCount, advCount, poCount, docCount, repCount, cpCount, txnCount, rateCount, spCount });
    throw new Error('SAFETY ABORT: Demo parent records have child transactions. Manual review required before deletion.');
  }

  const report: CleanupItem[] = [
    {
      table: 'sessions',
      count: demoSessions.length,
      ids: demoSessions.map((s) => s.id),
      reason: 'Sessions belonging strictly to @buildflow.app demo user accounts',
      relatedAffected: 'None (demo user sessions only)',
      proposedAction: 'DELETE inside transaction',
    },
    {
      table: 'projects',
      count: demoProjects.length,
      ids: demoProjects.map((p) => `${p.id} (${p.name})`),
      reason: 'Seeded demo project id "proj-demo-001" from prisma/seed.ts',
      relatedAffected: '0 attendance, 0 expenses, 0 orders, 0 documents',
      proposedAction: 'DELETE inside transaction',
    },
    {
      table: 'clients',
      count: demoClients.length,
      ids: demoClients.map((c) => `${c.id} (${c.name})`),
      reason: 'Seeded demo client linked to client@buildflow.app',
      relatedAffected: 'proj-demo-001 (0 payments)',
      proposedAction: 'DELETE inside transaction',
    },
    {
      table: 'workers',
      count: demoWorkers.length,
      ids: demoWorkers.map((w) => `${w.id} (${w.name})`),
      reason: 'Seeded demo workers linked to supervisor@buildflow.app & worker@buildflow.app',
      relatedAffected: '0 attendance, 0 wages, 0 advances',
      proposedAction: 'DELETE inside transaction',
    },
    {
      table: 'users',
      count: demoUsers.length,
      ids: demoUsers.map((u) => `${u.email} (${u.role})`),
      reason: 'Seeded @buildflow.app demo accounts from prisma/seed.ts',
      relatedAffected: 'Demo sessions, demo client, demo workers',
      proposedAction: 'DELETE inside transaction (vasanthvvt@gmail.com preserved)',
    },
    {
      table: 'suppliers',
      count: demoSuppliers.length,
      ids: demoSuppliers.map((s) => `${s.id} (${s.name})`),
      reason: 'Seeded "sup-demo-001" + leftover test supplier "Apex Construction Materials & Aggregates"',
      relatedAffected: '0 orders, 0 transactions, 0 rates',
      proposedAction: 'DELETE inside transaction',
    },
    {
      table: 'materials',
      count: demoMaterials.length,
      ids: demoMaterials.map((m) => `${m.id} (${m.name})`),
      reason: 'Seeded demo material "mat-demo-001" from prisma/seed.ts',
      relatedAffected: '0 transactions, 0 order items',
      proposedAction: 'DELETE inside transaction',
    },
  ];

  console.log('📋 Cleanup Identification Report:');
  console.table(
    report.map((r) => ({
      Table: r.table,
      Count: r.count,
      Reason: r.reason,
      Related: r.relatedAffected,
      Action: r.proposedAction,
    }))
  );

  for (const item of report) {
    if (item.count > 0) {
      console.log(`  • ${item.table}: ${item.ids.join(', ')}`);
    }
  }

  const totalToDelete = report.reduce((sum, r) => sum + r.count, 0);
  console.log(`\nTotal confirmed demo records identified: ${totalToDelete}`);

  if (isDryRun) {
    console.log('\n✅ DRY-RUN COMPLETE: No records were modified or deleted.');
    console.log('   To execute this cleanup, run with: --confirm-production-cleanup');
    return;
  }

  if (totalToDelete === 0) {
    console.log('\n✅ Database is already clean of confirmed demo records.');
    return;
  }

  // Execute deletion inside a single atomic transaction in strict FK order
  await prisma.$transaction(async (tx) => {
    if (demoSessions.length > 0) {
      await tx.session.deleteMany({ where: { id: { in: demoSessions.map((s) => s.id) } } });
    }
    if (demoProjectIds.length > 0) {
      await tx.projectAssignment.deleteMany({ where: { projectId: { in: demoProjectIds } } });
      await tx.project.deleteMany({ where: { id: { in: demoProjectIds } } });
    }
    if (demoClientIds.length > 0) {
      await tx.client.deleteMany({ where: { id: { in: demoClientIds } } });
    }
    if (demoWorkerIds.length > 0) {
      await tx.worker.deleteMany({ where: { id: { in: demoWorkerIds } } });
    }
    if (demoUserIds.length > 0) {
      await tx.user.deleteMany({
        where: {
          id: { in: demoUserIds },
          email: { not: PROTECTED_OWNER_EMAIL },
        },
      });
    }
    if (demoSupplierIds.length > 0) {
      await tx.supplier.deleteMany({ where: { id: { in: demoSupplierIds } } });
    }
    if (demoMaterialIds.length > 0) {
      await tx.material.deleteMany({ where: { id: { in: demoMaterialIds } } });
    }
  });

  // Verify protected owner still intact
  const verifyOwner = await prisma.user.findUnique({
    where: { email: PROTECTED_OWNER_EMAIL },
    select: { id: true, email: true, role: true, isActive: true },
  });
  if (!verifyOwner) {
    throw new Error('CRITICAL: Owner verification failed after cleanup!');
  }

  console.log(`\n✅ CLEANUP EXECUTED SUCCESSFULLY. Removed ${totalToDelete} confirmed demo records.`);
  console.log(`🛡️  Verified Owner Account Intact: ${verifyOwner.email} (${verifyOwner.role})`);
}

main()
  .catch((err) => {
    console.error('❌ Cleanup failed:', err.message || err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
