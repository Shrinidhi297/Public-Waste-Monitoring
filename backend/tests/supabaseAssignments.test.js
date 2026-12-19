import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../../database/supabase/functions/assignments/index.ts';
import { setTokenVerifier, resetTokenVerifier } from '../../database/supabase/functions/_shared/auth.ts';
import { setDbClient, resetDbClient } from '../../database/supabase/functions/_shared/db.ts';

const sampleDriverProfileId = '11111111-1111-1111-1111-111111111111';
const sampleSupervisorProfileId = '33333333-3333-3333-3333-333333333333';
const sampleCitizenProfileId = '55555555-5555-5555-5555-555555555555';
const sampleAssignmentId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const sampleVehicleId = '66666666-6666-6666-6666-666666666666';
const sampleReportId = '88888888-8888-8888-8888-888888888888';

const testEnv = {
  NODE_ENV: 'test',
  FRONTEND_ORIGINS: 'https://waste-monitoring.vercel.app,http://localhost:5173',
  CLERK_SECRET_KEY: 'sk_test_sample',
};

describe('Supabase Edge Function: assignments', () => {
  beforeEach(() => {
    setTokenVerifier(async token=>({sub:token.replace(/^fixture:/,"")}));
    resetDbClient();
  });

  afterEach(() => {
    resetTokenVerifier();
    resetDbClient();
  });

  test('POST /assignments rejects citizen with 403 Forbidden', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (/FROM profiles WHERE (clerk_user_)?id =/.test(sql)) {
          return { rows: [{ id: sampleCitizenProfileId, role: 'citizen', is_active: true }] };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/assignments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer fixture:${sampleCitizenProfileId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ report_id: sampleReportId, vehicle_id: sampleVehicleId, driver_id: sampleDriverProfileId }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /Forbidden.*supervisors and admins/i);
  });

  test('POST /assignments requires at least report_id or bin_id', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (/FROM profiles WHERE (clerk_user_)?id =/.test(sql)) {
          return { rows: [{ id: sampleSupervisorProfileId, role: 'supervisor', is_active: true }] };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/assignments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer fixture:${sampleSupervisorProfileId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ vehicle_id: sampleVehicleId, driver_id: sampleDriverProfileId }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /at least one of: report_id or bin_id/i);
  });

  test('POST /assignments successfully creates assignment atomically', async () => {
    const executedQueries = [];

    setDbClient({
      query: async (sql, params) => {
        executedQueries.push(sql);
        if (/FROM profiles WHERE (clerk_user_)?id =/.test(sql) && params?.[0] === sampleSupervisorProfileId) {
          return { rows: [{ id: sampleSupervisorProfileId, role: 'supervisor', is_active: true }] };
        }
        if (/FROM profiles WHERE (clerk_user_)?id =/.test(sql) && params?.[0] === sampleDriverProfileId) {
          return { rows: [{ id: sampleDriverProfileId, role: 'driver', is_active: true, ward_id: null }] };
        }
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) {
          return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
        }
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'verified', deleted_at: null, bin_id: null, ward_id: '77777777-7777-7777-7777-777777777777' }] };
        }
        if (sql.includes('FROM collection_assignments WHERE status IN (\'assigned\', \'in_progress\')')) {
          return { rows: [] }; // no active conflict
        }
        if (sql.includes('INSERT INTO collection_assignments')) {
          return {
            rows: [{
              id: sampleAssignmentId,
              assignment_code: 'ASN-20261020-TEST',
              report_id: sampleReportId,
              bin_id: null,
              vehicle_id: sampleVehicleId,
              driver_id: sampleDriverProfileId,
              status: 'assigned',
            }],
          };
        }
        if (sql.includes('UPDATE waste_reports SET status = \'assigned\'')) {
          return { rows: [{ id: sampleReportId }] };
        }
        if (sql.includes('INSERT INTO report_status_history')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/assignments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer fixture:${sampleSupervisorProfileId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        report_id: sampleReportId,
        vehicle_id: sampleVehicleId,
        driver_id: sampleDriverProfileId,
        scheduled_date: '2026-10-20',
      }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.id, sampleAssignmentId);

    // Verify atomic transactions included report update and history insert
    const hasReportUpdate = executedQueries.some((q) => q.includes("UPDATE waste_reports SET status = 'assigned'"));
    const hasHistoryInsert = executedQueries.some((q) => q.includes('INSERT INTO report_status_history'));
    assert.equal(hasReportUpdate, true, 'Must update report status to assigned');
    assert.equal(hasHistoryInsert, true, 'Must record report status transition in history');
  });

  test('PATCH /assignments/:id/start allows assigned driver to start assignment', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (/FROM profiles WHERE (clerk_user_)?id =/.test(sql)) {
          return { rows: [{ id: sampleDriverProfileId, role: 'driver', is_active: true }] };
        }
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return {
            rows: [{
              id: sampleAssignmentId,
              assignment_code: 'ASN-20261020-TEST',
              report_id: sampleReportId,
              bin_id: null,
              driver_id: sampleDriverProfileId,
              status: 'assigned',
            }],
          };
        }
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'assigned', deleted_at: null }] };
        }
        if (sql.includes('UPDATE collection_assignments')) {
          return {
            rows: [{
              id: sampleAssignmentId,
              status: 'in_progress',
              started_at: '2026-10-20T08:00:00.000Z',
            }],
          };
        }
        if (sql.includes('UPDATE waste_reports SET status = \'in_progress\'')) {
          return { rows: [{ id: sampleReportId }] };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/assignments/${sampleAssignmentId}/start`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer fixture:${sampleDriverProfileId}`,
      },
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.status, 'in_progress');
  });

  test('PATCH /assignments/:id/complete updates assignment to completed and creates record', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (/FROM profiles WHERE (clerk_user_)?id =/.test(sql)) {
          return { rows: [{ id: sampleDriverProfileId, role: 'driver', is_active: true }] };
        }
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return {
            rows: [{
              id: sampleAssignmentId,
              assignment_code: 'ASN-20261020-TEST',
              driver_id: sampleDriverProfileId,
              status: 'in_progress',
            }],
          };
        }
        if (sql.includes('UPDATE collection_assignments')) {
          return {
            rows: [{
              id: sampleAssignmentId,
              status: 'completed',
              completed_at: '2026-10-20T09:00:00.000Z',
            }],
          };
        }
        if (sql.includes('INSERT INTO collection_records')) {
          return {
            rows: [{
              id: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
              assignment_id: sampleAssignmentId,
              verification_status: 'pending',
              after_photo_url: 'https://storage.example.com/proof/after.jpg',
            }],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/assignments/${sampleAssignmentId}/complete`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer fixture:${sampleDriverProfileId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        after_photo_url: 'https://storage.example.com/proof/after.jpg',
        weight_collected_kg: 245.5,
        driver_notes: 'Bin emptied successfully',
      }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.assignment.status, 'completed');
    assert.equal(body.data.collection_record.verification_status, 'pending');
  });

  test('PATCH /assignments/:id/complete rejects without after_photo_url', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (/FROM profiles WHERE (clerk_user_)?id =/.test(sql)) {
          return { rows: [{ id: sampleDriverProfileId, role: 'driver', is_active: true }] };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/assignments/${sampleAssignmentId}/complete`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer fixture:${sampleDriverProfileId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        weight_collected_kg: 245.5,
      }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /after_photo_url is required/i);
  });
});
