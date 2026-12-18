import { verifyToken } from '@clerk/backend';
import { query } from '../config/database.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUUID(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Pluggable token verifier for testing / dependency injection.
 * Defaults to @clerk/backend verifyToken.
 */
let customTokenVerifier = null;

export function setTokenVerifier(verifier) {
  customTokenVerifier = verifier;
}

export function resetTokenVerifier() {
  customTokenVerifier = null;
}

/**
 * Assemble Clerk JWT verification options from environment variables.
 * @param {Record<string, string | undefined>} [env=process.env]
 * @returns {Record<string, any>}
 */
export function getClerkVerifyOptions(env = process.env) {
  const options = {};
  if (env.CLERK_SECRET_KEY) {
    options.secretKey = env.CLERK_SECRET_KEY;
  }
  if (env.CLERK_JWT_KEY) {
    options.jwtKey = env.CLERK_JWT_KEY;
  }
  if (env.CLERK_ISSUER) {
    options.issuer = env.CLERK_ISSUER;
  }
  if (env.CLERK_AUDIENCE) {
    options.audience = env.CLERK_AUDIENCE;
  }
  if (env.CLERK_AUTHORIZED_PARTIES) {
    options.authorizedParties = env.CLERK_AUTHORIZED_PARTIES
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return options;
}

/**
 * Verify a Clerk JWT token using either customTokenVerifier or official @clerk/backend verifyToken.
 * @param {string} token
 * @param {Record<string, any>} [options]
 * @returns {Promise<any>}
 */
export async function verifyClerkToken(token, options = getClerkVerifyOptions()) {
  if (customTokenVerifier) {
    return customTokenVerifier(token, options);
  }
  return verifyToken(token, options);
}

/**
 * Authentication extraction and verification middleware.
 *
 * Execution flow:
 * 1. If req.user is already established by trusted upstream middleware, proceed.
 * 2. If no Authorization header is present, proceed (req.user remains undefined; protected routes will return 401).
 * 3. Validate Authorization header format ("Bearer <token>"). Reject malformed headers with HTTP 401.
 * 4. In the isolated Node test runner, allow mock Bearer UUIDs for isolated unit tests.
 *    In production (NODE_ENV === 'production'), mock UUIDs are strictly rejected with HTTP 401.
 * 5. Cryptographically verify the Clerk JWT (signature, expiry, issuer, audience).
 * 6. Query PostgreSQL `profiles` table to map verified Clerk `sub` (clerk_user_id) to the internal profile.
 * 7. Reject unmapped identities with HTTP 401.
 * 8. Reject inactive profiles with HTTP 403.
 * 9. Set `req.user` with authoritative database role and internal UUID.
 */
export async function extractAuth(req, res, next) {
  try {
    if (req.user) {
      return next();
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || typeof authHeader !== 'string') {
      return next();
    }

    const trimmed = authHeader.trim();
    if (!trimmed.toLowerCase().startsWith('bearer ') && trimmed.toLowerCase() !== 'bearer') {
      const err = new Error("Malformed Authorization header. Format must be 'Bearer <token>'.");
      err.statusCode = 401;
      return next(err);
    }

    const token = trimmed.slice(6).trim();
    if (!token) {
      const err = new Error('Empty Bearer token.');
      err.statusCode = 401;
      return next(err);
    }

    // Isolated test mock bypass: ONLY permitted if token is a bare UUID and NODE_ENV !== 'production'
    if (isUUID(token)) {
      if (!process.env.NODE_TEST_CONTEXT || process.env.NODE_ENV === 'production') {
        const err = new Error('Authentication required. Mock authentication is strictly disabled in production.');
        err.statusCode = 401;
        return next(err);
      }

      const roleHeader = req.headers['x-test-role'];
      req.user = {
        id: token,
        role: typeof roleHeader === 'string' && roleHeader.trim().length > 0 ? roleHeader.trim() : 'admin',
      };
      return next();
    }

    // Production Clerk JWT cryptographic verification
    let verifiedPayload;
    try {
      verifiedPayload = await verifyClerkToken(token);
    } catch (verifyErr) {
      const err = new Error(`Authentication required. ${verifyErr.message || 'Invalid token.'}`);
      err.statusCode = 401;
      return next(err);
    }

    if (!verifiedPayload || typeof verifiedPayload.sub !== 'string' || verifiedPayload.sub.trim().length === 0) {
      const err = new Error('Authentication required. Token missing subject claim (sub).');
      err.statusCode = 401;
      return next(err);
    }

    const clerkUserId = verifiedPayload.sub.trim();

    // Authoritative profile mapping from database
    const profileResult = await query(
      'SELECT id, clerk_user_id, email, full_name, role, ward_id, is_active FROM profiles WHERE clerk_user_id = $1',
      [clerkUserId]
    );

    if (!profileResult.rows.length && req.method === 'POST' && req.path === '/api/v1/reports/sync-profile') {
      req.clerkClaims = verifiedPayload;
      return next();
    }
    if (profileResult.rows.length === 0) {
      const err = new Error('Authentication required. User profile not found for authenticated Clerk identity.');
      err.statusCode = 401;
      return next(err);
    }

    const profile = profileResult.rows[0];

    if (!profile.is_active) {
      const err = new Error('Forbidden. User profile is inactive.');
      err.statusCode = 403;
      return next(err);
    }

    req.user = {
      id: profile.id,
      clerk_user_id: profile.clerk_user_id,
      email: profile.email,
      full_name: profile.full_name,
      role: profile.role,
      ward_id: profile.ward_id,
      is_active: profile.is_active,
      tokenClaims: verifiedPayload,
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Middleware to require an authenticated user.
 */
export function requireAuth(req, res, next) {
  if (!req.user || !req.user.id) {
    const err = new Error('Authentication required. Valid authenticated credentials are required.');
    err.statusCode = 401;
    return next(err);
  }
  next();
}

/**
 * Middleware to require specific database roles.
 * @param {...string} allowedRoles
 */
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !req.user.id) {
      const err = new Error('Authentication required. Valid authenticated credentials are required.');
      err.statusCode = 401;
      return next(err);
    }

    if (!allowedRoles.includes(req.user.role)) {
      const err = new Error(`Forbidden. Requires one of roles: ${allowedRoles.join(', ')}.`);
      err.statusCode = 403;
      return next(err);
    }

    next();
  };
}
