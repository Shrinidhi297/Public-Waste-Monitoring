// Supabase Edge Function: admin
// Administrator management APIs: supervisor-to-ward assignments and audit tracking

import { isValidUUID, handleCorsPreflight, buildCorsHeaders, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { authenticateRequest } from '../_shared/auth.ts';
import { getDbClient, withTransaction, type DbClient } from '../_shared/db.ts';

export function parseAdminPath(url: URL): {
  resource: string | null;
  supervisorId: string | null;
  subResource: string | null;
  wardId: string | null;
} {
  const segments = url.pathname.split('/').filter(Boolean);
  const funcIndex = segments.indexOf('admin');
  const subSegments = funcIndex >= 0 ? segments.slice(funcIndex + 1) : segments;

  // Expected patterns:
  // /supervisors/:supervisorId/wards
  // /supervisors/:supervisorId/wards/:wardId
  if (subSegments.length < 3) {
    return {
      resource: subSegments[0] || null,
      supervisorId: subSegments[1] || null,
      subResource: subSegments[2] || null,
      wardId: null,
    };
  }

  return {
    resource: subSegments[0],
    supervisorId: subSegments[1],
    subResource: subSegments[2],
    wardId: subSegments[3] || null,
  };
}

async function verifyAdminProfile(client: DbClient, profileId: string) {
  const result = await client.query(
    'SELECT id, role, is_active FROM profiles WHERE id = $1',
    [profileId]
  );
  if (result.rows.length === 0 || !result.rows[0].is_active || result.rows[0].role !== 'admin') {
    const err: any = new Error('Forbidden. Only active administrators can manage supervisor ward assignments.');
    err.statusCode = 403;
    throw err;
  }
  return result.rows[0];
}

async function verifyTargetSupervisor(client: DbClient, supervisorId: string) {
  if (!isValidUUID(supervisorId)) {
    const err: any = new Error('Invalid supervisor ID format. Expected a valid UUID.');
    err.statusCode = 400;
    throw err;
  }

  const result = await client.query(
    'SELECT id, role, is_active, full_name, email FROM profiles WHERE id = $1',
    [supervisorId]
  );

  if (result.rows.length === 0) {
    const err: any = new Error('Supervisor profile not found.');
    err.statusCode = 404;
    throw err;
  }

  const profile = result.rows[0];
  if (profile.role !== 'admin' && profile.role !== 'supervisor') {
    const err: any = new Error(`User profile is not a supervisor (current role: '${profile.role}').`);
    err.statusCode = 400;
    throw err;
  }

  if (!profile.is_active) {
    const err: any = new Error('Cannot manage ward assignments for an inactive supervisor.');
    err.statusCode = 400;
    throw err;
  }

  return profile;
}

async function verifyTargetWard(client: DbClient, wardId: string) {
  if (!isValidUUID(wardId)) {
    const err: any = new Error('Invalid ward ID format. Expected a valid UUID.');
    err.statusCode = 400;
    throw err;
  }

  const result = await client.query(
    'SELECT id, ward_number, name, zone_name FROM wards WHERE id = $1',
    [wardId]
  );

  if (result.rows.length === 0) {
    const err: any = new Error('Ward not found.');
    err.statusCode = 404;
    throw err;
  }

  return result.rows[0];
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
    const { resource, supervisorId, subResource, wardId: pathWardId } = parseAdminPath(url);
    const db = dbClientOverride || (await getDbClient(envOverrides));

    // ROUTE: GET /admin/workers (List real sanitation drivers and supervisors)
    if (resource === 'workers') {
      if (req.method !== 'GET') {
        return errorResponse('Method Not Allowed', 405, corsHeaders);
      }
      const { profile, error: authError } = await authenticateRequest(req, envOverrides, dbClientOverride);
      if (authError || !profile) {
        const errStatus = authError ? authError.status : 401;
        const errBody = authError ? await authError.json() : { message: 'Authentication required.' };
        return jsonResponse(errBody, errStatus, corsHeaders);
      }
      if (profile.role !== 'admin') {
        return errorResponse('Forbidden. Only administrators can view personnel.', 403, corsHeaders);
      }
      const workersResult = await db.query(
        `SELECT
           p.id,
           p.full_name,
           p.email,
           p.role,
           p.phone_number,
           p.ward_id,
           w.name AS ward_name,
           p.is_active,
           p.created_at
         FROM profiles p
         LEFT JOIN wards w ON p.ward_id = w.id
         WHERE p.role IN ('driver', 'supervisor') OR p.role = 'admin'
         ORDER BY p.full_name ASC`
      );
      return jsonResponse({ status: 'success', data: workersResult.rows }, 200, corsHeaders);
    }

    if (resource !== 'supervisors' || !supervisorId || subResource !== 'wards') {
      return errorResponse('Not Found', 404, corsHeaders);
    }

    const { profile, error: authError } = await authenticateRequest(req, envOverrides, dbClientOverride);
    if (authError || !profile) {
      const errStatus = authError ? authError.status : 401;
      const errBody = authError ? await authError.json() : { message: 'Authentication required.' };
      return jsonResponse(errBody, errStatus, corsHeaders);
    }


    // ROUTE: GET /admin/supervisors/:supervisorId/wards
    if (req.method === 'GET' && !pathWardId) {
      await verifyAdminProfile(db, profile.id);
      await verifyTargetSupervisor(db, supervisorId);

      const sql = `
        SELECT
          swa.id AS assignment_id,
          swa.supervisor_id,
          swa.ward_id,
          w.ward_number,
          w.name AS ward_name,
          w.zone_name,
          swa.assigned_by,
          p_adm.full_name AS assigned_by_name,
          swa.created_at
        FROM supervisor_ward_assignments swa
        JOIN wards w ON swa.ward_id = w.id
        LEFT JOIN profiles p_adm ON swa.assigned_by = p_adm.id
        WHERE swa.supervisor_id = $1
        ORDER BY w.ward_number ASC
      `;
      const result = await db.query(sql, [supervisorId]);

      return jsonResponse({ status: 'success', data: result.rows }, 200, corsHeaders);
    }

    // ROUTE: POST /admin/supervisors/:supervisorId/wards (or /:wardId)
    if (req.method === 'POST') {
      let body: any = {};
      try {
        body = await req.json();
      } catch {
        body = {};
      }

      const targetWardId = pathWardId || body?.ward_id || body?.wardId;
      if (!targetWardId || !isValidUUID(targetWardId)) {
        return errorResponse('ward_id is required and must be a valid UUID.', 400, corsHeaders);
      }

      const reason = typeof body?.reason === 'string' ? body.reason.trim() : null;

      const assignment = await withTransaction(async (client) => {
        const adminActor = await verifyAdminProfile(client, profile.id);
        const supervisor = await verifyTargetSupervisor(client, supervisorId);
        const ward = await verifyTargetWard(client, targetWardId);

        // Check for existing assignment
        const existing = await client.query(
          'SELECT id FROM supervisor_ward_assignments WHERE supervisor_id = $1 AND ward_id = $2',
          [supervisorId, targetWardId]
        );
        if (existing.rows.length > 0) {
          const conflictErr: any = new Error(
            `Supervisor '${supervisor.full_name}' is already assigned to Ward ${ward.ward_number} ('${ward.name}').`
          );
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

        const insertSql = `
          INSERT INTO supervisor_ward_assignments (supervisor_id, ward_id, assigned_by)
          VALUES ($1, $2, $3)
          RETURNING id, supervisor_id, ward_id, assigned_by, created_at
        `;
        const insertResult = await client.query(insertSql, [supervisorId, targetWardId, adminActor.id]);

        await client.query(
          `INSERT INTO supervisor_ward_assignment_history (supervisor_id, ward_id, action, performed_by, reason)
           VALUES ($1, $2, 'assigned', $3, $4)`,
          [supervisorId, targetWardId, adminActor.id, reason]
        );

        return {
          ...insertResult.rows[0],
          ward_number: ward.ward_number,
          ward_name: ward.name,
          zone_name: ward.zone_name,
        };
      }, envOverrides);

      return jsonResponse({ status: 'success', data: assignment }, 201, corsHeaders);
    }

    // ROUTE: DELETE /admin/supervisors/:supervisorId/wards/:wardId
    if (req.method === 'DELETE') {
      let body: any = {};
      try {
        body = await req.json();
      } catch {
        body = {};
      }

      const targetWardId = pathWardId || body?.ward_id || body?.wardId;
      if (!targetWardId || !isValidUUID(targetWardId)) {
        return errorResponse('ward_id is required and must be a valid UUID.', 400, corsHeaders);
      }

      const reason = typeof body?.reason === 'string' ? body.reason.trim() : null;

      const removed = await withTransaction(async (client) => {
        const adminActor = await verifyAdminProfile(client, profile.id);
        await verifyTargetSupervisor(client, supervisorId);
        await verifyTargetWard(client, targetWardId);

        const deleteResult = await client.query(
          'DELETE FROM supervisor_ward_assignments WHERE supervisor_id = $1 AND ward_id = $2 RETURNING id',
          [supervisorId, targetWardId]
        );

        if (deleteResult.rows.length === 0) {
          const notFoundErr: any = new Error('Ward assignment not found for this supervisor.');
          notFoundErr.statusCode = 404;
          throw notFoundErr;
        }

        await client.query(
          `INSERT INTO supervisor_ward_assignment_history (supervisor_id, ward_id, action, performed_by, reason)
           VALUES ($1, $2, 'removed', $3, $4)`,
          [supervisorId, targetWardId, adminActor.id, reason]
        );

        return { removed: true, supervisor_id: supervisorId, ward_id: targetWardId };
      }, envOverrides);

      return jsonResponse({ status: 'success', data: removed }, 200, corsHeaders);
    }

    return errorResponse('Not Found', 404, corsHeaders);
  } catch (err: any) {
    const statusCode = typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;
    console.error('Unhandled Supabase Edge Function error [admin]:', err?.message || 'Internal Server Error');
    return errorResponse(statusCode === 500 ? 'Internal Server Error' : err.message, statusCode, corsHeaders);
  }
}

if (typeof Deno !== 'undefined' && typeof (Deno as any).serve === 'function') {
  (Deno as any).serve(() => new Response('Retired. Use the Express API.', {status:410}));
}
