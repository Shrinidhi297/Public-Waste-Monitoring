import './storage-fixture.js';
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { setPool, closePool } from '../src/config/database.js';

function authorized(url,options={}){
  const actor=options.method==='POST'?sampleReporterId:sampleStaffId;
  return fetch(url,{...options,headers:{...options.headers,Authorization:'Bearer '+actor}});
}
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

const sampleWardId = '11111111-1111-1111-1111-111111111111';
const sampleReporterId = '22222222-2222-2222-2222-222222222222';
const sampleCategoryId = '33333333-3333-3333-3333-333333333333';
const sampleBinId = '44444444-4444-4444-4444-444444444444';
const sampleReportId = '55555555-5555-5555-5555-555555555555';
const sampleStaffId = '66666666-6666-6666-6666-666666666666';

describe('POST /api/v1/reports', () => {
  const validPayload = {
    reporter_id: sampleReporterId,
    ward_id: sampleWardId,
    category_id: sampleCategoryId,
    bin_id: sampleBinId,
    latitude: 12.9716,
    longitude: 77.5946,
    address_description: 'Near Central Market Gate 1',
    description: 'Overflowing waste bin attracting pests',
    priority: 'high',
    photo_url: `reports/${sampleReporterId}/${sampleReportId}.jpg`,
  };

  test('successfully creates a report and initial status history in a transaction', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockCreatedReport = {
      id: sampleReportId,
      report_number: 'REP-20261020-TEST1234',
      reporter_id: sampleReporterId,
      ward_id: sampleWardId,
      bin_id: sampleBinId,
      category_id: sampleCategoryId,
      latitude: '12.9716000',
      longitude: '77.5946000',
      address_description: 'Near Central Market Gate 1',
      description: 'Overflowing waste bin attracting pests',
      photo_url: `reports/${sampleReporterId}/${sampleReportId}.jpg`,
      status: 'submitted',
      priority: 'high',
      resolved_at: null,
      created_at: '2026-10-20T00:00:00.000Z',
      updated_at: '2026-10-20T00:00:00.000Z',
    };

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('INSERT INTO waste_reports')) {
          return { rows: [mockCreatedReport] };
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

    const res = await authorized(`${baseUrl}/api/v1/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.deepEqual(body.data, mockCreatedReport);

    // Verify transaction ordering
    assert.equal(executedQueries[0].sql, 'BEGIN');
    assert.match(executedQueries[1].sql, /INSERT INTO waste_reports/);
    assert.match(executedQueries[2].sql, /INSERT INTO report_status_history/);
    assert.equal(executedQueries[3].sql, 'COMMIT');
    assert.equal(clientReleased, true);
  });

  test('returns 400 when required fields are missing or invalid', async () => {
    const invalidCases = [
      { payload: { ...validPayload, ward_id: undefined }, expected: /ward_id is required/i },
      { payload: { ...validPayload, ward_id: 'not-a-uuid' }, expected: /must be a valid uuid/i },
      { payload: { ...validPayload, latitude: 95.0 }, expected: /numeric value between -90.0 and 90.0/i },
      { payload: { ...validPayload, longitude: -200.0 }, expected: /numeric value between -180.0 and 180.0/i },
      { payload: { ...validPayload, address_description: '   ' }, expected: /address_description is required/i },
      { payload: { ...validPayload, description: '' }, expected: /description is required/i },
      { payload: { ...validPayload, priority: 'critical' }, expected: /priority must be one of/i },
      { payload: { ...validPayload, category_id: 'bad-uuid' }, expected: /category_id must be a valid uuid/i },
      { payload: { ...validPayload, bin_id: 'bad-uuid' }, expected: /bin_id must be a valid uuid/i },
      { payload: { ...validPayload, category_id: undefined }, expected: /valid category/i },
    ];

    for (const { payload, expected } of invalidCases) {
      const res = await authorized(`${baseUrl}/api/v1/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, expected);
    }
  });

  test('returns 400 when referenced foreign key does not exist (PostgreSQL code 23503)', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('INSERT INTO waste_reports')) {
          const fkErr = new Error('insert or update on table "waste_reports" violates foreign key constraint "waste_reports_ward_id_fkey"');
          fkErr.code = '23503';
          fkErr.constraint = 'waste_reports_ward_id_fkey';
          throw fkErr;
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({
      connect: async () => mockClient,
      end: async () => {},
    });

    const res = await authorized(`${baseUrl}/api/v1/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Referenced ward does not exist/i);
  });

  test('rejects unauthenticated report creation in production environment (Phase 3 safeguard)', async () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    try {
      const res = await fetch(`${baseUrl}/api/v1/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validPayload),
      });

      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Authentication required/i);
    } finally {
      process.env.NODE_ENV = originalEnv;
    }
  });
});

