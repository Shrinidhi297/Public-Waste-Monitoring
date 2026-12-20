import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { setTokenVerifier } from '../src/middlewares/auth.js';
import { setPool } from '../src/config/database.js';
import { runSlaEscalationJob } from '../bin/sla-escalation-job.js';
export async function cases(t, pool, browser, origin) {
  const query = pool.query.bind(pool);
  const id = async (sql) => (await query(sql + ' RETURNING id')).rows[0].id;
  const admin = await id(
    "INSERT INTO profiles(clerk_user_id,email,full_name,role) VALUES('staff','staff@example.test','Local Admin','admin')",
  );
  await query(
    "INSERT INTO profiles(clerk_user_id,email,full_name,role) VALUES('resident','sample@example.test','Resident','citizen'),('second','two@example.test','Other Admin','admin'),('neighbor','next@example.test','Neighbor','citizen')",
  );
  const ward_id = await id("INSERT INTO wards(ward_number,name,zone_name) VALUES(1,'North','City')");
  const category_id = await id("INSERT INTO waste_categories(code,name) VALUES('GEN','General')");
  const vehicle_id = await id(
    "INSERT INTO collection_vehicles(vehicle_number,vehicle_type,capacity_kg) VALUES('T1','compactor',100)",
  );
  Object.assign(process.env, {
    NODE_ENV: 'test',
    ADMIN_MFA_REQUIRED: 'false',
    SUPABASE_URL: 'https://storage.test',
    SUPABASE_STORAGE_BUCKET: 'waste-photos',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture',
  });
  setTokenVerifier(async (token) => ({ sub: token }));
  setPool(pool);
  const photo = await sharp({ create: { width: 12, height: 12, channels: 3, background: 'green' } })
    .jpeg()
    .toBuffer();
  const real = global.fetch,
    files = new Map();
  t.mock.method(global, 'fetch', async (url, opts) => {
    if (url.startsWith(origin + '/')) return real(url, opts);
    const target = new URL(url);
    assert.equal(target.hostname, 'storage.test');
    const path = target.pathname.split('waste-photos/')[1];
    if (target.pathname.includes('upload/sign/'))
      return Response.json({ url: target.pathname + '?token=local' });
    if (target.pathname.includes('authenticated/'))
      return new Response(files.get(path), { headers: { 'Content-Type': 'image/jpeg' } });
    return Response.json(
      JSON.parse(opts.body).paths.map((path) => ({
        path,
        signedURL: '/object/sign/' + path + '?token=local',
      })),
    );
  });
  const js = await portalBundle(origin);
  let interrupt = true;
  const errors = [];
  async function open(user, width) {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      geolocation: { latitude: 12, longitude: 77 },
      permissions: ['geolocation'],
    });
    page.setDefaultTimeout(6500);
    page.on('pageerror', (err) => {
      console.log(err.message);
      errors.push(err.message);
    });
    page.on('dialog', (d) => d.accept());
    await page.route('**/*', (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (u.origin === origin) {
        if (u.pathname.startsWith('/api/')) return route.continue();
        return route.fulfill({
          contentType: 'text/html',
          body: '<html><head><meta name="viewport" content="width=device-width"></head><body><div id="root"></div></body></html>',
        });
      }
      if (u.hostname === 'nominatim.openstreetmap.org')
        return route.fulfill({ json: { address: { road: 'River Road' }, display_name: 'River Road' } });
      if (u.hostname === 'storage.test') {
        if (req.method() === 'PUT') {
          if (interrupt) {
            interrupt = false;
            return route.fulfill({ status: 503, body: 'unavailable' });
          }
          files.set(u.pathname.split('waste-photos/')[1], req.postDataBuffer());
          return route.fulfill({ json: {} });
        }
        return route.fulfill({ contentType: 'image/jpeg', body: photo });
      }
      return route.abort();
    });
    await page.goto(origin + '/' + user);
    const folder = resolve('frontend/dist/assets');
    for (const name of readdirSync(folder).filter((n) => n.endsWith('.css')))
      await page.addStyleTag({ content: readFileSync(resolve(folder, name), 'utf8') });
    await page.addScriptTag({ content: js });
    await page.waitForFunction(() => !!window.profile);
    return page;
  }
  const resident = await open('resident', 390);
  const submit = resident.locator('button[type=submit]').first();
  await resident.getByText('Detect My Location').first().click();
  await resident.waitForFunction(() => document.querySelector('#addressInput')?.value);
  await resident.locator('select').nth(0).selectOption(ward_id);
  await resident.locator('select').nth(1).selectOption(category_id);
  await resident
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'waste.jpg', mimeType: 'image/jpeg', buffer: photo });
  await resident.context().setOffline(true);
  await submit.click();
  await resident.getByText(/Offline. Your report/).waitFor();
  await resident.getByText('Dismiss').click();
  await resident.context().setOffline(false);
  await submit.click();
  await resident.getByRole('alert').first().waitFor();
  assert.equal((await query('SELECT * FROM waste_reports')).rows.length, 0);
  await submit.click();
  await resident.waitForFunction(() => !document.querySelector('button[type=submit]').disabled);
  const reports = async (page) => page.evaluate(() => window.client.refreshReports());
  const [row] = await reports(resident);
  assert.ok(
    row,
    await resident
      .locator('body')
      .innerText()
      .then((s) => s.slice(-350)),
  );
  assert.equal(row.ui_state, 'Reported');
  const other = await open('neighbor', 400);
  assert.equal((await reports(other)).length, 0);
  const staff = await open('staff', 1280);
  await staff.getByText(row.report_number, { exact: true }).last().waitFor();
  await staff.getByLabel('Priority', { exact: true }).selectOption(row.priority);
  await staff.getByText('Overdue only').first().click();
  await staff.getByText(/0 reports · Page/).waitFor();
  await staff.getByText('Reset filters').click();
  const download = staff.waitForEvent('download');
  await staff.getByText(/Export all reports/).click();
  assert.equal((await download).suggestedFilename(), 'reports-all.csv');
  console.log('Mobile upload retry, citizen isolation and desktop filtering passed');
  const patch = (who, path, body, method = 'PATCH') =>
    fetch(origin + '/api/v1/' + path, {
      headers: { Authorization: 'Bearer ' + who, 'Content-Type': 'application/json' },
      method,
      body: JSON.stringify(body),
    });
  const race = async (requests) => {
    const results = await Promise.all(requests);
    assert.deepEqual(
      results.map((r) => r.status).sort(),
      [200, 409],
      await Promise.all(results.map((r) => r.text())).then((x) => x.join(' ').slice(-250)),
    );
  };
  const admins = ['staff', 'second'];
  const dispatch = { report_id: row.id, driver_id: admin, vehicle_id, validate_report: true };
  const first = await Promise.all(admins.map((who) => patch(who, 'assignments', dispatch, 'POST')));
  assert.deepEqual(first.map((r) => r.status).sort(), [201, 409]);
  const [original] = await reports(staff);
  const replace = { ...dispatch, replace_assignment_id: original.assignment_id };
  assert.equal((await patch('staff', 'assignments', replace, 'POST')).status, 400);
  const replacements = await Promise.all(
    admins.map((who) => patch(who, 'assignments', { ...replace, notes: 'Vehicle schedule changed' }, 'POST')),
  );
  assert.deepEqual(replacements.map((r) => r.status).sort(), [201, 409]);
  assert.equal(
    (await query("SELECT id FROM collection_assignments WHERE status='cancelled'")).rows.length,
    1,
  );
  for (const attempt of [1, 2, 3]) {
    if (attempt > 1)
      await staff.evaluate(
        async ({ id, admin, vehicle_id }) => {
          await client.refreshReports();
          await client.scheduleCollection(id, admin, vehicle_id, new Date().toISOString().slice(0, 10));
        },
        { id: row.id, admin, vehicle_id },
      );
    const [assigned] = await reports(staff);
    assert.equal(assigned.ui_state, 'Assigned');
    await staff.evaluate(async (id) => {
      await client.start(id);
      const [started] = await client.refreshReports();
      const file = await (await fetch('https://storage.test/photo')).blob();
      const proof = await client.uploadPhotoFile(
        new File([file], 'proof.jpg', { type: 'image/jpeg' }),
        started.assignment_id,
      );
      await client.uploadProof(id, proof, 'Collected');
    }, row.id);
    const [proof] = await reports(staff);
    assert.equal(proof.ui_state, 'Proof uploaded');
    const endpoint = 'verification/' + proof.record_id + '/';
    if (attempt === 1) {
      await staff.evaluate((id) => client.rejectProof(id, 'Remaining debris'), row.id);
      continue;
    }
    if (attempt === 2) {
      process.env.REQUIRE_INDEPENDENT_REVIEW = 'true';
      assert.equal((await patch('staff', endpoint + 'approve', {})).status, 403);
      process.env.REQUIRE_INDEPENDENT_REVIEW = 'false';
    }
    await race(admins.map((who) => patch(who, endpoint + 'approve', {})));
    assert.equal((await reports(resident))[0].ui_state, 'Verified');
    await resident.evaluate(({ id, attempt }) => client.feedback(id, attempt, 'Collection reviewed'), {
      id: row.id,
      attempt,
    });
    if (attempt === 2) await resident.evaluate((id) => client.reopen(id, 'More debris'), row.id);
  }
  assert.equal((await query('SELECT * FROM report_feedback')).rows.length, 2);
  assert.equal((await query('SELECT * FROM collection_records')).rows.length, 3);
  await query("INSERT INTO wards(ward_number,name,zone_name) VALUES (2,'Empty','City')");
  const wardResponse = await fetch(origin + '/api/v1/analytics/ward-cleanliness', {
    headers: { Authorization: 'Bearer staff' },
  });
  const wardStats = (await wardResponse.json()).data.wards;
  assert.equal(wardStats.find((w) => w.ward_name === 'Empty').cleanliness_score, null);
  assert.equal(wardStats.find((w) => w.ward_name === 'North').total_reports, 1);
  const metrics = await fetch(origin + '/api/v1/analytics/performance', {
    headers: { Authorization: 'Bearer staff' },
  });
  assert.equal(metrics.status, 200);
  assert.equal((await metrics.json()).data.average_satisfaction_rating, 3);
  console.log('Concurrent dispatch and decisions, rejected proof, reopening and rating history passed');
  const input = {
    ward_id,
    category_id,
    latitude: 12,
    longitude: 77,
    description: 'Queue',
    address_description: 'Road',
    priority: 'high',
    idempotency_key: 'request-2',
  };
  const photoPath = [...files.keys()].find((p) => p.startsWith('reports/'));
  input.photo_url = photoPath;
  const send = (data) => patch('resident', 'reports', data, 'POST');
  const retries = await Promise.all([send(input), send(input)]);
  assert.deepEqual(retries.map((r) => r.status).sort(), [200, 201]);
  assert.equal((await send({ ...input, description: 'Different' })).status, 409);
  await query("UPDATE waste_reports SET sla_deadline=now()-interval '1 hour' WHERE status='submitted'");
  await query(
    "CREATE FUNCTION fail_notice() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Simulated notification failure';END $$; CREATE TRIGGER fail_notice BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION fail_notice()",
  );
  await assert.rejects(runSlaEscalationJob(), /SLA notification failed/);
  assert.equal(
    (await query("SELECT is_escalated FROM waste_reports WHERE status='submitted'")).rows[0].is_escalated,
    false,
  );
  await query('DROP TRIGGER fail_notice ON notifications');
  const workers = await Promise.all([runSlaEscalationJob(), runSlaEscalationJob()]);
  assert.equal(
    workers.reduce((n, w) => n + w.escalated, 0),
    1,
  );
  assert.equal(
    (await query("SELECT id FROM notifications WHERE title LIKE 'SLA Escalation%'")).rows.length,
    2,
  );
  const second = await send({ ...input, idempotency_key: 'third' });
  assert.equal(second.status, 201);
  const active = (await query("SELECT id FROM waste_reports WHERE status='submitted'")).rows;
  const assigned = [];
  for (const { id } of active) {
    const created = await patch('staff', 'assignments', { ...dispatch, report_id: id }, 'POST');
    assert.equal(created.status, 201);
    assigned.push((await created.json()).data.id);
  }
  await race(assigned.map((id) => patch('staff', 'assignments/' + id + '/start', {})));
  assert.equal(
    (await query("SELECT id FROM collection_assignments WHERE status='in_progress'")).rows.length,
    1,
  );
  assert.deepEqual(errors, []);
  console.log('Concurrent idempotent submission and SLA worker claims passed');
}

