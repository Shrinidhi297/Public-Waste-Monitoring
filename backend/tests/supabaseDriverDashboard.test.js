import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../../database/supabase/functions/driver-dashboard/index.ts';
import { setTokenVerifier, resetTokenVerifier } from '../../database/supabase/functions/_shared/auth.ts';
import { setDbClient, resetDbClient } from '../../database/supabase/functions/_shared/db.ts';

const sampleDriverProfileId = '11111111-1111-1111-1111-111111111111';
const sampleSupervisorProfileId = '33333333-3333-3333-3333-333333333333';
const sampleAdminProfileId = '44444444-4444-4444-4444-444444444444';
const sampleCitizenProfileId = '55555555-5555-5555-5555-555555555555';

const testEnv = {
  NODE_ENV: 'test',
  FRONTEND_ORIGINS: 'https://waste-monitoring.vercel.app,http://localhost:5173',
  CLERK_SECRET_KEY: 'sk_test_sample',
};

describe('Supabase Edge Function: driver-dashboard', () => {
  beforeEach(() => {
    setTokenVerifier(async token=>({sub:token.replace(/^fixture:/,"")}));
    resetDbClient();
  });

  afterEach(() => {
    resetTokenVerifier();
    resetDbClient();
  });

  test('handles CORS preflight for allowed origin', async () => {
    const req = new Request('https://edge.example.com/driver-dashboard', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://waste-monitoring.vercel.app',
        'Access-Control-Request-Method': 'GET',
      },
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://waste-monitoring.vercel.app');
  });

  test('returns 401 when request is unauthenticated', async () => {
    const req = new Request('https://edge.example.com/driver-dashboard', {
      method: 'GET',
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
  });

  test('returns 403 Forbidden when supervisor or admin attempts access', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [{ id: params[0], role: 'supervisor', is_active: true }] };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/driver-dashboard', {
      method: 'GET',
      headers: { Authorization: `Bearer fixture:${sampleSupervisorProfileId}` },
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /Forbidden.*driver/i);
  });

  test('returns 400 Bad Request for invalid page or limit parameters', async () => {
    const invalidUrls = [
      'https://edge.example.com/driver-dashboard?page=0',
      'https://edge.example.com/driver-dashboard?page=abc',
      'https://edge.example.com/driver-dashboard?limit=0',
      'https://edge.example.com/driver-dashboard?limit=101',
    ];

    for (const url of invalidUrls) {
      const req = new Request(url, {
        method: 'GET',
        headers: { Authorization: `Bearer fixture:${sampleDriverProfileId}` },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.status, 'error');
    }
  });

  test('returns 400 Bad Request for invalid status or date filters', async () => {
    const invalidUrls = [
      'https://edge.example.com/driver-dashboard?status=invalid_status',
      'https://edge.example.com/driver-dashboard?scheduled_date=2026/10/20',
      'https://edge.example.com/driver-dashboard?scheduled_date=not-a-date',
    ];

    for (const url of invalidUrls) {
      const req = new Request(url, {
        method: 'GET',
        headers: { Authorization: `Bearer fixture:${sampleDriverProfileId}` },
      });

      const res = await handleRequest(req, testEnv);
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.status, 'error');
    }
  });

  test('returns 200 with summary stats and paginated assignments for driver', async () => {
    let capturedDriverId = null;

    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return {
            rows: [{
              id: sampleDriverProfileId,
              role: 'driver',
              is_active: true,
              full_name: 'Driver Alex',
              email: 'alex@citywaste.gov',
            }],
          };
        }
        if (sql.includes('FILTER (WHERE a.status = \'assigned\')')) {
          capturedDriverId = params[0];
          return {
            rows: [{
              assigned: 2,
              in_progress: 1,
              completed: 5,
              awaiting_verification: 1,
              cancelled: 0,
              total: 8,
            }],
          };
        }
        if (sql.includes('SELECT COUNT(*)::int AS total')) {
          return { rows: [{ total: 1 }] };
        }
        if (sql.includes('FROM collection_assignments a')) {
          return {
            rows: [{
              id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
              assignment_code: 'ASN-20261020-0001',
              status: 'in_progress',
              scheduled_date: '2026-10-20',
              notes: 'Morning run',
              started_at: '2026-10-20T08:00:00.000Z',
              completed_at: null,
              created_at: '2026-10-20T06:00:00.000Z',
              updated_at: '2026-10-20T08:00:00.000Z',
              vehicle_id: null,
              report_id: null,
              bin_id: null,
              ward_id: null,
              record_id: null,
            }],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/driver-dashboard?page=1&limit=20', {
      method: 'GET',
      headers: {
        Authorization: `Bearer fixture:${sampleDriverProfileId}`,
        Origin: 'https://waste-monitoring.vercel.app',
      },
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(capturedDriverId, sampleDriverProfileId);
    assert.equal(body.data.driver.id, sampleDriverProfileId);
    assert.equal(body.data.summary.in_progress, 1);
    assert.equal(body.data.summary.completed, 5);
    assert.equal(body.data.assignments.length, 1);
    assert.equal(body.data.pagination.page, 1);
    assert.equal(body.data.pagination.total, 1);
  });
});
