import { Webhook } from 'standardwebhooks';
import { withTransaction } from '../config/database.js';

let customWebhookVerifier = null;

export function setWebhookVerifier(verifier) {
  customWebhookVerifier = verifier;
}

export function resetWebhookVerifier() {
  customWebhookVerifier = null;
}

/**
 * Verify Clerk webhook signature using standardwebhooks.
 * Supports Svix headers: svix-id, svix-timestamp, svix-signature (or webhook-id, etc.).
 * @param {string} rawBody
 * @param {Record<string, string | undefined>} headers
 * @param {string} [secret=process.env.CLERK_WEBHOOK_SECRET]
 * @returns {any} Verified payload
 */
export function verifyClerkWebhook(rawBody, headers, secret = process.env.CLERK_WEBHOOK_SECRET) {
  if (customWebhookVerifier) {
    return customWebhookVerifier(rawBody, headers, secret);
  }

  if (!secret) {
    const err = new Error('Webhook processing disabled: CLERK_WEBHOOK_SECRET is not configured.');
    err.statusCode = 500;
    throw err;
  }

  if (!rawBody || typeof rawBody !== 'string') {
    const err = new Error('Missing raw webhook request body for signature verification.');
    err.statusCode = 400;
    throw err;
  }

  const normalizedHeaders = {
    'webhook-id': headers['svix-id'] || headers['webhook-id'],
    'webhook-timestamp': headers['svix-timestamp'] || headers['webhook-timestamp'],
    'webhook-signature': headers['svix-signature'] || headers['webhook-signature'],
  };

  if (
    !normalizedHeaders['webhook-id'] ||
    !normalizedHeaders['webhook-timestamp'] ||
    !normalizedHeaders['webhook-signature']
  ) {
    const err = new Error('Missing required webhook signature headers (svix-id, svix-timestamp, svix-signature).');
    err.statusCode = 400;
    throw err;
  }

  const wh = new Webhook(secret);
  try {
    return wh.verify(rawBody, normalizedHeaders);
  } catch (verifyErr) {
    const err = new Error('Invalid webhook signature.');
    err.statusCode = 400;
    throw err;
  }
}

/**
 * Robustly resolve primary email address from various Clerk payload representations.
 * Handles primary_email_address_id matching, unmatched fallback, string arrays,
 * and top-level email properties. Returns null if no valid email is found.
 * @param {Record<string, any>} data
 * @returns {string | null}
 */
export function resolvePrimaryEmail(data) {
  if (!data || typeof data !== 'object') {
    return null;
  }

  const rawList = Array.isArray(data.email_addresses)
    ? data.email_addresses
    : (Array.isArray(data.emails) ? data.emails : []);

  const primaryId = typeof data.primary_email_address_id === 'string'
    ? data.primary_email_address_id.trim()
    : (typeof data.primary_email_id === 'string' ? data.primary_email_id.trim() : null);

  // 1. Try to find by primary_email_address_id
  if (primaryId && rawList.length > 0) {
    const match = rawList.find((item) => {
      if (item && typeof item === 'object') {
        const itemId = typeof item.id === 'string' ? item.id.trim() : null;
        return itemId === primaryId;
      }
      return false;
    });

    if (match) {
      const candidate = typeof match.email_address === 'string'
        ? match.email_address
        : (typeof match.email === 'string' ? match.email : null);
      if (candidate && candidate.trim().includes('@')) {
        return candidate.trim().toLowerCase();
      }
    }
  }

  // 2. Fall back to any valid email in rawList (handles unmatched primary ID or missing primary ID)
  for (const item of rawList) {
    let candidate = null;
    if (typeof item === 'string') {
      candidate = item;
    } else if (item && typeof item === 'object') {
      candidate = typeof item.email_address === 'string'
        ? item.email_address
        : (typeof item.email === 'string' ? item.email : null);
    }
    if (candidate && candidate.trim().includes('@')) {
      return candidate.trim().toLowerCase();
    }
  }

  // 3. Check direct primary_email_address on data
  if (data.primary_email_address) {
    if (typeof data.primary_email_address === 'string' && data.primary_email_address.trim().includes('@')) {
      return data.primary_email_address.trim().toLowerCase();
    }
    if (typeof data.primary_email_address === 'object') {
      const candidate = typeof data.primary_email_address.email_address === 'string'
        ? data.primary_email_address.email_address
        : (typeof data.primary_email_address.email === 'string' ? data.primary_email_address.email : null);
      if (candidate && candidate.trim().includes('@')) {
        return candidate.trim().toLowerCase();
      }
    }
  }

  // 4. Check top-level email_address or email
  if (typeof data.email_address === 'string' && data.email_address.trim().includes('@')) {
    return data.email_address.trim().toLowerCase();
  }
  if (typeof data.email === 'string' && data.email.trim().includes('@')) {
    return data.email.trim().toLowerCase();
  }

  return null;
}

