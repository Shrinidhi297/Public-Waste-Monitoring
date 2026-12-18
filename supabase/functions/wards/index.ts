// Supabase Edge Function: wards
// Reference data API for wards listing and details

import { isValidUUID, handleCorsPreflight, buildCorsHeaders, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { getDbClient, type DbClient } from '../_shared/db.ts';

export function parseWardsPath(url: URL): { id: string | null } {
  const segments = url.pathname.split('/').filter(Boolean);
  const funcIndex = segments.indexOf('wards');
  const subSegments = funcIndex >= 0 ? segments.slice(funcIndex + 1) : segments;

  if (subSegments.length === 0) {
    return { id: null };
  }
  return { id: subSegments[0] };
}

export async function handleRequest(
  req: Request,
  envOverrides?: Record<string, string>,
  dbClientOverride?: DbClient
): Promise<Response> {
  const preflightResponse = handleCorsPreflight(req, envOverrides);
  if (preflightResponse) return preflightResponse;

  const origin = req.headers.get('origin');
  const { headers: corsHeaders } = buildCorsHeaders(origin, envOverrides);

  try {
    const url = new URL(req.url);
    const { id } = parseWardsPath(url);

    if (id && !isValidUUID(id)) {
      return errorResponse('Invalid ward ID format. Expected a valid UUID.', 400, corsHeaders);
    }

    const db = dbClientOverride || (await getDbClient(envOverrides));

    // ROUTE: GET /wards (List all wards)
    if (req.method === 'GET' && !id) {
      const result = await db.query(
        `SELECT id, ward_number, name, zone_name, description, supervisor_id, created_at, updated_at
         FROM wards
         ORDER BY ward_number ASC`
      );

      return jsonResponse(
        {
          status: 'success',
          data: result.rows,
        },
        200,
        corsHeaders
      );
    }

    // ROUTE: GET /wards/:id (Single ward details)
    if (req.method === 'GET' && id) {
      const result = await db.query(
        `SELECT id, ward_number, name, zone_name, description, supervisor_id, created_at, updated_at
         FROM wards
         WHERE id = $1`,
        [id]
      );

      if (result.rows.length === 0) {
        return errorResponse('Ward not found', 404, corsHeaders);
      }

      return jsonResponse(
        {
          status: 'success',
          data: result.rows[0],
        },
        200,
        corsHeaders
      );
    }

    return errorResponse('Not Found', 404, corsHeaders);
  } catch (err: any) {
    const statusCode = typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;
    console.error('Unhandled Supabase Edge Function error [wards]:', err?.message || 'Internal Server Error');
    return errorResponse(statusCode === 500 ? 'Internal Server Error' : err.message, statusCode, corsHeaders);
  }
}

if (typeof Deno !== 'undefined' && typeof (Deno as any).serve === 'function') {
  (Deno as any).serve(() => new Response('Retired. Use the Express API.', {status:410}));
}
