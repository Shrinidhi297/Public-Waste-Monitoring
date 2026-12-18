import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import app from './fixture-app.js';
import { setPool, closePool } from '../src/config/database.js';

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

const sampleAdminId = '11111111-1111-1111-1111-111111111111';
const sampleSupervisorId = '22222222-2222-2222-2222-222222222222';
const sampleCitizenId = '33333333-3333-3333-3333-333333333333';
const sampleWardId = '44444444-4444-4444-4444-444444444444';

describe('Dashboard Analytics & Hotspots API', () => {
  test('GET /api/v1/analytics/overview rejects citizens with 403', async () => {
    const res = await fetch(`${baseUrl}/api/v1/analytics/overview`, {
      headers: {
        Authorization: `Bearer ${sampleCitizenId}`,
        'x-test-role': 'citizen',
      },
    });

    assert.equal(res.status, 403);
  });

  test('GET /api/v1/analytics/overview returns aggregate metrics for admin', async () => {
    setPool({
      end: async () => {},
      async query(text) {
        if (text.includes('status') && text.includes('COUNT(*)::int AS count') && text.includes('FROM waste_reports')) {
          return {
            rows: [
              { status: 'submitted', count: 10 },
              { status: 'verified', count: 5 },
              { status: 'in_progress', count: 8 },
              { status: 'resolved', count: 27 },
            ],
          };
        }
        if (text.includes('cr.verification_status') && text.includes('FROM collection_records cr')) {
          return {
            rows: [
              { verification_status: 'approved', count: 25, weight: '1250.00' },
              { verification_status: 'pending', count: 3, weight: '150.00' },
            ],
          };
        }
        if (text.includes('SELECT w.id AS ward_id')) {
          return {
            rows: [
              { ward_id: sampleWardId, ward_number: 1, ward_name: 'Ward 1', total_reports: 50, resolved_reports: 27, active_reports: 23 },
            ],
          };
        }
        if (text.includes('role') && text.includes('COUNT(*)::int AS count') && text.includes('FROM profiles')) {
          return {
            rows: [
              { role: 'driver', count: 6 },
              { role: 'supervisor', count: 2 },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/analytics/overview`, {
      headers: {
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.reports_summary.total, 50);
    assert.equal(body.data.reports_summary.resolved, 27);
    assert.equal(body.data.reports_summary.resolution_rate_percent, 54.0);
    assert.equal(body.data.collections_summary.total_weight_kg, 1400.0);
    assert.equal(body.data.active_personnel.active_drivers, 6);
  });

  test('GET /api/v1/analytics/hotspots returns spatial clusters with severity', async () => {
    setPool({
      end: async () => {},
      async query(text) {
        if (text.includes('ROUND(latitude, 3)')) {
          return {
            rows: [
              {
                latitude: '12.971',
                longitude: '77.594',
                report_count: 14,
                ward_id: sampleWardId,
                severity: 'critical',
              },
              {
                latitude: '12.980',
                longitude: '77.600',
                report_count: 4,
                ward_id: sampleWardId,
                severity: 'moderate',
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/analytics/hotspots?days=30`,{headers:{Authorization:"Bearer "+sampleAdminId}});
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.hotspots.length, 2);
    assert.equal(body.data.hotspots[0].severity, 'critical');
  });
});

describe('CSV Reports Export API & Injection Protection', () => {
  test('GET /api/v1/reports/export/csv rejects unauthorized roles with 403', async () => {
    const res = await fetch(`${baseUrl}/api/v1/reports/export/csv`, {
      headers: {
        Authorization: `Bearer ${sampleCitizenId}`,
        'x-test-role': 'citizen',
      },
    });

    assert.equal(res.status, 403);
  });

  test('GET /api/v1/reports/export/csv escapes malicious formula prefixes', async () => {
    setPool({
      end: async () => {},
      async query(text) {
        if (text.includes('wr.report_number') && text.includes('FROM waste_reports wr')) {
          return {
            rows: [
              {
                report_number: '=cmd|\' /C calc\'!A0', // Dangerous formula injection attempt
                status: '+APPROVED',                  // Dangerous formula prefix attempt
                priority: '-HIGH',                    // Dangerous formula prefix attempt
                ward_number: 1,
                ward_name: '@DangerousWard',          // Dangerous formula prefix attempt
                category_name: 'Plastic',
                latitude: '12.9716',
                longitude: '77.5946',
                address_description: 'Normal Address, Sector 4',
                created_at: '2026-10-21T10:00:00Z',
                resolved_at: null,
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const res = await fetch(`${baseUrl}/api/v1/reports/export/csv`, {
      headers: {
        Authorization: `Bearer ${sampleAdminId}`,
        'x-test-role': 'admin',
      },
    });

    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    const csvText = await res.text();

    // Verify header line
    assert.match(csvText, /Report Number,Status,Priority,Ward Number/);

    // Verify formula prefixes were neutralized with a leading apostrophe
    assert.match(csvText, /'=cmd/);
    assert.match(csvText, /'\+APPROVED/);
    assert.match(csvText, /'\-HIGH/);
    assert.match(csvText, /'@DangerousWard/);
  });
});
