import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import passport from 'passport';

// Import this to register the Google OAuth strategy (runs once on startup)
import './config/passport';

import path from 'path';
import authRoutes from './routes/auth.routes';
import sellerRoutes from './routes/seller.routes';
import adminRoutes from './routes/admin.routes';
import productRoutes from './routes/product.routes';
import cartRoutes from './routes/cart.routes';
import orderRoutes from './routes/order.routes';
import userRoutes from './routes/user.routes';
import chatRoutes from './routes/chat.routes';
import paymentRoutes from './routes/payment.routes';
import uploadRoutes, { serveUploadedImage } from './routes/upload.routes';

const app = express();
app.set('trust proxy', 1);

// ─── Middleware ───────────────────────────────────────────────────────────────

const allowedOrigins = [
  process.env.CLIENT_URL,
  'http://localhost:3000',
  'http://localhost:5173',
].filter(Boolean) as string[];

// Allow requests from the frontend (with cookies and bearer tokens)
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(null, true); // Dev-friendly fallback
      }
    },
    credentials: true, // Required for cookies to be sent cross-origin
  })
);

// Capture raw body Buffer specifically on the Razorpay webhook endpoint
// MUST be mounted BEFORE express.json() to prevent JSON serialization altering the HMAC signature!
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));

// Parse JSON request bodies for all other routes
app.use(express.json());

// Parse cookies (needed to read the JWT auth cookie)
app.use(cookieParser());

// Initialize Passport (required even when not using sessions)
app.use(passport.initialize());

// ─── Routes ───────────────────────────────────────────────────────────────────

app.use('/api/auth', authRoutes);
app.use('/api/seller', sellerRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/products', productRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/user', userRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/upload', uploadRoutes);

// Serve uploaded images statically, with PostgreSQL fallback across Render restarts
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
app.get('/uploads/:filename', serveUploadedImage);

// Health check — useful for verifying the server is running
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', message: 'Campus Marketplace API is running 🚀' });
});

export default app;