describe('GET /api/v1/reports', () => {
  const sampleReportItem = {
    id: sampleReportId,
    report_number: 'REP-20261020-0001',
    reporter_id: sampleReporterId,
    ward_id: sampleWardId,
    ward_name: 'Ward 101 - Central Market',
    ward_number: 101,
    bin_id: null,
    bin_code: null,
    category_id: sampleCategoryId,
    category_name: 'Organic',
    category_color: '#22c55e',
    latitude: '12.9716000',
    longitude: '77.5946000',
    address_description: 'Near Market',
    description: 'Waste pile',
    photo_url: null,
    status: 'submitted',
    priority: 'medium',
    resolved_at: null,
    created_at: '2026-10-20T00:00:00.000Z',
    updated_at: '2026-10-20T00:00:00.000Z',
  };

  test('returns 200 with paginated report list and metadata', async () => {
    let capturedCountSql = '';
    let capturedDataSql = '';

    setPool({
      query: async (sql, params) => {
        if (sql.includes('COUNT(*)')) {
          capturedCountSql = sql;
          return { rows: [{ total: 1 }], rowCount: 1 };
        }
        capturedDataSql = sql;
        return { rows: [sampleReportItem], rowCount: 1 };
      },
      end: async () => {},
    });

    const res = await authorized(`${baseUrl}/api/v1/reports?page=1&limit=10`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.deepEqual(body.data, [sampleReportItem]);
    assert.deepEqual(body.pagination, {
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });

    // Verify soft-deleted exclusion
    assert.match(capturedCountSql, /r\.deleted_at IS NULL/i);
    assert.match(capturedDataSql, /r\.deleted_at IS NULL/i);
  });

  test('supports filtering by ward_id, status, priority, and reporter_id', async () => {
    let capturedParams = [];

    setPool({
      query: async (sql, params) => {
        capturedParams = params;
        if (sql.includes('COUNT(*)')) {
          return { rows: [{ total: 1 }] };
        }
        return { rows: [sampleReportItem] };
      },
      end: async () => {},
    });

    const url = `${baseUrl}/api/v1/reports?ward_id=${sampleWardId}&status=submitted&priority=high&reporter_id=${sampleReporterId}`;
    const res = await authorized(url);
    assert.equal(res.status, 200);

    // Verify filter parameters were parameterized
    assert.ok(capturedParams.includes(sampleWardId));
    assert.ok(capturedParams.includes('submitted'));
    assert.ok(capturedParams.includes('high'));
    assert.ok(capturedParams.includes(sampleReporterId));
  });

  test('returns 400 on invalid query filters or pagination params', async () => {
    const invalidQueries = [
      'page=0',
      'page=-1',
      'page=abc',
      'limit=0',
      'limit=101',
      'status=invalid_status',
      'priority=extreme',
      'ward_id=not-a-uuid',
      'reporter_id=not-a-uuid',
      'category_id=not-a-uuid',
    ];

    for (const q of invalidQueries) {
      const res = await authorized(`${baseUrl}/api/v1/reports?${q}`);
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.status, 'error');
    }
  });

  test('returns 500 when database fails during report listing without leaking SQL', async () => {
    setPool({
      query: async () => {
        throw new Error('connection closed: secret_db_uri');
      },
      end: async () => {},
    });

    const res = await authorized(`${baseUrl}/api/v1/reports`);
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_db_uri'), false);
  });
});

