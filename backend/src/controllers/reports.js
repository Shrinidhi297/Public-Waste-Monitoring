import {deadline,sameRequest,checkBoundary} from '../services/workflow.js';
import { randomBytes } from 'node:crypto';
import { query, withTransaction } from '../config/database.js';
import { verifyObject } from './uploads.js';
import { getSupervisorWardIds } from '../services/wardAuthorization.js';
import { findNearbyActiveReports } from '../services/duplicateDetection.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUUID(val) {
  return typeof val === 'string' && UUID_REGEX.test(val);
}

/**
 * Generate a unique, human-readable report number (e.g. REP-20261020-A1B2C3D4).
 * Always under 50 characters to adhere to VARCHAR(50) report_number constraint.
 */
export function generateReportNumber() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  const dateStr = `${year}${month}${day}`;
  const randomSuffix = randomBytes(4).toString('hex').toUpperCase();
  return `REP-${dateStr}-${randomSuffix}`;
}

const ALLOWED_PRIORITIES = new Set(['low', 'medium', 'high', 'urgent']);
const ALLOWED_STATUSES = new Set(['submitted', 'verified', 'assigned', 'in_progress', 'resolved', 'rejected']);

// Only triage is allowed here. Dispatch and proof decisions use their transactional endpoints.
export const ALLOWED_STATUS_TRANSITIONS = {
  submitted: new Set(['verified', 'rejected']),
  verified: new Set(['rejected']),
  assigned: new Set(),
  in_progress: new Set(),
  resolved: new Set([]),
  rejected: new Set([]),
};

/**
 * Create a new waste report.
 * Atomically inserts the report and its initial status history entry.
 */
