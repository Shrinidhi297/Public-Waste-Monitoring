-- Migration 005: Create waste_categories and bins tables
-- Depends on: 002 (wards), 003 (profiles)

CREATE TABLE IF NOT EXISTS waste_categories (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  code        VARCHAR(50)  NOT NULL UNIQUE,
  name        VARCHAR(100) NOT NULL,
  description TEXT,
  color_code  VARCHAR(7)   NOT NULL DEFAULT '#808080',
  is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bins (
  id                   UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  bin_code             VARCHAR(50)    NOT NULL UNIQUE,
  ward_id              UUID           NOT NULL REFERENCES wards(id) ON DELETE RESTRICT,
  category_id          UUID           REFERENCES waste_categories(id) ON DELETE SET NULL,
  latitude             NUMERIC(10, 7) NOT NULL CHECK (latitude BETWEEN -90.0 AND 90.0),
  longitude            NUMERIC(10, 7) NOT NULL CHECK (longitude BETWEEN -180.0 AND 180.0),
  address_description  TEXT,
  capacity_liters      INTEGER        NOT NULL DEFAULT 240 CHECK (capacity_liters > 0),
  fill_level_percentage INTEGER       NOT NULL DEFAULT 0
                                      CHECK (fill_level_percentage BETWEEN 0 AND 100),
  status               VARCHAR(20)    NOT NULL DEFAULT 'active'
                                      CHECK (status IN ('active', 'full', 'damaged', 'maintenance', 'inactive')),
  last_cleaned_at      TIMESTAMPTZ,
  created_at           TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bins_ward_id
  ON bins (ward_id);

CREATE INDEX IF NOT EXISTS idx_bins_status
  ON bins (status);
