-- Migration 004: Resolve circular dependency between wards and profiles
-- Depends on: 002 (wards), 003 (profiles)
-- Adds the supervisor_id FK that could not be created in 002 because
-- profiles did not yet exist at that point.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'fk_wards_supervisor'
      AND table_name = 'wards'
  ) THEN
    ALTER TABLE wards
      ADD CONSTRAINT fk_wards_supervisor
      FOREIGN KEY (supervisor_id)
      REFERENCES profiles(id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_wards_supervisor_id
  ON wards (supervisor_id);
