import { query, withTransaction } from '../config/database.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUUID(id) {
  return typeof id === 'string' && UUID_REGEX.test(id.trim());
}

/**
 * Verify that the acting user is an authenticated and active administrator.
 * Authoritative role is strictly queried from PostgreSQL profiles, never trusted from client input.
 *
 * @param {import('pg').PoolClient | { query: Function }} client
 * @param {import('express').Request} req
 * @returns {Promise<{ id: string, role: string, is_active: boolean }>}
 */
async function verifyAdminActor(client, req) {
  const actor = req.user;
  if (!actor || !actor.id || !isValidUUID(actor.id)) {
    const err = new Error('Authentication required. Valid authenticated credentials are required.');
    err.statusCode = 401;
    throw err;
  }

  const profileResult = await client.query(
    'SELECT id, role, is_active FROM profiles WHERE id = $1',
    [actor.id]
  );

  if (
    profileResult.rows.length === 0 ||
    !profileResult.rows[0].is_active ||
    profileResult.rows[0].role !== 'admin'
  ) {
    const err = new Error('Forbidden. Only active administrators can manage supervisor ward assignments.');
    err.statusCode = 403;
    throw err;
  }

  return profileResult.rows[0];
}

/**
 * Verify that the target supervisor profile exists, is active, and has the 'supervisor' role.
 *
 * @param {import('pg').PoolClient | { query: Function }} client
 * @param {string} supervisorId
 * @returns {Promise<{ id: string, role: string, is_active: boolean, full_name: string, email: string }>}
 */
async function verifyTargetSupervisor(client, supervisorId) {
  if (!isValidUUID(supervisorId)) {
    const err = new Error('Invalid supervisor ID format. Expected a valid UUID.');
    err.statusCode = 400;
    throw err;
  }

  const result = await client.query(
    'SELECT id, role, is_active, full_name, email FROM profiles WHERE id = $1',
    [supervisorId]
  );

  if (result.rows.length === 0) {
    const err = new Error('Supervisor profile not found.');
    err.statusCode = 404;
    throw err;
  }

  const profile = result.rows[0];

  if (profile.role !== 'admin' && profile.role !== 'supervisor') {
    const err = new Error(`User profile is not a supervisor (current role: '${profile.role}').`);
    err.statusCode = 400;
    throw err;
  }

  if (!profile.is_active) {
    const err = new Error('Cannot manage ward assignments for an inactive supervisor.');
    err.statusCode = 400;
    throw err;
  }

  return profile;
}

/**
 * Verify that the target ward exists.
 *
 * @param {import('pg').PoolClient | { query: Function }} client
 * @param {string} wardId
 * @returns {Promise<{ id: string, ward_number: number, name: string, zone_name: string }>}
 */
async function verifyTargetWard(client, wardId) {
  if (!isValidUUID(wardId)) {
    const err = new Error('Invalid ward ID format. Expected a valid UUID.');
    err.statusCode = 400;
    throw err;
  }

  const result = await client.query(
    'SELECT id, ward_number, name, zone_name FROM wards WHERE id = $1',
    [wardId]
  );

  if (result.rows.length === 0) {
    const err = new Error('Ward not found.');
    err.statusCode = 404;
    throw err;
  }

  return result.rows[0];
}

/**
 * Record an assignment or removal action in the append-only supervisor_ward_assignment_history table.
 *
 * @param {import('pg').PoolClient} client
 * @param {{ supervisorId: string, wardId: string, action: 'assigned' | 'removed', performedBy: string, reason?: string | null }} audit
 */
async function recordAssignmentAudit(client, { supervisorId, wardId, action, performedBy, reason }) {
  // Audit persistence is strictly mandatory. If the audit table is missing or insert fails,
  // the error throws immediately to trigger transaction rollback.
  await client.query(
    `INSERT INTO supervisor_ward_assignment_history (supervisor_id, ward_id, action, performed_by, reason)
     VALUES ($1, $2, $3, $4, $5)`,
    [supervisorId, wardId, action, performedBy, reason || null]
  );
}

/**
 * GET /api/v1/admin/supervisors/:supervisorId/wards
 * List all wards assigned to a supervisor. Admin-only.
 */
