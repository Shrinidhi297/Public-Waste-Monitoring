import fs from 'node:fs';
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

const sampleAdminId = '11111111-1111-1111-1111-111111111111';
const sampleSupervisorId = '22222222-2222-2222-2222-222222222222';
const sampleDriverId = '33333333-3333-3333-3333-333333333333';
const sampleCitizenId = '44444444-4444-4444-4444-444444444444';
const sampleWardId1 = '55555555-5555-5555-5555-555555555555';
const sampleWardId2 = '66666666-6666-6666-6666-666666666666';
const sampleAssignmentId = '77777777-7777-7777-7777-777777777777';

const adminAuthHeaders = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${sampleAdminId}`,
  'x-test-role': 'admin',
};

const supervisorAuthHeaders = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${sampleSupervisorId}`,
  'x-test-role': 'supervisor',
};

const driverAuthHeaders = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${sampleDriverId}`,
  'x-test-role': 'driver',
};

const citizenAuthHeaders = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${sampleCitizenId}`,
  'x-test-role': 'citizen',
};

describe('GET /api/v1/admin/supervisors/:supervisorId/wards', () => {
  const mockAssignedWard = {
    assignment_id: sampleAssignmentId,
    supervisor_id: sampleSupervisorId,
    ward_id: sampleWardId1,
    ward_number: 101,
    ward_name: 'Ward 101 - Central Market',
    zone_name: 'Central Zone',
    assigned_by: sampleAdminId,
    assigned_by_name: 'Dev Admin User',
    created_at: '2026-10-20T12:00:00.000Z',
  };

  test('admin successfully lists assigned wards for active supervisor', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) {
            return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          }
          if (params[0] === sampleSupervisorId) {
            return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
          }
        }
        if (sql.includes('FROM supervisor_ward_assignments swa')) {
          assert.equal(params[0], sampleSupervisorId);
          return { rows: [mockAssignedWard] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].ward_id, sampleWardId1);
    assert.equal(body.data[0].ward_number, 101);
  });

  test('admin receives empty array when supervisor has no assigned wards', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments swa')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.deepEqual(body.data, []);
  });

  test('returns 401 when request is unauthenticated', async () => {
    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Authentication required/i);
  });

  test('returns 403 when non-admin roles (supervisor, driver, citizen) attempt access', async () => {
    for (const [role, headers] of [
      ['supervisor', supervisorAuthHeaders],
      ['driver', driverAuthHeaders],
      ['citizen', citizenAuthHeaders],
    ]) {
      setPool({
        query: async (sql, params) => {
          if (sql.includes('FROM profiles WHERE id = $1')) {
            return { rows: [{ id: params[0], role, is_active: true }] };
          }
          return { rows: [] };
        },
        end: async () => {},
      });

      const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
        headers,
      });

      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Forbidden.*admin/i);
    }
  });

  test('returns 403 when admin profile is inactive (is_active = false)', async () => {
    setPool({
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleAdminId, role: 'admin', is_active: false }] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 403);
  });

  test('returns 404 when target supervisor profile does not exist', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          return { rows: [] }; // Supervisor not found
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 404);
    const body = await res.json();
    assert.match(body.message, /Supervisor profile not found/i);
  });

  test('returns 400 when target profile is not a supervisor (e.g. driver or citizen)', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleDriverId) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleDriverId}/wards`, {
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /not a supervisor/i);
  });

  test('returns 400 when target supervisor profile is inactive', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: false }] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /inactive supervisor/i);
  });

  test('returns 400 when supervisorId is not a valid UUID format', async () => {
    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/not-a-uuid/wards`, {
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /Invalid supervisor ID format/i);
  });
});

