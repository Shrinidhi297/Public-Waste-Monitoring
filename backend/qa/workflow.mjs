import { cases } from './cases.mjs';
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { chromium } from 'playwright-core';
import { runMigrations } from '../bin/migrate.js';

async function freePort() {
  const s = createServer();
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const port = s.address().port;
  await new Promise((ok) => s.close(ok));
  return port;
}
test('Local browser and PostgreSQL workflow', { timeout: 120000 }, async (t) => {
  const port = await freePort(),
    password = randomUUID();
  const dir = mkdtempSync(resolve('backend', 'qa', 'pg-'));
  const db = new EmbeddedPostgres({
    port,
    user: 'postgres',
    password,
    authMethod: 'scram-sha-256',
    persistent: false,
    databaseDir: dir,
    postgresFlags: ['-h', '127.0.0.1'],
    onLog: () => {},
  });
  await db.initialise();
  const windows = process.platform === 'win32';
  const ctl = (...args) =>
    execFileSync(
      resolve('node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe'),
      ['-D', dir, '-w', ...args],
      { stdio: 'ignore', windowsHide: true, timeout: 20000 },
    );
  if (windows) ctl('start', '-l', resolve(dir, 'log'), '-o', '-h 127.0.0.1 -p ' + port);
  else await db.start();
  const pool = new pg.Pool({
    host: '127.0.0.1',
    database: 'postgres',
    user: 'postgres',
    password,
    port,
    ssl: false,
  });
  let browser, server;
  t.after(async () => {
    await browser?.close();
    server?.closeAllConnections();
    server?.close();
    await pool.end();
    if (windows) {
      ctl('stop', '-m', 'fast');
      if (dir.startsWith(resolve('backend', 'qa', 'pg-'))) rmSync(dir, { recursive: true, maxRetries: 3 });
    } else await db.stop();
  });
  const query = pool.query.bind(pool);
  await query('CREATE ROLE anon; CREATE ROLE authenticated');
  await runMigrations({ pool, closePoolOnFinish: false });
  console.log('Launching browser');
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    headless: true,
    timeout: 10000,
  });
  console.log('Browser ready');
  const httpPort = await freePort();
  process.env.FRONTEND_ORIGINS = 'http://127.0.0.1:' + httpPort;
  const { default: app } = await import('../src/app.js');
  server = app.listen(httpPort, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  await cases(t, pool, browser, 'http://127.0.0.1:' + server.address().port);
});
