import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require(path.resolve('frontend/node_modules/esbuild'));

/**
 * Loads frontend/src/lib/api.ts in Node with an in-memory mock Supabase client
 * (simulating a Supabase DB where the `wards` table and `ward_id`/`ward_name`
 * columns have been completely removed) and isolated per-session localStorage.
 */
async function loadFrontendApiWithSupabaseMock(dbState) {
  const storageMap = new Map();
  globalThis.localStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
    clear: () => storageMap.clear(),
  };

  const mockSupabasePlugin = {
    name: 'mock-supabase',
    setup(build) {
      build.onResolve({ filter: /supabaseClient$/ }, () => ({
        path: 'mock-supabase-client',
        namespace: 'mock-ns',
      }));
      build.onLoad({ filter: /.*/, namespace: 'mock-ns' }, () => ({
        contents: `
          export const supabase = new Proxy({}, {
            get(_target, prop) {
              const target = globalThis.__MOCK_SUPABASE__;
              const val = target[prop];
              return typeof val === 'function' ? val.bind(target) : val;
            }
          });
        `,
        loader: 'js',
      }));
    },
  };

  // Allowed columns on waste_reports WITHOUT wards
  const allowedWasteReportColumns = new Set([
    'id', 'report_number', 'reporter_id', 'reporter_name', 'bin_id',
    'category_id', 'category_name', 'latitude', 'longitude',
    'address_description', 'description', 'photo_url', 'status', 'priority',
    'ui_state', 'driver_id', 'driver_name', 'proof_photo_url', 'proof_notes',
    'proof_submitted_at', 'verified_at', 'verification_notes', 'audit_trail',
    'resolved_at', 'deleted_at', 'created_at', 'updated_at',
  ]);

  function makeBuilder(table) {
    const ctx = {
      table,
      op: 'select',
      payload: null,
      filters: [],
      orderBy: null,
    };

    const execute = async () => {
      if (dbState.forceOffline) {
        return { data: null, error: { message: 'Network error: offline' } };
      }
      if (table === 'wards') {
        return { data: null, error: { message: 'relation "public.wards" does not exist' } };
      }
      if (table === 'waste_categories') {
        return {
          data: [
            { id: 'cat-01', code: 'GENERAL', name: 'General Municipal', description: 'General', color_code: '#46636c' },
          ],
          error: null,
        };
      }
      if (table === 'waste_reports') {
        if (ctx.op === 'insert') {
          // Strictly reject any ward_id or ward_name column since wards were removed
          for (const key of Object.keys(ctx.payload)) {
            if (!allowedWasteReportColumns.has(key)) {
              return {
                data: null,
                error: { message: `Could not find the '${key}' column of 'waste_reports' in the schema cache` },
              };
            }
          }
          const row = { deleted_at: null, ...ctx.payload };
          dbState.waste_reports.push(row);
          return { data: row, error: null };
        }
        if (ctx.op === 'update') {
          const idFilter = ctx.filters.find((f) => f.col === 'id');
          let updated = null;
          for (const row of dbState.waste_reports) {
            if (!idFilter || row.id === idFilter.val) {
              Object.assign(row, ctx.payload);
              updated = row;
            }
          }
          return { data: updated, error: null };
        }
        // select
        let rows = [...dbState.waste_reports];
        for (const f of ctx.filters) {
          if (f.type === 'is' && f.val === null) {
            rows = rows.filter((r) => r[f.col] === null || r[f.col] === undefined);
          } else if (f.type === 'eq') {
            rows = rows.filter((r) => r[f.col] === f.val);
          }
        }
        if (ctx.orderBy) {
          rows.sort((a, b) => (a[ctx.orderBy] < b[ctx.orderBy] ? 1 : -1));
        }
        return { data: ctx.single ? (rows[0] || null) : rows, error: null };
      }
      if (table === 'notifications') {
        if (ctx.op === 'insert') {
          const row = { ...ctx.payload };
          dbState.notifications.push(row);
          return { data: row, error: null };
        }
        if (ctx.op === 'select') {
          let rows = [...dbState.notifications];
          for (const f of ctx.filters) {
            if (f.type === 'eq') rows = rows.filter((r) => r[f.col] === f.val);
          }
          return { data: rows, error: null };
        }
        return { data: [], error: null };
      }
      return { data: [], error: null };
    };

    const builder = {
      select() { return builder; },
      insert(row) { ctx.op = 'insert'; ctx.payload = row; return builder; },
      update(patch) { ctx.op = 'update'; ctx.payload = patch; return builder; },
      eq(col, val) { ctx.filters.push({ type: 'eq', col, val }); return builder; },
      is(col, val) { ctx.filters.push({ type: 'is', col, val }); return builder; },
      or() { return builder; },
      order(col) { ctx.orderBy = col; return builder; },
      single() { ctx.single = true; return execute(); },
      maybeSingle() { ctx.single = true; return execute(); },
      then(resolve, reject) { return execute().then(resolve, reject); },
    };
    return builder;
  }

  globalThis.__MOCK_SUPABASE__ = {
    from: (table) => makeBuilder(table),
    rpc: async () => ({ data: null, error: { message: 'RPC not mocked' } }),
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: () => {},
  };

  const result = await esbuild.build({
    entryPoints: [path.resolve('frontend/src/lib/api.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    plugins: [mockSupabasePlugin],
  });

  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  const mod = await import(dataUrl);
  return { api: mod.api, isNotificationForUser: mod.isNotificationForUser, storageMap };
}

describe('Frontend Report Persistence & Admin Reception (No Wards)', () => {
  test('User reports persist without wards, never vanish on refresh/poll, and Admin receives ALL reports', async () => {
    const dbState = {
      forceOffline: false,
      waste_reports: [],
      notifications: [],
    };

    // Session 1: User A submits a report (no wards table in DB)
    const userSessionA = await loadFrontendApiWithSupabaseMock(dbState);
    const createdA = await userSessionA.api.createReport({
      category_id: 'cat-01',
      latitude: 12.9716,
      longitude: 77.5946,
      address_description: '100 Feet Road Bin #1',
      description: 'Overflowing bin near bus stand',
      priority: 'high',
      reporter_id: 'user_A',
    });
    assert.equal(dbState.waste_reports.length, 1, 'Report A must be inserted into Supabase waste_reports');
    assert.equal(dbState.waste_reports[0].reporter_id, 'user_A');

    // Simulate 10s poll / page reload on User A's browser -> report MUST NOT vanish!
    const afterPollA = await userSessionA.api.getReports();
    assert.equal(afterPollA.length, 1);
    assert.equal(afterPollA[0].id, createdA.id);

    // Session 2: User B submits a second report
    const userSessionB = await loadFrontendApiWithSupabaseMock(dbState);
    const createdB = await userSessionB.api.createReport({
      category_id: 'cat-01',
      latitude: 12.975,
      longitude: 77.599,
      address_description: 'Central Market Gate 2',
      description: 'Damaged container lid',
      priority: 'urgent',
      reporter_id: 'user_B',
    });
    assert.equal(dbState.waste_reports.length, 2);

    // Session 3: Admin opens Admin Portal on a completely fresh browser (empty localStorage)
    const adminSession = await loadFrontendApiWithSupabaseMock(dbState);
    const adminReports = await adminSession.api.getReports();
    assert.equal(adminReports.length, 2, 'Admin must receive ALL reports submitted by User A and User B');
    assert.ok(adminReports.some((r) => r.id === createdA.id && r.address_description === '100 Feet Road Bin #1'));
    assert.ok(adminReports.some((r) => r.id === createdB.id && r.address_description === 'Central Market Gate 2'));

    // Verify Admin receives notifications for both reports, while User A & User B only see their own
    const adminNotifs = await adminSession.api.getNotifications('admin', false, 'admin_user');
    assert.equal(adminNotifs.notifications.length, 2);
    const userANotifs = await userSessionA.api.getNotifications('citizen', false, 'user_A');
    assert.equal(userANotifs.notifications.length, 0);
    const userBNotifs = await userSessionB.api.getNotifications('citizen', false, 'user_B');
    assert.equal(userBNotifs.notifications.length, 0);

    // Admin advances User A's report through collection & verification -> User A + Admin notified, User B gets 0
    await adminSession.api.assignToDriver(createdA.id, 'Municipal Fleet');
    await adminSession.api.uploadProof(createdA.id, 'https://example.com/after.jpg', 'Cleaned');
    await adminSession.api.verifyCollection(createdA.id, 'Verified clean');

    const userANotifsAfter = await userSessionA.api.getNotifications('citizen', false, 'user_A');
    assert.equal(userANotifsAfter.notifications.length, 3);
    assert.ok(userANotifsAfter.notifications.every((n) => n.recipient_id === 'user_A'));

    const userBNotifsAfter = await userSessionB.api.getNotifications('citizen', false, 'user_B');
    assert.equal(userBNotifsAfter.notifications.length, 0, 'User B must never see User A status notifications');
  });

  test('Offline-created report does not vanish on subsequent empty DB poll and auto-syncs to Admin when online', async () => {
    const dbState = {
      forceOffline: true,
      waste_reports: [],
      notifications: [],
    };

    const userSession = await loadFrontendApiWithSupabaseMock(dbState);
    const offlineReport = await userSession.api.createReport({
      category_id: 'cat-01',
      latitude: 12.97,
      longitude: 77.59,
      address_description: 'Offline Test Street',
      description: 'Submitted while offline',
      priority: 'medium',
      reporter_id: 'user_offline',
    });

    // Even if remote getReports returns [] (or fails), the pending report must NOT vanish
    dbState.forceOffline = false; // DB comes back online and has 0 rows prior to sync
    const syncedReports = await userSession.api.getReports();
    assert.equal(syncedReports.length, 1);
    assert.equal(syncedReports[0].id, offlineReport.id);
    assert.equal(dbState.waste_reports.length, 1, 'Pending report should auto-sync to Supabase once online');

    // Now a fresh Admin session sees it too
    const adminSession = await loadFrontendApiWithSupabaseMock(dbState);
    const adminReports = await adminSession.api.getReports();
    assert.equal(adminReports.length, 1);
    assert.equal(adminReports[0].address_description, 'Offline Test Street');
  });
});
