-- Migration 003: Create profiles table
-- Depends on: 002 (wards)
-- Email uniqueness is enforced case-insensitively without extensions.

CREATE TABLE IF NOT EXISTS profiles (
  id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_user_id VARCHAR(255) NOT NULL UNIQUE,
  email         VARCHAR(255) NOT NULL,
  full_name     VARCHAR(100) NOT NULL,
  phone_number  VARCHAR(20),
  role          VARCHAR(20)  NOT NULL DEFAULT 'citizen'
                             CHECK (role IN ('citizen', 'driver', 'supervisor', 'admin')),
  ward_id       UUID         REFERENCES wards(id) ON DELETE SET NULL,
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Case-insensitive unique email index (no pg extensions required)
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_lower
  ON profiles (LOWER(TRIM(email)));

CREATE INDEX IF NOT EXISTS idx_profiles_clerk_id
  ON profiles (clerk_user_id);

CREATE INDEX IF NOT EXISTS idx_profiles_role
  ON profiles (role);

CREATE INDEX IF NOT EXISTS idx_profiles_ward_id
  ON profiles (ward_id);
