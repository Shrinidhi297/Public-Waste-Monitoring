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

const sampleWardId1 = '11111111-1111-1111-1111-111111111111';
const sampleWardId2 = '22222222-2222-2222-2222-222222222222';
const sampleDriverId = '33333333-3333-3333-3333-333333333333';
const sampleSupervisorId = '44444444-4444-4444-4444-444444444444';
const sampleAdminId = '55555555-5555-5555-5555-555555555555';
const sampleCitizenId = '66666666-6666-6666-6666-666666666666';
const sampleVehicleId = '77777777-7777-7777-7777-777777777777';
const sampleBinId = '88888888-8888-8888-8888-888888888888';
const sampleReportId = '99999999-9999-9999-9999-999999999999';
const sampleAssignmentId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const sampleRecordId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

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

describe('GET /api/v1/verification/pending', () => {
  const samplePendingRecordWard1 = {
    id: sampleRecordId,
    assignment_id: sampleAssignmentId,
    weight_collected_kg: '240.00',
    before_photo_url: 'https://example.com/photos/before.jpg',
    after_photo_url: 'https://example.com/photos/after.jpg',
    driver_notes: 'Cleared all debris',
    collected_at: '2026-10-20T12:00:00.000Z',
    verification_status: 'pending',
    created_at: '2026-10-20T12:00:00.000Z',
    ward_id: sampleWardId1,
    ward_number: 'W-01',
    ward_name: 'Central Ward',
    assignment_code: 'ASN-20261020-0001',
    assignment_status: 'completed',
    scheduled_date: '2026-10-20',
    driver_id: sampleDriverId,
    driver_name: 'Dev Driver Ravi',
    vehicle_id: sampleVehicleId,
    vehicle_number: 'KA-01-E-1001',
    vehicle_type: 'compactor',
    report_id: sampleReportId,
    report_number: 'REP-20261020-0001',
    report_status: 'in_progress',
    report_address: 'Market Gate 1',
    bin_id: null,
    bin_code: null,
    bin_address: null,
  };

  test('returns 401 when request is unauthenticated', async () => {
    const res = await fetch(`${baseUrl}/api/v1/verification/pending`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Authentication required/i);
  });

  test('returns 403 when citizen or driver attempts to access pending verifications', async () => {
    for (const [role, headers] of [
      ['citizen', citizenAuthHeaders],
      ['driver', driverAuthHeaders],
    ]) {
      setPool({
        query: async (sql) => {
          if (sql.includes('FROM profiles WHERE id = $1')) {
            return { rows: [{ id: headers.Authorization.slice(7), role, is_active: true }] };
          }
          return { rows: [] };
        },
        end: async () => {},
      });

      const res = await fetch(`${baseUrl}/api/v1/verification/pending`, { headers });
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Forbidden.*supervisors and admins/i);
    }
  });

  test('returns 403 when supervisor profile is inactive (is_active = false)', async () => {
    setPool({
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: false }] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/verification/pending`, {
      headers: supervisorAuthHeaders,
    });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /Forbidden.*supervisors and admins/i);
  });

  test('returns 200 with empty array when no pending verifications exist for supervisor assigned wards', async () => {
    let capturedCountSql = '';
    let capturedDataSql = '';

    setPool({
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('COUNT(*)::int AS total')) {
          capturedCountSql = sql;
          return { rows: [{ total: 0 }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          capturedDataSql = sql;
          return { rows: [] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/verification/pending`, {
      headers: supervisorAuthHeaders,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.deepEqual(body.data, []);
    assert.equal(body.pagination.total, 0);

    assert.ok(capturedCountSql.includes('supervisor_ward_assignments swa'));
    assert.ok(capturedDataSql.includes('supervisor_ward_assignments swa'));
  });

  test('supervisor can only list records from explicitly assigned ward; unassigned ward records excluded from data and count', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('COUNT(*)::int AS total')) {
          return { rows: [{ total: 1 }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [samplePendingRecordWard1] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/verification/pending`, {
      headers: supervisorAuthHeaders,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.pagination.total, 1);
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].ward_id, sampleWardId1);

    const stringified = JSON.stringify(body);
    assert.equal(stringified.includes('clerk_user_id'), false);
    assert.equal(stringified.includes('phone_number'), false);
    assert.equal(stringified.includes('password'), false);
  });

  test('admin has global access across all wards without supervisor_ward_assignments restriction', async () => {
    let capturedCountSql = '';
    let capturedDataSql = '';

    setPool({
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
        }
        if (sql.includes('COUNT(*)::int AS total')) {
          capturedCountSql = sql;
          return { rows: [{ total: 5 }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          capturedDataSql = sql;
          return { rows: [samplePendingRecordWard1] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/verification/pending`, {
      headers: adminAuthHeaders,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.pagination.total, 5);

    assert.equal(capturedCountSql.includes('supervisor_ward_assignments'), false);
    assert.equal(capturedDataSql.includes('supervisor_ward_assignments'), false);
  });

  test('excludes records whose associated report is soft-deleted or target wards are inconsistent', async () => {
    let capturedSql = '';
    setPool({
      query: async (sql) => {
        capturedSql += sql + '\n';
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('COUNT(*)::int AS total')) return { rows: [{ total: 0 }] };
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/verification/pending`, {
      headers: supervisorAuthHeaders,
    });
    assert.equal(res.status, 200);
    assert.ok(capturedSql.includes('LEFT JOIN waste_reports r ON a.report_id = r.id AND r.deleted_at IS NULL'));
    assert.ok(capturedSql.includes('(a.report_id IS NULL OR r.id IS NOT NULL)'));
    assert.ok(capturedSql.includes('(a.report_id IS NULL OR a.bin_id IS NULL OR r.ward_id = b.ward_id)'));
  });

  test('validates query parameters and ward_id filter without leaking unauthorized records', async () => {
    setPool({
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const invalidQueries = [
      'page=0',
      'page=xyz',
      'limit=0',
      'limit=101',
      'ward_id=not-a-uuid',
      'assignment_id=not-a-uuid',
      'driver_id=not-a-uuid',
      'vehicle_id=not-a-uuid',
    ];

    for (const q of invalidQueries) {
      const res = await fetch(`${baseUrl}/api/v1/verification/pending?${q}`, {
        headers: supervisorAuthHeaders,
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.status, 'error');
    }
  });

  test('returns 500 without leaking database details on query error', async () => {
    setPool({
      query: async () => {
        throw new Error('Connection timeout to postgres://admin:secret@host:5432/db');
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/verification/pending`, {
      headers: supervisorAuthHeaders,
    });
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret'), false);
  });
});


describe('PATCH /api/v1/verification/:recordId/approve', () => {
  const mockRecordWard1 = {
    id: sampleRecordId,
    assignment_id: sampleAssignmentId,
    verification_status: 'pending',
    assignment_pk: sampleAssignmentId,
    assignment_status: 'completed',
    report_id: sampleReportId,
    bin_id: null,
    assignment_code: 'ASN-20261020-0001',
  };

  const mockApprovedRecord = {
    id: sampleRecordId,
    assignment_id: sampleAssignmentId,
    verification_status: 'approved',
    verified_by: sampleSupervisorId,
    verified_at: '2026-10-20T13:00:00.000Z',
    supervisor_notes: 'Clean pickup verified',
  };

  test('authorized supervisor can approve report-linked collection, resolves report, and writes audit', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr') && sql.includes('FOR UPDATE')) {
          return { rows: [mockRecordWard1] };
        }
        if (sql.includes('FROM waste_reports') && !sql.includes('FOR UPDATE')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: null }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] }; // Authorized for Ward 1
        }
        if (sql.includes('FROM waste_reports') && sql.includes('FOR UPDATE')) {
          return { rows: [{ id: sampleReportId, status: 'in_progress', deleted_at: null }] };
        }
        if (sql.includes('UPDATE waste_reports')) {
          return { rows: [{ id: sampleReportId }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO report_status_history')) {
          return { rows: [] };
        }
        if (sql.includes('UPDATE collection_records')) {
          return { rows: [mockApprovedRecord], rowCount: 1 };
        }
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    setPool({
      connect: async () => mockClient,
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
      body: JSON.stringify({ supervisor_notes: 'Clean pickup verified' }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.verification_status, 'approved');
    assert.equal(body.data.verified_by, sampleSupervisorId);

    const reportUpdate = executedQueries.find((q) => q.sql.includes('UPDATE waste_reports'));
    assert.ok(reportUpdate, 'Must update waste_reports');
    assert.ok(reportUpdate.sql.includes("status = 'resolved'"));
    assert.ok(reportUpdate.sql.includes('resolved_at = NOW()'));

    const historyInsert = executedQueries.find((q) => q.sql.includes('INSERT INTO report_status_history'));
    assert.ok(historyInsert, 'Must insert into report_status_history');
    assert.equal(historyInsert.params[0], sampleReportId);
    assert.equal(historyInsert.params[1], 'in_progress');
    assert.equal(historyInsert.params[2], 'resolved');
    assert.equal(historyInsert.params[3], sampleSupervisorId);

    assert.equal(clientReleased, true);
  });

  test('authorized supervisor can approve bin-only collection record without modifying waste_reports', async () => {
    const executedQueries = [];

    const mockBinRecord = {
      id: sampleRecordId,
      assignment_id: sampleAssignmentId,
      verification_status: 'pending',
      assignment_pk: sampleAssignmentId,
      assignment_status: 'completed',
      report_id: null,
      bin_id: sampleBinId,
      assignment_code: 'ASN-20261020-0002',
    };

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr') && sql.includes('FOR UPDATE')) {
          return { rows: [mockBinRecord] };
        }
        if (sql.includes('FROM bins')) {
          return { rows: [{ id: sampleBinId, ward_id: sampleWardId1, status: 'active' }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] };
        }
        if (sql.includes('UPDATE collection_records')) {
          return { rows: [mockApprovedRecord], rowCount: 1 };
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
      body: JSON.stringify({}),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.verification_status, 'approved');

    const reportUpdate = executedQueries.find((q) => q.sql.includes('UPDATE waste_reports'));
    assert.equal(reportUpdate, undefined, 'Bin-only collection must not update waste_reports');
  });

  test('supervisor cannot approve record from an unassigned ward (returns 403 Forbidden)', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [mockRecordWard1] };
        }
        if (sql.includes('FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId2, deleted_at: null }] }; // Ward 2
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [] }; // Supervisor is NOT assigned to Ward 2
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /not authorized to verify collection records for this ward/i);
  });

  test('admin can approve record in any ward without explicit supervisor_ward_assignments', async () => {
    const executedQueries = [];

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr') && sql.includes('FOR UPDATE')) {
          return { rows: [mockRecordWard1] };
        }
        if (sql.includes('FROM waste_reports') && !sql.includes('FOR UPDATE')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId2, deleted_at: null }] }; // Ward 2
        }
        if (sql.includes('FROM waste_reports') && sql.includes('FOR UPDATE')) {
          return { rows: [{ id: sampleReportId, status: 'in_progress', deleted_at: null }] };
        }
        if (sql.includes('UPDATE waste_reports')) {
          return { rows: [{ id: sampleReportId }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO report_status_history')) {
          return { rows: [] };
        }
        if (sql.includes('UPDATE collection_records')) {
          return { rows: [{ ...mockApprovedRecord, verified_by: sampleAdminId }], rowCount: 1 };
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: adminAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.verification_status, 'approved');
    assert.equal(body.data.verified_by, sampleAdminId);

    const swaCheck = executedQueries.find((q) => q.sql.includes('FROM supervisor_ward_assignments'));
    assert.equal(swaCheck, undefined);
  });

  test('fails closed with 409 Conflict when dual-target assignment has inconsistent report and bin wards', async () => {
    const dualTargetInconsistentRecord = {
      ...mockRecordWard1,
      bin_id: sampleBinId,
    };

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [dualTargetInconsistentRecord] };
        }
        if (sql.includes('FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: null }] }; // Ward 1
        }
        if (sql.includes('FROM bins')) {
          return { rows: [{ id: sampleBinId, ward_id: sampleWardId2, status: 'active' }] }; // Ward 2
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /Inconsistent assignment targets/i);
  });

  test('returns 401 when unauthenticated and 403 when citizen/driver attempts approval', async () => {
    let res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(res.status, 401);

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
    });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /Forbidden.*supervisors and admins/i);
  });

  test('returns 403 Forbidden when supervisor profile is inactive (is_active = false)', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: false }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
    });

    assert.equal(res.status, 403);
  });

  test('returns 400 for invalid UUID and 404 for missing record', async () => {
    let res = await fetch(`${baseUrl}/api/v1/verification/not-a-uuid/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
    });
    assert.equal(res.status, 400);

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
    });
    assert.equal(res.status, 404);
  });

  test('returns 409 Conflict when record is not pending or assignment is not completed', async () => {
    let mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [{ id: sampleRecordId, verification_status: 'approved', assignment_status: 'completed', report_id: sampleReportId }] };
        }
        if (sql.includes('FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: null }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    let res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
    });
    assert.equal(res.status, 409);
    let body = await res.json();
    assert.match(body.message, /Only pending records can be approved/i);

    mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [{ id: sampleRecordId, verification_status: 'pending', assignment_status: 'in_progress', report_id: sampleReportId }] };
        }
        if (sql.includes('FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: null }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
    });
    assert.equal(res.status, 409);
    body = await res.json();
    assert.match(body.message, /Associated assignment is not in completed state/i);
  });

  test('returns 409 Conflict when attached report is not in_progress and 404 when soft-deleted', async () => {
    let mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [mockRecordWard1] };
        }
        if (sql.includes('FROM waste_reports') && !sql.includes('FOR UPDATE')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: null }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] };
        }
        if (sql.includes('FROM waste_reports') && sql.includes('FOR UPDATE')) {
          return { rows: [{ id: sampleReportId, status: 'resolved', deleted_at: null }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    let res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
    });
    assert.equal(res.status, 409);
    let body = await res.json();
    assert.match(body.message, /must be in 'in_progress' status/i);

    mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [mockRecordWard1] };
        }
        if (sql.includes('FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: '2026-10-20T00:00:00.000Z' }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
    });
    assert.equal(res.status, 404);
  });

  test('rolls back transaction on audit history insertion failure and masks error details', async () => {
    const executedQueries = [];

    const mockClient = {
      query: async (sql) => {
        executedQueries.push(sql.trim());
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [mockRecordWard1] };
        }
        if (sql.includes('FROM waste_reports') && !sql.includes('FOR UPDATE')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: null }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] };
        }
        if (sql.includes('FROM waste_reports') && sql.includes('FOR UPDATE')) {
          return { rows: [{ id: sampleReportId, status: 'in_progress', deleted_at: null }] };
        }
        if (sql.includes('UPDATE waste_reports')) {
          return { rows: [{ id: sampleReportId }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO report_status_history')) {
          throw new Error('Audit disk failure: secret_db_path');
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_db_path'), false);
    assert.ok(executedQueries.includes('ROLLBACK'), 'Transaction must rollback on audit failure');
  });

  test('returns 409 Conflict when concurrent modification causes 0 rows updated', async () => {
    const mockBinRecord = {
      id: sampleRecordId,
      assignment_id: sampleAssignmentId,
      verification_status: 'pending',
      assignment_pk: sampleAssignmentId,
      assignment_status: 'completed',
      report_id: null,
      bin_id: sampleBinId,
    };

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [mockBinRecord] };
        }
        if (sql.includes('FROM bins')) {
          return { rows: [{ id: sampleBinId, ward_id: sampleWardId1, status: 'active' }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] };
        }
        if (sql.includes('UPDATE collection_records')) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /Concurrent modification/i);
  });
});


describe('PATCH /api/v1/verification/:recordId/reject', () => {
  const validRejectPayload = {
    reason: 'Photo is blurry; waste still visible at the collection point',
  };

  const mockRecordWard1 = {
    id: sampleRecordId,
    assignment_id: sampleAssignmentId,
    verification_status: 'pending',
    assignment_pk: sampleAssignmentId,
    assignment_status: 'completed',
    report_id: sampleReportId,
    bin_id: null,
  };

  const mockRejectedRecord = {
    id: sampleRecordId,
    assignment_id: sampleAssignmentId,
    verification_status: 'rejected',
    verified_by: sampleSupervisorId,
    verified_at: '2026-10-20T13:30:00.000Z',
    supervisor_notes: validRejectPayload.reason,
  };

  test('authorized supervisor can reject record with reason, sets actor metadata, and leaves report unresolved', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr') && sql.includes('FOR UPDATE')) {
          return { rows: [mockRecordWard1] };
        }
        if (sql.includes('FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: null }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] };
        }
        if (sql.includes('UPDATE collection_records')) {
          return { rows: [mockRejectedRecord], rowCount: 1 };
        }
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    setPool({
      connect: async () => mockClient,
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/reject`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
      body: JSON.stringify(validRejectPayload),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.verification_status, 'rejected');
    assert.equal(body.data.verified_by, sampleSupervisorId);
    assert.equal(body.data.supervisor_notes, validRejectPayload.reason);

    const reportUpdate = executedQueries.find((q) => q.sql.includes('UPDATE waste_reports'));
    assert.equal(reportUpdate, undefined, 'Rejection must not resolve or update waste_reports');

    assert.equal(clientReleased, true);
  });

  test('supervisor cannot reject record from an unassigned ward (returns 403 Forbidden)', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [mockRecordWard1] };
        }
        if (sql.includes('FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId2, deleted_at: null }] }; // Ward 2
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/reject`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
      body: JSON.stringify(validRejectPayload),
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /not authorized to verify collection records for this ward/i);
  });

  test('admin can reject record in any ward without explicit supervisor_ward_assignments', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleAdminId, role: 'admin', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [mockRecordWard1] };
        }
        if (sql.includes('FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId2, deleted_at: null }] }; // Ward 2
        }
        if (sql.includes('UPDATE collection_records')) {
          return { rows: [{ ...mockRejectedRecord, verified_by: sampleAdminId }], rowCount: 1 };
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/reject`, {
      method: 'PATCH',
      headers: adminAuthHeaders,
      body: JSON.stringify(validRejectPayload),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.verification_status, 'rejected');
  });

  test('returns 400 when rejection reason is missing, empty, or blank', async () => {
    const invalidPayloads = [
      {},
      { reason: '' },
      { reason: '   ' },
      { supervisor_notes: '' },
      { reason: null },
    ];

    for (const payload of invalidPayloads) {
      const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/reject`, {
        method: 'PATCH',
        headers: supervisorAuthHeaders,
        body: JSON.stringify(payload),
      });

      assert.equal(res.status, 400);
      const body = await res.json();
      assert.match(body.message, /rejection reason is required/i);
    }
  });

  test('returns 401 when unauthenticated and 403 when citizen/driver attempts rejection', async () => {
    let res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/reject`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validRejectPayload),
    });
    assert.equal(res.status, 401);

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/reject`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
      body: JSON.stringify(validRejectPayload),
    });
    assert.equal(res.status, 403);
  });

  test('returns 403 Forbidden when supervisor profile is inactive (is_active = false)', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: false }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/reject`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
      body: JSON.stringify(validRejectPayload),
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /Forbidden.*supervisors and admins/i);
  });

  test('returns 409 Conflict when record is already approved or rejected', async () => {
    const nonPendingStatuses = ['approved', 'rejected'];

    for (const status of nonPendingStatuses) {
      const mockRecord = {
        id: sampleRecordId,
        assignment_id: sampleAssignmentId,
        verification_status: status,
        assignment_pk: sampleAssignmentId,
        assignment_status: 'completed',
        report_id: sampleReportId,
      };

      const mockClient = {
        query: async (sql) => {
          if (sql.includes('FROM profiles WHERE id = $1')) {
            return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
          }
          if (sql.includes('FROM collection_records cr')) {
            return { rows: [mockRecord] };
          }
          if (sql.includes('FROM waste_reports')) {
            return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: null }] };
          }
          if (sql.includes('FROM supervisor_ward_assignments')) {
            return { rows: [{ 1: 1 }] };
          }
          return { rows: [] };
        },
        release: () => {},
      };
      setPool({ connect: async () => mockClient, end: async () => {} });

      const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/reject`, {
        method: 'PATCH',
        headers: supervisorAuthHeaders,
        body: JSON.stringify(validRejectPayload),
      });

      assert.equal(res.status, 409);
      const body = await res.json();
      assert.match(body.message, /Only pending records can be rejected/i);
    }
  });

  test('returns 409 Conflict when assignment is not completed', async () => {
    const mockRecord = {
      id: sampleRecordId,
      assignment_id: sampleAssignmentId,
      verification_status: 'pending',
      assignment_pk: sampleAssignmentId,
      assignment_status: 'in_progress',
      report_id: sampleReportId,
    };

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [mockRecord] };
        }
        if (sql.includes('FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: null }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/reject`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
      body: JSON.stringify(validRejectPayload),
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /Associated assignment is not in completed state/i);
  });

  test('rolls back transaction on database failure and masks internal details', async () => {
    const executedQueries = [];

    const mockRecord = {
      id: sampleRecordId,
      assignment_id: sampleAssignmentId,
      verification_status: 'pending',
      assignment_pk: sampleAssignmentId,
      assignment_status: 'completed',
      report_id: sampleReportId,
    };

    const mockClient = {
      query: async (sql) => {
        executedQueries.push(sql.trim());
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [mockRecord] };
        }
        if (sql.includes('FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: null }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] };
        }
        if (sql.includes('UPDATE collection_records')) {
          throw new Error('Deadlock detected with internal table secret_cluster_state');
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/reject`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
      body: JSON.stringify(validRejectPayload),
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_cluster_state'), false);
    assert.ok(executedQueries.includes('ROLLBACK'), 'Must rollback on error');
  });

  test('returns 409 Conflict when concurrent modification causes 0 rows updated', async () => {
    const mockRecord = {
      id: sampleRecordId,
      assignment_id: sampleAssignmentId,
      verification_status: 'pending',
      assignment_pk: sampleAssignmentId,
      assignment_status: 'completed',
      report_id: sampleReportId,
    };

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return { rows: [mockRecord] };
        }
        if (sql.includes('FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, ward_id: sampleWardId1, deleted_at: null }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] };
        }
        if (sql.includes('UPDATE collection_records')) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/verification/${sampleRecordId}/reject`, {
      method: 'PATCH',
      headers: supervisorAuthHeaders,
      body: JSON.stringify(validRejectPayload),
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /Concurrent modification/i);
  });
});
