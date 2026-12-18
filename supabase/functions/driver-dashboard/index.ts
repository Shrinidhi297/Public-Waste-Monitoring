import { handleCorsPreflight, buildCorsHeaders, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { authenticateRequest } from '../_shared/auth.ts';
import { getDbClient, type DbClient } from '../_shared/db.ts';
import { formatAssignmentRow } from '../_shared/assignmentFormat.ts';

export const ALLOWED_DASHBOARD_STATUSES = new Set([
  'assigned',
  'in_progress',
  'completed',
  'cancelled',
  'awaiting_verification',
]);

const ASSIGNMENT_DETAILS_SELECT = `
  SELECT
    a.id,
    a.assignment_code,
    a.status,
    a.scheduled_date,
    a.notes,
    a.started_at,
    a.completed_at,
    a.created_at,
    a.updated_at,
    -- Vehicle details
    a.vehicle_id,
    v.vehicle_number,
    v.vehicle_type,
    v.capacity_kg AS vehicle_capacity_kg,
    v.status AS vehicle_status,
    -- Waste Report details
    a.report_id,
    r.report_number,
    r.status AS report_status,
    r.description AS report_description,
    r.address_description AS report_address_description,
    r.photo_url AS report_photo_url,
    r.priority AS report_priority,
    r.latitude AS report_latitude,
    r.longitude AS report_longitude,
    r.category_id AS report_category_id,
    cat.name AS waste_category_name,
    -- Bin details
    a.bin_id,
    b.bin_code,
    b.address_description AS bin_address_description,
    b.capacity_liters AS bin_capacity_liters,
    b.fill_level_percentage AS bin_fill_level_percentage,
    b.status AS bin_status,
    b.latitude AS bin_latitude,
    b.longitude AS bin_longitude,
    -- Ward details
    COALESCE(r.ward_id, b.ward_id) AS ward_id,
    w.ward_number,
    w.name AS ward_name,
    w.zone_name,
    -- Collection Record & Verification details
    cr.id AS record_id,
    cr.verification_status,
    cr.weight_collected_kg,
    cr.before_photo_url,
    cr.after_photo_url,
    cr.driver_notes,
    cr.supervisor_notes,
    cr.collected_at,
    cr.verified_at,
    cr.verified_by
  FROM collection_assignments a
  LEFT JOIN collection_vehicles v ON a.vehicle_id = v.id
  LEFT JOIN waste_reports r ON a.report_id = r.id AND r.deleted_at IS NULL
  LEFT JOIN waste_categories cat ON r.category_id = cat.id
  LEFT JOIN bins b ON a.bin_id = b.id
  LEFT JOIN wards w ON w.id = COALESCE(r.ward_id, b.ward_id)
  LEFT JOIN collection_records cr ON a.id = cr.assignment_id
`;

export async function handleRequest(
  req: Request,
  envOverrides?: Record<string, string>,
  dbClientOverride?: DbClient
): Promise<Response> {
  const preflightResponse = handleCorsPreflight(req, envOverrides);
  if (preflightResponse) return preflightResponse;

  const origin = req.headers.get('origin');
  const { headers: corsHeaders } = buildCorsHeaders(origin, envOverrides);

  if (req.method !== 'GET') {
    return errorResponse('Method Not Allowed', 405, corsHeaders);
  }

  try {
    const url = new URL(req.url);
    const rawPage = url.searchParams.get('page') || '1';
    const rawLimit = url.searchParams.get('limit') || '20';
    const status = url.searchParams.get('status');
    const scheduled_date = url.searchParams.get('scheduled_date');

    const page = parseInt(rawPage, 10);
    const limit = parseInt(rawLimit, 10);

    if (Number.isNaN(page) || page < 1) {
      return errorResponse('page must be an integer greater than or equal to 1.', 400, corsHeaders);
    }

    if (Number.isNaN(limit) || limit < 1 || limit > 100) {
      return errorResponse('limit must be an integer between 1 and 100.', 400, corsHeaders);
    }

    let normalizedStatus: string | null = null;
    if (status) {
      normalizedStatus = status.trim().toLowerCase();
      if (!ALLOWED_DASHBOARD_STATUSES.has(normalizedStatus)) {
        return errorResponse(
          `Invalid status filter. Allowed values: ${[...ALLOWED_DASHBOARD_STATUSES].join(', ')}.`,
          400,
          corsHeaders
        );
      }
    }

    let normalizedDate: string | null = null;
    if (scheduled_date) {
      const trimmedDate = scheduled_date.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate) || Number.isNaN(Date.parse(trimmedDate))) {
        return errorResponse('Invalid scheduled_date filter. Expected a valid date in YYYY-MM-DD format.', 400, corsHeaders);
      }
      normalizedDate = trimmedDate;
    }

    // Authenticate actor
    const { profile, error } = await authenticateRequest(req, envOverrides, dbClientOverride);
    if (error || !profile) {
      const errStatus = error ? error.status : 401;
      const errBody = error ? await error.json() : { message: 'Authentication required.' };
      return jsonResponse(errBody, errStatus, corsHeaders);
    }

    if (profile.role !== 'driver' && profile.role !== 'admin') {
      return errorResponse('Forbidden. Only active drivers can access the driver dashboard.', 403, corsHeaders);
    }

    const db = dbClientOverride || (await getDbClient(envOverrides));

    // 1. Summary statistics for driver
    const summarySql = `
      SELECT
        COUNT(*) FILTER (WHERE a.status = 'assigned')::int AS assigned,
        COUNT(*) FILTER (WHERE a.status = 'in_progress')::int AS in_progress,
        COUNT(*) FILTER (WHERE a.status = 'completed')::int AS completed,
        COUNT(*) FILTER (WHERE a.status = 'completed' AND cr.verification_status = 'pending')::int AS awaiting_verification,
        COUNT(*) FILTER (WHERE a.status = 'cancelled')::int AS cancelled,
        COUNT(*)::int AS total
      FROM collection_assignments a
      LEFT JOIN collection_records cr ON a.id = cr.assignment_id
      WHERE a.driver_id = $1
    `;
    const summaryResult = await db.query(summarySql, [profile.id]);
    const summaryRow = summaryResult.rows[0] || {};

    const summary = {
      assigned: Number(summaryRow.assigned || 0),
      in_progress: Number(summaryRow.in_progress || 0),
      completed: Number(summaryRow.completed || 0),
      awaiting_verification: Number(summaryRow.awaiting_verification || 0),
      cancelled: Number(summaryRow.cancelled || 0),
      total: Number(summaryRow.total || 0),
    };

    // 2. Conditions for driver's paginated assignments
    const conditions = ['a.driver_id = $1'];
    const params: any[] = [profile.id];
    let paramIdx = 2;

    if (normalizedStatus === 'awaiting_verification') {
      conditions.push("a.status = 'completed' AND cr.verification_status = 'pending'");
    } else if (normalizedStatus) {
      conditions.push(`a.status = $${paramIdx++}`);
      params.push(normalizedStatus);
    }

    if (normalizedDate) {
      conditions.push(`a.scheduled_date = $${paramIdx++}`);
      params.push(normalizedDate);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const countSql = `
      SELECT COUNT(*)::int AS total
      FROM collection_assignments a
      LEFT JOIN collection_records cr ON a.id = cr.assignment_id
      ${whereClause}
    `;
    const countResult = await db.query(countSql, params);
    const total = Number(countResult.rows[0]?.total ?? 0);

    // 3. Paginated assignments with joined details
    const offset = (page - 1) * limit;
    const dataParams = [...params, limit, offset];
    const dataSql = `
      ${ASSIGNMENT_DETAILS_SELECT}
      ${whereClause}
      ORDER BY
        CASE
          WHEN a.status = 'in_progress' THEN 1
          WHEN a.status = 'assigned' THEN 2
          WHEN a.status = 'completed' THEN 3
          ELSE 4
        END ASC,
        a.scheduled_date ASC,
        a.created_at DESC
      LIMIT $${paramIdx++} OFFSET $${paramIdx++}
    `;

    const dataResult = await db.query(dataSql, dataParams);
    const totalPages = Math.ceil(total / limit);
    const formattedAssignments = dataResult.rows.map(formatAssignmentRow);

    return jsonResponse(
      {
        status: 'success',
        data: {
          driver: {
            id: profile.id,
            full_name: profile.full_name,
            email: profile.email,
          },
          summary,
          assignments: formattedAssignments,
          pagination: {
            page,
            limit,
            total,
            totalPages,
          },
        },
        pagination: {
          page,
          limit,
          total,
          totalPages,
        },
      },
      200,
      corsHeaders
    );
  } catch (err: any) {
    console.error('Unhandled Supabase Edge Function error [driver-dashboard]:', err?.message || 'Internal Server Error');
    return errorResponse('Internal Server Error', 500, corsHeaders);
  }
}

if (typeof Deno !== 'undefined' && typeof (Deno as any).serve === 'function') {
  (Deno as any).serve(() => new Response('Retired. Use the Express API.', {status:410}));
}
