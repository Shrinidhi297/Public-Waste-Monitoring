import 'dotenv/config';
import { getPool, closePool, withTransaction } from '../src/config/database.js';
import { createNotification } from '../src/services/notifications.js';

/**
 * Execute SLA escalation scan across all active reports.
 * Identifies reports that passed their sla_deadline without being resolved,
 * flags them as escalated, and dispatches high-priority notifications.
 *
 * @param {Object} [options]
 * @param {boolean} [options.dryRun=false]
 * @param {Function} [options.dbQuery] - Optional mock query for testing
 * @returns {Promise<{ scanned: number, escalated: number }>}
 */
export async function runSlaEscalationJob(options = {}) {
  const { dryRun = false, dbQuery } = options;

  const runWithDb = async (queryFn) => {
    // 1. Find overdue, unescalated reports
    const overdueSql = `
      SELECT
        wr.id,
        wr.report_number,
        wr.ward_id,
        wr.priority,
        wr.sla_deadline,
        wr.created_at,
        w.name AS ward_name
      FROM waste_reports wr
      LEFT JOIN wards w ON wr.ward_id = w.id
      WHERE wr.deleted_at IS NULL
        AND wr.status NOT IN ('resolved', 'rejected')
        AND wr.is_escalated = FALSE
        AND wr.sla_deadline IS NOT NULL
        AND wr.sla_deadline < NOW()
      ORDER BY wr.sla_deadline ASC
    `;

    const overdueResult = await queryFn(overdueSql);
    const overdueReports = overdueResult.rows || [];

    if (overdueReports.length === 0 || dryRun) {
      return {
        scanned: overdueReports.length,
        escalated: 0,
      };
    }

    let escalatedCount = 0;

    for (const report of overdueReports) {
      // Mark as escalated
      await queryFn(
        `UPDATE waste_reports
         SET is_escalated = TRUE,
             escalated_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [report.id]
      );

      // Identify assigned ward personnel
      const supResult = await queryFn(
        `SELECT supervisor_id
         FROM supervisor_ward_assignments
         WHERE ward_id = $1`,
        [report.ward_id]
      );

      const recipientIds = supResult.rows.map((r) => r.supervisor_id);

      // If no assigned ward personnel, fall back to active admins
      if (recipientIds.length === 0) {
        const adminResult = await queryFn(
          `SELECT id FROM profiles WHERE role = 'admin' AND is_active = TRUE`
        );
        for (const adm of adminResult.rows) {
          recipientIds.push(adm.id);
        }
      }

      // Dispatch escalation notifications
      for (const recipientId of recipientIds) {
        try {
          await createNotification(
            { query: queryFn },
            {
              recipient_id: recipientId,
              recipient_role: 'admin',
              report_id: report.id,
              title: `SLA Escalation: ${report.report_number}`,
              message: `Report ${report.report_number} in ward "${report.ward_name || report.ward_id}" has exceeded its SLA resolution deadline. Immediate action is required.`,
              type: 'system',
              entity_type: 'waste_report',
              entity_id: report.id,
            }
          );
        } catch (notifErr) {
          // Failure to send notification should not abort the escalation transaction
          console.error(`Failed to dispatch escalation notification for report ${report.id}:`, notifErr.message);
        }
      }

      escalatedCount++;
    }

    return {
      scanned: overdueReports.length,
      escalated: escalatedCount,
    };
  };

  if (dbQuery) {
    return await runWithDb(dbQuery);
  }

  return await withTransaction(async (client) => {
    return await runWithDb(client.query.bind(client));
  });
}

// Direct CLI invocation
if (process.argv[1] && process.argv[1].endsWith('sla-escalation-job.js')) {
  console.log('[SLA Job] Starting SLA deadline escalation scan...');
  runSlaEscalationJob()
    .then((stats) => {
      console.log(`[SLA Job] Completed. Scanned: ${stats.scanned}, Escalated: ${stats.escalated}`);
      return closePool();
    })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[SLA Job] Error running escalation job:', err);
      process.exit(1);
    });
}
