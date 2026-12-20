// Read-only deployment checks. Print no credentials, connection strings or report data.
import 'dotenv/config';
import { readFileSync, existsSync } from 'node:fs';
import { parse } from 'dotenv';
import { createPool } from '../src/config/database.js';
import { loadMigrationFiles } from './migrate.js';

function check(name, ok) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name);
  if (!ok) process.exitCode = 1;
}
const frontend = existsSync('frontend/.env') ? parse(readFileSync('frontend/.env')) : {};
const key = process.env.VITE_CLERK_PUBLISHABLE_KEY || frontend.VITE_CLERK_PUBLISHABLE_KEY || '';
check('Clerk publishable key', /^pk_(test|live)_/.test(key));
check('Clerk verification key', Boolean(process.env.CLERK_SECRET_KEY || process.env.CLERK_JWT_KEY || (process.env.CLERK_PUBLISHABLE_KEY && process.env.CLERK_ISSUER && process.env.CLERK_AUTHORIZED_PARTIES)));
check('Built frontend', existsSync('frontend/dist/index.html'));
const base = process.env.VITE_API_BASE_URL || frontend.VITE_API_BASE_URL || '/api/v1';
check('API base', base === '/api/v1' || /^https?:\/\/[^/]+\/api\/v1\/?$/.test(base));
check('Database connection configured', Boolean(process.env.DATABASE_URL));
if (process.env.DATABASE_URL) {
  const pool = createPool();
  const client = await pool.connect().catch(() => null);
  check('PostgreSQL reachable', !!client);
  if (client)
    try {
      await client.query('BEGIN READ ONLY');
      const { rows } = await client.query(
        "SELECT column_name,data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='waste_reports'",
      );
      const legacy = rows.some(
        (c) =>
          ['proof_photo_url', 'ui_state'].includes(c.column_name) ||
          (c.column_name === 'id' && c.data_type !== 'uuid'),
      );
      check(
        'Root schema (legacy datasets require staging reconciliation)',
        !legacy && rows.some((c) => c.column_name === 'ward_id'),
      );
      if (!legacy && rows.length) {
        const applied = await client.query('SELECT version,checksum FROM schema_migrations');
        check(
          'Migration checksums',
          loadMigrationFiles().every((m) =>
            applied.rows.some((a) => a.version === m.version && a.checksum === m.checksum),
          ),
        );
        for (const [name, sql] of Object.entries({
          Ward: 'SELECT 1 FROM wards',
          'Active category': 'SELECT 1 FROM waste_categories WHERE is_active',
          'Active administrator':
            "SELECT 1 FROM profiles WHERE is_active AND role='admin' AND clerk_user_id NOT LIKE 'mock_clerk_%'",
          'Available vehicle': "SELECT 1 FROM collection_vehicles WHERE status='available'",
        }))
          check(name, !!(await client.query(sql + ' LIMIT 1')).rowCount);
        check(
          'No unresolved evidence conflicts',
          !(
            await client.query(`SELECT 1 FROM waste_reports r WHERE r.deleted_at IS NULL
        AND r.status='resolved' AND NOT EXISTS(SELECT FROM collection_records c JOIN collection_assignments a ON a.id=c.assignment_id
        WHERE a.report_id=r.id AND c.verification_status='approved') LIMIT 1`)
          ).rowCount,
        );
      }
    } catch {
      check('Database structure and permissions', false);
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
  await pool.end();
}
const {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: service,
  SUPABASE_STORAGE_BUCKET: bucket = 'waste-photos',
} = process.env;
check('Storage configured', Boolean(SUPABASE_URL && service));
if (SUPABASE_URL && service)
  try {
    const response = await fetch(new URL('/storage/v1/bucket/' + encodeURIComponent(bucket), SUPABASE_URL), {
      headers: { apikey: service, Authorization: 'Bearer ' + service },
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    const data = await response.json();
    check('Private evidence bucket', response.ok && data.public === false && data.id === bucket);
  } catch {
    check('Storage reachable', false);
  }
