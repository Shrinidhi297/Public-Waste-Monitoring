// Shared ward authorization service for Supabase Edge Functions

import type { DbClient } from './db.ts';
import type { AuthenticatedProfile } from './auth.ts';

export async function resolveCollectionWard(
  client: DbClient,
  assignment: { id: string; report_id?: string | null; bin_id?: string | null }
): Promise<{ wardId: string; report: any | null; bin: any | null }> {
  let report: any = null;
  let bin: any = null;
  let reportWardId: string | null = null;
  let binWardId: string | null = null;

  if (assignment.report_id) {
    const reportSql = `
      SELECT id, ward_id, status, deleted_at
      FROM waste_reports
      WHERE id = $1
    `;
    const reportResult = await client.query(reportSql, [assignment.report_id]);

    if (reportResult.rows.length === 0 || reportResult.rows[0].deleted_at !== null) {
      const err: any = new Error('Associated waste report not found');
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
      const err: any = new Error('Associated bin not found');
      err.statusCode = 404;
      throw err;
    }

    bin = binResult.rows[0];
    binWardId = bin.ward_id;
  }

  // Dual-target consistency check
  if (reportWardId && binWardId) {
    if (reportWardId !== binWardId) {
      const conflictErr: any = new Error(
        'Inconsistent assignment targets: Associated report and bin belong to different wards.'
      );
      conflictErr.statusCode = 409;
      throw conflictErr;
    }
  }

  const resolvedWardId = reportWardId || binWardId;
  if (!resolvedWardId) {
    const err: any = new Error('Cannot determine ward for collection assignment: Missing report and bin targets.');
    err.statusCode = 409;
    throw err;
  }

  return {
    wardId: resolvedWardId,
    report,
    bin,
  };
}

export async function isActorAuthorizedForWard(
  client: DbClient,
  actor: { id: string; role: string; is_active: boolean },
  wardId: string
): Promise<boolean> {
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

export async function getSupervisorWardIds(
  client: DbClient,
  supervisorId: string
): Promise<string[]> {
  const sql = `
    SELECT ward_id
    FROM supervisor_ward_assignments
    WHERE supervisor_id = $1
  `;
  const result = await client.query(sql, [supervisorId]);
  return result.rows.map((row) => row.ward_id);
}
