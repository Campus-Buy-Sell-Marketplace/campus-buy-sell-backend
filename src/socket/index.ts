// ============================================================
// Campus Marketplace — Socket.IO Server Configuration
// Real-time communication for Order Chat (Buyer <-> Seller)
// Hardened: Handshake JWT authentication + DB-enforced order room authorization
// ============================================================

import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import pool from '../config/db';

let io: SocketIOServer | null = null;

interface SocketUser {
  id: string;
  role: string;
}

/**
 * Extracts JWT token from handshake auth, authorization header, or cookies.
 */
function extractToken(socket: Socket): string | undefined {
  // 1. Handshake auth payload (e.g. io(URL, { auth: { token } }))
  if (socket.handshake.auth?.token && typeof socket.handshake.auth.token === 'string') {
    return socket.handshake.auth.token;
  }

  // 2. Authorization header (Bearer <token>)
  const authHeader = socket.handshake.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.split(' ')[1];
  }

  // 3. Cookie header (token=<jwt>)
  const cookieHeader = socket.handshake.headers.cookie;
  if (cookieHeader) {
    const match = cookieHeader.split(';').map(c => c.trim()).find(c => c.startsWith('token='));
    if (match) {
      return decodeURIComponent(match.substring(6));
    }
  }

  return undefined;
}

export function initSocketIO(server: HttpServer): SocketIOServer {
  const allowedOrigins = [
    process.env.CLIENT_URL,
    'https://campus-buy-sell-web.vercel.app',
    'http://localhost:3000',
    'http://localhost:5173',
  ].filter(Boolean) as string[];

  io = new SocketIOServer(server, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin) || allowedOrigins.some((o) => origin.startsWith(o))) {
          callback(null, true);
        } else {
          callback(null, true); // Dev-friendly fallback — allows Expo/React Native clients
        }
      },
      credentials: true,
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
  });

  // ── 1. JWT Authentication Middleware ───────────────────────────────────────
  // Every socket connection must present a valid, unexpired JWT.
  // Invalid or expired tokens are strictly rejected.
  io.use((socket: Socket, next) => {
    const token = extractToken(socket);

    if (!token) {
      console.warn(`[Socket.io] Rejected connection ${socket.id}: No authentication token provided.`);
      return next(new Error('Authentication failed: Missing token'));
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      console.error('[Socket.io] FATAL: JWT_SECRET environment variable is missing.');
      return next(new Error('Server configuration error'));
    }

    try {
      const decoded = jwt.verify(token, jwtSecret) as { userId: string; role: string };
      socket.data.user = { id: decoded.userId, role: decoded.role } as SocketUser;
      next();
    } catch (err: any) {
      console.warn(`[Socket.io] Rejected connection ${socket.id}: ${err.message}`);
      return next(new Error('Authentication failed: Invalid or expired token'));
    }
  });

  // ── 2. Connection & Room Authorization ────────────────────────────────────
  io.on('connection', (socket: Socket) => {
    const user: SocketUser | undefined = socket.data.user;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    console.log(`[Socket.io] Authenticated client connected: ${socket.id} (User: ${user.id}, Role: ${user.role})`);

    // Join order-scoped chat room with DB authorization check
    socket.on('join_order', async (data: { orderId: string }) => {
      const orderId = data?.orderId;
      if (!orderId) {
        socket.emit('order_error', { message: 'Order ID is required.' });
        return;
      }

      try {
        // Query database to verify this user is either the buyer or a seller of items in this order
        const accessCheck = await pool.query(
          `SELECT o.id
           FROM orders o
           LEFT JOIN order_items oi ON oi.order_id = o.id AND oi.seller_id = $2
           WHERE o.id = $1 AND (o.buyer_id = $2 OR oi.seller_id = $2)
           LIMIT 1`,
          [orderId, user.id]
        );

        if (accessCheck.rows.length === 0) {
          console.warn(`[Socket.io] UNAUTHORIZED: User ${user.id} tried to join order ${orderId} without permission.`);
          socket.emit('order_error', {
            orderId,
            message: 'Forbidden: You are not authorized to access this order room.',
          });
          return;
        }

        const room = `order_${orderId}`;
        socket.join(room);
        console.log(`[Socket.io] Authorized: User ${user.id} joined room ${room}`);
        socket.emit('order_joined', { orderId, room });
      } catch (err) {
        console.error(`[Socket.io] Error authorizing join_order for user ${user.id}:`, err);
        socket.emit('order_error', { orderId, message: 'Internal server error while joining order room.' });
      }
    });

    // Leave order chat room
    socket.on('leave_order', (data: { orderId: string }) => {
      if (data?.orderId) {
        const room = `order_${data.orderId}`;
        socket.leave(room);
        console.log(`[Socket.io] User ${user.id} left room ${room}`);
      }
    });

    socket.on('disconnect', (reason) => {
      console.log(`[Socket.io] Client disconnected: ${socket.id} (User: ${user.id}, Reason: ${reason})`);
    });
  });

  return io;
}

export function getIO(): SocketIOServer | null {
  return io;
}

/**
 * Broadcasts a new chat message to all sockets connected to this order room
 */
export function broadcastMessage(orderId: string, message: any): void {
  if (io) {
    const room = `order_${orderId}`;
    io.to(room).emit('new_message', message);
  }
}
