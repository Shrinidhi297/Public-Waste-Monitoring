import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';

let server;
let baseUrl;

before(async () => {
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

describe('CORS Configuration', () => {
  test('permits requests with no Origin header (server-to-server, curl, mobile)', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
  });

  test('permits allowed frontend origin and responds with Access-Control-Allow-Origin', async () => {
    const res = await fetch(`${baseUrl}/health`, {
      headers: {
        Origin: 'http://localhost:3000',
      },
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:3000');
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
  });

  test('handles OPTIONS preflight request successfully with allowed methods and headers', async () => {
    const res = await fetch(`${baseUrl}/health`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'PATCH',
        'Access-Control-Request-Headers': 'Content-Type, Authorization',
      },
    });

    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:3000');
    assert.match(res.headers.get('access-control-allow-methods') || '', /PATCH/);
    assert.match(res.headers.get('access-control-allow-headers') || '', /Authorization/i);
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
  });

  test('rejects unauthorized origin with HTTP 403 Forbidden', async () => {
    const res = await fetch(`${baseUrl}/health`, {
      headers: {
        Origin: 'https://malicious-site.example.com',
      },
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Not allowed by CORS/i);
  });
});
