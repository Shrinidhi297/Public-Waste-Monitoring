import { query as defaultQuery } from '../config/database.js';

export const VALID_NOTIFICATION_TYPES = [
  'NEW_REPORT',
  'TASK_ASSIGNED',
  'TASK_COMPLETED',
  'report_update',
  'assignment_dispatch',
  'bin_alert',
  'verification_required',
  'system',
];

/**
 * In-memory connection manager for Server-Sent Events (SSE).
 * Tracks online users and their active connection responses.
 */
const activeUserConnections = new Map(); // userId -> Set<res>
const activeRoleConnections = new Map(); // role -> Set<{ userId, res }>

/**
 * Register an active SSE client connection.
 * @param {string} userId - User UUID
 * @param {string} role - User role (citizen, admin)
 * @param {import('express').Response} res - Express response object
 */
export function registerClient(userId, role, res) {
  if (!userId || !res) return;

  // Add to user map
  if (!activeUserConnections.has(userId)) {
    activeUserConnections.set(userId, new Set());
  }
  activeUserConnections.get(userId).add(res);

  // Add to role map
  const normalizedRole = (role || 'citizen').toLowerCase();
  if (!activeRoleConnections.has(normalizedRole)) {
    activeRoleConnections.set(normalizedRole, new Set());
  }
  activeRoleConnections.get(normalizedRole).add({ userId, res });
}

/**
 * Unregister an SSE client connection when closed/disconnected.
 * @param {string} userId - User UUID
 * @param {import('express').Response} res - Express response object
 */
export function unregisterClient(userId, res) {
  if (userId && activeUserConnections.has(userId)) {
    const userSet = activeUserConnections.get(userId);
    userSet.delete(res);
    if (userSet.size === 0) {
      activeUserConnections.delete(userId);
    }
  }

  // Remove from role map
  for (const [role, conns] of activeRoleConnections.entries()) {
    for (const item of conns) {
      if (item.res === res || (userId && item.userId === userId && item.res === res)) {
        conns.delete(item);
      }
    }
    if (conns.size === 0) {
      activeRoleConnections.delete(role);
    }
  }
}

/**
 * Server-side check if a user is currently logged in with an active real-time connection.
 * Never trusts client input.
 * @param {string} userId
 * @returns {boolean}
 */
export function isUserOnline(userId) {
  if (!userId) return false;
  const conns = activeUserConnections.get(userId);
  return Boolean(conns && conns.size > 0);
}

/**
 * Get count of active connections for a user.
 * @param {string} userId
 * @returns {number}
 */
export function getUserConnectionCount(userId) {
  return activeUserConnections.get(userId)?.size || 0;
}

/**
 * Clear all registered SSE connections (useful for testing teardown).
 */
export function clearAllConnections() {
  activeUserConnections.clear();
  activeRoleConnections.clear();
}

/**
 * Send real-time SSE notification directly to an online user.
 * @param {string} recipientId
 * @param {Object} notification
 * @returns {boolean} true if dispatched to at least one active connection
 */
export function sendRealtimeNotification(recipientId, notification) {
  if (!isUserOnline(recipientId)) return false;

  const conns = activeUserConnections.get(recipientId);
  const payload = `event: notification\ndata: ${JSON.stringify(notification)}\n\n`;

  let sent = false;
  for (const res of conns) {
    try {
      res.write(payload);
      sent = true;
    } catch {
      // dead socket cleanup will handle on close
    }
  }
  return sent;
}

const LEGACY_SHARED_RECIPIENTS = new Set(['citizen-01', 'all', 'broadcast', 'legacy-unscoped', '']);
const ALLOWED_BROADCAST_ROLES = new Set(['admin', 'supervisor', 'driver']);

/**
 * Broadcast real-time SSE notification to all online users with a specific staff role.
 * Regular users ('citizen') must NEVER receive role-wide broadcasts — only targeted recipientId delivery.
 * @param {string} role
 * @param {Object} notification
 * @returns {number} number of connections dispatched to
 */
export function broadcastToRole(role, notification) {
  const normalizedRole = (role || '').toLowerCase();
  if (!ALLOWED_BROADCAST_ROLES.has(normalizedRole)) {
    return 0;
  }
  const conns = activeRoleConnections.get(normalizedRole);
  if (!conns || conns.size === 0) return 0;

  const payload = `event: notification\ndata: ${JSON.stringify(notification)}\n\n`;
  let dispatched = 0;
  for (const item of conns) {
    try {
      item.res.write(payload);
      dispatched++;
    } catch {
      // client cleanup
    }
  }
  return dispatched;
}

/**
 * Dispatch an in-app notification to a user.
 *
 * @param {import('pg').PoolClient | { query: Function }} [clientOrParams]
 * @param {Object} [maybeParams]
 * @returns {Promise<Object | null>}
 */
