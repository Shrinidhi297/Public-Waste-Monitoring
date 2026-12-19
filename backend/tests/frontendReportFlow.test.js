import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

async function loadClient(t) {
  const { build } = createRequire(import.meta.url)(resolve('frontend/node_modules/esbuild'));
  const bundle = await build({
    entryPoints: ['frontend/src/lib/api.ts'],
    bundle: true,
    format: 'esm',
    write: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': '"/api/v1"' },
  });
  global.window = new EventTarget();
  t.after(() => {
    delete global.window;
  });
  return (
    await import(
      'data:text/javascript;base64,' +
        Buffer.from(bundle.outputFiles[0].contents).toString('base64') +
        '#' +
        Math.random()
    )
  ).api;
}

test('Authenticated API client uses committed board data, record IDs and assignment IDs', async (t) => {
  const client = await loadClient(t);
  const calls = [];
  let rows = [];
  t.mock.method(global, 'fetch', async (url, opts) => {
    assert.equal(opts.headers.Authorization, 'Bearer session');
    assert.ok(url.startsWith('/api/v1/'));
    calls.push([url, opts.method, opts.body && JSON.parse(opts.body)]);
    let data = {};
    if (url.endsWith('/sync-profile')) data = { id: 'profile', role: 'admin' };
    if (url.endsWith('/board')) data = rows;
    if (url.endsWith('/reports'))
      rows = [
        {
          id: 'report',
          assignment_id: 'task',
          record_id: 'record',
          verification_status: 'pending',
          photo_url: 'before',
          proof_photo_url: 'signed',
        },
      ];
    return Response.json({ data });
  });
  let visible;
  const off = client.subscribe((items) => {
    visible = items;
  });
  await client.connect(async () => 'session', 'Citizen');
  await client.createReport({ ward_id: 'ward', category_id: 'category', idempotency_key: 'retry' });
  assert.deepEqual(visible, rows);
  await client.start('report');
  await client.uploadProof('report', 'object', 'notes');
  await client.verifyCollection('report');
  assert.deepEqual(
    calls.filter((c) => c[1] === 'PATCH').map((c) => c[0]),
    [
      '/api/v1/assignments/task/start',
      '/api/v1/assignments/task/complete',
      '/api/v1/verification/record/approve',
    ],
  );
  client.disconnect();
  assert.deepEqual(visible, []);
  off();
});
test('Offline failure is never published as a saved report; reconnect reads the server', async (t) => {
  const client = await loadClient(t);
  let online = true,
    rows = [];
  t.mock.method(global, 'fetch', async (url) => {
    if (!online) throw Error('offline');
    return Response.json({ data: url.endsWith('/board') ? rows : { id: 'owner', role: 'citizen' } });
  });
  let visible;
  client.subscribe((items) => {
    visible = items;
  });
  await client.connect(async () => 'token', 'Citizen');
  await client.refreshReports();
  online = false;
  await assert.rejects(client.createReport({ idempotency_key: 'one' }), /unavailable/);
  assert.deepEqual(visible, []);
  online = true;
  rows = [{ id: 'saved' }];
  await client.refreshReports();
  assert.deepEqual(visible, rows);
  client.disconnect();
});
