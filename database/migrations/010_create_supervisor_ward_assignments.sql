-- Migration 010: Create supervisor_ward_assignments table and backfill legacy relationships
-- Depends on: 002 (wards), 003 (profiles), 004 (ward_supervisor_fk)

CREATE TABLE IF NOT EXISTS supervisor_ward_assignments (
  id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  supervisor_id UUID         NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  ward_id       UUID         NOT NULL REFERENCES wards(id) ON DELETE CASCADE,
  assigned_by   UUID         REFERENCES profiles(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_supervisor_ward_assignment UNIQUE (supervisor_id, ward_id)
);

CREATE INDEX IF NOT EXISTS idx_supervisor_ward_assignments_supervisor
  ON supervisor_ward_assignments (supervisor_id);

CREATE INDEX IF NOT EXISTS idx_supervisor_ward_assignments_ward
  ON supervisor_ward_assignments (ward_id);

-- Backfill legacy supervisor assignments:
-- Only backfill unambiguous supervisor_id foreign key from wards table for supervisor role profiles.
-- Historical backfilled mappings record assigned_by = NULL (created before admin management tracking).
INSERT INTO supervisor_ward_assignments (supervisor_id, ward_id, assigned_by)
SELECT w.supervisor_id, w.id, NULL
FROM wards w
JOIN profiles p ON w.supervisor_id = p.id
WHERE w.supervisor_id IS NOT NULL
  AND p.role = 'supervisor'
ON CONFLICT (supervisor_id, ward_id) DO NOTHING;
