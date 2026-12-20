import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import app from '../src/app.js';
import { setPool } from '../src/config/database.js';
import { validateSession } from '../src/middlewares/auth.js';
import { checkConfiguration } from '../src/security/readiness.js';
import { verifyObject } from '../src/controllers/uploads.js';
import { persistEvent } from '../src/security/policy.js';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const options = {
  issuer: 'https://tenant.clerk.accounts.dev',
  audience: 'portal',
  authorizedParties: ['https://portal.test'],
};
const now = Math.floor(Date.now() / 1000);
const claims = {
  iss: options.issuer,
  azp: options.authorizedParties[0],
  aud: 'portal',
  sub: 'user_test',
  sid: 'sess_local',
  iat: now,
  nbf: now - 1,
  exp: now + 300,
};
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function jwt(fields = {}) {
  const body = encode({ alg: 'RS256', typ: 'JWT', kid: 'local' }) + '.' + encode({ ...claims, ...fields });
  return body + '.' + sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url');
}
const config = {
  NODE_ENV: 'production',
  FRONTEND_ORIGINS: claims.azp,
  CLERK_ISSUER: claims.iss,
  CLERK_AUTHORIZED_PARTIES: claims.azp,
  CLERK_JWT_KEY: publicKey.export({ type: 'spki', format: 'pem' }),
  CLERK_AUDIENCE: 'portal',
  DATABASE_URL: 'postgresql://localhost/fixture',
  SUPABASE_URL: 'https://storage.test',
  SUPABASE_SERVICE_ROLE_KEY: 'fixture',
};
const person = randomUUID(),
  citizen = jwt(),
  admin = jwt({ sub: 'user_admin', fva: [0, 1] });
