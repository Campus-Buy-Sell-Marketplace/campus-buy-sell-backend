import { Router } from 'express';
import { body } from 'express-validator';
import passport from 'passport';
import {
  loginWithEmail,
  loginWithGoogleToken,
  getMe,
  logout,
  googleAuthCallback,
  registerWithEmail,
} from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth.middleware';

const router = Router();

// ─── Email + Password ─────────────────────────────────────────────────────────

// POST /api/auth/register
router.post(
  '/register',
  [
    body('name').trim().notEmpty().withMessage('Name is required.'),
    body('email').trim().isEmail().withMessage('Please enter a valid email address.'),
    body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters.'),
  ],
  registerWithEmail
);

// POST /api/auth/login
// Validates email + password, then calls the controller
router.post(
  '/login',
  [
    body('email')
      .trim()
      .isEmail()
      .withMessage('Please enter a valid email address.'),
    body('password')
      .notEmpty()
      .withMessage('Password is required.'),
  ],
  loginWithEmail
);

// ─── Session / Me ─────────────────────────────────────────────────────────────

// GET /api/auth/me
// Returns the currently authenticated user's info (called on every app load)
router.get('/me', authenticate, getMe);

// ─── Logout ───────────────────────────────────────────────────────────────────

// POST /api/auth/logout
router.post('/logout', logout);

// ─── Google OAuth ─────────────────────────────────────────────────────────────

function isAllowedMobileRedirect(uri: string): boolean {
  return uri.startsWith('unitrade://') || uri.startsWith('exp://');
}

function decodeMobileState(state: unknown): string | null {
  if (typeof state !== 'string' || !state) return null;
  try {
    const decoded = Buffer.from(state, 'base64url').toString('utf8');
    return isAllowedMobileRedirect(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

// POST /api/auth/google  →  called by frontend @react-oauth/google with { token: googleIdToken }
router.post('/google', loginWithGoogleToken);

// GET /api/auth/google  →  redirects to Google's consent screen (traditional OAuth & mobile app)
router.get('/google', (req, res, next) => {
  const redirectUri = typeof req.query.redirect_uri === 'string' ? req.query.redirect_uri.trim() : '';
  const state = isAllowedMobileRedirect(redirectUri)
    ? Buffer.from(redirectUri, 'utf8').toString('base64url')
    : undefined;

  passport.authenticate('google', {
    scope: ['profile', 'email'],
    session: false,
    ...(state ? { state } : {}),
  })(req, res, next);
});

// GET /api/auth/google/callback  →  Google redirects here after the user consents
router.get('/google/callback', (req, res, next) => {
  const mobileRedirect = decodeMobileState(req.query.state);
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:3000').trim();

  passport.authenticate('google', { session: false }, (err: any, user: any) => {
    if (err || !user) {
      if (mobileRedirect) {
        const sep = mobileRedirect.includes('?') ? '&' : '?';
        res.redirect(`${mobileRedirect}${sep}error=google_failed`);
        return;
      }
      res.redirect(`${clientUrl}/login?error=google_failed`);
      return;
    }

    req.user = user;
    googleAuthCallback(req, res);
  })(req, res, next);
});

export default router;
