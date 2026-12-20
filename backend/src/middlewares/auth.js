import {wardless,rpc} from '../services/wardless.js';
import { createRemoteJWKSet, jwtVerify } from 'jose';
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
    options.authorizedParties = env.CLERK_AUTHORIZED_PARTIES.split(',')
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
  if (!options.secretKey && !options.jwtKey) {
    const payload = await verifyPublicSession(token, options);
    validateSession(payload, options, true);
    return payload;
  }
  const claims = await verifyToken(token, options);
  validateSession(claims, options);
  return claims;
}

/**
 * Authentication extraction and verification middleware.
 *
 * Execution flow:
 * 1. If req.user is already established by trusted upstream middleware, proceed.
 * 2. If no Authorization header is present, proceed (req.user remains undefined; protected routes will return 401).
 * 3. Validate Authorization header format ("Bearer <token>"). Reject malformed headers with HTTP 401.
 * 4. Reject raw UUID tokens in every environment.
 * 5. Cryptographically verify the Clerk JWT (signature, expiry, issuer, audience).
 * 6. Query PostgreSQL `profiles` table to map verified Clerk `sub` (clerk_user_id) to the internal profile.
 * 7. Reject unmapped identities with HTTP 401.
 * 8. Reject inactive profiles with HTTP 403.
 * 9. Set `req.user` with authoritative database role and internal UUID.
 */
export function validateSession(claims, options = {}, strict = process.env.NODE_ENV === 'production') {
  const now = Math.floor(Date.now() / 1000);
  if (
    typeof claims?.sub !== 'string' ||
    !claims.sub.trim() ||
    !Number.isFinite(claims.exp) ||
    claims.exp <= now ||
    (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > now)) ||
    (options.issuer && claims.iss !== options.issuer) ||
    (options.audience && ![claims.aud].flat().includes(options.audience)) ||
    (options.authorizedParties?.length && !options.authorizedParties.includes(claims.azp)) ||
    (strict &&
      (typeof claims.sid !== 'string' ||
        !claims.sid.trim() ||
        !options.issuer ||
        !options.authorizedParties?.length)) ||
    claims.sts === 'pending'
  )
    throw new Error('Invalid session token.');
}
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

    if (isUUID(token)) return next(Object.assign(new Error('Invalid session token.'), { statusCode: 401 }));
    // Production Clerk JWT cryptographic verification
    let verifiedPayload;
    try {
      verifiedPayload = await verifyClerkToken(token);
    } catch (verifyErr) {
      const err = new Error('Authentication required. Invalid session token.');
      err.statusCode = 401;
      return next(err);
    }

    if (
      !verifiedPayload ||
      typeof verifiedPayload.sub !== 'string' ||
      verifiedPayload.sub.trim().length === 0
    ) {
      const err = new Error('Authentication required. Token missing subject claim (sub).');
      err.statusCode = 401;
      return next(err);
    }

    const clerkUserId = verifiedPayload.sub.trim();

    // Authoritative profile mapping from database
    if (wardless()) req.sessionToken = token;
    const profileResult = wardless()
      ? { rows: [await rpc(token, 'profile')].filter(Boolean) }
      : await query(
      'SELECT id, clerk_user_id, email, full_name, role, ward_id, is_active FROM profiles WHERE clerk_user_id = $1',
      [clerkUserId],
    );

    if (!profileResult.rows.length && req.method === 'POST' && req.path === '/api/v1/reports/sync-profile') {
      req.clerkClaims = verifiedPayload;
      return next();
    }
    if (profileResult.rows.length === 0) {
      const err = new Error(
        'Authentication required. User profile not found for authenticated Clerk identity.',
      );
      err.statusCode = 401;
      return next(err);
    }

    const profile = profileResult.rows[0];

    if (!profile.is_active) {
      const err = new Error('Forbidden. User profile is inactive.');
      err.statusCode = 403;
      return next(err);
    }

    if (!['citizen', 'admin'].includes(profile.role))
      return next(Object.assign(new Error('Account role unavailable.'), { statusCode: 403 }));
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

// Resolve keys only from the configured Clerk issuer, never from a token header.
let activeIssuer, signingKeys;
async function verifyPublicSession(token, { issuer, audience, authorizedParties }) {
  if (!issuer?.startsWith('https://') || new URL(issuer).origin !== issuer || !authorizedParties?.length)
    throw new Error('Clerk issuer and authorized parties are required.');
  if (activeIssuer !== issuer) {
    signingKeys = createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer));
    activeIssuer = issuer;
  }
  const { payload } = await jwtVerify(token, signingKeys, {
    algorithms: ['RS256'], issuer, audience, requiredClaims: ['sub', 'sid', 'exp', 'azp'],
  });
  return payload;
}
