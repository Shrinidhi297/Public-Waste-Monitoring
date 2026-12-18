import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import app from './fixture-app.js';
import { setPool, closePool } from '../src/config/database.js';
import {
  registerClient,
  unregisterClient,
  isUserOnline,
  clearAllConnections,
  dispatchRoleNotification,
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

const citizenUserId = '11111111-1111-1111-1111-111111111111';
const adminUserId = '22222222-2222-2222-2222-222222222222';
const collectorUserId = '33333333-3333-3333-3333-333333333333';
const sampleReportId = '44444444-4444-4444-4444-444444444444';
const sampleWardId = '55555555-5555-5555-5555-555555555555';
const sampleCategoryId = '66666666-6666-6666-6666-666666666666';

describe('Role-Based Notification System & Workflows', () => {
  test('User presence tracking: tracks online status accurately via SSE registration', () => {
    assert.equal(isUserOnline(citizenUserId), false, 'Initially user should be offline');

    const mockRes = {
      write: (data) => data,
    };

    registerClient(citizenUserId, 'citizen', mockRes);
    assert.equal(isUserOnline(citizenUserId), true, 'User should be online when registered');

    unregisterClient(citizenUserId, mockRes);
    assert.equal(isUserOnline(citizenUserId), false, 'User should be offline after disconnect');
  });

  test('Strict Rule: User LOGGED IN receives completion notification in real time', async () => {
    let receivedPayload = null;
    const mockRes = {
      write: (data) => {
        receivedPayload = data;
      },
    };

    // User is actively connected
    registerClient(citizenUserId, 'citizen', mockRes);
    assert.equal(isUserOnline(citizenUserId), true);

    const mockDbQuery = async (text, params) => {
      if (text.includes('INSERT INTO notifications')) {
        return {
          rows: [
            {
              id: '77777777-7777-7777-7777-777777777777',
              recipient_id: citizenUserId,
              recipient_role: 'citizen',
              report_id: sampleReportId,
              title: 'Dustbin Cleaned',
              message: 'Your reported dustbin at Market Square has been cleaned.',
              type: 'TASK_COMPLETED',
              is_read: false,
              created_at: new Date().toISOString(),
            },
          ],
        };
      }
      return { rows: [] };
    };

    const result = await dispatchRoleNotification({
      recipientId: citizenUserId,
      recipientRole: 'citizen',
      reportId: sampleReportId,
      title: 'Dustbin Cleaned',
      message: 'Your reported dustbin at Market Square has been cleaned.',
      type: 'TASK_COMPLETED',
      isUserCompletion: true,
      client: { query: mockDbQuery },
    });

    assert.equal(result.deliveredRealtime, true, 'Realtime notification should be delivered when user is online');
    assert.ok(receivedPayload, 'Payload should have been written to mock SSE stream');
    assert.ok(receivedPayload.includes('TASK_COMPLETED'));
    assert.ok(receivedPayload.includes('Your reported dustbin at Market Square has been cleaned.'));
  });

  test('Strict Rule: User LOGGED OUT receives NOTHING in real time, but stored in DB as unread (Option B)', async () => {
    let capturedWrite = false;
    const mockRes = {
      write: () => {
        capturedWrite = true;
      },
    };

    // User is NOT registered / offline
    assert.equal(isUserOnline(citizenUserId), false);

    let storedNotification = null;
    const mockDbQuery = async (text, params) => {
      if (text.includes('INSERT INTO notifications')) {
        storedNotification = {
          id: '88888888-8888-8888-8888-888888888888',
          recipient_id: citizenUserId,
          recipient_role: 'citizen',
          report_id: sampleReportId,
          title: 'Dustbin Cleaned',
          message: 'Your reported dustbin at East Promenade has been cleaned.',
          type: 'TASK_COMPLETED',
          is_read: false,
          created_at: new Date().toISOString(),
        };
        return { rows: [storedNotification] };
      }
      return { rows: [] };
    };

    const result = await dispatchRoleNotification({
      recipientId: citizenUserId,
      recipientRole: 'citizen',
      reportId: sampleReportId,
      title: 'Dustbin Cleaned',
      message: 'Your reported dustbin at East Promenade has been cleaned.',
      type: 'TASK_COMPLETED',
      isUserCompletion: true,
      client: { query: mockDbQuery },
    });

    assert.equal(result.deliveredRealtime, false, 'No real-time delivery should occur when user is logged out');
    assert.equal(capturedWrite, false, 'No data should be sent over network');
    assert.ok(result.stored, 'Notification must still be stored in database');
    assert.equal(result.stored.is_read, false, 'Notification must be unread for next login');
  });

  test('Only authorized operators can list dispatch options',async()=>{
    const response=await fetch(baseUrl+'/api/v1/assignments/options',{headers:{Authorization:'Bearer '+citizenUserId,'x-test-role':'citizen'}});
    assert.equal(response.status,403);
  });

  test('Security: Citizen role cannot update report status (403 Forbidden)', async () => {
    setPool({
      end: async () => {},
      async query(text, params) {
        if (text.includes('SELECT') && text.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [{ id: citizenUserId, role: 'citizen', is_active: true }] };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/reports/${sampleReportId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${citizenUserId}`,
        'x-test-role': 'citizen',
      },
      body: JSON.stringify({
        status: 'completed',
      }),
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.ok(body.message.includes('admin'));
  });

  test('GET /api/v1/notifications/stream rejects unauthenticated connection with 401', async () => {
    const res = await fetch(`${baseUrl}/api/v1/notifications/stream`);
    assert.equal(res.status, 401);
  });
});
