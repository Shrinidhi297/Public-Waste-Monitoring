import { query as defaultQuery } from '../config/database.js';

/**
 * Calculate Great-Circle distance between two coordinates in meters.
 */
export function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0,1-a)));

  return Math.round(R * c);
}

/**
 * Query for nearby active reports within a given radius (meters) and timeframe.
 *
 * @param {import('pg').PoolClient | { query: Function }} [client]
 * @param {Object} params
 * @param {number} params.latitude
 * @param {number} params.longitude
 * @param {string} [params.category_id]
 * @param {number} [params.radiusMeters=50]
 * @param {number} [params.hours=48]
 * @returns {Promise<Array<Object>>}
 */
export async function findNearbyActiveReports(clientOrParams, maybeParams) {
  let db = defaultQuery;
  let params = clientOrParams;

  if (maybeParams !== undefined) {
    db = clientOrParams.query ? clientOrParams.query.bind(clientOrParams) : clientOrParams;
    params = maybeParams;
  }

  const { latitude, longitude, category_id, radiusMeters = 50, hours = 48 } = params || {};

  const lat = parseFloat(latitude);
  const lon = parseFloat(longitude);
  if (isNaN(lat) || isNaN(lon)) return [];

  // Bounding box filter for index acceleration (~1 deg latitude ~ 111 km)
  const degDelta = (radiusMeters + 100) / 111000;
  const lonDelta=degDelta/Math.max(0.00001,Math.cos(Math.min(90,Math.abs(lat)+degDelta)*Math.PI/180));

  let sql = `
    SELECT
      id,
      report_number,
      category_id,
      ward_id,
      latitude,
      longitude,
      status,
      priority,
      address_description,
      created_at
    FROM waste_reports
    WHERE deleted_at IS NULL
      AND status IN ('submitted', 'verified', 'assigned', 'in_progress')
      AND created_at >= NOW() - ($1 || ' hours')::interval
      AND latitude BETWEEN $2 AND $3
      AND (longitude BETWEEN $4 AND $5 OR longitude+360 BETWEEN $4 AND $5 OR longitude-360 BETWEEN $4 AND $5)
  `;
  const queryParams = [hours, lat - degDelta, lat + degDelta, lon - lonDelta, lon + lonDelta];

  if (category_id) {
    sql += ' AND category_id = $6';
    queryParams.push(category_id);
  }

  const result = await db(sql, queryParams);

  // Exact distance calculation filtering
  const duplicates = [];
  for (const row of result.rows) {
    const dist = calculateDistanceMeters(lat, lon, parseFloat(row.latitude), parseFloat(row.longitude));
    if (dist <= radiusMeters) {
      duplicates.push({
        ...row,
        distance_meters: dist,
      });
    }
  }

  duplicates.sort((a, b) => a.distance_meters - b.distance_meters);
  return duplicates;
}
