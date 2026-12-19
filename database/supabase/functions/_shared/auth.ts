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

  let subject:string;
  try {
    if(isValidUUID(token)) throw Error();
    const claims=await verifyClerkToken(token,envOverrides);
    const options=getClerkVerifyOptions(envOverrides);
    if(!claims?.sub||typeof claims.sub!=='string'||!claims.sub.trim()||claims.sts==='pending'||
       (options.issuer && claims.iss!==options.issuer)||
       (options.authorizedParties?.length&&!options.authorizedParties.includes(claims.azp)))throw Error();
    subject=claims.sub.trim();
  }catch{return {profile:null,error:errorResponse('Invalid session token.',401)};}
  const db=dbOverride||await getDbClient(envOverrides);
  const profileResult=await db.query('SELECT id, clerk_user_id, email, full_name, role, ward_id, is_active FROM profiles WHERE clerk_user_id = $1',[subject]);
  if (profileResult.rows.length === 0) {
    return {
      profile: null,
      error:errorResponse('Authentication required. User profile not found for authenticated Clerk identity.',401),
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
