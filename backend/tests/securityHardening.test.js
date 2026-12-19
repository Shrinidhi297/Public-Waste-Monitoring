import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import app, { sanitizeLogMessage } from '../src/app.js';
import { createRateLimiter, resetRateLimits } from '../src/middlewares/rateLimiter.js';
import { getAdminEmails as getReportsAdminEmails } from '../src/controllers/reports.js';
import { getAdminEmails as getWebhooksAdminEmails } from '../src/controllers/webhooks.js';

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

beforeEach(() => {
  resetRateLimits();
});

describe('Security Hardening & Rate Limiting', () => {
  test('sanitizeLogMessage masks PostgreSQL connection strings with passwords', () => {
    const raw = 'Failed to connect to postgresql://admin_user:P@ssw0rd123!@db.supabase.co:5432/postgres';
    const sanitized = sanitizeLogMessage(raw);
    assert.ok(!sanitized.includes('P@ssw0rd123!'), 'Password must be redacted');
    assert.ok(!sanitized.includes('admin_user'), 'User must be redacted');
    assert.ok(sanitized.includes('postgres://[REDACTED]:[REDACTED]@'), 'Must show redacted placeholder');
  });

  test('sanitizeLogMessage masks Svix and Clerk secrets', () => {
    const raw = 'Invalid signature with secret whsec_abcdef1234567890 and key sk_live_999secret888';
    const sanitized = sanitizeLogMessage(raw);
    assert.ok(!sanitized.includes('abcdef1234567890'), 'Webhook secret must be redacted');
    assert.ok(!sanitized.includes('999secret888'), 'Clerk key must be redacted');
    assert.ok(sanitized.includes('whsec_[REDACTED]'));
    assert.ok(sanitized.includes('sk_live_[REDACTED]'));
  });

  test('dynamic ADMIN_EMAILS respects process.env.ADMIN_EMAILS', () => {
    const original = process.env.ADMIN_EMAILS;
    try {
      process.env.ADMIN_EMAILS = 'custom_admin@example.com, another_admin@example.com';
      const reportAdmins = getReportsAdminEmails();
      const webhookAdmins = getWebhooksAdminEmails();

      assert.deepEqual(reportAdmins, ['custom_admin@example.com', 'another_admin@example.com']);
      assert.deepEqual(webhookAdmins, ['custom_admin@example.com', 'another_admin@example.com']);
    } finally {
      if (original !== undefined) {
        process.env.ADMIN_EMAILS = original;
      } else {
        delete process.env.ADMIN_EMAILS;
      }
    }
  });

  test('rate limiter enforces maximum requests and returns 429 when threshold exceeded', async () => {
    const limiter = createRateLimiter({
      windowMs: 10000,
      max: 3,
      keyPrefix: 'test_limit',
      enforceInTest: true,
      message: 'Rate limit test exceeded.',
    });

    const mockReq = { ip: '192.168.1.100', socket: {} };
    let lastStatusCode = null;
    let lastBody = null;
    let headers = {};

    const mockRes = {
      setHeader(name, val) {
        headers[name] = val;
      },
      status(code) {
        lastStatusCode = code;
        return this;
      },
      json(data) {
        lastBody = data;
        return this;
      },
    };

    let nextCalledCount = 0;
    const next = () => { nextCalledCount++; };

    // Request 1: allowed
    limiter(mockReq, mockRes, next);
    assert.equal(nextCalledCount, 1);
    assert.equal(headers['RateLimit-Remaining'], 2);

    // Request 2: allowed
    limiter(mockReq, mockRes, next);
    assert.equal(nextCalledCount, 2);
    assert.equal(headers['RateLimit-Remaining'], 1);

    // Request 3: allowed (reaches max)
    limiter(mockReq, mockRes, next);
    assert.equal(nextCalledCount, 3);
    assert.equal(headers['RateLimit-Remaining'], 0);

    // Request 4: blocked (exceeds max)
    limiter(mockReq, mockRes, next);
    assert.equal(nextCalledCount, 3, 'next() should not be called when limit is exceeded');
    assert.equal(lastStatusCode, 429);
    assert.equal(lastBody.status, 'error');
    assert.equal(lastBody.message, 'Rate limit test exceeded.');
    assert.ok(headers['Retry-After'] > 0);
  });

  test('RATE_LIMIT_DISABLED=true bypasses rate limiting', async () => {
    const original = process.env.RATE_LIMIT_DISABLED;
    try {
      process.env.RATE_LIMIT_DISABLED = 'true';
      const limiter = createRateLimiter({
        windowMs: 10000,
        max: 1,
        keyPrefix: 'test_bypass',
        enforceInTest: true,
      });

      let nextCalled = 0;
      const next = () => { nextCalled++; };

      limiter({ ip: '10.0.0.1' }, {}, next);
      limiter({ ip: '10.0.0.1' }, {}, next);

      assert.equal(nextCalled, 2, 'All requests should pass through when rate limit is disabled');
    } finally {
      if (original !== undefined) {
        process.env.RATE_LIMIT_DISABLED = original;
      } else {
        delete process.env.RATE_LIMIT_DISABLED;
      }
    }
  });

  test('Cache-Control headers: sensitive API routes enforce no-store, private', async () => {
    const res = await fetch(`${baseUrl}/api/v1/reports`);
    const cacheControl = res.headers.get('cache-control');
    assert.ok(cacheControl?.includes('no-store'), 'Authenticated/data routes must specify no-store');
    assert.ok(cacheControl?.includes('private'), 'Authenticated/data routes must specify private');
  });

  test('Cache-Control headers: public reference GET routes allow public caching', async () => {
    const res = await fetch(`${baseUrl}/api/v1/wards`);
    const cacheControl = res.headers.get('cache-control');
    assert.ok(cacheControl?.includes('public'), 'Public reference routes should allow public caching');
  });
});
