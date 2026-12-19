export const slaHours = { urgent: 12, high: 24, medium: 48, low: 72 };
export function deadline(priority, now = Date.now()) {
  if (!Object.hasOwn(slaHours, priority)) throw RangeError('Unknown priority');
  return new Date(now + slaHours[priority] * 3600000).toISOString();
}
export function sameRequest(saved, input) {
  const clean = (x) => String(x ?? '').trim();
  return (
    ['category_id', 'ward_id', 'bin_id', 'description', 'address_description'].every(
      (k) => clean(saved[k]) === clean(input[k]),
    ) &&
    saved.priority === clean(input.priority ?? 'medium').toLowerCase() &&
    ['latitude', 'longitude'].every((k) => Math.abs(Number(saved[k]) - Number(input[k])) < 0.000001)
  );
}
// GeoJSON positions are longitude first. Null means no usable boundary.
function ring(points, x, y) {
  if (
    !Array.isArray(points) ||
    points.length < 4 ||
    points.some((p) => !Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))
  )
    return null;
  const last = points.at(-1);
  if (last[0] !== points[0][0] || last[1] !== points[0][1]) return null;
  let inside = false;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1],
      [c, d] = points[i];
    if (
      Math.abs((x - a) * (d - b) - (y - b) * (c - a)) < 1e-12 &&
      x >= Math.min(a, c) &&
      x <= Math.max(a, c) &&
      y >= Math.min(b, d) &&
      y <= Math.max(b, d)
    )
      return true;
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside;
  }
  return inside;
}
export function containsPoint(boundary, lat, lon) {
  const g = boundary?.type === 'Feature' ? boundary.geometry : boundary;
  const polys = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : null;
  if (!Array.isArray(polys) || !polys.length) return null;
  let hit = false;
  for (const poly of polys) {
    if (!Array.isArray(poly) || !poly.length) return null;
    const results = poly.map((p) => ring(p, lon, lat));
    if (results.includes(null)) return null;
    if (results[0] && !results.slice(1).some(Boolean)) hit = true;
  }
  return hit;
}
export async function checkBoundary(query, ward, lat, lon) {
  const { rows } = await query(
    'SELECT id,name,boundary_geojson FROM wards WHERE boundary_geojson IS NOT NULL',
  );
  const selected = rows.find((r) => r.id === ward);
  if (containsPoint(selected?.boundary_geojson, lat, lon) !== false) return;
  const match = rows.find((r) => containsPoint(r.boundary_geojson, lat, lon));
  throw Object.assign(Error('Location outside selected ward.' + (match ? ' Try ' + match.name + '.' : '')), {
    statusCode: 422,
  });
}