describe('POST /api/v1/admin/supervisors/:supervisorId/wards', () => {
  test('admin successfully assigns supervisor to a ward and records audit history', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockNewAssignment = {
      id: sampleAssignmentId,
      supervisor_id: sampleSupervisorId,
      ward_id: sampleWardId1,
      assigned_by: sampleAdminId,
      created_at: '2026-10-20T12:30:00.000Z',
    };

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [] }; // Not duplicate
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignments')) {
          return { rows: [mockNewAssignment], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignment_history')) {
          return { rows: [], rowCount: 1 };
        }
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      method: 'POST',
      headers: adminAuthHeaders,
      body: JSON.stringify({ ward_id: sampleWardId1, reason: 'Assigned for central zone coverage' }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.id, sampleAssignmentId);
    assert.equal(body.data.supervisor_id, sampleSupervisorId);
    assert.equal(body.data.ward_id, sampleWardId1);
    assert.equal(body.data.assigned_by, sampleAdminId);

    // Verify audit entry in supervisor_ward_assignment_history
    const auditInsert = executedQueries.find((q) => q.sql.includes('INSERT INTO supervisor_ward_assignment_history'));
    assert.ok(auditInsert, 'Must record audit history entry');
    assert.equal(auditInsert.params[0], sampleSupervisorId);
    assert.equal(auditInsert.params[1], sampleWardId1);
    assert.equal(auditInsert.params[2], 'assigned');
    assert.equal(auditInsert.params[3], sampleAdminId);
    assert.equal(auditInsert.params[4], 'Assigned for central zone coverage');

    assert.equal(clientReleased, true);
  });

  test('supports wardId in URL parameter /:wardId as alternative to body', async () => {
    const mockClient = {
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId2, ward_number: 102, name: 'Ward 102' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignments')) {
          return { rows: [{ id: sampleAssignmentId, supervisor_id: sampleSupervisorId, ward_id: sampleWardId2 }], rowCount: 1 };
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards/${sampleWardId2}`, {
      method: 'POST',
      headers: adminAuthHeaders,
      body: JSON.stringify({}),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.data.ward_id, sampleWardId2);
  });

  test('rejects duplicate assignment with 409 Conflict', async () => {
    const mockClient = {
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [{ id: sampleAssignmentId }] }; // Already assigned!
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      method: 'POST',
      headers: adminAuthHeaders,
      body: JSON.stringify({ ward_id: sampleWardId1 }),
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /already assigned to this ward/i);
  });

  test('handles concurrent duplicate assignment violation (code 23505) with 409 Conflict', async () => {
    const mockClient = {
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignments')) {
          const err = new Error('duplicate key value violates unique constraint "uq_supervisor_ward_assignment"');
          err.code = '23505';
          err.constraint = 'uq_supervisor_ward_assignment';
          throw err;
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      method: 'POST',
      headers: adminAuthHeaders,
      body: JSON.stringify({ ward_id: sampleWardId1 }),
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /already assigned to this ward/i);
  });

  test('returns 404 when target ward does not exist', async () => {
    const mockClient = {
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [] }; // Ward not found
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      method: 'POST',
      headers: adminAuthHeaders,
      body: JSON.stringify({ ward_id: sampleWardId1 }),
    });

    assert.equal(res.status, 404);
    const body = await res.json();
    assert.match(body.message, /Ward not found/i);
  });

  test('returns 400 when ward_id is missing or invalid UUID', async () => {
    const invalidBodies = [{}, { ward_id: '' }, { ward_id: 'not-a-uuid' }];

    for (const body of invalidBodies) {
      const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
        method: 'POST',
        headers: adminAuthHeaders,
        body: JSON.stringify(body),
      });

      assert.equal(res.status, 400);
      const resBody = await res.json();
      assert.match(resBody.message, /ward_id is required/i);
    }
  });

  test('never trusts client-supplied actor ID or role in body', async () => {
    let capturedAdminId = null;

    const mockClient = {
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignments')) {
          capturedAdminId = params[2]; // assigned_by parameter
          return { rows: [{ id: sampleAssignmentId, supervisor_id: sampleSupervisorId, ward_id: sampleWardId1 }], rowCount: 1 };
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    // Client maliciously attempts to supply a spoofed assigned_by or admin_id
    const denied=await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      method: 'POST',
      headers: adminAuthHeaders,
      body: JSON.stringify({
        ward_id: sampleWardId1,
        assigned_by: '99999999-9999-9999-9999-999999999999',
        admin_id: '99999999-9999-9999-9999-999999999999',
        role: 'superadmin',
      }),
    });

    assert.equal(denied.status,400);
    assert.ok(!capturedAdminId,'Spoofed actor must be rejected before any write');
  });

  test('rolls back transaction on database failure and masks internal details', async () => {
    const executedQueries = [];

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push(sql.trim());
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignments')) {
          throw new Error('Disk write error with internal table secret_cluster_meta');
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      method: 'POST',
      headers: adminAuthHeaders,
      body: JSON.stringify({ ward_id: sampleWardId1 }),
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_cluster_meta'), false);
    assert.ok(executedQueries.includes('ROLLBACK'), 'Transaction must rollback on error');
  });

  test('audit insert failure rolls back assignment creation and masks error', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push(sql.trim());
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignments')) {
          return { rows: [{ id: sampleAssignmentId, supervisor_id: sampleSupervisorId, ward_id: sampleWardId1 }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignment_history')) {
          throw new Error('Audit insert failure: secret_audit_cluster_fail');
        }
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      method: 'POST',
      headers: adminAuthHeaders,
      body: JSON.stringify({ ward_id: sampleWardId1 }),
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_audit_cluster_fail'), false);
    assert.ok(executedQueries.includes('ROLLBACK'), 'Transaction must rollback when audit insertion fails');
    assert.equal(clientReleased, true);
  });

  test('missing audit-history table (code 42P01) is not swallowed during assignment and rolls back transaction', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push(sql.trim());
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignments')) {
          return { rows: [{ id: sampleAssignmentId, supervisor_id: sampleSupervisorId, ward_id: sampleWardId1 }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignment_history')) {
          const err = new Error('relation "supervisor_ward_assignment_history" does not exist');
          err.code = '42P01';
          throw err;
        }
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards`, {
      method: 'POST',
      headers: adminAuthHeaders,
      body: JSON.stringify({ ward_id: sampleWardId1 }),
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('42P01'), false);
    assert.equal(JSON.stringify(body).includes('supervisor_ward_assignment_history'), false);
    assert.ok(executedQueries.includes('ROLLBACK'), 'Transaction must rollback when audit table is missing (42P01)');
    assert.equal(clientReleased, true);
  });
});

