import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../../database/supabase/functions/admin/index.ts';
import { setTokenVerifier, resetTokenVerifier } from '../../database/supabase/functions/_shared/auth.ts';
import { setDbClient, resetDbClient } from '../../database/supabase/functions/_shared/db.ts';

const sampleAdminId = '99999999-9999-9999-9999-999999999999';
const sampleSupervisorId = '33333333-3333-3333-3333-333333333333';
const sampleWardId = '22222222-2222-2222-2222-222222222222';

const testEnv = {
  NODE_ENV: 'test',
  FRONTEND_ORIGINS: 'https://waste-monitoring.vercel.app,http://localhost:5173',
  CLERK_SECRET_KEY: 'sk_test_sample',
};

describe('Supabase Edge Function: admin (supervisor ward management)', () => {
  beforeEach(() => {
    setTokenVerifier(async token=>({sub:token.replace(/^fixture:/,"")}));
    resetDbClient();
  });

  afterEach(() => {
    resetTokenVerifier();
    resetDbClient();
  });

  test('GET /admin/supervisors/:supervisorId/wards returns assigned wards for admin', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles') && /WHERE (clerk_user_)?id =/.test(sql)) {
          if (params?.[0] === sampleAdminId) {
            return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          }
          if (params?.[0] === sampleSupervisorId) {
            return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true, full_name: 'John Supervisor' }] };
          }
        }
        if (sql.includes('FROM supervisor_ward_assignments swa')) {
          return {
            rows: [
              {
                assignment_id: 'aaaa1111-aaaa-1111-aaaa-1111aaaa1111',
                supervisor_id: sampleSupervisorId,
                ward_id: sampleWardId,
                ward_number: 10,
                ward_name: 'Ward 10',
                zone_name: 'North Zone',
                assigned_by_name: 'Admin User',
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/admin/supervisors/${sampleSupervisorId}/wards`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer fixture:${sampleAdminId}`,
      },
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].ward_number, 10);
  });

  test('POST /admin/supervisors/:supervisorId/wards assigns ward atomically with audit history', async () => {
    let auditRecorded = false;

    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles') && /WHERE (clerk_user_)?id =/.test(sql)) {
          if (params?.[0] === sampleAdminId) {
            return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          }
          if (params?.[0] === sampleSupervisorId) {
            return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true, full_name: 'John Supervisor' }] };
          }
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId, ward_number: 10, name: 'Ward 10', zone_name: 'North Zone' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [] }; // not yet assigned
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignments (supervisor_id')) {
          return {
            rows: [{
              id: 'aaaa1111-aaaa-1111-aaaa-1111aaaa1111',
              supervisor_id: sampleSupervisorId,
              ward_id: sampleWardId,
              assigned_by: sampleAdminId,
              created_at: new Date().toISOString(),
            }],
          };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignment_history')) {
          auditRecorded = true;
          return { rows: [] };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/admin/supervisors/${sampleSupervisorId}/wards`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer fixture:${sampleAdminId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ward_id: sampleWardId,
        reason: 'Initial ward assignment',
      }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.ward_number, 10);
    assert.equal(auditRecorded, true);
  });

  test('POST /admin/supervisors/:supervisorId/wards returns 409 if already assigned', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles') && /WHERE (clerk_user_)?id =/.test(sql)) {
          if (params?.[0] === sampleAdminId) {
            return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          }
          if (params?.[0] === sampleSupervisorId) {
            return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true, full_name: 'John Supervisor' }] };
          }
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId, ward_number: 10, name: 'Ward 10', zone_name: 'North Zone' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [{ id: 'existing-id' }] };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/admin/supervisors/${sampleSupervisorId}/wards`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer fixture:${sampleAdminId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ward_id: sampleWardId,
      }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /already assigned/i);
  });

  test('DELETE /admin/supervisors/:supervisorId/wards/:wardId removes ward assignment atomically', async () => {
    let auditRecorded = false;

    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles') && /WHERE (clerk_user_)?id =/.test(sql)) {
          if (params?.[0] === sampleAdminId) {
            return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          }
          if (params?.[0] === sampleSupervisorId) {
            return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true, full_name: 'John Supervisor' }] };
          }
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId, ward_number: 10, name: 'Ward 10', zone_name: 'North Zone' }] };
        }
        if (sql.includes('DELETE FROM supervisor_ward_assignments')) {
          return { rows: [{ id: 'deleted-id' }] };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignment_history')) {
          auditRecorded = true;
          return { rows: [] };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/admin/supervisors/${sampleSupervisorId}/wards/${sampleWardId}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer fixture:${sampleAdminId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        reason: 'Supervisor transferred',
      }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.removed, true);
    assert.equal(auditRecorded, true);
  });
});