describe('GET /api/v1/reports/:id', () => {
  test('returns 200 and single report object when found', async () => {
    const mockReport = {
      id: sampleReportId,
      report_number: 'REP-20261020-0001',
      reporter_id: sampleReporterId,
      ward_id: sampleWardId,
      ward_name: 'Ward 101 - Central Market',
      ward_number: 101,
      bin_id: null,
      bin_code: null,
      category_id: sampleCategoryId,
      category_name: 'Organic',
      category_color: '#22c55e',
      latitude: '12.9716000',
      longitude: '77.5946000',
      address_description: 'Near Market',
      description: 'Waste pile',
      photo_url: null,
      status: 'submitted',
      priority: 'medium',
      resolved_at: null,
      created_at: '2026-10-20T00:00:00.000Z',
      updated_at: '2026-10-20T00:00:00.000Z',
    };

    let capturedSql = '';
    setPool({
      query: async (sql, params) => {
        capturedSql = sql;
        assert.deepEqual(params, [sampleReportId,null]);
        return { rows: [mockReport], rowCount: 1 };
      },
      end: async () => {},
    });

    const res = await authorized(`${baseUrl}/api/v1/reports/${sampleReportId}`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.deepEqual(body.data, mockReport);
    assert.match(capturedSql, /r\.deleted_at IS NULL/i);
  });

  test('returns 400 when ID is not a valid UUID format', async () => {
    const res = await authorized(`${baseUrl}/api/v1/reports/not-valid-uuid`);
    assert.equal(res.status, 400);

    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /invalid report id format/i);
  });

  test('returns 404 when report does not exist or is soft-deleted', async () => {
    setPool({
      query: async () => ({ rows: [], rowCount: 0 }),
      end: async () => {},
    });

    const nonExistentId = '99999999-9999-9999-9999-999999999999';
    const res = await authorized(`${baseUrl}/api/v1/reports/${nonExistentId}`);
    assert.equal(res.status, 404);

    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Waste report not found');
  });

  test('returns 500 when database fails during report lookup without leaking internals', async () => {
    setPool({
      query: async () => {
        throw new Error('database timeout with credentials: pass_123');
      },
      end: async () => {},
    });

    const res = await authorized(`${baseUrl}/api/v1/reports/${sampleReportId}`);
    assert.equal(res.status, 500);

    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('pass_123'), false);
  });
});

