-- Migration 007: Create waste_reports and report_status_history tables
-- Depends on: 002 (wards), 003 (profiles), 005 (waste_categories, bins)
-- Includes: soft-delete column, append-only audit trigger, CHECK constraints
-- on status columns with only the approved status values.

CREATE TABLE IF NOT EXISTS waste_reports (
  id                  UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  report_number       VARCHAR(50)    NOT NULL UNIQUE,
  reporter_id         UUID           NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  ward_id             UUID           NOT NULL REFERENCES wards(id) ON DELETE RESTRICT,
  bin_id              UUID           REFERENCES bins(id) ON DELETE SET NULL,
  category_id         UUID           REFERENCES waste_categories(id) ON DELETE SET NULL,
  latitude            NUMERIC(10, 7) NOT NULL CHECK (latitude BETWEEN -90.0 AND 90.0),
  longitude           NUMERIC(10, 7) NOT NULL CHECK (longitude BETWEEN -180.0 AND 180.0),
  address_description TEXT           NOT NULL,
  description         TEXT           NOT NULL,
  photo_url           TEXT,
  status              VARCHAR(25)    NOT NULL DEFAULT 'submitted'
                                     CHECK (status IN ('submitted', 'verified', 'assigned', 'in_progress', 'resolved', 'rejected')),
  priority            VARCHAR(20)    NOT NULL DEFAULT 'medium'
                                     CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  resolved_at         TIMESTAMPTZ,
  deleted_at          TIMESTAMPTZ,
  created_at          TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- Operational queries only see non-deleted reports in their ward
CREATE INDEX IF NOT EXISTS idx_reports_active_ward_status
  ON waste_reports (ward_id, status)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_reports_reporter
  ON waste_reports (reporter_id);

CREATE INDEX IF NOT EXISTS idx_reports_status_priority
  ON waste_reports (status, priority)
  WHERE deleted_at IS NULL;

-- Audit history: every status transition is recorded here permanently.
-- ON DELETE RESTRICT prevents hard-deleting a report that has history rows.
-- CHECK constraints enforce valid status values.

CREATE TABLE IF NOT EXISTS report_status_history (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id       UUID        NOT NULL REFERENCES waste_reports(id) ON DELETE RESTRICT,
  previous_status VARCHAR(25)
                  CHECK (
                    previous_status IS NULL OR
                    previous_status IN ('submitted', 'verified', 'assigned', 'in_progress', 'resolved', 'rejected')
                  ),
  new_status      VARCHAR(25) NOT NULL
                  CHECK (new_status IN ('submitted', 'verified', 'assigned', 'in_progress', 'resolved', 'rejected')),
  changed_by      UUID        REFERENCES profiles(id) ON DELETE SET NULL,
  reason          TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_status_history_report
  ON report_status_history (report_id, created_at);

-- Append-only enforcement: block UPDATE and DELETE at the application level.
-- Note: this prevents standard pool queries from modifying audit rows.
-- It does not prevent a PostgreSQL superuser acting via the Supabase dashboard.

CREATE OR REPLACE FUNCTION prevent_audit_tampering()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit log violation: report_status_history is append-only. % operations are forbidden.', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_no_update_delete_report_history ON report_status_history;
CREATE TRIGGER trg_no_update_delete_report_history
  BEFORE UPDATE OR DELETE ON report_status_history
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_tampering();
