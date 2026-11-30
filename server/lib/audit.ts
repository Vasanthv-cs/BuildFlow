import { prisma } from './prisma.js';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'invitationtoken',
  'rawtoken',
  'secret',
  'jwt',
  'cookie',
  'authorization',
]);

function sanitizeMetadata(input: unknown): Record<string, unknown> | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return undefined;
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
      continue;
    }
    if (val && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Date)) {
      out[key] = sanitizeMetadata(val);
    } else {
      out[key] = val;
    }
  }
  return out;
}

export interface AuditEventInput {
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  projectId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Persists an immutable audit log entry to PostgreSQL.
 * Automatically redacts any credential or token fields from metadata.
 */
export async function logAuditEvent(event: AuditEventInput): Promise<void> {
  try {
    const cleanMeta = sanitizeMetadata(event.metadata);
    await prisma.auditLog.create({
      data: {
        actorId: event.actorId ?? null,
        actorEmail: event.actorEmail ?? null,
        actorRole: event.actorRole ?? null,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId ?? null,
        projectId: event.projectId ?? null,
        ipAddress: event.ipAddress ?? null,
        metadata: cleanMeta ? (cleanMeta as any) : undefined,
      },
    });
  } catch (err) {
    console.error('[AuditLog] Failed to record audit event:', event.action, err);
  }
}
