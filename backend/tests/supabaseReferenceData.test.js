import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest as handleWardsRequest } from '../../database/supabase/functions/wards/index.ts';
import { handleRequest as handleCategoriesRequest } from '../../database/supabase/functions/categories/index.ts';
import { setDbClient, resetDbClient } from '../../database/supabase/functions/_shared/db.ts';

const sampleWardId = '22222222-2222-2222-2222-222222222222';
const sampleCategoryId = '44444444-4444-4444-4444-444444444444';

const testEnv = {
  NODE_ENV: 'test',
  FRONTEND_ORIGINS: 'https://waste-monitoring.vercel.app,http://localhost:5173',
};

describe('Supabase Edge Functions: reference data (wards & categories)', () => {
  beforeEach(() => {
    resetDbClient();
  });

  afterEach(() => {
    resetDbClient();
  });

  test('GET /wards returns all wards ordered by ward_number', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM wards') && sql.includes('ORDER BY ward_number ASC')) {
          return {
            rows: [
              { id: sampleWardId, ward_number: 1, name: 'Ward 1', zone_name: 'North' },
              { id: '33333333-3333-3333-3333-333333333333', ward_number: 2, name: 'Ward 2', zone_name: 'North' },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/wards', {
      method: 'GET',
    });

    const res = await handleWardsRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.length, 2);
    assert.equal(body.data[0].ward_number, 1);
  });

  test('GET /wards/:id returns ward details when found', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM wards') && sql.includes('WHERE id = $1')) {
          return {
            rows: [
              { id: sampleWardId, ward_number: 1, name: 'Central Ward', zone_name: 'Central' },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/wards/${sampleWardId}`, {
      method: 'GET',
    });

    const res = await handleWardsRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.name, 'Central Ward');
  });

  test('GET /wards/:id returns 404 when not found', async () => {
    setDbClient({
      query: async () => ({ rows: [] }),
    });

    const req = new Request(`https://edge.example.com/wards/${sampleWardId}`, {
      method: 'GET',
    });

    const res = await handleWardsRequest(req, testEnv);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.match(body.message, /Ward not found/i);
  });

  test('GET /wards/:id returns 400 for invalid UUID', async () => {
    const req = new Request('https://edge.example.com/wards/invalid-uuid', {
      method: 'GET',
    });

    const res = await handleWardsRequest(req, testEnv);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /Invalid ward ID format/i);
  });

  test('GET /categories returns active waste categories', async () => {
    setDbClient({
      query: async (sql) => {
        if (sql.includes('FROM waste_categories') && sql.includes('is_active = TRUE')) {
          return {
            rows: [
              { id: sampleCategoryId, code: 'ORGANIC', name: 'Organic Waste', color_code: '#00FF00', is_active: true },
              { id: '55555555-5555-5555-5555-555555555555', code: 'PLASTIC', name: 'Plastic Waste', color_code: '#FF0000', is_active: true },
            ],
          };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/categories', {
      method: 'GET',
    });

    const res = await handleCategoriesRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.length, 2);
    assert.equal(body.data[0].code, 'ORGANIC');
  });
});
