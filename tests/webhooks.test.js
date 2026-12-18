import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Webhook } from 'standardwebhooks';
import app from '../src/app.js';
import {setPool} from './transaction-fixture.js';
import { closePool } from '../src/config/database.js';
import { setWebhookVerifier, resetWebhookVerifier } from '../src/controllers/webhooks.js';

let server;
let baseUrl;

const TEST_SECRET = 'whsec_mfYFilter73W9q2XvjPqUf2zJt5vR0Z8';
const UNTRUSTED_SECRET = 'whsec_999Filter73W9q2XvjPqUf2zJt5vR099';

function createSignedHeaders(payloadStr, secret = TEST_SECRET, msgId = `msg_${Date.now()}`, date = new Date()) {
  const wh = new Webhook(secret);
  const signature = wh.sign(msgId, date, payloadStr);
  return {
    'Content-Type': 'application/json',
    'svix-id': msgId,
    'svix-timestamp': Math.floor(date.getTime() / 1000).toString(),
    'svix-signature': signature,
  };
}

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  resetWebhookVerifier();
  await closePool();
  delete process.env.CLERK_WEBHOOK_SECRET;
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

beforeEach(async () => {
  resetWebhookVerifier();
  await closePool();
  process.env.CLERK_WEBHOOK_SECRET = TEST_SECRET;
});

