import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import app, { errorHandler, mountReadiness } from '../src/app.js';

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

describe('Centralized error handling', () => {
  test('returns generic error response for malformed JSON request bodies without leaking stack traces', async () => {
    const response = await fetch(`${baseUrl}/health`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: '{"invalid-json: malformed',
    });

    assert.equal(response.status, 400);
    assert.match(response.headers.get('content-type') || '', /application\/json/);

    const data = await response.json();
    assert.equal(data.status, 'error');
    assert.ok(typeof data.message === 'string');
    assert.ok(typeof data.timestamp === 'string');

    // Verify sensitive internals are not exposed
    const rawBody = JSON.stringify(data);
    assert.equal(rawBody.includes('SyntaxError:'), false);
    assert.equal(rawBody.includes('node_modules'), false);
    assert.equal(rawBody.includes('at Layer.'), false);
  });

  test('returns generic 403 error for disallowed CORS origins without leaking headers or internal details', async () => {
    const response = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      headers: {
        Origin: 'https://malicious-site.example.com',
      },
    });

    assert.equal(response.status, 403);
    assert.match(response.headers.get('content-type') || '', /application\/json/);

    const data = await response.json();
    assert.equal(data.status, 'error');
    assert.equal(data.message, 'Not allowed by CORS');
    assert.ok(typeof data.timestamp === 'string');

    const rawBody = JSON.stringify(data);
    assert.equal(rawBody.includes('stack'), false);
    assert.equal(rawBody.includes('node_modules'), false);
  });

  test('redacts internal error details and stack traces from HTTP 500 responses', () => {
    let capturedStatus = null;
    let capturedJson = null;

    const mockRes = {
      headersSent: false,
      status(code) {
        capturedStatus = code;
        return this;
      },
      json(payload) {
        capturedJson = payload;
        return this;
      },
    };

    const sensitiveError = new Error('Connection failed: postgres://postgres:super_secret_pw@db.example.com/db');
    sensitiveError.stack = 'Error: Connection failed at Object.query (/app/src/config/database.js:10:15)';

    errorHandler(sensitiveError, {}, mockRes, () => {});

    assert.equal(capturedStatus, 500);
    assert.equal(capturedJson.status, 'error');
    assert.equal(capturedJson.message, 'Internal Server Error');
    assert.ok(typeof capturedJson.timestamp === 'string');

    const serialized = JSON.stringify(capturedJson);
    assert.equal(serialized.includes('super_secret_pw'), false);
    assert.equal(serialized.includes('postgres://'), false);
    assert.equal(serialized.includes('/app/src/config/database.js'), false);
    assert.equal(serialized.includes('stack'), false);
  });

  test('returns HTTP 500 with redacted message when a route throws an unhandled error', async () => {
    mountReadiness(async () => {
      throw new Error('Database fatal: secret_token_xyz in query SELECT * FROM secret');
    });

    const response = await fetch(`${baseUrl}/ready`);
    assert.equal(response.status, 500);
    const data = await response.json();
    assert.equal(data.status, 'error');
    assert.equal(data.message, 'Internal Server Error');

    const raw = JSON.stringify(data);
    assert.equal(raw.includes('secret_token_xyz'), false);
    assert.equal(raw.includes('SELECT * FROM'), false);

    // Reset readiness check
    mountReadiness(null);
  });
});

describe('404 Not Found handling', () => {
  test('returns 404 Not Found JSON for unmatched GET route', async () => {
    const response = await fetch(`${baseUrl}/non-existent-route`);
    assert.equal(response.status, 404);
    assert.match(response.headers.get('content-type') || '', /application\/json/);

    const data = await response.json();
    assert.deepEqual(data, {
      status: 'error',
      message: 'Not Found',
    });
  });

  test('returns 404 Not Found JSON for unmatched POST route', async () => {
    const response = await fetch(`${baseUrl}/api/v1/unknown`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ test: true }),
    });
    assert.equal(response.status, 404);
    assert.match(response.headers.get('content-type') || '', /application\/json/);

    const data = await response.json();
    assert.deepEqual(data, {
      status: 'error',
      message: 'Not Found',
    });
  });

  test('serves frontend SPA HTML on root and client routes when built dist exists', async () => {
    const response = await fetch(`${baseUrl}/admin`, {
      headers: { Accept: 'text/html' },
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') || '', /text\/html/);
  });
});