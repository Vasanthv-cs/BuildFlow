import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { prisma } from '../lib/prisma.js';
import { authenticate, authorize } from '../middleware/authenticate.js';
import { uploadFile, downloadFile, deleteFile } from '../lib/storage.js';
import { logAuditEvent } from '../lib/audit.js';

const router = Router();

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.csv',
  '.txt',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
]);

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/csv',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

function validateFileSignature(buffer: Buffer, ext: string): boolean {
  if (!buffer || buffer.length === 0) return false;

  // Reject executable headers (PE/MZ, ELF, Mach-O, Shebang scripts)
  if (
    (buffer[0] === 0x4d && buffer[1] === 0x5a) || // MZ (.exe/.dll)
    (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) || // ELF
    (buffer[0] === 0x23 && buffer[1] === 0x21) // #! script
  ) {
    return false;
  }

  switch (ext) {
    case '.pdf':
      return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    case '.png':
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    case '.jpg':
    case '.jpeg':
      return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case '.webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case '.docx':
    case '.xlsx':
      return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
    case '.doc':
    case '.xls':
      return buffer.length >= 4 && buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
    case '.txt':
    case '.csv': {
      // Reject null bytes and HTML/SVG/Script tags disguised as text
      if (buffer.includes(0x00)) return false;
      const sample = buffer.subarray(0, 2048).toString('utf8').toLowerCase();
      if (/<(script|svg|html|iframe|object|embed)\b/.test(sample)) return false;
      return true;
    }
    default:
      return false;
  }
}

// Configure multer memory storage (max 25MB per file) with strict extension/MIME filter
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
      cb(new Error('Unsupported or unsafe file type'));
      return;
    }
    cb(null, true);
  },
});

// GET /api/v1/documents/download - stream local file for secure downloads
router.get('/download', authenticate, async (req: Request, res: Response) => {
  try {
    const key = req.query.key as string | undefined;
    const id = req.query.id as string | undefined;
    if (!key && !id) {
      res.status(400).json({ error: 'Missing key or id parameter' });
      return;
    }

    const doc = await prisma.document.findFirst({
      where: {
        ...(id ? { id } : { storageKey: key }),
        isDemo: Boolean(req.user!.isDemo),
      },
      include: {
        project: {
          include: {
            assignments: true,
          },
        },
      },
    });

    if (!doc) {
      res.status(404).json({ error: 'File not found' });
      return;
    }

    const { role, userId } = req.user!;

    // Role-based authorization:
    // - Owner / admin: allowed full access
    // - Client: must only download documents belonging to their own project
    // - Worker / Supervisor: must be assigned to the project
    if (role === 'client') {
      const client = await prisma.client.findFirst({ where: { userId } });
      if (!client || !doc.projectId || doc.project?.clientId !== client.id) {
        res.status(403).json({ error: 'Access denied' });
        return;
      }
    } else if (role === 'worker' || role === 'supervisor') {
      if (!doc.projectId) {
        res.status(403).json({ error: 'Access denied' });
        return;
      }
      const isAssigned = doc.project?.assignments?.some((a: any) => a.userId === userId);
      if (!isAssigned) {
        const assignment = await prisma.projectAssignment.findFirst({
          where: {
            projectId: doc.projectId,
            userId,
          },
        });
        if (!assignment) {
          res.status(403).json({ error: 'Access denied' });
          return;
        }
      }
    } else if (role !== 'owner' && role !== 'admin') {
      res.status(403).json({ error: 'Access denied' });
      return;
    }

    // Prevent path traversal
    if (doc.storageKey.includes('..')) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }

    let fileData: { buffer?: Buffer; localPath?: string };
    try {
      fileData = await downloadFile(doc.storageKey);
    } catch (err: any) {
      if (err?.message === 'PATH_TRAVERSAL_BLOCKED') {
        res.status(403).json({ error: 'Access denied' });
        return;
      }
      throw err;
    }

    if (!fileData.buffer && !fileData.localPath) {
      res.status(404).json({ error: 'File not found' });
      return;
    }

    const downloadName = (doc.originalName || doc.name || 'document').replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    if (doc.mimeType) {
      res.setHeader('Content-Type', doc.mimeType);
    }

    if (fileData.buffer) {
      res.send(fileData.buffer);
      return;
    }

    res.sendFile(fileData.localPath!);
  } catch (err) {
    console.error('[documents/download]', err);
    res.status(500).json({ error: 'Failed to download document' });
  }
});

// All subsequent routes require authentication
router.use(authenticate);