describe('POST /api/v1/webhooks/clerk', () => {
  const sampleClerkId = 'user_2xyzWebhookUser1001';

  test('rejects webhook with 500 when CLERK_WEBHOOK_SECRET is not configured', async () => {
    delete process.env.CLERK_WEBHOOK_SECRET;

    const payload = JSON.stringify({ type: 'user.created', data: { id: sampleClerkId } });
    const headers = createSignedHeaders(payload, TEST_SECRET);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
  });

  test('rejects webhook with 400 when required signature headers are missing', async () => {
    const payload = JSON.stringify({ type: 'user.created', data: { id: sampleClerkId } });

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Missing required webhook signature headers/i);
  });

  test('rejects webhook with 400 when signature is invalid (wrong secret)', async () => {
    const payload = JSON.stringify({ type: 'user.created', data: { id: sampleClerkId } });
    const headers = createSignedHeaders(payload, UNTRUSTED_SECRET); // Signed with wrong secret

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Invalid webhook signature/i);
  });

  test('rejects webhook with 400 when timestamp is too old (expired)', async () => {
    const payload = JSON.stringify({ type: 'user.created', data: { id: sampleClerkId } });
    const oldDate = new Date(Date.now() - 10 * 60 * 1000); // 10 minutes ago (drift > 5 mins)
    const headers = createSignedHeaders(payload, TEST_SECRET, 'msg_old', oldDate);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Invalid webhook signature/i);
  });

  test('successfully processes user.created event and inserts profile with default citizen role', async () => {
    let capturedSql = '';
    let capturedParams = [];

    const mockCreatedProfile = {
      id: '11111111-1111-1111-1111-111111111111',
      clerk_user_id: sampleClerkId,
      email: 'citizen.ravi@example.com',
      full_name: 'Ravi Kumar',
      role: 'citizen',
      ward_id: null,
      is_active: true,
    };

    setPool({
      query: async (sql, params) => {
        capturedSql = sql;
        capturedParams = params;
        return { rows: [mockCreatedProfile] };
      },
      end: async () => {},
    });

    const payload = JSON.stringify({
      type: 'user.created',
      data: {
        id: sampleClerkId,
        email_addresses: [
          { id: 'email_1', email_address: 'citizen.ravi@example.com' },
        ],
        primary_email_address_id: 'email_1',
        first_name: 'Ravi',
        last_name: 'Kumar',
        phone_numbers: [
          { id: 'phone_1', phone_number: '+919876543210' },
        ],
        primary_phone_number_id: 'phone_1',
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.eventType, 'user.created');
    assert.equal(body.data.profile.role, 'citizen');
    assert.equal(body.data.profile.clerk_user_id, sampleClerkId);

    // Verify SQL query assigns default role 'citizen' and does not trust body for role
    assert.ok(capturedSql.includes("INSERT INTO profiles"));
    assert.ok(capturedSql.includes("'citizen'"));
    assert.equal(capturedParams[0], sampleClerkId);
    assert.equal(capturedParams[1], 'citizen.ravi@example.com');
    assert.equal(capturedParams[2], 'Ravi Kumar');
    assert.equal(capturedParams[3], '+919876543210');
  });

  test('prevents unauthorized role escalation when user.created payload attempts to specify a role', async () => {
    let capturedSql = '';

    setPool({
      query: async (sql) => {
        capturedSql = sql;
        return {
          rows: [
            {
              id: '11111111-1111-1111-1111-111111111111',
              clerk_user_id: sampleClerkId,
              role: 'citizen',
              is_active: true,
            },
          ],
        };
      },
      end: async () => {},
    });

    // Malicious attempt: client adds role: admin into public_metadata or body
    const payload = JSON.stringify({
      type: 'user.created',
      data: {
        id: sampleClerkId,
        email_addresses: [{ id: 'e1', email_address: 'attacker@example.com' }],
        first_name: 'Attacker',
        last_name: 'Malicious',
        role: 'admin',
        public_metadata: { role: 'admin' },
        unsafe_metadata: { role: 'admin' },
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.profile.role, 'citizen');
    // Security check: INSERT statement uses hardcoded 'citizen', not payload role
    assert.ok(capturedSql.includes("'citizen'"));
    assert.equal(capturedSql.includes("'admin'"), false);
  });

  test('handles duplicate user.created delivery idempotently without altering role or ward', async () => {
    let capturedSql = '';

    const existingSupervisorProfile = {
      id: '22222222-2222-2222-2222-222222222222',
      clerk_user_id: sampleClerkId,
      email: 'supervisor@example.com',
      full_name: 'Supervisor Anita',
      role: 'supervisor', // Elevated role previously assigned in database
      ward_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      is_active: true,
    };

    setPool({
      query: async (sql) => {
        capturedSql = sql;
        return { rows: [existingSupervisorProfile] };
      },
      end: async () => {},
    });

    const payload = JSON.stringify({
      type: 'user.created',
      data: {
        id: sampleClerkId,
        email_addresses: [{ id: 'e1', email_address: 'supervisor@example.com' }],
        first_name: 'Supervisor',
        last_name: 'Anita',
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.profile.role, 'supervisor');

    // Confirm ON CONFLICT DO UPDATE clause preserves role and ward_id
    assert.ok(capturedSql.includes('ON CONFLICT (clerk_user_id) DO UPDATE'));
    assert.equal(capturedSql.includes('role = EXCLUDED.role'), false);
    assert.equal(capturedSql.includes('ward_id = EXCLUDED.ward_id'), false);
  });

  test('successfully processes user.updated event and updates contact details without altering role or ward', async () => {
    let capturedSql = '';
    let capturedParams = [];

    const updatedProfile = {
      id: '22222222-2222-2222-2222-222222222222',
      clerk_user_id: sampleClerkId,
      email: 'updated.email@example.com',
      full_name: 'Anita S. Sharma',
      role: 'supervisor', // Role must be preserved
      ward_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', // Ward must be preserved
      is_active: true,
    };

    setPool({
      query: async (sql, params) => {
        capturedSql = sql;
        capturedParams = params;
        return { rows: [updatedProfile] };
      },
      end: async () => {},
    });

    const payload = JSON.stringify({
      type: 'user.updated',
      data: {
        id: sampleClerkId,
        email_addresses: [{ id: 'e1', email_address: 'updated.email@example.com' }],
        first_name: 'Anita S.',
        last_name: 'Sharma',
        phone_numbers: [{ id: 'p1', phone_number: '+919999988888' }],
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.eventType, 'user.updated');
    assert.equal(body.data.profile.full_name, 'Anita S. Sharma');
    assert.equal(body.data.profile.role, 'supervisor');

    // Verify UPDATE query updates contact info only and does not alter role or ward
    assert.ok(capturedSql.includes('UPDATE profiles'));
    assert.equal(capturedSql.includes('role ='), false);
    assert.equal(capturedSql.includes('ward_id ='), false);
    assert.equal(capturedParams[0], sampleClerkId);
    assert.equal(capturedParams[1], 'updated.email@example.com');
    assert.equal(capturedParams[2], 'Anita S. Sharma');
    assert.equal(capturedParams[3], '+919999988888');
  });

  test('successfully processes user.deleted event by soft deactivating profile (is_active = false)', async () => {
    let capturedSql = '';
    let capturedParams = [];

    const deactivatedProfile = {
      id: '22222222-2222-2222-2222-222222222222',
      clerk_user_id: sampleClerkId,
      is_active: false,
    };

    setPool({
      query: async (sql, params) => {
        capturedSql = sql;
        capturedParams = params;
        return { rows: [deactivatedProfile] };
      },
      end: async () => {},
    });

    const payload = JSON.stringify({
      type: 'user.deleted',
      data: {
        id: sampleClerkId,
        deleted: true,
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.eventType, 'user.deleted');
    assert.equal(body.data.profile.is_active, false);

    // Verify UPDATE deactivates account rather than executing destructive hard DELETE
    assert.ok(capturedSql.includes('UPDATE profiles'));
    assert.ok(capturedSql.includes('is_active = FALSE'));
    assert.equal(capturedSql.includes('DELETE FROM profiles'), false);
    assert.equal(capturedParams[0], sampleClerkId);
  });

  test('rejects user.created event with 400 when user ID is missing', async () => {
    const payload = JSON.stringify({
      type: 'user.created',
      data: {
        email_addresses: [{ id: 'e1', email_address: 'user@example.com' }],
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Missing user ID/i);
  });

  test('rejects user.created event with 400 when primary email is missing', async () => {
    const payload = JSON.stringify({
      type: 'user.created',
      data: {
        id: sampleClerkId,
        email_addresses: [],
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Missing primary email address/i);
  });

  test('user.created webhook with missing primary_email_address_id falls back to available email', async () => {
    let capturedParams = [];
    setPool({
      query: async (sql, params) => {
        capturedParams = params;
        return {
          rows: [
            {
              id: '11111111-1111-1111-1111-111111111111',
              clerk_user_id: sampleClerkId,
              email: params[1],
              full_name: 'Fallback User',
              role: 'citizen',
              is_active: true,
            },
          ],
        };
      },
      end: async () => {},
    });

    const payload = JSON.stringify({
      type: 'user.created',
      data: {
        id: sampleClerkId,
        email_addresses: [{ id: 'email_1', email_address: 'fallback@example.com' }],
        primary_email_address_id: null,
        first_name: 'Fallback',
        last_name: 'User',
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.profile.email, 'fallback@example.com');
    assert.equal(capturedParams[1], 'fallback@example.com');
  });

  test('user.created webhook with unmatched primary_email_address_id falls back to available email', async () => {
    let capturedParams = [];
    setPool({
      query: async (sql, params) => {
        capturedParams = params;
        return {
          rows: [
            {
              id: '11111111-1111-1111-1111-111111111111',
              clerk_user_id: sampleClerkId,
              email: params[1],
              full_name: 'Unmatched User',
              role: 'citizen',
              is_active: true,
            },
          ],
        };
      },
      end: async () => {},
    });

    const payload = JSON.stringify({
      type: 'user.created',
      data: {
        id: sampleClerkId,
        email_addresses: [{ id: 'email_other', email_address: 'unmatched@example.com' }],
        primary_email_address_id: 'non_existent_id',
        first_name: 'Unmatched',
        last_name: 'User',
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.profile.email, 'unmatched@example.com');
    assert.equal(capturedParams[1], 'unmatched@example.com');
  });

  test('acknowledges unhandled webhook event types with 200 OK to prevent Clerk retry storms', async () => {
    const payload = JSON.stringify({
      type: 'session.created',
      data: { id: 'sess_123', user_id: sampleClerkId },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.match(body.message, /Ignored unhandled webhook event/i);
  });

  test('returns 500 without leaking database details on database failure', async () => {
    setPool({
      query: async () => {
        throw new Error('Connection timeout to postgres://admin:secret@host:5432/db');
      },
      end: async () => {},
    });

    const payload = JSON.stringify({
      type: 'user.created',
      data: {
        id: sampleClerkId,
        email_addresses: [{ id: 'e1', email_address: 'test@example.com' }],
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.equal(body.message, 'Internal Server Error');
    assert.equal(JSON.stringify(body).includes('secret'), false);
  });

  test('supports pluggable webhook verifier for testing custom validations', async () => {
    setWebhookVerifier((rawBody, headers, secret) => {
      assert.equal(secret, TEST_SECRET);
      return {
        type: 'user.created',
        data: {
          id: 'user_injected_123',
          email_addresses: [{ id: 'e1', email_address: 'injected@example.com' }],
        },
      };
    });

    setPool({
      query: async () => {
        return {
          rows: [
            {
              id: '33333333-3333-3333-3333-333333333333',
              clerk_user_id: 'user_injected_123',
              role: 'citizen',
              is_active: true,
            },
          ],
        };
      },
      end: async () => {},
    });

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json','svix-id':'fixture','svix-timestamp':'123' },
      body: JSON.stringify({ custom: 'unverified' }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.profile.clerk_user_id, 'user_injected_123');
  });

  test('user.created webhook for srujanhariwal464@gmail.com does not grant admin by email', async () => {
    let capturedSql = '';
    let capturedParams = [];

    setPool({
      query: async (sql, params) => {
        capturedSql = sql;
        capturedParams = params;
        if (sql.includes('SELECT id FROM profiles')) {
          return { rows: [] };
        }
        return {
          rows: [
            {
              id: '11111111-1111-1111-1111-111111111111',
              clerk_user_id: 'user_clerk_srujan_test',
              email: 'srujanhariwal464@gmail.com',
              full_name: 'Srujan Hariwal',
              role: 'citizen',
              is_active: true,
            },
          ],
        };
      },
      end: async () => {},
    });

    const payload = JSON.stringify({
      type: 'user.created',
      data: {
        id: 'user_clerk_srujan_test',
        email_addresses: [
          {
            id: 'email_srujan',
            email_address: 'srujanhariwal464@gmail.com',
          },
        ],
        primary_email_address_id: 'email_srujan',
        first_name: 'Srujan',
        last_name: 'Hariwal',
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.profile.role, 'citizen');
    assert.ok(capturedSql.includes("'citizen'"));
  });

  test('user.created webhook for sngangur123@gmail.com does not grant admin by email', async () => {
    let capturedSql = '';

    setPool({
      query: async (sql) => {
        capturedSql = sql;
        if (sql.includes('SELECT id FROM profiles')) {
          return { rows: [] };
        }
        return {
          rows: [
            {
              id: '22222222-2222-2222-2222-222222222222',
              clerk_user_id: 'user_clerk_sngangur_test',
              email: 'sngangur123@gmail.com',
              full_name: 'Shrinidhi Gangur',
              role: 'citizen',
              is_active: true,
            },
          ],
        };
      },
      end: async () => {},
    });

    const payload = JSON.stringify({
      type: 'user.created',
      data: {
        id: 'user_clerk_sngangur_test',
        email_addresses: [
          {
            id: 'email_sngangur',
            email_address: 'sngangur123@gmail.com',
          },
        ],
        primary_email_address_id: 'email_sngangur',
        first_name: 'Shrinidhi',
        last_name: 'Gangur',
      },
    });

    const headers = createSignedHeaders(payload);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/clerk`, {
      method: 'POST',
      headers,
      body: payload,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.profile.role, 'citizen');
    assert.ok(capturedSql.includes("'citizen'"));
  });
});
