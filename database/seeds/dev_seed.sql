-- seeds/dev_seed.sql
-- Development seed data for Public Waste Collection Monitoring System.
--
-- SAFETY: This file must never be executed against a production database.
-- All identities are synthetic. All Clerk IDs are non-functional mock values.
-- All emails use RFC 2606 reserved domains (@example.com).
-- All inserts use ON CONFLICT DO NOTHING for idempotent reruns.

-- ─── WARDS ──────────────────────────────────────────────────────────────────
INSERT INTO wards (ward_number, name, zone_name, description)
VALUES
  (101, 'Ward 101 - Central Market', 'Central Zone', 'Covers the central market, bus stand, and surrounding commercial streets.'),
  (102, 'Ward 102 - Tech Corridor',  'North Zone',   'Industrial and tech park area along the northern bypass.')
ON CONFLICT (ward_number) DO NOTHING;

-- ─── WASTE CATEGORIES ───────────────────────────────────────────────────────
INSERT INTO waste_categories (code, name, color_code, description)
VALUES
  ('ORGANIC',    'Organic / Wet Waste',  '#22c55e', 'Food scraps, garden waste, and biodegradable materials.'),
  ('RECYCLABLE', 'Dry / Recyclable',     '#3b82f6', 'Paper, cardboard, plastics, metals, and glass.'),
  ('HAZARDOUS',  'Hazardous Waste',      '#ef4444', 'Batteries, chemicals, e-waste, and medical waste.'),
  ('GENERAL',    'General / Mixed Waste','#6b7280', 'Non-recyclable and non-hazardous residual waste.')
ON CONFLICT (code) DO NOTHING;

-- ─── PROFILES ───────────────────────────────────────────────────────────────
-- Clerk IDs are mock values prefixed with mock_clerk_ to make them
-- immediately identifiable as non-functional development identifiers.

INSERT INTO profiles (clerk_user_id, email, full_name, role, ward_id)
VALUES
  ('mock_clerk_admin_01',
   'admin@example.com',
   'Dev Admin User',
   'admin',
   NULL),

  ('mock_clerk_sup_01',
   'supervisor.w101@example.com',
   'Dev Supervisor Ward 101',
   'admin',
   (SELECT id FROM wards WHERE ward_number = 101)),

  ('mock_clerk_drv_01',
   'driver.ravi@example.com',
   'Dev Driver Ravi',
   'admin',
   (SELECT id FROM wards WHERE ward_number = 101)),

  ('mock_clerk_drv_02',
   'driver.anita@example.com',
   'Dev Driver Anita',
   'admin',
   (SELECT id FROM wards WHERE ward_number = 102)),

  ('mock_clerk_cit_01',
   'citizen.priya@example.com',
   'Dev Citizen Priya',
   'citizen',
   NULL),

  ('mock_clerk_cit_02',
   'citizen.rahul@example.com',
   'Dev Citizen Rahul',
   'citizen',
   NULL)
ON CONFLICT (clerk_user_id) DO NOTHING;

-- Assign supervisor to Ward 101
UPDATE wards
SET supervisor_id = (SELECT id FROM profiles WHERE clerk_user_id = 'mock_clerk_sup_01')
WHERE ward_number = 101
  AND supervisor_id IS NULL;

-- ─── COLLECTION VEHICLES ────────────────────────────────────────────────────
INSERT INTO collection_vehicles (vehicle_number, vehicle_type, capacity_kg, ward_id, assigned_driver_id, status)
VALUES
  ('KA-01-E-1001',
   'compactor',
   3000.00,
   (SELECT id FROM wards WHERE ward_number = 101),
   (SELECT id FROM profiles WHERE clerk_user_id = 'mock_clerk_drv_01'),
   'available'),

  ('KA-01-E-2002',
   'electric_cart',
   800.00,
   (SELECT id FROM wards WHERE ward_number = 102),
   NULL,
   'available')
ON CONFLICT (vehicle_number) DO NOTHING;

-- ─── BINS ───────────────────────────────────────────────────────────────────
INSERT INTO bins (bin_code, ward_id, category_id, latitude, longitude, address_description, capacity_liters, fill_level_percentage, status)
VALUES
  ('BIN-W101-001',
   (SELECT id FROM wards WHERE ward_number = 101),
   (SELECT id FROM waste_categories WHERE code = 'ORGANIC'),
   12.9716, 77.5946,
   'Near Central Market Main Gate, Ward 101',
   240, 70, 'active'),

  ('BIN-W101-002',
   (SELECT id FROM wards WHERE ward_number = 101),
   (SELECT id FROM waste_categories WHERE code = 'RECYCLABLE'),
   12.9720, 77.5950,
   'Bus Stand Entrance, Ward 101',
   360, 30, 'active'),

  ('BIN-W102-001',
   (SELECT id FROM wards WHERE ward_number = 102),
   (SELECT id FROM waste_categories WHERE code = 'GENERAL'),
   13.0100, 77.6150,
   'Tech Park Gate 2, Ward 102',
   240, 90, 'full'),

  ('BIN-W102-002',
   (SELECT id FROM wards WHERE ward_number = 102),
   NULL,
   13.0110, 77.6160,
   'North Bypass Junction, Ward 102',
   120, 10, 'active')
ON CONFLICT (bin_code) DO NOTHING;
