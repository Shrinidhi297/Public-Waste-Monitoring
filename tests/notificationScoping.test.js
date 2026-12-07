import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { setPool, closePool } from '../src/config/database.js';
import {
  registerClient,
  clearAllConnections,
  broadcastToRole,
  createNotification,
} from '../src/services/notifications.js';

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
  clearAllConnections();
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

beforeEach(async () => {
  await closePool();
  clearAllConnections();
});

const userAId = '11111111-1111-1111-1111-111111111111';
const userBId = '22222222-2222-2222-2222-222222222222';
const adminId = '33333333-3333-3333-3333-333333333333';
const wardId = '44444444-4444-4444-4444-444444444444';
const categoryId = '55555555-5555-5555-5555-555555555555';
const reportAId = '66666666-6666-6666-6666-666666666666';
const reportBId = '77777777-7777-7777-7777-777777777777';

describe('Notification Recipient Scoping & Isolation', () => {
  test('broadcastToRole refuses to broadcast to citizen role', () => {
    let userAReceived = false;
    let userBReceived = false;
    registerClient(userAId, 'citizen', { write: () => { userAReceived = true; } });
    registerClient(userBId, 'citizen', { write: () => { userBReceived = true; } });

    const count = broadcastToRole('citizen', { title: 'Leak', message: 'Should not broadcast' });
    assert.equal(count, 0);
    assert.equal(userAReceived, false);
    assert.equal(userBReceived, false);
  });

  test('createNotification rejects shared/legacy recipient IDs like citizen-01, all, or empty', async () => {
    const dbCalled = [];
    const mockDb = async (sql, params) => {
      dbCalled.push({ sql, params });
      return { rows: [] };
    };

    assert.equal(await createNotification(mockDb, {
      recipient_id: 'citizen-01',
      recipient_role: 'citizen',
      title: 'Test',
      message: 'Body',
      type: 'NEW_REPORT',
    }), null);

    assert.equal(await createNotification(mockDb, {
      recipient_id: 'all',
      recipient_role: 'citizen',
      title: 'Test',
      message: 'Body',
      type: 'NEW_REPORT',
    }), null);

    assert.equal(await createNotification(mockDb, {
      recipient_id: '',
      recipient_role: 'citizen',
      title: 'Test',
      message: 'Body',
      type: 'NEW_REPORT',
    }), null);

    assert.equal(dbCalled.length, 0);
  });

  test('Scenario 1-4: User A & User B reports and status updates isolate notifications per recipient and Admin', async () => {
    const ssePayloads = {
      [userAId]: [],
      [userBId]: [],
      [adminId]: [],
    };
    registerClient(userAId, 'citizen', { write: (d) => ssePayloads[userAId].push(d) });
    registerClient(userBId, 'citizen', { write: (d) => ssePayloads[userBId].push(d) });
    registerClient(adminId, 'admin', { write: (d) => ssePayloads[adminId].push(d) });

    const storedReports = new Map();
    const storedNotifications = [];
    let notifSeq = 1;

    setPool({
      end: async () => {},
      async connect() {
        return {
          query: async (sql, params) => {
            if (sql.includes('INSERT INTO waste_reports')) {
              const id = params[0].includes(reportAId) ? reportAId : (storedReports.has(reportAId) ? reportBId : reportAId);
              const report = {
                id,
                report_number: params[0],
                reporter_id: params[1],
                ward_id: params[2],
                category_id: params[4],
                address_description: params[7],
                description: params[8],
                status: 'submitted',
                priority: params[11],
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              };
              storedReports.set(id, report);
              return { rows: [report] };
            }
            if (sql.includes('SELECT id, status, deleted_at FROM waste_reports')) {
              const rep = storedReports.get(params[0]);
              return { rows: rep ? [{ id: rep.id, status: rep.status, deleted_at: null }] : [] };
            }
            if (sql.includes('UPDATE waste_reports')) {
              const newStatus = params[0];
              const id = params[1];
              const rep = storedReports.get(id);
              if (!rep) return { rows: [] };
              rep.status = newStatus;
              return { rows: [rep] };
            }
            if (sql.includes('INSERT INTO notifications')) {
              const row = {
                id: `00000000-0000-0000-0000-${String(notifSeq++).padStart(12, '0')}`,
                recipient_id: params[0],
                recipient_role: params[1],
                report_id: params[2],
                title: params[3],
                message: params[4],
                type: params[5],
                entity_type: params[6],
                entity_id: params[7],
                is_read: false,
                read_at: null,
                created_at: new Date().toISOString(),
              };
              storedNotifications.push(row);
              return { rows: [row] };
            }
            return { rows: [] };
          },
          release: () => {},
        };
      },
      async query(sql, params) {
        if (sql.includes('SELECT full_name FROM profiles WHERE id = $1')) {
          return { rows: [{ full_name: params[0] === userAId ? 'User A' : 'User B' }] };
        }
        if (sql.includes("WHERE role IN ('admin', 'supervisor')") || sql.includes("WHERE (role = 'admin' OR role = 'supervisor')")) {
          return { rows: [{ id: adminId, role: 'admin' }] };
        }
        if (sql.includes("WHERE role = 'driver'")) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO notifications')) {
          const row = {
            id: `00000000-0000-0000-0000-${String(notifSeq++).padStart(12, '0')}`,
            recipient_id: params[0],
            recipient_role: params[1],
            report_id: params[2],
            title: params[3],
            message: params[4],
            type: params[5],
            entity_type: params[6],
            entity_id: params[7],
            is_read: false,
            read_at: null,
            created_at: new Date().toISOString(),
          };
          storedNotifications.push(row);
          return { rows: [row] };
        }
        if (sql.includes('SELECT COUNT(*)::int AS count FROM notifications WHERE recipient_id = $1 AND is_read = FALSE')) {
          return { rows: [{ count: storedNotifications.filter((n) => n.recipient_id === params[0] && !n.is_read).length }] };
        }
        if (sql.includes('SELECT COUNT(*)::int AS count FROM notifications WHERE recipient_id = $1')) {
          return { rows: [{ count: storedNotifications.filter((n) => n.recipient_id === params[0]).length }] };
        }
        if (sql.includes('FROM notifications') && sql.includes('WHERE recipient_id = $1')) {
          return { rows: storedNotifications.filter((n) => n.recipient_id === params[0]) };
        }
        return { rows: [] };
      },
    });

    // 1. User A reports an issue -> ONLY Admin gets notified; User B & User A get no NEW_REPORT
    const resA = await fetch(`${baseUrl}/api/v1/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userAId}`,
        'x-test-role': 'citizen',
      },
      body: JSON.stringify({
        ward_id: wardId,
        category_id: categoryId,
        latitude: 12.9716,
        longitude: 77.5946,
        address_description: 'User A Street',
        description: 'Overflowing bin A',
        priority: 'high',
      }),
    });
    assert.equal(resA.status, 201);
    assert.equal(ssePayloads[adminId].length, 1);
    assert.equal(ssePayloads[userAId].length, 0);
    assert.equal(ssePayloads[userBId].length, 0);

    // 2. Admin marks User A's report as Verified -> User A & Admin get notified; User B gets nothing
    const verifyRes = await fetch(`${baseUrl}/api/v1/reports/${reportAId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminId}`,
        'x-test-role': 'admin',
      },
      body: JSON.stringify({ status: 'verified' }),
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(ssePayloads[userBId].length, 0, 'User B must not receive any notification for User A report verification');

    // Admin advances User A's report to assigned -> in_progress -> resolved (Completed)
    for (const nextStatus of ['assigned', 'in_progress', 'resolved']) {
      const r = await fetch(`${baseUrl}/api/v1/reports/${reportAId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminId}`,
          'x-test-role': 'admin',
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      assert.equal(r.status, 200);
    }

    assert.ok(ssePayloads[userAId].some((d) => d.includes('TASK_COMPLETED')), 'User A must receive completion SSE');
    assert.equal(ssePayloads[userBId].length, 0, 'User B must receive ZERO SSE messages for User A lifecycle');

    // 3. User B reports their own issue -> Admin gets notified; User A gets nothing new
    const userACountBeforeB = storedNotifications.filter((n) => n.recipient_id === userAId).length;
    const resB = await fetch(`${baseUrl}/api/v1/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userBId}`,
        'x-test-role': 'citizen',
      },
      body: JSON.stringify({
        ward_id: wardId,
        category_id: categoryId,
        latitude: 12.972,
        longitude: 77.595,
        address_description: 'User B Street',
        description: 'Damaged bin B',
        priority: 'medium',
      }),
    });
    assert.equal(resB.status, 201);
    const userACountAfterB = storedNotifications.filter((n) => n.recipient_id === userAId).length;
    assert.equal(userACountAfterB, userACountBeforeB, 'User A must get NO notification when User B creates a report');

    // 4. Fetch GET /api/v1/notifications as each role and confirm strict isolation
    const listA = await fetch(`${baseUrl}/api/v1/notifications`, {
      headers: { Authorization: `Bearer ${userAId}`, 'x-test-role': 'citizen' },
    }).then((r) => r.json());
    assert.ok(listA.data.notifications.length > 0);
    assert.ok(listA.data.notifications.every((n) => n.recipient_id === userAId && n.report_id === reportAId));

    const listB = await fetch(`${baseUrl}/api/v1/notifications`, {
      headers: { Authorization: `Bearer ${userBId}`, 'x-test-role': 'citizen' },
    }).then((r) => r.json());
    assert.equal(listB.data.notifications.length, 0, 'User B has no status notifications yet and sees none of User A');

    const listAdmin = await fetch(`${baseUrl}/api/v1/notifications`, {
      headers: { Authorization: `Bearer ${adminId}`, 'x-test-role': 'admin' },
    }).then((r) => r.json());
    assert.ok(listAdmin.data.notifications.some((n) => n.report_id === reportAId && n.type === 'NEW_REPORT'));
    assert.ok(listAdmin.data.notifications.some((n) => n.report_id === reportBId && n.type === 'NEW_REPORT'));
    assert.ok(listAdmin.data.notifications.some((n) => n.report_id === reportAId && n.type === 'TASK_COMPLETED'));
  });
});
