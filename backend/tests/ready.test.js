import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import app, { mountReadiness } from '../src/app.js';

let server;
let baseUrl;

// Mount readiness with a controllable mock
let mockDbReady = true;
const mockCheckConnection = async () => mockDbReady;

before(async () => {
  mountReadiness(mockCheckConnection);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe('GET /ready', () => {
  test('returns 200 and status ready when database is connected', async () => {
    mockDbReady = true;

    const response = await fetch(`${baseUrl}/ready`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') || '', /application\/json/);

    const body = await response.json();
    assert.equal(body.status, 'ready');
    assert.equal(body.checks.database, 'connected');
    assert.ok(typeof body.timestamp === 'string');
  });

  test('returns 503 and status unavailable when database is disconnected', async () => {
    mockDbReady = false;

    const response = await fetch(`${baseUrl}/ready`);
    assert.equal(response.status, 503);

    const body = await response.json();
    assert.equal(body.status, 'unavailable');
    assert.equal(body.checks.database, 'disconnected');
  });
});
