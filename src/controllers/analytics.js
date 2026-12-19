import { query } from '../config/database.js';
import { getSupervisorWardIds } from '../services/wardAuthorization.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUUID(id) {
  return typeof id === 'string' && UUID_REGEX.test(id.trim());
}

/**
 * GET /api/v1/analytics/overview
 * High-level system dashboard analytics scoped by role (Admin: system-wide, Supervisor: assigned wards).
 */
export async function getOverviewAnalytics(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id || !isValidUUID(actor.id)) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    if (!['admin', 'supervisor'].includes(actor.role)) {
      const err = new Error('Forbidden. Dashboard analytics require supervisor or admin permissions.');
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
            reports_summary: {
              total: 0,
              submitted: 0,
              verified: 0,
              assigned: 0,
              in_progress: 0,
              resolved: 0,
              rejected: 0,
              resolution_rate_percent: 0,
            },
            collections_summary: {
              total_records: 0,
              approved_records: 0,
              rejected_records: 0,
              pending_records: 0,
              total_weight_kg: 0,
            },
            ward_breakdown: [],
            active_personnel: {
              active_drivers: 0,
              active_supervisors: 0,
            },
          },
        });
      }
    }

    // 1. Report Status Summary
    let reportSql = `
      SELECT
        status,
        COUNT(*)::int AS count
      FROM waste_reports
      WHERE deleted_at IS NULL
    `;
    const reportParams = [];
    if (scopedWardIds) {
      reportSql += ' AND ward_id = ANY($1)';
      reportParams.push(scopedWardIds);
    }
    reportSql += ' GROUP BY status';

    const reportResult = await query(reportSql, reportParams);

    const counts = {
      submitted: 0,
      verified: 0,
      assigned: 0,
      in_progress: 0,
      resolved: 0,
      rejected: 0,
    };

    let totalReports = 0;
    for (const row of reportResult.rows) {
      if (counts[row.status] !== undefined) {
        counts[row.status] = row.count;
      }
      totalReports += row.count;
    }

    const eligible=totalReports-(counts.rejected||0);
    const resolutionRate = eligible > 0
      ? Number(((counts.resolved / eligible) * 100).toFixed(1))
      : 0;

    // 2. Collection Records Summary
    let collectionSql = `
      SELECT
        cr.verification_status,
        COUNT(cr.id)::int AS count,
        COALESCE(SUM(cr.weight_collected_kg), 0)::numeric(10,2) AS weight
      FROM collection_records cr
      JOIN collection_assignments ca ON cr.assignment_id = ca.id
      LEFT JOIN waste_reports wr ON ca.report_id = wr.id
      LEFT JOIN bins b ON ca.bin_id = b.id
    `;
    const collectionParams = [];
    if (scopedWardIds) {
      collectionSql += ' WHERE (wr.ward_id = ANY($1) OR b.ward_id = ANY($1))';
      collectionParams.push(scopedWardIds);
    }
    collectionSql += ' GROUP BY cr.verification_status';

    const collectionResult = await query(collectionSql, collectionParams);

    let totalRecords = 0;
    let approvedRecords = 0;
    let rejectedRecords = 0;
    let pendingRecords = 0;
    let totalWeight = 0;

    for (const row of collectionResult.rows) {
      const c = row.count;
      totalRecords += c;
      totalWeight += parseFloat(row.weight || 0);

      if (row.verification_status === 'approved') approvedRecords = c;
      if (row.verification_status === 'rejected') rejectedRecords = c;
      if (row.verification_status === 'pending') pendingRecords = c;
    }

    // 3. Ward Breakdown
    let wardSql = `
      SELECT
        w.id AS ward_id,
        w.ward_number,
        w.name AS ward_name,
        COUNT(wr.id)::int AS total_reports,
        COUNT(wr.id) FILTER (WHERE wr.status = 'resolved')::int AS resolved_reports,
        COUNT(wr.id) FILTER (WHERE wr.status IN ('submitted', 'verified', 'assigned', 'in_progress'))::int AS active_reports
      FROM wards w
      LEFT JOIN waste_reports wr ON w.id = wr.ward_id AND wr.deleted_at IS NULL
    `;
    const wardParams = [];
    if (scopedWardIds) {
      wardSql += ' WHERE w.id = ANY($1)';
      wardParams.push(scopedWardIds);
    }
    wardSql += ' GROUP BY w.id, w.ward_number, w.name ORDER BY w.ward_number ASC';

    const wardResult = await query(wardSql, wardParams);

    // 4. Active Personnel Count (Drivers, Supervisors, and Admins)
    let personnel = { active_drivers: 0, active_supervisors: 0, active_admins: 0 };
    if (actor.role === 'admin') {
      const pResult = await query(`
        SELECT role, COUNT(*)::int AS count
        FROM profiles
        WHERE is_active = TRUE AND role IN ('driver', 'supervisor', 'admin')
        GROUP BY role
      `);
      for (const r of pResult.rows) {
        if (r.role === 'driver') personnel.active_drivers = r.count;
        if (r.role === 'supervisor') personnel.active_supervisors = r.count;
        if (r.role === 'admin') personnel.active_admins = r.count;
      }
    }

    res.status(200).json({
      status: 'success',
      data: {
        reports_summary: {
          total: totalReports,
          ...counts,
          resolution_rate_percent: resolutionRate,
        },
        collections_summary: {
          total_records: totalRecords,
          approved_records: approvedRecords,
          rejected_records: rejectedRecords,
          pending_records: pendingRecords,
          total_weight_kg: Number(totalWeight.toFixed(2)),
        },
        ward_breakdown: wardResult.rows,
        active_personnel: personnel,
        definitions: {
          resolution_rate_percent:
            'Resolved reports divided by eligible non-rejected, non-deleted reports, times 100.',
          total_weight_kg:
            'Sum of recorded weight_collected_kg across collection_records (all verification statuses).',
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export const getAnalyticsOverview = getOverviewAnalytics;

/**
 * GET /api/v1/analytics/hotspots
 * Spatial clustering of waste reports over recent days to detect recurring accumulation hotspots.
 */
export async function getHotspotAnalytics(req, res, next) {
  try {
    let days = parseInt(req.query.days, 10);
    if (isNaN(days) || days < 1) days = 30;
    if (days > 180) days = 180;

    const sql = `
      SELECT
        ROUND(latitude, 3) AS latitude,
        ROUND(longitude, 3) AS longitude,
        COUNT(*)::int AS report_count,
        MAX(ward_id) AS ward_id,
        CASE
          WHEN COUNT(*) >= 10 THEN 'critical'
          WHEN COUNT(*) >= 5 THEN 'high'
          WHEN COUNT(*) >= 2 THEN 'moderate'
          ELSE 'low'
        END AS severity
      FROM waste_reports
      WHERE deleted_at IS NULL
        AND created_at >= NOW() - ($1 || ' days')::interval
      GROUP BY ROUND(latitude, 3), ROUND(longitude, 3)
      HAVING COUNT(*) >= 1
      ORDER BY report_count DESC
      LIMIT 100
    `;

    const result = await query(sql, [days]);

    res.status(200).json({
      status: 'success',
      data: {
        lookback_days: days,
        hotspots: result.rows,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/analytics/ward-cleanliness
 * Calculate composite cleanliness index (0 - 100) and grade per ward.
 */
export async function getWardCleanliness(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    if (!['admin', 'supervisor'].includes(actor.role)) {
      const err = new Error('Forbidden. Cleanliness analytics require supervisor or admin permissions.');
      err.statusCode = 403;
      return next(err);
    }

    let scopedWardIds = null;
    if (actor.role === 'supervisor') {
      scopedWardIds = await getSupervisorWardIds({ query }, actor.id);
      if (scopedWardIds.length === 0) {
        return res.status(200).json({
          status: 'success',
          data: { wards: [] },
        });
      }
    }

    let sql = `
      SELECT
        w.id AS ward_id,
        w.ward_number,
        w.name AS ward_name,
        COUNT(wr.id)::int AS total_reports,
        COUNT(wr.id) FILTER (WHERE wr.status = 'resolved')::int AS resolved_reports,
        COUNT(wr.id) FILTER (WHERE wr.status IN ('submitted', 'verified', 'assigned', 'in_progress'))::int AS active_reports,
        COUNT(wr.id) FILTER (WHERE wr.is_escalated = TRUE)::int AS escalated_reports,
        COALESCE(AVG(rf.rating), 0)::numeric(3, 2) AS avg_feedback_rating
      FROM wards w
      LEFT JOIN waste_reports wr ON w.id = wr.ward_id AND wr.deleted_at IS NULL AND wr.status<>'rejected'
      LEFT JOIN report_feedback rf ON wr.id = rf.report_id AND rf.cycle=wr.reopened_count AND wr.status='resolved'
    `;
    const params = [];
    if (scopedWardIds) {
      sql += ' WHERE w.id = ANY($1)';
      params.push(scopedWardIds);
    }
    sql += ' GROUP BY w.id, w.ward_number, w.name ORDER BY w.ward_number ASC';

    const result = await query(sql, params);

    const wards = result.rows.map((row) => {
      const total = row.total_reports;
      const resolved = row.resolved_reports;
      const escalated = row.escalated_reports;
      const feedback = parseFloat(row.avg_feedback_rating) || 0;

      // 1. Resolution rate score (0 - 40 points)
      const resRate = total > 0 ? resolved / total : 0;
      const resScore = resRate * 40;

      // 2. SLA compliance score (0 - 30 points)
      const slaRate = total > 0 ? (total - escalated) / total : 0;
      const slaScore = Math.max(0, slaRate * 30);

      // 3. Citizen satisfaction score (0 - 30 points). Omit unmeasured satisfaction from the denominator.
      const satScore = (feedback / 5) * 30;

      const cleanlinessScore = Number(((resScore + slaScore + satScore) * 100 / (feedback ? 100 : 70)).toFixed(1));

      let grade = 'D';
      if (cleanlinessScore >= 90) grade = 'A';
      else if (cleanlinessScore >= 75) grade = 'B';
      else if (cleanlinessScore >= 60) grade = 'C';

      return {
        ward_id: row.ward_id,
        ward_number: row.ward_number,
        ward_name: row.ward_name,
        total_reports: total,
        resolved_reports: resolved,
        active_reports: row.active_reports,
        escalated_reports: escalated,
        avg_feedback_rating: feedback||null,
        cleanliness_score: total ? cleanlinessScore : null,
        cleanliness_grade: total ? grade : null,
      };
    });

    res.status(200).json({
      status: 'success',
      data: {
        wards,
        definitions: {
          cleanliness_score:
            'Composite index (0-100): 40% resolution rate + 30% non-escalated SLA compliance + 30% current-cycle citizen satisfaction. When no ratings exist, the remaining 70 points are rescaled to 100 and avg_feedback_rating is null.',
          empty_ward:
            'Wards with zero non-rejected reports return null cleanliness_score and null cleanliness_grade.',
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/analytics/performance
 * Automated operational performance metrics (resolution turnaround time, driver throughput).
 */
export async function getPerformanceInsights(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    if (!['admin', 'supervisor'].includes(actor.role)) {
      const err = new Error('Forbidden. Performance analytics require supervisor or admin permissions.');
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
            total_reports: 0,
            total_resolved_reports: 0,
            average_resolution_hours: 0,
            escalation_rate_percent: 0,
            reopened_reports_count: 0,
            total_collections_approved: 0,
            total_weight_collected_kg: 0,
            average_satisfaction_rating: 0,
          },
        });
      }
    }

    // 1. Report resolution duration and SLA escalation stats
    let reportSql = `
      SELECT
        COUNT(*)::int AS total_reports,
        COUNT(*) FILTER (WHERE status = 'resolved')::int AS resolved_count,
        COUNT(*) FILTER (WHERE is_escalated = TRUE)::int AS escalated_count,
        COALESCE(SUM(reopened_count), 0)::int AS total_reopened,
        COALESCE(AVG(EXTRACT(EPOCH FROM (resolved_at - created_at))/3600) FILTER (WHERE status = 'resolved'), 0)::numeric(10,2) AS avg_resolution_hours
      FROM waste_reports
      WHERE deleted_at IS NULL
    `;
    const reportParams = [];
    if (scopedWardIds) {
      reportSql += ' AND ward_id = ANY($1)';
      reportParams.push(scopedWardIds);
    }

    const reportRes = await query(reportSql, reportParams);
    const repStats = reportRes.rows[0] || {};

    const total = repStats.total_reports || 0;
    const resolved = repStats.resolved_count || 0;
    const escalated = repStats.escalated_count || 0;
    const escalationRate = total > 0 ? Number(((escalated / total) * 100).toFixed(1)) : 0;

    // 2. Collection weight and verified tasks stats
    let collSql = `
      SELECT
        COUNT(cr.id)::int AS total_collections,
        COALESCE(SUM(cr.weight_collected_kg), 0)::numeric(10,2) AS total_weight_kg
      FROM collection_records cr
      JOIN collection_assignments ca ON cr.assignment_id = ca.id
      LEFT JOIN waste_reports wr ON ca.report_id = wr.id
      LEFT JOIN bins b ON ca.bin_id = b.id
      WHERE cr.verification_status = 'approved'
    `;
    const collParams = [];
    if (scopedWardIds) {
      collSql += ' AND (wr.ward_id = ANY($1) OR b.ward_id = ANY($1))';
      collParams.push(scopedWardIds);
    }
    const collRes = await query(collSql, collParams);
    const collStats = collRes.rows[0] || {};

    // 3. Citizen satisfaction average
    let fbSql = `
      SELECT COALESCE(AVG(rf.rating), 0)::numeric(3,2) AS avg_rating
      FROM report_feedback rf
      JOIN waste_reports wr ON rf.report_id = wr.id AND rf.cycle=wr.reopened_count AND wr.status='resolved' AND wr.deleted_at IS NULL
    `;
    const fbParams = [];
    if (scopedWardIds) {
      fbSql += ' WHERE wr.ward_id = ANY($1)';
      fbParams.push(scopedWardIds);
    }
    const fbRes = await query(fbSql, fbParams);
    const avgSatisfaction = parseFloat(fbRes.rows[0]?.avg_rating || 0);

    res.status(200).json({
      status: 'success',
      data: {
        total_reports: total,
        total_resolved_reports: resolved,
        average_resolution_hours: parseFloat(repStats.avg_resolution_hours) || 0,
        escalation_rate_percent: escalationRate,
        reopened_reports_count: repStats.total_reopened || 0,
        total_collections_approved: collStats.total_collections || 0,
        total_weight_collected_kg: parseFloat(collStats.total_weight_kg) || 0,
        average_satisfaction_rating: avgSatisfaction,
      },
    });
  } catch (err) {
    next(err);
  }
}