let server, url;
const events = [];
before(async () => {
  Object.assign(process.env, {
    ...config,
    NODE_ENV: 'development',
    ADMIN_MFA_REQUIRED: 'true',
    RATE_LIMIT_STORE: 'memory',
    RATE_LIMIT_DISABLED: 'false',
  });
  setPool({
    query: async (sql, params) => {
      if (sql.includes('FROM profiles WHERE clerk_user_id')) {
        const sub = params[0];
        if (sub === 'user_new') return { rows: [] };
        return {
          rows: [
            {
              id: person,
              is_active: sub !== 'user_disabled',
              role: sub === 'user_admin' ? 'admin' : sub === 'user_driver' ? 'driver' : 'citizen',
              clerk_user_id: sub,
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO profiles')) {
        const [subject, email, name] = params;
        return { rows: [{ id: person, clerk_user_id: subject, email, full_name: name, role: 'citizen' }] };
      }
      if (sql.includes('INSERT INTO security_audit_events')) {
        events.push(params);
        return { rows: [] };
      }
      throw Error('Unexpected database operation');
    },
  });
  app.locals.securityEvents = persistEvent;
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  url = 'http://127.0.0.1:' + server.address().port + '/api/v1/';
});
after(() => {
  server.closeAllConnections();
  server.close();
  setPool(null);
});
function call(path, token, method = 'GET', body) {
  return fetch(url + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-test-role': 'admin',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
  });
}
const staff = [
  'DELETE reports/id',
  'GET admin/users',
  'PATCH admin/users/id/role',
  'PATCH admin/users/id/status',
  'GET admin/workers',
  'GET admin/audit/security',
  'POST admin/wards',
  'PATCH admin/wards/id',
  'POST admin/categories',
  'PATCH admin/categories/id',
  'GET admin/audit/supervisors',
  'GET admin/supervisors/id/wards',
  'POST admin/supervisors/id/wards',
  'DELETE admin/supervisors/id/wards/id',
  'GET analytics/overview',
  'GET analytics/hotspots',
  'GET analytics/performance',
  'GET analytics/ward-cleanliness',
  'GET vehicles/locations',
  'POST vehicles/id/location',
  'POST vehicles/id/geofence-check',
  'GET vehicles/id/capacity',
  'GET driver/dashboard',
  'GET driver/assignments/id',
  'POST routes/optimize',
  'GET assignments/options',
  'GET assignments',
  'POST assignments',
  'GET assignments/id',
  'PATCH assignments/id/start',
  'PATCH assignments/id/complete',
  'GET verification/pending',
  'PATCH verification/id/approve',
  'PATCH verification/id/reject',
  'GET reports/escalations',
  'GET reports/export/csv',
  'PATCH reports/id/status',
];
const member = [
  'GET session',
  'GET reports',
  'GET reports/board',
  'POST reports',
  'GET reports/id',
  'GET reports/id/history',
  'POST reports/id/reopen',
  'POST reports/id/feedback',
  'POST reports/check-duplicate',
  'POST reports/sync-profile',
  'GET reports/me',
  'PATCH reports/me',
  'GET notifications',
  'GET notifications/stream',
  'PATCH notifications/id/read',
  'PATCH notifications/read-all',
  'POST uploads/presigned-url',
  'POST ai/classify-waste',
];
for (const route of [...staff, ...member]) {
  const [method, path] = route.split(' ');
  test('Anonymous denied ' + route, async () => assert.equal((await call(path, null, method)).status, 401));
  if (staff.includes(route))
    test('Citizen denied ' + route, async () =>
      assert.equal((await call(path, citizen, method)).status, 403),
    );
}
test('Signed local session resolves DB role despite metadata and test header', async () => {
  const res = await call('session', jwt({ role: 'admin', unsafeMetadata: { role: 'admin' } }));
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).data, { id: person, role: 'citizen' });
  assert.match(res.headers.get('cache-control'), /no-store/);
  assert.ok(res.headers.get('x-request-id'));
  assert.ok(res.headers.get('permissions-policy'));
  assert.ok(res.headers.get('content-security-policy-report-only'));
});
for (const [name, value] of Object.entries({
  iss: 'wrong',
  aud: 'wrong',
  azp: 'https://foreign.test',
  exp: now - 1,
  nbf: now + 60,
  sts: 'pending',
  sid: null,
  sub: '',
})) {
  test('Session rejects ' + name, () =>
    assert.throws(() => validateSession({ ...claims, [name]: value }, options, true)),
  );
}
for (const [name, token, status] of [
  ['uuid', person, 401],
  ['signature', citizen.slice(0, -10) + 'tamper', 401],
  ['issuer', jwt({ iss: 'https://other.test' }), 401],
  ['disabled', jwt({ sub: 'user_disabled' }), 403],
  ['retired role', jwt({ sub: 'user_driver' }), 403],
  ['missing factor', jwt({ sub: 'user_admin' }), 403],
  ['unenrolled', jwt({ sub: 'user_admin', fva: [0, -1] }), 403],
  ['valid admin', admin, 200],
]) {
  test('Local bearer ' + name, async () => assert.equal((await call('session', token)).status, status));
}
test('Recent factor required for exports', async () => {
  const res = await call('reports/export/csv', jwt({ sub: 'user_admin', fva: [0, 11] }));
  assert.equal((await res.json()).code, 'MFA_REQUIRED');
});
test('No token in query strings', async () =>
  assert.equal((await call('notifications/stream?token=secret')).status, 400));
test('Expiring session closes active SSE', async () => {
  const res = await fetch(url + 'notifications/stream', {
    headers: { Authorization: 'Bearer ' + jwt({ exp: Math.floor(Date.now() / 1000) + 2 }) },
    signal: AbortSignal.timeout(5000),
  });
  assert.match(await res.text(), /event: connected/);
});
test('Denials recorded without bearer or query', async () => {
  assert.ok(events.some((row) => row[1] === 'access_denied' && row[3] === person));
  assert.ok(!JSON.stringify(events).includes(citizen));
});
for (const name of [
  'role',
  'is_active',
  'submitted_by',
  'reporter_id',
  'assigned_by',
  'clerk_user_id',
  'verified_by',
  'verification_status',
  'constructor',
  '__proto__',
]) {
  test('Reject protected field ' + name, async () =>
    assert.equal((await call('reports/me', citizen, 'PATCH', { [name]: 'spoof' })).status, 400),
  );
}
for (const query of ['limit=101', 'limit=0', 'page=-1', 'page=1&page=2', 'page=1.1'])
  test('Reject ' + query, async () => assert.equal((await call('reports?' + query, citizen)).status, 400));