// GET /api/v1/documents - list with search & filters
router.get('/', async (req: Request, res: Response) => {
  try {
    const { role, userId } = req.user!;
    const {
      projectId,
      category,
      search,
      startDate,
      endDate,
      page = '1',
      limit = '30',
    } = req.query as Record<string, string>;

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const take = parseInt(limit, 10);

    const where: Record<string, unknown> = { isDemo: Boolean(req.user!.isDemo) };

    if (category) {
      where.category = category;
    }

    if (startDate || endDate) {
      where.createdAt = {
        ...(startDate ? { gte: new Date(startDate) } : {}),
        ...(endDate ? { lte: new Date(endDate) } : {}),
      };
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { originalName: { contains: search, mode: 'insensitive' } },
      ];
    }

    // Role-based scoping
    if (role === 'client') {
      const client = await prisma.client.findFirst({ where: { userId } });
      if (!client) {
        res.json({ documents: [], total: 0 });
        return;
      }
      where.project = { clientId: client.id };
    } else if (role === 'worker' || role === 'supervisor') {
      where.project = { assignments: { some: { userId } } };
    }

    if (projectId) {
      where.projectId = projectId;
    }

    const [documents, total] = await Promise.all([
      prisma.document.findMany({
        where,
        skip,
        take,
        include: {
          project: { select: { id: true, name: true } },
          progressReport: { select: { id: true, weekStart: true, weekEnd: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.document.count({ where }),
    ]);

    res.json({ documents, total, page: parseInt(page, 10), limit: take });
  } catch (err) {
    console.error('[documents/GET]', err);
    res.status(500).json({ error: 'Failed to fetch documents' });
  }
});

// POST /api/v1/documents - upload a document with file & metadata
router.post(
  '/',
  authorize('owner', 'admin', 'supervisor'),
  (req: Request, res: Response, next) => {
    upload.single('file')(req, res, (err: any) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Invalid file upload' });
        return;
      }
      next();
    });
  },
  async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file provided' });
        return;
      }

      const ext = path.extname(req.file.originalname).toLowerCase();
      if (!validateFileSignature(req.file.buffer, ext)) {
        res.status(400).json({ error: 'File content failed security signature validation' });
        return;
      }

      const { name, category, projectId, progressReportId } = req.body;
      const { role, userId } = req.user!;

      if (role === 'supervisor') {
        if (!projectId) {
          res.status(403).json({ error: 'Forbidden: Supervisors must upload documents to an assigned project' });
          return;
        }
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
      }

      const safeCategory = category ? String(category).replace(/[^a-zA-Z0-9_-]/g, '_') : 'general';
      const subfolder = safeCategory !== 'general' ? `category_${safeCategory}` : 'general';

      const uploadResult = await uploadFile(req.file, subfolder);

      const doc = await prisma.document.create({
        data: {
          name: name || req.file.originalname,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          size: req.file.size,
          storageKey: uploadResult.storageKey,
          publicUrl: uploadResult.publicUrl,
          category: category || 'general',
          projectId: projectId || null,
          progressReportId: progressReportId || null,
          uploadedById: userId,
          isDemo: Boolean(req.user!.isDemo),
        },
        include: {
          project: { select: { id: true, name: true } },
        },
      });

      await logAuditEvent({
        actorId: userId,
        actorEmail: req.user?.email,
        actorRole: req.user?.role,
        action: 'DOCUMENT_UPLOADED',
        targetType: 'document',
        targetId: doc.id,
        projectId: projectId || null,
        ipAddress: req.ip,
        metadata: { name: doc.name, mimeType: doc.mimeType, size: doc.size, category: doc.category },
      });

      res.status(201).json({ document: doc });
    } catch (err) {
      console.error('[documents/POST]', err);
      res.status(500).json({ error: 'Failed to upload document' });
    }
  }
);

// DELETE /api/v1/documents/:id - delete document
router.delete('/:id', authorize('owner', 'admin'), async (req: Request, res: Response) => {
  try {
    const doc = await prisma.document.findFirst({
      where: { id: req.params.id, isDemo: Boolean(req.user!.isDemo) },
    });

    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }

    await deleteFile(doc.storageKey);
    await prisma.document.delete({ where: { id: req.params.id } });

    await logAuditEvent({
      actorId: req.user?.userId,
      actorEmail: req.user?.email,
      actorRole: req.user?.role,
      action: 'DOCUMENT_DELETED',
      targetType: 'document',
      targetId: doc.id,
      projectId: doc.projectId,
      ipAddress: req.ip,
      metadata: { name: doc.name, storageKey: doc.storageKey },
    });

    res.json({ message: 'Document deleted' });
  } catch (err) {
    console.error('[documents/DELETE]', err);
    res.status(500).json({ error: 'Failed to delete document' });
  }
});

export default router;
