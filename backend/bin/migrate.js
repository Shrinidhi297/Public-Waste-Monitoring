/**
 * bin/migrate.js
 *
 * Database migration runner for Public Waste Collection Monitoring System.
 *
 * Safety properties:
 * - Acquires a PostgreSQL session-level advisory lock on a single dedicated client
 *   before inspecting or applying any migration.
 * - Tracks lock acquisition status explicitly; unlocks only if acquired.
 * - Verifies SHA-256 checksums of previously applied migrations; aborts on drift.
 * - Executes each migration in an isolated transaction (BEGIN / DDL / INSERT INTO
 *   schema_migrations / COMMIT) on the same dedicated client connection.
 * - Rolls back and aborts immediately on any SQL or runtime error.
 * - Releases the advisory lock and the client in a finally block in all cases.
 * - Errors during lock release are logged but do not suppress the original error.
 * - Never drops, truncates, or resets existing database objects or data.
 */

import 'dotenv/config';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createPool } from '../src/config/database.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const MIGRATIONS_DIR = resolve(__dirname, '../..', 'database', 'migrations');

/**
 * 64-bit signed integer used as an advisory lock key.
 * Unique to this application; must not collide with other pg_advisory_lock users.
 */
export const ADVISORY_LOCK_ID = 847291038572019482n;

const MIGRATION_FILE_PATTERN = /^(\d+)_([a-zA-Z0-9_]+)\.sql$/;

/**
 * Compute a SHA-256 hex digest for the given file content.
 * Line endings are normalized to LF before hashing to avoid
 * OS-specific differences between CRLF (Windows) and LF (Unix).
 * @param {string} content - Raw file content.
 * @returns {string} 64-character hex string.
 */
