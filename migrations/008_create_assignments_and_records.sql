-- Migration 008: Create collection_assignments and collection_records tables
-- Depends on: 002 (wards), 003 (profiles), 005 (bins), 006 (vehicles), 007 (waste_reports)
--
-- collection_records intentionally stores NO redundant report_id/bin_id/driver_id/vehicle_id.
-- All task context is retrieved via JOIN on assignment_id, preventing contradictory records.

CREATE TABLE IF NOT EXISTS collection_assignments (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_code VARCHAR(50) NOT NULL UNIQUE,
  report_id       UUID        REFERENCES waste_reports(id) ON DELETE RESTRICT,
  bin_id          UUID        REFERENCES bins(id) ON DELETE RESTRICT,
  vehicle_id      UUID        NOT NULL REFERENCES collection_vehicles(id) ON DELETE RESTRICT,
  driver_id       UUID        NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  assigned_by     UUID        NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  scheduled_date  DATE        NOT NULL DEFAULT CURRENT_DATE,
  status          VARCHAR(20) NOT NULL DEFAULT 'assigned'
                              CHECK (status IN ('assigned', 'in_progress', 'completed', 'cancelled')),
  notes           TEXT,
  started_at      TIMESTAMPTZ,
  completed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Every assignment must target at least one of: a report or a bin
  CONSTRAINT chk_assignment_has_target CHECK (report_id IS NOT NULL OR bin_id IS NOT NULL)
);

-- Prevents double-dispatching the same report while an assignment is active.
-- Cancelled and completed assignments are excluded from this constraint automatically.
CREATE UNIQUE INDEX IF NOT EXISTS idx_uniq_active_report_assignment
  ON collection_assignments (report_id)
  WHERE status IN ('assigned', 'in_progress') AND report_id IS NOT NULL;

-- Prevents double-dispatching the same bin while an assignment is active.
CREATE UNIQUE INDEX IF NOT EXISTS idx_uniq_active_bin_assignment
  ON collection_assignments (bin_id)
  WHERE status IN ('assigned', 'in_progress') AND bin_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_assignments_driver_status
  ON collection_assignments (driver_id, status);

CREATE INDEX IF NOT EXISTS idx_assignments_scheduled_date
  ON collection_assignments (scheduled_date);

-- Normalized proof-of-work record: linked 1-to-1 with its assignment only.
-- Driver, vehicle, report, and bin context is derived by joining collection_assignments.

CREATE TABLE IF NOT EXISTS collection_records (
  id                  UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id       UUID          NOT NULL UNIQUE REFERENCES collection_assignments(id) ON DELETE RESTRICT,
  weight_collected_kg NUMERIC(8, 2) CHECK (weight_collected_kg >= 0),
  before_photo_url    TEXT,
  after_photo_url     TEXT          NOT NULL,
  driver_notes        TEXT,
  collected_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  verified_by         UUID          REFERENCES profiles(id) ON DELETE SET NULL,
  verification_status VARCHAR(20)   NOT NULL DEFAULT 'pending'
                                    CHECK (verification_status IN ('pending', 'approved', 'rejected')),
  supervisor_notes    TEXT,
  verified_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_records_collected_at
  ON collection_records (collected_at);
