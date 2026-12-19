import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { optimizeWaypoints } from '../src/controllers/routing.js';
import { classifyWasteImage } from '../src/controllers/ai.js';

describe('Phase 6: Deterministic route planning', () => {
  test('single waypoint returns structured object with assumptions and limitations', () => {
    const start = { latitude: 12.97, longitude: 77.59 };
    const result = optimizeWaypoints(start, [
      { id: 'wp-1', latitude: 12.98, longitude: 77.6 },
    ]);

    assert.equal(Array.isArray(result), false);
    assert.equal(result.stops_count, 1);
    assert.equal(result.waypoints.length, 1);
    assert.equal(result.waypoints[0].sequence, 1);
    assert(result.total_distance_km > 0);
    assert(result.estimated_duration_minutes >= 8);
    assert.equal(result.return_distance_km, 0);
    assert.equal(result.assumptions.distance_method, 'haversine_great_circle');
    assert.equal(result.assumptions.return_to_start, false);
    assert(Array.isArray(result.limitations) && result.limitations.length >= 3);
  });

  test('return_to_start adds return leg distance back to start_location', () => {
    const start = { latitude: 12.97, longitude: 77.59 };
    const waypoints = [
      { id: 'a', latitude: 12.98, longitude: 77.6 },
      { id: 'b', latitude: 12.99, longitude: 77.61 },
    ];

    const oneWay = optimizeWaypoints(start, waypoints, { returnToStart: false });
    const roundTrip = optimizeWaypoints(start, waypoints, { returnToStart: true });

    assert.equal(roundTrip.assumptions.return_to_start, true);
    assert(roundTrip.return_distance_km > 0);
    assert(roundTrip.total_distance_km > oneWay.total_distance_km);
    assert(roundTrip.estimated_duration_minutes >= oneWay.estimated_duration_minutes);
  });

  test('tie-breaking is deterministic regardless of input waypoint order', () => {
    const start = { latitude: 12.97, longitude: 77.59 };
    const wpA = { id: 'stop-a', latitude: 12.98, longitude: 77.59 };
    const wpB = { id: 'stop-b', latitude: 12.96, longitude: 77.59 };

    const first = optimizeWaypoints(start, [wpA, wpB]);
    const reversed = optimizeWaypoints(start, [wpB, wpA]);

    assert.deepEqual(
      first.waypoints.map((w) => w.id),
      reversed.waypoints.map((w) => w.id)
    );
    assert.equal(first.waypoints[0].id, 'stop-a');
  });
});

describe('Phase 6: Honest AI heuristic disclosures', () => {
  test('classifyWasteImage clearly marks heuristic output as uncalibrated requiring human review', async () => {
    let statusCode;
    let payload;
    const req = { body: { photo_url: 'https://example.com/ewaste_battery.jpg' } };
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        payload = body;
        return this;
      },
    };
    const next = (err) => {
      throw err;
    };

    await classifyWasteImage(req, res, next);

    assert.equal(statusCode, 200);
    assert.equal(payload.data.dominant_category, 'E_WASTE');
    assert.equal(payload.data.method, 'url_keyword_heuristic');
    assert.equal(payload.data.calibrated, false);
    assert.equal(payload.data.requires_human_review, true);
    assert.match(payload.data.heuristic_notice, /not a trained machine-learning model/i);
    assert(Array.isArray(payload.data.limitations) && payload.data.limitations.length >= 2);
  });
});
