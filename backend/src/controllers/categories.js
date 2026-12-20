import { usePublicReference, referenceRows } from '../services/supabaseReference.js';
import { query } from '../config/database.js';

/**
 * List all active waste categories.
 * Filters by is_active = TRUE as supported by the schema.
 */
export async function getCategories(req, res, next) {
  try {
    const result = usePublicReference()
      ? { rows: await referenceRows('waste_categories') }
      : await query(
      `SELECT id, code, name, description, color_code, name_kn, name_hi, is_active, created_at
       FROM waste_categories
       WHERE is_active = TRUE
       ORDER BY name ASC`
    );

    res.status(200).json({
      status: 'success',
      data: result.rows,
    });
  } catch (err) {
    next(err);
  }
}