export async function createNotification(clientOrParams, maybeParams) {
  let db = defaultQuery;
  let params = clientOrParams;

  if (maybeParams !== undefined) {
    params = maybeParams;
    if (clientOrParams?.query) {
      db = clientOrParams.query.bind(clientOrParams);
    } else if (typeof clientOrParams === 'function') {
      db = clientOrParams;
    } else {
      db = defaultQuery;
    }
  } else if (clientOrParams && typeof clientOrParams.query === 'function') {
    db = clientOrParams.query.bind(clientOrParams);
  }

  const {
    recipient_id,
    recipient_role = 'citizen',
    report_id = null,
    title,
    message,
    type,
    entity_type = null,
    entity_id = null,
  } = params || {};

  const trimmedRecipientId = typeof recipient_id === 'string' ? recipient_id.trim() : '';
  if (!trimmedRecipientId || LEGACY_SHARED_RECIPIENTS.has(trimmedRecipientId) || !title || !message || !type) {
    return null;
  }

  const normalizedRole = (typeof recipient_role === 'string' && recipient_role.trim().length > 0)
    ? recipient_role.trim().toLowerCase()
    : 'citizen';

  if (!VALID_NOTIFICATION_TYPES.includes(type)) {
    return null;
  }

  const cleanTitle = String(title).trim().slice(0, 150);
  const cleanMessage = String(message).trim();
  const linkedReportId = report_id || (entity_type === 'waste_report' ? entity_id : null);

  const sql = `
    INSERT INTO notifications (
      recipient_id,
      recipient_role,
      report_id,
      title,
      message,
      type,
      entity_type,
      entity_id
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    RETURNING id, recipient_id, recipient_role, report_id, title, message, type, entity_type, entity_id, is_read, created_at
  `;

  try {
    const result = await db(sql, [
      trimmedRecipientId,
      normalizedRole,
      linkedReportId,
      cleanTitle,
      cleanMessage,
      type,
      entity_type,
      entity_id,
    ]);
    return result.rows ? result.rows[0] : null;
  } catch (err) {
    console.error('Failed to create in-app notification:', err.message);
    return null;
  }
}

/**
 * Role-based notification dispatcher implementing Option B:
 * - Stores notification in DB as unread so it appears upon next login.
 * - For USER completion notifications: dispatches real-time SSE if and only if
 *   user is currently logged in with active connection. If not logged in, no real-time push.
 * - For ADMIN and COLLECTOR: stores in DB and sends real-time SSE if online.
 *
 * @param {Object} opts
 * @param {string} opts.recipientId - Recipient profile UUID
 * @param {string} [opts.recipientRole] - Recipient role (citizen, driver, supervisor, admin)
 * @param {string} [opts.reportId] - Waste report UUID
 * @param {string} opts.title - Notification title
 * @param {string} opts.message - Notification message
 * @param {string} opts.type - Notification type ('NEW_REPORT', 'TASK_ASSIGNED', 'TASK_COMPLETED')
 * @param {boolean} [opts.isUserCompletion=false] - If true, enforces strict user online check
 * @param {import('pg').PoolClient} [opts.client] - Optional transactional client
 * @returns {Promise<{ stored: Object | null, deliveredRealtime: boolean }>}
 */
export async function dispatchRoleNotification({
  recipientId,
  recipientRole,
  reportId,
  title,
  message,
  type,
  isUserCompletion = false,
  client,
}) {
  const online = isUserOnline(recipientId);

  // Store in database (Option B: unread notification available on next login)
  const stored = await createNotification(client, {
    recipient_id: recipientId,
    recipient_role: recipientRole,
    report_id: reportId,
    title,
    message,
    type,
    entity_type: 'waste_report',
    entity_id: reportId,
  });

  let deliveredRealtime = false;

  if (isUserCompletion) {
    // Strict rule: deliver real-time push if and only if user is actively connected
    if (online) {
      deliveredRealtime = sendRealtimeNotification(recipientId, stored || {
        recipient_id: recipientId,
        recipient_role: recipientRole,
        report_id: reportId,
        title,
        message,
        type,
        is_read: false,
        created_at: new Date().toISOString(),
      });
    }
  } else {
    // For ADMIN and COLLECTOR, dispatch real-time if recipient is online
    if (online) {
      deliveredRealtime = sendRealtimeNotification(recipientId, stored || {
        recipient_id: recipientId,
        recipient_role: recipientRole,
        report_id: reportId,
        title,
        message,
        type,
        is_read: false,
        created_at: new Date().toISOString(),
      });
    }
  }

  return { stored, deliveredRealtime };
}

export async function invalidateBoards(reportId){
  if(!activeUserConnections.size)return;
  const {rows}=await defaultQuery("SELECT p.id FROM profiles p JOIN waste_reports r ON r.id=$1 WHERE p.is_active AND (p.id=r.reporter_id OR p.role='admin')",[reportId]);
  for(const {id} of rows) for(const stream of activeUserConnections.get(id)||[]){
    if(!stream.destroyed && !stream.writableEnded)stream.write('event: refresh\ndata: {}\n\n');
  }
}