describe('DELETE /api/v1/admin/supervisors/:supervisorId/wards/:wardId', () => {
  test('admin successfully removes a supervisor ward assignment and records audit', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments') && sql.includes('FOR UPDATE')) {
          return { rows: [{ id: sampleAssignmentId }] }; // Assignment exists
        }
        if (sql.includes('DELETE FROM supervisor_ward_assignments')) {
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignment_history')) {
          return { rows: [], rowCount: 1 };
        }
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards/${sampleWardId1}`, {
      method: 'DELETE',
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.match(body.message, /removed successfully/i);

    // Verify audit entry for removal
    const auditInsert = executedQueries.find((q) => q.sql.includes('INSERT INTO supervisor_ward_assignment_history'));
    assert.ok(auditInsert, 'Must record removal in audit history');
    assert.equal(auditInsert.params[0], sampleSupervisorId);
    assert.equal(auditInsert.params[1], sampleWardId1);
    assert.equal(auditInsert.params[2], 'removed');
    assert.equal(auditInsert.params[3], sampleAdminId);

    assert.equal(clientReleased, true);
  });

  test('returns 404 when supervisor is not assigned to the ward', async () => {
    const mockClient = {
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [] }; // Not assigned!
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards/${sampleWardId1}`, {
      method: 'DELETE',
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 404);
    const body = await res.json();
    assert.match(body.message, /not assigned to this ward/i);
  });

  test('returns 401 when unauthenticated and 403 when non-admin attempts removal', async () => {
    // 401 Unauthenticated
    let res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards/${sampleWardId1}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(res.status, 401);

    // 403 Driver attempts removal
    const mockClient = {
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: params[0], role: 'driver', is_active: true }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards/${sampleWardId1}`, {
      method: 'DELETE',
      headers: driverAuthHeaders,
    });
    assert.equal(res.status, 403);
  });

  test('rolls back transaction on database error during removal', async () => {
    const executedQueries = [];

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push(sql.trim());
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments')) {
          return { rows: [{ id: sampleAssignmentId }] };
        }
        if (sql.includes('DELETE FROM supervisor_ward_assignments')) {
          throw new Error('Database connection lost during delete: secret_db_uri');
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards/${sampleWardId1}`, {
      method: 'DELETE',
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_db_uri'), false);
    assert.ok(executedQueries.includes('ROLLBACK'), 'Must rollback on failure');
  });

  test('audit insert failure rolls back assignment removal and masks error', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push(sql.trim());
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments') && sql.includes('FOR UPDATE')) {
          return { rows: [{ id: sampleAssignmentId }] };
        }
        if (sql.includes('DELETE FROM supervisor_ward_assignments')) {
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignment_history')) {
          throw new Error('Audit insert failure on removal: secret_audit_cluster_fail');
        }
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards/${sampleWardId1}`, {
      method: 'DELETE',
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_audit_cluster_fail'), false);
    assert.ok(executedQueries.includes('ROLLBACK'), 'Must rollback removal on audit insert failure');
    assert.equal(clientReleased, true);
  });

  test('missing audit-history table (code 42P01) is not swallowed during removal and rolls back transaction', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push(sql.trim());
        if (sql.includes('FROM profiles WHERE id = $1')) {
          if (params[0] === sampleAdminId) return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
          if (params[0] === sampleSupervisorId) return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM wards WHERE id = $1')) {
          return { rows: [{ id: sampleWardId1, ward_number: 101, name: 'Ward 101' }] };
        }
        if (sql.includes('SELECT id FROM supervisor_ward_assignments') && sql.includes('FOR UPDATE')) {
          return { rows: [{ id: sampleAssignmentId }] };
        }
        if (sql.includes('DELETE FROM supervisor_ward_assignments')) {
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO supervisor_ward_assignment_history')) {
          const err = new Error('relation "supervisor_ward_assignment_history" does not exist');
          err.code = '42P01';
          throw err;
        }
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/admin/supervisors/${sampleSupervisorId}/wards/${sampleWardId1}`, {
      method: 'DELETE',
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('42P01'), false);
    assert.equal(JSON.stringify(body).includes('supervisor_ward_assignment_history'), false);
    assert.ok(executedQueries.includes('ROLLBACK'), 'Must rollback removal when audit table is missing (42P01)');
    assert.equal(clientReleased, true);
  });
});

