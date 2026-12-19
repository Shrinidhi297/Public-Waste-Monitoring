import { binStates } from '../../frontend/src/lib/workflow.ts';
import { sanitizeCsvField } from '../src/controllers/reports.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progress, summarize, queue, defaults } from '../../frontend/src/lib/workflow.ts';
import { containsPoint, checkBoundary, deadline, sameRequest } from '../src/services/workflow.js';
import { calculateDistanceMeters, findNearbyActiveReports } from '../src/services/duplicateDetection.js';

const shape = {
  type: 'Polygon',
  coordinates: [
    [
      [76, 11],
      [78, 11],
      [78, 13],
      [76, 13],
      [76, 11],
    ],
    [
      [76.9, 11.9],
      [77.1, 11.9],
      [77.1, 12.1],
      [76.9, 12.1],
      [76.9, 11.9],
    ],
  ],
};
for (const [name, geometry] of [
  ['polygon', shape],
  ['feature', { type: 'Feature', geometry: shape }],
  ['multipolygon', { type: 'MultiPolygon', coordinates: [shape.coordinates] }],
]) {
  for (const [x, y, hit] of [
    [76.5, 12, true],
    [76, 11, true],
    [77, 12, false],
    [77, 14, false],
    [78, 12, true],
    [77, 10, false],
    [78.1, 12, false],
    [75, 12, false],
    [77.5, 12.5, true],
  ]) {
    test(name + ' ward ' + x + ',' + y, () => assert.equal(containsPoint(geometry, y, x), hit));
  }
}
for (const [index, g] of [
  null,
  {},
  { type: 'Point' },
  { type: 'Polygon', coordinates: [[]] },
  {
    type: 'Polygon',
    coordinates: [
      [
        [0, 0],
        [2, 0],
        [1, 1],
        [3, 3],
      ],
    ],
  },
].entries())
  test('Missing or invalid polygon ' + index, () => assert.equal(containsPoint(g, 0, 0), null));
test('Wrong ward suggests containing ward without blocking unconfigured wards', async () => {
  const q = async () => ({
    rows: [
      { id: 'one', boundary_geojson: shape },
      { id: 'two', name: 'Center', boundary_geojson: { ...shape, coordinates: [shape.coordinates[1]] } },
    ],
  });
  await assert.rejects(checkBoundary(q, 'one', 12, 77), /Try Center/);
  await checkBoundary(q, 'two', 12, 77);
  await checkBoundary(q, 'unknown', 12, 77);
});
for (const [p, h] of [
  ['urgent', 12],
  ['high', 24],
  ['medium', 48],
  ['low', 72],
]) {
  for (const date of ['2026-01-01', '2024-02-29', '2026-12-31', '2026-03-08', '2026-11-01']) {
    test('Deadline ' + p + ' crossing ' + date, () => {
      const start = Date.parse(date + 'T23:59:59+05:30');
      assert.equal(Date.parse(deadline(p, start)) - start, h * 3600000);
    });
  }
}
test('Invalid priority rejected', () => assert.throws(() => deadline('unknown')));
const request = {
  category_id: 'cat',
  ward_id: 'ward',
  bin_id: null,
  priority: 'medium',
  description: 'Waste',
  address_description: 'Road',
  latitude: 12.321,
  longitude: 77.65,
};
for (const [key, value] of Object.entries(request)) {
  test('New content in ' + key + ' invalidates replay', () =>
    assert.equal(
      sameRequest(request, { ...request, [key]: typeof value === 'number' ? value + 1 : 'other' }),
      false,
    ),
  );
}
test('Whitespace and equivalent decimal values allow replay', () =>
  assert.ok(sameRequest(request, { ...request, description: ' Waste ', latitude: '12.321000' })));
for (const [status, expected] of Object.entries({
  submitted: 'Reported',
  verified: 'Reported',
  assigned: 'Assigned',
  resolved: 'Verified',
  rejected: 'Rejected',
})) {
  for (const verification_status of [undefined, 'pending', 'approved', 'rejected']) {
    test('Presentation ' + status + ' with historical ' + verification_status, () =>
      assert.equal(progress({ status, verification_status }), expected),
    );
  }
}
for (const [verification_status, label] of [
  [undefined, 'Collection underway'],
  ['pending', 'Proof uploaded'],
  ['rejected', 'Re-collection required'],
]) {
  test(label, () => assert.equal(progress({ status: 'in_progress', verification_status }), label));
}
test('Reopened visible', () =>
  assert.equal(progress({ status: 'submitted', reopened_count: 1 }), 'Reopened'));
