import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import app from './fixture-app.js';
import { setPool, closePool } from '../src/config/database.js';

let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await closePool();
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

beforeEach(async () => {
  await closePool();
});

const sampleDriverId1 = '11111111-1111-1111-1111-111111111111';
const sampleDriverId2 = '22222222-2222-2222-2222-222222222222';
const sampleSupervisorId = '33333333-3333-3333-3333-333333333333';
const sampleAdminId = '44444444-4444-4444-4444-444444444444';
const sampleCitizenId = '55555555-5555-5555-5555-555555555555';

const sampleVehicleId1 = '66666666-6666-6666-6666-666666666666';
const sampleWardId1 = '77777777-7777-7777-7777-777777777777';
const sampleReportId1 = '88888888-8888-8888-8888-888888888888';
const sampleBinId1 = '99999999-9999-9999-9999-999999999999';

const sampleAssignmentId1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const sampleAssignmentId2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const sampleAssignmentId3 = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const sampleRecordId1 = 'dddddddd-dddd-dddd-dddd-dddddddddddd';

const driverAuthHeaders = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${sampleDriverId1}`,
  'x-test-role': 'driver',
};

const driver2AuthHeaders = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${sampleDriverId2}`,
  'x-test-role': 'driver',
};

const supervisorAuthHeaders = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${sampleSupervisorId}`,
  'x-test-role': 'supervisor',
};

const adminAuthHeaders = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${sampleAdminId}`,
  'x-test-role': 'admin',
};

