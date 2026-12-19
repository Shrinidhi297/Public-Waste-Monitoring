import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../../database/supabase/functions/reports/index.ts';
import { setTokenVerifier, resetTokenVerifier } from '../../database/supabase/functions/_shared/auth.ts';
import { setDbClient, resetDbClient } from '../../database/supabase/functions/_shared/db.ts';

const sampleCitizenId = '55555555-5555-5555-5555-555555555555';
const sampleSupervisorId = '33333333-3333-3333-3333-333333333333';
const sampleReportId = '88888888-8888-8888-8888-888888888888';
const sampleWardId = '22222222-2222-2222-2222-222222222222';
const sampleCategoryId = '44444444-4444-4444-4444-444444444444';

const testEnv = {
  NODE_ENV: 'test',
  FRONTEND_ORIGINS: 'https://waste-monitoring.vercel.app,http://localhost:5173',
  CLERK_SECRET_KEY: 'sk_test_sample',
};

describe('Supabase Edge Function: reports', () => {
  beforeEach(() => {
    setTokenVerifier(async token=>({sub:token.replace(/^fixture:/,"")}));
    resetDbClient();
  });

  afterEach(() => {
    resetTokenVerifier();
    resetDbClient();
  });

  test('POST /reports creates report successfully with valid payload', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [{ id: sampleCitizenId, role: 'citizen', is_active: true }] };
        }
        if (sql.includes('INSERT INTO waste_reports')) {
          return {
            rows: [{
              id: sampleReportId,
              report_number: 'REP-20261020-ABCD',
              ward_id: sampleWardId,
              category_id: sampleCategoryId,
              status: 'submitted',
              priority: 'medium',
              latitude: 12.9716,
              longitude: 77.5946,
              address_description: 'Corner of 4th cross',
              description: 'Overflowing dustbin',
              created_at: new Date().toISOString()
            }],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/reports', {
      method: 'POST',
      headers: {
        Authorization: `Bearer fixture:${sampleCitizenId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ward_id: sampleWardId,
        category_id: sampleCategoryId,
        latitude: 12.9716,
        longitude: 77.5946,
        address_description: 'Corner of 4th cross',
        description: 'Overflowing dustbin',
      }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.id, sampleReportId);
    assert.equal(body.data.status, 'submitted');
  });

  test('POST /reports returns 400 when missing required coordinates', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [{ id: sampleCitizenId, role: 'citizen', is_active: true }] };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/reports', {
      method: 'POST',
      headers: {
        Authorization: `Bearer fixture:${sampleCitizenId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ward_id: sampleWardId,
        category_id: sampleCategoryId,
      }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /latitude is required/i);
  });

  test('GET /reports/:id returns 404 if not found', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM waste_reports')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/reports/${sampleReportId}`, {
      method: 'GET',
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.match(body.message, /Waste report not found/i);
  });

  test('GET /reports/:id returns report details with valid UUID', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM waste_reports')) {
          return {
            rows: [{
              id: sampleReportId,
              report_number: 'REP-20261020-ABCD',
              status: 'submitted',
              ward_name: 'Ward 10',
              category_name: 'Plastic',
            }],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/reports/${sampleReportId}`, {
      method: 'GET',
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.id, sampleReportId);
  });

  test('PATCH /reports/:id/status allows supervisor to verify a submitted report', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ ward_id: sampleWardId }] };
        }
        if (sql.includes('SELECT id, status, ward_id FROM waste_reports')) {
          return {
            rows: [{
              id: sampleReportId,
              ward_id: sampleWardId,
              status: 'submitted',
            }],
          };
        }
        if (sql.includes('UPDATE waste_reports')) {
          return {
            rows: [{
              id: sampleReportId,
              status: 'verified',
            }],
          };
        }
        if (sql.includes('INSERT INTO report_status_history')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/reports/${sampleReportId}/status`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer fixture:${sampleSupervisorId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'verified', notes: 'Verified on-site' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.status, 'verified');
  });

  test('PATCH /reports/:id/status rejects invalid state transition with 422', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ ward_id: sampleWardId }] };
        }
        if (sql.includes('SELECT id, status, ward_id FROM waste_reports')) {
          return {
            rows: [{
              id: sampleReportId,
              ward_id: sampleWardId,
              status: 'submitted',
            }],
          };
        }
        return { rows: [] };
      },
    });

    // submitted -> resolved is not allowed directly
    const req = new Request(`https://edge.example.com/reports/${sampleReportId}/status`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer fixture:${sampleSupervisorId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'resolved' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 422);
    const body = await res.json();
    assert.match(body.message, /Cannot transition report status/i);
  });
});
