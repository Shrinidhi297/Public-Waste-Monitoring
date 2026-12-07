-- Migration 013: Operations, Quality, SLA & Feedback Enhancements
-- Depends on: 003 (profiles), 006 (vehicles), 007 (waste_reports)

-- 1. SLA, Escalation, Reopening & Idempotency on waste_reports
ALTER TABLE waste_reports
  ADD COLUMN IF NOT EXISTS sla_deadline TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_escalated BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reopened_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100);

CREATE UNIQUE INDEX IF NOT EXISTS idx_waste_reports_idempotency_key
  ON waste_reports (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_waste_reports_sla_escalation
  ON waste_reports (sla_deadline, is_escalated)
  WHERE deleted_at IS NULL;

-- 2. Citizen Satisfaction Feedback Table
CREATE TABLE IF NOT EXISTS report_feedback (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id   UUID        NOT NULL UNIQUE REFERENCES waste_reports(id) ON DELETE CASCADE,
  citizen_id  UUID        NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  rating      INT         NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comments    TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_report_feedback_citizen
  ON report_feedback (citizen_id);

-- 3. Vehicle Operational Alerts Table
CREATE TABLE IF NOT EXISTS vehicle_alerts (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id  UUID        NOT NULL REFERENCES collection_vehicles(id) ON DELETE CASCADE,
  driver_id   UUID        REFERENCES profiles(id) ON DELETE SET NULL,
  alert_type  VARCHAR(50) NOT NULL
              CHECK (alert_type IN ('route_deviation', 'stale_gps', 'capacity_exceeded', 'geofence_breach')),
  message     TEXT        NOT NULL,
  latitude    NUMERIC(10, 7) CHECK (latitude BETWEEN -90 AND 90),
  longitude   NUMERIC(10, 7) CHECK (longitude BETWEEN -180 AND 180),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_alerts_vehicle_created
  ON vehicle_alerts (vehicle_id, created_at DESC);