const citizenAuthHeaders = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${sampleCitizenId}`,
  'x-test-role': 'citizen',
};

describe('GET /api/v1/driver/dashboard - Authentication and Authorization', () => {
  test('returns 401 Unauthorized when request is unauthenticated', async () => {
    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: { 'Content-Type': 'application/json' },
    });

    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Authentication required/i);
  });

  test('returns 403 Forbidden when supervisor attempts access', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: supervisorAuthHeaders,
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Forbidden.*driver/i);
  });

  test('allows admin access to driver dashboard', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
        }
        if (sql.includes('COUNT(*) FILTER')) {
          return { rows: [{ assigned: 0, in_progress: 0, completed: 0, awaiting_verification: 0, cancelled: 0, total: 0 }] };
        }
        if (sql.includes('SELECT COUNT(*)::int AS total')) {
          return { rows: [{ total: 0 }] };
        }
        if (sql.includes('SELECT') && sql.includes('FROM collection_assignments')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
  });

  test('returns 403 Forbidden when citizen attempts access', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleCitizenId, role: 'citizen', is_active: true }] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: citizenAuthHeaders,
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Forbidden.*driver/i);
  });

  test('returns 403 Forbidden when driver profile is inactive (is_active = false)', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: false }] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Forbidden.*inactive/i);
  });

  test('returns 403 Forbidden when driver profile is missing from database', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.status, 'error');
  });

  test('never trusts client-supplied driver identity in query params or headers', async () => {
    let capturedDriverId = null;

    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return {
            rows: [
              {
                id: sampleDriverId1,
                role: 'driver',
                is_active: true,
                full_name: 'Driver One',
                email: 'driver1@example.com',
                phone_number: '+919876543210',
              },
            ],
          };
        }
        if (sql.includes('COUNT(*) FILTER') && sql.includes('WHERE a.driver_id = $1')) {
          capturedDriverId = params[0];
          return {
            rows: [
              {
                assigned: 0,
                in_progress: 0,
                completed: 0,
                awaiting_verification: 0,
                cancelled: 0,
                total: 0,
              },
            ],
          };
        }
        if (sql.includes('SELECT COUNT(*)::int AS total')) {
          return { rows: [{ total: 0 }] };
        }
        if (sql.includes('SELECT') && sql.includes('FROM collection_assignments a')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    // Malicious client supplies another driver's ID in query parameters
    await fetch(`${baseUrl}/api/v1/driver/dashboard?driver_id=${sampleDriverId2}`, {
      headers: driverAuthHeaders,
    });

    assert.equal(
      capturedDriverId,
      sampleDriverId1,
      'Must derive driver ID strictly from authenticated req.user, ignoring query param spoofing'
    );
  });
});

describe('GET /api/v1/driver/dashboard - Data Isolation and Summary Counts', () => {
  const mockDriverProfile = {
    id: sampleDriverId1,
    role: 'driver',
    is_active: true,
    full_name: 'Rajesh Kumar',
    email: 'rajesh.driver@example.com',
    phone_number: '+919876500001',
  };

  test('returns accurate summary counts and driver profile', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [mockDriverProfile] };
        }
        if (sql.includes('COUNT(*) FILTER')) {
          assert.equal(params[0], sampleDriverId1);
          return {
            rows: [
              {
                assigned: 3,
                in_progress: 1,
                completed: 5,
                awaiting_verification: 2,
                cancelled: 1,
                total: 10,
              },
            ],
          };
        }
        if (sql.includes('SELECT COUNT(*)::int AS total')) {
          return { rows: [{ total: 10 }] };
        }
        if (sql.includes('SELECT') && sql.includes('FROM collection_assignments a')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');

    // Driver identity
    assert.equal(body.data.driver.id, sampleDriverId1);
    assert.equal(body.data.driver.full_name, 'Rajesh Kumar');
    assert.equal(body.data.driver.email, 'rajesh.driver@example.com');
    assert.equal(body.data.driver.phone_number, '+919876500001');

    // Summary counts
    assert.deepEqual(body.data.summary, {
      assigned: 3,
      in_progress: 1,
      completed: 5,
      awaiting_verification: 2,
      cancelled: 1,
      total: 10,
    });
  });

  test('data isolation: driver2 only queries assignments belonging to driver2', async () => {
    let queriedDriverId = null;

    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return {
            rows: [
              {
                id: sampleDriverId2,
                role: 'driver',
                is_active: true,
                full_name: 'Driver Two',
                email: 'driver2@example.com',
                phone_number: '+919876500002',
              },
            ],
          };
        }
        if (sql.includes('COUNT(*) FILTER') || sql.includes('FROM collection_assignments a')) {
          queriedDriverId = params[0];
          return { rows: [{ total: 0, assigned: 0, in_progress: 0, completed: 0, awaiting_verification: 0, cancelled: 0 }] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: driver2AuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.driver.id, sampleDriverId2);
    assert.equal(queriedDriverId, sampleDriverId2, 'Database query must strictly filter by driver 2 ID');
  });
});

describe('GET /api/v1/driver/dashboard - Detailed Assignments and Associations', () => {
  const mockAssignmentRow = {
    id: sampleAssignmentId1,
    assignment_code: 'ASN-20261020-ABCD',
    status: 'in_progress',
    scheduled_date: '2026-10-20',
    notes: 'Prioritize commercial entrance waste',
    started_at: '2026-10-20T08:00:00.000Z',
    completed_at: null,
    created_at: '2026-10-20T06:00:00.000Z',
    updated_at: '2026-10-20T08:00:00.000Z',
    // Vehicle details
    vehicle_id: sampleVehicleId1,
    vehicle_number: 'KA-01-EA-5544',
    vehicle_type: 'compactor',
    vehicle_capacity_kg: '5000.00',
    vehicle_status: 'in_use',
    // Report details
    report_id: sampleReportId1,
    report_number: 'REP-20261020-001',
    report_status: 'in_progress',
    report_description: 'Overflowing dumpster behind market',
    report_address_description: '123 Market Road, Ward 101',
    report_photo_url: 'https://storage.example.com/reports/overflow.jpg',
    report_priority: 'high',
    report_latitude: '12.9716000',
    report_longitude: '77.5946000',
    report_category_id: '11110000-0000-0000-0000-000000000000',
    waste_category_name: 'Organic Waste',
    // Bin details
    bin_id: sampleBinId1,
    bin_code: 'BIN-101-01',
    bin_address_description: 'Central Square Bin 1',
    bin_capacity_liters: 1100,
    bin_fill_level_percentage: 95,
    bin_status: 'full',
    bin_latitude: '12.9716000',
    bin_longitude: '77.5946000',
    // Ward details
    ward_id: sampleWardId1,
    ward_number: 101,
    ward_name: 'Ward 101 - Central Market',
    zone_name: 'Central Zone',
    // Collection record details
    record_id: sampleRecordId1,
    verification_status: 'pending',
    weight_collected_kg: '250.75',
    before_photo_url: 'https://storage.example.com/proof/before.jpg',
    after_photo_url: 'https://storage.example.com/proof/after.jpg',
    driver_notes: 'Bin emptied cleanly and surrounding area swept',
    supervisor_notes: null,
    collected_at: '2026-10-20T08:30:00.000Z',
    verified_at: null,
    verified_by: null,
  };

  test('formats nested rich entities and flat identifiers correctly', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return {
            rows: [
              {
                id: sampleDriverId1,
                role: 'driver',
                is_active: true,
                full_name: 'Rajesh Kumar',
                email: 'rajesh.driver@example.com',
                phone_number: '+919876500001',
              },
            ],
          };
        }
        if (sql.includes('COUNT(*) FILTER')) {
          return {
            rows: [
              {
                assigned: 0,
                in_progress: 1,
                completed: 0,
                awaiting_verification: 0,
                cancelled: 0,
                total: 1,
              },
            ],
          };
        }
        if (sql.includes('SELECT COUNT(*)::int AS total')) {
          return { rows: [{ total: 1 }] };
        }
        if (sql.includes('SELECT') && sql.includes('FROM collection_assignments a')) {
          return { rows: [mockAssignmentRow] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.assignments.length, 1);

    const item = body.data.assignments[0];

    // Core fields
    assert.equal(item.id, sampleAssignmentId1);
    assert.equal(item.assignment_code, 'ASN-20261020-ABCD');
    assert.equal(item.status, 'in_progress');
    assert.equal(item.scheduled_date, '2026-10-20');
    assert.equal(item.notes, 'Prioritize commercial entrance waste');

    // Flat references
    assert.equal(item.vehicle_id, sampleVehicleId1);
    assert.equal(item.vehicle_number, 'KA-01-EA-5544');
    assert.equal(item.report_id, sampleReportId1);
    assert.equal(item.report_number, 'REP-20261020-001');
    assert.equal(item.bin_id, sampleBinId1);
    assert.equal(item.bin_code, 'BIN-101-01');
    assert.equal(item.ward_id, sampleWardId1);
    assert.equal(item.ward_number, 101);
    assert.equal(item.ward_name, 'Ward 101 - Central Market');
    assert.equal(item.record_id, sampleRecordId1);
    assert.equal(item.verification_status, 'pending');

    // Nested Vehicle
    assert.deepEqual(item.vehicle, {
      id: sampleVehicleId1,
      vehicle_number: 'KA-01-EA-5544',
      vehicle_type: 'compactor',
      capacity_kg: 5000,
      status: 'in_use',
    });

    // Nested Report
    assert.deepEqual(item.report, {
      id: sampleReportId1,
      report_number: 'REP-20261020-001',
      status: 'in_progress',
      description: 'Overflowing dumpster behind market',
      address_description: '123 Market Road, Ward 101',
      photo_url: 'https://storage.example.com/reports/overflow.jpg',
      priority: 'high',
      latitude: 12.9716,
      longitude: 77.5946,
      category_name: 'Organic Waste',
    });

    // Nested Bin
    assert.deepEqual(item.bin, {
      id: sampleBinId1,
      bin_code: 'BIN-101-01',
      address_description: 'Central Square Bin 1',
      capacity_liters: 1100,
      fill_level_percentage: 95,
      status: 'full',
      latitude: 12.9716,
      longitude: 77.5946,
    });

    // Nested Ward
    assert.deepEqual(item.ward, {
      id: sampleWardId1,
      ward_number: 101,
      name: 'Ward 101 - Central Market',
      zone_name: 'Central Zone',
    });

    // Nested Collection Record
    assert.deepEqual(item.collection_record, {
      id: sampleRecordId1,
      verification_status: 'pending',
      weight_collected_kg: 250.75,
      before_photo_url: 'https://storage.example.com/proof/before.jpg',
      after_photo_url: 'https://storage.example.com/proof/after.jpg',
      driver_notes: 'Bin emptied cleanly and surrounding area swept',
      supervisor_notes: null,
      collected_at: '2026-10-20T08:30:00.000Z',
      verified_at: null,
      verified_by: null,
    });
  });

  test('gracefully handles bin-only or report-only assignments with null associations', async () => {
    const binOnlyRow = {
      id: sampleAssignmentId2,
      assignment_code: 'ASN-20261020-BIN1',
      status: 'assigned',
      scheduled_date: '2026-10-20',
      notes: null,
      started_at: null,
      completed_at: null,
      created_at: '2026-10-20T07:00:00.000Z',
      updated_at: '2026-10-20T07:00:00.000Z',
      vehicle_id: sampleVehicleId1,
      vehicle_number: 'KA-01-EA-5544',
      vehicle_type: 'mini_truck',
      vehicle_capacity_kg: '2000.00',
      vehicle_status: 'available',
      // Report is null
      report_id: null,
      report_number: null,
      report_status: null,
      report_description: null,
      report_address_description: null,
      report_photo_url: null,
      report_priority: null,
      report_latitude: null,
      report_longitude: null,
      report_category_id: null,
      waste_category_name: null,
      // Bin is present
      bin_id: sampleBinId1,
      bin_code: 'BIN-101-01',
      bin_address_description: 'Park Gate',
      bin_capacity_liters: 240,
      bin_fill_level_percentage: 80,
      bin_status: 'active',
      bin_latitude: '12.9716',
      bin_longitude: '77.5946',
      // Ward from bin
      ward_id: sampleWardId1,
      ward_number: 101,
      ward_name: 'Ward 101',
      zone_name: 'Zone A',
      // No collection record yet
      record_id: null,
      verification_status: null,
      weight_collected_kg: null,
      before_photo_url: null,
      after_photo_url: null,
      driver_notes: null,
      supervisor_notes: null,
      collected_at: null,
      verified_at: null,
      verified_by: null,
    };

    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: true }] };
        }
        if (sql.includes('COUNT(*) FILTER')) {
          return { rows: [{ assigned: 1, in_progress: 0, completed: 0, awaiting_verification: 0, cancelled: 0, total: 1 }] };
        }
        if (sql.includes('SELECT COUNT(*)::int AS total')) {
          return { rows: [{ total: 1 }] };
        }
        if (sql.includes('SELECT') && sql.includes('FROM collection_assignments a')) {
          return { rows: [binOnlyRow] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    const item = body.data.assignments[0];

    assert.equal(item.report, null);
    assert.equal(item.report_id, null);
    assert.ok(item.bin);
    assert.equal(item.bin.bin_code, 'BIN-101-01');
    assert.equal(item.collection_record, null);
    assert.equal(item.verification_status, null);
  });
});

describe('GET /api/v1/driver/dashboard - Pagination and Filtering', () => {
  test('supports custom page and limit and returns correct pagination metadata', async () => {
    let capturedLimit = null;
    let capturedOffset = null;

    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: true }] };
        }
        if (sql.includes('COUNT(*) FILTER')) {
          return { rows: [{ assigned: 15, in_progress: 5, completed: 25, awaiting_verification: 10, cancelled: 0, total: 45 }] };
        }
        if (sql.includes('SELECT COUNT(*)::int AS total')) {
          return { rows: [{ total: 45 }] };
        }
        if (sql.includes('SELECT') && sql.includes('FROM collection_assignments a')) {
          capturedLimit = params[params.length - 2];
          capturedOffset = params[params.length - 1];
          return {
            rows: [
              {
                id: sampleAssignmentId3,
                assignment_code: 'ASN-P2-01',
                status: 'assigned',
                scheduled_date: '2026-10-21',
              },
            ],
          };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard?page=2&limit=10`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(capturedLimit, 10);
    assert.equal(capturedOffset, 10); // (2 - 1) * 10 = 10
    assert.equal(body.pagination.page, 2);
    assert.equal(body.pagination.limit, 10);
    assert.equal(body.pagination.total, 45);
    assert.equal(body.pagination.totalPages, 5); // Math.ceil(45 / 10) = 5
  });

  test('validates pagination parameters: rejects invalid page or limit with 400', async () => {
    const invalidUrls = [
      `${baseUrl}/api/v1/driver/dashboard?page=0`,
      `${baseUrl}/api/v1/driver/dashboard?page=-1`,
      `${baseUrl}/api/v1/driver/dashboard?page=abc`,
      `${baseUrl}/api/v1/driver/dashboard?limit=0`,
      `${baseUrl}/api/v1/driver/dashboard?limit=-5`,
      `${baseUrl}/api/v1/driver/dashboard?limit=150`,
      `${baseUrl}/api/v1/driver/dashboard?limit=xyz`,
    ];

    for (const url of invalidUrls) {
      const res = await fetch(url, { headers: driverAuthHeaders });
      assert.equal(res.status, 400, `URL ${url} should return HTTP 400`);
      const body = await res.json();
      assert.equal(body.status, 'error');
    }
  });

  test('supports filtering by status (including awaiting_verification)', async () => {
    let capturedWhere = null;

    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: true }] };
        }
        if (sql.includes('COUNT(*) FILTER')) {
          return { rows: [{ assigned: 2, in_progress: 1, completed: 3, awaiting_verification: 2, cancelled: 0, total: 6 }] };
        }
        if (sql.includes('SELECT COUNT(*)::int AS total')) {
          capturedWhere = sql;
          return { rows: [{ total: 2 }] };
        }
        if (sql.includes('SELECT') && sql.includes('FROM collection_assignments a')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard?status=awaiting_verification`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 200);
    assert.ok(capturedWhere.includes("a.status = 'completed' AND cr.verification_status = 'pending'"));
  });

  test('validates status filter: rejects unknown status values with 400', async () => {
    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard?status=unknown_status`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /Invalid status filter/i);
  });

  test('supports filtering by scheduled_date and validates date format', async () => {
    let capturedDateParam = null;

    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: true }] };
        }
        if (sql.includes('COUNT(*) FILTER')) {
          return { rows: [{ assigned: 1, in_progress: 0, completed: 0, awaiting_verification: 0, cancelled: 0, total: 1 }] };
        }
        if (sql.includes('SELECT COUNT(*)::int AS total')) {
          capturedDateParam = params[1];
          return { rows: [{ total: 1 }] };
        }
        if (sql.includes('SELECT') && sql.includes('FROM collection_assignments a')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard?scheduled_date=2026-10-25`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 200);
    assert.equal(capturedDateParam, '2026-10-25');

    // Invalid date check
    const badRes = await fetch(`${baseUrl}/api/v1/driver/dashboard?scheduled_date=not-a-date`, {
      headers: driverAuthHeaders,
    });
    assert.equal(badRes.status, 400);
    const badBody = await badRes.json();
    assert.match(badBody.message, /Invalid scheduled_date filter/i);
  });

  test('handles empty results cleanly when driver has no assignments', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: true }] };
        }
        if (sql.includes('COUNT(*) FILTER')) {
          return { rows: [{ assigned: 0, in_progress: 0, completed: 0, awaiting_verification: 0, cancelled: 0, total: 0 }] };
        }
        if (sql.includes('SELECT COUNT(*)::int AS total')) {
          return { rows: [{ total: 0 }] };
        }
        if (sql.includes('SELECT') && sql.includes('FROM collection_assignments a')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.deepEqual(body.data.assignments, []);
    assert.deepEqual(body.data.summary, {
      assigned: 0,
      in_progress: 0,
      completed: 0,
      awaiting_verification: 0,
      cancelled: 0,
      total: 0,
    });
    assert.equal(body.pagination.total, 0);
    assert.equal(body.pagination.totalPages, 0);
  });

  test('masks internal database errors and returns 500 when query fails', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: true }] };
        }
        throw new Error('Database cluster failed with internal state: secret_connection_pool');
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/dashboard`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_connection_pool'), false);
  });
});