/**
 * Extract normalized user details from a Clerk webhook event.data payload.
 * @param {Record<string, any>} data
 * @returns {{ clerkUserId: string, email: string, fullName: string, phoneNumber: string | null }}
 */
export function getAdminEmails() {
  if (process.env.ADMIN_EMAILS) {
    return process.env.ADMIN_EMAILS.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  }
  return [];
}
export const ADMIN_EMAILS = getAdminEmails();

export function extractClerkUserData(data) {
  const clerkUserId = data?.id;
  if (!clerkUserId || typeof clerkUserId !== 'string' || clerkUserId.trim().length === 0) {
    const err = new Error('Invalid webhook payload: Missing user ID.');
    err.statusCode = 400;
    throw err;
  }

  const email = resolvePrimaryEmail(data);
  if (!email) {
    const err = new Error('Invalid webhook payload: Missing primary email address.');
    err.statusCode = 400;
    throw err;
  }

  const firstName = typeof data.first_name === 'string' ? data.first_name.trim() : '';
  const lastName = typeof data.last_name === 'string' ? data.last_name.trim() : '';
  let fullName = [firstName, lastName].filter(Boolean).join(' ').trim();
  if (!fullName) {
    fullName = email.split('@')[0] || 'Anonymous Citizen';
  }

  const phoneNumbers = Array.isArray(data.phone_numbers) ? data.phone_numbers : [];
  let phoneNumber = null;

  if (data.primary_phone_number_id) {
    const primaryPhone = phoneNumbers.find((p) => p && typeof p === 'object' && p.id === data.primary_phone_number_id);
    if (primaryPhone?.phone_number) {
      phoneNumber = primaryPhone.phone_number.trim();
    }
  }

  if (!phoneNumber && phoneNumbers.length > 0) {
    const firstObj = phoneNumbers[0];
    if (typeof firstObj === 'string') {
      phoneNumber = firstObj.trim();
    } else if (firstObj?.phone_number) {
      phoneNumber = firstObj.phone_number.trim();
    }
  }

  return {
    clerkUserId: clerkUserId.trim(),
    email,
    fullName,
    phoneNumber,
  };
}

/**
 * Handle Clerk user.created event.
 * Idempotently inserts a new profile with default role 'citizen' and is_active = TRUE.
 * If user already exists, updates contact details without altering role or ward_id.
 */
async function handleUserCreated(data,query) {
  const { clerkUserId, email, fullName, phoneNumber } = extractClerkUserData(data);
  // Security: New Clerk users ALWAYS receive default role 'citizen'.
  // Even if untrusted metadata contains a role, it is never granted here.
  const insertSql = `
    INSERT INTO profiles (
      clerk_user_id,
      email,
      full_name,
      phone_number,
      role,
      is_active
    )
    VALUES ($1, $2, $3, $4, 'citizen', TRUE)
    ON CONFLICT (clerk_user_id) DO UPDATE
    SET
      email = EXCLUDED.email,
      full_name = EXCLUDED.full_name,
      phone_number = COALESCE(EXCLUDED.phone_number, profiles.phone_number),
      updated_at = NOW()
    -- Security: NEVER overwrite role, ward_id, or is_active on conflict
    RETURNING id, clerk_user_id, email, full_name, role, ward_id, is_active
  `;

  const result = await query(insertSql, [clerkUserId, email, fullName, phoneNumber]);
  return result.rows[0];
}

