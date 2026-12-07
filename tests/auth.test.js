import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import {
  extractAuth,
  requireAuth,
  requireRole,
  setTokenVerifier,
  resetTokenVerifier,
} from '../src/middlewares/auth.js';
import { setPool, closePool } from '../src/config/database.js';

let server;
let baseUrl;

// Generate test RSA keypairs
const { publicKey: validPublicKey, privateKey: validPrivateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const { privateKey: untrustedPrivateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const TEST_ISSUER = 'https://clerk.waste-monitoring.test';

function createToken(payload, privateKey = validPrivateKey, header = { alg: 'RS256', typ: 'JWT' }) {
  const encHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
  const encPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(`${encHeader}.${encPayload}`);
  const signature = sign.sign(privateKey, 'base64url');
  return `${encHeader}.${encPayload}.${signature}`;
}

const sampleDbUserId = '11111111-2222-3333-4444-555555555555';
const sampleClerkId = 'user_2xyzTestClerk123';

before(async () => {
  const testApp = express();
  testApp.use(express.json());
  testApp.use(extractAuth);

  // Public test route
  testApp.get('/public', (req, res) => {
    res.status(200).json({ status: 'ok', user: req.user || null });
  });

  // Protected test route requiring authentication
  testApp.get('/protected', requireAuth, (req, res) => {
    res.status(200).json({ status: 'ok', user: req.user });
  });

  // Protected test route requiring supervisor role
  testApp.get('/supervisor-only', requireRole('supervisor', 'admin'), (req, res) => {
    res.status(200).json({ status: 'ok', user: req.user });
  });

  // Error handling middleware
  testApp.use((err, req, res, next) => {
    const statusCode = err.statusCode || err.status || 500;
    res.status(statusCode).json({
      status: 'error',
      message: err.message || 'An error occurred',
    });
  });

  server = testApp.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  resetTokenVerifier();
  await closePool();
  delete process.env.CLERK_JWT_KEY;
  delete process.env.CLERK_ISSUER;
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

beforeEach(async () => {
  resetTokenVerifier();
  await closePool();
  process.env.CLERK_JWT_KEY = validPublicKey;
  process.env.CLERK_ISSUER = TEST_ISSUER;
});

describe('Clerk Authentication Middleware', () => {
  const activeProfile = {
    id: sampleDbUserId,
    clerk_user_id: sampleClerkId,
    email: 'supervisor@waste-system.local',
    full_name: 'Priya Sharma',
    role: 'supervisor',
    ward_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    is_active: true,
  };

  test('public route passes through when no credentials are provided', async () => {
    const res = await fetch(`${baseUrl}/public`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.user, null);
  });

  test('successfully authenticates valid Clerk JWT and maps to active database profile', async () => {
    setPool({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          assert.equal(params[0], sampleClerkId);
          return { rows: [activeProfile] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const now = Math.floor(Date.now() / 1000);
    const token = createToken({
      sub: sampleClerkId,
      iss: TEST_ISSUER,
      exp: now + 300,
      iat: now,
    });

    const res = await fetch(`${baseUrl}/protected`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.user.id, sampleDbUserId);
    assert.equal(body.user.clerk_user_id, sampleClerkId);
    assert.equal(body.user.role, 'supervisor');
    assert.equal(body.user.email, 'supervisor@waste-system.local');
    assert.equal(body.user.is_active, true);
  });

  test('rejects request with 401 when Authorization header is missing on protected endpoint', async () => {
    const res = await fetch(`${baseUrl}/protected`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Authentication required/i);
  });

  test('rejects request with 401 when Authorization header is malformed (not Bearer)', async () => {
    const res = await fetch(`${baseUrl}/protected`, {
      headers: { Authorization: 'Basic some-credentials' },
    });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Malformed Authorization header/i);
  });

  test('rejects request with 401 when Bearer token is empty', async () => {
    const res = await fetch(`${baseUrl}/protected`, {
      headers: { Authorization: 'Bearer   ' },
    });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Empty Bearer token/i);
  });

  test('rejects request with 401 when JWT form is invalid (not 3 dot-separated parts)', async () => {
    const res = await fetch(`${baseUrl}/protected`, {
      headers: { Authorization: 'Bearer invalid-token-string' },
    });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Invalid JWT form/i);
  });

  test('rejects request with 401 when token has an invalid signature', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = createToken(
      {
        sub: sampleClerkId,
        iss: TEST_ISSUER,
        exp: now + 300,
        iat: now,
      },
      untrustedPrivateKey // Signed by key not matching CLERK_JWT_KEY
    );

    const res = await fetch(`${baseUrl}/protected`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /signature is invalid/i);
  });

  test('rejects request with 401 when token is expired', async () => {
    const past = Math.floor(Date.now() / 1000) - 300;
    const token = createToken({
      sub: sampleClerkId,
      iss: TEST_ISSUER,
      exp: past,
      iat: past - 300,
    });

    const res = await fetch(`${baseUrl}/protected`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /JWT is expired/i);
  });

  test('rejects request with 401 when issuer claim does not match expected issuer', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = createToken({
      sub: sampleClerkId,
      iss: 'https://evil.clerk.attacker.com',
      exp: now + 300,
      iat: now,
    });

    const res = await fetch(`${baseUrl}/protected`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Invalid JWT issuer claim/i);
  });

  test('rejects request with 401 when verified Clerk identity is not mapped to any database profile', async () => {
    setPool({
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [] }; // No matching profile in database
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const now = Math.floor(Date.now() / 1000);
    const token = createToken({
      sub: 'user_unmapped_clerk_user_id',
      iss: TEST_ISSUER,
      exp: now + 300,
      iat: now,
    });

    const res = await fetch(`${baseUrl}/protected`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /User profile not found for authenticated Clerk identity/i);
  });

  test('rejects request with 403 Forbidden when mapped database profile is inactive', async () => {
    const inactiveProfile = {
      ...activeProfile,
      is_active: false,
    };

    setPool({
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [inactiveProfile] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const now = Math.floor(Date.now() / 1000);
    const token = createToken({
      sub: sampleClerkId,
      iss: TEST_ISSUER,
      exp: now + 300,
      iat: now,
    });

    const res = await fetch(`${baseUrl}/protected`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /User profile is inactive/i);
  });

  test('enforces role authorization correctly with requireRole', async () => {
    // 1. Citizen role rejected with 403 on supervisor-only endpoint
    const citizenProfile = { ...activeProfile, role: 'citizen' };
    setPool({
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [citizenProfile] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const now = Math.floor(Date.now() / 1000);
    const token = createToken({
      sub: sampleClerkId,
      iss: TEST_ISSUER,
      exp: now + 300,
      iat: now,
    });

    let res = await fetch(`${baseUrl}/supervisor-only`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 403);
    let body = await res.json();
    assert.match(body.message, /Forbidden. Requires one of roles: supervisor, admin/i);

    // 2. Supervisor role allowed
    setPool({
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [activeProfile] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    res = await fetch(`${baseUrl}/supervisor-only`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);
    body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.user.role, 'supervisor');
  });

  test('strictly rejects mock Bearer UUIDs in production (NODE_ENV=production)', async () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    try {
      const res = await fetch(`${baseUrl}/protected`, {
        headers: {
          Authorization: `Bearer ${sampleDbUserId}`,
          'x-test-role': 'supervisor',
        },
      });

      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Mock authentication is strictly disabled in production/i);
    } finally {
      process.env.NODE_ENV = originalEnv;
    }
  });

  test('supports pluggable token verifier for testing custom verifications', async () => {
    setTokenVerifier(async (token, options) => {
      assert.equal(token, 'custom.injected.token');
      return { sub: sampleClerkId, iss: TEST_ISSUER };
    });

    setPool({
      query: async (sql) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [activeProfile] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/protected`, {
      headers: { Authorization: 'Bearer custom.injected.token' },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.user.id, sampleDbUserId);
  });
});
