import './storage-fixture.js';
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

const sampleWardId = '11111111-1111-1111-1111-111111111111';
const sampleOtherWardId = '99999999-9999-9999-9999-999999999999';
const sampleDriverId = '22222222-2222-2222-2222-222222222222';
const sampleOtherDriverId = '22222222-2222-2222-2222-222222222223';
const sampleSupervisorId = '33333333-3333-3333-3333-333333333333';
const sampleVehicleId = '44444444-4444-4444-4444-444444444444';
const sampleBinId = '55555555-5555-5555-5555-555555555555';
const sampleOtherBinId = '55555555-5555-5555-5555-555555555556';
const sampleReportId = '66666666-6666-6666-6666-666666666666';
const sampleAssignmentId = '77777777-7777-7777-7777-777777777777';

const authHeaders = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${sampleSupervisorId}`,
};

describe('POST /api/v1/assignments', () => {
  const validReportPayload = {
    vehicle_id: sampleVehicleId,
    driver_id: sampleDriverId,
    report_id: sampleReportId,
    scheduled_date: '2026-10-21',
    notes: 'Collect overflowing market waste',
  };

  test('successfully creates a report assignment and updates report status to assigned', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockDriver = {
      id: sampleDriverId,
      full_name: 'Dev Driver Ravi',
      role: 'driver',
      is_active: true,
      ward_id: sampleWardId,
    };

    const mockVehicle = {
      id: sampleVehicleId,
      vehicle_number: 'KA-01-E-1001',
      vehicle_type: 'compactor',
      status: 'available',
      ward_id: sampleWardId,
      assigned_driver_id: null,
    };

    const mockReport = {
      id: sampleReportId,
      report_number: 'REP-20261020-0001',
      ward_id: sampleWardId,
      bin_id: null,
      status: 'verified',
      deleted_at: null,
    };

    const mockCreatedAssignment = {
      id: sampleAssignmentId,
      assignment_code: 'ASN-20261020-TEST',
      report_id: sampleReportId,
      bin_id: null,
      vehicle_id: sampleVehicleId,
      driver_id: sampleDriverId,
      assigned_by: sampleSupervisorId,
      scheduled_date: '2026-10-21',
      status: 'assigned',
      notes: 'Collect overflowing market waste',
      started_at: null,
      completed_at: null,
      created_at: '2026-10-20T10:00:00.000Z',
      updated_at: '2026-10-20T10:00:00.000Z',
    };

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });

        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [mockDriver] };
        }
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) {
          return { rows: [mockVehicle] };
        }
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [mockReport] };
        }
        if (sql.includes('FROM collection_assignments') && sql.includes("status IN ('assigned', 'in_progress')")) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO collection_assignments')) {
          return { rows: [mockCreatedAssignment] };
        }
        if (sql.includes('UPDATE waste_reports')) {
          return { rows: [{ id: sampleReportId }], rowCount: 1 };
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

    const res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.id, sampleAssignmentId);
    assert.equal(body.data.status, 'assigned');
    assert.equal(body.data.assigned_by, sampleSupervisorId);

    const hasReportUpdate = executedQueries.some((q) => q.sql.includes('UPDATE waste_reports') && q.sql.includes("status = 'assigned'"));
    assert.ok(hasReportUpdate, 'Must update report status to assigned');

    const historyCall = executedQueries.find((q) => q.sql.includes('INSERT INTO report_status_history'));
    assert.ok(historyCall, 'Must insert audit history record');
    assert.equal(historyCall.params[0], sampleReportId);
    assert.equal(historyCall.params[1], 'verified');
    assert.equal(historyCall.params[2], 'assigned');
    assert.equal(historyCall.params[3], sampleSupervisorId);
    assert.equal(clientReleased, true);
  });
  test('successfully creates a bin-only assignment without touching report status', async () => {
    const executedQueries = [];

    const mockDriver = {
      id: sampleDriverId,
      full_name: 'Dev Driver Ravi',
      role: 'driver',
      is_active: true,
      ward_id: sampleWardId,
    };

    const mockVehicle = {
      id: sampleVehicleId,
      vehicle_number: 'KA-01-E-1001',
      status: 'available',
      assigned_driver_id: null,
    };

    const mockBin = {
      id: sampleBinId,
      bin_code: 'BIN-W101-001',
      ward_id: sampleWardId,
      status: 'active',
    };

    const mockAssignment = {
      id: sampleAssignmentId,
      assignment_code: 'ASN-20261020-BIN1',
      report_id: null,
      bin_id: sampleBinId,
      vehicle_id: sampleVehicleId,
      driver_id: sampleDriverId,
      assigned_by: sampleSupervisorId,
      status: 'assigned',
    };

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [mockDriver] };
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [mockVehicle] };
        if (sql.includes('FROM bins WHERE id = $1')) return { rows: [mockBin] };
        if (sql.includes('FROM collection_assignments') && sql.includes("status IN ('assigned', 'in_progress')")) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO collection_assignments')) return { rows: [mockAssignment] };
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({
      connect: async () => mockClient,
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        vehicle_id: sampleVehicleId,
        driver_id: sampleDriverId,
        bin_id: sampleBinId,
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.data.bin_id, sampleBinId);
    assert.equal(body.data.report_id, null);

    const hasReportUpdate = executedQueries.some((q) => q.sql.includes('UPDATE waste_reports'));
    assert.equal(hasReportUpdate, false, 'Bin-only assignment must not update waste_reports');
  });

  test('returns 401 when no verified actor is authenticated', async () => {
    const res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validReportPayload),
    });

    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Authentication required/i);
  });

  test('returns 400 when missing targets or when IDs are malformed', async () => {
    const invalidPayloads = [
      { body: { vehicle_id: sampleVehicleId, driver_id: sampleDriverId }, expected: /target at least one/i },
      { body: { vehicle_id: sampleVehicleId, driver_id: sampleDriverId, report_id: 'bad-uuid' }, expected: /invalid report_id/i },
      { body: { vehicle_id: sampleVehicleId, driver_id: sampleDriverId, bin_id: 'bad-uuid' }, expected: /invalid bin_id/i },
      { body: { driver_id: sampleDriverId, report_id: sampleReportId }, expected: /vehicle_id is required/i },
      { body: { vehicle_id: 'bad-uuid', driver_id: sampleDriverId, report_id: sampleReportId }, expected: /vehicle_id is required/i },
      { body: { vehicle_id: sampleVehicleId, report_id: sampleReportId }, expected: /driver_id is required/i },
      { body: { vehicle_id: sampleVehicleId, driver_id: 'bad-uuid', report_id: sampleReportId }, expected: /driver_id is required/i },
      { body: { vehicle_id: sampleVehicleId, driver_id: sampleDriverId, report_id: sampleReportId, scheduled_date: 'invalid-date' }, expected: /invalid scheduled_date/i },
    ];

    for (const { body, expected } of invalidPayloads) {
      const res = await fetch(`${baseUrl}/api/v1/assignments`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(body),
      });

      assert.equal(res.status, 400);
      const resBody = await res.json();
      assert.equal(resBody.status, 'error');
      assert.match(resBody.message, expected);
    }
  });

  test('returns 400 when driver is inactive, missing, or has non-driver role', async () => {
    let mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [] };
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    let res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });
    assert.equal(res.status, 400);
    let body = await res.json();
    assert.match(body.message, /Driver profile not found/i);

    mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId, role: 'driver', is_active: false }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });
    assert.equal(res.status, 400);
    body = await res.json();
    assert.match(body.message, /Driver is inactive/i);

    mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId, role: 'citizen', is_active: true }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });
    assert.equal(res.status, 400);
    body = await res.json();
    assert.match(body.message, /does not have the driver role/i);
  });

  test('returns 400 when vehicle is unavailable or bound to a different driver', async () => {
    let mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        }
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [] };
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    let res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });
    assert.equal(res.status, 400);
    let body = await res.json();
    assert.match(body.message, /Collection vehicle not found/i);

    mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        }
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) {
          return { rows: [{ id: sampleVehicleId, status: 'maintenance', assigned_driver_id: null }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });
    assert.equal(res.status, 400);
    body = await res.json();
    assert.match(body.message, /Vehicle is not available/i);

    mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        }
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) {
          return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: sampleOtherDriverId }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });
    assert.equal(res.status, 400);
    body = await res.json();
    assert.match(body.message, /Vehicle is assigned to a different driver/i);
  });
  test('returns 404 for missing or soft-deleted report', async () => {
    let mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
        if (sql.includes('FROM waste_reports WHERE id = $1')) return { rows: [] };
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    let res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });
    assert.equal(res.status, 404);

    mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'verified', deleted_at: '2026-10-20T00:00:00.000Z' }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });
    assert.equal(res.status, 404);
  });

  test('returns 409 Conflict when report is not in verified status', async () => {
    const unassignableStatuses = ['submitted', 'assigned', 'in_progress', 'resolved', 'rejected'];

    for (const status of unassignableStatuses) {
      const mockClient = {
        query: async (sql) => {
          if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
          if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
          if (sql.includes('FROM waste_reports WHERE id = $1')) {
            return { rows: [{ id: sampleReportId, status, deleted_at: null }] };
          }
          return { rows: [] };
        },
        release: () => {},
      };
      setPool({ connect: async () => mockClient, end: async () => {} });

      const res = await fetch(`${baseUrl}/api/v1/assignments`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(validReportPayload),
      });

      assert.equal(res.status, 409);
      const body = await res.json();
      assert.match(body.message, /must be in 'verified' status/i);
    }
  });

  test('returns 400 when bin is inactive or not found', async () => {
    let mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
        if (sql.includes('FROM bins WHERE id = $1')) return { rows: [] };
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    let res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ vehicle_id: sampleVehicleId, driver_id: sampleDriverId, bin_id: sampleBinId }),
    });
    assert.equal(res.status, 404);

    mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
        if (sql.includes('FROM bins WHERE id = $1')) return { rows: [{ id: sampleBinId, status: 'inactive' }] };
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ vehicle_id: sampleVehicleId, driver_id: sampleDriverId, bin_id: sampleBinId }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /Bin is inactive/i);
  });

  test('returns 400 when report and bin are incompatible or in different wards', async () => {
    let mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'verified', deleted_at: null, bin_id: sampleBinId, ward_id: sampleWardId }] };
        }
        if (sql.includes('FROM bins WHERE id = $1')) {
          return { rows: [{ id: sampleOtherBinId, status: 'active', ward_id: sampleWardId }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    let res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        vehicle_id: sampleVehicleId,
        driver_id: sampleDriverId,
        report_id: sampleReportId,
        bin_id: sampleOtherBinId,
      }),
    });
    assert.equal(res.status, 400);
    let body = await res.json();
    assert.match(body.message, /associated with a different bin/i);

    mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'verified', deleted_at: null, bin_id: null, ward_id: sampleWardId }] };
        }
        if (sql.includes('FROM bins WHERE id = $1')) {
          return { rows: [{ id: sampleBinId, status: 'active', ward_id: sampleOtherWardId }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        vehicle_id: sampleVehicleId,
        driver_id: sampleDriverId,
        report_id: sampleReportId,
        bin_id: sampleBinId,
      }),
    });
    assert.equal(res.status, 400);
    body = await res.json();
    assert.match(body.message, /Report ward does not match bin ward/i);
  });

  test('returns 409 Conflict when duplicate active assignment exists', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'verified', deleted_at: null, bin_id: null, ward_id: sampleWardId }] };
        }
        if (sql.includes('FROM collection_assignments') && sql.includes("status IN ('assigned', 'in_progress')")) {
          return { rows: [{ id: 'existing-asn-id', status: 'assigned' }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /active assignment already exists/i);
  });

  test('translates PostgreSQL unique index conflict (code 23505) into HTTP 409 Conflict', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'verified', deleted_at: null, bin_id: null, ward_id: sampleWardId }] };
        }
        if (sql.includes('FROM collection_assignments') && sql.includes("status IN ('assigned', 'in_progress')")) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO collection_assignments')) {
          const err = new Error('duplicate key value violates unique constraint "idx_uniq_active_report_assignment"');
          err.code = '23505';
          err.constraint = 'idx_uniq_active_report_assignment';
          throw err;
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /active assignment already exists for this report/i);
  });

  test('rolls back entire transaction on audit history insert failure', async () => {
    const queries = [];

    const mockClient = {
      query: async (sql) => {
        queries.push(sql.trim());
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'verified', deleted_at: null, bin_id: null, ward_id: sampleWardId }] };
        }
        if (sql.includes('FROM collection_assignments') && sql.includes("status IN ('assigned', 'in_progress')")) return { rows: [] };
        if (sql.includes('INSERT INTO collection_assignments')) {
          return { rows: [{ id: sampleAssignmentId, assignment_code: 'ASN-ROLLBACK' }] };
        }
        if (sql.includes('UPDATE waste_reports')) return { rows: [{ id: sampleReportId }], rowCount: 1 };
        if (sql.includes('INSERT INTO report_status_history')) {
          throw new Error('Audit history write failed: secret_db_path');
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_db_path'), false);
    assert.ok(queries.includes('ROLLBACK'), 'Must execute ROLLBACK on failure');
  });

  test('retries assignment code generation when code collision occurs', async () => {
    let insertAttempts = 0;

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE id = $1')) return { rows: [{ id: sampleDriverId, role: 'driver', is_active: true }] };
        if (sql.includes('FROM collection_vehicles WHERE id = $1')) return { rows: [{ id: sampleVehicleId, status: 'available', assigned_driver_id: null }] };
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'verified', deleted_at: null, bin_id: null, ward_id: sampleWardId }] };
        }
        if (sql.includes('FROM collection_assignments') && sql.includes("status IN ('assigned', 'in_progress')")) return { rows: [] };
        if (sql.includes('INSERT INTO collection_assignments')) {
          insertAttempts++;
          if (insertAttempts === 1) {
            const err = new Error('duplicate key value violates unique constraint "collection_assignments_assignment_code_key"');
            err.code = '23505';
            err.constraint = 'collection_assignments_assignment_code_key';
            throw err;
          }
          return { rows: [{ id: sampleAssignmentId, assignment_code: 'ASN-RETRY-SUCCESS', status: 'assigned' }] };
        }
        if (sql.includes('UPDATE waste_reports')) return { rows: [{ id: sampleReportId }], rowCount: 1 };
        if (sql.includes('INSERT INTO report_status_history')) return { rows: [] };
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/assignments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(validReportPayload),
    });

    assert.equal(res.status, 201);
    assert.equal(insertAttempts, 2, 'Should have retried insert after collision');
  });
});
describe('GET /api/v1/assignments', () => {
  const sampleAssignment = {
    id: sampleAssignmentId,
    assignment_code: 'ASN-20261020-0001',
    report_id: sampleReportId,
    report_number: 'REP-20261020-0001',
    report_status: 'assigned',
    bin_id: null,
    bin_code: null,
    vehicle_id: sampleVehicleId,
    vehicle_number: 'KA-01-E-1001',
    vehicle_type: 'compactor',
    driver_id: sampleDriverId,
    driver_name: 'Dev Driver Ravi',
    driver_phone: '+919876543210',
    assigned_by: sampleSupervisorId,
    assigned_by_name: 'Dev Supervisor Ward 101',
    scheduled_date: '2026-10-21',
    status: 'assigned',
    notes: 'Urgent collection',
    started_at: null,
    completed_at: null,
    created_at: '2026-10-20T10:00:00.000Z',
    updated_at: '2026-10-20T10:00:00.000Z',
  };

  test('returns 200 with paginated assignment list', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('COUNT(*)::int AS total')) return { rows: [{ total: 1 }] };
        if (sql.includes('FROM collection_assignments')) return { rows: [sampleAssignment] };
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({
      query: mockClient.query,
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/assignments?page=1&limit=10`,{headers:authHeaders});
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.length, 1);
    assert.equal(body.pagination.page, 1);
    assert.equal(body.pagination.limit, 10);
    assert.equal(body.pagination.total, 1);
    assert.equal(body.pagination.totalPages, 1);
  });

  test('supports filtering by status, driver_id, vehicle_id, and scheduled_date', async () => {
    let capturedParams = [];

    const mockClient = {
      query: async (sql, params) => {
        capturedParams = params;
        if (sql.includes('COUNT(*)::int AS total')) return { rows: [{ total: 1 }] };
        if (sql.includes('FROM collection_assignments')) return { rows: [sampleAssignment] };
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({
      query: mockClient.query,
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/assignments?status=assigned&driver_id=${sampleDriverId}&vehicle_id=${sampleVehicleId}&scheduled_date=2026-10-21`,{headers:authHeaders});
    assert.equal(res.status, 200);
    assert.ok(capturedParams.includes('assigned'));
    assert.ok(capturedParams.includes(sampleDriverId));
    assert.ok(capturedParams.includes(sampleVehicleId));
    assert.ok(capturedParams.includes('2026-10-21'));
  });

  test('returns 400 on invalid query filters or pagination params', async () => {
    const invalidQueries = [
      'page=0',
      'page=abc',
      'limit=0',
      'limit=101',
      'status=invalid_status',
      'driver_id=bad-uuid',
      'vehicle_id=bad-uuid',
      'report_id=bad-uuid',
      'bin_id=bad-uuid',
      'scheduled_date=invalid-date',
    ];

    for (const queryStr of invalidQueries) {
      const res = await fetch(`${baseUrl}/api/v1/assignments?${queryStr}`,{headers:authHeaders});
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.status, 'error');
    }
  });

  test('returns 500 without leaking database details on query error', async () => {
    setPool({
      query: async () => {
        throw new Error('Connection lost to postgres://admin:secret@host:5432/db');
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/assignments`,{headers:authHeaders});
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret'), false);
  });
});

describe('GET /api/v1/assignments/:id', () => {
  const sampleAssignment = {
    id: sampleAssignmentId,
    assignment_code: 'ASN-20261020-0001',
    report_id: sampleReportId,
    report_number: 'REP-20261020-0001',
    report_status: 'assigned',
    report_address: 'Central Market',
    bin_id: null,
    bin_code: null,
    bin_address: null,
    vehicle_id: sampleVehicleId,
    vehicle_number: 'KA-01-E-1001',
    vehicle_type: 'compactor',
    driver_id: sampleDriverId,
    driver_name: 'Dev Driver Ravi',
    driver_phone: '+919876543210',
    assigned_by: sampleSupervisorId,
    assigned_by_name: 'Dev Supervisor Ward 101',
    scheduled_date: '2026-10-21',
    status: 'assigned',
    notes: 'Urgent collection',
    started_at: null,
    completed_at: null,
    created_at: '2026-10-20T10:00:00.000Z',
    updated_at: '2026-10-20T10:00:00.000Z',
  };

  test('returns 200 and single assignment object when found', async () => {
    setPool({
      query: async () => ({ rows: [sampleAssignment] }),
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}`,{headers:authHeaders});
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.id, sampleAssignmentId);
    assert.equal(body.data.assignment_code, 'ASN-20261020-0001');
  });

  test('returns 400 when ID is not a valid UUID format', async () => {
    const res = await fetch(`${baseUrl}/api/v1/assignments/not-a-uuid`,{headers:authHeaders});
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Invalid assignment ID format/i);
  });

  test('returns 404 when assignment does not exist', async () => {
    setPool({
      query: async () => ({ rows: [] }),
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}`,{headers:authHeaders});
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Collection assignment not found/i);
  });

  test('returns 500 when database fails during assignment lookup without leaking internals', async () => {
    setPool({
      query: async () => {
        throw new Error('Timeout with credentials postgres://user:super_secret@host:5432');
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}`,{headers:authHeaders});
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('super_secret'), false);
  });
});

describe('PATCH /api/v1/assignments/:id/start', () => {
  const driverAuthHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${sampleDriverId}`,
    'x-test-role': 'admin',
  };

  const otherDriverAuthHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${sampleOtherDriverId}`,
    'x-test-role': 'driver',
  };

  test('successfully starts a report-linked assignment as the assigned driver', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockAssignment = {
      id: sampleAssignmentId,
      assignment_code: 'ASN-20261020-0001',
      report_id: sampleReportId,
      bin_id: null,
      vehicle_id: sampleVehicleId,
      driver_id: sampleDriverId,
      status: 'assigned',
    };

    const mockReport = {
      id: sampleReportId,
      status: 'assigned',
      deleted_at: null,
    };

    const mockStartedAssignment = {
      ...mockAssignment,
      status: 'in_progress',
      started_at: '2026-10-20T11:00:00.000Z',
    };

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [mockAssignment] };
        }
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [mockReport] };
        }
        if (sql.includes('UPDATE collection_assignments')) {
          return { rows: [mockStartedAssignment], rowCount: 1 };
        }
        if (sql.includes('UPDATE waste_reports')) {
          return { rows: [{ id: sampleReportId }], rowCount: 1 };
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

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/start`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.status, 'in_progress');
    assert.equal(body.data.started_at, '2026-10-20T11:00:00.000Z');

    const reportUpdate = executedQueries.find((q) => q.sql.includes('UPDATE waste_reports'));
    assert.ok(reportUpdate, 'Must update waste_reports status to in_progress');

    const historyCall = executedQueries.find((q) => q.sql.includes('INSERT INTO report_status_history'));
    assert.ok(historyCall, 'Must record audit entry in report_status_history');
    assert.equal(historyCall.params[0], sampleReportId);
    assert.equal(historyCall.params[1], 'assigned');
    assert.equal(historyCall.params[2], 'in_progress');
    assert.equal(historyCall.params[3], sampleDriverId);

    assert.equal(clientReleased, true);
  });

  test('successfully starts a bin-only assignment as supervisor without touching waste_reports', async () => {
    const executedQueries = [];

    const mockAssignment = {
      id: sampleAssignmentId,
      assignment_code: 'ASN-20261020-0002',
      report_id: null,
      bin_id: sampleBinId,
      vehicle_id: sampleVehicleId,
      driver_id: sampleDriverId,
      status: 'assigned',
    };

    const mockStartedAssignment = {
      ...mockAssignment,
      status: 'in_progress',
      started_at: '2026-10-20T11:00:00.000Z',
    };

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [mockAssignment] };
        }
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleSupervisorId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('UPDATE collection_assignments')) {
          return { rows: [mockStartedAssignment], rowCount: 1 };
        }
        return { rows: [] };
      },
      release: () => {},
    };

    setPool({
      connect: async () => mockClient,
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/start`, {
      method: 'PATCH',
      headers: authHeaders, // Supervisor auth
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.status, 'in_progress');

    const reportUpdate = executedQueries.find((q) => q.sql.includes('UPDATE waste_reports'));
    assert.equal(reportUpdate, undefined, 'Bin-only assignment must not update waste_reports');
  });

  test('returns 401 when unauthenticated and 403 when wrong driver attempts to start', async () => {
    // 401 unauthenticated
    let res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/start`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(res.status, 401);
    let body = await res.json();
    assert.match(body.message, /Authentication required/i);

    // 403 wrong driver
    const mockAssignment = {
      id: sampleAssignmentId,
      driver_id: sampleDriverId, // assigned to driver 1
      status: 'assigned',
    };

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [mockAssignment] };
        }
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleOtherDriverId, role: 'driver', is_active: true }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/start`, {
      method: 'PATCH',
      headers: otherDriverAuthHeaders, // driver 2 attempting to start driver 1's assignment
    });
    assert.equal(res.status, 403);
    body = await res.json();
    assert.match(body.message, /Forbidden/i);
  });

  test('returns 403 Forbidden when citizen attempts to start assignment', async () => {
    const citizenAuthHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sampleDriverId}`,
      'x-test-role': 'citizen',
    };

    const mockAssignment = {
      id: sampleAssignmentId,
      driver_id: sampleDriverId,
      status: 'assigned',
    };

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [mockAssignment] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/start`, {
      method: 'PATCH',
      headers: citizenAuthHeaders,
    });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /Forbidden/i);
  });

  test('returns 400 for invalid UUID and 404 for missing assignment', async () => {
    // 400 invalid UUID
    let res = await fetch(`${baseUrl}/api/v1/assignments/not-a-uuid/start`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
    });
    assert.equal(res.status, 400);

    // 404 missing assignment
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM collection_assignments WHERE id = $1')) return { rows: [] };
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/start`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
    });
    assert.equal(res.status, 404);
  });

  test('returns 409 Conflict when assignment is already in_progress, completed, or cancelled', async () => {
    const invalidStatuses = ['in_progress', 'completed', 'cancelled'];

    for (const status of invalidStatuses) {
      const mockAssignment = {
        id: sampleAssignmentId,
        driver_id: sampleDriverId,
        status,
      };

      const mockClient = {
        query: async (sql) => {
          if (sql.includes('FROM collection_assignments WHERE id = $1')) {
            return { rows: [mockAssignment] };
          }
          return { rows: [] };
        },
        release: () => {},
      };
      setPool({ connect: async () => mockClient, end: async () => {} });

      const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/start`, {
        method: 'PATCH',
        headers: driverAuthHeaders,
      });

      assert.equal(res.status, 409);
      const body = await res.json();
      assert.match(body.message, /must be in 'assigned' status to start/i);
    }
  });

  test('returns 409 Conflict when attached report is not in assigned status or 404 when soft-deleted', async () => {
    // Report not in assigned status
    let mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [{ id: sampleAssignmentId, driver_id: sampleDriverId, report_id: sampleReportId, status: 'assigned' }] };
        }
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'submitted', deleted_at: null }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    let res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/start`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
    });
    assert.equal(res.status, 409);
    let body = await res.json();
    assert.match(body.message, /Associated report has status 'submitted'/i);

    // Report soft-deleted
    mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [{ id: sampleAssignmentId, driver_id: sampleDriverId, report_id: sampleReportId, status: 'assigned' }] };
        }
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'assigned', deleted_at: '2026-10-20T00:00:00.000Z' }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/start`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
    });
    assert.equal(res.status, 404);
  });

  test('rolls back start changes when report status history insert fails', async () => {
    const executedQueries = [];

    const mockClient = {
      query: async (sql) => {
        executedQueries.push(sql.trim());
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [{ id: sampleAssignmentId, driver_id: sampleDriverId, report_id: sampleReportId, status: 'assigned' }] };
        }
        if (sql.includes('FROM waste_reports WHERE id = $1')) {
          return { rows: [{ id: sampleReportId, status: 'assigned', deleted_at: null }] };
        }
        if (sql.includes('UPDATE collection_assignments')) {
          return { rows: [{ id: sampleAssignmentId, status: 'in_progress' }], rowCount: 1 };
        }
        if (sql.includes('UPDATE waste_reports')) {
          return { rows: [{ id: sampleReportId }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO report_status_history')) {
          throw new Error('Audit disk full: secret_db_path');
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/start`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_db_path'), false);
    assert.ok(executedQueries.includes('ROLLBACK'), 'Transaction must rollback on audit failure');
  });
});