async function handleUserUpdated(data,query) {
  const { clerkUserId, email, fullName, phoneNumber } = extractClerkUserData(data);
  const updateSql = `
    UPDATE profiles
    SET
      email = $2,
      full_name = $3,
      phone_number = COALESCE($4, phone_number),
      updated_at = NOW()
    -- Security: role and ward_id are never touched by profile update events
    WHERE clerk_user_id = $1
    RETURNING id, clerk_user_id, email, full_name, role, ward_id, is_active
  `;

  const result = await query(updateSql, [clerkUserId, email, fullName, phoneNumber]);

  if (result.rows.length === 0) {
    return handleUserCreated(data,query);
  }

  return result.rows[0];
}

/**
 * Handle Clerk user.deleted event.
 * Performs safe soft deactivation (is_active = FALSE).
 * Respects foreign key constraints (ON DELETE RESTRICT in reports & assignments).
 */
async function handleUserDeleted(data,query) {
  const clerkUserId = data?.id;
  if (!clerkUserId || typeof clerkUserId !== 'string' || clerkUserId.trim().length === 0) {
    const err = new Error('Invalid webhook payload: Missing user ID for user.deleted event.');
    err.statusCode = 400;
    throw err;
  }

  const deactivateSql = `
    UPDATE profiles
    SET
      is_active = FALSE,
      updated_at = NOW()
    WHERE clerk_user_id = $1
    RETURNING id, clerk_user_id, is_active
  `;

  const result = await query(deactivateSql, [clerkUserId.trim()]);
  return result.rows[0] || null;
}

/**
 * Main Clerk webhook controller.
 * POST /api/v1/webhooks/clerk
 */
export async function handleClerkWebhook(req, res, next) {
  try {
    const rawBody = req.rawBody || (typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
    const event = verifyClerkWebhook(rawBody, req.headers);

    if (!event || typeof event.type !== 'string') {
      const err = new Error('Invalid webhook payload: Missing event type.');
      err.statusCode = 400;
      return next(err);
    }

    const handler=new Map([['user.created',handleUserCreated],['user.updated',handleUserUpdated],['user.deleted',handleUserDeleted]]).get(event.type);
    if(!handler)return res.json({status:'success',message:'Ignored unhandled webhook event: '+event.type});
    const subject=event.data?.id?.trim?.();
    const timestamp=Number(event.timestamp??event.data?.updated_at??Number(req.headers['svix-timestamp'])*1000);
    const id=req.headers['svix-id'];
    if(!subject||!id||!Number.isSafeInteger(timestamp)||timestamp<=0)
      return res.status(400).json({status:'error',message:'Invalid webhook payload: Missing user ID or delivery metadata.'});
    if(event.type!=="user.deleted")extractClerkUserData(event.data);
    const processedRecord=await withTransaction(async client=>{
      await client.query("SELECT pg_advisory_xact_lock(384019)");
      const stale=await client.query("SELECT 1 FROM webhook_events WHERE subject=$1 AND (event_type='user.deleted' OR (occurred_at>$2 AND $3<>'user.deleted')) LIMIT 1",[subject,timestamp,event.type]);
      if(stale.rows.length)return null;
      const receipt=await client.query("INSERT INTO webhook_events(event_id,subject,event_type,occurred_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING event_id",[id,subject,event.type,timestamp]);
      if(!receipt.rows.length)return null;
      return handler(event.data,client.query.bind(client));
    });

    res.status(200).json({
      status: 'success',
      data: {
        eventType: event.type,
        profile: processedRecord,
      },
    });
  } catch (err) {
    if (err && err.statusCode && err.statusCode < 500) {
      console.warn('Webhook validation rejected',err.statusCode);
    }
    next(err);
  }
}
