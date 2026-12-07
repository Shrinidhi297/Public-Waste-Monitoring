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

describe('GET /api/v1/wards', () => {
  test('returns 200 and list of wards with correct JSON shape', async () => {
    const mockWards = [
      {
        id: '11111111-1111-1111-1111-111111111111',
        ward_number: 101,
        name: 'Ward 101 - Central Market',
        zone_name: 'Central Zone',
        description: 'Commercial market area',
        supervisor_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        created_at: '2026-10-20T00:00:00.000Z',
        updated_at: '2026-10-20T00:00:00.000Z',
      },
      {
        id: '22222222-2222-2222-2222-222222222222',
        ward_number: 102,
        name: 'Ward 102 - Tech Corridor',
        zone_name: 'North Zone',
        description: 'Tech park area',
        supervisor_id: null,
        created_at: '2026-10-20T00:00:00.000Z',
        updated_at: '2026-10-20T00:00:00.000Z',
      },
    ];

    setPool({
      query: async (sql) => {
        assert.match(sql, /FROM wards/i);
        return { rows: mockWards, rowCount: mockWards.length };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/wards`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/json/);

    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.ok(Array.isArray(body.data));
    assert.equal(body.data.length, 2);
    assert.deepEqual(body.data[0], mockWards[0]);
    assert.deepEqual(body.data[1], mockWards[1]);
  });

  test('returns 200 and empty array when no wards exist', async () => {
    setPool({
      query: async () => ({ rows: [], rowCount: 0 }),
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/wards`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.deepEqual(body.data, []);
  });

  test('returns 500 when database query fails without exposing error details', async () => {
    setPool({
      query: async () => {
        throw new Error('connection timeout: secret_postgres_url');
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/wards`);
    assert.equal(res.status, 500);

    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.ok(typeof body.timestamp === 'string');
    assert.equal(JSON.stringify(body).includes('secret_postgres_url'), false);
  });
});

describe('GET /api/v1/wards/:id', () => {
  const validId = '11111111-1111-1111-1111-111111111111';

  test('returns 200 and single ward object when found', async () => {
    const mockWard = {
      id: validId,
      ward_number: 101,
      name: 'Ward 101 - Central Market',
      zone_name: 'Central Zone',
      description: 'Commercial market area',
      supervisor_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      created_at: '2026-10-20T00:00:00.000Z',
      updated_at: '2026-10-20T00:00:00.000Z',
    };

    setPool({
      query: async (sql, params) => {
        assert.match(sql, /WHERE id = \$1/i);
        assert.deepEqual(params, [validId]);
        return { rows: [mockWard], rowCount: 1 };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/wards/${validId}`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/json/);

    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.deepEqual(body.data, mockWard);
  });

  test('returns 400 when ward ID is not a valid UUID format', async () => {
    let queryCalled = false;
    setPool({
      query: async () => {
        queryCalled = true;
        return { rows: [] };
      },
      end: async () => {},
    });

    const invalidIds = ['not-a-uuid', '123', '11111111-1111-1111-1111', 'xyz-123-abc'];

    for (const id of invalidIds) {
      const res = await fetch(`${baseUrl}/api/v1/wards/${id}`);
      assert.equal(res.status, 400);

      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /invalid ward id format/i);
    }

    assert.equal(queryCalled, false, 'Database must not be queried for invalid UUID format');
  });

  test('returns 404 when requested ward does not exist', async () => {
    setPool({
      query: async () => ({ rows: [], rowCount: 0 }),
      end: async () => {},
    });

    const nonExistentId = '99999999-9999-9999-9999-999999999999';
    const res = await fetch(`${baseUrl}/api/v1/wards/${nonExistentId}`);
    assert.equal(res.status, 404);

    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Ward not found');
  });

  test('returns 500 when database query rejects during lookup', async () => {
    setPool({
      query: async () => {
        throw new Error('database connection lost');
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/wards/${validId}`);
    assert.equal(res.status, 500);

    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
  });
});