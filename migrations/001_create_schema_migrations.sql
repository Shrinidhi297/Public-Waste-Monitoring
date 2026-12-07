-- Migration 001: Create migration tracking table
-- This must be the first migration applied to any database.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version    VARCHAR(50)  PRIMARY KEY,
  name       VARCHAR(255) NOT NULL,
  applied_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  checksum   VARCHAR(64)  NOT NULL
);
