import { query } from '../config/database.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUUID(id) {
  return typeof id === 'string' && UUID_REGEX.test(id.trim());
}

export const ALLOWED_DASHBOARD_STATUSES = new Set([
  'assigned',
  'in_progress',
  'completed',
  'cancelled',
  'awaiting_verification',
]);

/**
 * Format a database assignment row into the standard structured API response object.
 *
 * @param {any} row
 * @returns {any}
 */
export function formatAssignmentRow(row) {
  if (!row) return null;

  return {
    id: row.id,
    assignment_code: row.assignment_code,
    status: row.status,
    scheduled_date: row.scheduled_date instanceof Date
      ? row.scheduled_date.toISOString().slice(0, 10)
      : (row.scheduled_date || null),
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
    vehicle: row.vehicle_id ? {
      id: row.vehicle_id,
      vehicle_number: row.vehicle_number,
      vehicle_type: row.vehicle_type,
      capacity_kg: row.vehicle_capacity_kg != null ? Number(row.vehicle_capacity_kg) : null,
      status: row.vehicle_status,
    } : null,

    report: row.report_id ? {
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
    } : null,

    bin: row.bin_id ? {
      id: row.bin_id,
      bin_code: row.bin_code,
      address_description: row.bin_address_description,
      capacity_liters: row.bin_capacity_liters,
      fill_level_percentage: row.bin_fill_level_percentage,
      status: row.bin_status,
      latitude: row.bin_latitude != null ? Number(row.bin_latitude) : null,
      longitude: row.bin_longitude != null ? Number(row.bin_longitude) : null,
    } : null,

    ward: row.ward_id ? {
      id: row.ward_id,
      ward_number: row.ward_number,
      name: row.ward_name,
      zone_name: row.zone_name,
    } : null,

    collection_record: row.record_id ? {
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
    } : null,
  };
}

/**
 * Verify that the acting user is an authenticated and active driver.
 * Authoritative role is strictly verified against the PostgreSQL profiles table.
 * Client-supplied IDs or roles are never trusted.
 *
 * @param {import('pg').PoolClient | { query: Function }} client
 * @param {import('express').Request} req
 * @returns {Promise<{ id: string, role: string, is_active: boolean, full_name: string, email: string, phone_number: string }>}
 */
async function verifyDriverActor(client, req) {
  const actor = req.user;
  if (!actor || !actor.id || !isValidUUID(actor.id)) {
    const err = new Error('Authentication required. Valid authenticated credentials are required.');
    err.statusCode = 401;
    throw err;
  }

  const profileResult = await client.query(
    'SELECT id, role, is_active, full_name, email, phone_number FROM profiles WHERE id = $1',
    [actor.id]
  );

  if (profileResult.rows.length === 0 || !profileResult.rows[0].is_active) {
    const err = new Error('Forbidden. User profile is inactive or not found.');
    err.statusCode = 403;
    throw err;
  }

  const profile = profileResult.rows[0];

  if (profile.role !== 'driver' && profile.role !== 'admin') {
    const err = new Error('Forbidden. Only active drivers can access the driver dashboard.');
    err.statusCode = 403;
    throw err;
  }

  return profile;
}

/**
 * Base SELECT query fragment for full collection assignment details.
 */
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

/**
 * GET /api/v1/driver/dashboard
 * Return authenticated driver profile, summary counts, and paginated collection assignments.
 */
export async function getDriverDashboard(req, res, next) {
  try {
    const {
      page: rawPage = '1',
      limit: rawLimit = '20',
      status,
      scheduled_date,
    } = req.query || {};

    // 1. Pagination parameters validation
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

    // 2. Optional status filter validation
    let normalizedStatus = null;
    if (status) {
      normalizedStatus = status.trim().toLowerCase();
      if (!ALLOWED_DASHBOARD_STATUSES.has(normalizedStatus)) {
        const err = new Error(
          `Invalid status filter. Allowed values: ${[...ALLOWED_DASHBOARD_STATUSES].join(', ')}.`
        );
        err.statusCode = 400;
        return next(err);
      }
    }

    // 3. Optional scheduled_date filter validation
    let normalizedDate = null;
    if (scheduled_date) {
      if (
        typeof scheduled_date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(scheduled_date.trim()) ||
        Number.isNaN(Date.parse(scheduled_date.trim()))
      ) {
        const err = new Error('Invalid scheduled_date filter. Expected a valid date in YYYY-MM-DD format.');
        err.statusCode = 400;
        return next(err);
      }
      normalizedDate = scheduled_date.trim();
    }

    // 4. Verify driver identity strictly from database
    const driver = await verifyDriverActor({ query }, req);

    // 5. Query 1: Overall summary statistics for this driver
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
    const summaryResult = await query(summarySql, [driver.id]);
    const summaryRow = summaryResult.rows[0] || {};

    const summary = {
      assigned: Number(summaryRow.assigned || 0),
      in_progress: Number(summaryRow.in_progress || 0),
      completed: Number(summaryRow.completed || 0),
      awaiting_verification: Number(summaryRow.awaiting_verification || 0),
      cancelled: Number(summaryRow.cancelled || 0),
      total: Number(summaryRow.total || 0),
    };

    // 6. Query 2: Build conditions for driver's paginated assignments
    const conditions = ['a.driver_id = $1'];
    const params = [driver.id];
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
    const countResult = await query(countSql, params);
    const total = countResult.rows[0]?.total ?? 0;

    // 7. Query 3: Paginated assignment items with joined details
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

    const dataResult = await query(dataSql, dataParams);
    const totalPages = Math.ceil(total / limit);

    const formattedAssignments = dataResult.rows.map(formatAssignmentRow);

    res.status(200).json({
      status: 'success',
      data: {
        driver: {
          id: driver.id,
          full_name: driver.full_name,
          email: driver.email,
          phone_number: driver.phone_number,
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
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/driver/assignments/:assignmentId
 * Return full details of a single collection assignment belonging to the authenticated driver.
 * Strictly read-only; verifies identity and assignment ownership.
 */
export async function getDriverAssignmentById(req, res, next) {
  try {
    const { assignmentId } = req.params;

    // 1. Validate UUID format
    if (!isValidUUID(assignmentId)) {
      const err = new Error('Invalid assignment ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 2. Verify driver identity strictly from database
    const driver = await verifyDriverActor({ query }, req);

    // 3. Query assignment by both assignmentId and driver.id (ownership enforcement)
    const sql = `
      ${ASSIGNMENT_DETAILS_SELECT}
      WHERE a.id = $1 AND a.driver_id = $2
    `;
    const result = await query(sql, [assignmentId, driver.id]);

    if (result.rows.length === 0) {
      const err = new Error('Collection assignment not found');
      err.statusCode = 404;
      return next(err);
    }

    const assignment = formatAssignmentRow(result.rows[0]);

    res.status(200).json({
      status: 'success',
      data: assignment,
    });
  } catch (err) {
    next(err);
  }
}
