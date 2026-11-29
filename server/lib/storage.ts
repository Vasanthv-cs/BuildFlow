import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Optional Supabase client
const supabase =
  env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY
    ? createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY)
    : null;

export interface UploadResult {
  storageKey: string;
  publicUrl: string;
}

export async function uploadFile(
  file: Express.Multer.File,
  subfolder: string = 'general'
): Promise<UploadResult> {
  const safeSubfolder = subfolder.replace(/[^a-zA-Z0-9_-]/g, '_') || 'general';
  const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
  const baseName = path.basename(file.originalname, path.extname(file.originalname)).replace(/[^a-zA-Z0-9-_]/g, '_');
  const uniqueName = `${safeSubfolder}/${Date.now()}-${baseName}${ext}`;

  // Production must never silently fall back to ephemeral local container disk
  if (env.NODE_ENV === 'production' && !supabase) {
    throw new Error('[Storage] SUPABASE_URL and SUPABASE_SERVICE_KEY are required in production');
  }

  // If Supabase is configured, upload to private Supabase Storage bucket
  if (supabase) {
    const { data, error } = await supabase.storage
      .from(env.SUPABASE_BUCKET)
      .upload(uniqueName, file.buffer, {
        contentType: file.mimetype,
        upsert: false,
      });

    if (error) {
      if (env.NODE_ENV === 'production') {
        throw new Error(`[Storage:Supabase] Upload failed: ${error.message}`);
      }
      console.error('[Storage:Supabase] Upload error, falling back to local storage:', error);
    } else {
      // Always serve via authenticated backend download endpoint (never expose public bucket URLs)
      return {
        storageKey: data.path,
        publicUrl: `/api/v1/documents/download?key=${encodeURIComponent(data.path)}`,
      };
    }
  }

  // Local storage fallback (development/test only)
  const targetDir = path.resolve(UPLOADS_DIR, safeSubfolder);
  if (!targetDir.startsWith(UPLOADS_DIR)) {
    throw new Error('Invalid upload target directory');
  }
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const filePath = path.resolve(targetDir, `${Date.now()}-${baseName}${ext}`);
  if (!filePath.startsWith(UPLOADS_DIR)) {
    throw new Error('Invalid upload file path');
  }
  await fs.promises.writeFile(filePath, file.buffer);

  const relativeKey = path.relative(process.cwd(), filePath).replace(/\\/g, '/');
  return {
    storageKey: relativeKey,
    publicUrl: `/api/v1/documents/download?key=${encodeURIComponent(relativeKey)}`,
  };
}

export async function downloadFile(
  storageKey: string
): Promise<{ buffer?: Buffer; localPath?: string }> {
  // Local uploads/ path (development/test)
  if (storageKey.startsWith('uploads/') || storageKey.startsWith('uploads\\')) {
    const safePath = path.resolve(process.cwd(), storageKey);
    if (!safePath.startsWith(UPLOADS_DIR)) {
      throw new Error('PATH_TRAVERSAL_BLOCKED');
    }
    if (!fs.existsSync(safePath)) {
      return {};
    }
    return { localPath: safePath };
  }

  // Private Supabase Storage bucket retrieval
  if (supabase) {
    const { data, error } = await supabase.storage
      .from(env.SUPABASE_BUCKET)
      .download(storageKey);

    if (error || !data) {
      return {};
    }
    const arrayBuffer = await data.arrayBuffer();
    return { buffer: Buffer.from(arrayBuffer) };
  }

  return {};
}

export async function deleteFile(storageKey: string): Promise<void> {
  if (supabase) {
    await supabase.storage.from(env.SUPABASE_BUCKET).remove([storageKey]);
  }

  const localPath = path.resolve(process.cwd(), storageKey);
  if (localPath.startsWith(UPLOADS_DIR) && fs.existsSync(localPath)) {
    await fs.promises.unlink(localPath).catch(() => {});
  }
}
