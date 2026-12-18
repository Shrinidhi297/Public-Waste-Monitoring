import './storage-fixture.js';
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import app from './fixture-app.js';
import { setPool, closePool } from '../src/config/database.js';
import { runSlaEscalationJob } from '../bin/sla-escalation-job.js';

let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await closePool();
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

beforeEach(async () => {
  await closePool();
});

const sampleAdminId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const sampleSupervisorId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const sampleDriverId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const sampleCitizenId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const sampleVehicleId = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
const sampleReportId = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
const sampleWardId = '11111111-1111-1111-1111-111111111111';

function createMockPool(queryHandler) {
  return {
    query: async (text, params) => {
      return queryHandler(text, params);
    },
    connect: async () => ({
      query: async (text, params) => queryHandler(text, params),
      release: () => {},
    }),
    end: async () => {},
  };
}

describe('Vehicle Capacity and Geofencing API', () => {
  test('GET /api/v1/vehicles/:id/capacity returns capacity utilization', async () => {
    setPool(
      createMockPool(async (text, params) => {
        if (text.includes('role') && text.includes('FROM profiles')) {
          return { rows: [{ role: 'admin', is_active: true }] };
        }
        if (text.includes('FROM collection_vehicles WHERE id = $1')) {
          return {
            rows: [
              {
                id: sampleVehicleId,
                vehicle_number: 'KA-01-EA-1234',
                vehicle_type: 'tipper_truck',
                capacity_kg: '2500.00',
                status: 'on_route',
              },
            ],
          };
        }
        if (text.includes('SUM(cr.weight_collected_kg)')) {
          return {
            rows: [
              {
                weight_collected_today: '1250.00',
                active_tasks_count: 2,
                completed_tasks_count: 3,
              },
            ],
          };
        }
        return { rows: [] };
      })
    );

    const res = await fetch(`${baseUrl}/api/v1/vehicles/${sampleVehicleId}/capacity`, {
      headers: {
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.capacity_kg, 2500);
    assert.equal(body.data.collected_weight_today_kg, 1250);
    assert.equal(body.data.utilization_percentage, 50);
    assert.equal(body.data.is_over_capacity, false);
    assert.equal(body.data.active_tasks_count, 2);
  });

  test('GET /api/v1/vehicles/locations includes is_stale calculation', async () => {
    const freshDate = new Date().toISOString();
    const staleDate = new Date(Date.now() - 20 * 60 * 1000).toISOString(); // 20 min ago

    setPool(
      createMockPool(async (text) => {
        if (text.includes('role') && text.includes('FROM profiles')) {
          return { rows: [{ role: 'admin', is_active: true }] };
        }
        if (text.includes('FROM collection_vehicles')) {
          return {
            rows: [
              {
                id: sampleVehicleId,
                vehicle_number: 'KA-01-V1',
                current_latitude: 12.9716,
                current_longitude: 77.5946,
                last_gps_at: freshDate,
              },
              {
                id: '99999999-9999-9999-9999-999999999999',
                vehicle_number: 'KA-01-V2',
                current_latitude: 12.98,
                current_longitude: 77.6,
                last_gps_at: staleDate,
              },
            ],
          };
        }
        return { rows: [] };
      })
    );

    const res = await fetch(`${baseUrl}/api/v1/vehicles/locations`, {
      headers: {
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.length, 2);
    assert.equal(body.data[0].is_stale, false);
    assert.equal(body.data[1].is_stale, true);
  });

  test('POST /api/v1/vehicles/:id/geofence-check triggers route_deviation alert when too far', async () => {
    let alertCreated = false;
    setPool(
      createMockPool(async (text, params) => {
        if (text.includes('role') && text.includes('FROM profiles')) {
          return { rows: [{ role: 'driver', is_active: true }] };
        }
        if (text.includes('FROM collection_vehicles WHERE id = $1')) {
          return { rows: [{ id: sampleVehicleId, vehicle_number: 'KA-01-V1' }] };
        }
        if (text.includes('FROM collection_assignments ca')) {
          // Assigned task stop at (12.9716, 77.5946)
          return {
            rows: [
              { assignment_id: '123', latitude: 12.9716, longitude: 77.5946 },
            ],
          };
        }
        if (text.includes('INSERT INTO vehicle_alerts')) {
          alertCreated = true;
          return {
            rows: [
              {
                id: 'alert-1',
                vehicle_id: sampleVehicleId,
                alert_type: 'route_deviation',
                message: 'Vehicle deviated from task stop',
              },
            ],
          };
        }
        return { rows: [] };
      })
    );

    // Current location is ~5 km away (13.02, 77.5946)
    const res = await fetch(`${baseUrl}/api/v1/vehicles/${sampleVehicleId}/geofence-check`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleDriverId}`,
        'x-test-role': 'admin',
      },
      body: JSON.stringify({
        latitude: 13.02,
        longitude: 77.5946,
        max_deviation_meters: 1000,
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.within_geofence, false);
    assert.equal(alertCreated, true);
  });
});

describe('Ward Cleanliness Scoring & Automated Performance Insights', () => {
  test('GET /api/v1/analytics/ward-cleanliness calculates cleanliness scores and grades', async () => {
    setPool(
      createMockPool(async (text) => {
        if (text.includes('role') && text.includes('FROM profiles')) {
          return { rows: [{ role: 'admin', is_active: true }] };
        }
        if (text.includes('FROM wards w') && text.includes('report_feedback')) {
          return {
            rows: [
              {
                ward_id: sampleWardId,
                ward_number: 101,
                ward_name: 'Indiranagar',
                total_reports: 10,
                resolved_reports: 9,
                active_reports: 1,
                escalated_reports: 1,
                avg_feedback_rating: '4.50',
              },
            ],
          };
        }
        return { rows: [] };
      })
    );

    const res = await fetch(`${baseUrl}/api/v1/analytics/ward-cleanliness`, {
      headers: {
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.wards.length, 1);
    const ward = body.data.wards[0];
    assert.equal(ward.ward_name, 'Indiranagar');
    assert.equal(typeof ward.cleanliness_score, 'number');
    assert.ok(ward.cleanliness_score >= 80);
    assert.equal(ward.cleanliness_grade, 'A');
  });

  test('GET /api/v1/analytics/performance returns operational metrics', async () => {
    setPool(
      createMockPool(async (text) => {
        if (text.includes('role') && text.includes('FROM profiles')) {
          return { rows: [{ role: 'admin', is_active: true }] };
        }
        if (text.includes('FROM waste_reports') && text.includes('avg_resolution_hours')) {
          return {
            rows: [
              {
                total_reports: 50,
                resolved_count: 45,
                escalated_count: 5,
                total_reopened: 2,
                avg_resolution_hours: '4.25',
              },
            ],
          };
        }
        if (text.includes('FROM collection_records cr')) {
          return {
            rows: [
              {
                total_collections: 40,
                total_weight_kg: '15400.50',
              },
            ],
          };
        }
        if (text.includes('FROM report_feedback rf')) {
          return {
            rows: [{ avg_rating: '4.65' }],
          };
        }
        return { rows: [] };
      })
    );

    const res = await fetch(`${baseUrl}/api/v1/analytics/performance`, {
      headers: {
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.total_reports, 50);
    assert.equal(body.data.total_resolved_reports, 45);
    assert.equal(body.data.average_resolution_hours, 4.25);
    assert.equal(body.data.escalation_rate_percent, 10);
    assert.equal(body.data.total_weight_collected_kg, 15400.5);
    assert.equal(body.data.average_satisfaction_rating, 4.65);
  });
});

describe('Secure File Upload Presigning API', () => {
  test('POST /api/v1/uploads/presigned-url rejects non-image mime types', async () => {
    const res = await fetch(`${baseUrl}/api/v1/uploads/presigned-url`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleCitizenId}`,
        'x-test-role': 'citizen',
      },
      body: JSON.stringify({
        file_name: 'script.exe',
        file_type: 'application/x-msdownload',
        file_size: 1024,
      }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /invalid file_type/i);
  });

  test('POST /api/v1/uploads/presigned-url rejects files exceeding 5MB', async () => {
    const res = await fetch(`${baseUrl}/api/v1/uploads/presigned-url`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleCitizenId}`,
        'x-test-role': 'citizen',
      },
      body: JSON.stringify({
        file_name: 'large_photo.jpg',
        file_type: 'image/jpeg',
        file_size: 6 * 1024 * 1024, // 6MB
      }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /file size must be/i);
  });

  test('POST /api/v1/uploads/presigned-url generates isolated upload path for citizen', async () => {
    const res = await fetch(`${baseUrl}/api/v1/uploads/presigned-url`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleCitizenId}`,
        'x-test-role': 'citizen',
      },
      body: JSON.stringify({
        file_name: 'overflowing_bin.jpg',
        file_type: 'image/jpeg',
        file_size: 1048576,
        folder: 'reports',
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.bucket, 'waste-photos');
    assert.ok(new URL(body.data.upload_url).searchParams.has('token'));
    assert.ok(body.data.path.startsWith(`reports/${sampleCitizenId}/`));
    assert.ok(body.data.upload_url.includes(body.data.path));
  });

  test('POST /api/v1/uploads/presigned-url forbids citizen from uploading to evidence folder', async () => {
    const res = await fetch(`${baseUrl}/api/v1/uploads/presigned-url`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sampleCitizenId}`,
        'x-test-role': 'citizen',
      },
      body: JSON.stringify({
        file_name: 'collection_proof.jpg',
        file_type: 'image/jpeg',
        file_size: 1048576,
        folder: 'evidence',
      }),
    });

    assert.equal(res.status, 403);
  });
});

describe('SLA Escalation Runner Job', () => {
  test('runSlaEscalationJob flags overdue reports and notifies active admins', async () => {
    let updatedReport = false;
    let notificationSent = false;

    const mockQuery = async (text, params) => {
      if (text.includes('WHERE wr.deleted_at IS NULL') && text.includes('sla_deadline < NOW()')) {
        return {
          rows: [
            {
              id: sampleReportId,
              report_number: 'REP-20261022-TEST',
              ward_id: sampleWardId,
              priority: 'high',
              sla_deadline: new Date(Date.now() - 3600000).toISOString(),
              ward_name: 'Indiranagar',
            },
          ],
        };
      }
      if (text.includes('UPDATE waste_reports') && text.includes('is_escalated = TRUE')) {
        updatedReport = true;
        return { rowCount: 1 };
      }
      if (text.includes("FROM profiles WHERE role = 'admin' AND is_active = TRUE")) {
        return {
          rows: [{ id: sampleSupervisorId }],
        };
      }
      if (text.includes('INSERT INTO notifications')) {
        notificationSent = true;
        return {
          rows: [{ id: 'notif-1' }],
        };
      }
      return { rows: [] };
    };

    const result = await runSlaEscalationJob({ dbQuery: mockQuery });

    assert.equal(result.scanned, 1);
    assert.equal(result.escalated, 1);
    assert.equal(updatedReport, true);
    assert.equal(notificationSent, true);
  });
});