describe('PATCH /api/v1/assignments/:id/complete', () => {
  const driverAuthHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${sampleDriverId}`,
    'x-test-role': 'admin',
  };

  const otherDriverAuthHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${sampleOtherDriverId}`,
    'x-test-role': 'driver',
  };

  const validCompletePayload = {
    after_photo_url: `evidence/${sampleDriverId}/${sampleAssignmentId}/${sampleReportId}.jpg`,
    before_photo_url: 'https://example.com/photos/before-pickup.jpg',
    weight_collected_kg: 245.5,
    driver_notes: 'Area thoroughly cleared and disinfected',
  };

  test('successfully completes assignment, inserts collection_records, and keeps report in_progress', async () => {
    const executedQueries = [];
    let clientReleased = false;

    const mockAssignment = {
      id: sampleAssignmentId,
      assignment_code: 'ASN-20261020-0001',
      report_id: sampleReportId,
      bin_id: null,
      vehicle_id: sampleVehicleId,
      driver_id: sampleDriverId,
      status: 'in_progress',
    };

    const mockRecord = {
      id: '88888888-8888-8888-8888-888888888888',
      assignment_id: sampleAssignmentId,
      weight_collected_kg: '245.50',
      before_photo_url: 'https://example.com/photos/before-pickup.jpg',
      after_photo_url: `evidence/${sampleDriverId}/${sampleAssignmentId}/${sampleReportId}.jpg`,
      driver_notes: 'Area thoroughly cleared and disinfected',
      collected_at: '2026-10-20T12:00:00.000Z',
      verified_by: null,
      verification_status: 'pending',
      supervisor_notes: null,
      verified_at: null,
      created_at: '2026-10-20T12:00:00.000Z',
    };

    const mockCompletedAssignment = {
      ...mockAssignment,
      status: 'completed',
      completed_at: '2026-10-20T12:00:00.000Z',
    };

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [mockAssignment] };
        }
        if (sql.includes('INSERT INTO collection_records')) {
          return { rows: [mockRecord] };
        }
        if (sql.includes('UPDATE collection_assignments')) {
          return { rows: [mockCompletedAssignment], rowCount: 1 };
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

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/complete`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
      body: JSON.stringify(validCompletePayload),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.status, 'completed');
    assert.equal(body.data.completed_at, '2026-10-20T12:00:00.000Z');
    assert.equal(body.data.collection_record.verification_status, 'pending');
    assert.equal(body.data.collection_record.after_photo_url, validCompletePayload.after_photo_url);

    // Verify report was NOT marked resolved
    const reportResolution = executedQueries.find((q) => q.sql.includes('UPDATE waste_reports') && q.sql.includes("status = 'resolved'"));
    assert.equal(reportResolution, undefined, 'Must not change waste_reports to resolved upon completion');

    assert.equal(clientReleased, true);
  });

  test('returns 400 when after_photo_url is missing or blank', async () => {
    const invalidPayloads = [
      {},
      { after_photo_url: '' },
      { after_photo_url: '   ' },
      { after_photo_url: null },
    ];

    for (const payload of invalidPayloads) {
      const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/complete`, {
        method: 'PATCH',
        headers: driverAuthHeaders,
        body: JSON.stringify(payload),
      });

      assert.equal(res.status, 400);
      const body = await res.json();
      assert.match(body.message, /after_photo_url is required/i);
    }
  });

  test('returns 400 for negative, non-numeric, or out-of-range weight', async () => {
    const invalidWeights = [-1, -0.01, 'abc', true, 1000000.00];

    for (const weight of invalidWeights) {
      const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/complete`, {
        method: 'PATCH',
        headers: driverAuthHeaders,
        body: JSON.stringify({
          ...validCompletePayload,
          weight_collected_kg: weight,
        }),
      });

      assert.equal(res.status, 400);
      const body = await res.json();
      assert.match(body.message, /weight_collected_kg must be a non-negative number/i);
    }
  });

  test('returns 409 Conflict when assignment is not in_progress', async () => {
    const invalidStatuses = ['assigned', 'completed', 'cancelled'];

    for (const status of invalidStatuses) {
      const mockAssignment = {
        id: sampleAssignmentId,
        driver_id: sampleDriverId,
        status,
      };

      const mockClient = {
        query: async (sql) => {
          if (sql.includes('FROM collection_assignments WHERE id = $1')) {
            return { rows: [mockAssignment] };
          }
          return { rows: [] };
        },
        release: () => {},
      };
      setPool({ connect: async () => mockClient, end: async () => {} });

      const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/complete`, {
        method: 'PATCH',
        headers: driverAuthHeaders,
        body: JSON.stringify(validCompletePayload),
      });

      assert.equal(res.status, 409);
      const body = await res.json();
      assert.match(body.message, /must be in 'in_progress' status to complete/i);
    }
  });

  test('returns 409 Conflict when collection_records unique constraint is violated', async () => {
    const mockAssignment = {
      id: sampleAssignmentId,
      driver_id: sampleDriverId,
      status: 'in_progress',
    };

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [mockAssignment] };
        }
        if (sql.includes('INSERT INTO collection_records')) {
          const err = new Error('duplicate key value violates unique constraint "collection_records_assignment_id_key"');
          err.code = '23505';
          err.constraint = 'collection_records_assignment_id_key';
          throw err;
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/complete`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
      body: JSON.stringify(validCompletePayload),
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /collection record has already been submitted/i);
  });

  test('rolls back transaction on collection_records insertion failure', async () => {
    const executedQueries = [];

    const mockAssignment = {
      id: sampleAssignmentId,
      driver_id: sampleDriverId,
      status: 'in_progress',
    };

    const mockClient = {
      query: async (sql) => {
        executedQueries.push(sql.trim());
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [mockAssignment] };
        }
        if (sql.includes('INSERT INTO collection_records')) {
          throw new Error('Disk failure: secret_db_path');
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/complete`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
      body: JSON.stringify(validCompletePayload),
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret_db_path'), false);
    assert.ok(executedQueries.includes('ROLLBACK'), 'Transaction must rollback on record insert failure');
  });

  test('returns 409 Conflict when concurrent modification causes 0 rows updated', async () => {
    const mockAssignment = {
      id: sampleAssignmentId,
      driver_id: sampleDriverId,
      status: 'in_progress',
    };

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [mockAssignment] };
        }
        if (sql.includes('INSERT INTO collection_records')) {
          return { rows: [{ id: 'mock-record-id' }] };
        }
        if (sql.includes('UPDATE collection_assignments')) {
          return { rows: [], rowCount: 0 }; // Concurrent modification
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/complete`, {
      method: 'PATCH',
      headers: driverAuthHeaders,
      body: JSON.stringify(validCompletePayload),
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /Concurrent modification of assignment status/i);
  });

  test('returns 403 Forbidden when citizen attempts to complete assignment', async () => {
    const citizenAuthHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sampleDriverId}`,
      'x-test-role': 'citizen',
    };

    const mockAssignment = {
      id: sampleAssignmentId,
      driver_id: sampleDriverId,
      status: 'in_progress',
    };

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [mockAssignment] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    const res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/complete`, {
      method: 'PATCH',
      headers: citizenAuthHeaders,
      body: JSON.stringify(validCompletePayload),
    });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /Forbidden/i);
  });

  test('returns 401 unauthenticated and 403 when wrong driver completes', async () => {
    // 401 unauthenticated
    let res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/complete`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validCompletePayload),
    });
    assert.equal(res.status, 401);

    // 403 wrong driver
    const mockAssignment = {
      id: sampleAssignmentId,
      driver_id: sampleDriverId,
      status: 'in_progress',
    };

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM collection_assignments WHERE id = $1')) {
          return { rows: [mockAssignment] };
        }
        if (sql.includes('FROM profiles WHERE id = $1')) {
          return { rows: [{ id: sampleOtherDriverId, role: 'driver', is_active: true }] };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    setPool({ connect: async () => mockClient, end: async () => {} });

    res = await fetch(`${baseUrl}/api/v1/assignments/${sampleAssignmentId}/complete`, {
      method: 'PATCH',
      headers: otherDriverAuthHeaders,
      body: JSON.stringify(validCompletePayload),
    });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /Forbidden/i);
  });
});