test('Operation window enforced with retry header', async () => {
  for (let i = 0; i < 10; i++)
    assert.equal((await call('reports', citizen, 'POST', { description: 'x'.repeat(2001) })).status, 400);
  const res = await call('reports', citizen, 'POST', {});
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get('retry-after')) > 0);
});
test('Production environment contract', () => {
  checkConfiguration(config);
  for (const key of [
    'CLERK_ISSUER',
    'FRONTEND_ORIGINS',
    'CLERK_AUTHORIZED_PARTIES',
    'DATABASE_URL',
    'CLERK_JWT_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
  ])
    assert.throws(() => checkConfiguration({ ...config, [key]: '' }));
  for (const invalid of [
    { DATABASE_SSL: 'false' },
    { RATE_LIMIT_DISABLED: 'true' },
    { FRONTEND_ORIGINS: '*' },
    { DATABASE_URL: config.DATABASE_URL + '?sslmode=disable' },
  ])
    assert.throws(() => checkConfiguration({ ...config, ...invalid }));
});
test('Decode images before accepting proof', async (t) => {
  const path = 'reports/' + person + '/' + randomUUID() + '.jpg';
  let bytes = Buffer.from('ffd8ff000000000000000000', 'hex');
  t.mock.method(
    global,
    'fetch',
    async () => new Response(bytes, { headers: { 'Content-Type': 'image/jpeg' } }),
  );
  await assert.rejects(verifyObject(path, person), { statusCode: 422 });
  bytes = await sharp({ create: { width: 8193, height: 1, channels: 3, background: 'red' } })
    .jpeg()
    .toBuffer();
  await assert.rejects(verifyObject(path, person), { statusCode: 422 });
  bytes = await sharp({ create: { width: 3, height: 3, channels: 3, background: 'red' } })
    .jpeg()
    .toBuffer();
  assert.match(await verifyObject(path, person), /^[a-f0-9]{64}$/);
  await assert.rejects(verifyObject(path, randomUUID()));
});

test('CORS denies unknown sites', async () => {
  const r = await fetch(url + 'session', { headers: { Origin: 'https://untrusted.test' } });
  assert.equal(r.status, 403);
  assert.equal(r.headers.get('access-control-allow-origin'), null);
});
test('Invalid JSON returns no payload fragments', async () => {
  const res = await fetch(url + 'reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"private":broken',
  });
  assert.equal(res.status, 400);
  assert.doesNotMatch(await res.text(), /private|broken/);
});
test('Oversized request rejected before SQL', async () => {
  const res = await call('reports', citizen, 'POST', { description: 'x'.repeat(1048576) });
  assert.equal(res.status, 413);
});
test('Browser draft expiry, account switch, discard and sign out', async (t) => {
  const { readDraft, storeDraft, discardDraft, clearDrafts } = await import('../../frontend/src/lib/drafts.ts');
  class Memory {
    setItem(k, v) {
      this[k] = v;
    }
    getItem(k) {
      return this[k] ?? null;
    }
    removeItem(k) {
      delete this[k];
    }
  }
  global.window = { sessionStorage: new Memory(), localStorage: new Memory() };
  t.after(() => {
    delete global.window;
  });
  const { sessionStorage: tab, localStorage: device } = window;
  device.setItem('pwm_draft_legacy', 'old');
  device.setItem('pwm_theme', 'light');
  storeDraft('a', { key: 'one', photo: 'excluded', token: 'excluded', description: 'a' });
  storeDraft('b', { key: 'two' });
  assert.doesNotMatch(tab.getItem('pwm_draft_a'), /excluded/);
  clearDrafts('a');
  assert.equal(readDraft('a').key, 'one');
  assert.deepEqual(readDraft('b'), {});
  assert.deepEqual(Object.keys(device), ['pwm_theme']);
  discardDraft('a');
  assert.deepEqual(readDraft('a'), {});
  tab.setItem('pwm_draft_a', JSON.stringify({ key: 'old', expires: Date.now() - 1 }));
  assert.deepEqual(readDraft('a'), {});
  assert.equal(tab.getItem('pwm_draft_a'), null);
  storeDraft('b', { key: 'two' });
  clearDrafts();
  assert.deepEqual(Object.keys(tab), []);
});

test('first sign-in uses a verified session without any earlier profile delivery', async () => {
  const token = jwt({ sub: 'user_new', email: 'new@example.test', name: 'New User' });
  const response = await call('reports/sync-profile', token, 'POST', { fullName: 'Fallback' });
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.clerk_user_id, 'user_new');
  assert.equal(data.email, 'new@example.test');
  assert.equal(data.full_name, 'New User');
  assert.equal(data.role, 'citizen');
});
