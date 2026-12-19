import { query, withTransaction } from '../config/database.js';
import { calculateDistanceMeters } from '../services/duplicateDetection.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUUID(id) {
  return typeof id === 'string' && UUID_REGEX.test(id.trim());
}

/**
 * POST /api/v1/vehicles/:id/location
 * Ingest live GPS coordinates from collection vehicles.
 * Authorized for drivers and administrators.
 */
export async function updateVehicleLocation(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    if (!['driver', 'admin'].includes(actor.role)) {
      const err = new Error('Forbidden. Only drivers and administrators can report vehicle location.');
      err.statusCode = 403;
      return next(err);
    }

    const { id } = req.params;
    if (!isValidUUID(id)) {
      const err = new Error('Invalid vehicle ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const { latitude, longitude, speed_kmh, heading } = req.body || {};

    const lat = parseFloat(latitude);
    const lon = parseFloat(longitude);

    if (isNaN(lat) || lat < -90 || lat > 90) {
      const err = new Error('latitude must be a valid number between -90 and 90.');
      err.statusCode = 400;
      return next(err);
    }

    if (isNaN(lon) || lon < -180 || lon > 180) {
      const err = new Error('longitude must be a valid number between -180 and 180.');
      err.statusCode = 400;
      return next(err);
    }

    let speed = null;
    if (speed_kmh !== undefined && speed_kmh !== null) {
      speed = parseFloat(speed_kmh);
      if (isNaN(speed) || speed < 0) {
        const err = new Error('speed_kmh must be a non-negative number.');
        err.statusCode = 400;
        return next(err);
      }
    }

    let hdg = null;
    if (heading !== undefined && heading !== null) {
      hdg = parseFloat(heading);
      if (isNaN(hdg) || hdg < 0 || hdg > 360) {
        const err = new Error('heading must be between 0 and 360 degrees.');
        err.statusCode = 400;
        return next(err);
      }
    }

    const updated = await withTransaction(async (client) => {
      // 1. Verify vehicle exists
      const vehicleCheck = await client.query(
        'SELECT id, vehicle_number, status FROM collection_vehicles WHERE id = $1',
        [id]
      );

      if (vehicleCheck.rows.length === 0) {
        const err = new Error('Collection vehicle not found.');
        err.statusCode = 404;
        throw err;
      }

      // 2. Update current coordinates on collection_vehicles
      const updateResult = await client.query(
        `UPDATE collection_vehicles
         SET current_latitude = $1,
             current_longitude = $2,
             last_gps_at = NOW(),
             updated_at = NOW()
         WHERE id = $3
         RETURNING id, vehicle_number, vehicle_type, status, current_latitude, current_longitude, last_gps_at`,
        [lat, lon, id]
      );

      // 3. Insert historical telemetry row
      await client.query(
        `INSERT INTO vehicle_locations (vehicle_id, driver_id, latitude, longitude, speed_kmh, heading)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, actor.id, lat, lon, speed, hdg]
      );

      return updateResult.rows[0];
    });

    res.status(200).json({
      status: 'success',
      data: updated,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/vehicles/locations
 * Return live coordinates for all active vehicles, including stale location detection.
 */
export async function getVehicleLocations(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    const sql = `
      SELECT
        id,
        vehicle_number,
        vehicle_type,
        capacity_kg,
        status,
        current_latitude,
        current_longitude,
        last_gps_at
      FROM collection_vehicles
      ORDER BY vehicle_number ASC
    `;

    const result = await query(sql);

    const STALE_THRESHOLD_MS = 10 * 60 * 1000; // 10 minutes
    const now = Date.now();
    const rows = result.rows.map((v) => {
      const lastGpsTime = v.last_gps_at ? new Date(v.last_gps_at).getTime() : 0;
      const is_stale = !v.last_gps_at || now - lastGpsTime > STALE_THRESHOLD_MS;
      return {
        ...v,
        is_stale,
      };
    });

    res.status(200).json({
      status: 'success',
      data: rows,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/vehicles/:id/capacity
 * Check real-time vehicle load and capacity utilization.
 */
export async function getVehicleCapacity(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    const { id } = req.params;
    if (!isValidUUID(id)) {
      const err = new Error('Invalid vehicle ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const vehicleResult = await query(
      `SELECT id, vehicle_number, vehicle_type, capacity_kg, status
       FROM collection_vehicles WHERE id = $1`,
      [id]
    );

    if (vehicleResult.rows.length === 0) {
      const err = new Error('Collection vehicle not found.');
      err.statusCode = 404;
      return next(err);
    }

    const vehicle = vehicleResult.rows[0];
    const capacityKg = parseFloat(vehicle.capacity_kg) || 0;

    // Sum weight collected today by this vehicle
    const weightResult = await query(
      `SELECT
         COALESCE(SUM(cr.weight_collected_kg), 0)::numeric(10,2) AS weight_collected_today,
         COUNT(ca.id) FILTER (WHERE ca.status IN ('assigned', 'in_progress'))::int AS active_tasks_count,
         COUNT(ca.id) FILTER (WHERE ca.status = 'completed')::int AS completed_tasks_count
       FROM collection_assignments ca
       LEFT JOIN collection_records cr ON cr.assignment_id = ca.id
       WHERE ca.vehicle_id = $1 AND ca.scheduled_date = CURRENT_DATE`,
      [id]
    );

    const stats = weightResult.rows[0] || {
      weight_collected_today: 0,
      active_tasks_count: 0,
      completed_tasks_count: 0,
    };

    const collectedWeight = parseFloat(stats.weight_collected_today) || 0;
    const utilization = capacityKg > 0 ? Number(((collectedWeight / capacityKg) * 100).toFixed(2)) : 0;
    const remainingKg = Math.max(0, capacityKg - collectedWeight);
    const isOverCapacity = collectedWeight >= capacityKg;

    res.status(200).json({
      status: 'success',
      data: {
        vehicle_id: vehicle.id,
        vehicle_number: vehicle.vehicle_number,
        vehicle_type: vehicle.vehicle_type,
        status: vehicle.status,
        capacity_kg: capacityKg,
        collected_weight_today_kg: collectedWeight,
        remaining_capacity_kg: Number(remainingKg.toFixed(2)),
        utilization_percentage: utilization,
        is_over_capacity: isOverCapacity,
        active_tasks_count: stats.active_tasks_count || 0,
        completed_tasks_count: stats.completed_tasks_count || 0,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/vehicles/:id/geofence-check
 * Verify whether vehicle is near its assigned active collection tasks.
 * Triggers a route deviation alert if beyond threshold.
 */
export async function checkVehicleGeofence(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    const { id } = req.params;
    if (!isValidUUID(id)) {
      const err = new Error('Invalid vehicle ID format. Expected a valid UUID.');
      err.statusCode = 400;
      return next(err);
    }

    const { latitude, longitude, max_deviation_meters = 1000 } = req.body || {};
    const lat = parseFloat(latitude);
    const lon = parseFloat(longitude);
    if (isNaN(lat) || isNaN(lon)) {
      const err = new Error('Valid latitude and longitude numbers are required.');
      err.statusCode = 400;
      return next(err);
    }

    const maxDev = parseFloat(max_deviation_meters);
    if (isNaN(maxDev) || maxDev <= 0) {
      const err = new Error('max_deviation_meters must be a positive number.');
      err.statusCode = 400;
      return next(err);
    }

    // Verify vehicle exists
    const vCheck = await query('SELECT id, vehicle_number FROM collection_vehicles WHERE id = $1', [id]);
    if (vCheck.rows.length === 0) {
      const err = new Error('Collection vehicle not found.');
      err.statusCode = 404;
      return next(err);
    }

    // Find active assigned task stops for this vehicle
    const stopsResult = await query(
      `SELECT
         ca.id AS assignment_id,
         COALESCE(wr.latitude, b.latitude) AS latitude,
         COALESCE(wr.longitude, b.longitude) AS longitude
       FROM collection_assignments ca
       LEFT JOIN waste_reports wr ON ca.report_id = wr.id
       LEFT JOIN bins b ON ca.bin_id = b.id
       WHERE ca.vehicle_id = $1 AND ca.status IN ('assigned', 'in_progress')
         AND (wr.latitude IS NOT NULL OR b.latitude IS NOT NULL)`,
      [id]
    );

    let minDistance = null;
    if (stopsResult.rows.length > 0) {
      for (const stop of stopsResult.rows) {
        const d = calculateDistanceMeters(lat, lon, parseFloat(stop.latitude), parseFloat(stop.longitude));
        if (minDistance === null || d < minDistance) {
          minDistance = d;
        }
      }
    }

    const isBreach = minDistance !== null && minDistance > maxDev;
    let alertRecord = null;

    if (isBreach) {
      const alertMsg = `Vehicle ${vCheck.rows[0].vehicle_number} deviated ${minDistance}m from nearest active task stop (threshold: ${maxDev}m).`;
      const insertAlert = await query(
        `INSERT INTO vehicle_alerts (vehicle_id, driver_id, alert_type, message, latitude, longitude)
         VALUES ($1, $2, 'route_deviation', $3, $4, $5)
         RETURNING *`,
        [id, actor.id, alertMsg, lat, lon]
      );
      alertRecord = insertAlert.rows[0];
    }

    res.status(200).json({
      status: 'success',
      data: {
        within_geofence: !isBreach,
        distance_to_nearest_stop_meters: minDistance,
        threshold_meters: maxDev,
        alert: alertRecord,
      },
    });
  } catch (err) {
    next(err);
  }
}
