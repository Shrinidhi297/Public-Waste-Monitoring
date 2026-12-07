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

/**
 * Solve Traveling Salesperson Problem (TSP) using Nearest Neighbor heuristic.
 */
export function optimizeWaypoints(startLocation, waypoints) {
  if (!waypoints || waypoints.length <= 1) {
    return waypoints.map((w, idx) => ({ ...w, sequence: idx + 1, distance_to_next_km: 0 }));
  }

  const unvisited = [...waypoints];
  const ordered = [];

  let currentLat = startLocation ? startLocation.latitude : unvisited[0].latitude;
  let currentLon = startLocation ? startLocation.longitude : unvisited[0].longitude;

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
      if (dist < shortestDist) {
        shortestDist = dist;
        nearestIndex = i;
      }
    }

    const nextStop = unvisited.splice(nearestIndex, 1)[0];
    ordered.push(nextStop);
    currentLat = nextStop.latitude;
    currentLon = nextStop.longitude;
  }

  // Calculate segment distances and sequencing
  let totalDistanceKm = 0;
  const sequenced = [];

  for (let i = 0; i < ordered.length; i++) {
    const cur = ordered[i];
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

  // Average city collection speed ~25 km/h + 8 minutes service time per stop
  const travelMinutes = (totalDistanceKm / 25) * 60;
  const serviceMinutes = sequenced.length * 8;
  const totalDurationMinutes = Math.round(travelMinutes + serviceMinutes);

  return {
    total_distance_km: Number(totalDistanceKm.toFixed(2)),
    estimated_duration_minutes: totalDurationMinutes,
    stops_count: sequenced.length,
    waypoints: sequenced,
  };
}

/**
 * POST /api/v1/routes/optimize
 * Optimize sequence of collection stops for drivers.
 */
export async function optimizeRoute(req, res, next) {
  try {
    const { start_location, waypoints } = req.body || {};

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

    const result = optimizeWaypoints(start, waypoints);

    res.status(200).json({
      status: 'success',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}
