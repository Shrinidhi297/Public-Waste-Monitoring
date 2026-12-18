import { isValidUUID, handleCorsPreflight, buildCorsHeaders, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { authenticateRequest } from '../_shared/auth.ts';
import { getDbClient, withTransaction, type DbClient } from '../_shared/db.ts';
import { resolveCollectionWard, isActorAuthorizedForWard, getSupervisorWardIds } from '../_shared/wardAuth.ts';

export function parseVerificationPath(url: URL): { recordId: string | null; action: string | null } {
  const segments = url.pathname.split('/').filter(Boolean);
  // URL could be:
  // /verification/pending
  // /verification/:recordId/approve
  // /verification/:recordId/reject
  const funcIndex = segments.indexOf('verification');
  const subSegments = funcIndex >= 0 ? segments.slice(funcIndex + 1) : segments;

  if (subSegments.length === 0) {
    return { recordId: null, action: null };
  }

  if (subSegments[0] === 'pending') {
    return { recordId: null, action: 'pending' };
  }

  return { recordId: subSegments[0], action: subSegments[1] || null };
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
    const { recordId, action } = parseVerificationPath(url);

    // 1. Authenticate request
    const { profile, error: authError } = await authenticateRequest(req, envOverrides, dbClientOverride);
    if (authError || !profile) {
      const errStatus = authError ? authError.status : 401;
      const errBody = authError ? await authError.json() : { message: 'Authentication required.' };
      return jsonResponse(errBody, errStatus, corsHeaders);
    }

    // Role check: supervisor or admin only
    if (!['supervisor', 'admin'].includes(profile.role)) {
      return errorResponse('Forbidden. Only authorized supervisors and admins can verify collection records.', 403, corsHeaders);
    }

    const db = dbClientOverride || (await getDbClient(envOverrides));

    // ROUTE: GET /verification/pending
    if (req.method === 'GET' && action === 'pending') {
      let wardFilterClause = '';
      const params: any[] = [];

      if (profile.role === 'supervisor') {
        const wardIds = await getSupervisorWardIds(db, profile.id);
        if (wardIds.length === 0) {
          return jsonResponse({ status: 'success', data: [] }, 200, corsHeaders);
        }
        params.push(wardIds);
        wardFilterClause = 'AND COALESCE(r.ward_id, b.ward_id) = ANY($1)';
      }

      const sql = `
        SELECT
          cr.id AS record_id,
          cr.assignment_id,
          cr.weight_collected_kg,
          cr.before_photo_url,
          cr.after_photo_url,
          cr.driver_notes,
          cr.collected_at,
          cr.verification_status,
          a.assignment_code,
          a.driver_id,
          p_drv.full_name AS driver_name,
          a.vehicle_id,
          v.vehicle_number,
          a.report_id,
          r.report_number,
          a.bin_id,
          b.bin_code,
          COALESCE(r.ward_id, b.ward_id) AS ward_id,
          w.ward_number,
          w.name AS ward_name
        FROM collection_records cr
        JOIN collection_assignments a ON cr.assignment_id = a.id
        LEFT JOIN collection_vehicles v ON a.vehicle_id = v.id
        LEFT JOIN profiles p_drv ON a.driver_id = p_drv.id
        LEFT JOIN waste_reports r ON a.report_id = r.id AND r.deleted_at IS NULL
        LEFT JOIN bins b ON a.bin_id = b.id
        LEFT JOIN wards w ON w.id = COALESCE(r.ward_id, b.ward_id)
        WHERE cr.verification_status = 'pending'
          ${wardFilterClause}
        ORDER BY cr.collected_at ASC
      `;

      const result = await db.query(sql, params);
      return jsonResponse({ status: 'success', data: result.rows }, 200, corsHeaders);
    }

    // ROUTE: PATCH /verification/:recordId/approve
    if (req.method === 'PATCH' && recordId && action === 'approve') {
      if (!isValidUUID(recordId)) return errorResponse('Invalid record ID format. Expected a valid UUID.', 400, corsHeaders);

      const approved = await withTransaction(async (client) => {
        // Fetch record with assignment context
        const recordSql = `
          SELECT
            cr.id,
            cr.assignment_id,
            cr.verification_status,
            a.status AS assignment_status,
            a.report_id,
            a.bin_id
          FROM collection_records cr
          JOIN collection_assignments a ON cr.assignment_id = a.id
          WHERE cr.id = $1
          FOR UPDATE
        `;
        const recordResult = await client.query(recordSql, [recordId]);
        if (recordResult.rows.length === 0) {
          const err: any = new Error('Collection record not found');
          err.statusCode = 404;
          throw err;
        }

        const record = recordResult.rows[0];

        // Ward authorization check
        const { wardId } = await resolveCollectionWard(client, {
          id: record.assignment_id,
          report_id: record.report_id,
          bin_id: record.bin_id,
        });

        const isAuthorized = await isActorAuthorizedForWard(client, profile, wardId);
        if (!isAuthorized) {
          const err: any = new Error('Forbidden. You are not authorized to verify collection records for this ward.');
          err.statusCode = 403;
          throw err;
        }

        if (record.verification_status !== 'pending') {
          const err: any = new Error(`Cannot approve collection record with status '${record.verification_status}'. Only pending records can be approved.`);
          err.statusCode = 409;
          throw err;
        }

        if (record.assignment_status !== 'completed') {
          const err: any = new Error(`Associated assignment is not in completed state (current status: ${record.assignment_status}).`);
          err.statusCode = 409;
          throw err;
        }

        // Validate attached report
        if (record.report_id) {
          const reportResult = await client.query(
            'SELECT id, status, deleted_at FROM waste_reports WHERE id = $1 FOR UPDATE',
            [record.report_id]
          );
          if (reportResult.rows.length === 0 || reportResult.rows[0].deleted_at !== null) {
            const err: any = new Error('Associated waste report not found');
            err.statusCode = 404;
            throw err;
          }
          const report = reportResult.rows[0];
          if (report.status !== 'in_progress') {
            const err: any = new Error(`Cannot resolve report with status '${report.status}'. Associated report must be in 'in_progress' status.`);
            err.statusCode = 409;
            throw err;
          }
        }

        // Update record
        const updateRecordSql = `
          UPDATE collection_records
          SET verification_status = 'approved', verified_at = NOW(), verified_by = $2
          WHERE id = $1 AND verification_status = 'pending'
          RETURNING *
        `;
        const updatedRecordResult = await client.query(updateRecordSql, [recordId, profile.id]);
        if (updatedRecordResult.rows.length === 0) {
          const conflictErr: any = new Error('Concurrent modification of collection record verification status detected.');
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

        // Resolve report and record history
        if (record.report_id) {
          await client.query(
            "UPDATE waste_reports SET status = 'resolved', updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL",
            [record.report_id]
          );
          await client.query(
            `INSERT INTO report_status_history (report_id, previous_status, new_status, changed_by, reason)
             VALUES ($1, 'in_progress', 'resolved', $2, 'Collection verified and approved by supervisor')`,
            [record.report_id, profile.id]
          );
        }

        return updatedRecordResult.rows[0];
      }, envOverrides);

      return jsonResponse({ status: 'success', data: approved }, 200, corsHeaders);
    }

    // ROUTE: PATCH /verification/:recordId/reject
    if (req.method === 'PATCH' && recordId && action === 'reject') {
      if (!isValidUUID(recordId)) return errorResponse('Invalid record ID format. Expected a valid UUID.', 400, corsHeaders);

      let body: any = {};
      try {
        body = await req.json();
      } catch {
        return errorResponse('Invalid JSON body.', 400, corsHeaders);
      }

      const { rejection_reason } = body || {};
      if (typeof rejection_reason !== 'string' || rejection_reason.trim().length === 0) {
        return errorResponse('A non-empty rejection reason is required.', 400, corsHeaders);
      }

      const rejected = await withTransaction(async (client) => {
        const recordSql = `
          SELECT
            cr.id,
            cr.assignment_id,
            cr.verification_status,
            a.status AS assignment_status,
            a.report_id,
            a.bin_id
          FROM collection_records cr
          JOIN collection_assignments a ON cr.assignment_id = a.id
          WHERE cr.id = $1
          FOR UPDATE
        `;
        const recordResult = await client.query(recordSql, [recordId]);
        if (recordResult.rows.length === 0) {
          const err: any = new Error('Collection record not found');
          err.statusCode = 404;
          throw err;
        }

        const record = recordResult.rows[0];

        // Ward authorization check
        const { wardId } = await resolveCollectionWard(client, {
          id: record.assignment_id,
          report_id: record.report_id,
          bin_id: record.bin_id,
        });

        const isAuthorized = await isActorAuthorizedForWard(client, profile, wardId);
        if (!isAuthorized) {
          const err: any = new Error('Forbidden. You are not authorized to verify collection records for this ward.');
          err.statusCode = 403;
          throw err;
        }

        if (record.verification_status !== 'pending') {
          const err: any = new Error(`Cannot reject collection record with status '${record.verification_status}'. Only pending records can be rejected.`);
          err.statusCode = 409;
          throw err;
        }

        if (record.assignment_status !== 'completed') {
          const err: any = new Error(`Associated assignment is not in completed state (current status: ${record.assignment_status}).`);
          err.statusCode = 409;
          throw err;
        }

        const updateRecordSql = `
          UPDATE collection_records
          SET verification_status = 'rejected', supervisor_notes = $2, verified_at = NOW(), verified_by = $3
          WHERE id = $1 AND verification_status = 'pending'
          RETURNING *
        `;
        const updatedRecordResult = await client.query(updateRecordSql, [
          recordId,
          rejection_reason.trim(),
          profile.id,
        ]);
        if (updatedRecordResult.rows.length === 0) {
          const conflictErr: any = new Error('Concurrent modification of collection record verification status detected.');
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

        return updatedRecordResult.rows[0];
      }, envOverrides);

      return jsonResponse({ status: 'success', data: rejected }, 200, corsHeaders);
    }

    return errorResponse('Not Found', 404, corsHeaders);
  } catch (err: any) {
    const statusCode = typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;
    console.error('Unhandled Supabase Edge Function error [verification]:', err?.message || 'Internal Server Error');
    return errorResponse(statusCode === 500 ? 'Internal Server Error' : err.message, statusCode, corsHeaders);
  }
}

if (typeof Deno !== 'undefined' && typeof (Deno as any).serve === 'function') {
  (Deno as any).serve(() => new Response('Retired. Use the Express API.', {status:410}));
}
