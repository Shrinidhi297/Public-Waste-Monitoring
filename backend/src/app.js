import {guestReports} from './routes/guestReports.js';
import {wardless,wardlessRoutes,wardlessReady} from './services/wardless.js';
import { referenceHealth, usePublicReference } from './services/supabaseReference.js';
import {access,requestContext,limitOperations,validateInput} from './security/policy.js';
import {invalidateBoards} from './services/notifications.js';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import portal from './routes/portal.js';
import { extractAuth, requireRole } from './middlewares/auth.js';
import { createRateLimiter } from './middlewares/rateLimiter.js';
import wardsRouter from './routes/wards.js';
import categoriesRouter from './routes/categories.js';
import reportsRouter from './routes/reports.js';
import assignmentsRouter from './routes/assignments.js';
import verificationRouter from './routes/verification.js';
import adminRouter from './routes/admin.js';
import driverRouter from './routes/driver.js';
import notificationsRouter from './routes/notifications.js';
import analyticsRouter from './routes/analytics.js';
import vehiclesRouter from './routes/vehicles.js';
import routingRouter from './routes/routing.js';
import aiRouter from './routes/ai.js';
import uploadsRouter from './routes/uploads.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDistDir = path.resolve(__dirname, '../../frontend/dist');
const frontendIndexPath = path.join(frontendDistDir, 'index.html');

const app = express();
const operationalMetrics = {
  requests_total: 0,
  errors_4xx: 0,
  errors_5xx: 0,
  started_at: new Date().toISOString(),
};

app.use((req, res, next) => {
  operationalMetrics.requests_total += 1;
  res.once('finish', () => {
    if (res.statusCode >= 500) operationalMetrics.errors_5xx += 1;
    else if (res.statusCode >= 400) operationalMetrics.errors_4xx += 1;
  });
  next();
});

app.use('/api/v1',requestContext);

// Secure HTTP headers (allow external Clerk, Supabase, Google Fonts, and map tiles for the served SPA)
app.use(
  helmet({
    contentSecurityPolicy: { reportOnly:process.env.CSP_ENFORCE!=='true',directives:{
  defaultSrc:["'self'"],scriptSrc:["'self'","https://*.clerk.accounts.dev","https://*.clerk.com","https://challenges.cloudflare.com"],
  connectSrc:["'self'","https://*.clerk.accounts.dev","https://*.clerk.com","https://*.supabase.co","https://nominatim.openstreetmap.org"],
  imgSrc:["'self'","data:","blob:","https:"],workerSrc:["'self'","blob:"],frameSrc:["'self'","https://challenges.cloudflare.com","https://*.clerk.accounts.dev"],
  objectSrc:["'none'"],frameAncestors:["'none'"],baseUri:["'self'"]
}},
    crossOriginEmbedderPolicy: false,
  })
);

// CORS configuration using environment-based allowlist
const defaultDevOrigins = [
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:5000',
  'http://127.0.0.1:5000',
];
const configuredOrigins = (process.env.FRONTEND_ORIGINS || process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const allowedOrigins =
  process.env.NODE_ENV === 'production'
    ? configuredOrigins
    : Array.from(new Set([...defaultDevOrigins, ...configuredOrigins]));

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. server-to-server, curl, mobile apps)
      if (!origin) {
        return callback(null, true);
      }

      // In non-production only, allow wildcard if explicitly configured
      if (process.env.NODE_ENV !== 'production' && allowedOrigins.includes('*')) {
        return callback(null, true);
      }

      // Check against explicit allowlist
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      const corsError = new Error('Not allowed by CORS');
      corsError.statusCode = 403;
      callback(corsError);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',

    ],
    exposedHeaders: ['Content-Range', 'X-Total-Count'],
    maxAge: 86400,
  })
);

app.use('/api/v1',createRateLimiter({windowMs:60000,max:300,keyPrefix:'api'}));
app.use('/api/v1',guestReports);
app.use(express.json({ limit: '1mb' }));

// Authentication context extraction middleware
app.use(extractAuth);

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    metrics: {
      requests_total: operationalMetrics.requests_total,
      errors_4xx: operationalMetrics.errors_4xx,
      errors_5xx: operationalMetrics.errors_5xx,
      started_at: operationalMetrics.started_at,
    },
  });
});

let readinessCheck = null;

/**
 * Configure the database readiness check function.
 * @param {() => Promise<boolean>} checkConnectionFn
 */
export function mountReadiness(checkConnectionFn) {
  readinessCheck = checkConnectionFn;
}

