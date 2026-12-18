import { query } from '../config/database.js';
import {
  registerClient,
  unregisterClient,
  isUserOnline,
  getUserConnectionCount,
} from '../services/notifications.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUUID(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * GET /api/v1/notifications
 * Lists notifications for the authenticated user with unread count and pagination.
 */
export async function getNotifications(req, res, next) {
  try {
    if (!req.user || !req.user.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    const recipientId = req.user.id;
    const unreadOnly = req.query.unread_only === 'true' || req.query.unread === 'true';

    let page = parseInt(req.query.page, 10);
    if (isNaN(page) || page < 1) page = 1;

    let limit = parseInt(req.query.limit, 10);
    if (isNaN(limit) || limit < 1) limit = 20;
    if (limit > 100) limit = 100;

    const offset = (page - 1) * limit;

    // Unread count is always computed for the recipient
    const unreadCountResult = await query(
      'SELECT COUNT(*)::int AS count FROM notifications WHERE recipient_id = $1 AND is_read = FALSE',
      [recipientId]
    );
    const unreadCount = unreadCountResult.rows[0]?.count || 0;

    // Filtered total count
    let countSql = 'SELECT COUNT(*)::int AS count FROM notifications WHERE recipient_id = $1';
    const countParams = [recipientId];
    if (unreadOnly) {
      countSql += ' AND is_read = FALSE';
    }
    const totalResult = await query(countSql, countParams);
    const total = totalResult.rows[0]?.count || 0;
    const totalPages = Math.ceil(total / limit) || 1;

    // Fetch notifications including recipient_role and report_id
    let fetchSql = `
      SELECT id, recipient_id, title, message, type, entity_type, entity_id, is_read, read_at, created_at, recipient_role, report_id
      FROM notifications
      WHERE recipient_id = $1
    `;
    const fetchParams = [recipientId];

    if (unreadOnly) {
      fetchSql += ' AND is_read = FALSE';
    }

    fetchSql += ` ORDER BY created_at DESC LIMIT $${fetchParams.length + 1} OFFSET $${fetchParams.length + 2}`;
    fetchParams.push(limit, offset);

    const listResult = await query(fetchSql, fetchParams);

    res.status(200).json({
      status: 'success',
      data: {
        notifications: listResult.rows,
        unread_count: unreadCount,
        pagination: {
          page,
          limit,
          total,
          total_pages: totalPages,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/v1/notifications/:id/read
 * Mark an individual notification as read.
 */
export async function markAsRead(req, res, next) {
  try {
    if (!req.user || !req.user.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    const { id } = req.params;
    if (!isUUID(id)) {
      const err = new Error('Invalid notification ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const updateSql = `
      UPDATE notifications
      SET is_read = TRUE,
          read_at = COALESCE(read_at, NOW())
      WHERE id = $1 AND recipient_id = $2
      RETURNING id, recipient_id, recipient_role, report_id, title, message, type, entity_type, entity_id, is_read, read_at, created_at
    `;

    const result = await query(updateSql, [id, req.user.id]);
    if (result.rows.length === 0) {
      const err = new Error('Notification not found or access denied.');
      err.statusCode = 404;
      return next(err);
    }

    res.status(200).json({
      status: 'success',
      data: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/v1/notifications/read-all
 * Mark all unread notifications as read for current user.
 */
export async function markAllAsRead(req, res, next) {
  try {
    if (!req.user || !req.user.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    const updateSql = `
      UPDATE notifications
      SET is_read = TRUE,
          read_at = NOW()
      WHERE recipient_id = $1 AND is_read = FALSE
    `;

    const result = await query(updateSql, [req.user.id]);

    res.status(200).json({
      status: 'success',
      data: {
        updated_count: result.rowCount || 0,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/notifications/stream
 * Server-Sent Events (SSE) endpoint for real-time notification streaming.
 * Authenticates user, establishes private connection room, and tracks presence.
 */
export async function streamNotifications(req, res, next) {
  try {
    const user=req.user;
    if(req.query.token!==undefined)return res.status(400).json({status:'error',message:'Use the Authorization header.'});
    if (!user || !user.id) {
      const err = new Error('Authentication required for real-time notifications stream.');
      err.statusCode = 401;
      return next(err);
    }

    if(getUserConnectionCount(user.id)>=4)return res.status(429).set('Retry-After','30').json({status:'error',message:'Too many active streams.'});
    // Set headers for SSE stream
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const userId = user.id;
    const userRole = user.role || 'citizen';

    // Register active SSE client connection
    registerClient(userId, userRole, res);

    // Initial handshake frame
    res.write(`event: connected\ndata: ${JSON.stringify({ userId, role: userRole, timestamp: new Date().toISOString() })}\n\n`);

    // Keepalive heartbeat every 25 seconds
    const expiry=setTimeout(()=>res.end(),Math.min(300000,Math.max(1,(user.tokenClaims?.exp||Date.now()/1000+300)*1000-Date.now())));
    const heartbeatTimer = setInterval(async () => {
      try {
        const {rows}=await query('SELECT role,is_active FROM profiles WHERE id=$1',[userId]);
        if(!rows[0]?.is_active||rows[0].role!==userRole)return res.end();
      } catch {return res.end();}
      try {
        res.write(':keepalive\n\n');
      } catch {
        clearInterval(heartbeatTimer);
      }
    }, 25000);

    // Unregister on client disconnect
    res.once('close', () => {
      clearTimeout(expiry);
      clearInterval(heartbeatTimer);
      unregisterClient(userId, res);
    });
  } catch (err) {
    next(err);
  }
}
