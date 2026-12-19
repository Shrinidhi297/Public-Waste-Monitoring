import { runSlaEscalationJob } from '../bin/sla-escalation-job.js';
import { checkRuntime } from '../src/security/readiness.js';
import { setWebhookVerifier, resetWebhookVerifier } from '../src/controllers/webhooks.js';
import sharp from 'sharp';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { runMigrations, loadMigrationFiles } from '../bin/migrate.js';
import { setPool } from '../src/config/database.js';
import { setTokenVerifier, resetTokenVerifier } from '../src/middlewares/auth.js';
import app from '../src/app.js';

test('phase 1: integrated PostgreSQL lifecycle', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  const query = async (sql, params) => {
    const result = params ? await db.query(sql, params) : (await db.exec(sql)).at(-1);
    return { ...result, rowCount: result.rows.length || result.affectedRows };
  };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  const migrate = () => runMigrations({ pool, closePoolOnFinish: false });
  assert.equal((await migrate()).appliedCount, 19);
  assert.equal((await migrate()).appliedCount, 0);
  await db.exec(
    'CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);',
  );
  const storageSQL = readFileSync('database/supabase/schema_and_seed.sql', 'utf8');
  await db.exec(storageSQL);
  await db.exec(storageSQL);
  assert.equal((await query('SELECT public FROM storage.buckets')).rows[0].public, false);
  setPool(pool);
  t.after(() => {
    setPool(null);
    resetTokenVerifier();
  });
  const {
    rows: [admin, owner, other],
  } = await query(`INSERT INTO profiles(clerk_user_id,email,full_name,role)
    VALUES ('admin','a@example.test','Staff','admin'),('owner','u@example.test','User','citizen'),
    ('other','o@example.test','Other','citizen') RETURNING id`);
  const id = async (sql) => (await query(sql + ' RETURNING id')).rows[0].id;
  const ward_id = await id("INSERT INTO wards(ward_number,name,zone_name) VALUES (1,'North','City')");
  const category_id = await id("INSERT INTO waste_categories(code,name) VALUES ('GEN','General')");
  const vehicle_id = await id(
    "INSERT INTO collection_vehicles(vehicle_number,vehicle_type,capacity_kg) VALUES ('T1','compactor',100)",
  );
  for (const role of ['anon', 'authenticated', 'pwm_worker']) {
    await db.exec('SET ROLE ' + role);
    await assert.rejects(db.query('SELECT * FROM collection_records'), /permission denied/);
    await assert.rejects(db.query("UPDATE profiles SET role='admin'"), /permission denied/);
    if (role === 'pwm_worker') assert.equal((await db.query('SELECT id FROM profiles')).rows.length, 1);
    await db.exec('RESET ROLE');
  }
  await assert.rejects(checkRuntime(query), /unsafe/);
  await db.exec('SET ROLE pwm_runtime');
  await checkRuntime(query);
  process.env.RATE_LIMIT_STORE = 'postgres';
  await assert.rejects(db.query('DELETE FROM security_audit_events'), /permission denied/);
  setTokenVerifier(async (token) => ({ sub: token }));
  process.env.SUPABASE_STORAGE_BUCKET = 'waste-photos';
  process.env.SUPABASE_URL = 'https://storage.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture';
  const request = global.fetch;
  const objects = new Set();
  t.mock.method(global, 'fetch', async (url, opts) => {
    if (url.startsWith('http://127.0.0.1:')) return request(url, opts);
    const { pathname } = new URL(url);
    if (pathname.includes('/upload/sign/')) {
      if (opts.method === 'PUT') {
        objects.add(pathname.split('waste-photos/')[1]);
        return Response.json({});
      }
      return Response.json({ url: pathname + '?token=test' });
    }
    if (pathname.includes('/authenticated/')) {
      if (!objects.has(pathname.split('waste-photos/')[1])) return new Response('', { status: 404 });
      return new Response(
        await sharp({ create: { width: 2, height: 2, channels: 3, background: 'white' } })
          .jpeg()
          .toBuffer(),
        {
          headers: { 'Content-Type': 'image/jpeg' },
        },
      );
    }
    return Response.json(
      JSON.parse(opts.body).paths.map((path) => ({
        path,
        signedURL: '/object/sign/' + path + '?token=test',
      })),
    );
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  t.after(() => server.close());
  async function api(user, path, method = 'GET', body, expected = 200) {
    const resp = await request('http://127.0.0.1:' + server.address().port + '/api/v1/' + path, {
      headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: 'Bearer ' + user } : {}) },
      method,
      body: JSON.stringify(body),
    });
    const json = await resp.json();
    assert.equal(resp.status, expected, path + ' ' + JSON.stringify(json).slice(0, 230));
    return json.data;
  }
  async function upload(assignment_id) {
    const ticket = await api(assignment_id ? 'admin' : 'owner', 'uploads/presigned-url', 'POST', {
      file_name: 'photo.jpg',
      file_type: 'image/jpeg',
      file_size: 12,
      assignment_id,
      folder: assignment_id ? 'evidence' : 'reports',
    });
    await fetch(ticket.upload_url, { method: 'PUT' });
    return ticket.path;
  }
  const board = () => api('admin', 'reports/board');
  await api(null, 'reports/board', 'GET', undefined, 401);
  await api('owner', 'assignments/options', 'GET', undefined, 403);
  assert.equal((await api('admin', 'assignments/options')).operators.length, 1);
  assert.equal((await api('owner', 'reports/me')).id, owner.id);
  const fresh = await api('fresh', 'reports/sync-profile', 'POST', {
    fullName: 'New citizen',
  });
  assert.equal(fresh.role, 'citizen');
  const payload = {
    latitude: 12,
    longitude: 77,
    ward_id,
    category_id,
    description: 'Cleanup',
    address_description: 'Main Road',
    idempotency_key: 'test',
    photo_url: await upload(),
  };
  await api('other', 'reports', 'POST', payload, 422);
  assert.equal((await api('owner', 'wards'))[0].id, ward_id);
  assert.equal((await api('owner', 'categories'))[0].id, category_id);
  assert.equal((await api('owner', 'reports/check-duplicate', 'POST', payload)).is_duplicate, false);
  const report = await api('owner', 'reports', 'POST', payload, 201);
  await api('other', 'reports/' + report.id + '/history', 'GET', undefined, 404);
  await api('other', 'reports/' + report.id, 'GET', undefined, 404);
  const history = await api('owner', 'reports/' + report.id + '/history');
  assert.equal(history.length, 1);
  assert.equal('changed_by_name' in history[0], false);
  assert.equal((await api('owner', 'reports', 'POST', payload)).id, report.id);
  assert.equal((await api('other', 'reports/board')).length, 0);
  assert.equal((await api('other', 'reports')).length, 0);
  assert.equal((await api('admin', 'notifications')).notifications[0].type, 'NEW_REPORT');
  assert.equal((await api('owner', 'reports/check-duplicate', 'POST', payload)).is_duplicate, true);
  await assert.rejects(
    query("UPDATE waste_reports SET status='resolved' WHERE id=$1", [report.id]),
    /approved collection/,
  );
  await api('other', 'reports/' + report.id, 'GET', undefined, 404);
  assert.equal((await board())[0].ui_state, 'Reported');
  const dispatch = { driver_id: admin.id, vehicle_id, report_id: report.id, validate_report: true };
  for (const decision of ['reject', 'approve']) {
    await api('admin', 'assignments', 'POST', dispatch, 201);
    await api('admin', 'assignments', 'POST', dispatch, 409);
    const task = (await board())[0];
    assert.equal(task.ui_state, 'Assigned');
    const path = 'assignments/' + task.assignment_id;
    await api('admin', path + '/start', 'PATCH', {});
    await api('admin', path + '/complete', 'PATCH', {}, 400);
    await api('admin', path + '/complete', 'PATCH', { after_photo_url: await upload(task.assignment_id) });
    const proof = (await board())[0];
    assert.equal(proof.ui_state, 'Proof uploaded');
    await api('admin', 'reports/' + report.id + '/status', 'PATCH', { status: 'resolved' }, 409);
    const endpoint = 'verification/' + proof.record_id + '/';
    await api('admin', endpoint + 'reject', 'PATCH', {}, 400);
    await api('admin', endpoint + decision, 'PATCH', { reason: 'Debris remains' });
    await api('admin', endpoint + decision, 'PATCH', { reason: 'Again' }, 409);
    dispatch.rejected_record_id = proof.record_id;
  }
  const [done] = await api('owner', 'reports/board');
  assert.equal(done.ui_state, 'Verified');
  assert.equal(done.status, 'resolved');
  assert.equal((await query('SELECT * FROM collection_records')).rows.length, 2);
  assert.ok((await board())[0].audit_trail.some((a) => a.action.includes('Debris remains')));
  assert.equal((await api('other', 'notifications')).unread_count, 0);
  const inbox = await api('admin', 'notifications');
  assert.equal(inbox.notifications.filter((n) => n.type === 'NEW_REPORT').length, 1);
  assert.equal(inbox.notifications.filter((n) => n.type === 'TASK_COMPLETED').length, 2);
  assert.ok(inbox.notifications.every((n) => n.report_id === report.id));
  const own = (await api('owner', 'notifications')).notifications;
  assert.ok(own.every((n) => n.recipient_id === owner.id));
  await api('other', 'notifications/' + own[0].id + '/read', 'PATCH', {}, 404);
  assert.ok((await api('owner', 'notifications')).unread_count > 0);
  await api('owner', 'notifications/read-all', 'PATCH', {});
  assert.equal((await api('owner', 'notifications')).unread_count, 0);
  await api('owner', 'reports/' + report.id + '/feedback', 'POST', { rating: 4 }, 201);
  await api('owner', 'reports/' + report.id + '/reopen', 'POST', { reason: 'More waste left behind' });
  assert.equal((await board())[0].ui_state, 'Reported');
  await db.query(
    "UPDATE waste_reports SET is_escalated=false,sla_deadline=now()-interval '1 hour' WHERE id=$1",
    [report.id],
  );
  await db.exec('RESET ROLE;SET ROLE pwm_worker');
  await assert.rejects(db.query('SELECT email FROM profiles'), /permission denied/);
  assert.equal((await runSlaEscalationJob({ dbQuery: query })).escalated, 1);
  await db.exec('RESET ROLE;SET ROLE pwm_runtime');
  assert.equal(
    (await db.query("SELECT id FROM notifications WHERE title LIKE 'SLA Escalation%'")).rows.length,
    1,
  );
  await api('admin', 'reports/' + report.id, 'DELETE');
  assert.equal((await board()).length, 0);
  // Run the compiled TypeScript client against the listening Express server.
  const { build } = createRequire(import.meta.url)(resolve('frontend/node_modules/esbuild'));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
  const bundle = await build({
    entryPoints: ['frontend/src/lib/api.ts'],
    bundle: true,
    format: 'esm',
    write: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(base) },
  });
  global.window = new EventTarget();
  t.after(() => {
    delete global.window;
  });
  const { api: client } = await import(
    'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
  );
  const photo = new File([new Uint8Array(12)], 'photo.jpg', { type: 'image/jpeg' });
  await client.connect(async () => 'owner', 'Citizen');
  assert.deepEqual(await client.checkSession(), { id: owner.id, role: 'citizen' });
  const submitted = await client.createReport({
    ...payload,
    idempotency_key: 'roundtrip',
    photo_url: await client.uploadPhotoFile(photo),
  });
  client.disconnect();
  await client.connect(async () => 'admin', 'Admin');
  const [queued] = await client.refreshReports();
  assert.equal(queued.id, submitted.id);
  await client.scheduleCollection(submitted.id, admin.id, vehicle_id, new Date().toISOString().slice(0,10));
  await client.start(submitted.id);
  const [started] = await client.refreshReports();
  const evidence = await client.uploadPhotoFile(photo, started.assignment_id);
  await client.uploadProof(started.id, evidence, 'Removed');
  await client.verifyCollection(started.id);
  client.disconnect();
  await client.connect(async () => 'owner', 'Citizen');
  const [verified] = await client.refreshReports();
  assert.equal(verified.ui_state, 'Verified');
  assert.match(verified.proof_photo_url, /token=test/);
  client.disconnect();
  const seed = readFileSync('database/seeds/dev_seed.sql', 'utf8');
  assert.match(
    (await db.query('SELECT after_photo_sha256 FROM collection_records')).rows[0].after_photo_sha256,
    /^[a-f0-9]{64}$/,
  );
  assert.match(
    (await db.query('SELECT photo_sha256 FROM waste_reports')).rows[0].photo_sha256,
    /^[a-f0-9]{64}$/,
  );
  await assert.rejects(db.query("UPDATE collection_records SET after_photo_url='tamper'"), /Immutable/);
  await assert.rejects(db.query("UPDATE waste_reports SET photo_url='tamper'"), /Immutable/);
  await api('admin', 'admin/users/' + other.id + '/role', 'PATCH', { role: 'admin' });
  await api('admin', 'admin/users/' + other.id + '/role', 'PATCH', { role: 'citizen' });
  assert.equal(
    (await db.query('SELECT actor_id FROM security_audit_events WHERE event_type=$1', ['role_admin'])).rows[0]
      .actor_id,
    admin.id,
  );
  setWebhookVerifier((raw) => JSON.parse(raw));
  t.after(() => resetWebhookVerifier());
  async function deliver(eventId, type, time, name) {
    const response = await request('http://127.0.0.1:' + server.address().port + '/api/v1/webhooks/clerk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'svix-id': eventId, 'svix-timestamp': String(time) },
      body: JSON.stringify({
        type,
        timestamp: time,
        data: {
          id: 'user_delivery',
          first_name: name,
          email_addresses: [{ id: 'mail', email_address: 'delivery@example.test' }],
        },
      }),
    });
    assert.equal(response.status, 200, await response.text());
  }
  await deliver('one', 'user.created', 100, 'One');
  await deliver('two', 'user.updated', 200, 'Two');
  await deliver('two', 'user.updated', 200, 'Duplicate');
  await deliver('late', 'user.updated', 150, 'Stale');
  const state = async () =>
    (await db.query("SELECT full_name,is_active FROM profiles WHERE clerk_user_id='user_delivery'")).rows[0];
  assert.equal((await state()).full_name, 'Two');
  await deliver('end', 'user.deleted', 300, 'Two');
  await deliver('revive', 'user.updated', 400, 'Three');
  assert.equal((await state()).is_active, false);
  assert.equal((await db.query('SELECT * FROM webhook_events')).rows.length, 3);
  await assert.rejects(
    db.query("UPDATE profiles SET is_active=true WHERE clerk_user_id='user_delivery'"),
    /Deleted identity/,
  );
  await db.exec('RESET ROLE');
  await assert.rejects(db.query('DELETE FROM security_audit_events'), /Immutable/);
  await db.exec(seed);
  await db.exec(seed);
  assert.equal((await query('SELECT * FROM wards WHERE ward_number=101')).rows.length, 1);
});

test('Upgrade root 016 without losing records, and stop on a portal-shaped database', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  const client = {
    release() {},
    query: async (sql, params) => (params ? db.query(sql, params) : (await db.exec(sql)).at(-1)),
  };
  const pool = { connect: async () => client };
  const migrate = () => runMigrations({ pool, closePoolOnFinish: false });
  for (const m of loadMigrationFiles().filter((m) => m.versionNumber <= 16)) {
    await db.exec(m.sql);
    await db.query('INSERT INTO schema_migrations(version,name,checksum) VALUES($1,$2,$3)', [
      m.version,
      m.name,
      m.checksum,
    ]);
  }
  await db.exec(readFileSync('database/seeds/dev_seed.sql', 'utf8'));
  const before = await db.query('SELECT id FROM profiles ORDER BY id');
  assert.equal((await migrate()).appliedCount, 3);
  assert.deepEqual((await db.query('SELECT id FROM profiles ORDER BY id')).rows, before.rows);
  await db.exec('ALTER TABLE waste_reports ADD COLUMN ui_state text');
  await assert.rejects(migrate(), /Legacy portal schema/);
});
