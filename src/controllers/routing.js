/**
 * Calculate Great-Circle distance between two coordinates using the Haversine formula (in km).
 */
export function calculateHaversineDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(3));
}

const AVERAGE_SPEED_KMH = 25;
const SERVICE_MINUTES_PER_STOP = 8;

const ROUTE_LIMITATIONS = [
  'Uses straight-line Haversine great-circle distance, not road-network driving distance.',
  'Does not account for live traffic, road closures, one-way streets, or turn restrictions.',
  'Does not enforce vehicle payload capacity, waste-type compatibility, or shift time windows.',
  'Nearest-neighbor greedy ordering is a heuristic estimate, not a globally optimal TSP solution.',
];

/**
 * Solve Traveling Salesperson Problem (TSP) using Nearest Neighbor heuristic
 * with deterministic tie-breaking.
 *
 * @param {{ latitude: number, longitude: number } | null} startLocation
 * @param {Array<object>} waypoints
 * @param {{ returnToStart?: boolean }} [options]
 */
export function optimizeWaypoints(startLocation, waypoints, options = {}) {
  const returnToStart = Boolean(options.returnToStart && startLocation);
  const assumptions = {
    distance_method: 'haversine_great_circle',
    algorithm: 'nearest_neighbor_heuristic',
    average_speed_kmh: AVERAGE_SPEED_KMH,
    service_minutes_per_stop: SERVICE_MINUTES_PER_STOP,
    start_point_provided: Boolean(startLocation),
    return_to_start: returnToStart,
  };

  if (!waypoints || waypoints.length === 0) {
    return {
      total_distance_km: 0,
      estimated_duration_minutes: 0,
      stops_count: 0,
      return_distance_km: 0,
      waypoints: [],
      assumptions,
      limitations: ROUTE_LIMITATIONS,
    };
  }

  const unvisited = waypoints.map((wp, inputIndex) => ({
    ...wp,
    _tieKey: wp.id !== undefined ? String(wp.id) : String(inputIndex).padStart(6, '0'),
  }));
  const ordered = [];

  let currentLat = startLocation ? startLocation.latitude : unvisited[0].latitude;
  let currentLon = startLocation ? startLocation.longitude : unvisited[0].longitude;
  let startLegDistanceKm = 0;

  if (!startLocation) {
    ordered.push(unvisited.shift());
  }

  while (unvisited.length > 0) {
    let nearestIndex = 0;
    let shortestDist = Infinity;

    for (let i = 0; i < unvisited.length; i++) {
      const dist = calculateHaversineDistanceKm(
        currentLat,
        currentLon,
        unvisited[i].latitude,
        unvisited[i].longitude
      );
      if (
        dist < shortestDist ||
        (dist === shortestDist && unvisited[i]._tieKey.localeCompare(unvisited[nearestIndex]._tieKey) < 0)
      ) {
        shortestDist = dist;
        nearestIndex = i;
      }
    }

    if (ordered.length === 0 && startLocation) {
      startLegDistanceKm = shortestDist;
    }

    const nextStop = unvisited.splice(nearestIndex, 1)[0];
    ordered.push(nextStop);
    currentLat = nextStop.latitude;
    currentLon = nextStop.longitude;
  }

  // Calculate segment distances and sequencing
  let totalDistanceKm = startLegDistanceKm;
  const sequenced = [];

  for (let i = 0; i < ordered.length; i++) {
    const { _tieKey, ...cur } = ordered[i];
    let distNext = 0;
    if (i < ordered.length - 1) {
      const next = ordered[i + 1];
      distNext = calculateHaversineDistanceKm(cur.latitude, cur.longitude, next.latitude, next.longitude);
      totalDistanceKm += distNext;
    }

    sequenced.push({
      sequence: i + 1,
      ...cur,
      distance_to_next_km: distNext,
    });
  }

  let returnDistanceKm = 0;
  if (returnToStart && sequenced.length > 0) {
    const last = sequenced[sequenced.length - 1];
    returnDistanceKm = calculateHaversineDistanceKm(
      last.latitude,
      last.longitude,
      startLocation.latitude,
      startLocation.longitude
    );
    totalDistanceKm += returnDistanceKm;
  }

  // Average city collection speed ~25 km/h + 8 minutes service time per stop
  const travelMinutes = (totalDistanceKm / AVERAGE_SPEED_KMH) * 60;
  const serviceMinutes = sequenced.length * SERVICE_MINUTES_PER_STOP;
  const totalDurationMinutes = Math.round(travelMinutes + serviceMinutes);

  return {
    total_distance_km: Number(totalDistanceKm.toFixed(2)),
    estimated_duration_minutes: totalDurationMinutes,
    stops_count: sequenced.length,
    return_distance_km: Number(returnDistanceKm.toFixed(2)),
    waypoints: sequenced,
    assumptions,
    limitations: ROUTE_LIMITATIONS,
  };
}

/**
 * POST /api/v1/routes/optimize
 * Optimize sequence of collection stops for drivers.
 */
export async function optimizeRoute(req, res, next) {
  try {
    const { start_location, waypoints, return_to_start } = req.body || {};

    if (!Array.isArray(waypoints) || waypoints.length === 0) {
      const err = new Error('waypoints must be a non-empty array of collection locations.');
      err.statusCode = 400;
      return next(err);
    }

    for (let i = 0; i < waypoints.length; i++) {
      const wp = waypoints[i];
      const lat = parseFloat(wp.latitude);
      const lon = parseFloat(wp.longitude);
      if (isNaN(lat) || lat < -90 || lat > 90 || isNaN(lon) || lon < -180 || lon > 180) {
        const err = new Error(`Waypoint at index ${i} has invalid coordinates.`);
        err.statusCode = 400;
        return next(err);
      }
    }

    let start = null;
    if (start_location) {
      const sLat = parseFloat(start_location.latitude);
      const sLon = parseFloat(start_location.longitude);
      if (isNaN(sLat) || sLat < -90 || sLat > 90 || isNaN(sLon) || sLon < -180 || sLon > 180) {
        const err = new Error('start_location has invalid coordinates.');
        err.statusCode = 400;
        return next(err);
      }
      start = { latitude: sLat, longitude: sLon };
    }

    const result = optimizeWaypoints(start, waypoints, {
      returnToStart: Boolean(return_to_start),
    });

    res.status(200).json({
      status: 'success',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}
