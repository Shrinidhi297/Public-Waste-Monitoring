import { isValidUUID, handleCorsPreflight, buildCorsHeaders, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { authenticateRequest } from '../_shared/auth.ts';
import { getDbClient, withTransaction, type DbClient } from '../_shared/db.ts';

export const ALLOWED_ASSIGNMENT_STATUSES = new Set([
  'assigned',
  'in_progress',
  'completed',
  'cancelled',
]);

export function generateAssignmentCode(): string {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `ASN-${dateStr}-${randomSuffix}`;
}

export function parsePath(url: URL): { id: string | null; action: string | null } {
  const segments = url.pathname.split('/').filter(Boolean);
  // URL could be:
  // /assignments
  // /assignments/:id
  // /assignments/:id/start
  // /assignments/:id/complete
  // /functions/v1/assignments/...
  const funcIndex = segments.indexOf('assignments');
  const subSegments = funcIndex >= 0 ? segments.slice(funcIndex + 1) : segments;

  if (subSegments.length === 0) {
    return { id: null, action: null };
  }

  if (subSegments.length === 1) {
    return { id: subSegments[0], action: null };
  }

  return { id: subSegments[0], action: subSegments[1] };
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
    const { id, action } = parsePath(url);

    // 1. Authenticate request
    const { profile, error: authError } = await authenticateRequest(req, envOverrides, dbClientOverride);
    if (authError || !profile) {
      const errStatus = authError ? authError.status : 401;
      const errBody = authError ? await authError.json() : { message: 'Authentication required.' };
      return jsonResponse(errBody, errStatus, corsHeaders);
    }

    const db = dbClientOverride || (await getDbClient(envOverrides));

    // ROUTE: POST /assignments (Create assignment)
    if (req.method === 'POST' && !id && !action) {
      if (!['supervisor', 'admin'].includes(profile.role)) {
        return errorResponse('Forbidden. Only authorized supervisors and admins can dispatch assignments.', 403, corsHeaders);
      }

      let body: any = {};
      try {
        body = await req.json();
      } catch {
        return errorResponse('Invalid JSON body.', 400, corsHeaders);
      }

      const { vehicle_id, driver_id, report_id, bin_id, scheduled_date, notes } = body || {};

      if (!report_id && !bin_id) {
        return errorResponse('Assignment must target at least one of: report_id or bin_id.', 400, corsHeaders);
      }

      if (report_id && !isValidUUID(report_id)) {
        return errorResponse('Invalid report_id format. Expected a valid UUID.', 400, corsHeaders);
      }

      if (bin_id && !isValidUUID(bin_id)) {
        return errorResponse('Invalid bin_id format. Expected a valid UUID.', 400, corsHeaders);
      }

      if (!vehicle_id || !isValidUUID(vehicle_id)) {
        return errorResponse('vehicle_id is required and must be a valid UUID.', 400, corsHeaders);
      }

      if (!driver_id || !isValidUUID(driver_id)) {
        return errorResponse('driver_id is required and must be a valid UUID.', 400, corsHeaders);
      }

      let scheduledDate: string;
      if (scheduled_date !== undefined && scheduled_date !== null) {
        if (
          typeof scheduled_date !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}$/.test(scheduled_date.trim()) ||
          Number.isNaN(Date.parse(scheduled_date.trim()))
        ) {
          return errorResponse('Invalid scheduled_date. Expected a valid date in YYYY-MM-DD format.', 400, corsHeaders);
        }
        scheduledDate = scheduled_date.trim();
      } else {
        scheduledDate = new Date().toISOString().split('T')[0];
      }

      const trimmedNotes = typeof notes === 'string' && notes.trim().length > 0 ? notes.trim() : null;

      const created = await withTransaction(async (client) => {
        // A: Validate Driver Profile
        const driverResult = await client.query(
          'SELECT id, full_name, role, is_active, ward_id FROM profiles WHERE id = $1',
          [driver_id]
        );
        if (driverResult.rows.length === 0) {
          const err: any = new Error('Driver profile not found.');
          err.statusCode = 400;
          throw err;
        }
        const driverProfile = driverResult.rows[0];
        if (!driverProfile.is_active) {
          const err: any = new Error('Driver is inactive and cannot be assigned tasks.');
          err.statusCode = 400;
          throw err;
        }
        if (driverProfile.role !== 'driver') {
          const err: any = new Error('The specified profile does not have the driver role.');
          err.statusCode = 400;
          throw err;
        }

        // B: Validate Collection Vehicle
        const vehicleResult = await client.query(
          'SELECT id, vehicle_number, vehicle_type, status, ward_id, assigned_driver_id FROM collection_vehicles WHERE id = $1',
          [vehicle_id]
        );
        if (vehicleResult.rows.length === 0) {
          const err: any = new Error('Collection vehicle not found.');
          err.statusCode = 400;
          throw err;
        }
        const vehicle = vehicleResult.rows[0];
        if (vehicle.status !== 'available') {
          const err: any = new Error(`Vehicle is not available for assignment (current status: ${vehicle.status}).`);
          err.statusCode = 400;
          throw err;
        }
        if (vehicle.assigned_driver_id !== null && vehicle.assigned_driver_id !== driver_id) {
          const err: any = new Error('Vehicle is assigned to a different driver.');
          err.statusCode = 400;
          throw err;
        }

        // C: Validate Report
        let report: any = null;
        if (report_id) {
          const reportResult = await client.query(
            'SELECT id, report_number, ward_id, bin_id, status, deleted_at FROM waste_reports WHERE id = $1',
            [report_id]
          );
          if (reportResult.rows.length === 0 || reportResult.rows[0].deleted_at !== null) {
            const err: any = new Error('Waste report not found');
            err.statusCode = 404;
            throw err;
          }
          report = reportResult.rows[0];
          if (report.status !== 'verified') {
            const err: any = new Error(`Cannot assign report with status '${report.status}'. Reports must be in 'verified' status before assignment.`);
            err.statusCode = 409;
            throw err;
          }
        }

        // D: Validate Bin
        let bin: any = null;
        if (bin_id) {
          const binResult = await client.query('SELECT id, bin_code, ward_id, status FROM bins WHERE id = $1', [bin_id]);
          if (binResult.rows.length === 0) {
            const err: any = new Error('Bin not found.');
            err.statusCode = 404;
            throw err;
          }
          bin = binResult.rows[0];
          if (bin.status === 'inactive') {
            const err: any = new Error('Bin is inactive and cannot be assigned for collection.');
            err.statusCode = 400;
            throw err;
          }
        }

        // E: Compatibility check
        if (report && bin) {
          if (report.bin_id !== null && report.bin_id !== bin.id) {
            const err: any = new Error('The specified report is associated with a different bin.');
            err.statusCode = 400;
            throw err;
          }
          if (report.ward_id !== bin.ward_id) {
            const err: any = new Error('Report ward does not match bin ward.');
            err.statusCode = 400;
            throw err;
          }
        }

        // F: Check active assignments on target
        const activeCheckSql = `
          SELECT id FROM collection_assignments
          WHERE status IN ('assigned', 'in_progress')
            AND (
              ($1::uuid IS NOT NULL AND report_id = $1::uuid)
              OR
              ($2::uuid IS NOT NULL AND bin_id = $2::uuid)
            )
        `;
        const activeCheckResult = await client.query(activeCheckSql, [report_id || null, bin_id || null]);
        if (activeCheckResult.rows.length > 0) {
          const conflictErr: any = new Error('An active assignment already exists for the specified report or bin.');
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

        // G: Insert assignment
        const assignmentCode = generateAssignmentCode();
        const insertSql = `
          INSERT INTO collection_assignments (
            assignment_code,
            report_id,
            bin_id,
            vehicle_id,
            driver_id,
            assigned_by,
            scheduled_date,
            status,
            notes
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, 'assigned', $8)
          RETURNING *
        `;
        const insertResult = await client.query(insertSql, [
          assignmentCode,
          report_id || null,
          bin_id || null,
          vehicle_id,
          driver_id,
          profile.id,
          scheduledDate,
          trimmedNotes,
        ]);
        const createdRow = insertResult.rows[0];

        // H: Update waste report and append history
        if (report_id) {
          await client.query(
            "UPDATE waste_reports SET status = 'assigned', updated_at = NOW() WHERE id = $1",
            [report_id]
          );
          await client.query(
            `INSERT INTO report_status_history (report_id, previous_status, new_status, changed_by, reason)
             VALUES ($1, 'verified', 'assigned', $2, $3)`,
            [report_id, profile.id, `Assigned to driver for collection (${assignmentCode})`]
          );
        }

        return createdRow;
      }, envOverrides);

      return jsonResponse({ status: 'success', data: created }, 201, corsHeaders);
    }

    // ROUTE: GET /assignments (List assignments)
    if (req.method === 'GET' && !id && !action) {
      if (!['supervisor', 'admin'].includes(profile.role)) {
        return errorResponse('Forbidden. Only authorized supervisors and admins can list assignments.', 403, corsHeaders);
      }

      const rawPage = url.searchParams.get('page') || '1';
      const rawLimit = url.searchParams.get('limit') || '20';
      const status = url.searchParams.get('status');
      const driver_id = url.searchParams.get('driver_id');
      const vehicle_id = url.searchParams.get('vehicle_id');
      const report_id = url.searchParams.get('report_id');
      const bin_id = url.searchParams.get('bin_id');
      const scheduled_date = url.searchParams.get('scheduled_date');

      const page = parseInt(rawPage, 10);
      const limit = parseInt(rawLimit, 10);

      if (Number.isNaN(page) || page < 1) {
        return errorResponse('page must be an integer greater than or equal to 1.', 400, corsHeaders);
      }
      if (Number.isNaN(limit) || limit < 1 || limit > 100) {
        return errorResponse('limit must be an integer between 1 and 100.', 400, corsHeaders);
      }

      const conditions: string[] = [];
      const params: any[] = [];
      let paramIdx = 1;

      if (status) {
        const normalized = status.trim().toLowerCase();
        if (!ALLOWED_ASSIGNMENT_STATUSES.has(normalized)) {
          return errorResponse(`Invalid status filter. Allowed values: ${[...ALLOWED_ASSIGNMENT_STATUSES].join(', ')}.`, 400, corsHeaders);
        }
        conditions.push(`a.status = $${paramIdx++}`);
        params.push(normalized);
      }

      if (driver_id) {
        if (!isValidUUID(driver_id)) return errorResponse('Invalid driver_id filter.', 400, corsHeaders);
        conditions.push(`a.driver_id = $${paramIdx++}`);
        params.push(driver_id);
      }

      if (vehicle_id) {
        if (!isValidUUID(vehicle_id)) return errorResponse('Invalid vehicle_id filter.', 400, corsHeaders);
        conditions.push(`a.vehicle_id = $${paramIdx++}`);
        params.push(vehicle_id);
      }

      if (report_id) {
        if (!isValidUUID(report_id)) return errorResponse('Invalid report_id filter.', 400, corsHeaders);
        conditions.push(`a.report_id = $${paramIdx++}`);
        params.push(report_id);
      }

      if (bin_id) {
        if (!isValidUUID(bin_id)) return errorResponse('Invalid bin_id filter.', 400, corsHeaders);
        conditions.push(`a.bin_id = $${paramIdx++}`);
        params.push(bin_id);
      }

      if (scheduled_date) {
        conditions.push(`a.scheduled_date = $${paramIdx++}`);
        params.push(scheduled_date.trim());
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM collection_assignments a ${whereClause}`, params);
      const total = Number(countResult.rows[0]?.total ?? 0);

      const offset = (page - 1) * limit;
      const dataParams = [...params, limit, offset];
      const dataSql = `
        SELECT
          a.id,
          a.assignment_code,
          a.report_id,
          r.report_number,
          r.status AS report_status,
          a.bin_id,
          b.bin_code,
          a.vehicle_id,
          v.vehicle_number,
          v.vehicle_type,
          a.driver_id,
          p_drv.full_name AS driver_name,
          p_drv.phone_number AS driver_phone,
          a.assigned_by,
          p_asg.full_name AS assigned_by_name,
          a.scheduled_date,
          a.status,
          a.notes,
          a.started_at,
          a.completed_at,
          a.created_at,
          a.updated_at
        FROM collection_assignments a
        LEFT JOIN waste_reports r ON a.report_id = r.id AND r.deleted_at IS NULL
        LEFT JOIN bins b ON a.bin_id = b.id
        LEFT JOIN collection_vehicles v ON a.vehicle_id = v.id
        LEFT JOIN profiles p_drv ON a.driver_id = p_drv.id
        LEFT JOIN profiles p_asg ON a.assigned_by = p_asg.id
        ${whereClause}
        ORDER BY a.created_at DESC
        LIMIT $${paramIdx++} OFFSET $${paramIdx++}
      `;
      const dataResult = await db.query(dataSql, dataParams);
      const totalPages = Math.ceil(total / limit);

      return jsonResponse(
        {
          status: 'success',
          data: dataResult.rows,
          pagination: { page, limit, total, totalPages },
        },
        200,
        corsHeaders
      );
    }

    // ROUTE: PATCH /assignments/:id/start
    if (req.method === 'PATCH' && id && action === 'start') {
      if (!isValidUUID(id)) return errorResponse('Invalid assignment ID format. Expected a valid UUID.', 400, corsHeaders);

      const started = await withTransaction(async (client) => {
        const asnResult = await client.query(
          'SELECT id, assignment_code, report_id, bin_id, vehicle_id, driver_id, status FROM collection_assignments WHERE id = $1 FOR UPDATE',
          [id]
        );
        if (asnResult.rows.length === 0) {
          const err: any = new Error('Collection assignment not found');
          err.statusCode = 404;
          throw err;
        }

        const assignment = asnResult.rows[0];

        // Authorization: assigned driver or supervisor/admin
        const isAssignedDriver = profile.id === assignment.driver_id;
        const isStaff = profile.role === 'supervisor' || profile.role === 'admin';
        if (!isAssignedDriver && !isStaff) {
          const err: any = new Error('Forbidden. You are not authorized to start this assignment.');
          err.statusCode = 403;
          throw err;
        }

        if (assignment.status !== 'assigned') {
          const err: any = new Error(`Cannot start assignment with status '${assignment.status}'. Assignments must be in 'assigned' status to start.`);
          err.statusCode = 409;
          throw err;
        }

        if (assignment.report_id) {
          const reportResult = await client.query(
            'SELECT id, status, deleted_at FROM waste_reports WHERE id = $1 FOR UPDATE',
            [assignment.report_id]
          );
          if (reportResult.rows.length === 0 || reportResult.rows[0].deleted_at !== null) {
            const err: any = new Error('Associated waste report not found');
            err.statusCode = 404;
            throw err;
          }
          const report = reportResult.rows[0];
          if (report.status !== 'assigned') {
            const err: any = new Error(`Cannot start assignment. Associated report has status '${report.status}', but must be 'assigned'.`);
            err.statusCode = 409;
            throw err;
          }
        }

        const updateResult = await client.query(
          `UPDATE collection_assignments
           SET status = 'in_progress', started_at = NOW(), updated_at = NOW()
           WHERE id = $1 AND status = 'assigned'
           RETURNING *`,
          [assignment.id]
        );
        if (updateResult.rows.length === 0) {
          const conflictErr: any = new Error('Concurrent modification of assignment status detected.');
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

        if (assignment.report_id) {
          await client.query(
            "UPDATE waste_reports SET status = 'in_progress', updated_at = NOW() WHERE id = $1 AND status = 'assigned' AND deleted_at IS NULL",
            [assignment.report_id]
          );
          await client.query(
            `INSERT INTO report_status_history (report_id, previous_status, new_status, changed_by, reason)
             VALUES ($1, 'assigned', 'in_progress', $2, $3)`,
            [assignment.report_id, profile.id, `Collection route started by driver (${assignment.assignment_code})`]
          );
        }

        return updateResult.rows[0];
      }, envOverrides);

      return jsonResponse({ status: 'success', data: started }, 200, corsHeaders);
    }

    // ROUTE: PATCH /assignments/:id/complete
    if (req.method === 'PATCH' && id && action === 'complete') {
      if (!isValidUUID(id)) return errorResponse('Invalid assignment ID format. Expected a valid UUID.', 400, corsHeaders);

      let body: any = {};
      try {
        body = await req.json();
      } catch {
        return errorResponse('Invalid JSON body.', 400, corsHeaders);
      }

      const { after_photo_url, before_photo_url, weight_collected_kg, driver_notes } = body || {};

      if (typeof after_photo_url !== 'string' || after_photo_url.trim().length === 0) {
        return errorResponse('after_photo_url is required as proof of collection.', 400, corsHeaders);
      }

      const trimmedAfterPhoto = after_photo_url.trim();
      const trimmedBeforePhoto = typeof before_photo_url === 'string' && before_photo_url.trim().length > 0
        ? before_photo_url.trim()
        : null;

      let parsedWeight: number | null = null;
      if (weight_collected_kg !== undefined && weight_collected_kg !== null) {
        const num = Number(weight_collected_kg);
        if (typeof weight_collected_kg === 'boolean' || Number.isNaN(num) || num < 0 || num > 999999.99) {
          return errorResponse('weight_collected_kg must be a non-negative number up to 999999.99.', 400, corsHeaders);
        }
        parsedWeight = num;
      }

      const trimmedDriverNotes = typeof driver_notes === 'string' && driver_notes.trim().length > 0
        ? driver_notes.trim()
        : null;

      const completed = await withTransaction(async (client) => {
        const asnResult = await client.query(
          'SELECT id, assignment_code, report_id, bin_id, vehicle_id, driver_id, status FROM collection_assignments WHERE id = $1 FOR UPDATE',
          [id]
        );
        if (asnResult.rows.length === 0) {
          const err: any = new Error('Collection assignment not found');
          err.statusCode = 404;
          throw err;
        }

        const assignment = asnResult.rows[0];

        const isAssignedDriver = profile.id === assignment.driver_id;
        const isStaff = profile.role === 'supervisor' || profile.role === 'admin';
        if (!isAssignedDriver && !isStaff) {
          const err: any = new Error('Forbidden. You are not authorized to complete this assignment.');
          err.statusCode = 403;
          throw err;
        }

        if (assignment.status !== 'in_progress') {
          const err: any = new Error(`Cannot complete assignment with status '${assignment.status}'. Assignments must be in 'in_progress' status to complete.`);
          err.statusCode = 409;
          throw err;
        }

        const updateResult = await client.query(
          `UPDATE collection_assignments
           SET status = 'completed', completed_at = NOW(), updated_at = NOW()
           WHERE id = $1 AND status = 'in_progress'
           RETURNING *`,
          [assignment.id]
        );
        if (updateResult.rows.length === 0) {
          const conflictErr: any = new Error('Concurrent modification of assignment status detected.');
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

        const recordSql = `
          INSERT INTO collection_records (
            assignment_id,
            weight_collected_kg,
            before_photo_url,
            after_photo_url,
            driver_notes,
            verification_status,
            collected_at
          )
          VALUES ($1, $2, $3, $4, $5, 'pending', NOW())
          RETURNING *
        `;
        const recordResult = await client.query(recordSql, [
          assignment.id,
          parsedWeight,
          trimmedBeforePhoto,
          trimmedAfterPhoto,
          trimmedDriverNotes,
        ]);

        return {
          assignment: updateResult.rows[0],
          collection_record: recordResult.rows[0],
        };
      }, envOverrides);

      return jsonResponse({ status: 'success', data: completed }, 200, corsHeaders);
    }

    // ROUTE: GET /assignments/:id (Single assignment details)
    if (req.method === 'GET' && id && !action) {
      if (!isValidUUID(id)) return errorResponse('Invalid assignment ID format. Expected a valid UUID.', 400, corsHeaders);

      const sql = `
        SELECT
          a.id,
          a.assignment_code,
          a.report_id,
          r.report_number,
          r.status AS report_status,
          r.address_description AS report_address,
          a.bin_id,
          b.bin_code,
          b.address_description AS bin_address,
          a.vehicle_id,
          v.vehicle_number,
          v.vehicle_type,
          a.driver_id,
          p_drv.full_name AS driver_name,
          p_drv.phone_number AS driver_phone,
          a.assigned_by,
          p_asg.full_name AS assigned_by_name,
          a.scheduled_date,
          a.status,
          a.notes,
          a.started_at,
          a.completed_at,
          a.created_at,
          a.updated_at
        FROM collection_assignments a
        LEFT JOIN waste_reports r ON a.report_id = r.id AND r.deleted_at IS NULL
        LEFT JOIN bins b ON a.bin_id = b.id
        LEFT JOIN collection_vehicles v ON a.vehicle_id = v.id
        LEFT JOIN profiles p_drv ON a.driver_id = p_drv.id
        LEFT JOIN profiles p_asg ON a.assigned_by = p_asg.id
        WHERE a.id = $1
      `;
      const result = await db.query(sql, [id]);
      if (result.rows.length === 0) {
        return errorResponse('Collection assignment not found', 404, corsHeaders);
      }

      return jsonResponse({ status: 'success', data: result.rows[0] }, 200, corsHeaders);
    }

    return errorResponse('Not Found', 404, corsHeaders);
  } catch (err: any) {
    const statusCode = typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;
    console.error('Unhandled Supabase Edge Function error [assignments]:', err?.message || 'Internal Server Error');
    return errorResponse(statusCode === 500 ? 'Internal Server Error' : err.message, statusCode, corsHeaders);
  }
}

if (typeof Deno !== 'undefined' && typeof (Deno as any).serve === 'function') {
  (Deno as any).serve(() => new Response('Retired. Use the Express API.', {status:410}));
}
