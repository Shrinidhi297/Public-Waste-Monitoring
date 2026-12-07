-- Migration 014: Enhance notifications table with role, report_id, and task types
-- Adds recipient_role, report_id, and expands notification types for User/Admin/Collector workflows

DO $$
BEGIN
  -- Add recipient_role column if not present
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'notifications' AND column_name = 'recipient_role'
  ) THEN
    ALTER TABLE notifications ADD COLUMN recipient_role VARCHAR(50);
  END IF;

  -- Add report_id column if not present
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'notifications' AND column_name = 'report_id'
  ) THEN
    ALTER TABLE notifications ADD COLUMN report_id UUID REFERENCES waste_reports(id) ON DELETE CASCADE;
  END IF;
END $$;

-- Update type check constraint to include NEW_REPORT, TASK_ASSIGNED, TASK_COMPLETED
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN (
    'NEW_REPORT',
    'TASK_ASSIGNED',
    'TASK_COMPLETED',
    'report_update',
    'assignment_dispatch',
    'bin_alert',
    'system'
  ));

-- Indices for rapid lookups and role-scoped notifications
CREATE INDEX IF NOT EXISTS idx_notifications_recipient_role ON notifications(recipient_role);
CREATE INDEX IF NOT EXISTS idx_notifications_report_id ON notifications(report_id);
