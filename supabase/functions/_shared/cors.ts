// Shared CORS and HTTP utility functions for Supabase Edge Functions

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUUID(id: unknown): id is string {
  return typeof id === 'string' && UUID_REGEX.test(id.trim());
}

export function getEnv(key: string, overrides?: Record<string, string>): string | undefined {
  if (overrides && overrides[key] !== undefined) {
    return overrides[key];
  }
  if (typeof Deno !== 'undefined' && (Deno as any).env) {
    return (Deno as any).env.get(key);
  }
  if (typeof process !== 'undefined' && process.env) {
    return process.env[key];
  }
  return undefined;
}

export function buildCorsHeaders(
  origin: string | null,
  overrides?: Record<string, string>
): {
  headers: Record<string, string>;
  isAllowed: boolean;
} {
  const rawOrigins =
    getEnv('FRONTEND_ORIGINS', overrides) ||
    getEnv('CORS_ALLOWED_ORIGINS', overrides) ||
    (getEnv('NODE_ENV', overrides) === 'production'
      ? ''
      : 'http://localhost:3000,http://localhost:5173');

  const allowedOrigins = rawOrigins
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const baseHeaders: Record<string, string> = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Authorization, x-client-info, apikey, x-test-role, svix-id, svix-timestamp, svix-signature',
    'Access-Control-Max-Age': '86400',
  };

  // If no Origin header was sent (e.g. server-to-server, curl, mobile apps), permit request without CORS origin reflection
  if (!origin) {
    return { headers: baseHeaders, isAllowed: true };
  }

  // Non-production wildcard support
  if (getEnv('NODE_ENV', overrides) !== 'production' && allowedOrigins.includes('*')) {
    return {
      headers: {
        ...baseHeaders,
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
      },
      isAllowed: true,
    };
  }

  if (allowedOrigins.includes(origin)) {
    return {
      headers: {
        ...baseHeaders,
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
      },
      isAllowed: true,
    };
  }

  return { headers: baseHeaders, isAllowed: false };
}

export function jsonResponse(
  body: any,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

export function errorResponse(
  message: string,
  status = 400,
  extraHeaders: Record<string, string> = {}
): Response {
  return jsonResponse(
    {
      status: 'error',
      message,
      ...(status === 500 ? { timestamp: new Date().toISOString() } : {}),
    },
    status,
    extraHeaders
  );
}

export function handleCorsPreflight(
  req: Request,
  overrides?: Record<string, string>
): Response | null {
  const origin = req.headers.get('origin');
  const { headers, isAllowed } = buildCorsHeaders(origin, overrides);

  if (origin && !isAllowed) {
    return errorResponse('Not allowed by CORS', 403, headers);
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers,
    });
  }

  return null;
}