describe('PATCH /api/v1/reports/:id/status', () => {
  const permittedTransitions = [
    { from: 'submitted', to: 'verified', reason: 'Verified on-site by supervisor' },
    { from: 'submitted', to: 'rejected', reason: 'Duplicate report of same site' },
    { from: 'verified', to: 'rejected', reason: 'Site already cleared upon inspection' },
  ];

  for (const { from, to, reason } of permittedTransitions) {
    test(`permits transition from '${from}' to '${to}' and records audit history`, async () => {
      const queries = [];
      let clientReleased = false;

      const mockUpdatedReport = {
        id: sampleReportId,
        report_number: 'REP-20261020-0001',
        reporter_id: sampleReporterId,
        ward_id: sampleWardId,
        status: to,
        resolved_at: to === 'resolved' ? '2026-10-20T10:00:00.000Z' : null,
        updated_at: '2026-10-20T10:00:00.000Z',
      };

      const mockClient = {
        query: async (sql, params) => {
          queries.push({ sql: sql.trim(), params });
          if (sql.includes('SELECT id, status, deleted_at FROM waste_reports') && sql.includes('FOR UPDATE')) {
            return { rows: [{ id: sampleReportId, status: from, deleted_at: null }] };
          }
          if (sql.includes('UPDATE waste_reports')) {
            return { rows: [mockUpdatedReport], rowCount: 1 };
          }
          if (sql.includes('INSERT INTO report_status_history')) {
            return { rows: [] };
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

      const res = await authorized(`${baseUrl}/api/v1/reports/${sampleReportId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: to,
          reason,
          changed_by: sampleStaffId,
        }),
      });

      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, 'success');
      assert.equal(body.data.status, to);
      if (to === 'resolved') {
        assert.ok(body.data.resolved_at);
      }

      // Verify row locking and audit history insertion
      assert.ok(queries.some((q) => q.sql.includes('FOR UPDATE')));
      const historyCall = queries.find((q) => q.sql.includes('INSERT INTO report_status_history'));
      assert.ok(historyCall, 'Audit history insert must be executed');
      assert.deepEqual(historyCall.params, [sampleReportId, from, to, sampleStaffId, reason]);
      assert.equal(clientReleased, true);
    });
  }

  const forbiddenTransitions = [
    {from:'verified',to:'assigned'},
    {from:'assigned',to:'in_progress'},
    {from:'in_progress',to:'resolved'},
    { from: 'submitted', to: 'in_progress' },
    { from: 'submitted', to: 'resolved' },
    { from: 'verified', to: 'submitted' },
    { from: 'verified', to: 'resolved' },
    { from: 'assigned', to: 'verified' }, // explicitly forbidden on this endpoint
    { from: 'assigned', to: 'resolved' },
    { from: 'in_progress', to: 'verified' },
    { from: 'in_progress', to: 'rejected' },
    { from: 'resolved', to: 'in_progress' }, // terminal status
    { from: 'rejected', to: 'verified' }, // terminal status
  ];

  for (const { from, to } of forbiddenTransitions) {
    test(`rejects forbidden transition from '${from}' to '${to}' with HTTP 409 Conflict`, async () => {
      const mockClient = {
        query: async (sql) => {
          if (sql.includes('SELECT id, status, deleted_at FROM waste_reports')) {
            return { rows: [{ id: sampleReportId, status: from, deleted_at: null }] };
          }
          return { rows: [] };
        },
        release: () => {},
      };

      setPool({
        connect: async () => mockClient,
        end: async () => {},
      });

      const res = await authorized(`${baseUrl}/api/v1/reports/${sampleReportId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: to,
          reason: 'Test transition',
        }),
      });

      assert.equal(res.status, 409);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, new RegExp(`Cannot transition report from '${from}' to '${to}'`, 'i'));
    });
  }

  test('returns 400 when rejecting without a reason', async () => {
    const invalidBodies = [
      { status: 'rejected' },
      { status: 'rejected', reason: '' },
      { status: 'rejected', reason: '   ' },
    ];

    for (const body of invalidBodies) {
      const res = await authorized(`${baseUrl}/api/v1/reports/${sampleReportId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      assert.equal(res.status, 400);
      const resBody = await res.json();
      assert.equal(resBody.status, 'error');
      assert.match(resBody.message, /reason is required when rejecting/i);
    }
  });

  test('returns 400 for invalid report ID or invalid status values', async () => {
    const invalidCalls = [
      { id: 'not-a-uuid', body: { status: 'verified' }, expected: /invalid report id format/i },
      { id: sampleReportId, body: { status: 'invalid_status' }, expected: /invalid status/i },
      { id: sampleReportId, body: {}, expected: /invalid or missing status/i },
      { id: sampleReportId, body: { status: 'verified', changed_by: 'bad-uuid' }, expected: /invalid changed_by format/i },
    ];

    for (const { id, body, expected } of invalidCalls) {
      const res = await authorized(`${baseUrl}/api/v1/reports/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      assert.equal(res.status, 400);
      const resBody = await res.json();
      assert.equal(resBody.status, 'error');
      assert.match(resBody.message, expected);
    }
  });

  test('returns 404 when report does not exist or is soft-deleted', async () => {
    // Non-existent report
    let mockClient = {
      query: async (sql) => {
        if (sql.includes('SELECT id, status, deleted_at FROM waste_reports')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({
      connect: async () => mockClient,
      end: async () => {},
    });

    const res404 = await authorized(`${baseUrl}/api/v1/reports/${sampleReportId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'verified' }),
    });
    assert.equal(res404.status, 404);

    // Soft-deleted report
    mockClient = {
      query: async (sql) => {
        if (sql.includes('SELECT id, status, deleted_at FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, status: 'submitted', deleted_at: '2026-10-20T00:00:00.000Z' }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({
      connect: async () => mockClient,
      end: async () => {},
    });

    const resSoftDeleted = await authorized(`${baseUrl}/api/v1/reports/${sampleReportId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'verified' }),
    });
    assert.equal(resSoftDeleted.status, 404);
  });

  test('returns 409 Conflict when concurrent modification causes 0 rows updated', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('SELECT id, status, deleted_at FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, status: 'submitted', deleted_at: null }] };
        }
        if (sql.includes('UPDATE waste_reports')) {
          // Simulate concurrent process having already changed the status
          return { rows: [], rowCount: 0 };
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({
      connect: async () => mockClient,
      end: async () => {},
    });

    const res = await authorized(`${baseUrl}/api/v1/reports/${sampleReportId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'verified' }),
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Concurrent status modification detected/i);
  });

  test('rolls back transaction on audit history insert failure', async () => {
    const queries = [];

    const mockClient = {
      query: async (sql) => {
        queries.push(sql.trim());
        if (sql.includes('SELECT id, status, deleted_at FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, status: 'submitted', deleted_at: null }] };
        }
        if (sql.includes('UPDATE waste_reports')) {
          return { rows: [{ id: sampleReportId, status: 'verified' }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO report_status_history')) {
          throw new Error('Audit history disk full: secret_db_path');
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({
      connect: async () => mockClient,
      end: async () => {},
    });

    const res = await authorized(`${baseUrl}/api/v1/reports/${sampleReportId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'verified' }),
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_db_path'), false);
    assert.ok(queries.includes('ROLLBACK'), 'Transaction must execute ROLLBACK on failure');
  });

  test('rejects unauthenticated status change in production environment', async () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    try {
      const res = await authorized(`${baseUrl}/api/v1/reports/${sampleReportId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'verified' }),
      });

      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Authentication required/i);
    } finally {
      process.env.NODE_ENV = originalEnv;
    }
  });
});