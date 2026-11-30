import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  HardDrive,
  Info,
  Loader2,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { systemApi } from '@/src/services/apiClient';
import { PageContainer, PageHeader } from '@/src/components/layout/PageContainer';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Badge } from '@/src/components/ui/badge';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(2)} ${units[idx]}`;
}

function getWarningMeta(level: string, label: string) {
  if (level === 'critical_95') {
    return {
      variant: 'red' as const,
      title: `Critical ${label} Alert (≥ 95% Used)`,
      message: `${label} usage has reached critical capacity. Upgrade your Supabase plan or archive old data immediately to prevent write failures.`,
      barColor: 'bg-[#9A3026]',
      boxClass: 'border-[#E8B2AE] bg-[#FDF2F2] text-[#9A3026]',
    };
  }
  if (level === 'warning_85') {
    return {
      variant: 'amber' as const,
      title: `High ${label} Warning (≥ 85% Used)`,
      message: `${label} usage is above 85%. Plan an upgrade to Supabase Pro soon to avoid hitting hard quota limits.`,
      barColor: 'bg-[#C66A3D]',
      boxClass: 'border-[#E8C5B2] bg-[#FDF6F2] text-[#9A4A20]',
    };
  }
  if (level === 'warning_70') {
    return {
      variant: 'amber' as const,
      title: `${label} Advisory (≥ 70% Used)`,
      message: `${label} usage has crossed 70% of your Free Tier quota. Monitor monthly growth closely.`,
      barColor: 'bg-[#D99B26]',
      boxClass: 'border-[#E6D5A7] bg-[#FDFBF2] text-[#7D5A12]',
    };
  }
  return {
    variant: 'green' as const,
    title: `${label} Healthy`,
    message: `${label} usage is well within safe operating limits.`,
    barColor: 'bg-[#2F6B4F]',
    boxClass: 'border-[#B7D7C5] bg-[#F2F9F5] text-[#2F6B4F]',
  };
}

export function SystemUsagePage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadUsage = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await systemApi.getUsage();
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load system usage metrics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsage();
  }, [loadUsage]);

  const dbMeta = data ? getWarningMeta(data.database.warningLevel, 'Database') : null;
  const stMeta = data ? getWarningMeta(data.storage.warningLevel, 'File Storage') : null;

  return (
    <PageContainer>
      <PageHeader
        kicker="Owner Infrastructure Telemetry"
        title="Database & Storage Usage"
        description="Live Supabase PostgreSQL database size, private document storage consumption, record counts, and backup readiness."
        actions={
          <Button variant="outline" size="sm" onClick={() => void loadUsage()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Metrics
          </Button>
        }
      />

      {error && (
        <div className="mb-6 rounded-[4px] border border-[#E8C5B2] bg-[#FDF6F2] p-3 text-xs font-medium text-[#9A3026] flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="py-16 flex items-center justify-center text-sm text-[#77766F]">
          <Loader2 className="h-4 w-4 animate-spin mr-2" />
          Querying live Supabase PostgreSQL &amp; Storage metrics...
        </div>
      ) : data ? (
        <div className="space-y-6">
          {/* Active Threshold Warnings */}
          {(data.database.warningLevel !== 'healthy' || data.storage.warningLevel !== 'healthy') && (
            <div className="space-y-3">
              {data.database.warningLevel !== 'healthy' && dbMeta && (
                <div className={`rounded-[4px] border p-3.5 text-xs flex items-start gap-2.5 ${dbMeta.boxClass}`}>
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">{dbMeta.title}</p>
                    <p className="mt-0.5">{dbMeta.message}</p>
                  </div>
                </div>
              )}
              {data.storage.warningLevel !== 'healthy' && stMeta && (
                <div className={`rounded-[4px] border p-3.5 text-xs flex items-start gap-2.5 ${stMeta.boxClass}`}>
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">{stMeta.title}</p>
                    <p className="mt-0.5">{stMeta.message}</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Connectivity & Health Indicators */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card>
              <CardContent className="pt-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase text-[#77766F]">PostgreSQL Health</span>
                  <Badge variant={data.health.database.connected ? 'green' : 'red'}>
                    {data.health.database.connected ? 'Connected' : 'Offline'}
                  </Badge>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-[#2F6B4F]" />
                  <span className="text-sm font-semibold text-[#252A27]">{data.health.database.provider}</span>
                </div>
                <p className="mt-1 font-mono text-xs text-[#77766F]">
                  Query latency: {data.health.database.latencyMs} ms
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase text-[#77766F]">Private File Storage</span>
                  <Badge variant={data.health.storage.connected ? 'green' : 'amber'}>
                    {data.health.storage.connected ? 'Connected' : 'Check Config'}
                  </Badge>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <HardDrive className="h-4 w-4 text-[#C66A3D]" />
                  <span className="text-sm font-semibold text-[#252A27] truncate">
                    {data.health.storage.status}
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs text-[#77766F]">
                  Last checked: {new Date(data.checkedAt).toLocaleTimeString()}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase text-[#77766F]">Automated Backups</span>
                  <Badge variant="amber">Manual Required</Badge>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <Server className="h-4 w-4 text-[#77766F]" />
                  <span className="text-sm font-semibold text-[#252A27]">
                    {data.backup.lastVerifiedBackupAt
                      ? new Date(data.backup.lastVerifiedBackupAt).toLocaleString()
                      : 'Not Verified (Free Tier)'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#77766F]">PITR: Disabled on Free Plan</p>
              </CardContent>
            </Card>
          </div>

          {/* Database & Storage Quotas */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Database className="h-4 w-4 text-[#C66A3D]" />
                    <CardTitle>PostgreSQL Database Quota</CardTitle>
                  </div>
                  {dbMeta && <Badge variant={dbMeta.variant}>{data.database.percentUsed}% used</Badge>}
                </div>
                <CardDescription>
                  Logical PostgreSQL size compared against the 500 MB Supabase Free Tier quota.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <div className="flex justify-between text-xs font-mono mb-1.5">
                    <span className="font-semibold text-[#252A27]">
                      {formatBytes(data.database.logicalDatabaseBytes)}
                    </span>
                    <span className="text-[#77766F]">
                      Quota: {formatBytes(data.database.quotaBytes)}
                    </span>
                  </div>
                  <div className="w-full h-3 rounded-full bg-[#E6E0D5] overflow-hidden">
                    <div
                      className={`h-full transition-all ${dbMeta?.barColor ?? 'bg-[#2F6B4F]'}`}
                      style={{ width: `${Math.min(Math.max(data.database.percentUsed, 1), 100)}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#EFECE6] text-xs">
                  <div>
                    <p className="text-[#77766F]">Logical DB Size</p>
                    <p className="font-mono font-semibold text-[#252A27]">
                      {formatBytes(data.database.logicalDatabaseBytes)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#77766F]">Public Tables &amp; Indexes</p>
                    <p className="font-mono font-semibold text-[#252A27]">
                      {formatBytes(data.database.publicTablesBytes)}
                    </p>
                  </div>
                </div>

                <div className="rounded-[4px] bg-[#FAF8F3] border border-[#E6E0D5] p-3 text-[11.5px] text-[#57564F] flex items-start gap-2">
                  <Info className="h-4 w-4 text-[#77766F] shrink-0 mt-0.5" />
                  <span>{data.database.allocationNote}</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <HardDrive className="h-4 w-4 text-[#C66A3D]" />
                    <CardTitle>Supabase File Storage Quota</CardTitle>
                  </div>
                  {stMeta && <Badge variant={stMeta.variant}>{data.storage.percentUsed}% used</Badge>}
                </div>
                <CardDescription>
                  Uploaded drawings, invoices, agreements, and site photos in private storage.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <div className="flex justify-between text-xs font-mono mb-1.5">
                    <span className="font-semibold text-[#252A27]">
                      {formatBytes(data.storage.usedBytes)}
                    </span>
                    <span className="text-[#77766F]">
                      Quota: {formatBytes(data.storage.quotaBytes)}
                    </span>
                  </div>
                  <div className="w-full h-3 rounded-full bg-[#E6E0D5] overflow-hidden">
                    <div
                      className={`h-full transition-all ${stMeta?.barColor ?? 'bg-[#2F6B4F]'}`}
                      style={{ width: `${Math.min(Math.max(data.storage.percentUsed, 1), 100)}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#EFECE6] text-xs">
                  <div>
                    <p className="text-[#77766F]">Real Workspace Files</p>
                    <p className="font-mono font-semibold text-[#252A27]">
                      {data.storage.realWorkspaceFiles} ({formatBytes(data.storage.realWorkspaceBytes)})
                    </p>
                  </div>
                  <div>
                    <p className="text-[#77766F]">Total Bucket Files</p>
                    <p className="font-mono font-semibold text-[#252A27]">
                      {data.storage.totalFiles} ({formatBytes(data.storage.usedBytes)})
                    </p>
                  </div>
                </div>

                <div className="rounded-[4px] bg-[#FAF8F3] border border-[#E6E0D5] p-3 text-[11.5px] text-[#57564F] flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#2F6B4F] shrink-0 mt-0.5" />
                  <span>
                    Warning thresholds trigger automatically at <strong>70%</strong> (Advisory),{' '}
                    <strong>85%</strong> (High), and <strong>95%</strong> (Critical).
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Real Business Record Counts */}
          <Card>
            <CardHeader>
              <CardTitle>Real Business Workspace Record Counts</CardTitle>
              <CardDescription>
                Live aggregate counts for your real company workspace (demo sample records excluded).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {[
                  { label: 'Employees / Workers', val: data.counts.employees },
                  { label: 'Projects', val: data.counts.projects },
                  { label: 'Attendance Records', val: data.counts.attendance },
                  { label: 'Wage Records', val: data.counts.wages },
                  { label: 'Expenses', val: data.counts.expenses },
                  { label: 'Suppliers', val: data.counts.suppliers },
                  { label: 'Purchase Orders', val: data.counts.purchaseOrders },
                  { label: 'Documents', val: data.counts.documents },
                  { label: 'Audit Log Entries', val: data.counts.auditLogs },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-[4px] border border-[#E6E0D5] bg-[#FAF8F3] p-3"
                  >
                    <p className="text-[11px] font-mono uppercase text-[#77766F]">{item.label}</p>
                    <p className="mt-1 text-xl font-semibold font-mono text-[#252A27]">{item.val}</p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Monthly Growth & Backup Guidance */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle>6-Month Data &amp; Storage Growth</CardTitle>
                <CardDescription>Monthly additions in your real business workspace.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E6E0D5] text-[#77766F] font-mono uppercase">
                        <th className="py-2 pr-3">Month</th>
                        <th className="py-2 pr-3">Attendance</th>
                        <th className="py-2 pr-3">Expenses</th>
                        <th className="py-2 pr-3">Docs</th>
                        <th className="py-2 text-right">Storage Added</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE6]">
                      {(data.monthlyGrowth ?? []).map((row: any) => (
                        <tr key={row.month}>
                          <td className="py-2 pr-3 font-mono font-medium">{row.month}</td>
                          <td className="py-2 pr-3 font-mono">{row.attendanceAdded}</td>
                          <td className="py-2 pr-3 font-mono">{row.expensesAdded}</td>
                          <td className="py-2 pr-3 font-mono">{row.documentsAdded}</td>
                          <td className="py-2 text-right font-mono">{formatBytes(row.storageBytesAdded)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Backup &amp; Upgrade Readiness</CardTitle>
                <CardDescription>{data.backup.note}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="rounded-[4px] border border-[#D8D1C5] bg-[#1D211F] p-4 text-[#F4F0E8] text-xs space-y-2">
                  <div className="flex items-center gap-2 text-[#E8C5B2] font-mono text-[11px] uppercase">
                    <Terminal className="h-3.5 w-3.5" />
                    <span>Manual Backup Command (pg_dump)</span>
                  </div>
                  <pre className="p-2 rounded bg-[#141716] border border-[#363C38] font-mono text-[11px] overflow-x-auto select-all">
                    {`pg_dump "$DIRECT_URL" --format=custom --no-owner -f "buildflow_backup.dump"`}
                  </pre>
                </div>
                <p className="text-xs text-[#57564F] leading-relaxed">
                  <strong>When to upgrade:</strong> Consider upgrading to Supabase Pro (8 GB DB, 100 GB Storage, automated daily backups &amp; PITR) when either meter crosses <strong>70–85%</strong>, or when you require automated point-in-time recovery.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </PageContainer>
  );
}
