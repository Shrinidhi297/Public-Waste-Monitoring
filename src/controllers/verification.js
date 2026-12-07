import { query, withTransaction } from '../config/database.js';
import {
  resolveCollectionWard,
  assertActorAuthorizedForWard,
} from '../services/wardAuthorization.js';
import { dispatchRoleNotification } from '../services/notifications.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUUID(id) {
  return typeof id === 'string' && UUID_REGEX.test(id.trim());
}

/**
 * Get the pending collection verification queue with pagination, filtering, and ward-level authorization.
 * - Active supervisors: can only view pending collections for wards explicitly assigned to them.
 * - Active admins: have global access across all wards.
 * - Non-staff roles: rejected with 403 Forbidden.
 */
export async function getPendingVerifications(req, res, next) {
  try {
    const {
      page: rawPage = '1',
      limit: rawLimit = '20',
      assignment_id,
      driver_id,
      vehicle_id,
      ward_id,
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

    // 1. Authentication check
    const actor = req.user;
    if (!actor || !actor.id || !isValidUUID(actor.id)) {
      const authErr = new Error('Authentication required. Valid authenticated credentials are required.');
      authErr.statusCode = 401;
      return next(authErr);
    }

    // 2. Authoritative role & active status verification from database
    const profileResult = await query(
      'SELECT id, role, is_active FROM profiles WHERE id = $1',
      [actor.id]
    );

    if (
      profileResult.rows.length === 0 ||
      !profileResult.rows[0].is_active ||
      !['supervisor', 'admin'].includes(profileResult.rows[0].role)
    ) {
      const err = new Error('Forbidden. Only authorized supervisors and admins can verify collection records.');
      err.statusCode = 403;
      return next(err);
    }

    const dbActor = profileResult.rows[0];

    const conditions = [
      "cr.verification_status = 'pending'",
      '(a.report_id IS NULL OR r.id IS NOT NULL)',
      '(a.report_id IS NULL OR a.bin_id IS NULL OR r.ward_id = b.ward_id)',
    ];
    const params = [];
    let paramIdx = 1;

    // Ward Authorization Predicate:
    // Supervisors can ONLY access records in wards explicitly assigned to them.
    // Admins retain global access across all wards.
    if (dbActor.role === 'supervisor') {
      conditions.push(`EXISTS (
        SELECT 1 FROM supervisor_ward_assignments swa
        WHERE swa.supervisor_id = $${paramIdx++}
          AND swa.ward_id = COALESCE(r.ward_id, b.ward_id)
      )`);
      params.push(dbActor.id);
    }

    if (ward_id) {
      if (!isValidUUID(ward_id)) {
        const err = new Error('Invalid ward_id filter. Expected a valid UUID.');
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`COALESCE(r.ward_id, b.ward_id) = $${paramIdx++}`);
      params.push(ward_id);
    }

    if (assignment_id) {
      if (!isValidUUID(assignment_id)) {
        const err = new Error('Invalid assignment_id filter. Expected a valid UUID.');
        err.statusCode = 400;
        return next(err);
      }
      conditions.push(`cr.assignment_id = $${paramIdx++}`);
      params.push(assignment_id);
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

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    // Identical tables and predicates for countSql and dataSql
    const countSql = `
      SELECT COUNT(*)::int AS total
      FROM collection_records cr
      JOIN collection_assignments a ON cr.assignment_id = a.id
      LEFT JOIN waste_reports r ON a.report_id = r.id AND r.deleted_at IS NULL
      LEFT JOIN bins b ON a.bin_id = b.id
      ${whereClause}
    `;
    const countResult = await query(countSql, params);
    const total = countResult.rows[0]?.total ?? 0;

    const offset = (page - 1) * limit;
    const dataParams = [...params, limit, offset];
    const dataSql = `
      SELECT
        cr.id,
        cr.assignment_id,
        cr.weight_collected_kg,
        cr.before_photo_url,
        cr.after_photo_url,
        cr.driver_notes,
        cr.collected_at,
        cr.verification_status,
        cr.created_at,
        COALESCE(r.ward_id, b.ward_id) AS ward_id,
        w.ward_number,
        w.name AS ward_name,
        a.assignment_code,
        a.status AS assignment_status,
        a.scheduled_date,
        a.driver_id,
        p_drv.full_name AS driver_name,
        a.vehicle_id,
        v.vehicle_number,
        v.vehicle_type,
        a.report_id,
        r.report_number,
        r.status AS report_status,
        r.address_description AS report_address,
        a.bin_id,
        b.bin_code,
        b.address_description AS bin_address
      FROM collection_records cr
      JOIN collection_assignments a ON cr.assignment_id = a.id
      LEFT JOIN waste_reports r ON a.report_id = r.id AND r.deleted_at IS NULL
      LEFT JOIN bins b ON a.bin_id = b.id
      LEFT JOIN wards w ON w.id = COALESCE(r.ward_id, b.ward_id)
      LEFT JOIN profiles p_drv ON a.driver_id = p_drv.id
      LEFT JOIN collection_vehicles v ON a.vehicle_id = v.id
      ${whereClause}
      ORDER BY cr.collected_at ASC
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
 * Approve a collection record.
 * Transition: verification_status pending -> approved.
 * Ward-level authorization enforced: supervisors can only approve records in their assigned wards.
 * If report-linked: atomically transitions waste_reports from in_progress -> resolved,
 * sets resolved_at, and writes to report_status_history.
 */
export async function approveVerification(req, res, next) {
  try {
    const { recordId } = req.params;

    // 1. Validate UUID format
    if (!isValidUUID(recordId)) {
      const err = new Error('Invalid record ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    // 2. Authentication & Authorization check
    const actor = req.user;
    if (!actor || !actor.id || !isValidUUID(actor.id)) {
      const authErr = new Error('Authentication required. Valid authenticated credentials are required.');
      authErr.statusCode = 401;
      return next(authErr);
    }

    const { notes, supervisor_notes } = req.body || {};
    const supervisorRemarks = typeof supervisor_notes === 'string' && supervisor_notes.trim().length > 0
      ? supervisor_notes.trim()
      : (typeof notes === 'string' && notes.trim().length > 0 ? notes.trim() : null);

    // 3. Multi-table atomic transaction
    const approvedRecord = await withTransaction(async (client) => {
      // Step A: Authoritative database role verification for actor
      const profileResult = await client.query(
        'SELECT id, role, is_active FROM profiles WHERE id = $1',
        [actor.id]
      );
      if (
        profileResult.rows.length === 0 ||
        !profileResult.rows[0].is_active ||
        !['supervisor', 'admin'].includes(profileResult.rows[0].role)
      ) {
        const err = new Error('Forbidden. Only authorized supervisors and admins can verify collection records.');
        err.statusCode = 403;
        throw err;
      }

      const dbActor = profileResult.rows[0];

      // Step B: Lock collection record and join assignment
      const selectRecordSql = `
        SELECT
          cr.id,
          cr.assignment_id,
          cr.verification_status,
          a.id AS assignment_pk,
          a.status AS assignment_status,
          a.report_id,
          a.bin_id,
          a.assignment_code
        FROM collection_records cr
        JOIN collection_assignments a ON cr.assignment_id = a.id
        WHERE cr.id = $1
        FOR UPDATE
      `;
      const recordResult = await client.query(selectRecordSql, [recordId]);

      if (recordResult.rows.length === 0) {
        const err = new Error('Collection record not found');
        err.statusCode = 404;
        throw err;
      }

      const record = recordResult.rows[0];

      // Step C: Resolve collection's ward and enforce ward-level authorization
      const { wardId } = await resolveCollectionWard(client, record);
      await assertActorAuthorizedForWard(client, dbActor, wardId);

      // Step D: Validate pending status and completed assignment
      if (record.verification_status !== 'pending') {
        const err = new Error(
          `Cannot approve collection record with status '${record.verification_status}'. Only pending records can be approved.`
        );
        err.statusCode = 409;
        throw err;
      }

      if (record.assignment_status !== 'completed') {
        const err = new Error(
          `Associated assignment is not in completed state (current status: ${record.assignment_status}).`
        );
        err.statusCode = 409;
        throw err;
      }

      // Step E: If report attached, lock report FOR UPDATE, verify in_progress, update to resolved and insert audit entry
      if (record.report_id) {
        const selectReportSql = `
          SELECT id, status, deleted_at FROM waste_reports WHERE id = $1 FOR UPDATE
        `;
        const reportResult = await client.query(selectReportSql, [record.report_id]);

        if (reportResult.rows.length === 0 || reportResult.rows[0].deleted_at !== null) {
          const err = new Error('Associated waste report not found');
          err.statusCode = 404;
          throw err;
        }

        const report = reportResult.rows[0];
        if (report.status !== 'in_progress') {
          const err = new Error(
            `Cannot resolve report with status '${report.status}'. Associated report must be in 'in_progress' status.`
          );
          err.statusCode = 409;
          throw err;
        }

        const updateReportSql = `
          UPDATE waste_reports
          SET status = 'resolved', resolved_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND status = 'in_progress' AND deleted_at IS NULL
          RETURNING id
        `;
        const updateReportResult = await client.query(updateReportSql, [record.report_id]);
        if (updateReportResult.rows.length === 0) {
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
          record.report_id,
          'in_progress',
          'resolved',
          dbActor.id,
          supervisorRemarks || `Collection verified and approved by supervisor (${record.assignment_code})`,
        ]);
      }

      // Step F: Update collection record to approved
      const updateRecordSql = `
        UPDATE collection_records
        SET verification_status = 'approved',
            verified_by = $1,
            verified_at = NOW(),
            supervisor_notes = COALESCE($2, supervisor_notes)
        WHERE id = $3 AND verification_status = 'pending'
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
      const updateResult = await client.query(updateRecordSql, [
        dbActor.id,
        supervisorRemarks,
        recordId,
      ]);

      if (updateResult.rows.length === 0) {
        const conflictErr = new Error('Concurrent modification of collection record verification status detected.');
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      return { record: updateResult.rows[0], reportId: record.report_id };
    });

    // Notify ONLY the report creator (if linked) and active Admins
    if (approvedRecord?.reportId) {
      try {
        const repRes = await query(
          'SELECT id, report_number, reporter_id, address_description FROM waste_reports WHERE id = $1',
          [approvedRecord.reportId]
        );
        const rep = repRes.rows[0];
        if (rep?.reporter_id) {
          await dispatchRoleNotification({
            recipientId: rep.reporter_id,
            recipientRole: 'citizen',
            reportId: rep.id,
            title: 'Dustbin Cleaned',
            message: `Your reported dustbin at ${rep.address_description || 'your location'} has been verified clean.`,
            type: 'TASK_COMPLETED',
            isUserCompletion: true,
          });
        }
        const adminProfiles = await query(
          "SELECT id, role FROM profiles WHERE role IN ('admin', 'supervisor') AND is_active = TRUE"
        );
        for (const admin of adminProfiles.rows) {
          await dispatchRoleNotification({
            recipientId: admin.id,
            recipientRole: admin.role,
            reportId: approvedRecord.reportId,
            title: 'Pickup Task Completed',
            message: `Collection verified for report ${rep?.report_number || approvedRecord.reportId}.`,
            type: 'TASK_COMPLETED',
            isUserCompletion: false,
          });
        }
      } catch (notifErr) {
        console.warn('Verification approval notification dispatch failed:', notifErr.message);
      }
    }

    res.status(200).json({
      status: 'success',
      data: approvedRecord.record,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Reject a collection record.
 * Transition: verification_status pending -> rejected.
 * Ward-level authorization enforced: supervisors can only reject records in their assigned wards.
 * Requires non-empty rejection reason stored in supervisor_notes.
 * Does NOT resolve the waste report.
 */
export async function rejectVerification(req, res, next) {
  try {
    const { recordId } = req.params;

    // 1. Validate UUID format
    if (!isValidUUID(recordId)) {
      const err = new Error('Invalid record ID format. Expected a valid UUID.');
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

    // 3. Rejection reason validation (mandatory non-empty string)
    const { reason, supervisor_notes } = req.body || {};
    const rejectionReason = typeof reason === 'string' && reason.trim().length > 0
      ? reason.trim()
      : (typeof supervisor_notes === 'string' && supervisor_notes.trim().length > 0 ? supervisor_notes.trim() : null);

    if (!rejectionReason) {
      const err = new Error('A non-empty rejection reason is required.');
      err.statusCode = 400;
      return next(err);
    }

    // 4. Transaction execution
    const rejectedRecord = await withTransaction(async (client) => {
      // Step A: Authoritative database role verification for actor
      const profileResult = await client.query(
        'SELECT id, role, is_active FROM profiles WHERE id = $1',
        [actor.id]
      );
      if (
        profileResult.rows.length === 0 ||
        !profileResult.rows[0].is_active ||
        !['supervisor', 'admin'].includes(profileResult.rows[0].role)
      ) {
        const err = new Error('Forbidden. Only authorized supervisors and admins can verify collection records.');
        err.statusCode = 403;
        throw err;
      }

      const dbActor = profileResult.rows[0];

      // Step B: Lock collection record and join assignment
      const selectRecordSql = `
        SELECT
          cr.id,
          cr.assignment_id,
          cr.verification_status,
          a.id AS assignment_pk,
          a.status AS assignment_status,
          a.report_id,
          a.bin_id
        FROM collection_records cr
        JOIN collection_assignments a ON cr.assignment_id = a.id
        WHERE cr.id = $1
        FOR UPDATE
      `;
      const recordResult = await client.query(selectRecordSql, [recordId]);

      if (recordResult.rows.length === 0) {
        const err = new Error('Collection record not found');
        err.statusCode = 404;
        throw err;
      }

      const record = recordResult.rows[0];

      // Step C: Resolve collection's ward and enforce ward-level authorization
      const { wardId } = await resolveCollectionWard(client, record);
      await assertActorAuthorizedForWard(client, dbActor, wardId);

      // Step D: Status checks
      if (record.verification_status !== 'pending') {
        const err = new Error(
          `Cannot reject collection record with status '${record.verification_status}'. Only pending records can be rejected.`
        );
        err.statusCode = 409;
        throw err;
      }

      if (record.assignment_status !== 'completed') {
        const err = new Error(
          `Associated assignment is not in completed state (current status: ${record.assignment_status}).`
        );
        err.statusCode = 409;
        throw err;
      }

      // Step E: Update collection record to rejected with supervisor_notes
      const updateRecordSql = `
        UPDATE collection_records
        SET verification_status = 'rejected',
            verified_by = $1,
            verified_at = NOW(),
            supervisor_notes = $2
        WHERE id = $3 AND verification_status = 'pending'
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
      const updateResult = await client.query(updateRecordSql, [
        dbActor.id,
        rejectionReason,
        recordId,
      ]);

      if (updateResult.rows.length === 0) {
        const conflictErr = new Error('Concurrent modification of collection record verification status detected.');
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      // Note: Waste report status remains 'in_progress'. It is NOT resolved.

      return { record: updateResult.rows[0], reportId: record.report_id };
    });

    if (rejectedRecord?.reportId) {
      try {
        const repRes = await query(
          'SELECT id, report_number, reporter_id, address_description FROM waste_reports WHERE id = $1',
          [rejectedRecord.reportId]
        );
        const rep = repRes.rows[0];
        if (rep?.reporter_id) {
          await dispatchRoleNotification({
            recipientId: rep.reporter_id,
            recipientRole: 'citizen',
            reportId: rep.id,
            title: 'Collection Proof Rejected',
            message: `Collection proof for ${rep.address_description || 'your report'} was rejected and reassigned.`,
            type: 'report_update',
            isUserCompletion: false,
          });
        }
        const adminProfiles = await query(
          "SELECT id, role FROM profiles WHERE role IN ('admin', 'supervisor') AND is_active = TRUE"
        );
        for (const admin of adminProfiles.rows) {
          await dispatchRoleNotification({
            recipientId: admin.id,
            recipientRole: admin.role,
            reportId: rejectedRecord.reportId,
            title: 'Proof Rejected — Reassigned',
            message: `Collection proof rejected for report ${rep?.report_number || rejectedRecord.reportId}.`,
            type: 'report_update',
            isUserCompletion: false,
          });
        }
      } catch (notifErr) {
        console.warn('Verification rejection notification dispatch failed:', notifErr.message);
      }
    }

    res.status(200).json({
      status: 'success',
      data: rejectedRecord.record,
    });
  } catch (err) {
    next(err);
  }
}
