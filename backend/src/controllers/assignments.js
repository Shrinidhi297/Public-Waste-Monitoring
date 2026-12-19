import {verifyObject} from './uploads.js';
import { query, withTransaction } from '../config/database.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUUID(id) {
  return typeof id === 'string' && UUID_REGEX.test(id.trim());
}

export const ALLOWED_ASSIGNMENT_STATUSES = new Set([
  'assigned',
  'in_progress',
  'completed',
  'cancelled',
]);

/**
 * Generate a unique assignment code with format: ASN-YYYYMMDD-XXXX
 */
export function generateAssignmentCode() {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `ASN-${dateStr}-${randomSuffix}`;
}

/**
 * Create a new collection assignment.
 * Atomically validates driver, vehicle, report, and bin rows,
 * inserts into collection_assignments, updates waste_reports status to 'assigned',
 * and records an entry in report_status_history.
 */
export async function createAssignment(req, res, next) {
  try {
    // 1. Identity & Authorization Verification
    // assigned_by must come strictly from the verified authenticated user (req.user.id).
    // Client-supplied assigned_by or roles are never trusted.
    const actor = req.user;
    if (!actor || !actor.id || !isValidUUID(actor.id)) {
      const authErr = new Error(
        'Authentication required. Collection assignments must be dispatched by a verified authenticated supervisor or admin.'
      );
      authErr.statusCode = 401;
      return next(authErr);
    }
    const assignedBy = actor.id;

    const {
      vehicle_id,
      driver_id,
      report_id,
      bin_id,
      scheduled_date,
      notes,
    } = req.body || {};

    // 2. Validate Target Constraints
    if (!report_id && !bin_id) {
      const err = new Error('Assignment must target at least one of: report_id or bin_id.');
      err.statusCode = 400;
      return next(err);
    }

    if (report_id && !isValidUUID(report_id)) {
      const err = new Error('Invalid report_id format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    if (bin_id && !isValidUUID(bin_id)) {
      const err = new Error('Invalid bin_id format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 3. Validate Vehicle & Driver IDs
    if (!vehicle_id || !isValidUUID(vehicle_id)) {
      const err = new Error('vehicle_id is required and must be a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    if (!driver_id || !isValidUUID(driver_id)) {
      const err = new Error('driver_id is required and must be a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 4. Validate scheduled_date
    let scheduledDate;
    if (scheduled_date !== undefined && scheduled_date !== null) {
      if (
        typeof scheduled_date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(scheduled_date.trim()) ||
        Number.isNaN(Date.parse(scheduled_date.trim()))
      ) {
        const err = new Error('Invalid scheduled_date. Expected a valid date in YYYY-MM-DD format.');
        err.statusCode = 400;
        return next(err);
      }
      scheduledDate = scheduled_date.trim();
    } else {
      scheduledDate = new Date().toISOString().split('T')[0];
    }

    const trimmedNotes = typeof notes === 'string' && notes.trim().length > 0 ? notes.trim() : null;

    // 5. Execute Atomic Multi-Step Transaction
    const createdAssignment = await withTransaction(async (client) => {
      // Step A: Validate Driver Profile
      const driverResult = await client.query(
        'SELECT id, full_name, role, is_active, ward_id FROM profiles WHERE id = $1',
        [driver_id]
      );

      if (driverResult.rows.length === 0) {
        const err = new Error('Driver profile not found.');
        err.statusCode = 400;
        throw err;
      }

      const driverProfile = driverResult.rows[0];
      if (!driverProfile.is_active) {
        const err = new Error('Driver is inactive and cannot be assigned tasks.');
        err.statusCode = 400;
        throw err;
      }

      if (driverProfile.role !== 'admin' && driverProfile.role !== 'driver') {
        const err = new Error('The specified profile does not have the driver role.');
        err.statusCode = 400;
        throw err;
      }

      // Step B: Validate Collection Vehicle
      const vehicleResult = await client.query(
        'SELECT id, vehicle_number, vehicle_type, status, ward_id, assigned_driver_id FROM collection_vehicles WHERE id = $1 FOR UPDATE',
        [vehicle_id]
      );

      if (vehicleResult.rows.length === 0) {
        const err = new Error('Collection vehicle not found.');
        err.statusCode = 400;
        throw err;
      }

      const vehicle = vehicleResult.rows[0];
      if (vehicle.status !== 'available') {
        const err = new Error(`Vehicle is not available for assignment (current status: ${vehicle.status}).`);
        err.statusCode = 400;
        throw err;
      }

      // Enforce vehicle assigned_driver_id constraint if present
      if (vehicle.assigned_driver_id !== null && vehicle.assigned_driver_id !== driver_id) {
        const err = new Error('Vehicle is assigned to a different driver.');
        err.statusCode = 400;
        throw err;
      }

      // Step C: Validate Report (if provided)
      let report = null;
      if (report_id) {
        const reportResult = await client.query(
          'SELECT id, report_number, ward_id, bin_id, status, deleted_at FROM waste_reports WHERE id = $1 FOR UPDATE',
          [report_id]
        );

        if (reportResult.rows.length === 0 || reportResult.rows[0].deleted_at !== null) {
          const err = new Error('Waste report not found');
          err.statusCode = 404;
          throw err;
        }

        report = reportResult.rows[0];
        // Both events commit with dispatch. A second attempt is legal only after rejection.
        if(report.status==='submitted' && req.body.validate_report===true){
          await client.query("UPDATE waste_reports SET status='verified' WHERE id=$1",[report_id]);
          await client.query("INSERT INTO report_status_history(report_id,previous_status,new_status,changed_by,reason) VALUES ($1,'submitted','verified',$2,'Report validated for dispatch')",[report_id,assignedBy]);
          report.status='verified';
        }
        if(req.body.replace_assignment_id){
          if(report.status!=='assigned')throw Object.assign(Error('Only queued assignments can be replaced.'),{statusCode:409});
          if(!trimmedNotes)throw Object.assign(Error('A reassignment reason is required.'),{statusCode:400});
          const previous=await client.query("SELECT id FROM collection_assignments WHERE id::text=$1 AND report_id=$2 AND status='assigned' FOR UPDATE NOWAIT",[req.body.replace_assignment_id,report.id]);
          if(!previous.rows.length)throw Object.assign(Error('Assignment changed. Refresh before rescheduling.'),{statusCode:409});
          await client.query("UPDATE collection_assignments SET status='cancelled',updated_at=now() WHERE id=$1",[previous.rows[0].id]);
        }else if(report.status==='in_progress' && req.body.rejected_record_id){
          const prior=await client.query(`SELECT c.id FROM collection_assignments a
            JOIN collection_records c ON c.assignment_id=a.id
            WHERE a.report_id=$1 AND c.verification_status='rejected' AND c.id::text=$2
            AND a.id=(SELECT id FROM collection_assignments WHERE report_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1)`,
            [report_id,req.body.rejected_record_id]);
          if(!prior.rows.length) throw Object.assign(new Error('This rejection is no longer current.'),{statusCode:409});
        } else if (report.status !== 'verified') {
          const err = new Error(
            `Cannot assign report with status '${report.status}'. Reports must be in 'verified' status before assignment.`
          );
          err.statusCode = 409;
          throw err;
        }
      }

      // Step D: Validate Bin (if provided)
      let bin = null;
      if (bin_id) {
        const binResult = await client.query(
          'SELECT id, bin_code, ward_id, status FROM bins WHERE id = $1 FOR UPDATE',
          [bin_id]
        );

        if (binResult.rows.length === 0) {
          const err = new Error('Bin not found.');
          err.statusCode = 404;
          throw err;
        }

        bin = binResult.rows[0];
        if (bin.status === 'inactive') {
          const err = new Error('Bin is inactive and cannot be assigned for collection.');
          err.statusCode = 400;
          throw err;
        }
      }

      // Step E: Validate Report & Bin Compatibility (if both provided)
      if (report && bin) {
        if (report.bin_id !== null && report.bin_id !== bin.id) {
          const err = new Error('The specified report is associated with a different bin.');
          err.statusCode = 400;
          throw err;
        }

        if (report.ward_id !== bin.ward_id) {
          const err = new Error('Report ward does not match bin ward.');
          err.statusCode = 400;
          throw err;
        }
      }

      // Step F: Pre-check for Active Assignments on Report or Bin
      const activeCheckSql = `
        SELECT id, assignment_code, status, report_id, bin_id
        FROM collection_assignments
        WHERE status IN ('assigned', 'in_progress')
          AND (
            ($1::uuid IS NOT NULL AND report_id = $1::uuid)
            OR
            ($2::uuid IS NOT NULL AND bin_id = $2::uuid)
          )
      `;
      const activeCheckResult = await client.query(activeCheckSql, [report_id || null, bin_id || null]);
      if (activeCheckResult.rows.length > 0) {
        const conflictErr = new Error('An active assignment already exists for the specified report or bin.');
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      // Step G: Insert Assignment
      let assignment = null;
      let attempts = 0;
      const maxAttempts = 3;

      while (!assignment && attempts < maxAttempts) {
        attempts++;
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
          RETURNING
            id,
            assignment_code,
            report_id,
            bin_id,
            vehicle_id,
            driver_id,
            assigned_by,
            scheduled_date,
            status,
            notes,
            started_at,
            completed_at,
            created_at,
            updated_at
        `;

        try {
          const insertResult = await client.query(insertSql, [
            assignmentCode,
            report_id || null,
            bin_id || null,
            vehicle_id,
            driver_id,
            assignedBy,
            scheduledDate,
            trimmedNotes,
          ]);
          assignment = insertResult.rows[0];
        } catch (insertErr) {
          // Retry on code collision
          if (insertErr.code === '23505' && insertErr.constraint?.includes('assignment_code') && attempts < maxAttempts) {
            continue;
          }
          throw insertErr;
        }
      }

      // Step H: Atomically update report status and append audit history if targeting report
      if (report_id) {
        const updateReportSql = `
          UPDATE waste_reports
          SET status = 'assigned', updated_at = NOW()
          WHERE id = $1 AND status = $2 AND deleted_at IS NULL
          RETURNING id
        `;
        const updateResult = await client.query(updateReportSql, [report_id,report.status]);

        if (updateResult.rows.length === 0) {
          const conflictErr = new Error('Concurrent status modification detected for waste report.');
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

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
          report_id,
          report.status,
          'assigned',
          assignedBy,
          req.body.replace_assignment_id?'Collection rescheduled':trimmedNotes || `Assigned for collection dispatch (${assignment.assignment_code})`,
        ]);
      }

      return assignment;
    });

    res.locals.reportId=createdAssignment.report_id;
    res.status(201).json({
      status: 'success',
      data: createdAssignment,
    });
  } catch (err) {
    if (['55P03','40P01'].includes(err.code))return res.status(409).json({message:'Assignment is changing. Refresh and retry.'});
    if (err.code === '23505') {
      let message = 'A conflicting assignment already exists.';
      if (err.constraint?.includes('report')) {
        message = 'An active assignment already exists for this report.';
      } else if (err.constraint?.includes('bin')) {
        message = 'An active assignment already exists for this bin.';
      } else if (err.constraint?.includes('assignment_code')) {
        message = 'Assignment code collision detected. Please try again.';
      }
      const conflictErr = new Error(message);
      conflictErr.statusCode = 409;
      return next(conflictErr);
    }

    if (err.code === '23503') {
      const fkErr = new Error('Referenced entity does not exist.');
      fkErr.statusCode = 400;
      return next(fkErr);
    }

    next(err);
  }
}

/**
 * List collection assignments with pagination and schema-supported filtering.
 */
export async function getAssignments(req, res, next) {
  try {
    const {
      page: rawPage = '1',
      limit: rawLimit = '20',
      status,
      driver_id,
      vehicle_id,
      report_id,
      bin_id,
      scheduled_date,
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

    const conditions = [];
    const params = [];
    let paramIdx = 1;

    if (status) {
      const normalizedStatus = status.trim().toLowerCase();
      if (!ALLOWED_ASSIGNMENT_STATUSES.has(normalizedStatus)) {
        const err = new Error(
          `Invalid status filter. Allowed values: ${[...ALLOWED_ASSIGNMENT_STATUSES].join(', ')}.`
        );
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`a.status = $${paramIdx++}`);
      params.push(normalizedStatus);
    }

    if (driver_id) {
      if (!isValidUUID(driver_id)) {
        const err = new Error('Invalid driver_id filter. Expected a valid UUID.');
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`a.driver_id = $${paramIdx++}`);
      params.push(driver_id);
    }

    if (vehicle_id) {
      if (!isValidUUID(vehicle_id)) {
        const err = new Error('Invalid vehicle_id filter. Expected a valid UUID.');
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`a.vehicle_id = $${paramIdx++}`);
      params.push(vehicle_id);
    }

    if (report_id) {
      if (!isValidUUID(report_id)) {
        const err = new Error('Invalid report_id filter. Expected a valid UUID.');
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`a.report_id = $${paramIdx++}`);
      params.push(report_id);
    }

    if (bin_id) {
      if (!isValidUUID(bin_id)) {
        const err = new Error('Invalid bin_id filter. Expected a valid UUID.');
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`a.bin_id = $${paramIdx++}`);
      params.push(bin_id);
    }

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
      conditions.push(`a.scheduled_date = $${paramIdx++}`);
      params.push(scheduled_date.trim());
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countSql = `SELECT COUNT(*)::int AS total FROM collection_assignments a ${whereClause}`;
    const countResult = await query(countSql, params);
    const total = countResult.rows[0]?.total ?? 0;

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
 * Get a single collection assignment by ID.
 */
export async function getAssignmentById(req, res, next) {
  try {
    const { id } = req.params;

    if (!isValidUUID(id)) {
      const err = new Error('Invalid assignment ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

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

    const result = await query(sql, [id]);

    if (result.rows.length === 0) {
      const err = new Error('Collection assignment not found');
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
 * Start an assignment.
 * Transition: assigned -> in_progress.
 * Only the assigned driver or authorized supervisor/admin may start the assignment.
 * If report is attached, updates report status to in_progress and writes to report_status_history.
 */
export async function startAssignment(req, res, next) {
  try {
    const { id } = req.params;

    // 1. Validate ID format
    if (!isValidUUID(id)) {
      const err = new Error('Invalid assignment ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 2. Authentication check
    const actor = req.user;
    if (!actor || !actor.id || !isValidUUID(actor.id)) {
      const authErr = new Error('Authentication required. Valid authenticated credentials are required.');
      authErr.statusCode = 401;
      return next(authErr);
    }

    // 3. Atomic transition
    const updatedAssignment = await withTransaction(async (client) => {
      // Step A: Lock assignment row
      const selectAsnSql = `
        SELECT id, assignment_code, report_id, bin_id, vehicle_id, driver_id, status FROM collection_assignments WHERE id = $1 FOR UPDATE
      `;
      const asnResult = await client.query(selectAsnSql, [id]);

      if (asnResult.rows.length === 0) {
        const err = new Error('Collection assignment not found');
        err.statusCode = 404;
        throw err;
      }

      const assignment = asnResult.rows[0];

      // Step B: Authorization verification
      if (actor.role === 'citizen' || actor.is_active === false) {
        const err = new Error('Forbidden. You are not authorized to start this assignment.');
        err.statusCode = 403;
        throw err;
      }

      const isAssignedDriver = actor.id === assignment.driver_id;
      let isStaff = actor.role === 'supervisor' || actor.role === 'admin';

      if (!isAssignedDriver) {
        const profileResult = await client.query(
          'SELECT id, role, is_active FROM profiles WHERE id = $1',
          [actor.id]
        );
        if (profileResult.rows.length > 0 && profileResult.rows[0].is_active) {
          const role = profileResult.rows[0].role;
          isStaff = role === 'supervisor' || role === 'admin';
        } else {
          isStaff = false;
        }
      }

      if (!isAssignedDriver && !isStaff) {
        const err = new Error('Forbidden. You are not authorized to start this assignment.');
        err.statusCode = 403;
        throw err;
      }

      // Step C: Validate assignment status
      if (assignment.status !== 'assigned') {
        const err = new Error(
          `Cannot start assignment with status '${assignment.status}'. Assignments must be in 'assigned' status to start.`
        );
        err.statusCode = 409;
        throw err;
      }

      // Step D: Validate target report if attached
      if (assignment.report_id) {
        const selectReportSql = `
          SELECT id, status, deleted_at FROM waste_reports WHERE id = $1 FOR UPDATE
        `;
        const reportResult = await client.query(selectReportSql, [assignment.report_id]);

        if (reportResult.rows.length === 0 || reportResult.rows[0].deleted_at !== null) {
          const err = new Error('Associated waste report not found');
          err.statusCode = 404;
          throw err;
        }

        const report = reportResult.rows[0];
        if (report.status !== 'assigned') {
          const err = new Error(
            `Cannot start assignment. Associated report has status '${report.status}', but must be 'assigned'.`
          );
          err.statusCode = 409;
          throw err;
        }
      }

      // Step E: Update assignment to in_progress
      const updateAsnSql = `
        UPDATE collection_assignments
        SET status = 'in_progress', started_at = NOW(), updated_at = NOW()
        WHERE id = $1 AND status = 'assigned'
        RETURNING
          id,
          assignment_code,
          report_id,
          bin_id,
          vehicle_id,
          driver_id,
          assigned_by,
          scheduled_date,
          status,
          notes,
          started_at,
          completed_at,
          created_at,
          updated_at
      `;
      const updateResult = await client.query(updateAsnSql, [assignment.id]);
      if (updateResult.rows.length === 0) {
        const conflictErr = new Error('Concurrent modification of assignment status detected.');
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      const startedAssignment = updateResult.rows[0];

      // Step F: Update report and append status history
      if (assignment.report_id) {
        const updateReportSql = `
          UPDATE waste_reports
          SET status = 'in_progress', updated_at = NOW()
          WHERE id = $1 AND status = 'assigned' AND deleted_at IS NULL
          RETURNING id
        `;
        const reportUpdateResult = await client.query(updateReportSql, [assignment.report_id]);
        if (reportUpdateResult.rows.length === 0) {
          const conflictErr = new Error('Concurrent modification of report status detected.');
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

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
          assignment.report_id,
          'assigned',
          'in_progress',
          actor.id,
          `Collection route started by driver (${assignment.assignment_code})`,
        ]);
      }

      return startedAssignment;
    });

    res.locals.reportId=updatedAssignment.report_id;
    res.status(200).json({
      status: 'success',
      data: updatedAssignment,
    });
  } catch (err) {
    if(err.code==='23505')return res.status(409).json({message:'This vehicle or operator is already collecting another assignment.'});
    next(err);
  }
}

/**
 * Complete an assignment.
 * Transition: in_progress -> completed.
 * Requires after_photo_url. Inserts a 1-to-1 collection_records row with verification_status = 'pending'.
 * Associated waste report remains in_progress until supervisor-verification workflow.
 */
export async function completeAssignment(req, res, next) {
  try {
    const { id } = req.params;

    // 1. Validate ID format
    if (!isValidUUID(id)) {
      const err = new Error('Invalid assignment ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 2. Authentication check
    const actor = req.user;
    if (!actor || !actor.id || !isValidUUID(actor.id)) {
      const authErr = new Error('Authentication required. Valid authenticated credentials are required.');
      authErr.statusCode = 401;
      return next(authErr);
    }

    // 3. Body validation
    const {
      after_photo_url,
      weight_collected_kg,
      driver_notes,
    } = req.body || {};

    if (typeof after_photo_url !== 'string' || after_photo_url.trim().length === 0) {
      const err = new Error('after_photo_url is required as proof of collection.');
      err.statusCode = 400;
      return next(err);
    }

    const trimmedAfterPhoto = after_photo_url.trim();
    const digest=await verifyObject(trimmedAfterPhoto,actor.id,id);


    let parsedWeight = null;
    if (weight_collected_kg !== undefined && weight_collected_kg !== null) {
      const num = Number(weight_collected_kg);
      if (typeof weight_collected_kg === 'boolean' || Number.isNaN(num) || num < 0 || num > 999999.99) {
        const err = new Error('weight_collected_kg must be a non-negative number up to 999999.99.');
        err.statusCode = 400;
        return next(err);
      }
      parsedWeight = num;
    }

    const trimmedDriverNotes = typeof driver_notes === 'string' && driver_notes.trim().length > 0
      ? driver_notes.trim()
      : null;

    // 4. Atomic transaction
    const completedResult = await withTransaction(async (client) => {
      // Step A: Lock assignment row
      const selectAsnSql = `
        SELECT id, assignment_code, report_id, bin_id, vehicle_id, driver_id, status FROM collection_assignments WHERE id = $1 FOR UPDATE
      `;
      const asnResult = await client.query(selectAsnSql, [id]);

      if (asnResult.rows.length === 0) {
        const err = new Error('Collection assignment not found');
        err.statusCode = 404;
        throw err;
      }

      const assignment = asnResult.rows[0];

      // Step B: Authorization verification
      if (actor.role === 'citizen' || actor.is_active === false) {
        const err = new Error('Forbidden. You are not authorized to complete this assignment.');
        err.statusCode = 403;
        throw err;
      }

      const isAssignedDriver = actor.id === assignment.driver_id;
      let isStaff = actor.role === 'supervisor' || actor.role === 'admin';

      if (!isAssignedDriver) {
        const profileResult = await client.query(
          'SELECT id, role, is_active FROM profiles WHERE id = $1',
          [actor.id]
        );
        if (profileResult.rows.length > 0 && profileResult.rows[0].is_active) {
          const role = profileResult.rows[0].role;
          isStaff = role === 'supervisor' || role === 'admin';
        } else {
          isStaff = false;
        }
      }

      if (!isAssignedDriver && !isStaff) {
        const err = new Error('Forbidden. You are not authorized to complete this assignment.');
        err.statusCode = 403;
        throw err;
      }

      // Step C: Validate status is in_progress
      if (assignment.status !== 'in_progress') {
        const err = new Error(
          `Cannot complete assignment with status '${assignment.status}'. Assignments must be in 'in_progress' status to complete.`
        );
        err.statusCode = 409;
        throw err;
      }

      // Step D: Insert collection_records
      const insertRecordSql = `
        INSERT INTO collection_records (
          assignment_id,
          weight_collected_kg,
          before_photo_url,
          after_photo_url,
          driver_notes,
          collected_at,
          verification_status,submitted_by,after_photo_sha256
        )
        VALUES ($1, $2, (SELECT photo_url FROM waste_reports WHERE id=$3), $4, $5, NOW(), 'pending',$6,$7)
        RETURNING
          id,
          assignment_id,
          weight_collected_kg,
          before_photo_url,
          after_photo_url,
          driver_notes,
          collected_at,
          verified_by,
          verification_status,
          supervisor_notes,
          verified_at,
          created_at
      `;
      const recordResult = await client.query(insertRecordSql, [
        assignment.id,
        parsedWeight,
        assignment.report_id,
        trimmedAfterPhoto,
        trimmedDriverNotes,actor.id,digest,
      ]);
      const record = recordResult.rows[0];

      // Step E: Update assignment status to completed
      const updateAsnSql = `
        UPDATE collection_assignments
        SET status = 'completed', completed_at = NOW(), updated_at = NOW()
        WHERE id = $1 AND status = 'in_progress'
        RETURNING
          id,
          assignment_code,
          report_id,
          bin_id,
          vehicle_id,
          driver_id,
          assigned_by,
          scheduled_date,
          status,
          notes,
          started_at,
          completed_at,
          created_at,
          updated_at
      `;
      const updateResult = await client.query(updateAsnSql, [assignment.id]);
      if (updateResult.rows.length === 0) {
        const conflictErr = new Error('Concurrent modification of assignment status detected.');
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      const completedAssignment = updateResult.rows[0];

      return {
        ...completedAssignment,
        collection_record: record,
      };
    });

    res.locals.reportId=completedResult.report_id;
    res.status(200).json({
      status: 'success',
      data: completedResult,
    });
  } catch (err) {
    if (err.code === '23505' && (err.constraint?.includes('assignment_id') || err.message?.includes('collection_records_assignment_id_key'))) {
      const conflictErr = new Error('A collection record has already been submitted for this assignment.');
      conflictErr.statusCode = 409;
      return next(conflictErr);
    }

    next(err);
  }
}