describe('GET /api/v1/driver/assignments/:assignmentId - Collection Details', () => {
  const mockAssignmentDetailRow = {
    id: sampleAssignmentId1,
    assignment_code: 'ASN-20261020-ABCD',
    status: 'in_progress',
    scheduled_date: '2026-10-20',
    notes: 'Fragile bins in residential area',
    started_at: '2026-10-20T08:00:00.000Z',
    completed_at: null,
    created_at: '2026-10-20T06:00:00.000Z',
    updated_at: '2026-10-20T08:00:00.000Z',
    vehicle_id: sampleVehicleId1,
    vehicle_number: 'KA-01-EA-5544',
    vehicle_type: 'compactor',
    vehicle_capacity_kg: '5000.00',
    vehicle_status: 'in_use',
    report_id: sampleReportId1,
    report_number: 'REP-20261020-001',
    report_status: 'in_progress',
    report_description: 'Overflowing dumpster behind market',
    report_address_description: '123 Market Road, Ward 101',
    report_photo_url: 'https://storage.example.com/reports/overflow.jpg',
    report_priority: 'high',
    report_latitude: '12.9716000',
    report_longitude: '77.5946000',
    report_category_id: '11110000-0000-0000-0000-000000000000',
    waste_category_name: 'Organic Waste',
    bin_id: sampleBinId1,
    bin_code: 'BIN-101-01',
    bin_address_description: 'Central Square Bin 1',
    bin_capacity_liters: 1100,
    bin_fill_level_percentage: 95,
    bin_status: 'full',
    bin_latitude: '12.9716000',
    bin_longitude: '77.5946000',
    ward_id: sampleWardId1,
    ward_number: 101,
    ward_name: 'Ward 101 - Central Market',
    zone_name: 'Central Zone',
    record_id: sampleRecordId1,
    verification_status: 'pending',
    weight_collected_kg: '250.75',
    before_photo_url: 'https://storage.example.com/proof/before.jpg',
    after_photo_url: 'https://storage.example.com/proof/after.jpg',
    driver_notes: 'Bin emptied cleanly',
    supervisor_notes: null,
    collected_at: '2026-10-20T08:30:00.000Z',
    verified_at: null,
    verified_by: null,
  };

  test('returns 200 with full assignment details for driver owned assignment', async () => {
    let capturedAssignmentId = null;
    let capturedDriverId = null;
    const executedQueries = [];

    setPool({
      query: async (sql, params) => {
        executedQueries.push(sql.trim());
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: true }] };
        }
        if (sql.includes('WHERE a.id = $1 AND a.driver_id = $2')) {
          capturedAssignmentId = params[0];
          capturedDriverId = params[1];
          return { rows: [mockAssignmentDetailRow] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/assignments/${sampleAssignmentId1}`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');

    assert.equal(capturedAssignmentId, sampleAssignmentId1);
    assert.equal(capturedDriverId, sampleDriverId1);

    const data = body.data;
    assert.equal(data.id, sampleAssignmentId1);
    assert.equal(data.assignment_code, 'ASN-20261020-ABCD');
    assert.equal(data.status, 'in_progress');
    assert.equal(data.scheduled_date, '2026-10-20');
    assert.equal(data.notes, 'Fragile bins in residential area');
    assert.equal(data.started_at, '2026-10-20T08:00:00.000Z');
    assert.equal(data.completed_at, null);

    // Associations
    assert.equal(data.vehicle.id, sampleVehicleId1);
    assert.equal(data.vehicle.vehicle_number, 'KA-01-EA-5544');
    assert.equal(data.vehicle.capacity_kg, 5000);

    assert.equal(data.report.id, sampleReportId1);
    assert.equal(data.report.report_number, 'REP-20261020-001');
    assert.equal(data.report.category_name, 'Organic Waste');

    assert.equal(data.bin.id, sampleBinId1);
    assert.equal(data.bin.bin_code, 'BIN-101-01');

    assert.equal(data.ward.id, sampleWardId1);
    assert.equal(data.ward.ward_number, 101);

    assert.equal(data.collection_record.id, sampleRecordId1);
    assert.equal(data.collection_record.verification_status, 'pending');
    assert.equal(data.collection_record.weight_collected_kg, 250.75);

    // Verify read-only: no UPDATE, INSERT, or DELETE queries were executed
    const hasMutations = executedQueries.some((q) =>
      q.startsWith('UPDATE') || q.startsWith('INSERT') || q.startsWith('DELETE')
    );
    assert.equal(hasMutations, false, 'GET collection details endpoint must be strictly read-only');
  });

  test('returns 400 Bad Request when assignmentId is not a valid UUID', async () => {
    const invalidIds = ['123', 'not-a-uuid', 'abc-def', '99999999-9999-9999-9999'];

    for (const id of invalidIds) {
      const res = await fetch(`${baseUrl}/api/v1/driver/assignments/${id}`, {
        headers: driverAuthHeaders,
      });

      assert.equal(res.status, 400, `Expected 400 for invalid ID: ${id}`);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Invalid assignment ID format/i);
    }
  });

  test('returns 401 Unauthorized when request is unauthenticated', async () => {
    const res = await fetch(`${baseUrl}/api/v1/driver/assignments/${sampleAssignmentId1}`, {
      headers: { 'Content-Type': 'application/json' },
    });

    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Authentication required/i);
  });

  test('returns 403 Forbidden when non-driver roles (supervisor, citizen) attempt access', async () => {
    const unauthorizedHeaders = [
      { headers: supervisorAuthHeaders, role: 'supervisor' },
      { headers: citizenAuthHeaders, role: 'citizen' },
    ];

    for (const { headers, role } of unauthorizedHeaders) {
      setPool({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE id = $1')) {
            return { rows: [{ id: params[0], role, is_active: true }] };
          }
          return { rows: [] };
        },
        end: async () => {},
      });

      const res = await fetch(`${baseUrl}/api/v1/driver/assignments/${sampleAssignmentId1}`, {
        headers,
      });

      assert.equal(res.status, 403, `Expected 403 for role ${role}`);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Forbidden.*driver/i);
    }
  });

  test('returns 403 Forbidden when driver profile is inactive (is_active = false)', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: false }] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/assignments/${sampleAssignmentId1}`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Forbidden.*inactive/i);
  });

  test('returns 404 Not Found when assignment does not exist in database', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: true }] };
        }
        if (sql.includes('WHERE a.id = $1 AND a.driver_id = $2')) {
          return { rows: [] }; // No matching assignment
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/assignments/${sampleAssignmentId1}`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Collection assignment not found/i);
  });

  test('ownership isolation: returns 404 when assignment belongs to another driver', async () => {
    // Driver 2 attempts to fetch Driver 1's assignment
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId2, role: 'driver', is_active: true }] };
        }
        if (sql.includes('WHERE a.id = $1 AND a.driver_id = $2')) {
          // SQL enforces a.driver_id = $2 (driver 2). Since assignment belongs to driver 1, 0 rows returned
          if (params[0] === sampleAssignmentId1 && params[1] === sampleDriverId2) {
            return { rows: [] };
          }
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/assignments/${sampleAssignmentId1}`, {
      headers: driver2AuthHeaders,
    });

    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Collection assignment not found/i);
  });

  test('correctly supports report-only assignment without errors', async () => {
    const reportOnlyRow = {
      ...mockAssignmentDetailRow,
      id: sampleAssignmentId2,
      bin_id: null,
      bin_code: null,
      bin_address_description: null,
      bin_capacity_liters: null,
      bin_fill_level_percentage: null,
      bin_status: null,
      bin_latitude: null,
      bin_longitude: null,
    };

    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: true }] };
        }
        if (sql.includes('WHERE a.id = $1 AND a.driver_id = $2')) {
          return { rows: [reportOnlyRow] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/assignments/${sampleAssignmentId2}`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.data.report);
    assert.equal(body.data.bin, null);
    assert.equal(body.data.bin_id, null);
  });

  test('correctly supports bin-only assignment without errors', async () => {
    const binOnlyRow = {
      ...mockAssignmentDetailRow,
      id: sampleAssignmentId3,
      report_id: null,
      report_number: null,
      report_status: null,
      report_description: null,
      report_address_description: null,
      report_photo_url: null,
      report_priority: null,
      report_latitude: null,
      report_longitude: null,
      report_category_id: null,
      waste_category_name: null,
    };

    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: true }] };
        }
        if (sql.includes('WHERE a.id = $1 AND a.driver_id = $2')) {
          return { rows: [binOnlyRow] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/assignments/${sampleAssignmentId3}`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.data.bin);
    assert.equal(body.data.report, null);
    assert.equal(body.data.report_id, null);
  });

  test('masks internal database errors and returns 500 when lookup fails', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId1, role: 'driver', is_active: true }] };
        }
        throw new Error('Database cluster failed with internal state: secret_connection_pool');
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/driver/assignments/${sampleAssignmentId1}`, {
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_connection_pool'), false);
  });
});
