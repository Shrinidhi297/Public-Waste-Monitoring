-- Migration 009: Create notifications table and updated_at triggers
-- Depends on: 003 (profiles) and all dynamic tables

CREATE TABLE IF NOT EXISTS notifications (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id UUID       NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title       VARCHAR(150) NOT NULL,
  message     TEXT        NOT NULL,
  type        VARCHAR(50) NOT NULL
              CHECK (type IN ('report_update', 'assignment_dispatch', 'bin_alert', 'system')),
  entity_type VARCHAR(50),
  entity_id   UUID,
  is_read     BOOLEAN     NOT NULL DEFAULT FALSE,
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Partial index: efficient unread notification lookups per user
CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON notifications (recipient_id)
  WHERE is_read = FALSE;

-- Reusable trigger function to auto-update the updated_at column on row changes
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- Attach updated_at trigger to each table that has an updated_at column

DROP TRIGGER IF EXISTS trg_wards_updated_at ON wards;
CREATE TRIGGER trg_wards_updated_at
  BEFORE UPDATE ON wards
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_bins_updated_at ON bins;
CREATE TRIGGER trg_bins_updated_at
  BEFORE UPDATE ON bins
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_vehicles_updated_at ON collection_vehicles;
CREATE TRIGGER trg_vehicles_updated_at
  BEFORE UPDATE ON collection_vehicles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_waste_reports_updated_at ON waste_reports;
CREATE TRIGGER trg_waste_reports_updated_at
  BEFORE UPDATE ON waste_reports
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_assignments_updated_at ON collection_assignments;
CREATE TRIGGER trg_assignments_updated_at
  BEFORE UPDATE ON collection_assignments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
