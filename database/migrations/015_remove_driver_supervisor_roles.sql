-- Migration 015: Remove driver and supervisor roles and consolidate into admin
-- Depends on: 003 (profiles), 008 (assignments), 010 (supervisor_ward_assignments)

-- 1. Convert existing driver and supervisor profiles to admin
UPDATE profiles
SET role = 'admin',
    updated_at = NOW()
WHERE role IN ('driver', 'supervisor');

-- 2. Update profiles role check constraint
DO $$
DECLARE
  chk_record RECORD;
BEGIN
  FOR chk_record IN
    SELECT tc.constraint_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.constraint_column_usage ccu
      ON tc.constraint_name = ccu.constraint_name
    WHERE tc.table_name = 'profiles'
      AND tc.constraint_type = 'CHECK'
      AND ccu.column_name = 'role'
  LOOP
    EXECUTE format('ALTER TABLE profiles DROP CONSTRAINT IF EXISTS %I;', chk_record.constraint_name);
  END LOOP;
END $$;

ALTER TABLE profiles
  ADD CONSTRAINT chk_profiles_role
  CHECK (role IN ('citizen', 'admin'));

-- 3. Convert any notifications targeting driver or supervisor to admin
UPDATE notifications
SET recipient_role = 'admin'
WHERE recipient_role IN ('driver', 'supervisor');