export async function listSupervisorWards(req, res, next) {
  try {
    const { supervisorId } = req.params;

    // Fast validation before hitting database
    if (!isValidUUID(supervisorId)) {
      const err = new Error('Invalid supervisor ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const actor = req.user;
    if (!actor || !actor.id || !isValidUUID(actor.id)) {
      const err = new Error('Authentication required. Valid authenticated credentials are required.');
      err.statusCode = 401;
      return next(err);
    }

    // 1. Verify acting administrator
    await verifyAdminActor({ query }, req);

    // 2. Verify target supervisor exists and is active supervisor
    await verifyTargetSupervisor({ query }, supervisorId);

    // 3. Query assigned wards
    const sql = `
      SELECT
        swa.id AS assignment_id,
        swa.supervisor_id,
        swa.ward_id,
        w.ward_number,
        w.name AS ward_name,
        w.zone_name,
        swa.assigned_by,
        p_adm.full_name AS assigned_by_name,
        swa.created_at
      FROM supervisor_ward_assignments swa
      JOIN wards w ON swa.ward_id = w.id
      LEFT JOIN profiles p_adm ON swa.assigned_by = p_adm.id
      WHERE swa.supervisor_id = $1
      ORDER BY w.ward_number ASC
    `;
    const result = await query(sql, [supervisorId]);

    res.status(200).json({
      status: 'success',
      data: result.rows,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/admin/supervisors/:supervisorId/wards
 * POST /api/v1/admin/supervisors/:supervisorId/wards/:wardId
 * Assign a supervisor to a ward. Admin-only.
 */
export async function assignSupervisorWard(req, res, next) {
  try {
    const { supervisorId, wardId: paramWardId } = req.params;
    const { ward_id: bodyWardId, wardId: altBodyWardId, reason } = req.body || {};
    const targetWardId = paramWardId || bodyWardId || altBodyWardId;

    if (!isValidUUID(supervisorId)) {
      const err = new Error('Invalid supervisor ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    if (!targetWardId || !isValidUUID(targetWardId)) {
      const err = new Error('ward_id is required and must be a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const actor = req.user;
    if (!actor || !actor.id || !isValidUUID(actor.id)) {
      const err = new Error('Authentication required. Valid authenticated credentials are required.');
      err.statusCode = 401;
      return next(err);
    }

    const assignment = await withTransaction(async (client) => {
      // 1. Verify acting administrator (inside transaction)
      const dbAdmin = await verifyAdminActor(client, req);

      // 2. Verify target supervisor exists, is active, and has supervisor role
      await verifyTargetSupervisor(client, supervisorId);

      // 3. Verify target ward exists
      await verifyTargetWard(client, targetWardId);

      // 4. Check for duplicate assignment
      const existing = await client.query(
        'SELECT id FROM supervisor_ward_assignments WHERE supervisor_id = $1 AND ward_id = $2',
        [supervisorId, targetWardId]
      );

      if (existing.rows.length > 0) {
        const err = new Error('Supervisor is already assigned to this ward.');
        err.statusCode = 409;
        throw err;
      }

      // 5. Insert assignment
      const insertSql = `
        INSERT INTO supervisor_ward_assignments (supervisor_id, ward_id, assigned_by)
        VALUES ($1, $2, $3)
        RETURNING id, supervisor_id, ward_id, assigned_by, created_at
      `;
      const insertResult = await client.query(insertSql, [
        supervisorId,
        targetWardId,
        dbAdmin.id,
      ]);
      const newAssignment = insertResult.rows[0];

      // 6. Record audit history
      await recordAssignmentAudit(client, {
        supervisorId,
        wardId: targetWardId,
        action: 'assigned',
        performedBy: dbAdmin.id,
        reason: typeof reason === 'string' && reason.trim().length > 0 ? reason.trim() : null,
      });

      return newAssignment;
    });

    res.status(201).json({
      status: 'success',
      data: assignment,
    });
  } catch (err) {
    if (err.code === '23505' && (err.constraint?.includes('supervisor_ward') || err.message?.includes('uq_supervisor_ward'))) {
      const conflictErr = new Error('Supervisor is already assigned to this ward.');
      conflictErr.statusCode = 409;
      return next(conflictErr);
    }
    next(err);
  }
}

/**
 * DELETE /api/v1/admin/supervisors/:supervisorId/wards/:wardId
 * DELETE /api/v1/admin/supervisors/:supervisorId/wards
 * Remove a supervisor's assignment from a ward. Admin-only.
 */
export async function removeSupervisorWard(req, res, next) {
  try {
    const { supervisorId, wardId: paramWardId } = req.params;
    const { ward_id: bodyWardId, wardId: altBodyWardId, reason } = req.body || {};
    const targetWardId = paramWardId || bodyWardId || altBodyWardId;

    if (!isValidUUID(supervisorId)) {
      const err = new Error('Invalid supervisor ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    if (!targetWardId || !isValidUUID(targetWardId)) {
      const err = new Error('ward_id is required and must be a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const actor = req.user;
    if (!actor || !actor.id || !isValidUUID(actor.id)) {
      const err = new Error('Authentication required. Valid authenticated credentials are required.');
      err.statusCode = 401;
      return next(err);
    }

    await withTransaction(async (client) => {
      // 1. Verify acting administrator
      const dbAdmin = await verifyAdminActor(client, req);

      // 2. Verify target supervisor exists, is active, and has supervisor role
      await verifyTargetSupervisor(client, supervisorId);

      // 3. Verify target ward exists
      await verifyTargetWard(client, targetWardId);

      // 4. Lock and check existing assignment
      const existing = await client.query(
        'SELECT id FROM supervisor_ward_assignments WHERE supervisor_id = $1 AND ward_id = $2 FOR UPDATE',
        [supervisorId, targetWardId]
      );

      if (existing.rows.length === 0) {
        const err = new Error('Supervisor is not assigned to this ward.');
        err.statusCode = 404;
        throw err;
      }

      // 5. Delete assignment
      await client.query(
        'DELETE FROM supervisor_ward_assignments WHERE supervisor_id = $1 AND ward_id = $2',
        [supervisorId, targetWardId]
      );

      // 6. Record audit history
      await recordAssignmentAudit(client, {
        supervisorId,
        wardId: targetWardId,
        action: 'removed',
        performedBy: dbAdmin.id,
        reason: typeof reason === 'string' && reason.trim().length > 0 ? reason.trim() : null,
      });
    });

    res.status(200).json({
      status: 'success',
      message: 'Supervisor ward assignment removed successfully.',
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/admin/workers
 * List all drivers and supervisors for admin dispatch.
 */
export async function getWorkers(req, res, next) {
  try {
    await verifyAdminActor({ query }, req);

    const result = await query(
      `SELECT
         p.id,
         p.full_name,
         p.email,
         p.role,
         p.phone_number,
         p.ward_id,
         w.name AS ward_name,
         p.is_active,
         p.created_at
       FROM profiles p
       LEFT JOIN wards w ON p.ward_id = w.id
       WHERE p.role = 'admin' OR p.role IN ('driver', 'supervisor')
       ORDER BY p.full_name ASC`
    );

    res.status(200).json({
      status: 'success',
      data: result.rows,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/admin/users
 * Paginated list of users with role, active status, and search filters.
 */
export async function listUsers(req, res, next) {
  try {
    await verifyAdminActor({ query }, req);

    let page = parseInt(req.query.page, 10);
    if (isNaN(page) || page < 1) page = 1;

    let limit = parseInt(req.query.limit, 10);
    if (isNaN(limit) || limit < 1) limit = 20;
    if (limit > 100) limit = 100;

    const offset = (page - 1) * limit;
    const { role, is_active, search } = req.query;

    const conditions = [];
    const params = [];
    let paramIndex = 1;

    if (role && typeof role === 'string') {
      conditions.push(`p.role = $${paramIndex++}`);
      params.push(role.trim().toLowerCase());
    }

    if (is_active !== undefined) {
      conditions.push(`p.is_active = $${paramIndex++}`);
      params.push(is_active === 'true');
    }

    if (search && typeof search === 'string' && search.trim().length > 0) {
      conditions.push(`(p.full_name ILIKE $${paramIndex} OR p.email ILIKE $${paramIndex})`);
      params.push(`%${search.trim()}%`);
      paramIndex++;
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countSql = `SELECT COUNT(*)::int AS count FROM profiles p ${whereClause}`;
    const countResult = await query(countSql, params);
    const total = countResult.rows[0]?.count || 0;
    const totalPages = Math.ceil(total / limit) || 1;

    const fetchSql = `
      SELECT
        p.id,
        p.clerk_user_id,
        p.email,
        p.full_name,
        p.phone_number,
        p.role,
        p.ward_id,
        w.name AS ward_name,
        p.is_active,
        p.created_at,
        p.updated_at
      FROM profiles p
      LEFT JOIN wards w ON p.ward_id = w.id
      ${whereClause}
      ORDER BY p.created_at DESC
      LIMIT $${paramIndex++} OFFSET $${paramIndex++}
    `;
    params.push(limit, offset);

    const listResult = await query(fetchSql, params);

    res.status(200).json({
      status: 'success',
      data: {
        users: listResult.rows,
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
 * PATCH /api/v1/admin/users/:id/role
 * Admin updates a user's role.
 */
// Serialize access changes and re-check the acting admin after waiting.
// A distinct active administrator must survive every demotion or suspension.
async function changeAccess(req,sql,values){
 return withTransaction(async client=>{
   await client.query("SELECT pg_advisory_xact_lock(384019),set_config('pwm.actor',$1,true)",[req.user.id]);
   const actor=await verifyAdminActor(client,req);
   if(actor.id.toLowerCase()===values[1].toLowerCase()&&values[0]!=='admin'&&values[0]!==true)
     throw Object.assign(Error('Cannot remove your own access.'),{statusCode:400});
   return client.query(sql,values);
 });
}
export async function updateUserRole(req, res, next) {
  try {
    const admin = await verifyAdminActor({ query }, req);
    const { id } = req.params;
    if (!isValidUUID(id)) {
      const err = new Error('Invalid user ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const { role } = req.body || {};
    const validRoles = ['citizen', 'admin'];
    if (typeof role!=="string" || !validRoles.includes(role.toLowerCase().trim())) {
      const err = new Error(`Invalid role. Permitted roles: ${validRoles.join(', ')}.`);
      err.statusCode = 400;
      return next(err);
    }

    const cleanRole = role.toLowerCase().trim();

    if (admin.id.toLowerCase() === id.toLowerCase() && cleanRole !== 'admin') {
      const err = new Error('Administrators cannot demote their own account.');
      err.statusCode = 400;
      return next(err);
    }

    const updateSql = `
      UPDATE profiles
      SET role = $1, updated_at = NOW()
      WHERE id = $2
      RETURNING id, clerk_user_id, email, full_name, role, ward_id, is_active, updated_at
    `;

    const result = await changeAccess(req,updateSql, [cleanRole, id]);
    if (result.rows.length === 0) {
      const err = new Error('User profile not found.');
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
 * PATCH /api/v1/admin/users/:id/status
 * Admin activates or deactivates a user.
 */
export async function updateUserStatus(req, res, next) {
  try {
    const admin = await verifyAdminActor({ query }, req);
    const { id } = req.params;
    if (!isValidUUID(id)) {
      const err = new Error('Invalid user ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const { is_active } = req.body || {};
    if (typeof is_active !== 'boolean') {
      const err = new Error('is_active must be a boolean value.');
      err.statusCode = 400;
      return next(err);
    }

    if (admin.id.toLowerCase() === id.toLowerCase() && is_active === false) {
      const err = new Error('Administrators cannot deactivate their own account.');
      err.statusCode = 400;
      return next(err);
    }

    const updateSql = `
      UPDATE profiles
      SET is_active = $1, updated_at = NOW()
      WHERE id = $2
      RETURNING id, clerk_user_id, email, full_name, role, ward_id, is_active, updated_at
    `;

    const result = await changeAccess(req,updateSql, [is_active, id]);
    if (result.rows.length === 0) {
      const err = new Error('User profile not found.');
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
 * POST /api/v1/admin/wards
 * Create a new ward.
 */
export async function createWard(req, res, next) {
  try {
    await verifyAdminActor({ query }, req);
    const { ward_number, name, zone_name, description, boundary_geojson } = req.body || {};

    const num = parseInt(ward_number, 10);
    if (isNaN(num) || num <= 0) {
      const err = new Error('ward_number must be a positive integer.');
      err.statusCode = 400;
      return next(err);
    }

    if (!name || typeof name !== 'string' || !name.trim()) {
      const err = new Error('Ward name is required.');
      err.statusCode = 400;
      return next(err);
    }

    if (!zone_name || typeof zone_name !== 'string' || !zone_name.trim()) {
      const err = new Error('Zone name is required.');
      err.statusCode = 400;
      return next(err);
    }

    const insertSql = `
      INSERT INTO wards (ward_number, name, zone_name, description, boundary_geojson)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, ward_number, name, zone_name, description, boundary_geojson, created_at, updated_at
    `;

    try {
      const result = await query(insertSql, [
        num,
        name.trim(),
        zone_name.trim(),
        description ? description.trim() : null,
        boundary_geojson || null,
      ]);

      res.status(201).json({
        status: 'success',
        data: result.rows[0],
      });
    } catch (dbErr) {
      if (dbErr.code === '23505') {
        const err = new Error(`Ward with number ${num} already exists.`);
        err.statusCode = 409;
        return next(err);
      }
      throw dbErr;
    }
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/v1/admin/wards/:id
 * Update an existing ward.
 */
export async function updateWard(req, res, next) {
  try {
    await verifyAdminActor({ query }, req);
    const { id } = req.params;
    if (!isValidUUID(id)) {
      const err = new Error('Invalid ward ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const { name, zone_name, description, boundary_geojson } = req.body || {};
    const updates = [];
    const params = [];
    let paramIndex = 1;

    if (name !== undefined) {
      if (!name || typeof name !== 'string' || !name.trim()) {
        const err = new Error('Ward name cannot be empty.');
        err.statusCode = 400;
        return next(err);
      }
      updates.push(`name = $${paramIndex++}`);
      params.push(name.trim());
    }

    if (zone_name !== undefined) {
      if (!zone_name || typeof zone_name !== 'string' || !zone_name.trim()) {
        const err = new Error('Zone name cannot be empty.');
        err.statusCode = 400;
        return next(err);
      }
      updates.push(`zone_name = $${paramIndex++}`);
      params.push(zone_name.trim());
    }

    if (description !== undefined) {
      updates.push(`description = $${paramIndex++}`);
      params.push(typeof description === 'string' ? description.trim() : null);
    }

    if (boundary_geojson !== undefined) {
      updates.push(`boundary_geojson = $${paramIndex++}`);
      params.push(boundary_geojson);
    }

    if (updates.length === 0) {
      const err = new Error('No valid fields provided to update.');
      err.statusCode = 400;
      return next(err);
    }

    updates.push('updated_at = NOW()');
    params.push(id);

    const updateSql = `
      UPDATE wards
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING id, ward_number, name, zone_name, description, boundary_geojson, created_at, updated_at
    `;

    const result = await query(updateSql, params);
    if (result.rows.length === 0) {
      const err = new Error('Ward not found.');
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
 * POST /api/v1/admin/categories
 * Create a new waste category.
 */
export async function createCategory(req, res, next) {
  try {
    await verifyAdminActor({ query }, req);
    const { code, name, description, color_code, name_kn, name_hi } = req.body || {};

    if (!code || typeof code !== 'string' || !code.trim()) {
      const err = new Error('Category code is required.');
      err.statusCode = 400;
      return next(err);
    }

    if (!name || typeof name !== 'string' || !name.trim()) {
      const err = new Error('Category name is required.');
      err.statusCode = 400;
      return next(err);
    }

    const cleanCode = code.trim().toUpperCase();

    const insertSql = `
      INSERT INTO waste_categories (code, name, description, color_code, name_kn, name_hi, is_active)
      VALUES ($1, $2, $3, $4, $5, $6, TRUE)
      RETURNING id, code, name, description, color_code, name_kn, name_hi, is_active, created_at, updated_at
    `;

    try {
      const result = await query(insertSql, [
        cleanCode,
        name.trim(),
        description ? description.trim() : null,
        color_code ? color_code.trim() : null,
        name_kn ? name_kn.trim() : null,
        name_hi ? name_hi.trim() : null,
      ]);

      res.status(201).json({
        status: 'success',
        data: result.rows[0],
      });
    } catch (dbErr) {
      if (dbErr.code === '23505') {
        const err = new Error(`Category with code '${cleanCode}' already exists.`);
        err.statusCode = 409;
        return next(err);
      }
      throw dbErr;
    }
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/v1/admin/categories/:id
 * Update an existing waste category.
 */
export async function updateCategory(req, res, next) {
  try {
    await verifyAdminActor({ query }, req);
    const { id } = req.params;
    if (!isValidUUID(id)) {
      const err = new Error('Invalid category ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const { name, description, color_code, is_active, name_kn, name_hi } = req.body || {};
    const updates = [];
    const params = [];
    let paramIndex = 1;

    if (name !== undefined) {
      if (!name || typeof name !== 'string' || !name.trim()) {
        const err = new Error('Category name cannot be empty.');
        err.statusCode = 400;
        return next(err);
      }
      updates.push(`name = $${paramIndex++}`);
      params.push(name.trim());
    }

    if (description !== undefined) {
      updates.push(`description = $${paramIndex++}`);
      params.push(typeof description === 'string' ? description.trim() : null);
    }

    if (color_code !== undefined) {
      updates.push(`color_code = $${paramIndex++}`);
      params.push(typeof color_code === 'string' ? color_code.trim() : null);
    }

    if (typeof is_active === 'boolean') {
      updates.push(`is_active = $${paramIndex++}`);
      params.push(is_active);
    }

    if (name_kn !== undefined) {
      updates.push(`name_kn = $${paramIndex++}`);
      params.push(typeof name_kn === 'string' ? name_kn.trim() : null);
    }

    if (name_hi !== undefined) {
      updates.push(`name_hi = $${paramIndex++}`);
      params.push(typeof name_hi === 'string' ? name_hi.trim() : null);
    }

    if (updates.length === 0) {
      const err = new Error('No valid fields provided to update.');
      err.statusCode = 400;
      return next(err);
    }

    updates.push('updated_at = NOW()');
    params.push(id);

    const updateSql = `
      UPDATE waste_categories
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING id, code, name, description, color_code, name_kn, name_hi, is_active, created_at, updated_at
    `;

    const result = await query(updateSql, params);
    if (result.rows.length === 0) {
      const err = new Error('Category not found.');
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
 * GET /api/v1/admin/audit/supervisors
 * Inspect supervisor ward assignment audit trail.
 */
export async function getSupervisorAuditHistory(req, res, next) {
  try {
    await verifyAdminActor({ query }, req);

    let page = parseInt(req.query.page, 10);
    if (isNaN(page) || page < 1) page = 1;

    let limit = parseInt(req.query.limit, 10);
    if (isNaN(limit) || limit < 1) limit = 50;
    if (limit > 100) limit = 100;

    const offset = (page - 1) * limit;
    const { supervisor_id, ward_id } = req.query;

    const conditions = [];
    const params = [];
    let paramIndex = 1;

    if (supervisor_id && isValidUUID(supervisor_id)) {
      conditions.push(`h.supervisor_id = $${paramIndex++}`);
      params.push(supervisor_id);
    }

    if (ward_id && isValidUUID(ward_id)) {
      conditions.push(`h.ward_id = $${paramIndex++}`);
      params.push(ward_id);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countSql = `SELECT COUNT(*)::int AS count FROM supervisor_ward_assignment_history h ${whereClause}`;
    const countResult = await query(countSql, params);
    const total = countResult.rows[0]?.count || 0;
    const totalPages = Math.ceil(total / limit) || 1;

    const fetchSql = `
      SELECT
        h.id,
        h.supervisor_id,
        s.full_name AS supervisor_name,
        s.email AS supervisor_email,
        h.ward_id,
        w.ward_number,
        w.name AS ward_name,
        h.action,
        h.performed_by,
        a.full_name AS performed_by_name,
        h.reason,
        h.created_at
      FROM supervisor_ward_assignment_history h
      LEFT JOIN profiles s ON h.supervisor_id = s.id
      LEFT JOIN wards w ON h.ward_id = w.id
      LEFT JOIN profiles a ON h.performed_by = a.id
      ${whereClause}
      ORDER BY h.created_at DESC
      LIMIT $${paramIndex++} OFFSET $${paramIndex++}
    `;
    params.push(limit, offset);

    const result = await query(fetchSql, params);

    res.status(200).json({
      status: 'success',
      data: {
        history: result.rows,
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
