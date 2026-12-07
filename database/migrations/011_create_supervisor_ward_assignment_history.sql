-- Migration 011: Create supervisor_ward_assignment_history audit table
-- Depends on: 002 (wards), 003 (profiles), 010 (supervisor_ward_assignments)

CREATE TABLE IF NOT EXISTS supervisor_ward_assignment_history (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  supervisor_id UUID        NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  ward_id       UUID        NOT NULL REFERENCES wards(id) ON DELETE RESTRICT,
  action        VARCHAR(20) NOT NULL CHECK (action IN ('assigned', 'removed')),
  performed_by  UUID        REFERENCES profiles(id) ON DELETE RESTRICT,
  reason        TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_supervisor_ward_history_supervisor
  ON supervisor_ward_assignment_history (supervisor_id, created_at);

CREATE INDEX IF NOT EXISTS idx_supervisor_ward_history_ward
  ON supervisor_ward_assignment_history (ward_id, created_at);

-- Append-only trigger enforcement to prevent tampering with historical audit rows.
-- Foreign keys use ON DELETE RESTRICT so that deleting a referenced profile or ward
-- cannot trigger cascade DELETE/UPDATE operations that would violate this trigger.
CREATE OR REPLACE FUNCTION prevent_ward_history_tampering()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit log violation: supervisor_ward_assignment_history is append-only. % operations are forbidden.', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_no_update_delete_ward_history ON supervisor_ward_assignment_history;
CREATE TRIGGER trg_no_update_delete_ward_history
  BEFORE UPDATE OR DELETE ON supervisor_ward_assignment_history
  FOR EACH ROW EXECUTE FUNCTION prevent_ward_history_tampering();