export async function portalBundle(origin, wardless = false) {
  const { build } = createRequire(import.meta.url)(resolve('frontend/node_modules/esbuild'));
  const { outputFiles } = await build({
    entryPoints: ['backend/qa/portal.jsx'],
    bundle: true,
    write: false,
    format: 'iife',
    outfile: 'portal.js',
    nodePaths: [resolve('frontend/node_modules')],
    alias: { '@': resolve('frontend/src') },
    loader: { '.png': 'dataurl', '.svg': 'dataurl' },
    define: {
      'import.meta.env.VITE_WARDLESS': JSON.stringify(String(wardless)),
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(origin + '/api/v1'),
      'import.meta.env.DEV': 'false',
    },
    plugins: [
      {
        name: 'local-identity',
        setup(b) {
          b.onResolve({ filter: /useAuthRole$/ }, () => ({ path: 'identity', namespace: 'local' }));
          b.onLoad({ filter: /.*/, namespace: 'local' }, () => ({
            contents:
              "export const useAuthRole=()=>({userId:window.profile.id,userName:window.profile.full_name,role:window.profile.role,isAdmin:window.profile.role==='admin'})",
          }));
        },
      },
    ],
  });
  const js = outputFiles.find((f) => f.path.endsWith('.js')).text;
  return js;
}
