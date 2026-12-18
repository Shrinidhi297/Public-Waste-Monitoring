import { Router } from 'express';
import { query, withTransaction } from '../config/database.js';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { signPhotos } from '../controllers/uploads.js';

const router = Router();
const admin = requireRole('admin');
router.get('/reports/board', requireAuth, async (req, res) => {
  // One authorized snapshot feeds the map, HUD counts, queues and history.
  const { rows } = await query(
    `
    SELECT r.id,r.report_number,r.reporter_id,r.ward_id,r.category_id,r.bin_id,r.priority,(SELECT bin_code FROM bins WHERE id=r.bin_id) AS bin_code,
      r.latitude::float,r.longitude::float,r.address_description,r.description,r.photo_url,
      r.status,r.created_at,r.updated_at,r.resolved_at,w.name AS ward_name,k.name AS category_name,
      a.id AS assignment_id,a.driver_id,p.full_name AS driver_name,a.status AS assignment_status,
      c.id AS record_id,c.verification_status,c.after_photo_url AS proof_photo_url,
      c.driver_notes AS proof_notes,c.collected_at AS proof_submitted_at,c.verified_at,c.supervisor_notes AS verification_notes,
      workflow_stage(r.status,c.verification_status) AS ui_state,
      r.sla_deadline,r.is_escalated,r.reopened_count,a.scheduled_date,
      r.status NOT IN ('resolved','rejected') AND coalesce(r.sla_deadline<now(),false) AS overdue,
      (SELECT rating FROM report_feedback f WHERE f.report_id=r.id AND f.cycle=r.reopened_count) AS rating,
      (SELECT reason FROM report_status_history h WHERE h.report_id=r.id AND h.new_status='rejected' ORDER BY created_at DESC LIMIT 1) AS rejection_reason,
      coalesce((SELECT json_agg(json_build_object('id',h.id,'timestamp',h.created_at,
        'action',coalesce(h.reason,h.new_status),'actor_name',coalesce(u.full_name,'System'),
        'actor_role',coalesce(u.role,'system')) ORDER BY h.created_at,h.id)
        FROM report_status_history h LEFT JOIN profiles u ON u.id=h.changed_by WHERE h.report_id=r.id),'[]') AS audit_trail
    FROM waste_reports r JOIN wards w ON w.id=r.ward_id
    LEFT JOIN waste_categories k ON k.id=r.category_id
    LEFT JOIN LATERAL (SELECT * FROM collection_assignments WHERE report_id=r.id AND status<>'cancelled'
      AND r.status IN ('assigned','in_progress','resolved') ORDER BY created_at DESC,id DESC LIMIT 1) a ON true
    LEFT JOIN profiles p ON p.id=a.driver_id
    LEFT JOIN collection_records c ON c.assignment_id=a.id
    WHERE r.deleted_at IS NULL AND ($1::boolean OR r.reporter_id=$2)
    ORDER BY r.created_at DESC,r.id`,
    [req.user.role === 'admin', req.user.id],
  );
  if (req.user.role !== 'admin')
    for (const row of rows) {
      delete row.driver_id;
      delete row.driver_name;
      delete row.assignment_id;
      delete row.record_id;
      delete row.proof_notes;
      if (row.verification_status !== 'rejected') delete row.verification_notes;
      row.audit_trail = row.audit_trail.map(({ timestamp, actor_role }) => ({ timestamp, actor_role }));
    }
  try {
    await signPhotos(rows);
  } catch (error) {
    // Keep the queues readable during a storage outage. Never show raw object paths as URLs.
    for (const row of rows)
      for (const field of ['photo_url', 'proof_photo_url']) {
        if (/^(reports|evidence)\//.test(row[field])) {
          row[field] = null;
          row.media_unavailable = true;
        }
      }
  }
  res.json({ status: 'success', data: rows });
});

router.get('/assignments/options', admin, async (req, res) => {
  const operators = await query(
    "SELECT id,full_name FROM profiles WHERE role='admin' AND is_active ORDER BY full_name",
  );
  const vehicles = await query(
    "SELECT id,vehicle_number,assigned_driver_id FROM collection_vehicles WHERE status='available' ORDER BY vehicle_number",
  );
  res.json({ status: 'success', data: { operators: operators.rows, vehicles: vehicles.rows } });
});

router.delete('/reports/:id', admin, async (req, res) => {
  const item = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE waste_reports SET deleted_at=NOW()
      WHERE id::text=$1 AND deleted_at IS NULL AND status NOT IN ('assigned','in_progress') RETURNING id,status`,
      [req.params.id],
    );
    if (!rows.length) return null;
    await client.query(
      `INSERT INTO report_status_history(report_id,previous_status,new_status,changed_by,reason)
      VALUES ($1,$2,$2,$3,'Report archived')`,
      [rows[0].id, rows[0].status, req.user.id],
    );
    return rows[0];
  });
  if (!item) return res.status(409).json({ message: 'Report unavailable or collection still active.' });
  res.locals.reportId = item.id;
  res.json({ status: 'success', data: item });
});
export default router;
