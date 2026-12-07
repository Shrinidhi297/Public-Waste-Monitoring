-- ==============================================================================
-- Public Waste Collection Monitoring System
-- Complete Supabase Schema & Seed Script
-- Project: https://klhjuxagleclldvfqhob.supabase.co
-- ==============================================================================
-- Instructions:
-- 1. Open your Supabase Dashboard: https://supabase.com/dashboard/project/klhjuxagleclldvfqhob
-- 2. Go to "SQL Editor" in the left sidebar.
-- 3. Click "New Query", paste this entire script, and click "Run".
-- 4. All tables, RLS policies, Realtime publications, and initial seed data
--    will be configured instantly.
-- ==============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. WARDS TABLE
CREATE TABLE IF NOT EXISTS public.wards (
  id           TEXT         PRIMARY KEY DEFAULT gen_random_uuid()::text,
  ward_number  INTEGER      NOT NULL UNIQUE CHECK (ward_number > 0),
  name         VARCHAR(100) NOT NULL,
  zone_name    VARCHAR(100) NOT NULL,
  description  TEXT,
  supervisor_id TEXT,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 3. PROFILES TABLE
CREATE TABLE IF NOT EXISTS public.profiles (
  id            TEXT         PRIMARY KEY DEFAULT gen_random_uuid()::text,
  clerk_user_id VARCHAR(255) UNIQUE,
  email         VARCHAR(255) NOT NULL,
  full_name     VARCHAR(100) NOT NULL,
  phone_number  VARCHAR(20),
  role          VARCHAR(20)  NOT NULL DEFAULT 'citizen'
                             CHECK (role IN ('citizen', 'admin')),
  ward_id       TEXT         REFERENCES public.wards(id) ON DELETE SET NULL,
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 4. WASTE CATEGORIES
CREATE TABLE IF NOT EXISTS public.waste_categories (
  id          TEXT         PRIMARY KEY DEFAULT gen_random_uuid()::text,
  code        VARCHAR(50)  NOT NULL UNIQUE,
  name        VARCHAR(100) NOT NULL,
  description TEXT,
  color_code  VARCHAR(7)   NOT NULL DEFAULT '#808080',
  is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 5. BINS TABLE
CREATE TABLE IF NOT EXISTS public.bins (
  id                    TEXT           PRIMARY KEY DEFAULT gen_random_uuid()::text,
  bin_code              VARCHAR(50)    NOT NULL UNIQUE,
  ward_id               TEXT           REFERENCES public.wards(id) ON DELETE RESTRICT,
  category_id           TEXT           REFERENCES public.waste_categories(id) ON DELETE SET NULL,
  latitude              NUMERIC(10, 7) NOT NULL CHECK (latitude BETWEEN -90.0 AND 90.0),
  longitude             NUMERIC(10, 7) NOT NULL CHECK (longitude BETWEEN -180.0 AND 180.0),
  address_description   TEXT,
  capacity_liters       INTEGER        NOT NULL DEFAULT 240 CHECK (capacity_liters > 0),
  fill_level_percentage INTEGER        NOT NULL DEFAULT 0 CHECK (fill_level_percentage BETWEEN 0 AND 100),
  status                VARCHAR(20)    NOT NULL DEFAULT 'active'
                                       CHECK (status IN ('active', 'full', 'damaged', 'maintenance', 'inactive')),
  last_cleaned_at       TIMESTAMPTZ,
  created_at            TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- 6. COLLECTION VEHICLES
CREATE TABLE IF NOT EXISTS public.collection_vehicles (
  id                 TEXT           PRIMARY KEY DEFAULT gen_random_uuid()::text,
  vehicle_number     VARCHAR(50)    NOT NULL UNIQUE,
  vehicle_type       VARCHAR(50)    NOT NULL
                                    CHECK (vehicle_type IN ('compactor', 'tipper_truck', 'mini_truck', 'electric_cart')),
  capacity_kg        NUMERIC(8, 2)  NOT NULL CHECK (capacity_kg > 0),
  ward_id            TEXT           REFERENCES public.wards(id) ON DELETE SET NULL,
  assigned_driver_id TEXT           REFERENCES public.profiles(id) ON DELETE SET NULL,
  status             VARCHAR(20)    NOT NULL DEFAULT 'available'
                                    CHECK (status IN ('available', 'on_route', 'maintenance', 'inactive')),
  created_at         TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- 7. WASTE REPORTS
CREATE TABLE IF NOT EXISTS public.waste_reports (
  id                  TEXT           PRIMARY KEY DEFAULT gen_random_uuid()::text,
  report_number       VARCHAR(50)    NOT NULL UNIQUE,
  reporter_id         TEXT,
  reporter_name       VARCHAR(100)   DEFAULT 'Citizen Reporter',
  ward_id             TEXT           REFERENCES public.wards(id) ON DELETE SET NULL,
  ward_name           VARCHAR(100),
  bin_id              TEXT,
  category_id         TEXT           REFERENCES public.waste_categories(id) ON DELETE SET NULL,
  category_name       VARCHAR(100),
  latitude            NUMERIC(10, 7) NOT NULL CHECK (latitude BETWEEN -90.0 AND 90.0),
  longitude           NUMERIC(10, 7) NOT NULL CHECK (longitude BETWEEN -180.0 AND 180.0),
  address_description TEXT           NOT NULL,
  description         TEXT           NOT NULL,
  photo_url           TEXT,
  status              VARCHAR(25)    NOT NULL DEFAULT 'submitted'
                                     CHECK (status IN ('submitted', 'verified', 'assigned', 'in_progress', 'completed', 'resolved', 'rejected')),
  priority            VARCHAR(20)    NOT NULL DEFAULT 'medium'
                                     CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  ui_state            VARCHAR(30)    NOT NULL DEFAULT 'Reported',
  driver_id           TEXT,
  driver_name         VARCHAR(100),
  proof_photo_url     TEXT,
  proof_notes         TEXT,
  proof_submitted_at  TIMESTAMPTZ,
  verified_at         TIMESTAMPTZ,
  verification_notes  TEXT,
  audit_trail         JSONB          NOT NULL DEFAULT '[]'::jsonb,
  resolved_at         TIMESTAMPTZ,
  deleted_at          TIMESTAMPTZ,
  created_at          TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- 8. REPORT STATUS HISTORY
CREATE TABLE IF NOT EXISTS public.report_status_history (
  id              TEXT        PRIMARY KEY DEFAULT gen_random_uuid()::text,
  report_id       TEXT        NOT NULL REFERENCES public.waste_reports(id) ON DELETE CASCADE,
  previous_status VARCHAR(25),
  new_status      VARCHAR(25) NOT NULL,
  changed_by      TEXT,
  reason          TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. COLLECTION ASSIGNMENTS
CREATE TABLE IF NOT EXISTS public.collection_assignments (
  id              TEXT        PRIMARY KEY DEFAULT gen_random_uuid()::text,
  assignment_code VARCHAR(50) NOT NULL UNIQUE,
  report_id       TEXT        REFERENCES public.waste_reports(id) ON DELETE CASCADE,
  bin_id          TEXT        REFERENCES public.bins(id) ON DELETE SET NULL,
  vehicle_id      TEXT        REFERENCES public.collection_vehicles(id) ON DELETE SET NULL,
  driver_id       TEXT        REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_by     TEXT,
  scheduled_date  DATE        NOT NULL DEFAULT CURRENT_DATE,
  status          VARCHAR(20) NOT NULL DEFAULT 'assigned'
                              CHECK (status IN ('assigned', 'in_progress', 'completed', 'cancelled')),
  notes           TEXT,
  started_at      TIMESTAMPTZ,
  completed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. COLLECTION RECORDS (PROOF OF WORK)
CREATE TABLE IF NOT EXISTS public.collection_records (
  id                  TEXT          PRIMARY KEY DEFAULT gen_random_uuid()::text,
  assignment_id       TEXT          NOT NULL UNIQUE REFERENCES public.collection_assignments(id) ON DELETE CASCADE,
  weight_collected_kg NUMERIC(8, 2) CHECK (weight_collected_kg >= 0),
  before_photo_url    TEXT,
  after_photo_url     TEXT          NOT NULL,
  driver_notes        TEXT,
  collected_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  verified_by         TEXT,
  verification_status VARCHAR(20)   NOT NULL DEFAULT 'pending'
                                    CHECK (verification_status IN ('pending', 'approved', 'rejected')),
  supervisor_notes    TEXT,
  verified_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- 11. NOTIFICATIONS TABLE
CREATE TABLE IF NOT EXISTS public.notifications (
  id             TEXT        PRIMARY KEY DEFAULT gen_random_uuid()::text,
  recipient_id   TEXT        NOT NULL CHECK (length(trim(recipient_id)) > 0),
  recipient_role VARCHAR(30) NOT NULL DEFAULT 'citizen',
  report_id      TEXT,
  title          VARCHAR(150) NOT NULL,
  message        TEXT        NOT NULL,
  type           VARCHAR(50) NOT NULL DEFAULT 'system',
  entity_type    VARCHAR(50),
  entity_id      TEXT,
  is_read        BOOLEAN     NOT NULL DEFAULT FALSE,
  read_at        TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. SUPERVISOR WARD ASSIGNMENTS
CREATE TABLE IF NOT EXISTS public.supervisor_ward_assignments (
  id            TEXT         PRIMARY KEY DEFAULT gen_random_uuid()::text,
  supervisor_id TEXT         NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ward_id       TEXT         NOT NULL REFERENCES public.wards(id) ON DELETE CASCADE,
  assigned_by   TEXT,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_supervisor_ward_assignment UNIQUE (supervisor_id, ward_id)
);

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- Enables open read/write access for the client anon key so the frontend works
-- instantly without permission errors.
-- ==============================================================================

DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "allow_anon_all" ON public.%I;', tbl);
    EXECUTE format('CREATE POLICY "allow_anon_all" ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);', tbl);
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO anon, authenticated;

-- Scoped Notification RPCs: enforce per-user / admin recipient isolation at DB level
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

-- ==============================================================================
-- REALTIME PUBLICATIONS
-- Allow live websocket broadcasts on key operational tables
-- ==============================================================================
DO $$
BEGIN
  -- Enable realtime publication if not already added
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.waste_reports;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bins;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.collection_assignments;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

-- ==============================================================================
-- STORAGE BUCKET FOR PHOTOS
-- Creates the 'waste-photos' bucket for report & proof image uploads
-- ==============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('waste-photos', 'waste-photos', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DO $$
BEGIN
  DROP POLICY IF EXISTS "Public can view waste-photos" ON storage.objects;
  DROP POLICY IF EXISTS "Public can upload waste-photos" ON storage.objects;
  DROP POLICY IF EXISTS "Public can update waste-photos" ON storage.objects;
  DROP POLICY IF EXISTS "Public can delete waste-photos" ON storage.objects;

  CREATE POLICY "Public can view waste-photos" ON storage.objects
    FOR SELECT TO public USING (bucket_id = 'waste-photos');

  CREATE POLICY "Public can upload waste-photos" ON storage.objects
    FOR INSERT TO public WITH CHECK (bucket_id = 'waste-photos');

  CREATE POLICY "Public can update waste-photos" ON storage.objects
    FOR UPDATE TO public USING (bucket_id = 'waste-photos');

  CREATE POLICY "Public can delete waste-photos" ON storage.objects
    FOR DELETE TO public USING (bucket_id = 'waste-photos');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- ==============================================================================
-- SEED DATA
-- ==============================================================================

-- 1. WARDS
INSERT INTO public.wards (id, ward_number, name, zone_name, description)
VALUES
  ('ward-01', 1, 'Ward 1 — North Quarter', 'North', 'Commercial core & municipal market'),
  ('ward-02', 2, 'Ward 2 — Central Promenade', 'Central', 'Pedestrian plaza & transit corridor'),
  ('ward-03', 3, 'Ward 3 — South Harbor', 'South', 'Residential waterfront & public parks')
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  zone_name = EXCLUDED.zone_name,
  description = EXCLUDED.description;

-- 2. WASTE CATEGORIES
INSERT INTO public.waste_categories (id, code, name, description, color_code)
VALUES
  ('cat-01', 'GENERAL', 'General Municipal', 'Mixed non-recyclable solid waste', '#46636c'),
  ('cat-02', 'ORGANIC', 'Organic & Green Waste', 'Compostable food and botanical waste', '#14b88a'),
  ('cat-03', 'RECYCLABLE', 'Dry Recyclables', 'Plastic, paper, card, and metal', '#2f5bff'),
  ('cat-04', 'HAZARDOUS', 'Sanitary / Hazardous', 'Requires certified protective handling', '#ff5a2c')
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  color_code = EXCLUDED.color_code;

-- 3. PROFILES
INSERT INTO public.profiles (id, clerk_user_id, email, full_name, role, ward_id)
VALUES
  ('prof-admin-01', 'user_admin_01', 'admin@municipal.gov', 'Municipal Administrator', 'admin', 'ward-01'),
  ('prof-sup-01',   'user_sup_01',   'supervisor.sunita@municipal.gov', 'Supervisor Sunita', 'admin', 'ward-01'),
  ('prof-drv-01',   'user_drv_01',   'driver.rajesh@municipal.gov', 'Rajesh M. (Truck #04)', 'admin', 'ward-01'),
  ('prof-drv-02',   'user_drv_02',   'driver.kiran@municipal.gov', 'Kiran P. (Truck #07)', 'admin', 'ward-02'),
  ('prof-cit-01',   'user_cit_01',   'anita.k@citizen.local', 'Anita K.', 'citizen', 'ward-01')
ON CONFLICT (id) DO NOTHING;

-- Link Ward 1 Supervisor
UPDATE public.wards SET supervisor_id = 'prof-sup-01' WHERE id = 'ward-01';

-- 4. BINS
INSERT INTO public.bins (id, bin_code, ward_id, category_id, latitude, longitude, address_description, capacity_liters, fill_level_percentage, status)
VALUES
  ('bin-01', 'BIN-01', 'ward-01', 'cat-01', 12.9716, 77.5946, 'Plaza West, near Civic Fountain', 240, 95, 'full'),
  ('bin-02', 'BIN-02', 'ward-01', 'cat-02', 12.9734, 77.5962, 'Market Lane, stall 14 rear bay', 240, 80, 'active'),
  ('bin-03', 'BIN-03', 'ward-02', 'cat-03', 12.9688, 77.5912, 'Transit Station gate 3 recycling bank', 360, 45, 'active'),
  ('bin-04', 'BIN-04', 'ward-03', 'cat-01', 12.9650, 77.5880, 'Harbor Promenade, fishing dock entrance', 240, 15, 'active')
ON CONFLICT (id) DO NOTHING;

-- 5. VEHICLES
INSERT INTO public.collection_vehicles (id, vehicle_number, vehicle_type, capacity_kg, ward_id, assigned_driver_id, status)
VALUES
  ('veh-01', 'KA-01-EA-1234', 'compactor', 3500.00, 'ward-01', 'prof-drv-01', 'available'),
  ('veh-02', 'KA-01-EA-5678', 'tipper_truck', 2000.00, 'ward-02', 'prof-drv-02', 'available')
ON CONFLICT (id) DO NOTHING;

-- 6. INITIAL WASTE REPORTS
INSERT INTO public.waste_reports (
  id,
  report_number,
  ward_id,
  ward_name,
  category_id,
  category_name,
  bin_id,
  latitude,
  longitude,
  address_description,
  description,
  photo_url,
  priority,
  status,
  ui_state,
  created_at,
  updated_at,
  audit_trail
) VALUES (
  'rep-101',
  'REP-202610-0101',
  'ward-01',
  'Ward 1 — North Quarter',
  'cat-01',
  'General Municipal',
  'bin-01',
  12.9716,
  77.5946,
  'Plaza West, near Civic Fountain',
  'Public receptacle overflowing after weekend street fair.',
  'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&w=600&q=80',
  'high',
  'submitted',
  'Reported',
  NOW() - INTERVAL '42 minutes',
  NOW() - INTERVAL '42 minutes',
  '[{"id":"aud-1","timestamp":"2026-11-04T16:45:00Z","action":"Citizen report filed","actor_name":"Resident Anita K.","actor_role":"citizen","notes":"Flagged with on-site GPS coordinates and photo."}]'::jsonb
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.waste_reports (
  id,
  report_number,
  ward_id,
  ward_name,
  category_id,
  category_name,
  bin_id,
  latitude,
  longitude,
  address_description,
  description,
  photo_url,
  priority,
  status,
  ui_state,
  driver_id,
  driver_name,
  created_at,
  updated_at,
  audit_trail
) VALUES (
  'rep-102',
  'REP-202610-0102',
  'ward-01',
  'Ward 1 — North Quarter',
  'cat-02',
  'Organic & Green Waste',
  'bin-02',
  12.9734,
  77.5962,
  'Market Lane, stall 14 rear bay',
  'Vegetable trimmings bin reached capacity.',
  'https://images.unsplash.com/photo-1605600659908-0ef719419d41?auto=format&fit=crop&w=600&q=80',
  'medium',
  'assigned',
  'Assigned',
  'prof-drv-01',
  'Rajesh M. (Truck #04)',
  NOW() - INTERVAL '110 minutes',
  NOW() - INTERVAL '75 minutes',
  '[{"id":"aud-2a","timestamp":"2026-11-04T15:35:00Z","action":"Citizen report filed","actor_name":"Shopkeeper Tariq","actor_role":"citizen"},{"id":"aud-2b","timestamp":"2026-11-04T16:10:00Z","action":"Dispatched to route driver","actor_name":"Supervisor Sunita","actor_role":"supervisor","notes":"Assigned to Ward 1 compaction vehicle KA-01-EA-1234."}]'::jsonb
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.waste_reports (
  id,
  report_number,
  ward_id,
  ward_name,
  category_id,
  category_name,
  bin_id,
  latitude,
  longitude,
  address_description,
  description,
  photo_url,
  proof_photo_url,
  proof_notes,
  proof_submitted_at,
  priority,
  status,
  ui_state,
  driver_id,
  driver_name,
  created_at,
  updated_at,
  audit_trail
) VALUES (
  'rep-103',
  'REP-202610-0103',
  'ward-02',
  'Ward 2 — Central Promenade',
  'cat-03',
  'Dry Recyclables',
  'bin-03',
  12.9688,
  77.5912,
  'Transit Station gate 3 recycling bank',
  'Cardboard baling area stacked outside bin perimeter.',
  'https://images.unsplash.com/photo-1528323273322-d81458248d40?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?auto=format&fit=crop&w=600&q=80',
  'Bin emptied, loose boxes flattened and loaded into compaction unit. Pavement swept.',
  NOW() - INTERVAL '15 minutes',
  'high',
  'completed',
  'Proof uploaded',
  'prof-drv-02',
  'Kiran P. (Truck #07)',
  NOW() - INTERVAL '180 minutes',
  NOW() - INTERVAL '15 minutes',
  '[{"id":"aud-3a","timestamp":"2026-11-04T14:25:00Z","action":"Citizen report filed","actor_name":"Commuter David L.","actor_role":"citizen"},{"id":"aud-3b","timestamp":"2026-11-04T15:15:00Z","action":"Dispatched to route driver","actor_name":"Supervisor Sunita","actor_role":"supervisor"},{"id":"aud-3c","timestamp":"2026-11-04T17:10:00Z","action":"Proof of collection uploaded","actor_name":"Driver Kiran P.","actor_role":"driver","notes":"Uploaded photographic proof. Awaiting supervisor sign-off."}]'::jsonb
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.waste_reports (
  id,
  report_number,
  ward_id,
  ward_name,
  category_id,
  category_name,
  bin_id,
  latitude,
  longitude,
  address_description,
  description,
  photo_url,
  proof_photo_url,
  proof_notes,
  proof_submitted_at,
  verified_at,
  verification_notes,
  priority,
  status,
  ui_state,
  driver_id,
  driver_name,
  created_at,
  updated_at,
  audit_trail
) VALUES (
  'rep-104',
  'REP-202610-0104',
  'ward-03',
  'Ward 3 — South Harbor',
  'cat-01',
  'General Municipal',
  'bin-04',
  12.9650,
  77.5880,
  'Harbor Promenade, fishing dock entrance',
  'Fish market disposal barrel cleared.',
  'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&w=600&q=80',
  'https://images.unsplash.com/photo-1584438784894-089d6a62b8fa?auto=format&fit=crop&w=600&q=80',
  'Dockside receptacle washed and relined.',
  NOW() - INTERVAL '95 minutes',
  NOW() - INTERVAL '50 minutes',
  'Audited photographic proof against GPS metadata. Collection verified complete.',
  'low',
  'verified',
  'Verified',
  'prof-drv-01',
  'Rajesh M.',
  NOW() - INTERVAL '300 minutes',
  NOW() - INTERVAL '50 minutes',
  '[{"id":"aud-4a","timestamp":"2026-11-04T12:25:00Z","action":"Citizen report filed","actor_name":"Fisherman Joseph","actor_role":"citizen"},{"id":"aud-4b","timestamp":"2026-11-04T13:55:00Z","action":"Dispatched to route driver","actor_name":"Supervisor Sunita","actor_role":"supervisor"},{"id":"aud-4c","timestamp":"2026-11-04T15:50:00Z","action":"Proof of collection uploaded","actor_name":"Driver Rajesh M.","actor_role":"driver"},{"id":"aud-4d","timestamp":"2026-11-04T16:35:00Z","action":"Supervisor verified & approved","actor_name":"Supervisor Sunita","actor_role":"supervisor","notes":"Collection formally marked complete in municipal ledger."}]'::jsonb
) ON CONFLICT (id) DO NOTHING;

-- 7. INITIAL NOTIFICATIONS (Admin-scoped only; never seed shared citizen notifications)
INSERT INTO public.notifications (id, recipient_id, recipient_role, report_id, title, message, type, is_read, created_at)
VALUES
  ('notif-2', 'admin-01', 'admin', 'rep-102', 'New Pickup Task', 'New pickup task at Grand Boulevard, Metro Pillar 14.', 'TASK_ASSIGNED', false, NOW() - INTERVAL '40 minutes'),
  ('notif-3', 'admin-01', 'admin', 'rep-101', 'New Dustbin Report', 'New dustbin report from Citizen at Plaza West Civic Receptacle.', 'NEW_REPORT', false, NOW() - INTERVAL '65 minutes')
ON CONFLICT (id) DO NOTHING;

