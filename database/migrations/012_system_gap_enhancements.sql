-- Migration 012: System gap enhancements for UI, GIS, Telemetry & Notifications
-- Depends on: 002 (wards), 003 (profiles), 005 (categories), 006 (vehicles), 009 (notifications)

-- 1. Multilingual user preference
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(10) NOT NULL DEFAULT 'en';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_preferred_language'
  ) THEN
    ALTER TABLE profiles
      ADD CONSTRAINT chk_profiles_preferred_language
      CHECK (preferred_language IN ('en', 'kn', 'hi', 'ta', 'te'));
  END IF;
END $$;

-- 2. Interactive ward boundary GeoJSON polygon
ALTER TABLE wards
  ADD COLUMN IF NOT EXISTS boundary_geojson JSONB;

-- 3. Multilingual waste category display names
ALTER TABLE waste_categories
  ADD COLUMN IF NOT EXISTS name_kn VARCHAR(100),
  ADD COLUMN IF NOT EXISTS name_hi VARCHAR(100);

-- 4. Vehicle live telemetry columns on collection_vehicles
ALTER TABLE collection_vehicles
  ADD COLUMN IF NOT EXISTS current_latitude NUMERIC(10, 7) CHECK (current_latitude BETWEEN -90 AND 90),
  ADD COLUMN IF NOT EXISTS current_longitude NUMERIC(10, 7) CHECK (current_longitude BETWEEN -180 AND 180),
  ADD COLUMN IF NOT EXISTS last_gps_at TIMESTAMPTZ;

-- 5. Historical vehicle telemetry table
CREATE TABLE IF NOT EXISTS vehicle_locations (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id  UUID        NOT NULL REFERENCES collection_vehicles(id) ON DELETE CASCADE,
  driver_id   UUID        REFERENCES profiles(id) ON DELETE SET NULL,
  latitude    NUMERIC(10, 7) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude   NUMERIC(10, 7) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  speed_kmh   NUMERIC(5, 2) CHECK (speed_kmh >= 0),
  heading     NUMERIC(5, 2) CHECK (heading BETWEEN 0 AND 360),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_locations_vehicle_recorded
  ON vehicle_locations (vehicle_id, recorded_at DESC);

-- 6. Expand notifications.type check constraint to include verification_required
ALTER TABLE notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('report_update', 'assignment_dispatch', 'bin_alert', 'verification_required', 'system'));
