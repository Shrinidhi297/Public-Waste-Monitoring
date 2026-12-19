// Supabase Edge Function: categories
// Reference data API for active waste categories

import { handleCorsPreflight, buildCorsHeaders, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { getDbClient, type DbClient } from '../_shared/db.ts';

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
    const db = dbClientOverride || (await getDbClient(envOverrides));

    // ROUTE: GET /categories (List all active categories)
    if (req.method === 'GET') {
      const result = await db.query(
        `SELECT id, code, name, description, color_code, is_active, created_at
         FROM waste_categories
         WHERE is_active = TRUE
         ORDER BY name ASC`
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

    return errorResponse('Not Found', 404, corsHeaders);
  } catch (err: any) {
    const statusCode = typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;
    console.error('Unhandled Supabase Edge Function error [categories]:', err?.message || 'Internal Server Error');
    return errorResponse(statusCode === 500 ? 'Internal Server Error' : err.message, statusCode, corsHeaders);
  }
}

if (typeof Deno !== 'undefined' && typeof (Deno as any).serve === 'function') {
  (Deno as any).serve(() => new Response('Retired. Use the Express API.', {status:410}));
}
