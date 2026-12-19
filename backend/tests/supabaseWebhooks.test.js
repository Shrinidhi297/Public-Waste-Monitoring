import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest, setWebhookVerifier, resetWebhookVerifier } from '../../database/supabase/functions/clerk-webhook/index.ts';
import { setDbClient, resetDbClient } from '../../database/supabase/functions/_shared/db.ts';

const testEnv = {
  NODE_ENV: 'test',
  FRONTEND_ORIGINS: 'https://waste-monitoring.vercel.app,http://localhost:5173',
  CLERK_WEBHOOK_SECRET: 'whsec_sample_secret',
};

describe('Supabase Edge Function: clerk-webhook', () => {
  beforeEach(() => {
    resetWebhookVerifier();
    resetDbClient();
  });

  afterEach(() => {
    resetWebhookVerifier();
    resetDbClient();
  });

  test('valid user.created webhook with primary email inserts profile with citizen role', async () => {
    setWebhookVerifier((rawBody, headers, secret) => {
      return {
        type: 'user.created',
        data: {
          id: 'user_clerk_12345',
          email_addresses: [{ id: 'email_1', email_address: 'citizen@example.com' }],
          primary_email_address_id: 'email_1',
          first_name: 'Jane',
          last_name: 'Doe',
          phone_numbers: [{ id: 'phone_1', phone_number: '+919876543210' }],
          primary_phone_number_id: 'phone_1',
        },
      };
    });

    let insertedProfile = null;
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('INSERT INTO profiles')) {
          insertedProfile = {
            id: '12345678-1234-1234-1234-123456789abc',
            clerk_user_id: params[0],
            email: params[1],
            full_name: params[2],
            phone_number: params[3],
            role: 'citizen',
            is_active: true,
          };
          return { rows: [insertedProfile] };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/clerk-webhook', {
      method: 'POST',
      headers: {
        'svix-id': 'msg_123',
        'svix-timestamp': '123456789',
        'svix-signature': 'v1,test_signature',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'user.created' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.event, 'user.created');
    assert.equal(body.data.clerk_user_id, 'user_clerk_12345');
    assert.equal(body.data.email, 'citizen@example.com');
    assert.equal(body.data.role, 'citizen');
    assert.equal(insertedProfile.full_name, 'Jane Doe');
  });

  test('user.created webhook with empty email_addresses array returns 400 validation error', async () => {
    setWebhookVerifier(() => {
      return {
        type: 'user.created',
        data: {
          id: 'user_clerk_no_email',
          email_addresses: [],
          first_name: 'NoEmail',
          last_name: 'User',
        },
      };
    });

    const req = new Request('https://edge.example.com/clerk-webhook', {
      method: 'POST',
      headers: {
        'svix-id': 'msg_123',
        'svix-timestamp': '123456789',
        'svix-signature': 'v1,test_signature',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'user.created' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Missing primary email address/i);
  });

  test('user.created webhook with missing primary_email_address_id falls back to available email', async () => {
    setWebhookVerifier(() => {
      return {
        type: 'user.created',
        data: {
          id: 'user_clerk_missing_id',
          email_addresses: [{ id: 'e1', email_address: 'fallback@example.com' }],
          primary_email_address_id: null,
          first_name: 'Fallback',
          last_name: 'User',
        },
      };
    });

    let capturedEmail = null;
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('INSERT INTO profiles')) {
          capturedEmail = params[1];
          return {
            rows: [{
              id: '12345678-1234-1234-1234-123456789abc',
              clerk_user_id: params[0],
              email: params[1],
              full_name: params[2],
              role: 'citizen',
              is_active: true,
            }],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/clerk-webhook', {
      method: 'POST',
      headers: {
        'svix-id': 'msg_123',
        'svix-timestamp': '123456789',
        'svix-signature': 'v1,test_signature',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'user.created' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(capturedEmail, 'fallback@example.com');
  });

  test('user.created webhook with unmatched primary_email_address_id falls back to available email', async () => {
    setWebhookVerifier(() => {
      return {
        type: 'user.created',
        data: {
          id: 'user_clerk_unmatched_id',
          email_addresses: [{ id: 'e_actual', email_address: 'unmatched.fallback@example.com' }],
          primary_email_address_id: 'e_nonexistent_id',
          first_name: 'Unmatched',
          last_name: 'User',
        },
      };
    });

    let capturedEmail = null;
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('INSERT INTO profiles')) {
          capturedEmail = params[1];
          return {
            rows: [{
              id: '12345678-1234-1234-1234-123456789abc',
              clerk_user_id: params[0],
              email: params[1],
              full_name: params[2],
              role: 'citizen',
              is_active: true,
            }],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/clerk-webhook', {
      method: 'POST',
      headers: {
        'svix-id': 'msg_123',
        'svix-timestamp': '123456789',
        'svix-signature': 'v1,test_signature',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'user.created' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(capturedEmail, 'unmatched.fallback@example.com');
  });

  test('rejects webhook with invalid signature', async () => {
    setWebhookVerifier(() => {
      const err = new Error('Invalid webhook signature: Signature verification failed');
      err.statusCode = 400;
      throw err;
    });

    const req = new Request('https://edge.example.com/clerk-webhook', {
      method: 'POST',
      headers: {
        'svix-id': 'msg_123',
        'svix-timestamp': '123456789',
        'svix-signature': 'v1,bad_signature',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'user.created' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.match(body.message, /Invalid webhook signature/i);
  });

  test('duplicate delivery is handled idempotently without mutating role or failing', async () => {
    setWebhookVerifier(() => {
      return {
        type: 'user.created',
        data: {
          id: 'user_clerk_duplicate',
          email_addresses: [{ id: 'e1', email_address: 'duplicate@example.com' }],
          primary_email_address_id: 'e1',
          first_name: 'Existing',
          last_name: 'User',
        },
      };
    });

    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('INSERT INTO profiles') && sql.includes('ON CONFLICT (clerk_user_id) DO UPDATE')) {
          return {
            rows: [{
              id: '12345678-1234-1234-1234-123456789abc',
              clerk_user_id: 'user_clerk_duplicate',
              email: 'duplicate@example.com',
              full_name: 'Existing User',
              role: 'citizen',
              is_active: true,
            }],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/clerk-webhook', {
      method: 'POST',
      headers: {
        'svix-id': 'msg_123',
        'svix-timestamp': '123456789',
        'svix-signature': 'v1,test_signature',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'user.created' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.role, 'citizen');
  });

  test('user.updated updates profile contact without touching role', async () => {
    setWebhookVerifier(() => {
      return {
        type: 'user.updated',
        data: {
          id: 'user_clerk_12345',
          email_addresses: [{ id: 'email_1', email_address: 'updated@example.com' }],
          primary_email_address_id: 'email_1',
          first_name: 'Jane',
          last_name: 'Smith',
        },
      };
    });

    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('UPDATE profiles')) {
          return {
            rows: [{
              id: '12345678-1234-1234-1234-123456789abc',
              clerk_user_id: params[0],
              email: params[1],
              full_name: params[2],
              role: 'citizen',
              is_active: true,
            }],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/clerk-webhook', {
      method: 'POST',
      headers: {
        'svix-id': 'msg_123',
        'svix-timestamp': '123456789',
        'svix-signature': 'v1,test_signature',
      },
      body: JSON.stringify({ type: 'user.updated' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.full_name, 'Jane Smith');
    assert.equal(body.data.role, 'citizen');
  });

  test('user.deleted soft-deactivates profile (is_active = FALSE)', async () => {
    setWebhookVerifier(() => {
      return {
        type: 'user.deleted',
        data: {
          id: 'user_clerk_12345',
        },
      };
    });

    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('UPDATE profiles') && sql.includes('is_active = FALSE')) {
          return {
            rows: [{
              id: '12345678-1234-1234-1234-123456789abc',
              clerk_user_id: params[0],
              is_active: false,
            }],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/clerk-webhook', {
      method: 'POST',
      headers: {
        'svix-id': 'msg_123',
        'svix-timestamp': '123456789',
        'svix-signature': 'v1,test_signature',
      },
      body: JSON.stringify({ type: 'user.deleted' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.is_active, false);
  });

  test('user.created webhook for srujanhariwal464@gmail.com cannot elevate by email', async () => {
    setWebhookVerifier(() => {
      return {
        type: 'user.created',
        data: {
          id: 'user_clerk_srujan_admin',
          email_addresses: [{ id: 'email_admin', email_address: 'srujanhariwal464@gmail.com' }],
          primary_email_address_id: 'email_admin',
          first_name: 'Srujan',
          last_name: 'Hariwal',
        },
      };
    });

    let capturedRole = null;
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('SELECT id FROM profiles')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO profiles')) {
          capturedRole = sql.includes("'admin'") ? 'admin' : 'citizen';
          return {
            rows: [{
              id: '12345678-1234-1234-1234-123456789abc',
              clerk_user_id: params[0],
              email: params[1],
              full_name: params[2],
              role: capturedRole,
              is_active: true,
            }],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/clerk-webhook', {
      method: 'POST',
      headers: {
        'svix-id': 'msg_123',
        'svix-timestamp': '123456789',
        'svix-signature': 'v1,test_signature',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'user.created' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.role, 'citizen');
    assert.equal(capturedRole, 'citizen');
  });

  test('user.created webhook for sngangur123@gmail.com cannot elevate by email', async () => {
    setWebhookVerifier(() => {
      return {
        type: 'user.created',
        data: {
          id: 'user_clerk_sngangur_admin',
          email_addresses: [{ id: 'email_sngangur_admin', email_address: 'sngangur123@gmail.com' }],
          primary_email_address_id: 'email_sngangur_admin',
          first_name: 'Shrinidhi',
          last_name: 'Gangur',
        },
      };
    });

    let capturedRole = null;
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('SELECT id FROM profiles')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO profiles')) {
          capturedRole = sql.includes("'admin'") ? 'admin' : 'citizen';
          return {
            rows: [{
              id: '22345678-1234-1234-1234-123456789abc',
              clerk_user_id: params[0],
              email: params[1],
              full_name: params[2],
              role: capturedRole,
              is_active: true,
            }],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/clerk-webhook', {
      method: 'POST',
      headers: {
        'svix-id': 'msg_456',
        'svix-timestamp': '123456789',
        'svix-signature': 'v1,test_signature',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'user.created' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.role, 'citizen');
    assert.equal(capturedRole, 'citizen');
  });
});
