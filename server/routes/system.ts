import { Router, Request, Response } from 'express';
import { createClient } from '@supabase/supabase-js';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { authenticate, authorize } from '../middleware/authenticate.js';

const router = Router();

// Strictly restricted to real (non-demo) Owner / Admin accounts
router.use(authenticate, authorize('owner', 'admin'), (req: Request, res: Response, next) => {
  if (req.user?.isDemo) {
    res.status(403).json({ error: 'Demo accounts cannot access system usage monitoring.' });
    return;
  }
  next();
});

const DB_QUOTA_BYTES = 500 * 1024 * 1024; // 500 MB (Supabase Free Tier PostgreSQL limit)
const STORAGE_QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GB (Supabase Free Tier Storage limit)

function getWarningLevel(percent: number): 'healthy' | 'warning_70' | 'warning_85' | 'critical_95' {
  if (percent >= 95) return 'critical_95';
  if (percent >= 85) return 'warning_85';
  if (percent >= 70) return 'warning_70';
  return 'healthy';
}

// GET /api/v1/system/usage
router.get('/usage', async (_req: Request, res: Response) => {
  try {
    const startMs = Date.now();

    // 1. Database health & logical database size (pg_database_size vs public schema relation size)
    const [dbHealthRow, dbSizeRows, schemaSizeRows] = await Promise.all([
      prisma.$queryRawUnsafe<Array<{ ok: number }>>('SELECT 1 AS ok'),
      prisma.$queryRawUnsafe<Array<{ size_bytes: bigint | number }>>(
        'SELECT pg_database_size(current_database())::bigint AS size_bytes'
      ),
      prisma.$queryRawUnsafe<Array<{ schema_bytes: bigint | number }>>(
        `SELECT COALESCE(SUM(pg_total_relation_size(quote_ident(schemaname) || '.' || quote_ident(tablename))), 0)::bigint AS schema_bytes
         FROM pg_tables WHERE schemaname = 'public'`
      ),
    ]);

    const dbLatencyMs = Date.now() - startMs;
    const dbConnected = Array.isArray(dbHealthRow) && dbHealthRow.length > 0;
    const dbSizeBytes = Number(dbSizeRows[0]?.size_bytes ?? 0);
    const publicSchemaBytes = Number(schemaSizeRows[0]?.schema_bytes ?? 0);
    const dbPercentUsed = Math.round((dbSizeBytes / DB_QUOTA_BYTES) * 10000) / 100;

    // 2. Efficient aggregate counts in bounded batches to avoid exhausting pooler connections
    const [realWorkers, realProjects, realAttendance, realWages] = await Promise.all([
      prisma.worker.count({ where: { isDemo: false } }),
      prisma.project.count({ where: { isDemo: false } }),
      prisma.attendance.count({ where: { isDemo: false } }),
      prisma.wage.count({ where: { isDemo: false } }),
    ]);

    const [realExpenses, realSuppliers, realDocuments, realOrders, totalAuditLogs] = await Promise.all([
      prisma.expense.count({ where: { isDemo: false } }),
      prisma.supplier.count({ where: { isDemo: false } }),
      prisma.document.count({ where: { isDemo: false } }),
      prisma.purchaseOrder.count({ where: { isDemo: false } }),
      prisma.auditLog.count(),
    ]);

    const [docStorageAgg, realDocStorageAgg, monthlyDocGrowth, monthlyRecordGrowth] = await Promise.all([
      prisma.document.aggregate({ _sum: { size: true }, _count: true }),
      prisma.document.aggregate({ where: { isDemo: false }, _sum: { size: true }, _count: true }),
      prisma.$queryRawUnsafe<Array<{ month: string; doc_count: bigint | number; total_bytes: bigint | number }>>(
        `SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS month,
                COUNT(*)::bigint AS doc_count,
                COALESCE(SUM("size"), 0)::bigint AS total_bytes
         FROM "documents"
         WHERE "createdAt" >= NOW() - INTERVAL '6 months'
         GROUP BY 1
         ORDER BY 1 ASC`
      ),
      prisma.$queryRawUnsafe<Array<{ month: string; expenses_count: bigint | number; attendance_count: bigint | number }>>(
        `WITH months AS (
           SELECT to_char(generate_series(date_trunc('month', NOW() - INTERVAL '5 months'), date_trunc('month', NOW()), '1 month'), 'YYYY-MM') AS month
         ),
         exp AS (
           SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS month, COUNT(*)::bigint AS cnt
           FROM "expenses" WHERE "isDemo" = false AND "createdAt" >= NOW() - INTERVAL '6 months' GROUP BY 1
         ),
         att AS (
           SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS month, COUNT(*)::bigint AS cnt
           FROM "attendance" WHERE "isDemo" = false AND "createdAt" >= NOW() - INTERVAL '6 months' GROUP BY 1
         )
         SELECT m.month,
                COALESCE(e.cnt, 0)::bigint AS expenses_count,
                COALESCE(a.cnt, 0)::bigint AS attendance_count
         FROM months m
         LEFT JOIN exp e ON e.month = m.month
         LEFT JOIN att a ON a.month = m.month
         ORDER BY m.month ASC`
      ),
    ]);

    const storageUsedBytes = Number(docStorageAgg._sum.size ?? 0);
    const realStorageUsedBytes = Number(realDocStorageAgg._sum.size ?? 0);
    const storagePercentUsed = Math.round((storageUsedBytes / STORAGE_QUOTA_BYTES) * 10000) / 100;

    // 3. Check Supabase Storage bucket connectivity without exposing credentials
    let storageConnected = false;
    let storageStatusLabel = 'Local Disk Fallback (Development)';
    if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) {
      try {
        const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
        const { data, error } = await supabase.storage.getBucket(env.SUPABASE_BUCKET);
        if (!error && data) {
          storageConnected = true;
          storageStatusLabel = `Connected (Private Bucket: ${env.SUPABASE_BUCKET})`;
        } else {
          storageStatusLabel = 'Configured (Bucket Check Failed)';
        }
      } catch {
        storageStatusLabel = 'Connection Error';
      }
    }

    res.json({
      checkedAt: new Date().toISOString(),
      health: {
        database: {
          connected: dbConnected,
          latencyMs: dbLatencyMs,
          provider: 'Supabase PostgreSQL',
        },
        storage: {
          connected: storageConnected,
          status: storageStatusLabel,
        },
      },
      database: {
        logicalDatabaseBytes: dbSizeBytes,
        publicTablesBytes: publicSchemaBytes,
        quotaBytes: DB_QUOTA_BYTES,
        percentUsed: dbPercentUsed,
        warningLevel: getWarningLevel(dbPercentUsed),
        allocationNote:
          'Logical PostgreSQL database size (pg_database_size) compared against the 500 MB Supabase Free Tier quota. Underlying host physical disk allocation is managed by Supabase and differs from logical database size.',
      },
      storage: {
        usedBytes: storageUsedBytes,
        realWorkspaceBytes: realStorageUsedBytes,
        totalFiles: docStorageAgg._count,
        realWorkspaceFiles: realDocStorageAgg._count,
        quotaBytes: STORAGE_QUOTA_BYTES,
        percentUsed: storagePercentUsed,
        warningLevel: getWarningLevel(storagePercentUsed),
      },
      counts: {
        employees: realWorkers,
        projects: realProjects,
        attendance: realAttendance,
        wages: realWages,
        expenses: realExpenses,
        suppliers: realSuppliers,
        documents: realDocuments,
        purchaseOrders: realOrders,
        auditLogs: totalAuditLogs,
      },
      monthlyGrowth: monthlyRecordGrowth.map((row) => {
        const docRow = monthlyDocGrowth.find((d) => d.month === row.month);
        return {
          month: row.month,
          expensesAdded: Number(row.expenses_count),
          attendanceAdded: Number(row.attendance_count),
          documentsAdded: Number(docRow?.doc_count ?? 0),
          storageBytesAdded: Number(docRow?.total_bytes ?? 0),
        };
      }),
      backup: {
        automatedBackupsEnabled: false,
        pitrEnabled: false,
        lastVerifiedBackupAt: null,
        status: 'Manual pg_dump Required (Supabase Free Tier)',
        note: 'Automated daily backups and Point-in-Time Recovery (PITR) are not enabled on the Supabase Free Tier. Export periodic manual backups using pg_dump.',
      },
    });
  } catch (err) {
    console.error('[system/usage]', err);
    res.status(500).json({ error: 'Failed to retrieve system usage metrics' });
  }
});

export default router;
