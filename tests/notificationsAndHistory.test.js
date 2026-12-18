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

const sampleUserId = '11111111-1111-1111-1111-111111111111';
const otherUserId = '22222222-2222-2222-2222-222222222222';
const sampleNotificationId = '33333333-3333-3333-3333-333333333333';
const sampleReportId = '44444444-4444-4444-4444-444444444444';

describe('In-App Notifications API', () => {
  test('GET /api/v1/notifications rejects unauthenticated requests with 401', async () => {
    const res = await fetch(`${baseUrl}/api/v1/notifications`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
  });

  test('GET /api/v1/notifications lists notifications with pagination and unread count', async () => {
    setPool({
      end: async () => {},
      async query(text, params) {
        if (text.includes('SELECT COUNT(*)::int AS count FROM notifications WHERE recipient_id = $1 AND is_read = FALSE')) {
          return { rows: [{ count: 2 }] };
        }
        if (text.includes('SELECT COUNT(*)::int AS count FROM notifications WHERE recipient_id = $1')) {
          return { rows: [{ count: 5 }] };
        }
        if (text.includes('SELECT id, recipient_id, title, message')) {
          return {
            rows: [
              {
                id: sampleNotificationId,
                recipient_id: sampleUserId,
                title: 'Report Status: in_progress',
                message: 'Your report is being collected.',
                type: 'report_update',
                entity_type: 'waste_report',
                entity_id: sampleReportId,
                is_read: false,
                read_at: null,
                created_at: new Date().toISOString(),
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/notifications?page=1&limit=10`, {
      headers: {
        Authorization: `Bearer ${sampleUserId}`,
        'x-test-role': 'citizen',
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.unread_count, 2);
    assert.equal(body.data.pagination.total, 5);
    assert.equal(body.data.notifications.length, 1);
  });

  test('PATCH /api/v1/notifications/:id/read marks notification as read', async () => {
    setPool({
      end: async () => {},
      async query(text, params) {
        if (text.includes('UPDATE notifications') && text.includes('WHERE id = $1 AND recipient_id = $2')) {
          assert.equal(params[0], sampleNotificationId);
          assert.equal(params[1], sampleUserId);
          return {
            rows: [
              {
                id: sampleNotificationId,
                recipient_id: sampleUserId,
                title: 'Task Assigned',
                message: 'New collection assignment.',
                type: 'assignment_dispatch',
                is_read: true,
                read_at: new Date().toISOString(),
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/notifications/${sampleNotificationId}/read`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${sampleUserId}`,
        'x-test-role': 'citizen',
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.is_read, true);
  });

  test('PATCH /api/v1/notifications/:id/read returns 404 for non-existent or other user notification', async () => {
    setPool({
      end: async () => {},
      async query() {
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/notifications/${sampleNotificationId}/read`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${otherUserId}`,
        'x-test-role': 'citizen',
      },
    });

    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.status, 'error');
  });

  test('PATCH /api/v1/notifications/read-all marks all unread notifications as read', async () => {
    setPool({
      end: async () => {},
      async query(text, params) {
        if (text.includes('UPDATE notifications') && text.includes('WHERE recipient_id = $1 AND is_read = FALSE')) {
          assert.equal(params[0], sampleUserId);
          return { rowCount: 3 };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/notifications/read-all`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${sampleUserId}`,
        'x-test-role': 'citizen',
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.updated_count, 3);
  });
});

describe('Report Status History API', () => {
  test('GET /api/v1/reports/:id/history returns 400 for invalid UUID', async () => {
    const res = await fetch(`${baseUrl}/api/v1/reports/not-a-uuid/history`, {
      headers: {
        Authorization: `Bearer ${sampleUserId}`,
        'x-test-role': 'citizen',
      },
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.status, 'error');
  });

  test('GET /api/v1/reports/:id/history returns 404 when report does not exist or is deleted', async () => {
    setPool({
      end: async () => {},
      async query() {
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/reports/${sampleReportId}/history`, {
      headers: {
        Authorization: `Bearer ${sampleUserId}`,
        'x-test-role': 'citizen',
      },
    });

    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.status, 'error');
  });

  test('GET /api/v1/reports/:id/history returns chronological status history with actor details', async () => {
    setPool({
      end: async () => {},
      async query(text, params) {
        if (text.includes('SELECT id, report_number, deleted_at FROM waste_reports')) {
          return { rows: [{ id: sampleReportId, report_number: 'REP-001', deleted_at: null }] };
        }
        if (text.includes('FROM report_status_history rsh')) {
          return {
            rows: [
              {
                id: '55555555-5555-5555-5555-555555555555',
                report_id: sampleReportId,
                previous_status: 'submitted',
                new_status: 'verified',
                reason: 'Verified by ward supervisor',
                changed_by_name: 'Supervisor Alice',
                changed_by_role: 'supervisor',
                created_at: '2026-10-21T10:00:00Z',
              },
              {
                id: '66666666-6666-6666-6666-666666666666',
                report_id: sampleReportId,
                previous_status: 'verified',
                new_status: 'in_progress',
                reason: 'Driver started collection',
                changed_by_name: 'Driver Bob',
                changed_by_role: 'driver',
                created_at: '2026-10-21T11:00:00Z',
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/reports/${sampleReportId}/history`, {
      headers: {
        Authorization: `Bearer ${sampleUserId}`,
        'x-test-role': 'citizen',
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.length, 2);
    assert.equal(body.data[0].new_status, 'verified');
    assert.equal(body.data[1].new_status, 'in_progress');
  });
});

describe('User Profile Language & Details Update API', () => {
  test('PATCH /api/v1/reports/me updates full name and preferred language', async () => {
    setPool({
      end: async () => {},
      async query(text, params) {
        if (text.includes('UPDATE profiles') && text.includes('WHERE id = $3')) {
          return {
            rows: [
              {
                id: sampleUserId,
                clerk_user_id: 'clerk_test_1',
                email: 'citizen@example.com',
                full_name: 'Jane Civic',
                preferred_language: 'kn',
                role: 'citizen',
                is_active: true,
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/reports/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleUserId}`,
        'x-test-role': 'citizen',
      },
      body: JSON.stringify({
        full_name: 'Jane Civic',
        preferred_language: 'kn',
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.preferred_language, 'kn');
    assert.equal(body.data.full_name, 'Jane Civic');
  });

  test('PATCH /api/v1/reports/me rejects invalid preferred language with 400', async () => {
    const res = await fetch(`${baseUrl}/api/v1/reports/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleUserId}`,
        'x-test-role': 'citizen',
      },
      body: JSON.stringify({
        preferred_language: 'french',
      }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.status, 'error');
  });
});
