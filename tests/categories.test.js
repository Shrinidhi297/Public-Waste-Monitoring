import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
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

describe('GET /api/v1/categories', () => {
  test('returns 200 and list of active waste categories with correct JSON shape', async () => {
    const mockCategories = [
      {
        id: '11111111-aaaa-1111-aaaa-111111111111',
        code: 'DRY',
        name: 'Dry / Recyclable',
        description: 'Paper, plastics, glass',
        color_code: '#3b82f6',
        is_active: true,
        created_at: '2026-10-20T00:00:00.000Z',
      },
      {
        id: '22222222-bbbb-2222-bbbb-222222222222',
        code: 'ORGANIC',
        name: 'Organic / Wet Waste',
        description: 'Biodegradable food scraps',
        color_code: '#22c55e',
        is_active: true,
        created_at: '2026-10-20T00:00:00.000Z',
      },
    ];

    let queryExecuted = '';
    setPool({
      query: async (sql) => {
        queryExecuted = sql;
        return { rows: mockCategories, rowCount: mockCategories.length };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/categories`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/json/);

    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.ok(Array.isArray(body.data));
    assert.equal(body.data.length, 2);
    assert.deepEqual(body.data, mockCategories);

    // Verify SQL filters only active categories
    assert.match(queryExecuted, /is_active\s*=\s*TRUE/i);
  });

  test('returns 200 and empty array when no active categories exist', async () => {
    setPool({
      query: async () => ({ rows: [], rowCount: 0 }),
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/categories`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.deepEqual(body.data, []);
  });

  test('returns 500 when database query rejects without leaking internal details', async () => {
    setPool({
      query: async () => {
        throw new Error('pg pool connection error: super_secret_credential');
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/categories`);
    assert.equal(res.status, 500);

    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.ok(typeof body.timestamp === 'string');
    assert.equal(JSON.stringify(body).includes('super_secret_credential'), false);
  });
});