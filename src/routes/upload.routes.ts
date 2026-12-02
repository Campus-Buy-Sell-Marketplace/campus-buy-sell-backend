import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import pool from '../config/db';
import { authenticate } from '../middleware/auth.middleware';

const router = Router();
const uploadsDir = path.join(__dirname, '../../uploads');

const MIME_EXT_MAP: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

let tableInitPromise: Promise<void> | null = null;

function ensureUploadsTable(): Promise<void> {
  if (!tableInitPromise) {
    tableInitPromise = pool
      .query(
        `CREATE TABLE IF NOT EXISTS uploaded_images (
           filename   TEXT PRIMARY KEY,
           mime_type  TEXT NOT NULL,
           data       BYTEA NOT NULL,
           created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
         )`
      )
      .then(() => undefined)
      .catch((err) => {
        tableInitPromise = null;
        throw err;
      });
  }
  return tableInitPromise;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
  fileFilter: (_req, file, cb) => {
    if (MIME_EXT_MAP[file.mimetype]) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only JPEG, PNG, and WebP are allowed.'));
    }
  },
});

function handleSingleUpload(req: Request, res: Response, next: NextFunction): void {
  (upload.single('image') as any)(req, res, (err: any) => {
    if (err) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Image size exceeds the 5 MB limit.'
          : err.message || 'Invalid image upload.';
      res.status(400).json({ message: msg });
      return;
    }
    next();
  });
}

/**
 * POST /api/upload
 * Requires JWT authentication.
 * Stores image in PostgreSQL (persistent across Render restarts) + local uploads dir.
 */
router.post(
  '/',
  authenticate,
  handleSingleUpload,
  async (req: Request, res: Response): Promise<void> => {
    if (!req.file) {
      res.status(400).json({ message: 'No image file uploaded.' });
      return;
    }

    try {
      const ext = path.extname(req.file.originalname).toLowerCase() || MIME_EXT_MAP[req.file.mimetype] || '.jpg';
      const filename = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;

      await ensureUploadsTable();
      await pool.query(
        `INSERT INTO uploaded_images (filename, mime_type, data)
         VALUES ($1, $2, $3)
         ON CONFLICT (filename) DO NOTHING`,
        [filename, req.file.mimetype, req.file.buffer]
      );

      // Best-effort write to disk so express.static serves warm files directly
      try {
        fs.mkdirSync(uploadsDir, { recursive: true });
        fs.writeFileSync(path.join(uploadsDir, filename), req.file.buffer);
      } catch {
        // Disk write is optional since image is safely persisted in PostgreSQL
      }

      const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
      const protocol = forwardedProto || req.protocol;
      const host = req.get('host') || 'localhost:5000';
      const imageUrl = `${protocol}://${host}/uploads/${filename}`;

      res.status(201).json({
        url: imageUrl,
        filename,
        size: req.file.size,
      });
    } catch (err) {
      console.error('[upload] error:', err);
      res.status(500).json({ message: 'Failed to save uploaded image.' });
    }
  }
);

/**
 * GET /uploads/:filename fallback when file is not on local disk
 */
export async function serveUploadedImage(req: Request, res: Response): Promise<void> {
  const rawFilename = Array.isArray(req.params.filename)
    ? req.params.filename[0]
    : req.params.filename;
  const filename = path.basename(rawFilename || '');
  if (!filename) {
    res.status(404).send('Not found');
    return;
  }

  try {
    await ensureUploadsTable();
    const result = await pool.query(
      'SELECT mime_type, data FROM uploaded_images WHERE filename = $1',
      [filename]
    );

    if (result.rows.length === 0) {
      res.status(404).send('Image not found');
      return;
    }

    const { mime_type, data } = result.rows[0] as { mime_type: string; data: Buffer };

    try {
      fs.mkdirSync(uploadsDir, { recursive: true });
      fs.writeFileSync(path.join(uploadsDir, filename), data);
    } catch {
      // Ignore disk cache errors
    }

    res.setHeader('Content-Type', mime_type);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(data);
  } catch (err) {
    console.error('[serveUploadedImage] error:', err);
    res.status(500).send('Failed to load image');
  }
}

export default router;
