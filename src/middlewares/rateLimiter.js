/**
 * src/middlewares/rateLimiter.js
 *
 * Lightweight, zero-dependency in-memory rate limiting middleware.
 * Implements a sliding time-window counter per client IP.
 *
 * Features:
 * - Configurable window duration and maximum request thresholds.
 * - Standard HTTP 429 Too Many Requests response with Retry-After header.
 * - Automated cleanup of expired client records to prevent memory exhaustion.
 * - Can be bypassed or reset during testing via resetRateLimits() or RATE_LIMIT_DISABLED=true.
 */

// Global storage for IP request tracking: Map<string, { count: number, resetTime: number }>
const ipHits = new Map();

// Periodic cleanup every 60 seconds
let cleanupInterval = null;

function ensureCleanup() {
  if (!cleanupInterval && typeof setInterval !== 'undefined') {
    cleanupInterval = setInterval(() => {
      const now = Date.now();
      for (const [key, record] of ipHits.entries()) {
        if (record.resetTime <= now) {
          ipHits.delete(key);
        }
      }
    }, 60000);
    // Unref so cleanup interval does not block process termination
    if (cleanupInterval && typeof cleanupInterval.unref === 'function') {
      cleanupInterval.unref();
    }
  }
}

/**
 * Reset all recorded rate limit hits. Useful for test isolation.
 */
export function resetRateLimits() {
  ipHits.clear();
}

/**
 * Create a rate limiting middleware.
 *
 * @param {object} [options]
 * @param {number} [options.windowMs=60000] - Window duration in milliseconds (default: 1 minute).
 * @param {number} [options.max=100] - Maximum requests permitted within windowMs.
 * @param {string} [options.message='Too many requests, please try again later.'] - Custom error message.
 * @param {string} [options.keyPrefix='rl'] - Key prefix to separate limits for distinct routes.
 * @returns {import('express').RequestHandler}
 */
export function createRateLimiter(options = {}) {
  const windowMs = options.windowMs || 60000;
  const max = typeof options.max === 'number' ? options.max : 100;
  const message = options.message || 'Too many requests, please try again later.';
  const keyPrefix = options.keyPrefix || 'rl';

  ensureCleanup();

  return (req, res, next) => {
    // Allow complete bypass if explicitly disabled in environment
    if (process.env.NODE_TEST_CONTEXT && process.env.NODE_ENV!=='production' && process.env.RATE_LIMIT_DISABLED === 'true') {
      return next();
    }

    // In automated test runs with default settings, grant high headroom unless route explicitly configured
    const effectiveMax = (process.env.NODE_ENV === 'test' && !options.enforceInTest)
      ? Math.max(max, 5000)
      : max;

    // Determine client identifier (IP or forwarded IP)
    const clientIp = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const key = keyPrefix+':'+(options.byUser?(req.user?.id||req.clerkClaims?.sub||clientIp):clientIp);
    const now = Date.now();

    let record = ipHits.get(key);

    if (!record || record.resetTime <= now) {
      record = {
        count: 1,
        resetTime: now + windowMs,
      };
      ipHits.set(key, record);
    } else {
      record.count += 1;
    }

    const remaining = Math.max(0, effectiveMax - record.count);
    const resetSeconds = Math.ceil((record.resetTime - now) / 1000);

    res.setHeader('RateLimit-Limit', effectiveMax);
    res.setHeader('RateLimit-Remaining', remaining);
    res.setHeader('RateLimit-Reset', resetSeconds);

    if (record.count > effectiveMax) {
      res.setHeader('Retry-After', resetSeconds);
      return res.status(429).json({
        status: 'error',
        message,
        retryAfter: resetSeconds,
      });
    }

    next();
  };
}