export async function createReport(req, res, next) {
  try {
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
      idempotency_key,
    } = req.body || {};

    if (typeof idempotency_key === 'string' && idempotency_key.trim().length > 0) {
      const existing = await query(
        `SELECT id, report_number, reporter_id, ward_id, bin_id, category_id,
                latitude, longitude, address_description, description, photo_url,photo_sha256,
                status, priority, sla_deadline, is_escalated, created_at, updated_at
         FROM waste_reports
         WHERE idempotency_key = $1 AND reporter_id=$2 AND deleted_at IS NULL`,
        [idempotency_key.trim(),req.user?.id]
      );
      if (existing.rows.length > 0) {await verifyRetry(existing.rows[0],req);delete existing.rows[0].photo_sha256;
        return res.status(200).json({
          status: 'success',
          data: existing.rows[0],
        });
      }
    }

    const reporterId=req.user?.id;
    if (!reporterId || !isValidUUID(reporterId)) {
      const err = new Error('Valid reporter_id is required. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 2. Validate ward_id
    if (!ward_id || !isValidUUID(ward_id)) {
      const err = new Error('ward_id is required and must be a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 3. Validate latitude
    const lat = typeof latitude === 'number' ? latitude : parseFloat(latitude);
    if (Number.isNaN(lat) || lat < -90.0 || lat > 90.0) {
      const err = new Error('latitude is required and must be a numeric value between -90.0 and 90.0.');
      err.statusCode = 400;
      return next(err);
    }

    // 4. Validate longitude
    const lon = typeof longitude === 'number' ? longitude : parseFloat(longitude);
    if (Number.isNaN(lon) || lon < -180.0 || lon > 180.0) {
      const err = new Error('longitude is required and must be a numeric value between -180.0 and 180.0.');
      err.statusCode = 400;
      return next(err);
    }

    // 5. Validate address_description
    if (typeof address_description !== 'string' || address_description.trim().length === 0) {
      const err = new Error('address_description is required and must be a non-empty string.');
      err.statusCode = 400;
      return next(err);
    }

    // 6. Validate description
    if (typeof description !== 'string' || description.trim().length === 0) {
      const err = new Error('description is required and must be a non-empty string.');
      err.statusCode = 400;
      return next(err);
    }

    // 7. Validate category_id
    if (category_id !== undefined && category_id !== null && !isValidUUID(category_id)) {
      const err = new Error('category_id must be a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 8. Validate optional bin_id
    if (bin_id !== undefined && bin_id !== null && !isValidUUID(bin_id)) {
      const err = new Error('bin_id must be a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 9. Validate priority
    const normalizedPriority = typeof priority === 'string' ? priority.trim().toLowerCase() : '';
    if (!ALLOWED_PRIORITIES.has(normalizedPriority)) {
      const err = new Error('priority must be one of: low, medium, high, urgent.');
      err.statusCode = 400;
      return next(err);
    }

    // 10. Validate photo_url
    const photoUrl = typeof photo_url === 'string' && photo_url.trim().length > 0 ? photo_url.trim() : null;

    if (!category_id || (idempotency_key && (typeof idempotency_key!=='string'||idempotency_key.length>100))) {
      return res.status(400).json({status:'error',message:'A valid category and submission key are required.'});
    }
    const digest=await verifyObject(photoUrl,reporterId);
    const reportNumber = generateReportNumber();

    const slaDeadline=deadline(normalizedPriority);
    if(process.env.ENFORCE_WARD_BOUNDARIES==='true')await checkBoundary(query,ward_id,lat,lon);

    // Insert report and initial status history in a transaction
    const createdReport = await withTransaction(async (client) => {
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
          priority,
          sla_deadline,
          idempotency_key,photo_sha256
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,$15)
        RETURNING
          id,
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
          priority,
          sla_deadline,
          is_escalated,
          reopened_count,
          idempotency_key,
          resolved_at,
          created_at,
          updated_at
      `;

      const insertParams = [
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
        slaDeadline,
        typeof idempotency_key === 'string' && idempotency_key.trim().length > 0 ? idempotency_key.trim() : null,digest,
      ];

      const result = await client.query(insertSql, insertParams);
      const report = result.rows[0];

      // Record initial status transition in audit history
      const historySql = `
        INSERT INTO report_status_history (
          report_id,
          previous_status,
          new_status,
          changed_by,
          reason
        )
        VALUES ($1, $2, $3, $4, $5)
      `;

      await client.query(historySql, [
        report.id,
        null,
        'submitted',
        reporterId,
        'Initial report submission',
      ]);

      return report;
    });

    res.locals.reportId=createdReport.id;
    res.status(201).json({
      status: 'success',
      data: createdReport,
    });
  } catch (err) {
    if(err.code==='23514')return res.status(422).json({status:'error',message:'Choose an active category and valid photo.'});
    if(err.code==='23505' && err.constraint==='report_retry_per_owner') {
      const replay=await query('SELECT * FROM waste_reports WHERE reporter_id=$1 AND idempotency_key=$2 AND deleted_at IS NULL',[req.user.id,req.body.idempotency_key.trim()]);
      if(replay.rows.length){try{await verifyRetry(replay.rows[0],req)}catch(error){return next(error)}delete replay.rows[0].photo_sha256;return res.json({status:'success',data:replay.rows[0]});}
      return res.status(409).json({message:'This submission was archived.'});
    }
    // Gracefully handle PostgreSQL foreign key violations (code 23503)
    if (err.code === '23503') {
      let message = 'Referenced entity does not exist.';
      if (err.constraint?.includes('ward')) {
        message = 'Referenced ward does not exist.';
      } else if (err.constraint?.includes('reporter')) {
        message = 'Referenced reporter profile does not exist.';
      } else if (err.constraint?.includes('category')) {
        message = 'Referenced waste category does not exist.';
      } else if (err.constraint?.includes('bin')) {
        message = 'Referenced bin does not exist.';
      }
      const clientErr = new Error(message);
      clientErr.statusCode = 400;
      return next(clientErr);
    }

    next(err);
  }
}

/**
 * List waste reports with pagination, filtering, and exclusion of soft-deleted records.
 */
export async function getReports(req, res, next) {
  try {
    const {
      page: rawPage = '1',
      limit: rawLimit = '20',
      ward_id,
      category_id,
      status,
      priority,
      reporter_id,
    } = req.query || {};

    const page = parseInt(rawPage, 10);
    const limit = parseInt(rawLimit, 10);

    if (Number.isNaN(page) || page < 1) {
      const err = new Error('page must be an integer greater than or equal to 1.');
      err.statusCode = 400;
      return next(err);
    }

    if (Number.isNaN(limit) || limit < 1 || limit > 100) {
      const err = new Error('limit must be an integer between 1 and 100.');
      err.statusCode = 400;
      return next(err);
    }

    // Exclude soft-deleted records by default
    const conditions = ['r.deleted_at IS NULL'];
    const params = [];
    let paramIdx = 1;
    if (req.user?.role==='citizen') {
      conditions.push('r.reporter_id=$'+paramIdx++);
      params.push(req.user.id);
    }

    if (ward_id) {
      if (!isValidUUID(ward_id)) {
        const err = new Error('Invalid ward_id filter. Expected a valid UUID.');
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`r.ward_id = $${paramIdx++}`);
      params.push(ward_id);
    }

    if (category_id) {
      if (!isValidUUID(category_id)) {
        const err = new Error('Invalid category_id filter. Expected a valid UUID.');
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`r.category_id = $${paramIdx++}`);
      params.push(category_id);
    }

    if (reporter_id) {
      if (!isValidUUID(reporter_id)) {
        const err = new Error('Invalid reporter_id filter. Expected a valid UUID.');
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`r.reporter_id = $${paramIdx++}`);
      params.push(reporter_id);
    }

    if (status) {
      const normalizedStatus = status.trim().toLowerCase();
      if (!ALLOWED_STATUSES.has(normalizedStatus)) {
        const err = new Error(`Invalid status filter. Allowed values: ${[...ALLOWED_STATUSES].join(', ')}.`);
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`r.status = $${paramIdx++}`);
      params.push(normalizedStatus);
    }

    if (priority) {
      const normalizedPriority = priority.trim().toLowerCase();
      if (!ALLOWED_PRIORITIES.has(normalizedPriority)) {
        const err = new Error(`Invalid priority filter. Allowed values: ${[...ALLOWED_PRIORITIES].join(', ')}.`);
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`r.priority = $${paramIdx++}`);
      params.push(normalizedPriority);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    // Total count query for pagination
    const countSql = `SELECT COUNT(*)::int AS total FROM waste_reports r ${whereClause}`;
    const countResult = await query(countSql, params);
    const total = countResult.rows[0]?.total ?? 0;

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

    const dataResult = await query(dataSql, dataParams);
    const totalPages = Math.ceil(total / limit);

    res.status(200).json({
      status: 'success',
      data: dataResult.rows,
      pagination: {
        page,
        limit,
        total,
        totalPages,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Get a single waste report by ID.
 * Returns HTTP 404 if not found or if soft-deleted.
 */
export async function getReportById(req, res, next) {
  try {
    const { id } = req.params;

    if (!isValidUUID(id)) {
      const err = new Error('Invalid report ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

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
      WHERE r.id = $1 AND r.deleted_at IS NULL AND ($2::uuid IS NULL OR r.reporter_id=$2)
    `;

    const result = await query(sql, [id,req.user?.role==='citizen'?req.user.id:null]);

    if (result.rows.length === 0) {
      const err = new Error('Waste report not found');
      err.statusCode = 404;
      return next(err);
    }

    res.status(200).json({
      status: 'success',
      data: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Update report status adhering to the permitted transition matrix.
 * Atomically updates waste_reports and records audit history in report_status_history.
 * Uses SELECT ... FOR UPDATE and conditional updates to safeguard against race conditions.
 */
export async function updateReportStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { status: requestedStatus, reason } = req.body || {};

    // 1. Validate report ID format
    if (!isValidUUID(id)) {
      const err = new Error('Invalid report ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 2. Validate requested status
    if (typeof requestedStatus !== 'string') {
      const err = new Error(
        `Invalid or missing status. Allowed values: ${[...ALLOWED_STATUSES].join(', ')}.`
      );
      err.statusCode = 400;
      return next(err);
    }

    let newStatus = requestedStatus.trim().toLowerCase();
    if (newStatus === 'completed') newStatus = 'resolved';
    if (newStatus === 'pending') newStatus = 'submitted';

    if (!ALLOWED_STATUSES.has(newStatus)) {
      const err = new Error(
        `Invalid status. Allowed values: ${[...ALLOWED_STATUSES].join(', ')}, completed, pending.`
      );
      err.statusCode = 400;
      return next(err);
    }

    // 3. Validate rejection reason when rejecting
    if (newStatus === 'rejected') {
      if (typeof reason !== 'string' || reason.trim().length === 0) {
        const err = new Error('A non-empty reason is required when rejecting a report.');
        err.statusCode = 400;
        return next(err);
      }
    }

    const trimmedReason = typeof reason === 'string' && reason.trim().length > 0 ? reason.trim() : null;

    // 4. Identity safeguards (Phase 3)
    const actorId = req.user.id;
    if ((req.body.changed_by && !isValidUUID(req.body.changed_by)) || (actorId && !isValidUUID(actorId))) {
      const err = new Error('Invalid changed_by format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 5. Atomic state transition using row-level locking
    const updatedReport = await withTransaction(async (client) => {
      // Lock the report row for update to serialize concurrent transitions
      const selectSql = `
        SELECT id, status, deleted_at FROM waste_reports
        WHERE id = $1
        FOR UPDATE
      `;
      const selectResult = await client.query(selectSql, [id]);

      if (selectResult.rows.length === 0) {
        const err = new Error('Waste report not found');
        err.statusCode = 404;
        throw err;
      }

      const currentReport = selectResult.rows[0];

      // Exclude soft-deleted reports
      if (currentReport.deleted_at !== null) {
        const err = new Error('Waste report not found');
        err.statusCode = 404;
        throw err;
      }

      const currentStatus = currentReport.status;
      const allowedNextStatuses = ALLOWED_STATUS_TRANSITIONS[currentStatus];

      if (!allowedNextStatuses || !allowedNextStatuses.has(newStatus)) {
        const err = new Error(
          `Cannot transition report from '${currentStatus}' to '${newStatus}'. Permitted transitions from '${currentStatus}': ${
            allowedNextStatuses && allowedNextStatuses.size > 0 ? [...allowedNextStatuses].join(', ') : 'none (terminal status)'
          }.`
        );
        err.statusCode = 409;
        throw err;
      }

      // Update waste_reports with conditional status match
      const updateSql = `
          UPDATE waste_reports
          SET status = $1, updated_at = NOW()
          WHERE id = $2 AND status = $3 AND deleted_at IS NULL
          RETURNING
            id,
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
            priority,
            resolved_at,
            created_at,
            updated_at
        `;
      const updateParams = [newStatus, id, currentStatus];

      const updateResult = await client.query(updateSql, updateParams);

      if (updateResult.rows.length === 0) {
        const conflictErr = new Error('Concurrent status modification detected. Please re-fetch the report and try again.');
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      const report = updateResult.rows[0];

      // Insert audit history entry (compatible with prevent_audit_tampering append-only trigger)
      const historySql = `
        INSERT INTO report_status_history (
          report_id,
          previous_status,
          new_status,
          changed_by,
          reason
        )
        VALUES ($1, $2, $3, $4, $5)
      `;

      await client.query(historySql, [
        report.id,
        currentStatus,
        newStatus,
        actorId || null,
        trimmedReason || `Status changed from ${currentStatus} to ${newStatus}`,
      ]);

      return report;
    });

    res.locals.reportId=updatedReport.id;
    res.status(200).json({
      status: 'success',
      data: updatedReport,
    });
  } catch (err) {
    next(err);
  }
}

export function getAdminEmails() {
  if (process.env.ADMIN_EMAILS) {
    return process.env.ADMIN_EMAILS.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  }
  return [];
}
export const ADMIN_EMAILS = getAdminEmails();

/**
 * GET /api/v1/reports/me
 * Return current authenticated user profile.
 */
export async function getCurrentProfile(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required. Valid authenticated credentials are required.');
      err.statusCode = 401;
      return next(err);
    }

    const result = await query(
      'SELECT id, clerk_user_id, email, full_name, role, ward_id, is_active, created_at, updated_at FROM profiles WHERE id = $1',
      [actor.id]
    );

    if (result.rows.length === 0) {
      const err = new Error('User profile not found.');
      err.statusCode = 404;
      return next(err);
    }

    res.status(200).json({
      status: 'success',
      data: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/reports/sync-profile
 * Idempotently establish or fetch user profile from verified Clerk token.
 */
export async function syncProfile(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    let clerkUserId = null;
    let verifiedEmail = null;
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    {
      const { verifyClerkToken } = await import('../middlewares/auth.js');
      const verified = req.clerkClaims || req.user?.tokenClaims || await verifyClerkToken(token);
      clerkUserId = verified?.sub || null;
      if (typeof verified?.email === 'string') {
        verifiedEmail = verified.email.toLowerCase().trim();
      } else if (typeof verified?.primary_email_address === 'string') {
        verifiedEmail = verified.primary_email_address.toLowerCase().trim();
      }
    }

    if (!clerkUserId) {
      const err = new Error('Invalid token: missing subject claim.');
      err.statusCode = 401;
      return next(err);
    }


    const fullName = String(req.body?.fullName || req.body?.full_name || 'Civic User').trim().slice(0,100);
    const phoneNumber = null;

    const existing = await query(
      'SELECT id, clerk_user_id, email, full_name, role, ward_id, is_active, created_at, updated_at FROM profiles WHERE clerk_user_id = $1',
      [clerkUserId]
    );

    if (existing.rows.length > 0) {
      return res.status(200).json({
        status: 'success',
        data: existing.rows[0],
      });
    }

    const assignedRole = 'citizen';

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
      RETURNING id, clerk_user_id, email, full_name, role, ward_id, is_active, created_at, updated_at
    `;

    const inserted = await query(insertSql, [
      clerkUserId,
      verifiedEmail || ('user_' + clerkUserId + '@publicwaste.local'),
      fullName,
      phoneNumber,
      assignedRole,
    ]);

    res.status(200).json({
      status: 'success',
      data: inserted.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/reports/:id/history
 * Chronological audit history of report status transitions.
 */
export async function getReportHistory(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUUID(id)) {
      const err = new Error('Invalid report ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const reportCheck = await query(
      'SELECT id, report_number, deleted_at FROM waste_reports WHERE id = $1 AND ($2::uuid IS NULL OR reporter_id=$2)',
      [id,req.user?.role==='citizen'?req.user.id:null]
    );

    if (reportCheck.rows.length === 0 || reportCheck.rows[0].deleted_at !== null) {
      const err = new Error('Waste report not found');
      err.statusCode = 404;
      return next(err);
    }

    const historyResult = await query(
      `SELECT
         rsh.id,
         rsh.report_id,
         rsh.previous_status,
         rsh.new_status,
         rsh.changed_by,
         rsh.reason,
         rsh.created_at,
         p.full_name AS changed_by_name,
         p.role AS changed_by_role
       FROM report_status_history rsh
       LEFT JOIN profiles p ON rsh.changed_by = p.id
       WHERE rsh.report_id = $1
       ORDER BY rsh.created_at ASC`,
      [id]
    );

    res.status(200).json({
      status: 'success',
      data: req.user.role==='admin'?historyResult.rows:historyResult.rows.map(({previous_status,new_status,created_at})=>({previous_status,new_status,created_at})),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/v1/reports/me
 * Update authenticated user's profile details & language preference.
 */
export async function updateProfile(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    const { full_name, phone_number, preferred_language } = req.body || {};

    const updates = [];
    const params = [];
    let paramIndex = 1;

    if (typeof full_name === 'string') {
      const trimmed = full_name.trim();
      if (!trimmed) {
        const err = new Error('Full name cannot be empty.');
        err.statusCode = 400;
        return next(err);
      }
      updates.push(`full_name = $${paramIndex++}`);
      params.push(trimmed);
    }

    if (phone_number !== undefined) {
      const trimmedPhone = typeof phone_number === 'string' ? phone_number.trim() : null;
      updates.push(`phone_number = $${paramIndex++}`);
      params.push(trimmedPhone);
    }

    if (preferred_language !== undefined) {
      const validLangs = ['en', 'kn', 'hi', 'ta', 'te'];
      const lang = String(preferred_language).trim().toLowerCase();
      if (!validLangs.includes(lang)) {
        const err = new Error(`Invalid preferred_language. Allowed values: ${validLangs.join(', ')}.`);
        err.statusCode = 400;
        return next(err);
      }
      updates.push(`preferred_language = $${paramIndex++}`);
      params.push(lang);
    }

    if (updates.length === 0) {
      const err = new Error('No valid fields provided to update.');
      err.statusCode = 400;
      return next(err);
    }

    updates.push('updated_at = NOW()');
    params.push(actor.id);

    const updateSql = `
      UPDATE profiles
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING id, clerk_user_id, email, full_name, phone_number, role, ward_id, preferred_language, is_active, created_at, updated_at
    `;

    const result = await query(updateSql, params);
    if (result.rows.length === 0) {
      const err = new Error('User profile not found.');
      err.statusCode = 404;
      return next(err);
    }

    res.status(200).json({
      status: 'success',
      data: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Escapes fields for RFC 4180 CSV compliance and neutralizes formula injection attacks.
 */
export function sanitizeCsvField(val) {
  if (val === null || val === undefined) return '';
  let str = String(val);
  // Neutralize formula injection
  if (/^(?:[\t\r\n]|\s*[=+\-@])/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * GET /api/v1/reports/export/csv
 * Export waste reports as CSV stream with role scoping and formula injection protection.
 */
export async function exportReportsCsv(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    if (!['admin', 'supervisor'].includes(actor.role)) {
      const err = new Error('Forbidden. CSV export requires supervisor or admin permissions.');
      err.statusCode = 403;
      return next(err);
    }

    let scopedWardIds = null;
    if (actor.role === 'supervisor') {
      scopedWardIds = await getSupervisorWardIds({ query }, actor.id);
      if (scopedWardIds.length === 0) {
        const emptyCsv = 'Report Number,Status,Priority,Ward Number,Ward Name,Category,Latitude,Longitude,Address,Submitted At,Resolved At\r\n';
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="waste_reports.csv"');
        return res.status(200).send(emptyCsv);
      }
    }

    const { ward_id, status, date_from, date_to } = req.query;
    const badDate=value=>value!==undefined&&(!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value);
    if((ward_id!==undefined&&!isValidUUID(ward_id))||(status!==undefined&&!ALLOWED_STATUSES.has(status))||
      badDate(date_from)||badDate(date_to)||(date_from&&date_to&&date_from>date_to))
      return res.status(400).json({message:'Invalid export filter. Use a valid ward, stage and UTC date range.'});
    const conditions = ['wr.deleted_at IS NULL'];
    const params = [];
    let paramIndex = 1;

    if (scopedWardIds) {
      conditions.push(`wr.ward_id = ANY($${paramIndex++})`);
      params.push(scopedWardIds);
    }

    if (ward_id && isValidUUID(ward_id)) {
      if (scopedWardIds && !scopedWardIds.includes(ward_id)) {
        const err = new Error('Forbidden. You are not authorized for this ward.');
        err.statusCode = 403;
        return next(err);
      }
      conditions.push(`wr.ward_id = $${paramIndex++}`);
      params.push(ward_id);
    }

    if (status && ALLOWED_STATUSES.has(status)) {
      conditions.push(`wr.status = $${paramIndex++}`);
      params.push(status);
    }

    if (date_from) {
      conditions.push(`wr.created_at >= $${paramIndex++}`);
      params.push(new Date(date_from).toISOString());
    }

    if (date_to) {
      conditions.push(`wr.created_at <= $${paramIndex++}`);
      params.push(new Date(Date.parse(date_to)+86400000).toISOString());
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sql = `
      SELECT
        wr.report_number,
        wr.status,
        wr.priority,
        w.ward_number,
        w.name AS ward_name,
        c.name AS category_name,
        wr.latitude,
        wr.longitude,
        wr.address_description,
        wr.created_at,
        wr.resolved_at
      FROM waste_reports wr
      LEFT JOIN wards w ON wr.ward_id = w.id
      LEFT JOIN waste_categories c ON wr.category_id = c.id
      ${whereClause}
      ORDER BY wr.created_at DESC
      LIMIT 10000
    `;

    const result = await query(sql, params);

    const headers = [
      'Report Number',
      'Status',
      'Priority',
      'Ward Number',
      'Ward Name',
      'Category',
      'Latitude',
      'Longitude',
      'Address',
      'Submitted At',
      'Resolved At',
    ];

    const lines = [headers.join(',')];

    for (const r of result.rows) {
      const line = [
        sanitizeCsvField(r.report_number),
        sanitizeCsvField(r.status),
        sanitizeCsvField(r.priority),
        sanitizeCsvField(r.ward_number),
        sanitizeCsvField(r.ward_name),
        sanitizeCsvField(r.category_name),
        sanitizeCsvField(r.latitude),
        sanitizeCsvField(r.longitude),
        sanitizeCsvField(r.address_description),
        sanitizeCsvField(r.created_at ? new Date(r.created_at).toISOString() : ''),
        sanitizeCsvField(r.resolved_at ? new Date(r.resolved_at).toISOString() : ''),
      ].join(',');
      lines.push(line);
    }

    const csvOutput = lines.join('\r\n') + '\r\n';
    const dateStr = new Date().toISOString().slice(0, 10);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="waste_reports_${dateStr}.csv"`);
    res.status(200).send(csvOutput);
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/reports/check-duplicate
 * Checks if active reports already exist in close proximity for this category.
 */
export async function checkDuplicateReport(req, res, next) {
  try {
    const { latitude, longitude, category_id, radius_meters = Number(process.env.DUPLICATE_RADIUS_METERS)||50 } = req.body || {};
    if(category_id!=null&&!isValidUUID(category_id))return res.status(400).json({message:'Invalid category.'});

    const lat = parseFloat(latitude);
    const lon = parseFloat(longitude);

    if (isNaN(lat) || lat < -90 || lat > 90 || isNaN(lon) || lon < -180 || lon > 180) {
      const err = new Error('Invalid coordinates provided.');
      err.statusCode = 400;
      return next(err);
    }

    const duplicates = await findNearbyActiveReports({ query }, {
      latitude: lat,
      longitude: lon,
      category_id: category_id || null,
      hours:Math.max(1,Math.min(720,Number(process.env.DUPLICATE_WINDOW_HOURS)||48)),
      radiusMeters: Math.min(Math.max(parseInt(radius_meters, 10) || 50, 10), 500),
    });

    res.status(200).json({
      status: 'success',
      data: {
        is_duplicate: duplicates.length > 0,
        count: duplicates.length,
        nearby_reports: req.user?.role==='admin'?duplicates:[],
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/reports/escalations
 * Lists overdue reports past SLA deadlines or manually escalated reports.
 * Scoped to assigned wards for supervisors.
 */
export async function getEscalatedReports(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    if (!['admin', 'supervisor'].includes(actor.role)) {
      const err = new Error('Forbidden. Escalations can only be viewed by supervisors and administrators.');
      err.statusCode = 403;
      return next(err);
    }

    let scopedWardIds = null;
    if (actor.role === 'supervisor') {
      scopedWardIds = await getSupervisorWardIds({ query }, actor.id);
      if (scopedWardIds.length === 0) {
        return res.status(200).json({
          status: 'success',
          data: {
            count: 0,
            escalated_reports: [],
          },
        });
      }
    }

    let sql = `
      SELECT
        wr.id,
        wr.report_number,
        wr.ward_id,
        w.ward_number,
        w.name AS ward_name,
        wr.category_id,
        c.name AS category_name,
        wr.latitude,
        wr.longitude,
        wr.status,
        wr.priority,
        wr.sla_deadline,
        wr.is_escalated,
        wr.escalated_at,
        wr.reopened_count,
        wr.created_at,
        ROUND(EXTRACT(EPOCH FROM (NOW() - COALESCE(wr.sla_deadline, wr.created_at))) / 3600, 1) AS hours_overdue
      FROM waste_reports wr
      LEFT JOIN wards w ON wr.ward_id = w.id
      LEFT JOIN waste_categories c ON wr.category_id = c.id
      WHERE wr.deleted_at IS NULL
        AND wr.status IN ('submitted', 'verified', 'assigned', 'in_progress')
        AND (wr.is_escalated = TRUE OR (wr.sla_deadline IS NOT NULL AND wr.sla_deadline < NOW()))
    `;
    const params = [];

    if (scopedWardIds) {
      sql += ' AND wr.ward_id = ANY($1)';
      params.push(scopedWardIds);
    }

    sql += ' ORDER BY wr.sla_deadline ASC NULLS LAST, wr.created_at ASC LIMIT 100';

    const result = await query(sql, params);

    res.status(200).json({
      status: 'success',
      data: {
        count: result.rows.length,
        escalated_reports: result.rows,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/reports/:id/feedback
 * Submit citizen rating and satisfaction feedback for a resolved waste report.
 */
export async function submitReportFeedback(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    const { id } = req.params;
    if (!isValidUUID(id)) {
      const err = new Error('Invalid report ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const { rating, comments } = req.body || {};
    const numRating = typeof rating==="number"?rating:typeof rating==="string"&&/^[1-5]$/.test(rating)?Number(rating):NaN;
    if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
      const err = new Error('Rating must be an integer between 1 and 5.');
      err.statusCode = 400;
      return next(err);
    }

    const reportResult = await query(
      'SELECT id, reporter_id, status FROM waste_reports WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );

    if (reportResult.rows.length === 0) {
      const err = new Error('Waste report not found.');
      err.statusCode = 404;
      return next(err);
    }

    const report = reportResult.rows[0];

    if (report.status !== 'resolved') {
      const err = new Error(`Feedback can only be submitted for resolved reports (current status: '${report.status}').`);
      err.statusCode = 409;
      return next(err);
    }

    if (report.reporter_id !== actor.id) {
      const err = new Error('Forbidden. You can only submit feedback for your own waste reports.');
      err.statusCode = 403;
      return next(err);
    }

    const insertSql = `
      INSERT INTO report_feedback (report_id, citizen_id, rating, comments)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (report_id,cycle) DO UPDATE
      SET rating = EXCLUDED.rating,
          comments = EXCLUDED.comments,
          created_at = NOW()
      RETURNING id, report_id, citizen_id, rating, comments, created_at
    `;

    const feedbackResult = await query(insertSql, [
      id,
      actor.id,
      numRating,
      typeof comments === 'string' ? comments.trim() : null,
    ]);

    res.status(201).json({
      status: 'success',
      data: feedbackResult.rows[0],
    });
  } catch (err) {
    if(err.code==='23514')return res.status(409).json({message:'Resolution changed. Refresh and retry.'});
    next(err);
  }
}

/**
 * POST /api/v1/reports/:id/reopen
 * Reopen an unsatisfactorily resolved complaint within 7 days.
 */
export async function reopenReport(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    const { id } = req.params;
    if (!isValidUUID(id)) {
      const err = new Error('Invalid report ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const { reason } = req.body || {};
    if (!reason || typeof reason !== 'string' || !reason.trim()) {
      const err = new Error('A non-empty reason is required to reopen a complaint.');
      err.statusCode = 400;
      return next(err);
    }

    const reopened = await withTransaction(async (client) => {
      const selectResult = await client.query(
        'SELECT id, report_number, reporter_id, ward_id, status, resolved_at FROM waste_reports WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
        [id]
      );

      if (selectResult.rows.length === 0) {
        const err = new Error('Waste report not found.');
        err.statusCode = 404;
        throw err;
      }

      const report = selectResult.rows[0];

      if (report.reporter_id !== actor.id) {
        const err = new Error('Forbidden. You can only reopen your own waste reports.');
        err.statusCode = 403;
        throw err;
      }

      if (report.status !== 'resolved') {
        const err = new Error(`Cannot reopen report with status '${report.status}'. Only resolved reports can be reopened.`);
        err.statusCode = 409;
        throw err;
      }

      if (report.resolved_at) {
        const resolvedDate = new Date(report.resolved_at);
        const daysSinceResolution = (Date.now() - resolvedDate.getTime()) / (1000 * 3600 * 24);
        if (daysSinceResolution > 7) {
          const err = new Error('Reports can only be reopened within 7 days of resolution.');
          err.statusCode = 409;
          throw err;
        }
      }

      const updateResult = await client.query(
        `UPDATE waste_reports
         SET status = 'submitted',
             resolved_at = NULL,
             is_escalated = TRUE,
             escalated_at = NOW(),
             reopened_count = reopened_count + 1,
             sla_deadline = NOW() + INTERVAL '24 hours',
             updated_at = NOW()
         WHERE id = $1 AND status = 'resolved'
         RETURNING id, report_number, status, priority, reopened_count, is_escalated, sla_deadline, updated_at`,
        [id]
      );

      if (updateResult.rows.length === 0) {
        const err = new Error('Concurrent modification detected. Could not reopen report.');
        err.statusCode = 409;
        throw err;
      }

      await client.query(
        `INSERT INTO report_status_history (report_id, previous_status, new_status, changed_by, reason)
         VALUES ($1, 'resolved', 'submitted', $2, $3)`,
        [id, actor.id, `Reopened by citizen: ${reason.trim()}`]
      );

      return updateResult.rows[0];
    });

    res.locals.reportId=reopened.id;
    res.status(200).json({
      status: 'success',
      data: reopened,
    });
  } catch (err) {
    next(err);
  }
}

async function verifyRetry(row,req){
 const changed=!sameRequest(row,req.body)|| (row.photo_url!==req.body.photo_url &&
 (!row.photo_sha256||row.photo_sha256!==await verifyObject(req.body.photo_url,req.user.id)));
 if(changed)throw Object.assign(Error('This request already created a different report. Review your reports before starting a new submission.'),{statusCode:409});
}
