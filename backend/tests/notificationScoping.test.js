import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { setPool, closePool } from '../src/config/database.js';
import {
  registerClient,invalidateBoards,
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

  test('Report invalidation sends no data to another citizen and includes no report details',async()=>{
    const events=new Map();
    for(const id of [userAId,userBId,adminId])registerClient(id,id===adminId?'admin':'citizen',{write:msg=>events.set(id,msg)});
    setPool({query:async(sql,params)=>{
      assert.deepEqual(params,[reportAId]);
      assert.match(sql,/p.id=r.reporter_id OR p.role='admin'/);
      return {rows:[{id:userAId},{id:adminId}]};
    },end:async()=>{}});
    await invalidateBoards(reportAId);
    assert.equal(events.size,2);
    assert.equal(events.has(userBId),false);
    assert.match(events.get(adminId),/event: refresh/);
    assert.equal(events.get(userAId),'event: refresh\ndata: {}\n\n');
  });
});
