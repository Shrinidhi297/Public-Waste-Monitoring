-- Migration 016: Scope notifications strictly to intended recipients and quarantine legacy unscoped rows
-- Safe for both UUID-based (Express/PG) and TEXT-based (Supabase) notification schemas.

-- 1. Backfill missing recipient_role from profiles where possible; quarantine unscoped/shared legacy rows
UPDATE notifications n
SET recipient_role = COALESCE(p.role, 'legacy_unscoped')
FROM profiles p
WHERE n.recipient_role IS NULL
  AND n.recipient_id::text = p.id::text;

UPDATE notifications
SET recipient_role = 'legacy_unscoped'
WHERE recipient_role IS NULL
   OR length(trim(recipient_id::text)) = 0
   OR recipient_id::text IN ('citizen-01', 'all', 'broadcast', 'legacy-unscoped');

-- 2. Enforce non-null recipient_role and non-empty recipient_id going forward
ALTER TABLE notifications ALTER COLUMN recipient_role SET DEFAULT 'citizen';
ALTER TABLE notifications ALTER COLUMN recipient_role SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_id_role
  ON notifications (recipient_id, recipient_role, created_at DESC);

-- 3. Server/database-enforced scoped notification RPCs for Supabase PostgREST clients
CREATE OR REPLACE FUNCTION public.get_scoped_notifications(
  p_user_id TEXT,
  p_role TEXT DEFAULT 'citizen',
  p_unread_only BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
  id TEXT,
  recipient_id TEXT,
  recipient_role TEXT,
  report_id TEXT,
  title TEXT,
  message TEXT,
  type TEXT,
  entity_type TEXT,
  entity_id TEXT,
  is_read BOOLEAN,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT := lower(COALESCE(NULLIF(trim(p_role), ''), 'citizen'));
  v_user_id TEXT := NULLIF(trim(COALESCE(p_user_id, '')), '');
BEGIN
  IF v_role <> 'admin' AND v_user_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    n.id::text,
    n.recipient_id::text,
    n.recipient_role::text,
    n.report_id::text,
    n.title::text,
    n.message::text,
    n.type::text,
    n.entity_type::text,
    n.entity_id::text,
    n.is_read,
    n.read_at,
    n.created_at
  FROM public.notifications n
  WHERE n.recipient_role <> 'legacy_unscoped'
    AND n.recipient_id::text NOT IN ('citizen-01', 'all', 'broadcast', 'legacy-unscoped', '')
    AND (NOT p_unread_only OR n.is_read = FALSE)
    AND (
      (v_role = 'admin' AND (n.recipient_role = 'admin' OR (v_user_id IS NOT NULL AND n.recipient_id::text = v_user_id)))
      OR
      (v_role <> 'admin' AND v_user_id IS NOT NULL AND n.recipient_id::text = v_user_id AND n.recipient_role = 'citizen')
    )
  ORDER BY n.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_scoped_notification_read(
  p_notif_id TEXT,
  p_user_id TEXT,
  p_role TEXT DEFAULT 'citizen'
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT := lower(COALESCE(NULLIF(trim(p_role), ''), 'citizen'));
  v_user_id TEXT := NULLIF(trim(COALESCE(p_user_id, '')), '');
  v_updated INTEGER := 0;
BEGIN
  IF v_role <> 'admin' AND v_user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  UPDATE public.notifications n
  SET is_read = TRUE,
      read_at = COALESCE(n.read_at, NOW())
  WHERE n.id::text = trim(p_notif_id)
    AND n.recipient_role <> 'legacy_unscoped'
    AND (
      (v_role = 'admin' AND (n.recipient_role = 'admin' OR (v_user_id IS NOT NULL AND n.recipient_id::text = v_user_id)))
      OR
      (v_role <> 'admin' AND v_user_id IS NOT NULL AND n.recipient_id::text = v_user_id AND n.recipient_role = 'citizen')
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_all_scoped_notifications_read(
  p_user_id TEXT,
  p_role TEXT DEFAULT 'citizen'
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT := lower(COALESCE(NULLIF(trim(p_role), ''), 'citizen'));
  v_user_id TEXT := NULLIF(trim(COALESCE(p_user_id, '')), '');
  v_updated INTEGER := 0;
BEGIN
  IF v_role <> 'admin' AND v_user_id IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.notifications n
  SET is_read = TRUE,
      read_at = NOW()
  WHERE n.is_read = FALSE
    AND n.recipient_role <> 'legacy_unscoped'
    AND (
      (v_role = 'admin' AND (n.recipient_role = 'admin' OR (v_user_id IS NOT NULL AND n.recipient_id::text = v_user_id)))
      OR
      (v_role <> 'admin' AND v_user_id IS NOT NULL AND n.recipient_id::text = v_user_id AND n.recipient_role = 'citizen')
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_scoped_notifications(TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_scoped_notification_read(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_all_scoped_notifications_read(TEXT, TEXT) TO anon, authenticated;
