import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest as handleReportsRequest } from '../../database/supabase/functions/reports/index.ts';
import { handleRequest as handleAdminRequest } from '../../database/supabase/functions/admin/index.ts';
import { resetTokenVerifier, setTokenVerifier } from '../../database/supabase/functions/_shared/auth.ts';

const MOCK_ENV = {
  NODE_ENV: 'test',
  ALLOWED_ORIGINS: 'http://localhost:5173',
};

describe('User Profiles & Real Personnel Endpoints', () => {
  beforeEach(() => {
    resetTokenVerifier();
  });

  it('GET /reports/me returns profile for authenticated user', async () => {
    const mockDb = {
      query: async (sql, params) => {
        if (sql.includes('SELECT id, clerk_user_id')) {
          return {
            rows: [
              {
                id: '11111111-1111-4111-8111-111111111111',
                clerk_user_id: 'user_123',
                email: 'srujanhariwal464@gmail.com',
                full_name: 'Srujan Hariwal',
                role: 'admin',
                ward_id: null,
                is_active: true,
              },
            ],
          };
        }
        return { rows: [] };
      },
    };

    setTokenVerifier(async () => ({ sub: 'user_123' }));

    const req = new Request('https://edge.supabase.co/functions/v1/reports/me', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer valid_clerk_jwt',
        Origin: 'http://localhost:5173',
      },
    });

    const res = await handleReportsRequest(req, MOCK_ENV, mockDb);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.role, 'admin');
    assert.equal(body.data.email, 'srujanhariwal464@gmail.com');
  });

  it('POST /reports/sync-profile creates citizen profile safely for new clerk user', async () => {
    let insertedUser = null;
    const mockDb = {
      query: async (sql, params) => {
        if (sql.includes('SELECT id, clerk_user_id')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO profiles')) {
          insertedUser = {
            id: '22222222-2222-4222-8222-222222222222',
            clerk_user_id: params[0],
            email: params[1],
            full_name: params[2],
            role: params[4],
            is_active: true,
          };
          return { rows: [insertedUser] };
        }
        return { rows: [] };
      },
    };

    setTokenVerifier(async () => ({ sub: 'user_citizen_999' }));

    const req = new Request('https://edge.supabase.co/functions/v1/reports/sync-profile', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid_clerk_jwt',
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({
        email: 'citizen.test@example.com',
        fullName: 'Test Citizen',
      }),
    });

    const res = await handleReportsRequest(req, MOCK_ENV, mockDb);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.role, 'citizen');
    assert.equal(body.data.clerk_user_id, 'user_citizen_999');
  });

  it('POST /reports/sync-profile is idempotent for existing user', async () => {
    const existingProfile = {
      id: '33333333-3333-4333-8333-333333333333',
      clerk_user_id: 'user_existing_456',
      email: 'existing@example.com',
      full_name: 'Existing Citizen',
      role: 'citizen',
      ward_id: null,
      is_active: true,
    };

    const mockDb = {
      query: async (sql, params) => {
        if (sql.includes('SELECT id, clerk_user_id')) {
          return { rows: [existingProfile] };
        }
        return { rows: [] };
      },
    };

    setTokenVerifier(async () => ({ sub: 'user_existing_456' }));

    const req = new Request('https://edge.supabase.co/functions/v1/reports/sync-profile', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid_clerk_jwt',
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({
        email: 'hacker@example.com',
        fullName: 'New Name Attempt',
      }),
    });

    const res = await handleReportsRequest(req, MOCK_ENV, mockDb);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.id, existingProfile.id);
    assert.equal(body.data.email, existingProfile.email);
  });

  it('GET /admin/workers returns drivers and supervisors for administrator', async () => {
    const mockDb = {
      query: async (sql, params) => {
        if (sql.includes('SELECT id, clerk_user_id')) {
          return {
            rows: [
              {
                id: '11111111-1111-4111-8111-111111111111',
                clerk_user_id: 'user_admin',
                role: 'admin',
                is_active: true,
              },
            ],
          };
        }
        if (sql.includes("WHERE p.role IN ('driver', 'supervisor')")) {
          return {
            rows: [
              {
                id: '44444444-4444-4444-8444-444444444444',
                full_name: 'Ramesh Kumar',
                email: 'ramesh@ecowatch.org',
                role: 'driver',
                phone_number: '+91 98765 43210',
                ward_id: null,
                is_active: true,
              },
            ],
          };
        }
        return { rows: [] };
      },
    };

    setTokenVerifier(async () => ({ sub: 'user_admin' }));

    const req = new Request('https://edge.supabase.co/functions/v1/admin/workers', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer admin_jwt',
        Origin: 'http://localhost:5173',
      },
    });

    const res = await handleAdminRequest(req, MOCK_ENV, mockDb);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].role, 'driver');
  });

  it('GET /admin/workers strictly rejects non-admin users with 403', async () => {
    const mockDb = {
      query: async (sql, params) => {
        if (sql.includes('SELECT id, clerk_user_id')) {
          return {
            rows: [
              {
                id: '55555555-5555-4555-8555-555555555555',
                clerk_user_id: 'user_citizen',
                role: 'citizen',
                is_active: true,
              },
            ],
          };
        }
        return { rows: [] };
      },
    };

    setTokenVerifier(async () => ({ sub: 'user_citizen' }));

    const req = new Request('https://edge.supabase.co/functions/v1/admin/workers', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer citizen_jwt',
        Origin: 'http://localhost:5173',
      },
    });

    const res = await handleAdminRequest(req, MOCK_ENV, mockDb);
    assert.equal(res.status, 403);
  });
  it('POST /reports/sync-profile denies admin elevation when admin email is passed in request body but missing from verified token claims', async () => {
    let insertedRole = null;
    const mockDb = {
      query: async (sql, params) => {
        if (sql.includes('SELECT id, clerk_user_id')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO profiles')) {
          insertedRole = params[4];
          return {
            rows: [
              {
                id: '99999999-9999-4999-8999-999999999999',
                clerk_user_id: params[0],
                email: params[1],
                full_name: params[2],
                role: params[4],
                is_active: true,
              },
            ],
          };
        }
        return { rows: [] };
      },
    };

    // Attacker token does NOT contain verified admin email claims
    setTokenVerifier(async () => ({ sub: 'user_attacker_123' }));

    const req = new Request('https://edge.supabase.co/functions/v1/reports/sync-profile', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer attacker_jwt',
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({
        email: 'srujanhariwal464@gmail.com', // Spoofed admin email in body
        fullName: 'Attacker Impersonator',
      }),
    });

    const res = await handleReportsRequest(req, MOCK_ENV, mockDb);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    // Must remain citizen, NEVER escalated to admin!
    assert.equal(body.data.role, 'citizen');
    assert.equal(insertedRole, 'citizen');
  });

  it('POST /reports/sync-profile does not elevate when email is verified directly inside Clerk JWT claims', async () => {
    let insertedRole = null;
    const mockDb = {
      query: async (sql, params) => {
        if (sql.includes('SELECT id, clerk_user_id')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO profiles')) {
          insertedRole = params[4];
          return {
            rows: [
              {
                id: '88888888-8888-4888-8888-888888888888',
                clerk_user_id: params[0],
                email: params[1],
                full_name: params[2],
                role: params[4],
                is_active: true,
              },
            ],
          };
        }
        return { rows: [] };
      },
    };

    // Authorized token contains verified email in cryptographic claims
    setTokenVerifier(async () => ({
      sub: 'user_legit_admin',
      email: 'srujanhariwal464@gmail.com',
    }));

    const req = new Request('https://edge.supabase.co/functions/v1/reports/sync-profile', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer verified_admin_jwt',
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({
        fullName: 'Srujan Hariwal',
      }),
    });

    const res = await handleReportsRequest(req, MOCK_ENV, mockDb);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.role, 'citizen');
    assert.equal(insertedRole, 'citizen');
  });
});