export function computeChecksum(content) {
  const normalized = content.replace(/\r\n/g, '\n');
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

/**
 * Validate migration filenames, sort them numerically by version, and check for duplicates.
 * @param {string[]} filenames - List of migration filenames.
 * @returns {{ version: string, versionNumber: number, name: string, file: string }[]}
 */
export function parseAndSortMigrationFiles(filenames) {
  const parsed = [];
  const seenVersions = new Map();

  for (const file of filenames) {
    if (!file.endsWith('.sql')) continue;

    const match = file.match(MIGRATION_FILE_PATTERN);
    if (!match) {
      throw new Error(
        `Invalid migration filename format: '${file}'. Expected format: <version>_<description>.sql (e.g. 001_create_table.sql)`
      );
    }

    const versionStr = match[1];
    const versionNumber = parseInt(versionStr, 10);
    const name = match[2];

    if (seenVersions.has(versionNumber)) {
      throw new Error(
        `Duplicate migration version detected: version ${versionNumber} in files '${seenVersions.get(versionNumber)}' and '${file}'`
      );
    }
    seenVersions.set(versionNumber, file);

    parsed.push({
      version: versionStr,
      versionNumber,
      name,
      file,
    });
  }

  parsed.sort((a, b) => a.versionNumber - b.versionNumber);
  return parsed;
}

/**
 * Load and sort all .sql files from the migrations directory.
 * Files are validated, sorted strictly by numeric version, and checked for duplicates.
 * @param {string} [dir=MIGRATIONS_DIR]
 * @returns {{ version: string, versionNumber: number, name: string, file: string, sql: string, checksum: string }[]}
 */
export function loadMigrationFiles(dir = MIGRATIONS_DIR) {
  const rawFiles = readdirSync(dir);
  const parsed = parseAndSortMigrationFiles(rawFiles);

  return parsed.map((m) => {
    const sql = readFileSync(join(dir, m.file), 'utf8');
    const checksum = computeChecksum(sql);
    return { ...m, sql, checksum };
  });
}

/**
 * Ensure the schema_migrations tracking table exists.
 * Uses IF NOT EXISTS to be safe when re-running after an interrupted first migration.
 * @param {import('pg').PoolClient} client
 */
export async function ensureTrackingTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    VARCHAR(50)  PRIMARY KEY,
      name       VARCHAR(255) NOT NULL,
      applied_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
      checksum   VARCHAR(64)  NOT NULL
    )
  `);
}

/**
 * Fetch all previously applied migrations from schema_migrations.
 * @param {import('pg').PoolClient} client
 * @returns {Promise<Map<string, { name: string, checksum: string }>>}
 */
export async function fetchAppliedMigrations(client) {
  const result = await client.query(
    'SELECT version, name, checksum FROM schema_migrations ORDER BY version'
  );
  const map = new Map();
  for (const row of result.rows) {
    map.set(row.version, { name: row.name, checksum: row.checksum });
  }
  return map;
}

/**
 * Run migrations using the given pool or a new pool.
 * @param {object} [options]
 * @param {import('pg').Pool} [options.pool]
 * @param {boolean} [options.closePoolOnFinish=true]
 * @param {string} [options.migrationsDir]
 * @returns {Promise<{ appliedCount: number }>}
 */
export async function runMigrations(options = {}) {
  const pool = options.pool || createPool();
  const shouldClosePool = options.closePoolOnFinish !== false;
  const dir = options.migrationsDir || MIGRATIONS_DIR;

  let client = null;
  let lockAcquired = false;
  let inTransaction = false;

  try {
    client = await pool.connect();

    // --- Acquire exclusive advisory lock ---
    const lockResult = await client.query(
      'SELECT pg_try_advisory_lock($1::bigint) AS acquired',
      [ADVISORY_LOCK_ID.toString()]
    );
    if (!lockResult.rows?.[0]?.acquired) {
      throw new Error(
        `Another migration runner is currently active (advisory lock ${ADVISORY_LOCK_ID} is held). Aborting to prevent concurrent migrations.`
      );
    }
    lockAcquired = true;
    console.log('Advisory lock acquired.');

    if (dir === MIGRATIONS_DIR) {
      const legacy = await client.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='waste_reports' AND (column_name IN ('ui_state','proof_photo_url') OR (column_name='id' AND data_type <> 'uuid'))");
      if (legacy.rows.length) throw new Error('Legacy portal schema detected. Reconcile in staging before applying root migrations.');
    }
    // --- Ensure tracking table exists ---
    await ensureTrackingTable(client);

    // --- Load migration files ---
    const migrations = loadMigrationFiles(dir);
    console.log(`Found ${migrations.length} migration file(s).`);

    // --- Load applied migrations and validate checksums ---
    const applied = await fetchAppliedMigrations(client);

    for (const migration of migrations) {
      if (applied.has(migration.version)) {
        const record = applied.get(migration.version);
        if (record.checksum !== migration.checksum) {
          throw new Error(
            `Checksum mismatch in applied migration ${migration.file}.\n` +
            `  Recorded : ${record.checksum}\n` +
            `  Local    : ${migration.checksum}\n\n` +
            'Applied migrations must not be modified. Create a new sequential migration instead.'
          );
        }
      }
    }

    // --- Execute pending migrations ---
    const pending = migrations.filter((m) => !applied.has(m.version));

    if (pending.length === 0) {
      console.log('No pending migrations. Database is up to date.');
    } else {
      console.log(`Applying ${pending.length} pending migration(s)...`);
    }

    for (const migration of pending) {
      console.log(`  Applying ${migration.version}: ${migration.name}...`);
      await client.query('BEGIN');
      inTransaction = true;
      try {
        // Historical migration 016 ends with Supabase-only grants revoked by 017.
        // Do not expose those RPCs or require hosted roles on standalone PostgreSQL.
        const sql = dir === MIGRATIONS_DIR && migration.version === '016'
          ? migration.sql.replace(/^GRANT EXECUTE .* TO anon, authenticated;\s*$/gm, '') : migration.sql;
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
          [migration.version, migration.name, migration.checksum]
        );
        await client.query('COMMIT');
        inTransaction = false;
        console.log(`  ✔ ${migration.version}: ${migration.name}`);
      } catch (err) {
        await client.query('ROLLBACK');
        inTransaction = false;
        throw new Error(`Failed to apply migration ${migration.file}: ${err.message}`);
      }
    }

    if (pending.length > 0) {
      console.log(`\nAll ${pending.length} migration(s) applied successfully.`);
    }

    return { appliedCount: pending.length };
  } finally {
    if (client) {
      if (inTransaction) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackErr) {
          console.error('Warning: Failed to rollback active transaction:', rollbackErr.message);
        }
      }
      if (lockAcquired) {
        try {
          await client.query(
            'SELECT pg_advisory_unlock($1::bigint)',
            [ADVISORY_LOCK_ID.toString()]
          );
          console.log('Advisory lock released.');
        } catch (unlockErr) {
          console.error('Warning: Failed to release advisory lock:', unlockErr.message);
        }
      }
      client.release();
    }
    if (shouldClosePool && pool) {
      await pool.end();
    }
  }
}

export async function run() {
  try {
    await runMigrations();
  } catch (err) {
    console.error('\nMigration run failed:', err.message);
    process.exitCode = 1;
    throw err;
  }
}

// Execute when invoked directly
const isDirectExecution = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirectExecution) {
  run().catch(() => {
    process.exit(1);
  });
}