declare const Deno: any;
import { isValidUUID, handleCorsPreflight, buildCorsHeaders, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { authenticateRequest, verifyClerkToken } from '../_shared/auth.ts';

export function getAdminEmails(): string[] {
  return ['sngangur123@gmail.com', 'srujanhariwal464@gmail.com'];
}
export const ADMIN_EMAILS = getAdminEmails();
import { getDbClient, withTransaction, type DbClient } from '../_shared/db.ts';
import { isActorAuthorizedForWard } from '../_shared/wardAuth.ts';

export const ALLOWED_PRIORITIES = new Set(['low', 'medium', 'high', 'urgent']);
export const ALLOWED_STATUSES = new Set(['submitted', 'verified', 'assigned', 'in_progress', 'resolved', 'rejected']);

export const ALLOWED_STATUS_TRANSITIONS: Record<string, Set<string>> = {
  submitted: new Set(['verified', 'rejected']),
  verified: new Set(['assigned', 'rejected']),
  assigned: new Set(['in_progress']),
  in_progress: new Set(['resolved']),
  resolved: new Set([]),
  rejected: new Set([]),
};

export function generateReportNumber(): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  const dateStr = `${year}${month}${day}`;
  const randomSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `REP-${dateStr}-${randomSuffix}`;
}

export function parseReportsPath(url: URL): { id: string | null; action: string | null } {
  const segments = url.pathname.split('/').filter(Boolean);
  const funcIndex = segments.indexOf('reports');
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
    const { id, action } = parseReportsPath(url);
    const db = dbClientOverride || (await getDbClient(envOverrides));

    // ROUTE: GET /reports/me (Current authenticated profile)
    if (req.method === 'GET' && id === 'me' && !action) {
      const { profile, error: authError } = await authenticateRequest(req, envOverrides, dbClientOverride);
      if (authError || !profile) {
        const errStatus = authError ? authError.status : 401;
        const errBody = authError ? await authError.json() : { message: 'Authentication required.' };
        return jsonResponse(errBody, errStatus, corsHeaders);
      }
      return jsonResponse({ status: 'success', data: profile }, 200, corsHeaders);
    }

    // ROUTE: POST /reports/sync-profile (Idempotent safe user profile sync)
    if (req.method === 'POST' && id === 'sync-profile' && !action) {
      const authHeader = req.headers.get('authorization');
      if (!authHeader) {
        return errorResponse('Authentication required.', 401, corsHeaders);
      }

      const trimmed = authHeader.trim();
      const token = trimmed.toLowerCase().startsWith('bearer ') ? trimmed.slice(7).trim() : trimmed;
      if (!token) {
        return errorResponse('Empty Bearer token.', 401, corsHeaders);
      }

      let clerkUserId = null;
      let verifiedEmail = null;
      if (isValidUUID(token)) {
        const nodeEnv = envOverrides?.NODE_ENV || (typeof process !== 'undefined' ? process.env.NODE_ENV : undefined);
        if (nodeEnv === 'production') {
          return errorResponse('Mock authentication is strictly disabled in production.', 401, corsHeaders);
        }
        clerkUserId = 'clerk_' + token;
      } else {
        try {
          const verified = await verifyClerkToken(token, envOverrides);
          clerkUserId = verified?.sub || null;
          if (typeof verified?.email === 'string') {
            verifiedEmail = verified.email.toLowerCase().trim();
          } else if (typeof verified?.primary_email_address === 'string') {
            verifiedEmail = verified.primary_email_address.toLowerCase().trim();
          }
        } catch (verifyErr: any) {
          return errorResponse('Invalid token: ' + (verifyErr?.message || 'Verification failed'), 401, corsHeaders);
        }
      }

      if (!clerkUserId) {
        return errorResponse('Invalid token: missing subject claim (sub).', 401, corsHeaders);
      }

      let body: any = {};
      try {
        body = await req.json();
      } catch {
        // empty body ok
      }

      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : (body?.full_name || 'Civic User');
      const phoneNumber = typeof body?.phoneNumber === 'string' ? body.phoneNumber.trim() : null;

      // Check if profile exists for this clerkUserId
      const existing = await db.query(
        'SELECT id, clerk_user_id, email, full_name, role, ward_id, is_active FROM profiles WHERE clerk_user_id = $1',
        [clerkUserId]
      );

      if (existing.rows.length > 0) {
        return jsonResponse({ status: 'success', data: existing.rows[0] }, 200, corsHeaders);
      }

      // Security hardening: Privileged roles cannot be self-assigned via unverified body payload.
      // Admin role requires explicit verification from cryptographic token claims or webhook.
      const isAdmin = Boolean(verifiedEmail && ADMIN_EMAILS.includes(verifiedEmail));
      const role = isAdmin ? 'admin' : 'citizen';

      const insertSql = `
        INSERT INTO profiles (
          clerk_user_id,
          email,
          full_name,
          phone_number,
          role,
          is_active
        )
        VALUES ($1, $2, $3, $4, $5, TRUE)
        ON CONFLICT (clerk_user_id) DO UPDATE
        SET
          email = EXCLUDED.email,
          full_name = EXCLUDED.full_name,
          updated_at = NOW()
        RETURNING id, clerk_user_id, email, full_name, role, ward_id, is_active
      `;

      const inserted = await db.query(insertSql, [
        clerkUserId,
        email || ('user_' + clerkUserId + '@publicwaste.local'),
        fullName,
        phoneNumber,
        role,
      ]);

      return jsonResponse({ status: 'success', data: inserted.rows[0] }, 200, corsHeaders);
    }

    // ROUTE: POST /reports (Create report)
    if (req.method === 'POST' && !id) {
      let body: any = {};
      try {
        body = await req.json();
      } catch {
        return errorResponse('Invalid JSON body.', 400, corsHeaders);
      }

      // Check auth if present, or fallback in dev/test
      let reporterId: string | null = null;
      const { profile } = await authenticateRequest(req, envOverrides, dbClientOverride);
      if (profile) {
        reporterId = profile.id;
      } else {
        const nodeEnv = envOverrides?.NODE_ENV || (typeof process !== 'undefined' ? process.env.NODE_ENV : undefined);
        if (nodeEnv === 'production') {
          return errorResponse('Authentication required. Reporter identity must be established via verified authentication.', 401, corsHeaders);
        }
        reporterId = body?.reporter_id;
      }

      if (!reporterId || !isValidUUID(reporterId)) {
        return errorResponse('Valid reporter_id is required. Expected a valid UUID.', 400, corsHeaders);
      }

      const {
        ward_id,
        category_id,
        bin_id,
        latitude,
        longitude,
        address_description,
        description,
        photo_url,
        priority = 'medium',
      } = body;

      if (!ward_id || !isValidUUID(ward_id)) {
        return errorResponse('ward_id is required and must be a valid UUID.', 400, corsHeaders);
      }

      const lat = typeof latitude === 'number' ? latitude : parseFloat(latitude);
      if (Number.isNaN(lat) || lat < -90.0 || lat > 90.0) {
        return errorResponse('latitude is required and must be a numeric value between -90.0 and 90.0.', 400, corsHeaders);
      }

      const lon = typeof longitude === 'number' ? longitude : parseFloat(longitude);
      if (Number.isNaN(lon) || lon < -180.0 || lon > 180.0) {
        return errorResponse('longitude is required and must be a numeric value between -180.0 and 180.0.', 400, corsHeaders);
      }

      if (typeof address_description !== 'string' || address_description.trim().length === 0) {
        return errorResponse('address_description is required and must be a non-empty string.', 400, corsHeaders);
      }

      if (typeof description !== 'string' || description.trim().length === 0) {
        return errorResponse('description is required and must be a non-empty string.', 400, corsHeaders);
      }

      if (category_id !== undefined && category_id !== null && !isValidUUID(category_id)) {
        return errorResponse('category_id must be a valid UUID.', 400, corsHeaders);
      }

      if (bin_id !== undefined && bin_id !== null && !isValidUUID(bin_id)) {
        return errorResponse('bin_id must be a valid UUID.', 400, corsHeaders);
      }

      const normalizedPriority = typeof priority === 'string' ? priority.trim().toLowerCase() : '';
      if (!ALLOWED_PRIORITIES.has(normalizedPriority)) {
        return errorResponse('priority must be one of: low, medium, high, urgent.', 400, corsHeaders);
      }

      const photoUrl = typeof photo_url === 'string' && photo_url.trim().length > 0 ? photo_url.trim() : null;
      const reportNumber = generateReportNumber();

      const created = await withTransaction(async (client) => {
        const insertSql = `
          INSERT INTO waste_reports (
            report_number,
            reporter_id,
            ward_id,
            bin_id,
            category_id,
            latitude,
            longitude,
            address_description,
            description,
            photo_url,
            status,
            priority
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          RETURNING *
        `;
        const insertResult = await client.query(insertSql, [
          reportNumber,
          reporterId,
          ward_id,
          bin_id || null,
          category_id || null,
          lat,
          lon,
          address_description.trim(),
          description.trim(),
          photoUrl,
          'submitted',
          normalizedPriority,
        ]);
        const reportRow = insertResult.rows[0];

        await client.query(
          `INSERT INTO report_status_history (report_id, previous_status, new_status, changed_by, reason)
           VALUES ($1, NULL, 'submitted', $2, 'Initial report submission')`,
          [reportRow.id, reporterId]
        );

        return reportRow;
      }, envOverrides);

      return jsonResponse({ status: 'success', data: created }, 201, corsHeaders);
    }

    // ROUTE: GET /reports (List reports)
    if (req.method === 'GET' && !id && !action) {
      const rawPage = url.searchParams.get('page') || '1';
      const rawLimit = url.searchParams.get('limit') || '20';
      const ward_id = url.searchParams.get('ward_id');
      const category_id = url.searchParams.get('category_id');
      const reporter_id = url.searchParams.get('reporter_id');
      const status = url.searchParams.get('status');
      const priority = url.searchParams.get('priority');

      const page = parseInt(rawPage, 10);
      const limit = parseInt(rawLimit, 10);

      if (Number.isNaN(page) || page < 1) return errorResponse('page must be >= 1', 400, corsHeaders);
      if (Number.isNaN(limit) || limit < 1 || limit > 100) return errorResponse('limit must be between 1 and 100', 400, corsHeaders);

      const conditions = ['r.deleted_at IS NULL'];
      const params: any[] = [];
      let paramIdx = 1;

      if (ward_id) {
        if (!isValidUUID(ward_id)) return errorResponse('Invalid ward_id filter.', 400, corsHeaders);
        conditions.push(`r.ward_id = $${paramIdx++}`);
        params.push(ward_id);
      }

      if (category_id) {
        if (!isValidUUID(category_id)) return errorResponse('Invalid category_id filter.', 400, corsHeaders);
        conditions.push(`r.category_id = $${paramIdx++}`);
        params.push(category_id);
      }

      if (status) {
        const normalized = status.trim().toLowerCase();
        if (!ALLOWED_STATUSES.has(normalized)) return errorResponse('Invalid status filter.', 400, corsHeaders);
        conditions.push(`r.status = $${paramIdx++}`);
        params.push(normalized);
      }

      if (priority) {
        const normalized = priority.trim().toLowerCase();
        if (!ALLOWED_PRIORITIES.has(normalized)) return errorResponse('Invalid priority filter.', 400, corsHeaders);
        conditions.push(`r.priority = $${paramIdx++}`);
        params.push(normalized);
      }

      const whereClause = `WHERE ${conditions.join(' AND ')}`;
      const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM waste_reports r ${whereClause}`, params);
      const total = Number(countResult.rows[0]?.total ?? 0);

      const offset = (page - 1) * limit;
      const dataParams = [...params, limit, offset];
      const dataSql = `
        SELECT
          r.id,
          r.report_number,
          r.reporter_id,
          r.ward_id,
          w.name AS ward_name,
          w.ward_number,
          r.bin_id,
          b.bin_code,
          r.category_id,
          c.name AS category_name,
          c.color_code AS category_color,
          r.latitude,
          r.longitude,
          r.address_description,
          r.description,
          r.photo_url,
          r.status,
          r.priority,
          r.resolved_at,
          r.created_at,
          r.updated_at
        FROM waste_reports r
        LEFT JOIN wards w ON r.ward_id = w.id
        LEFT JOIN bins b ON r.bin_id = b.id
        LEFT JOIN waste_categories c ON r.category_id = c.id
        ${whereClause}
        ORDER BY r.created_at DESC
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

    // ROUTE: GET /reports/:id (Single report details)
    if (req.method === 'GET' && id && !action) {
      if (!isValidUUID(id)) return errorResponse('Invalid report ID format. Expected a valid UUID.', 400, corsHeaders);

      const sql = `
        SELECT
          r.id,
          r.report_number,
          r.reporter_id,
          r.ward_id,
          w.name AS ward_name,
          w.ward_number,
          r.bin_id,
          b.bin_code,
          r.category_id,
          c.name AS category_name,
          c.color_code AS category_color,
          r.latitude,
          r.longitude,
          r.address_description,
          r.description,
          r.photo_url,
          r.status,
          r.priority,
          r.resolved_at,
          r.created_at,
          r.updated_at
        FROM waste_reports r
        LEFT JOIN wards w ON r.ward_id = w.id
        LEFT JOIN bins b ON r.bin_id = b.id
        LEFT JOIN waste_categories c ON r.category_id = c.id
        WHERE r.id = $1 AND r.deleted_at IS NULL
      `;
      const result = await db.query(sql, [id]);
      if (result.rows.length === 0) {
        return errorResponse('Waste report not found', 404, corsHeaders);
      }
      return jsonResponse({ status: 'success', data: result.rows[0] }, 200, corsHeaders);
    }

    // ROUTE: PATCH /reports/:id/status
    if (req.method === 'PATCH' && id && action === 'status') {
      if (!isValidUUID(id)) return errorResponse('Invalid report ID format. Expected a valid UUID.', 400, corsHeaders);

      const { profile, error: authError } = await authenticateRequest(req, envOverrides, dbClientOverride);
      if (authError || !profile) {
        const errStatus = authError ? authError.status : 401;
        const errBody = authError ? await authError.json() : { message: 'Authentication required.' };
        return jsonResponse(errBody, errStatus, corsHeaders);
      }

      if (!['supervisor', 'admin'].includes(profile.role)) {
        return errorResponse('Forbidden. Only authorized supervisors and admins can update report status.', 403, corsHeaders);
      }

      let body: any = {};
      try {
        body = await req.json();
      } catch {
        return errorResponse('Invalid JSON body.', 400, corsHeaders);
      }

      const { status: requestedStatus, reason } = body || {};
      if (typeof requestedStatus !== 'string') {
        return errorResponse(`Invalid or missing status. Allowed values: ${[...ALLOWED_STATUSES].join(', ')}.`, 400, corsHeaders);
      }

      const newStatus = requestedStatus.trim().toLowerCase();
      if (!ALLOWED_STATUSES.has(newStatus)) {
        return errorResponse(`Invalid status. Allowed values: ${[...ALLOWED_STATUSES].join(', ')}.`, 400, corsHeaders);
      }

      if (newStatus === 'rejected') {
        if (typeof reason !== 'string' || reason.trim().length === 0) {
          return errorResponse('Rejection reason is required when setting status to rejected.', 400, corsHeaders);
        }
      }

      const updated = await withTransaction(async (client) => {
        const currentResult = await client.query(
          'SELECT id, status, ward_id FROM waste_reports WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
          [id]
        );
        if (currentResult.rows.length === 0) {
          const err: any = new Error('Waste report not found');
          err.statusCode = 404;
          throw err;
        }

        const currentReport = currentResult.rows[0];
        const currentStatus = currentReport.status;

        if (currentReport.ward_id) {
          const isAuthorized = await isActorAuthorizedForWard(client, profile, currentReport.ward_id);
          if (!isAuthorized) {
            const err: any = new Error('Forbidden. You do not have permission to manage reports in this ward.');
            err.statusCode = 403;
            throw err;
          }
        }

        // Verify transition matrix
        const allowedTransitions = ALLOWED_STATUS_TRANSITIONS[currentStatus] || new Set();
        if (!allowedTransitions.has(newStatus)) {
          const err: any = new Error(`Cannot transition report status from '${currentStatus}' to '${newStatus}'.`);
          err.statusCode = 422;
          throw err;
        }

        const updateSql = `
          UPDATE waste_reports
          SET status = $1, updated_at = NOW(),
              resolved_at = CASE WHEN $1 = 'resolved' THEN NOW() ELSE resolved_at END
          WHERE id = $2 AND status = $3 AND deleted_at IS NULL
          RETURNING *
        `;
        const updateResult = await client.query(updateSql, [newStatus, id, currentStatus]);
        if (updateResult.rows.length === 0) {
          const conflictErr: any = new Error('Concurrent modification of report status detected.');
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

        await client.query(
          `INSERT INTO report_status_history (report_id, previous_status, new_status, changed_by, reason)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, currentStatus, newStatus, profile.id, reason?.trim() || null]
        );

        return updateResult.rows[0];
      }, envOverrides);

      return jsonResponse({ status: 'success', data: updated }, 200, corsHeaders);
    }

    return errorResponse('Not Found', 404, corsHeaders);
  } catch (err: any) {
    const statusCode = typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;
    console.error('Unhandled Supabase Edge Function error [reports]:', err?.message || 'Internal Server Error');
    return errorResponse(statusCode === 500 ? 'Internal Server Error' : err.message, statusCode, corsHeaders);
  }
}

if (typeof Deno !== 'undefined' && typeof (Deno as any).serve === 'function') {
  (Deno as any).serve((req: Request) => handleRequest(req));
}

