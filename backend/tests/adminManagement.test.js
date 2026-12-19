import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import app from './fixture-app.js';
import {setPool} from './transaction-fixture.js';
import { closePool } from '../src/config/database.js';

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

const sampleAdminId = '11111111-1111-1111-1111-111111111111';
const sampleUserId = '22222222-2222-2222-2222-222222222222';
const sampleWardId = '33333333-3333-3333-3333-333333333333';
const sampleCategoryId = '44444444-4444-4444-4444-444444444444';

function mockAdminProfileQuery(adminId = sampleAdminId) {
  return {
    rows: [{ id: adminId, role: 'admin', is_active: true, full_name: 'Super Admin' }],
  };
}

describe('Admin User Management API', () => {
  test('GET /api/v1/admin/users rejects non-admins with 403', async () => {
    setPool({
      end: async () => {},
      async query(text) {
        if (text.includes('SELECT id, role, is_active FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleUserId, role: 'citizen', is_active: true }] };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/users`, {
      headers: {
        Authorization: `Bearer ${sampleUserId}`,
        'x-test-role': 'citizen',
      },
    });

    assert.equal(res.status, 403);
  });

  test('GET /api/v1/admin/users returns paginated list of users', async () => {
    setPool({
      end: async () => {},
      async query(text) {
        if (text.includes('SELECT id, role, is_active FROM profiles WHERE id = $1')) {
          return mockAdminProfileQuery();
        }
        if (text.includes('SELECT COUNT(*)::int AS count FROM profiles p')) {
          return { rows: [{ count: 12 }] };
        }
        if (text.includes('SELECT') && text.includes('FROM profiles p')) {
          return {
            rows: [
              {
                id: sampleUserId,
                clerk_user_id: 'clerk_user_1',
                email: 'user1@example.com',
                full_name: 'Citizen One',
                role: 'citizen',
                is_active: true,
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/users?page=1&limit=10`, {
      headers: {
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.pagination.total, 12);
    assert.equal(body.data.users.length, 1);
  });

  test('PATCH /api/v1/admin/users/:id/role updates role', async () => {
    setPool({
      end: async () => {},
      async query(text, params) {
        if (text.includes('SELECT id, role, is_active FROM profiles WHERE id = $1')) {
          return mockAdminProfileQuery();
        }
        if (text.includes('UPDATE profiles') && text.includes('SET role = $1')) {
          assert.equal(params[0], 'admin');
          assert.equal(params[1], sampleUserId);
          return {
            rows: [
              {
                id: sampleUserId,
                role: 'admin',
                is_active: true,
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/users/${sampleUserId}/role`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
      body: JSON.stringify({ role: 'admin' }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.role, 'admin');
  });

  test('PATCH /api/v1/admin/users/:id/role prevents admin self-demotion', async () => {
    setPool({
      end: async () => {},
      async query(text) {
        if (text.includes('SELECT id, role, is_active FROM profiles WHERE id = $1')) {
          return mockAdminProfileQuery();
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/users/${sampleAdminId}/role`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
      body: JSON.stringify({ role: 'citizen' }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /cannot demote their own account/i);
  });

  test('PATCH /api/v1/admin/users/:id/status updates active status', async () => {
    setPool({
      end: async () => {},
      async query(text, params) {
        if (text.includes('SELECT id, role, is_active FROM profiles WHERE id = $1')) {
          return mockAdminProfileQuery();
        }
        if (text.includes('UPDATE profiles') && text.includes('SET is_active = $1')) {
          assert.equal(params[0], false);
          return {
            rows: [
              {
                id: sampleUserId,
                role: 'citizen',
                is_active: false,
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/users/${sampleUserId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
      body: JSON.stringify({ is_active: false }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.is_active, false);
  });
});

describe('Admin Ward & Category Management API', () => {
  test('POST /api/v1/admin/wards creates ward with boundary GeoJSON', async () => {
    setPool({
      end: async () => {},
      async query(text, params) {
        if (text.includes('SELECT id, role, is_active FROM profiles WHERE id = $1')) {
          return mockAdminProfileQuery();
        }
        if (text.includes('INSERT INTO wards')) {
          assert.equal(params[0], 105);
          assert.equal(params[1], 'Koramangala Ward');
          return {
            rows: [
              {
                id: sampleWardId,
                ward_number: 105,
                name: 'Koramangala Ward',
                zone_name: 'South',
                boundary_geojson: { type: 'Polygon', coordinates: [] },
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/wards`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
      body: JSON.stringify({
        ward_number: 105,
        name: 'Koramangala Ward',
        zone_name: 'South',
        boundary_geojson: { type: 'Polygon', coordinates: [] },
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.data.ward_number, 105);
  });

  test('POST /api/v1/admin/categories creates waste category with multilingual names', async () => {
    setPool({
      end: async () => {},
      async query(text, params) {
        if (text.includes('SELECT id, role, is_active FROM profiles WHERE id = $1')) {
          return mockAdminProfileQuery();
        }
        if (text.includes('INSERT INTO waste_categories')) {
          assert.equal(params[0], 'E_WASTE');
          return {
            rows: [
              {
                id: sampleCategoryId,
                code: 'E_WASTE',
                name: 'Electronic Waste',
                name_kn: 'ವಿದ್ಯುನ್ಮಾನ ತ್ಯಾಜ್ಯ',
                name_hi: 'ई-कचरा',
                is_active: true,
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/categories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
      body: JSON.stringify({
        code: 'e_waste',
        name: 'Electronic Waste',
        name_kn: 'ವಿದ್ಯುನ್ಮಾನ ತ್ಯಾಜ್ಯ',
        name_hi: 'ई-कचरा',
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.data.code, 'E_WASTE');
    assert.equal(body.data.name_kn, 'ವಿದ್ಯುನ್ಮಾನ ತ್ಯಾಜ್ಯ');
  });

  test('GET /api/v1/admin/audit/supervisors returns supervisor assignment audit records', async () => {
    setPool({
      end: async () => {},
      async query(text) {
        if (text.includes('SELECT id, role, is_active FROM profiles WHERE id = $1')) {
          return mockAdminProfileQuery();
        }
        if (text.includes('SELECT COUNT(*)::int AS count FROM supervisor_ward_assignment_history')) {
          return { rows: [{ count: 2 }] };
        }
        if (text.includes('FROM supervisor_ward_assignment_history h')) {
          return {
            rows: [
              {
                id: '55555555-5555-5555-5555-555555555555',
                supervisor_id: sampleUserId,
                supervisor_name: 'Supervisor John',
                ward_id: sampleWardId,
                ward_number: 1,
                action: 'assigned',
                performed_by_name: 'Super Admin',
                created_at: new Date().toISOString(),
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/audit/supervisors`, {
      headers: {
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.history.length, 1);
    assert.equal(body.data.history[0].action, 'assigned');
  });
});
