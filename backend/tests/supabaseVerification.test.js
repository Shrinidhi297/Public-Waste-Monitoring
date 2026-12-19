import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../../database/supabase/functions/verification/index.ts';
import { setTokenVerifier, resetTokenVerifier } from '../../database/supabase/functions/_shared/auth.ts';
import { setDbClient, resetDbClient } from '../../database/supabase/functions/_shared/db.ts';

const sampleSupervisorProfileId = '33333333-3333-3333-3333-333333333333';
const sampleAdminProfileId = '44444444-4444-4444-4444-444444444444';
const sampleCitizenProfileId = '55555555-5555-5555-5555-555555555555';
const sampleRecordId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const sampleAssignmentId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const sampleReportId = '88888888-8888-8888-8888-888888888888';
const sampleWardId = '77777777-7777-7777-7777-777777777777';

const testEnv = {
  NODE_ENV: 'test',
  FRONTEND_ORIGINS: 'https://waste-monitoring.vercel.app,http://localhost:5173',
  CLERK_SECRET_KEY: 'sk_test_sample',
};

describe('Supabase Edge Function: verification', () => {
  beforeEach(() => {
    setTokenVerifier(async token=>({sub:token.replace(/^fixture:/,"")}));
    resetDbClient();
  });

  afterEach(() => {
    resetTokenVerifier();
    resetDbClient();
  });

  test('GET /verification/pending rejects citizen with 403 Forbidden', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [{ id: sampleCitizenProfileId, role: 'citizen', is_active: true }] };
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/verification/pending', {
      method: 'GET',
      headers: { Authorization: `Bearer fixture:${sampleCitizenProfileId}` },
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /Forbidden.*supervisors and admins/i);
  });

  test('GET /verification/pending returns empty array if supervisor has no assigned wards', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [{ id: sampleSupervisorProfileId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [] }; // no assigned wards
        }
        return { rows: [] };
      },
    });

    const req = new Request('https://edge.example.com/verification/pending', {
      method: 'GET',
      headers: { Authorization: `Bearer fixture:${sampleSupervisorProfileId}` },
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.deepEqual(body.data, []);
  });

  test('PATCH /verification/:recordId/approve approves record and resolves report', async () => {
    const executedQueries = [];

    setDbClient({
      query: async (sql, params) => {
        executedQueries.push(sql);
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [{ id: sampleSupervisorProfileId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return {
            rows: [{
              id: sampleRecordId,
              assignment_id: sampleAssignmentId,
              verification_status: 'pending',
              assignment_status: 'completed',
              report_id: sampleReportId,
              bin_id: null,
            }],
          };
        }
        if (sql.includes('FROM waste_reports')) {
          return {
            rows: [{
              id: sampleReportId,
              ward_id: sampleWardId,
              status: 'in_progress',
              deleted_at: null,
            }],
          };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [{ 1: 1 }] }; // supervisor is authorized for this ward
        }
        if (sql.includes('UPDATE collection_records')) {
          return {
            rows: [{
              id: sampleRecordId,
              verification_status: 'approved',
              verified_by: sampleSupervisorProfileId,
            }],
          };
        }
        if (sql.includes("UPDATE waste_reports SET status = 'resolved'")) {
          return { rows: [{ id: sampleReportId }] };
        }
        if (sql.includes('INSERT INTO report_status_history')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer fixture:${sampleSupervisorProfileId}` },
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'success');
    assert.equal(body.data.verification_status, 'approved');

    // Confirm waste report was resolved and status history was recorded
    const reportResolved = executedQueries.some((q) => q.includes("UPDATE waste_reports SET status = 'resolved'"));
    const historyInserted = executedQueries.some((q) => q.includes('INSERT INTO report_status_history'));
    assert.equal(reportResolved, true, 'Must resolve waste report upon approval');
    assert.equal(historyInserted, true, 'Must record resolved status in report history');
  });

  test('PATCH /verification/:recordId/approve rejects supervisor unassigned to ward with 403', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [{ id: sampleSupervisorProfileId, role: 'supervisor', is_active: true }] };
        }
        if (sql.includes('FROM collection_records cr')) {
          return {
            rows: [{
              id: sampleRecordId,
              assignment_id: sampleAssignmentId,
              verification_status: 'pending',
              assignment_status: 'completed',
              report_id: sampleReportId,
              bin_id: null,
            }],
          };
        }
        if (sql.includes('FROM waste_reports')) {
          return {
            rows: [{
              id: sampleReportId,
              ward_id: sampleWardId,
              status: 'in_progress',
              deleted_at: null,
            }],
          };
        }
        if (sql.includes('FROM supervisor_ward_assignments')) {
          return { rows: [] }; // NOT authorized for this ward
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/verification/${sampleRecordId}/approve`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer fixture:${sampleSupervisorProfileId}` },
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.message, /not authorized to verify collection records for this ward/i);
  });

  test('PATCH /verification/:recordId/reject requires non-empty rejection_reason', async () => {
    setDbClient({
      query: async (sql, params) => {
        if (sql.includes('FROM profiles WHERE clerk_user_id = $1')) {
          return { rows: [{ id: sampleSupervisorProfileId, role: 'supervisor', is_active: true }] };
        }
        return { rows: [] };
      },
    });

    const req = new Request(`https://edge.example.com/verification/${sampleRecordId}/reject`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer fixture:${sampleSupervisorProfileId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ rejection_reason: '' }),
    });

    const res = await handleRequest(req, testEnv);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.message, /non-empty rejection reason is required/i);
  });
});
