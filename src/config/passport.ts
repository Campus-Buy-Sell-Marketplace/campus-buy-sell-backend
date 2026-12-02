import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { findByGoogleId, findByEmail, createUser } from '../models/user.model';
import { isCollegeEmail } from '../utils/authDomain';

// Configure Passport with the Google OAuth 2.0 strategy.
// This runs once when the server starts (imported in app.ts).
passport.use(
  new GoogleStrategy(
    {
      clientID: (process.env.GOOGLE_CLIENT_ID || '').trim(),
      clientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
      callbackURL: (process.env.GOOGLE_CALLBACK_URL || '').trim(),
    },
    async (_accessToken, _refreshToken, profile, done) => {
      try {
        // Step 1: Try to find a user with this Google ID
        let user = await findByGoogleId(profile.id);

        if (user) {
          // User already exists — return them
          return done(null, user);
        }

        // Step 2: No user with this Google ID — check by email
        const email = profile.emails?.[0]?.value;
        if (!email) {
          return done(new Error('Google account has no email address.'), undefined);
        }

        user = await findByEmail(email);

        if (user) {
          // Existing user (including grandfathered trial accounts) — allow login
          return done(null, user);
        }

        // Step 3: Brand new user — only allow college domain emails
        if (!isCollegeEmail(email)) {
          return done(null, false);
        }

        const newUser = await createUser({
          name: profile.displayName || 'Campus User',
          email,
          google_id: profile.id,
          avatar_url: profile.photos?.[0]?.value,
        });

        return done(null, newUser);
      } catch (err) {
        return done(err as Error, undefined);
      }
    }
  )
);

export default passport;
