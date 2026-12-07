// Shared Clerk authentication and PostgreSQL profile authorization

import { getEnv, isValidUUID, errorResponse } from './cors.ts';
import { getDbClient, type DbClient } from './db.ts';

export interface AuthenticatedProfile {
  id: string;
  clerk_user_id: string;
  email: string;
  full_name: string;
  role: string;
  ward_id: string | null;
  is_active: boolean;
}

let customTokenVerifier: ((token: string, options?: any) => Promise<any>) | null = null;

export function setTokenVerifier(verifier: ((token: string, options?: any) => Promise<any>) | null) {
  customTokenVerifier = verifier;
}

export function resetTokenVerifier() {
  customTokenVerifier = null;
}

export function getClerkVerifyOptions(overrides?: Record<string, string>): Record<string, any> {
  const options: Record<string, any> = {};
  const secretKey = getEnv('CLERK_SECRET_KEY', overrides);
  if (secretKey) options.secretKey = secretKey;

  const jwtKey = getEnv('CLERK_JWT_KEY', overrides);
  if (jwtKey) options.jwtKey = jwtKey;

  const issuer = getEnv('CLERK_ISSUER', overrides);
  if (issuer) options.issuer = issuer;

  const audience = getEnv('CLERK_AUDIENCE', overrides);
  if (audience) options.audience = audience;

  const parties = getEnv('CLERK_AUTHORIZED_PARTIES', overrides);
  if (parties) {
    options.authorizedParties = parties
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  return options;
}

export async function verifyClerkToken(token: string, overrides?: Record<string, string>): Promise<any> {
  const options = getClerkVerifyOptions(overrides);
  if (customTokenVerifier) {
    return customTokenVerifier(token, options);
  }

  let clerk: any;
  try {
    if (typeof Deno !== 'undefined') {
      clerk = await import('npm:@clerk/backend@^3.25.0');
    } else {
      clerk = await import('@clerk/backend');
    }
  } catch {
    clerk = await import('@clerk/backend');
  }
  const verifyTokenFn = clerk.verifyToken || (clerk.default && (clerk.default as any).verifyToken);
  if (typeof verifyTokenFn !== 'function') {
    throw new Error('Clerk verifyToken function is not available.');
  }
  return verifyTokenFn(token, options);
}

/**
 * Authenticates the request by verifying the Clerk Bearer token and resolving the PostgreSQL profile.
 * Never trusts client-supplied IDs or roles.
 */
export async function authenticateRequest(
  req: Request,
  envOverrides?: Record<string, string>,
  dbOverride?: DbClient
): Promise<{ profile: AuthenticatedProfile | null; error: Response | null }> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || typeof authHeader !== 'string') {
    return {
      profile: null,
      error: errorResponse('Authentication required. Valid authenticated credentials are required.', 401),
    };
  }

  const trimmed = authHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bearer ') && trimmed.toLowerCase() !== 'bearer') {
    return {
      profile: null,
      error: errorResponse("Malformed Authorization header. Format must be 'Bearer <token>'.", 401),
    };
  }

  const token = trimmed.slice(6).trim();
  if (!token) {
    return {
      profile: null,
      error: errorResponse('Empty Bearer token.', 401),
    };
  }

  let authenticatedActor: { id?: string; clerkUserId?: string };
  const nodeEnv = getEnv('NODE_ENV', envOverrides);

  if (isValidUUID(token)) {
    // Isolated dev/test mock: strictly rejected in production
    if (nodeEnv === 'production') {
      return {
        profile: null,
        error: errorResponse('Authentication required. Mock authentication is strictly disabled in production.', 401),
      };
    }
    authenticatedActor = { id: token };
  } else {
    let verifiedPayload: any;
    try {
      verifiedPayload = await verifyClerkToken(token, envOverrides);
    } catch (verifyErr: any) {
      return {
        profile: null,
        error: errorResponse(`Authentication required. ${verifyErr?.message || 'Invalid token.'}`, 401),
      };
    }

    if (
      !verifiedPayload ||
      typeof verifiedPayload.sub !== 'string' ||
      verifiedPayload.sub.trim().length === 0
    ) {
      return {
        profile: null,
        error: errorResponse('Authentication required. Token missing subject claim (sub).', 401),
      };
    }

    authenticatedActor = { clerkUserId: verifiedPayload.sub.trim() };
  }

  // Authoritative database profile mapping
  const db = dbOverride || (await getDbClient(envOverrides));

  let profileResult: { rows: any[] };
  if (authenticatedActor.clerkUserId) {
    profileResult = await db.query(
      'SELECT id, clerk_user_id, email, full_name, role, ward_id, is_active FROM profiles WHERE clerk_user_id = $1',
      [authenticatedActor.clerkUserId]
    );
  } else {
    profileResult = await db.query(
      'SELECT id, clerk_user_id, email, full_name, role, ward_id, is_active FROM profiles WHERE id = $1',
      [authenticatedActor.id]
    );
  }

  if (profileResult.rows.length === 0) {
    return {
      profile: null,
      error: errorResponse(
        authenticatedActor.clerkUserId
          ? 'Authentication required. User profile not found for authenticated Clerk identity.'
          : 'Forbidden. User profile is inactive or not found.',
        authenticatedActor.clerkUserId ? 401 : 403
      ),
    };
  }

  const profile = profileResult.rows[0] as AuthenticatedProfile;

  if (!profile.is_active) {
    return {
      profile: null,
      error: errorResponse('Forbidden. User profile is inactive or not found.', 403),
    };
  }

  return { profile, error: null };
}

/**
 * Require one of the specified roles. Returns 403 error Response if unauthorized.
 */
export function requireRole(
  profile: AuthenticatedProfile,
  allowedRoles: string[]
): Response | null {
  if (!allowedRoles.includes(profile.role)) {
    return errorResponse(
      `Forbidden. Requires one of roles: ${allowedRoles.join(', ')}.`,
      403
    );
  }
  return null;
}
