import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeChecksum,
  parseAndSortMigrationFiles,
  runMigrations,
} from '../bin/migrate.js';

describe('Migration checksum calculation and normalization', () => {
  test('normalizes CRLF and LF line endings to produce identical checksums', () => {
    const lfContent = '-- Migration 001\nCREATE TABLE test (\n  id INT\n);\n';
    const crlfContent = '-- Migration 001\r\nCREATE TABLE test (\r\n  id INT\r\n);\r\n';

    const hashLf = computeChecksum(lfContent);
    const hashCrlf = computeChecksum(crlfContent);

    assert.equal(hashLf, hashCrlf);
    assert.equal(hashLf.length, 64);
  });

  test('produces distinct checksums for differing content', () => {
    const content1 = 'CREATE TABLE a (id INT);';
    const content2 = 'CREATE TABLE b (id INT);';

    assert.notEqual(computeChecksum(content1), computeChecksum(content2));
  });
});

describe('Numerical migration sorting and validation', () => {
  test('sorts migration filenames numerically rather than lexicographically', () => {
    const input = [
      '010_tenth_migration.sql',
      '002_second_migration.sql',
      '001_first_migration.sql',
      '100_hundredth_migration.sql',
    ];

    const sorted = parseAndSortMigrationFiles(input);
    const order = sorted.map((m) => m.file);

    assert.deepEqual(order, [
      '001_first_migration.sql',
      '002_second_migration.sql',
      '010_tenth_migration.sql',
      '100_hundredth_migration.sql',
    ]);
  });

  test('validates migration filename convention and rejects invalid formats', () => {
    assert.throws(
      () => parseAndSortMigrationFiles(['invalid_migration.sql']),
      /Invalid migration filename format/
    );

    assert.throws(
      () => parseAndSortMigrationFiles(['001-missing-underscore.sql']),
      /Invalid migration filename format/
    );
  });

  test('detects duplicate migration versions and aborts before execution', () => {
    const duplicates = [
      '001_first_migration.sql',
      '002_second_migration_part_a.sql',
      '002_second_migration_part_b.sql',
    ];

    assert.throws(
      () => parseAndSortMigrationFiles(duplicates),
      /Duplicate migration version detected: version 2/
    );
  });
});

describe('Migration runner cleanup behavior using mock pools', () => {
  test('lock acquisition failure releases client without attempting unlock', async () => {
    let unlockCalled = false;
    let clientReleased = false;
    let poolEnded = false;

    const mockClient = {
      query: async (sql) => {
        const text = typeof sql === 'string' ? sql : sql.text;
        if (text && text.includes('pg_try_advisory_lock')) {
          return { rows: [{ acquired: false }] };
        }
        if (text && text.includes('pg_advisory_unlock')) {
          unlockCalled = true;
          return { rows: [{ unlocked: true }] };
        }
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    const mockPool = {
      connect: async () => mockClient,
      end: async () => {
        poolEnded = true;
      },
    };

    await assert.rejects(
      async () => runMigrations({ pool: mockPool, closePoolOnFinish: true }),
      /Another migration runner is currently active/
    );

    assert.equal(unlockCalled, false, 'Should not attempt to unlock an unacquired lock');
    assert.equal(clientReleased, true, 'Client must be released even when lock acquisition fails');
    assert.equal(poolEnded, true, 'Pool must be ended on failure');
  });

  test('migration execution failure rolls back, unlocks advisory lock, and releases client', async () => {
    const executedQueries = [];
    let clientReleased = false;
    let poolEnded = false;

    const mockClient = {
      query: async (sql) => {
        const text = typeof sql === 'string' ? sql : (sql.text || '');
        executedQueries.push(text.trim());

        if (text.includes('pg_try_advisory_lock')) {
          return { rows: [{ acquired: true }] };
        }
        if (text.includes('schema_migrations')) {
          return { rows: [] };
        }
        if (text.startsWith('BEGIN')) {
          return { rows: [] };
        }
        if (text.includes('CREATE TABLE') || text.includes('ALTER TABLE') || text.includes('INSERT INTO')) {
          throw new Error('Simulated DDL syntax error in migration');
        }
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    const mockPool = {
      connect: async () => mockClient,
      end: async () => {
        poolEnded = true;
      },
    };

    await assert.rejects(
      async () => runMigrations({ pool: mockPool, closePoolOnFinish: true }),
      /Simulated DDL syntax error in migration/
    );

    const hasRollback = executedQueries.some((q) => q.includes('ROLLBACK'));
    const hasUnlock = executedQueries.some((q) => q.includes('pg_advisory_unlock'));

    assert.equal(hasRollback, true, 'Transaction must be rolled back on failure');
    assert.equal(hasUnlock, true, 'Advisory lock must be released on failure');
    assert.equal(clientReleased, true, 'Client must be released on failure');
    assert.equal(poolEnded, true, 'Pool must be ended on failure');
  });
});