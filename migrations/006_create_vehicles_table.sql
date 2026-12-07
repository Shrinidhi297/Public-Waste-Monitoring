-- Migration 006: Create collection_vehicles table
-- Depends on: 002 (wards), 003 (profiles)

CREATE TABLE IF NOT EXISTS collection_vehicles (
  id                 UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_number     VARCHAR(50)    NOT NULL UNIQUE,
  vehicle_type       VARCHAR(50)    NOT NULL
                                    CHECK (vehicle_type IN ('compactor', 'tipper_truck', 'mini_truck', 'electric_cart')),
  capacity_kg        NUMERIC(8, 2)  NOT NULL CHECK (capacity_kg > 0),
  ward_id            UUID           REFERENCES wards(id) ON DELETE SET NULL,
  assigned_driver_id UUID           UNIQUE REFERENCES profiles(id) ON DELETE SET NULL,
  status             VARCHAR(20)    NOT NULL DEFAULT 'available'
                                    CHECK (status IN ('available', 'on_route', 'maintenance', 'inactive')),
  created_at         TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vehicles_ward_id
  ON collection_vehicles (ward_id);

CREATE INDEX IF NOT EXISTS idx_vehicles_status
  ON collection_vehicles (status);
