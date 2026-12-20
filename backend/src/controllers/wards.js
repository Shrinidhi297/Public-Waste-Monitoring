import { usePublicReference, referenceRows } from '../services/supabaseReference.js';
import { query } from '../config/database.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * List all wards.
 * Since the schema does not have an is_active or status column, all recorded wards are returned.
 */
export async function getWards(req, res, next) {
  try {
    const result = usePublicReference()
      ? { rows: await referenceRows('wards') }
      : await query(
      `SELECT id, ward_number, name, zone_name, description, boundary_geojson
       FROM wards
       ORDER BY ward_number ASC`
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
 * Get a single ward by UUID.
 */
export async function getWardById(req, res, next) {
  try {
    const { id } = req.params;

    if (!UUID_REGEX.test(id)) {
      const err = new Error('Invalid ward ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const result = usePublicReference()
      ? { rows: await referenceRows('wards', id) }
      : await query(
      `SELECT id, ward_number, name, zone_name, description, boundary_geojson
       FROM wards
       WHERE id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      const err = new Error('Ward not found');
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