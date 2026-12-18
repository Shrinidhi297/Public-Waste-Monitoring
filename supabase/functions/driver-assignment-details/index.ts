import { isValidUUID, handleCorsPreflight, buildCorsHeaders, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { authenticateRequest, setTokenVerifier, resetTokenVerifier } from '../_shared/auth.ts';
import { getDbClient, type DbClient } from '../_shared/db.ts';

export { setTokenVerifier, resetTokenVerifier };

/**
 * Format a database assignment row into the standard structured API response object.
 * Perfectly matches the Express backend schema.
 */
export function formatAssignmentRow(row: any): any {
  if (!row) return null;

  return {
    id: row.id,
    assignment_code: row.assignment_code,
    status: row.status,
    scheduled_date:
      row.scheduled_date instanceof Date
        ? row.scheduled_date.toISOString().slice(0, 10)
        : (typeof row.scheduled_date === 'string'
            ? row.scheduled_date.slice(0, 10)
            : null),
    notes: row.notes,
    started_at: row.started_at,
    completed_at: row.completed_at,
    created_at: row.created_at,
    updated_at: row.updated_at,

    // Flat identifiers and key fields
    vehicle_id: row.vehicle_id,
    vehicle_number: row.vehicle_number,
    vehicle_type: row.vehicle_type,
    report_id: row.report_id,
    report_number: row.report_number,
    bin_id: row.bin_id,
    bin_code: row.bin_code,
    ward_id: row.ward_id,
    ward_number: row.ward_number,
    ward_name: row.ward_name,
    record_id: row.record_id,
    verification_status: row.verification_status || null,

    // Rich structured associations
    vehicle: row.vehicle_id
      ? {
          id: row.vehicle_id,
          vehicle_number: row.vehicle_number,
          vehicle_type: row.vehicle_type,
          capacity_kg: row.vehicle_capacity_kg != null ? Number(row.vehicle_capacity_kg) : null,
          status: row.vehicle_status,
        }
      : null,

    report: row.report_id
      ? {
          id: row.report_id,
          report_number: row.report_number,
          status: row.report_status,
          description: row.report_description,
          address_description: row.report_address_description,
          photo_url: row.report_photo_url,
          priority: row.report_priority,
          latitude: row.report_latitude != null ? Number(row.report_latitude) : null,
          longitude: row.report_longitude != null ? Number(row.report_longitude) : null,
          category_name: row.waste_category_name || null,
        }
      : null,

    bin: row.bin_id
      ? {
          id: row.bin_id,
          bin_code: row.bin_code,
          address_description: row.bin_address_description,
          capacity_liters: row.bin_capacity_liters,
          fill_level_percentage: row.bin_fill_level_percentage,
          status: row.bin_status,
          latitude: row.bin_latitude != null ? Number(row.bin_latitude) : null,
          longitude: row.bin_longitude != null ? Number(row.bin_longitude) : null,
        }
      : null,

    ward: row.ward_id
      ? {
          id: row.ward_id,
          ward_number: row.ward_number,
          name: row.ward_name,
          zone_name: row.zone_name,
        }
      : null,

    collection_record: row.record_id
      ? {
          id: row.record_id,
          verification_status: row.verification_status,
          weight_collected_kg: row.weight_collected_kg != null ? Number(row.weight_collected_kg) : null,
          before_photo_url: row.before_photo_url,
          after_photo_url: row.after_photo_url,
          driver_notes: row.driver_notes,
          supervisor_notes: row.supervisor_notes,
          collected_at: row.collected_at,
          verified_at: row.verified_at,
          verified_by: row.verified_by,
        }
      : null,
  };
}

export const ASSIGNMENT_DETAILS_SQL = `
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
  WHERE a.id = $1 AND a.driver_id = $2
`;

export function extractAssignmentId(url: URL): string | null {
  const param = url.searchParams.get('assignmentId');
  if (param) return param.trim();

  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length > 0) {
    const last = segments[segments.length - 1];
    return last.trim();
  }
  return null;
}

export async function handleRequest(
  req: Request,
  envOverrides?: Record<string, string>,
  dbClientOverride?: DbClient
): Promise<Response> {
  // 1. CORS Preflight & Origin check
  const preflightResponse = handleCorsPreflight(req, envOverrides);
  if (preflightResponse) return preflightResponse;

  const origin = req.headers.get('origin');
  const { headers: corsHeaders } = buildCorsHeaders(origin, envOverrides);

  // 2. Strictly read-only GET
  if (req.method !== 'GET') {
    return errorResponse('Method Not Allowed', 405, corsHeaders);
  }

  try {
    const url = new URL(req.url);
    const assignmentId = extractAssignmentId(url);

    // 3. Validate assignment ID format
    if (!assignmentId || !isValidUUID(assignmentId)) {
      return errorResponse('Invalid assignment ID format. Expected a valid UUID.', 400, corsHeaders);
    }

    // 4. Authenticate actor using Clerk & Postgres profile
    const { profile, error } = await authenticateRequest(req, envOverrides, dbClientOverride);
    if (error || !profile) {
      const errStatus = error ? error.status : 401;
      const errBody = error ? await error.json() : { message: 'Authentication required.' };
      return jsonResponse(errBody, errStatus, corsHeaders);
    }

    // 5. Enforce driver role requirement
    if (profile.role !== 'driver' && profile.role !== 'admin') {
      return errorResponse('Forbidden. Only active drivers can access the driver dashboard.', 403, corsHeaders);
    }

    // 6. Query assignment with ownership constraint (a.id = $1 AND a.driver_id = $2)
    const db = dbClientOverride || (await getDbClient(envOverrides));
    const assignmentResult = await db.query(ASSIGNMENT_DETAILS_SQL, [assignmentId, profile.id]);

    if (assignmentResult.rows.length === 0) {
      return errorResponse('Collection assignment not found', 404, corsHeaders);
    }

    // 7. Format and return assignment details
    const formattedAssignment = formatAssignmentRow(assignmentResult.rows[0]);
    return jsonResponse({ status: 'success', data: formattedAssignment }, 200, corsHeaders);
  } catch (err: any) {
    console.error('Unhandled Supabase Edge Function error [driver-assignment-details]:', err?.message || 'Internal Server Error');
    return errorResponse('Internal Server Error', 500, corsHeaders);
  }
}

// Start Deno server automatically if executed in Supabase Edge Runtime
if (typeof Deno !== 'undefined' && typeof (Deno as any).serve === 'function') {
  (Deno as any).serve(() => new Response('Retired. Use the Express API.', {status:410}));
}