// Database readiness endpoint
app.get('/ready', async (req, res, next) => {
  try {
    const dbReady = wardless() ? await wardlessReady() : readinessCheck ? await readinessCheck() : false;
    const status = dbReady ? 'ready' : 'unavailable';
    const httpStatus = dbReady ? 200 : 503;

    res.status(httpStatus).json({
      status,
      timestamp: new Date().toISOString(),
      checks: {
        database: dbReady ? 'connected' : wardless() ? 'wardless_rpc_unavailable' : usePublicReference() ? 'not_configured' : 'disconnected',
        ...(!dbReady && usePublicReference() ? { supabase: await referenceHealth() } : {}),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Stricter rate limiter for report creation and public mutations (30 req/min)
const reportMutationLimiter = createRateLimiter({
  windowMs: 60000,
  max: 30,
  keyPrefix: 'rep_post',
  message: 'Too many reports submitted. Please wait before submitting more.',
});

// Enforce Cache-Control: no-store on sensitive authenticated API routes
app.use('/api/v1', (req, res, next) => {
  // Allow caching only on GET for public reference data
  if (req.method === 'GET' && (req.path === '/wards' || req.path === '/categories')) {
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  } else {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
});

// API Routes
app.use('/api/v1', access, limitOperations, validateInput);
app.post('/api/v1/reports', reportMutationLimiter);
app.use('/api/v1',(req,res,next)=>{
  if(req.method!=='GET' && /^\/(reports|assignments|verification)(\/|$)/.test(req.path) && !['/reports/check-duplicate','/reports/sync-profile'].includes(req.path)){
    res.once('finish',()=>{if(res.statusCode<300 && res.locals.reportId)void invalidateBoards(res.locals.reportId).catch(()=>console.warn('Live refresh deferred to polling.'));});
  }
  next();
});
app.use('/api/v1',wardlessRoutes);
app.get('/api/v1/session',(req,res)=>res.json({data:{id:req.user.id,role:req.user.role}}));
app.use('/api/v1', portal);
app.use('/api/v1/wards', wardsRouter);
app.use('/api/v1/categories', categoriesRouter);
app.use('/api/v1/reports', reportsRouter);
app.use('/api/v1/assignments', requireRole('admin'), assignmentsRouter);
app.use('/api/v1/verification', verificationRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/driver', driverRouter);
app.use('/api/v1/notifications', notificationsRouter);
app.use('/api/v1/analytics', analyticsRouter);
app.use('/api/v1/vehicles', vehiclesRouter);
app.use('/api/v1/routes', routingRouter);
app.use('/api/v1/ai', aiRouter);
app.use('/api/v1/uploads', uploadsRouter);

// Serve built frontend static assets and SPA fallback for browser navigation
if (fs.existsSync(frontendDistDir)) {
  app.use(express.static(frontendDistDir));

  app.use((req, res, next) => {
    const acceptsHtml = (req.headers.accept || '').includes('text/html');
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      !req.path.startsWith('/api/') &&
      acceptsHtml &&
      fs.existsSync(frontendIndexPath)
    ) {
      return res.sendFile(frontendIndexPath);
    }
    return next();
  });
}

// 404 Not Found handler for unmatched routes
app.use((req, res) => {
  res.status(404).json({
    status: 'error',
    message: 'Not Found',
  });
});

/**
 * Scrub sensitive credentials, tokens, and database passwords from error logs.
 * @param {string} message
 * @returns {string}
 */
export function sanitizeLogMessage(message) {
  if (typeof message !== 'string') return 'Internal Server Error';
  return message
    .replace(/Bearer\s+[^\s]+/gi,'Bearer [REDACTED]')
    .replace(/([?&](?:token|signature|apikey)=)[^&\s]+/gi,'$1[REDACTED]')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g,'[REDACTED]')
    .replace(/postgres(?:ql)?:\/\/[^\s@]+:[^\s@]+@/gi, 'postgres://[REDACTED]:[REDACTED]@')
    .replace(/(whsec_|sk_live_|sk_test_|pk_live_|pk_test_)[a-zA-Z0-9_-]+/g, '$1[REDACTED]');
}

/**
 * Centralized error-handling middleware.
 * Returns generic error messages and guarantees stack traces, SQL, and internal details
 * are never exposed to clients or leaked to logs.
 */
export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err.code === 'WARDLESS_UNAVAILABLE') return res.status(503).json({ status:'error', message:'The municipal service is not configured for this project.' });
  if (err.code === 'REFERENCE_MISSING') {
    return res.status(503).json({ status: 'error', message: 'The requested reference table is unavailable in Supabase.' });
  }
  if (err.code === 'DATABASE_UNAVAILABLE' || err.code === 'REFERENCE_UNAVAILABLE') {
    return res.status(503).json({ status: 'error', message: 'The municipal data service is unavailable. Contact the project administrator.' });
  }
  if (['ECONNREFUSED','ENOTFOUND','ETIMEDOUT','57P01','08006'].includes(err.code)) {
    return res.status(503).json({status:'error',message:'Database unavailable. Retry later.'});
  }
  const statusCode = typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
    ? err.statusCode
    : (typeof err.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500);

  // Safe logging: log sanitized error message only; never dump connection strings, credentials, or stack traces
  console.error('Request failed',res.locals?.requestId||'untracked',statusCode);

  res.status(statusCode).json({
    status: 'error',
    message: statusCode >= 500 ? 'Internal Server Error' : err.type==='entity.parse.failed'?'Invalid JSON.': sanitizeLogMessage(err.message || 'An error occurred'),
    timestamp: new Date().toISOString(),
  });
}

app.use(errorHandler);

export default app;
