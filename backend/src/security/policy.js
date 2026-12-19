import { randomUUID } from 'node:crypto';
import { createRateLimiter } from '../middlewares/rateLimiter.js';
import { query } from '../config/database.js';
import { requireRole } from '../middlewares/auth.js';

export const adminRoutes = [
  'admin',
  'analytics',
  'assignments',
  'verification',
  'vehicles',
  'driver',
  'routes',
];
const member = requireRole('citizen', 'admin');
const staff = requireRole('admin');
const guarded = ['reports', 'notifications', 'ai', 'uploads', 'session'];
export function hasSecondFactor(claims, recent = false) {
  const age = claims?.fva?.[1];
  return Number.isInteger(age) && age >= 0 && (!recent || age <= 10);
}

export function access(req, res, next) {
  const section = req.path.split('/')[1]?.toLowerCase();
  if (req.query.token !== undefined)
    return res.status(400).json({ status: 'error', message: 'Tokens must use Authorization.' });
  if (req.path === '/reports/sync-profile' && req.method === 'POST' && req.clerkClaims) return next();
  const sensitive =
    /^\/admin\/users\/[^/]+\/(role|status)\/?$/i.test(req.path) || /^\/reports\/export\//i.test(req.path);
  if (
    req.user?.role === 'admin' &&
    (process.env.NODE_ENV === 'production' || process.env.ADMIN_MFA_REQUIRED === 'true') &&
    !hasSecondFactor(req.user.tokenClaims, sensitive)
  ) {
    return res
      .status(403)
      .json({ status: 'error', code: 'MFA_REQUIRED', message: 'Sign in again with a second factor.' });
  }
  if (adminRoutes.includes(section) || sensitive || /^\/reports\/escalations/i.test(req.path))
    return staff(req, res, next);
  if (guarded.includes(section)) return member(req, res, next);
  next();
}