const reports = [
  {
    ward_name: 'South',
    category_name: 'Glass',
    priority: 'high',
    created_at: '2026-01-01',
    overdue: true,
    status: 'assigned',
    sla_deadline: '2026-01-03',
  },
  {
    ward_name: 'North',
    category_name: 'General',
    priority: 'urgent',
    created_at: '2026-01-02',
    status: 'resolved',
    resolved_at: '2026-01-03',
    rating: 4,
    reopened_count: 1,
    sla_deadline: '2026-01-02',
  },
  {
    ward_name: 'South',
    category_name: 'Glass',
    priority: 'low',
    created_at: '2026-01-03',
    status: 'rejected',
  },
];
for (const ward_name of ['', 'North', 'South'])
  for (const category_name of ['', 'Glass', 'General'])
    for (const priority of ['', 'urgent', 'low', 'high'])
      for (const overdue of [false, true]) {
        test('Queue ' + [ward_name, category_name, priority, overdue].join('/'), () => {
          const rows = queue(reports, { ...defaults, ward_name, category_name, priority, overdue });
          const indexes = new Set([0, 1, 2]);
          if (ward_name === 'North' || category_name === 'General') {
            indexes.delete(0);
            indexes.delete(2);
          }
          if (ward_name === 'South' || category_name === 'Glass') indexes.delete(1);
          if (priority)
            for (const i of indexes) if (i !== ['high', 'urgent', 'low'].indexOf(priority)) indexes.delete(i);
          if (overdue) {
            indexes.delete(1);
            indexes.delete(2);
          }
          assert.deepEqual(
            rows,
            [...indexes].reverse().map((i) => reports[i]),
          );
        });
      }
for (const [sort, order] of [
  ['priority', [1, 0, 2]],
  ['deadline', [1, 0, 2]],
  ['oldest', [0, 1, 2]],
  ['newest', [2, 1, 0]],
])
  test('Sort by ' + sort, () =>
    assert.deepEqual(
      queue(reports, { ...defaults, sort }),
      order.map((i) => reports[i]),
    ),
  );
test('Empty queue has no fabricated success rate', () => assert.equal(summarize([]).resolution, 0));
test('Exclude rejected reports and historical ratings', () =>
  assert.deepEqual(summarize(reports), {
    resolution: 50,
    hours: '24.0',
    satisfaction: '4.0',
    reopened: 1,
    overdue: 1,
  }));
for (const lat of [-89, -60, 0, 12, 60, 89]) {
  for (const lon of [-179.9999, 0, 179.9999]) {
    test('Nearby detection at ' + lat + ',' + lon, async () => {
      const neighbor = lon > 179 ? -179.9999 : lon < -179 ? 179.9999 : 0.0002;
      const distance = calculateDistanceMeters(lat, lon, lat, neighbor);
      assert.ok(distance <= 23);
      const result = await findNearbyActiveReports(
        {
          query: async (sql, values) => {
            assert.match(sql, /deleted_at IS NULL/);
            assert.equal(values[5], 'cat');
            return {
              rows: [
                { id: 'far', latitude: lat + 0.01, longitude: lon },
                { id: 'near', latitude: lat, longitude: neighbor },
              ],
            };
          },
        },
        { latitude: lat, longitude: lon, category_id: 'cat' },
      );
      assert.deepEqual(
        result.map((r) => r.id),
        ['near'],
      );
    });
  }
}

for (const bin_code of ['BIN-01', 'bin-1', 'BIN-0001']) {
  test('Only linked bin receives state ' + bin_code, () => {
    const states = binStates([
      { bin_code, status: 'resolved', ui_state: 'Verified' },
      { bin_code, status: 'assigned', ui_state: 'Assigned' },
    ]);
    assert.deepEqual([...states], [[1, 'Assigned']]);
  });
}
for (const bin_code of ['BIN-0', 'BIN-', 'BIN-x', 'UNKNOWN', 'BIN-1.5', undefined]) {
  test('Neutral marker for ' + bin_code, () =>
    assert.equal(binStates([{ bin_code, status: 'assigned', ui_state: 'Assigned' }]).size, 0),
  );
}
test('No repeated report markers', () =>
  assert.equal(binStates([{ bin_code: 'BIN-1', status: 'rejected', ui_state: 'Reported' }]).size, 0));
for (const prefix of ['=', '+', '-', '@', '  =', '  +', '  -', '  @', '\t', '\n', '\r']) {
  test('CSV prefix ' + JSON.stringify(prefix), () =>
    assert.ok(
      sanitizeCsvField(prefix + '1')
        .replace(/^"/, '')
        .startsWith("'"),
    ),
  );
}
