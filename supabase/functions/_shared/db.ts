// Shared database adapter with transaction support for Supabase Edge Functions

import { getEnv } from './cors.ts';

export interface QueryResult<T = any> {
  rows: T[];
  rowCount?: number;
}

export interface DbClient {
  query<T = any>(sql: string, params?: any[]): Promise<QueryResult<T>>;
  end?(): Promise<void>;
}

let customDbClient: DbClient | null = null;
let cachedClient: DbClient | null = null;
let cachedPostgresSql: any = null;
let cachedPgPool: any = null;

export function setDbClient(client: DbClient | null) {
  customDbClient = client;
}

export function resetDbClient() {
  customDbClient = null;
  cachedClient = null;
}

export async function getDbClient(envOverrides?: Record<string, string>): Promise<DbClient> {
  if (customDbClient) {
    return customDbClient;
  }

  if (cachedClient) {
    return cachedClient;
  }

  const connectionString =
    getEnv('DATABASE_URL', envOverrides) ||
    getEnv('SUPABASE_DB_URL', envOverrides) ||
    getEnv('POSTGRES_URL', envOverrides);

  if (!connectionString) {
    throw new Error('Database connection string is not configured (missing DATABASE_URL or SUPABASE_DB_URL).');
  }

  // Deno / Supabase Edge Runtime: use postgres.js
  if (typeof Deno !== 'undefined') {
    try {
      let postgresModule: any;
      try {
        postgresModule = await import('npm:postgres@^3.4.4');
      } catch {
        postgresModule = await import('postgres');
      }
      const postgresFn = postgresModule.default || postgresModule;
      if (!cachedPostgresSql) {
        cachedPostgresSql = postgresFn(connectionString, {
          max: 5,
          idle_timeout: 10,
          connect_timeout: 5,
          ssl: getEnv('DATABASE_SSL', envOverrides) === 'false' ? false : 'require',
        });
      }

      cachedClient = {
        async query<T = any>(queryString: string, params: any[] = []): Promise<QueryResult<T>> {
          const rows = await cachedPostgresSql.unsafe(queryString, params);
          return {
            rows: Array.from(rows) as T[],
            rowCount: rows.length,
          };
        },
        async end() {
          if (cachedPostgresSql) {
            await cachedPostgresSql.end();
            cachedPostgresSql = null;
          }
        },
      };
      return cachedClient;
    } catch (err: any) {
      console.error('Edge Runtime DB initialization error:', err?.message || err);
      throw new Error(`Failed to initialize database connection in Edge Runtime: ${err?.message || 'Unknown error'}`);
    }
  }

  // Node runtime: use pg
  try {
    const pg = await import('pg');
    const Pool = pg.Pool || (pg.default && (pg.default as any).Pool);
    if (!cachedPgPool) {
      cachedPgPool = new Pool({
        connectionString,
        ssl: getEnv('DATABASE_SSL', envOverrides) === 'false' ? false : { rejectUnauthorized: false },
      });
    }

    cachedClient = {
      async query<T = any>(queryString: string, params: any[] = []): Promise<QueryResult<T>> {
        const result = await cachedPgPool.query(queryString, params);
        return {
          rows: result.rows as T[],
          rowCount: result.rowCount ?? result.rows.length,
        };
      },
      async end() {
        if (cachedPgPool) {
          await cachedPgPool.end();
          cachedPgPool = null;
        }
      },
    };
    return cachedClient;
  } catch {
    throw new Error('Failed to initialize database client');
  }
}

/**
 * Execute a sequence of queries inside an isolated database transaction.
 * Automatically executes BEGIN, COMMIT on success, or ROLLBACK on failure.
 */
export async function withTransaction<T>(
  callback: (client: DbClient) => Promise<T>,
  envOverrides?: Record<string, string>
): Promise<T> {
  if (customDbClient) {
    // If a mock DbClient is injected for tests, wrap in simulated transaction
    try {
      await customDbClient.query('BEGIN');
      const result = await callback(customDbClient);
      await customDbClient.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await customDbClient.query('ROLLBACK');
      } catch {
        // ignore rollback error on mock
      }
      throw err;
    }
  }

  const connectionString =
    getEnv('DATABASE_URL', envOverrides) ||
    getEnv('SUPABASE_DB_URL', envOverrides) ||
    getEnv('POSTGRES_URL', envOverrides);

  if (!connectionString) {
    throw new Error('Database connection string is not configured.');
  }

  if (typeof Deno !== 'undefined') {
    let postgresModule: any;
    try {
      postgresModule = await import('npm:postgres@^3.4.4');
    } catch {
      postgresModule = await import('postgres');
    }
    const postgresFn = postgresModule.default || postgresModule;
    if (!cachedPostgresSql) {
      cachedPostgresSql = postgresFn(connectionString, {
        max: 5,
        idle_timeout: 10,
        connect_timeout: 5,
        ssl: getEnv('DATABASE_SSL', envOverrides) === 'false' ? false : 'require',
      });
    }

    return await cachedPostgresSql.begin(async (txSql: any) => {
      const txClient: DbClient = {
        async query<R = any>(queryString: string, params: any[] = []): Promise<QueryResult<R>> {
          const rows = await txSql.unsafe(queryString, params);
          return {
            rows: Array.from(rows) as R[],
            rowCount: rows.length,
          };
        },
      };
      return await callback(txClient);
    });
  }

  // Node runtime with pg
  const pg = await import('pg');
  const Pool = pg.Pool || (pg.default && (pg.default as any).Pool);
  if (!cachedPgPool) {
    cachedPgPool = new Pool({
      connectionString,
      ssl: getEnv('DATABASE_SSL', envOverrides) === 'false' ? false : { rejectUnauthorized: false },
    });
  }

  const client = await cachedPgPool.connect();
  try {
    await client.query('BEGIN');
    const txClient: DbClient = {
      async query<R = any>(queryString: string, params: any[] = []): Promise<QueryResult<R>> {
        const result = await client.query(queryString, params);
        return {
          rows: result.rows as R[],
          rowCount: result.rowCount ?? result.rows.length,
        };
      },
    };
    const result = await callback(txClient);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  } finally {
    client.release();
  }
}