describe('Migration 011 Referential Integrity and Append-Only Trigger', () => {
  test('migration 011 defines ON DELETE RESTRICT on foreign keys and prohibits UPDATE/DELETE via trigger', () => {
    const migrationPath = [
      'database/migrations/011_create_supervisor_ward_assignment_history.sql',
      '../database/migrations/011_create_supervisor_ward_assignment_history.sql',
      '../../database/migrations/011_create_supervisor_ward_assignment_history.sql',
      'migrations/011_create_supervisor_ward_assignment_history.sql',
    ].find((p) => fs.existsSync(p));
    const sql = fs.readFileSync(migrationPath, 'utf8');

    // Check foreign keys exist and use ON DELETE RESTRICT
    assert.match(sql, /supervisor_id\s+UUID\s+NOT NULL\s+REFERENCES\s+profiles\(id\)\s+ON DELETE RESTRICT/i);
    assert.match(sql, /ward_id\s+UUID\s+NOT NULL\s+REFERENCES\s+wards\(id\)\s+ON DELETE RESTRICT/i);
    assert.match(sql, /performed_by\s+UUID\s+(?:NOT NULL\s+)?REFERENCES\s+profiles\(id\)\s+ON DELETE RESTRICT/i);

    // Verify contradictory cascading or setting null is NOT present
    assert.doesNotMatch(sql, /ON DELETE CASCADE/i);
    assert.doesNotMatch(sql, /ON DELETE SET NULL/i);

    // Check append-only trigger is defined
    assert.match(sql, /CREATE OR REPLACE FUNCTION prevent_ward_history_tampering\(\)/i);
    assert.match(sql, /CREATE TRIGGER trg_no_update_delete_ward_history/i);
    assert.match(sql, /BEFORE UPDATE OR DELETE ON supervisor_ward_assignment_history/i);
  });
});
