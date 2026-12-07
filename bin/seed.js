/**
 * bin/seed.js
 *
 * Development seed runner for Public Waste Collection Monitoring System.
 *
 * Safety properties enforced before any SQL executes:
 *   1. NODE_ENV must be exactly 'development'.
 *   2. ALLOW_DEV_SEED must be exactly 'true'.
 *   3. DATABASE_DEV_TARGET_ID must match the current_database() on the connected server.
 *   4. DATABASE_URL hostname must not contain production indicators.
 *
 * Conditions 1-2 are necessary but not sufficient proof of a non-production target.
 * Condition 3 is the authoritative check.
 * Condition 4 is an additional safeguard only.
 *
 * This script is NEVER called by server.js, migrate.js, or any application startup.
 * It must be invoked explicitly: node bin/seed.js
 */

import 'dotenv/config';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool } from '../src/config/database.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function findSeedFile() {
  const candidates = [
    resolve(__dirname, '..', '..', 'database', 'seeds', 'dev_seed.sql'),
    resolve(__dirname, '..', 'database', 'seeds', 'dev_seed.sql'),
    resolve(process.cwd(), 'database', 'seeds', 'dev_seed.sql'),
    resolve(__dirname, '..', 'seeds', 'dev_seed.sql'),
    resolve(process.cwd(), 'seeds', 'dev_seed.sql'),
  ];
  for (const file of candidates) {
    if (existsSync(file)) return file;
  }
  return resolve(__dirname, '..', '..', 'database', 'seeds', 'dev_seed.sql');
}

/**
 * Run all four safety checks against the provided environment.
 * Pure function: does not perform network operations or exit processes.
 * @param {Record<string, string | undefined>} [env=process.env]
 * @returns {{ passed: boolean, checks: string[] }}
 */
export function runSafetyChecks(env = process.env) {
  const checks = [];
  let passed = true;

  // Check 1: NODE_ENV
  if (env.NODE_ENV !== 'development') {
    checks.push(`[FAIL] NODE_ENV must be 'development' (current: '${env.NODE_ENV ?? 'unset'}')`);
    passed = false;
  } else {
    checks.push("[PASS] NODE_ENV === 'development'");
  }

  // Check 2: ALLOW_DEV_SEED
  if (env.ALLOW_DEV_SEED !== 'true') {
    checks.push(`[FAIL] ALLOW_DEV_SEED must be 'true' (current: '${env.ALLOW_DEV_SEED ?? 'unset'}')`);
    passed = false;
  } else {
    checks.push("[PASS] ALLOW_DEV_SEED === 'true'");
  }

  // Check 3: DATABASE_DEV_TARGET_ID presence
  if (!env.DATABASE_DEV_TARGET_ID) {
    checks.push('[FAIL] DATABASE_DEV_TARGET_ID is not set. Set it to the development database name.');
    passed = false;
  } else {
    checks.push(`[PASS] DATABASE_DEV_TARGET_ID is configured: '${env.DATABASE_DEV_TARGET_ID}'`);
  }

  // Check 4: Hostname keyword safeguard
  const url = env.DATABASE_URL || '';
  const hostname = (() => {
    try { return new URL(url).hostname; } catch { return url; }
  })();
  const productionIndicators = ['prod', 'production', 'live'];
  const hasProductionIndicator = productionIndicators.some((kw) => hostname.toLowerCase().includes(kw));
  if (hasProductionIndicator) {
    checks.push(`[FAIL] DATABASE_URL hostname '${hostname}' contains a production indicator.`);
    passed = false;
  } else {
    checks.push('[PASS] DATABASE_URL hostname does not contain known production indicators.');
  }

  return { passed, checks };
}

/**
 * Authoritative target verification: compare current_database() to expected target ID.
 * @param {import('pg').PoolClient} client
 * @param {string} expectedTarget
 * @returns {Promise<string>} Actual database name
 */
export async function verifyDatabaseTarget(client, expectedTarget) {
  const dbResult = await client.query('SELECT current_database() AS db_name');
  const actualDb = dbResult.rows[0].db_name;
  if (actualDb !== expectedTarget) {
    throw new Error(
      `Database target mismatch: Expected (DATABASE_DEV_TARGET_ID) '${expectedTarget}', connected to '${actualDb}'`
    );
  }
  return actualDb;
}

export async function run() {
  const { passed, checks } = runSafetyChecks(process.env);

  console.log('\nSeed safety checks:');
  for (const check of checks) {
    console.log(' ', check);
  }

  if (!passed) {
    console.error(
      '\nERROR: Seed execution aborted. One or more safety checks failed.\n' +
      'This script must only be run against an explicitly confirmed development database.'
    );
    process.exit(1);
  }

  const pool = createPool();
  const client = await pool.connect();

  try {
    const actualDb = await verifyDatabaseTarget(client, process.env.DATABASE_DEV_TARGET_ID);
    console.log(`\nTarget database verified: '${actualDb}'. Proceeding with seed...\n`);

    const seedSql = readFileSync(
      findSeedFile(),
      'utf8'
    );

    await client.query('BEGIN');
    try {
      await client.query(seedSql);
      await client.query('COMMIT');
      console.log('Development seed data applied successfully.');
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('ERROR: Seed transaction rolled back:', err.message);
      throw err;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

// Execute when invoked directly
const isDirectExecution = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirectExecution) {
  run().catch((err) => {
    console.error('Seed run failed:', err.message);
    process.exit(1);
  });
}