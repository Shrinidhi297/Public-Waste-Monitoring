import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  handleRequest,
  setTokenVerifier,
  resetTokenVerifier,
} from '../../database/supabase/functions/driver-assignment-details/index.ts';
import { setDbClient, resetDbClient } from '../../database/supabase/functions/driver-assignment-details/db.ts';

const sampleDriverProfileId = '11111111-1111-1111-1111-111111111111';
const sampleDriver2ProfileId = '22222222-2222-2222-2222-222222222222';
const sampleSupervisorProfileId = '33333333-3333-3333-3333-333333333333';
const sampleAdminProfileId = '44444444-4444-4444-4444-444444444444';
const sampleCitizenProfileId = '55555555-5555-5555-5555-555555555555';

const sampleAssignmentId1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const sampleAssignmentId2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const sampleVehicleId1 = '66666666-6666-6666-6666-666666666666';
const sampleWardId1 = '77777777-7777-7777-7777-777777777777';
const sampleReportId1 = '88888888-8888-8888-8888-888888888888';
const sampleBinId1 = '99999999-9999-9999-9999-999999999999';
const sampleRecordId1 = 'dddddddd-dddd-dddd-dddd-dddddddddddd';

const testEnv = {
  NODE_ENV: 'test',
  FRONTEND_ORIGINS: 'https://waste-monitoring.vercel.app,http://localhost:5173',
  CLERK_SECRET_KEY: 'sk_test_sample',
};

