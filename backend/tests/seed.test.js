import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runSafetyChecks, verifyDatabaseTarget } from '../bin/seed.js';

describe('Development seed safety checks', () => {
  const validDevEnv = {
    NODE_ENV: 'development',
    ALLOW_DEV_SEED: 'true',
    DATABASE_DEV_TARGET_ID: 'dev_waste_db',
    DATABASE_URL: 'postgresql://postgres:pass@db.local.test:5432/postgres',
  };

  test('passes when all four safety conditions are satisfied', () => {
    const result = runSafetyChecks(validDevEnv);
    assert.equal(result.passed, true);
    assert.equal(result.checks.every((c) => c.startsWith('[PASS]')), true);
  });

  test('fails when NODE_ENV is production or unset', () => {
    const prodEnv = { ...validDevEnv, NODE_ENV: 'production' };
    const result = runSafetyChecks(prodEnv);
    assert.equal(result.passed, false);
    assert.ok(result.checks.some((c) => c.includes("NODE_ENV must be 'development'")));

    const unsetEnv = { ...validDevEnv, NODE_ENV: undefined };
    const unsetResult = runSafetyChecks(unsetEnv);
    assert.equal(unsetResult.passed, false);
  });

  test('fails when ALLOW_DEV_SEED is not strictly "true"', () => {
    const disabledEnv = { ...validDevEnv, ALLOW_DEV_SEED: 'false' };
    const result = runSafetyChecks(disabledEnv);
    assert.equal(result.passed, false);
    assert.ok(result.checks.some((c) => c.includes("ALLOW_DEV_SEED must be 'true'")));

    const unsetEnv = { ...validDevEnv, ALLOW_DEV_SEED: undefined };
    assert.equal(runSafetyChecks(unsetEnv).passed, false);
  });

  test('fails when DATABASE_DEV_TARGET_ID is unset', () => {
    const unsetTargetEnv = { ...validDevEnv, DATABASE_DEV_TARGET_ID: undefined };
    const result = runSafetyChecks(unsetTargetEnv);
    assert.equal(result.passed, false);
    assert.ok(result.checks.some((c) => c.includes('DATABASE_DEV_TARGET_ID is not set')));
  });

  test('fails when DATABASE_URL hostname contains production indicators', () => {
    const prodHosts = [
      'postgresql://user:pass@prod-db.example.com:5432/postgres',
      'postgresql://user:pass@production.supabase.co:5432/postgres',
      'postgresql://user:pass@live-cluster.internal:5432/postgres',
    ];

    for (const url of prodHosts) {
      const result = runSafetyChecks({ ...validDevEnv, DATABASE_URL: url });
      assert.equal(result.passed, false);
      assert.ok(result.checks.some((c) => c.includes('contains a production indicator')));
    }
  });

  test('verifyDatabaseTarget aborts on target name mismatch', async () => {
    const mockClient = {
      query: async () => ({ rows: [{ db_name: 'actual_prod_db' }] }),
    };

    await assert.rejects(
      async () => verifyDatabaseTarget(mockClient, 'expected_dev_db'),
      /Database target mismatch: Expected \(DATABASE_DEV_TARGET_ID\) 'expected_dev_db', connected to 'actual_prod_db'/
    );
  });

  test('verifyDatabaseTarget succeeds when current database matches expected target', async () => {
    const mockClient = {
      query: async () => ({ rows: [{ db_name: 'dev_db' }] }),
    };

    const actual = await verifyDatabaseTarget(mockClient, 'dev_db');
    assert.equal(actual, 'dev_db');
  });
});