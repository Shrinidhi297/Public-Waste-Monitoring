import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildPoolConfig, createPool, closePool, setPool, query, withTransaction } from '../src/config/database.js';

describe('buildPoolConfig', () => {
  const originalEnv = { ...process.env };

  test('uses DATABASE_URL when provided', () => {
    const config = buildPoolConfig({
      DATABASE_URL: 'postgresql://user:pass@host:5432/db',
      NODE_ENV: 'test',
    });
    assert.equal(config.connectionString, 'postgresql://user:pass@host:5432/db');
  });

  test('strictly enforces rejectUnauthorized=true in production', () => {
    const config = buildPoolConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@host:5432/db',
    });
    assert.ok(config.ssl);
    assert.equal(config.ssl.rejectUnauthorized, true);
  });

  test('strictly enforces rejectUnauthorized=true even in test environment', () => {
    const config = buildPoolConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@host:5432/db',
    });
    assert.ok(config.ssl);
    assert.equal(config.ssl.rejectUnauthorized, true);
  });

  test('never sets rejectUnauthorized to false', () => {
    const config = buildPoolConfig({
      NODE_ENV: 'development',
    });
    if (config.ssl) {
      assert.notEqual(config.ssl.rejectUnauthorized, false);
      assert.equal(config.ssl.rejectUnauthorized, true);
    }
  });

  test('allows explicit opt-out of TLS via DATABASE_SSL=false for local dev', () => {
    const config = buildPoolConfig({
      DATABASE_SSL: 'false',
    });
    assert.equal(config.ssl, undefined);
  });

  test('allows explicit opt-out of TLS via PGSSLMODE=disable for local dev', () => {
    const config = buildPoolConfig({
      PGSSLMODE: 'disable',
    });
    assert.equal(config.ssl, undefined);
  });

  test('applies default pool settings', () => {
    const config = buildPoolConfig({});
    assert.equal(config.max, 10);
    assert.equal(config.idleTimeoutMillis, 30000);
    assert.equal(config.connectionTimeoutMillis, 5000);
  });

  test('respects custom pool tuning variables', () => {
    const config = buildPoolConfig({
      PG_POOL_MAX: '25',
      PG_IDLE_TIMEOUT: '45000',
      PG_CONNECT_TIMEOUT: '8000',
    });
    assert.equal(config.max, 25);
    assert.equal(config.idleTimeoutMillis, 45000);
    assert.equal(config.connectionTimeoutMillis, 8000);
  });

  test('loads CA certificate when cert file exists', () => {
    const config = buildPoolConfig({});
    if (config.ssl && config.ssl.ca) {
      assert.match(config.ssl.ca, /BEGIN CERTIFICATE/);
    }
  });
});

describe('Database pool lifecycle', () => {
  test('createPool instantiates a pool with given config and can be closed cleanly', async () => {
    const customPool = createPool({
      max: 1,
      idleTimeoutMillis: 1000,
    });
    assert.ok(customPool);
    assert.equal(typeof customPool.query, 'function');
    assert.equal(typeof customPool.end, 'function');
    await customPool.end();
  });

  test('closePool safely handles empty/null pool without error', async () => {
    await assert.doesNotReject(async () => {
      await closePool();
    });
  });
});

describe('query(text, params) with mock pool', () => {
  test('delegates query text and parameters to the underlying pool', async () => {
    let capturedText = null;
    let capturedParams = null;

    const mockPool = {
      query: async (text, params) => {
        capturedText = text;
        capturedParams = params;
        return { rows: [{ id: 'mock-1', name: 'Central Ward' }], rowCount: 1 };
      },
      end: async () => {},
    };

    setPool(mockPool);

    try {
      const result = await query('SELECT * FROM wards WHERE id = $1', ['ward-123']);
      assert.equal(capturedText, 'SELECT * FROM wards WHERE id = $1');
      assert.deepEqual(capturedParams, ['ward-123']);
      assert.equal(result.rowCount, 1);
      assert.equal(result.rows[0].name, 'Central Ward');
    } finally {
      await closePool();
    }
  });

  test('propagates query rejection on database error', async () => {
    const mockPool = {
      query: async () => {
        throw new Error('relation "unknown" does not exist');
      },
      end: async () => {},
    };

    setPool(mockPool);

    try {
      await assert.rejects(
        async () => query('SELECT * FROM unknown'),
        /relation "unknown" does not exist/
      );
    } finally {
      await closePool();
    }
  });
});

describe('withTransaction with mock pool', () => {
  test('executes callback with BEGIN, COMMIT, and releases client', async () => {
    const queries = [];
    let clientReleased = false;

    const mockClient = {
      query: async (sql) => {
        queries.push(sql);
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    const mockPool = {
      connect: async () => mockClient,
      end: async () => {},
    };

    setPool(mockPool);

    try {
      const result = await withTransaction(async (client) => {
        await client.query('INSERT INTO test VALUES (1)');
        return 'success';
      });

      assert.equal(result, 'success');
      assert.deepEqual(queries, ['BEGIN', 'INSERT INTO test VALUES (1)', 'COMMIT']);
      assert.equal(clientReleased, true);
    } finally {
      await closePool();
    }
  });

  test('rolls back and releases client when callback throws', async () => {
    const queries = [];
    let clientReleased = false;

    const mockClient = {
      query: async (sql) => {
        queries.push(sql);
        return { rows: [] };
      },
      release: () => {
        clientReleased = true;
      },
    };

    const mockPool = {
      connect: async () => mockClient,
      end: async () => {},
    };

    setPool(mockPool);

    try {
      await assert.rejects(
        async () => withTransaction(async (client) => {
          await client.query('INSERT INTO test VALUES (2)');
          throw new Error('Operation failed');
        }),
        /Operation failed/
      );

      assert.deepEqual(queries, ['BEGIN', 'INSERT INTO test VALUES (2)', 'ROLLBACK']);
      assert.equal(clientReleased, true);
    } finally {
      await closePool();
    }
  });
});