const SAFE_REQUEST_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function requestContext(req, res, next) {
  const path = req.originalUrl.split('?')[0].toLowerCase();
  const incomingId = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'].trim() : '';
  const requestId = SAFE_REQUEST_ID_REGEX.test(incomingId) ? incomingId : randomUUID();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=(), payment=()');
  res.setHeader('Cache-Control', 'private, no-store');
  res.once('finish', () => {
    const status = res.statusCode;
    const action =
      { 401: 'authentication_failed', 403: 'access_denied', 429: 'rate_limited' }[status] ||
      (path.startsWith('/api/v1/webhooks/') && status >= 400
        ? 'webhook_rejected'
        : path === '/api/v1/reports/export/csv' && status === 200
          ? 'report_export'
          : null);
    if (!action) return;
    const event = { requestId, action, status, actor: req.user?.id || null };
    if (req.app.locals.securityEvents)
      req.app.locals
        .securityEvents(event)
        .catch(() => console.error('Audit persistence unavailable', requestId));
  });
  next();
}
export async function persistEvent({ requestId, action, status, actor }) {
  await query(
    'INSERT INTO security_audit_events(request_id,event_type,http_status,actor_id) VALUES($1,$2,$3,$4)',
    [requestId, action, status, actor],
  );
}
const rules = [
  ['sync', /^\/reports\/sync-profile\/?$/i, 10],
  ['report', /^\/reports\/?$/i, 10],
  ['duplicate', /^\/reports\/check-duplicate\/?$/i, 30],
  ['upload', /^\/uploads\//i, 20],
  ['verification', /^\/verification\//i, 30],
  ['users', /^\/admin\/users\//i, 5],
  ['export', /^\/reports\/export\//i, 5],
  ['classify', /^\/ai\//i, 10],
  ['routing', /^\/routes\//i, 10],
].map(([keyPrefix, pattern, max]) => ({
  pattern,
  keyPrefix,
  max,
  limiter: createRateLimiter({ keyPrefix, max, byUser: true }),
}));
export async function limitOperations(req, res, next) {
  const match = rules.find(
    (r) => r.pattern.test(req.path) && (r.keyPrefix === 'export' || !['GET', 'HEAD'].includes(req.method)),
  );
  if (match && (process.env.NODE_ENV === 'production' || process.env.RATE_LIMIT_STORE === 'postgres')) {
    const key = match.keyPrefix + ':' + (req.user?.id || req.clerkClaims?.sub || req.ip);
    const {
      rows: [row],
    } = await query(
      `INSERT INTO security_limits AS s(bucket,hits,expires_at) VALUES($1,1,now()+interval '60 seconds')
      ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN s.expires_at<=now() THEN 1 ELSE s.hits+1 END,
      expires_at=CASE WHEN s.expires_at<=now() THEN excluded.expires_at ELSE s.expires_at END
      RETURNING hits,ceil(extract(epoch FROM expires_at-now())) AS retry`,
      [key],
    );
    if (row.hits > match.max)
      return res
        .set('Retry-After', String(row.retry))
        .status(429)
        .json({ status: 'error', message: 'Too many requests.' });
    return next();
  }
  return match ? match.limiter(req, res, next) : next();
}
const limits = {
  description: 2000,
  address_description: 500,
  reason: 1000,
  notes: 1000,
  driver_notes: 1000,
  supervisor_notes: 1000,
  comments: 1000,
  file_name: 255,
  photo_url: 2048,
  after_photo_url: 2048,
  full_name: 100,
  phone_number: 20,
  idempotency_key: 100,
  name: 100,
  code: 50,
  role: 20,
};
const protectedKeys = [
  'admin_id',
  'assigned_by',
  'verified_by',
  'resolved_at',
  'audit_trail',
  'verification_status',
  'is_escalated',
  'reporter_id',
  'changed_by',
  'clerk_user_id',
  'submitted_by',
];
export function validateInput(req, res, next) {
  const fail = (message) => res.status(400).json({ status: 'error', message });
  if (req.path.startsWith('/webhooks/')) return next();
  for (const [name, value] of Object.entries(req.query)) {
    if (typeof value !== 'string' || value.length > 512) return fail('Invalid query parameter.');
    if (
      ['page', 'limit'].includes(name) &&
      (!/^[1-9][0-9]{0,6}$/.test(value) || (name === 'limit' && Number(value) > 100))
    )
      return fail('Invalid pagination.');
  }
  const data = req.body;
  if (data === undefined) return next();
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('Expected a JSON object.');
  for (const [name, value] of Object.entries(data)) {
    if (protectedKeys.includes(name) || ['__proto__', 'prototype', 'constructor'].includes(name))
      return fail('Protected field.');
    if (name === 'role' && !/^\/admin\/users\/[^/]+\/role\/?$/i.test(req.path))
      return fail('Protected field.');
    if (name === 'is_active' && !/^\/admin\/(users\/[^/]+\/status|categories\/[^/]+)\/?$/i.test(req.path))
      return fail('Protected field.');
    if (
      Object.hasOwn(limits, name) &&
      value != null &&
      (typeof value !== 'string' || value.length > limits[name])
    )
      return fail('Invalid text field.');
    if (typeof value === 'string' && value.includes('\0')) return fail('Invalid text.');
  }
  if (data.waypoints?.length > 100) return fail('Maximum 100 waypoints.');
  if (data.scheduled_date != null) {
    const date = new Date(data.scheduled_date);
    if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== data.scheduled_date)
      return fail('Invalid scheduled_date.');
  }
  for (const point of [
    data,
    ...(Array.isArray(data.waypoints) ? data.waypoints : []),
    ...(data.start_location ? [data.start_location] : []),
  ]) {
    if (!point || typeof point !== 'object') return fail('Invalid location.');
    for (const key of ['latitude', 'longitude'])
      if (
        point[key] != null &&
        typeof point[key] !== 'number' &&
        (typeof point[key] !== 'string' || !/^[-+]?\d+(\.\d+)?$/.test(point[key]))
      )
        return fail('Invalid coordinates.');
  }
  next();
}
