-- Migration 002: Create wards table
-- supervisor_id FK is added later in 004 to resolve the circular dependency
-- with profiles (profiles references wards, wards references profiles).

CREATE TABLE IF NOT EXISTS wards (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  ward_number  INTEGER      NOT NULL UNIQUE CHECK (ward_number > 0),
  name         VARCHAR(100) NOT NULL,
  zone_name    VARCHAR(100) NOT NULL,
  description  TEXT,
  supervisor_id UUID,        -- FK constraint added in migration 004
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
