import 'dotenv/config';
import {wardless,wardlessReady} from './services/wardless.js';
import app, { mountReadiness } from './app.js';
import { query, closePool, checkConnection } from './config/database.js';
import { createShutdownHandler } from './shutdown.js';

import {checkConfiguration,checkRuntime} from './security/readiness.js';
import {persistEvent} from './security/policy.js';
checkConfiguration();
if(!wardless() && process.env.NODE_ENV==='production')await checkRuntime(query);
if(!wardless()) app.locals.securityEvents=persistEvent;

const PORT = Number(process.env.PORT) || 5000;
const HOST = process.env.HOST || '0.0.0.0';
const NODE_ENV = process.env.NODE_ENV || 'development';
const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10000;

// Mount the database readiness endpoint
mountReadiness(checkConnection);

// Verify database connectivity at startup
try {
  const dbReady = wardless() ? await wardlessReady() : await checkConnection();
  if (dbReady) {
    if (process.env.DATABASE_URL) {
      console.log('Database connection verified (PostgreSQL).');
    } else if (process.env.SUPABASE_URL) {
      console.log(`Database connection verified (Supabase: ${process.env.SUPABASE_URL}).`);
    } else {
      console.log('Database connection verified.');
    }
  } else {
    console.warn(wardless() ? 'Wardless service is unavailable. Check /ready.' : process.env.DATABASE_URL ? 'PostgreSQL is unreachable.' : 'PostgreSQL connection not configured. See /ready for reference data availability.');
  }
} catch (err) {
  console.warn('Warning: Database connectivity check failed:', err.message);
}

const server = app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://localhost:${PORT} [${NODE_ENV}]`);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.warn(`[backend] Port ${PORT} is already in use by an active instance. Existing server is serving traffic on http://localhost:${PORT}`);
    return;
  }
  console.error('Failed to start server:', error.message);
  process.exit(1);
});

const shutdown = createShutdownHandler(server, closePool, {
  timeoutMs: SHUTDOWN_TIMEOUT_MS,
});

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export default server;
