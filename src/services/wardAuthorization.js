import { query as defaultQuery } from '../config/database.js';

/**
 * Resolves the operational ward for a collection assignment.
 * Supports report-linked, bin-only, and dual-target assignments.
 *
 * Rules:
 * - If report-linked: resolves ward from waste_reports.ward_id.
 *   Fails if the report is missing or soft-deleted (404).
 * - If bin-only: resolves ward from bins.ward_id.
 *   Fails if the bin is missing (404).
 * - If dual-target (both report and bin):
 *   Confirms both belong to the exact same ward. If inconsistent, fails closed (409 Conflict).
 *
 * @param {import('pg').PoolClient | { query: Function }} client
 * @param {{ id: string, report_id?: string | null, bin_id?: string | null }} assignment
 * @returns {Promise<{ wardId: string, report: any | null, bin: any | null }>}
 */
export async function resolveCollectionWard(client, assignment) {
  let report = null;
  let bin = null;
  let reportWardId = null;
  let binWardId = null;

  if (assignment.report_id) {
    const reportSql = `
      SELECT id, ward_id, status, deleted_at
      FROM waste_reports
      WHERE id = $1
    `;
    const reportResult = await client.query(reportSql, [assignment.report_id]);

    if (reportResult.rows.length === 0 || reportResult.rows[0].deleted_at !== null) {
      const err = new Error('Associated waste report not found');
      err.statusCode = 404;
      throw err;
    }

    report = reportResult.rows[0];
    reportWardId = report.ward_id;
  }

  if (assignment.bin_id) {
    const binSql = `
      SELECT id, ward_id, status
      FROM bins
      WHERE id = $1
    `;
    const binResult = await client.query(binSql, [assignment.bin_id]);

    if (binResult.rows.length === 0) {
      const err = new Error('Associated bin not found');
      err.statusCode = 404;
      throw err;
    }

    bin = binResult.rows[0];
    binWardId = bin.ward_id;
  }

  // Dual-target consistency check
  if (reportWardId && binWardId) {
    if (reportWardId !== binWardId) {
      const conflictErr = new Error(
        'Inconsistent assignment targets: Associated report and bin belong to different wards.'
      );
      conflictErr.statusCode = 409;
      throw conflictErr;
    }
  }

  const resolvedWardId = reportWardId || binWardId;
  if (!resolvedWardId) {
    const err = new Error('Cannot determine ward for collection assignment: Missing report and bin targets.');
    err.statusCode = 409;
    throw err;
  }

  return {
    wardId: resolvedWardId,
    report,
    bin,
  };
}

/**
 * Check if an actor is authorized for a given ward.
 * - Admin: authorized for all wards (provided account is active).
 * - Supervisor: authorized only if an explicit assignment exists in supervisor_ward_assignments.
 * - Other roles: unauthorized (false).
 *
 * @param {import('pg').PoolClient | { query: Function }} client
 * @param {{ id: string, role: string, is_active: boolean }} actor
 * @param {string} wardId
 * @returns {Promise<boolean>}
 */
export async function isActorAuthorizedForWard(client, actor, wardId) {
  if (!actor || !actor.id || !actor.is_active) {
    return false;
  }

  if (actor.role === 'admin') {
    return true;
  }

  if (actor.role === 'supervisor') {
    if (!wardId) return false;
    const checkSql = `
      SELECT 1
      FROM supervisor_ward_assignments
      WHERE supervisor_id = $1 AND ward_id = $2
      LIMIT 1
    `;
    const result = await client.query(checkSql, [actor.id, wardId]);
    return result.rows.length > 0;
  }

  return false;
}

/**
 * Asserts that an actor is authorized for a given ward; throws HTTP 403 if not.
 *
 * @param {import('pg').PoolClient | { query: Function }} client
 * @param {{ id: string, role: string, is_active: boolean }} actor
 * @param {string} wardId
 */
export async function assertActorAuthorizedForWard(client, actor, wardId) {
  if (!actor || !actor.id) {
    const err = new Error('Authentication required. Valid authenticated credentials are required.');
    err.statusCode = 401;
    throw err;
  }

  if (!actor.is_active) {
    const err = new Error('Forbidden. User profile is inactive.');
    err.statusCode = 403;
    throw err;
  }

  if (!['admin', 'supervisor'].includes(actor.role)) {
    const err = new Error('Forbidden. Only authorized supervisors and admins can verify collection records.');
    err.statusCode = 403;
    throw err;
  }

  const authorized = await isActorAuthorizedForWard(client, actor, wardId);
  if (!authorized) {
    const err = new Error('Forbidden. You are not authorized to verify collection records for this ward.');
    err.statusCode = 403;
    throw err;
  }
}

/**
 * Retrieves the list of ward IDs assigned to a supervisor.
 *
 * @param {import('pg').PoolClient | { query: Function }} [client=defaultQuery]
 * @param {string} supervisorId
 * @returns {Promise<string[]>}
 */
export async function getSupervisorWardIds(client = defaultQuery, supervisorId) {
  const sql = `
    SELECT ward_id
    FROM supervisor_ward_assignments
    WHERE supervisor_id = $1
  `;
  const result = await client.query(sql, [supervisorId]);
  return result.rows.map((row) => row.ward_id);
}
