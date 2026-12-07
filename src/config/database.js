import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Fallback seed data used in development when direct TCP DATABASE_URL is not configured
 * and queries are routed through Supabase / mock store.
 */
const FALLBACK_DATA = {
  wards: [
    { id: 'ward-01', ward_number: 1, name: 'Ward 1 — North Quarter', zone_name: 'North', description: 'Commercial core & municipal market', supervisor_id: 'prof-sup-01', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: 'ward-02', ward_number: 2, name: 'Ward 2 — Central Promenade', zone_name: 'Central', description: 'Pedestrian plaza & transit corridor', supervisor_id: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: 'ward-03', ward_number: 3, name: 'Ward 3 — South Harbor', zone_name: 'South', description: 'Residential waterfront & public parks', supervisor_id: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  ],
  waste_categories: [
    { id: 'cat-01', code: 'GENERAL', name: 'General Municipal', description: 'Mixed non-recyclable solid waste', color_code: '#46636c', is_active: true, created_at: new Date().toISOString() },
    { id: 'cat-02', code: 'ORGANIC', name: 'Organic & Green Waste', description: 'Compostable food and botanical waste', color_code: '#14b88a', is_active: true, created_at: new Date().toISOString() },
    { id: 'cat-03', code: 'RECYCLABLE', name: 'Dry Recyclables', description: 'Plastic, paper, card, and metal', color_code: '#2f5bff', is_active: true, created_at: new Date().toISOString() },
    { id: 'cat-04', code: 'HAZARDOUS', name: 'Sanitary / Hazardous', description: 'Requires certified protective handling', color_code: '#ff5a2c', is_active: true, created_at: new Date().toISOString() },
  ],
  profiles: [
    { id: 'prof-admin-01', clerk_user_id: 'mock_clerk_admin_01', email: 'admin@municipal.gov', full_name: 'Dev Admin User', role: 'admin', is_active: true, created_at: new Date().toISOString() },
    { id: 'prof-sup-01', clerk_user_id: 'mock_clerk_sup_01', email: 'supervisor.w101@example.com', full_name: 'Supervisor Sunita', role: 'admin', ward_id: 'ward-01', is_active: true, created_at: new Date().toISOString() },
    { id: 'prof-drv-01', clerk_user_id: 'mock_clerk_drv_01', email: 'driver.ravi@example.com', full_name: 'Driver Rajesh M.', role: 'admin', ward_id: 'ward-01', is_active: true, created_at: new Date().toISOString() },
    { id: 'prof-cit-01', clerk_user_id: 'mock_clerk_cit_01', email: 'citizen.priya@example.com', full_name: 'Citizen Anita K.', role: 'citizen', is_active: true, created_at: new Date().toISOString() },
  ],
  bins: [
    { id: 'bin-01', bin_code: 'BIN-01', ward_id: 'ward-01', category_id: 'cat-01', latitude: 12.9716, longitude: 77.5946, address_description: 'Plaza West, near Civic Fountain', status: 'full' },
    { id: 'bin-02', bin_code: 'BIN-02', ward_id: 'ward-01', category_id: 'cat-02', latitude: 12.9734, longitude: 77.5962, address_description: 'Market Lane, stall 14 rear bay', status: 'active' },
  ],
  waste_reports: [
    { id: 'rep-101', report_number: 'REP-202610-0101', ward_id: 'ward-01', category_id: 'cat-01', latitude: 12.9716, longitude: 77.5946, address_description: 'Plaza West, near Civic Fountain', description: 'Public receptacle overflowing after weekend street fair.', priority: 'high', status: 'submitted', created_at: new Date().toISOString() },
    { id: 'rep-102', report_number: 'REP-202610-0102', ward_id: 'ward-01', category_id: 'cat-02', latitude: 12.9734, longitude: 77.5962, address_description: 'Market Lane, stall 14 rear bay', description: 'Vegetable trimmings bin reached capacity.', priority: 'medium', status: 'assigned', created_at: new Date().toISOString() },
  ],
  notifications: [
    { id: 'notif-1', recipient_id: 'citizen-01', recipient_role: 'citizen', title: 'Dustbin Cleaned', message: 'Dustbin at Harbor Promenade cleaned.', is_read: false, created_at: new Date().toISOString() },
    { id: 'notif-2', recipient_id: 'admin-01', recipient_role: 'admin', title: 'New Pickup Task', message: 'Pickup task at Grand Boulevard.', is_read: false, created_at: new Date().toISOString() },
  ],
};

/**
 * Build PostgreSQL pool configuration from environment variables.
 */
export function buildPoolConfig(env = process.env) {
  const config = {};

  if (env.DATABASE_URL) {
    config.connectionString = env.DATABASE_URL;
  }

  const isSslDisabled = env.DATABASE_SSL === 'false' || env.PGSSLMODE === 'disable';

  if (!isSslDisabled) {
    const ssl = { rejectUnauthorized: true };
    const caPath = env.DATABASE_CA_PATH
      || resolve(__dirname, '..', '..', 'certs', 'supabase-ca.crt');

    if (existsSync(caPath)) {
      ssl.ca = readFileSync(caPath, 'utf8');
    }

    config.ssl = ssl;
  }

  config.max = Number(env.PG_POOL_MAX) || 10;
  config.idleTimeoutMillis = Number(env.PG_IDLE_TIMEOUT) || 30000;
  config.connectionTimeoutMillis = Number(env.PG_CONNECT_TIMEOUT) || 5000;

  return config;
}

/**
 * Factory function to create a new pg.Pool with safe error logging.
 */
export function createPool(customConfig) {
  const poolConfig = customConfig || buildPoolConfig();
  const newPool = new Pool(poolConfig);

  newPool.on('error', (err) => {
    console.error('Unexpected database pool error:', err.message);
  });

  return newPool;
}

let defaultPool = null;

export function getPool() {
  if (!defaultPool) {
    defaultPool = createPool();
  }
  return defaultPool;
}

export function setPool(customPool) {
  defaultPool = customPool;
}

export async function closePool() {
  if (defaultPool) {
    const p = defaultPool;
    defaultPool = null;
    await p.end();
  }
}

/**
 * Fallback query handler when DATABASE_URL is not configured.
 */
function handleFallbackQuery(text, params = []) {
  const normalized = text.trim();

  if (/SELECT\s+1/i.test(normalized)) {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }

  for (const [table, rows] of Object.entries(FALLBACK_DATA)) {
    const tableRegex = new RegExp(`FROM\\s+${table}\\b`, 'i');
    if (tableRegex.test(normalized)) {
      if (/WHERE\s+id\s*=\s*\$1/i.test(normalized) && params[0]) {
        const found = rows.find((r) => r.id === params[0]);
        return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
      }
      return { rows: [...rows], rowCount: rows.length };
    }
  }

  return { rows: [], rowCount: 0 };
}

/**
 * Execute a parameterized SQL query on the default pool.
 */
export async function query(text, params) {
  if (defaultPool) {
    return defaultPool.query(text, params);
  }
  if (!process.env.DATABASE_URL) {
    return handleFallbackQuery(text, params);
  }
  return getPool().query(text, params);
}

/**
 * Execute a callback within an isolated database transaction.
 */
export async function withTransaction(callback) {
  if (!process.env.DATABASE_URL && !defaultPool) {
    const mockClient = {
      query: (t, p) => handleFallbackQuery(t, p),
    };
    return callback(mockClient);
  }

  const p = getPool();
  const client = await p.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('Warning: Transaction rollback failed:', rollbackErr.message);
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Lightweight connectivity check.
 */
export async function checkConnection(poolInstance) {
  try {
    if (poolInstance) {
      await poolInstance.query('SELECT 1');
      return true;
    }
    if (process.env.DATABASE_URL) {
      const p = getPool();
      await p.query('SELECT 1');
      return true;
    }
    if (process.env.SUPABASE_URL) {
      // Supabase is configured in .env
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export const pool = new Proxy({}, {
  get(target, prop, receiver) {
    return Reflect.get(getPool(), prop, receiver);
  },
});
