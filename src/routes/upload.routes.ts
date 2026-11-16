import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import { authenticate } from '../middleware/auth.middleware';

const router = Router();

// Configure disk storage for uploaded product/avatar images
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, path.join(__dirname, '../../uploads'));
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uniqueSuffix}${ext}`);
  },
});

// File filter: accept only jpeg, png, webp
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
  fileFilter: (_req, file, cb) => {
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only JPEG, PNG, and WebP are allowed.'));
    }
  },
});

/**
 * POST /api/upload
 * Requires JWT authentication
 * Accepts single file with field name 'image'
 * Returns { url: string }
 */
router.post(
  '/',
  authenticate,
  upload.single('image'),
  (req: Request, res: Response): void => {
    if (!req.file) {
      res.status(400).json({ message: 'No image file uploaded.' });
      return;
    }

    // Determine host dynamically from request headers or environment
    const protocol = req.protocol;
    const host = req.get('host') || 'localhost:5000';
    const imageUrl = `${protocol}://${host}/uploads/${req.file.filename}`;

    res.status(201).json({
      url: imageUrl,
      filename: req.file.filename,
      size: req.file.size,
    });
  }
);

export default router;