const mockAssignmentDetailRow = {
  id: sampleAssignmentId1,
  assignment_code: 'ASN-20261020-EDGE',
  status: 'in_progress',
  scheduled_date: '2026-10-20',
  notes: 'Edge Function migration slice test',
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

describe('Supabase Edge Function: driver-assignment-details', () => {
  beforeEach(() => {
    setTokenVerifier(async token=>({sub:token.replace(/^fixture:/,"")}));
    resetDbClient();
  });

  afterEach(() => {
    resetTokenVerifier();
    resetDbClient();
  });

  // 1. CORS & Preflight Verification
  describe('CORS and Preflight Handling', () => {
    test('handles OPTIONS preflight for allowed origin with 204 and CORS headers', async () => {
      const req = new Request('https://edge.example.com/driver-assignment-details', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://waste-monitoring.vercel.app',
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'Authorization,Content-Type',
        },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 204);
      assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://waste-monitoring.vercel.app');
      assert.equal(res.headers.get('Access-Control-Allow-Credentials'), 'true');
      assert.match(res.headers.get('Access-Control-Allow-Methods'), /GET/);
    });

    test('rejects preflight from unauthorized origin with 403 Forbidden', async () => {
      const req = new Request('https://edge.example.com/driver-assignment-details', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://evil-attacker.com',
          'Access-Control-Request-Method': 'GET',
        },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Not allowed by CORS/i);
    });

    test('rejects GET request from unauthorized origin with 403 Forbidden', async () => {
      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: {
          Origin: 'https://malicious-site.com',
          Authorization: `Bearer fixture:${sampleDriverProfileId}`,
        },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Not allowed by CORS/i);
    });
  });

  // 2. HTTP Method and UUID Format Validation
  describe('Method & Parameter Validation', () => {
    test('returns 405 Method Not Allowed for non-GET requests', async () => {
      const methods = ['POST', 'PUT', 'DELETE', 'PATCH'];
      for (const method of methods) {
        const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
          method,
          headers: {
            Authorization: `Bearer fixture:${sampleDriverProfileId}`,
          },
        });

        const res = await handleRequest(req, testEnv);
        assert.equal(res.status, 405, `Expected 405 for method ${method}`);
        const body = await res.json();
        assert.equal(body.status, 'error');
        assert.match(body.message, /Method Not Allowed/i);
      }
    });

    test('returns 400 Bad Request for invalid assignment UUID formats', async () => {
      const invalidIds = ['not-a-uuid', '123', 'invalid-uuid-format', '11111111-2222-3333-4444'];
      for (const id of invalidIds) {
        const req = new Request(`https://edge.example.com/driver-assignment-details/${id}`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer fixture:${sampleDriverProfileId}`,
          },
        });

        const res = await handleRequest(req, testEnv);
        assert.equal(res.status, 400, `Expected 400 for invalid ID ${id}`);
        const body = await res.json();
        assert.equal(body.status, 'error');
        assert.match(body.message, /Invalid assignment ID format/i);
      }
    });
  });

  // 3. Authentication & Clerk Token Verification
  describe('Authentication & Clerk Token Verification', () => {
    test('returns 401 when Authorization header is missing', async () => {
      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Authentication required/i);
    });

    test('returns 401 when Authorization header is malformed', async () => {
      const malformedHeaders = ['Basic dXNlcjpwYXNz', 'Token 12345', 'Bearer', 'Invalid'];
      for (const auth of malformedHeaders) {
        const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
          method: 'GET',
          headers: { Authorization: auth },
        });

        const res = await handleRequest(req, testEnv);
        assert.equal(res.status, 401, `Expected 401 for header: "${auth}"`);
        const body = await res.json();
        assert.equal(body.status, 'error');
        assert.match(body.message, /(Malformed Authorization header|Empty Bearer token)/i);
      }
    });

    test('returns 401 when Clerk token verification fails (invalid/expired JWT)', async () => {
      setTokenVerifier(async () => {
        throw new Error('JWT signature is invalid');
      });

      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: { Authorization: 'Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.invalid.signature' },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Invalid session token/i);
    });

    test('returns 401 when Clerk token is missing sub claim', async () => {
      setTokenVerifier(async () => {
        return { exp: 9999999999 }; // missing sub
      });

      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: { Authorization: 'Bearer valid_token_without_sub' },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Invalid session token/i);
    });

    test('returns 401 when Clerk identity does not map to any database profile', async () => {
      setTokenVerifier(async () => {
        return { sub: 'user_clerk_unmapped_123' };
      });

      setDbClient({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
            return { rows: [] }; // no profile
          }
          return { rows: [] };
        },
      });

      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: { Authorization: 'Bearer valid_token_unmapped' },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /User profile not found for authenticated Clerk identity/i);
    });

    test('strictly rejects mock UUID authentication when NODE_ENV is production', async () => {
      const prodEnv = { ...testEnv, NODE_ENV: 'production' };
      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${sampleDriverProfileId}` },
      });

      const res = await handleRequest(req, prodEnv);
      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Invalid session token/i);
    });
  });

  // 4. Role Authorization & Active Profile Checks
  describe('Role Authorization & Profile Status', () => {
    test('returns 403 Forbidden when profile is inactive (is_active = false)', async () => {
      setDbClient({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
            return { rows: [{ id: sampleDriverProfileId, role: 'driver', is_active: false }] };
          }
          return { rows: [] };
        },
      });

      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: { Authorization: `Bearer fixture:${sampleDriverProfileId}` },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Forbidden.*inactive/i);
    });

    test('returns 403 Forbidden when supervisor attempts access', async () => {
      setDbClient({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
            return { rows: [{ id: sampleSupervisorProfileId, role: 'supervisor', is_active: true }] };
          }
          return { rows: [] };
        },
      });

      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: { Authorization: `Bearer fixture:${sampleSupervisorProfileId}` },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Forbidden.*driver/i);
    });

    test('allows admin access to assignment details', async () => {
      setDbClient({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
            return { rows: [{ id: sampleAdminProfileId, role: 'admin', is_active: true }] };
          }
          if (sql.includes('SELECT') && sql.includes('FROM collection_assignments')) {
            return {
              rows: [{
                id: sampleAssignmentId1,
                assignment_code: 'ASN-001',
                status: 'assigned',
                scheduled_date: '2026-10-24',
                notes: 'Test',
                started_at: null,
                completed_at: null,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                vehicle_id: null,
                vehicle_number: null,
                vehicle_type: null,
                vehicle_capacity_kg: null,
                vehicle_status: null,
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
                bin_id: null,
                bin_code: null,
                bin_latitude: null,
                bin_longitude: null,
                bin_address_description: null,
                bin_capacity_liters: null,
                bin_fill_level_percentage: null,
                bin_status: null,
                ward_id: null,
                ward_number: null,
                ward_name: null,
                record_id: null,
                weight_collected_kg: null,
                before_photo_url: null,
                after_photo_url: null,
                driver_notes: null,
                collected_at: null,
                verified_by: null,
                verification_status: null,
                supervisor_notes: null,
                verified_at: null,
              }],
            };
          }
          return { rows: [] };
        },
      });

      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: { Authorization: `Bearer fixture:${sampleAdminProfileId}` },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, 'success');
    });

    test('returns 403 Forbidden when citizen attempts access', async () => {
      setDbClient({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
            return { rows: [{ id: sampleCitizenProfileId, role: 'citizen', is_active: true }] };
          }
          return { rows: [] };
        },
      });

      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: { Authorization: `Bearer fixture:${sampleCitizenProfileId}` },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Forbidden.*driver/i);
    });
  });

  // 5. Assignment Ownership & Nonexistence Isolation
  describe('Assignment Ownership & Existence Checks', () => {
    test('returns 404 Not Found when assignment does not exist in database', async () => {
      setDbClient({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
            return { rows: [{ id: sampleDriverProfileId, role: 'driver', is_active: true }] };
          }
          if (sql.includes('WHERE a.id = $1 AND a.driver_id = $2')) {
            return { rows: [] };
          }
          return { rows: [] };
        },
      });

      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: { Authorization: `Bearer fixture:${sampleDriverProfileId}` },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 404);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Collection assignment not found/i);
    });

    test('ownership isolation: returns 404 when driver attempts to access another driver assignment', async () => {
      let queriedDriverId = null;
      let queriedAssignmentId = null;

      // Driver 2 tries to access Assignment 1 (which belongs to Driver 1)
      setDbClient({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
            return { rows: [{ id: sampleDriver2ProfileId, role: 'driver', is_active: true }] };
          }
          if (sql.includes('WHERE a.id = $1 AND a.driver_id = $2')) {
            queriedAssignmentId = params[0];
            queriedDriverId = params[1];
            // Since assignment 1 belongs to driver 1, query for driver 2 returns 0 rows
            return { rows: [] };
          }
          return { rows: [] };
        },
      });

      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: { Authorization: `Bearer fixture:${sampleDriver2ProfileId}` },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 404);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Collection assignment not found/i);

      // Verify that query enforced driver 2's ID, not driver 1
      assert.equal(queriedAssignmentId, sampleAssignmentId1);
      assert.equal(queriedDriverId, sampleDriver2ProfileId);
    });
  });

  // 6. Successful Authorized Retrieval
  describe('Successful Authorized Details Retrieval', () => {
    test('returns 200 with full structured details via path parameter', async () => {
      let capturedAssignmentId = null;
      let capturedDriverId = null;

      setDbClient({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
            return { rows: [{ id: sampleDriverProfileId, role: 'driver', is_active: true }] };
          }
          if (sql.includes('WHERE a.id = $1 AND a.driver_id = $2')) {
            capturedAssignmentId = params[0];
            capturedDriverId = params[1];
            return { rows: [mockAssignmentDetailRow] };
          }
          return { rows: [] };
        },
      });

      const req = new Request(
        `https://edge.example.com/functions/v1/driver-assignment-details/${sampleAssignmentId1}`,
        {
          method: 'GET',
          headers: {
            Origin: 'https://waste-monitoring.vercel.app',
            Authorization: `Bearer fixture:${sampleDriverProfileId}`,
          },
        }
      );

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://waste-monitoring.vercel.app');

      const body = await res.json();
      assert.equal(body.status, 'success');
      assert.equal(capturedAssignmentId, sampleAssignmentId1);
      assert.equal(capturedDriverId, sampleDriverProfileId);

      const data = body.data;
      assert.equal(data.id, sampleAssignmentId1);
      assert.equal(data.assignment_code, 'ASN-20261020-EDGE');
      assert.equal(data.status, 'in_progress');
      assert.equal(data.scheduled_date, '2026-10-20');
      assert.equal(data.notes, 'Edge Function migration slice test');

      // Vehicle
      assert.equal(data.vehicle.id, sampleVehicleId1);
      assert.equal(data.vehicle.vehicle_number, 'KA-01-EA-5544');
      assert.equal(data.vehicle.capacity_kg, 5000);

      // Report
      assert.equal(data.report.id, sampleReportId1);
      assert.equal(data.report.report_number, 'REP-20261020-001');
      assert.equal(data.report.category_name, 'Organic Waste');

      // Bin
      assert.equal(data.bin.id, sampleBinId1);
      assert.equal(data.bin.bin_code, 'BIN-101-01');

      // Ward
      assert.equal(data.ward.id, sampleWardId1);
      assert.equal(data.ward.ward_number, 101);

      // Collection Record
      assert.equal(data.collection_record.id, sampleRecordId1);
      assert.equal(data.collection_record.verification_status, 'pending');
      assert.equal(data.collection_record.weight_collected_kg, 250.75);
    });

    test('supports assignmentId query parameter as well', async () => {
      setDbClient({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
            return { rows: [{ id: sampleDriverProfileId, role: 'driver', is_active: true }] };
          }
          if (sql.includes('WHERE a.id = $1 AND a.driver_id = $2')) {
            return { rows: [mockAssignmentDetailRow] };
          }
          return { rows: [] };
        },
      });

      const req = new Request(
        `https://edge.example.com/driver-assignment-details?assignmentId=${sampleAssignmentId1}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer fixture:${sampleDriverProfileId}`,
          },
        }
      );

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, 'success');
      assert.equal(body.data.id, sampleAssignmentId1);
    });

    test('successfully authenticates via verified Clerk JWT with sub claim', async () => {
      const clerkSubId = 'user_clerk_verified_driver_999';

      setTokenVerifier(async (token, options) => {
        assert.equal(token, 'valid_clerk_jwt_token');
        assert.equal(options.secretKey, 'sk_test_sample');
        return { sub: clerkSubId, email: 'driver@citywaste.gov' };
      });

      setDbClient({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
            assert.equal(params[0], clerkSubId);
            return {
              rows: [{
                id: sampleDriverProfileId,
                clerk_user_id: clerkSubId,
                role: 'driver',
                is_active: true,
                full_name: 'Driver Alex',
              }],
            };
          }
          if (sql.includes('WHERE a.id = $1 AND a.driver_id = $2')) {
            assert.equal(params[0], sampleAssignmentId1);
            assert.equal(params[1], sampleDriverProfileId);
            return { rows: [mockAssignmentDetailRow] };
          }
          return { rows: [] };
        },
      });

      const req = new Request(
        `https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`,
        {
          method: 'GET',
          headers: {
            Authorization: 'Bearer valid_clerk_jwt_token',
          },
        }
      );

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, 'success');
      assert.equal(body.data.id, sampleAssignmentId1);
    });
  });

  // 7. Safe Error Handling
  describe('Safe Server Error Masking', () => {
    test('returns 500 Internal Server Error without leaking SQL, DB hosts, or stack traces', async () => {
      setDbClient({
        query: async () => {
          throw new Error('FATAL: password authentication failed for user "postgres_secret_owner" at postgres://db.supabase.co:5432');
        },
      });

      const req = new Request(`https://edge.example.com/driver-assignment-details/${sampleAssignmentId1}`, {
        method: 'GET',
        headers: { Authorization: `Bearer fixture:${sampleDriverProfileId}` },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 500);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.equal(body.message, 'Internal Server Error');
      assert.ok(body.timestamp);
      // Ensure secrets are never leaked in payload
      assert.equal(JSON.stringify(body).includes('postgres_secret_owner'), false);
      assert.equal(JSON.stringify(body).includes('password authentication failed'), false);
    });
  });
});
