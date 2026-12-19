import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function findFrontendDir() {
  const candidates = [
    path.resolve('ECO-WATCH-Frontend'),
    path.resolve('..', 'ECO-WATCH-Frontend'),
    path.join(process.cwd(), 'ECO-WATCH-Frontend'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const FRONTEND_DIR = findFrontendDir();
const FRONTEND_SRC = FRONTEND_DIR ? path.join(FRONTEND_DIR, 'src') : null;
const FRONTEND_DIST = FRONTEND_DIR ? path.join(FRONTEND_DIR, 'dist') : null;

describe('Public Waste Collection Monitoring System Mock Data Removal & Real Persistence Audit', () => {
  it('1. Verifies no mock data sources are imported or defined in backend API controllers', () => {
    if (FRONTEND_SRC && fs.existsSync(FRONTEND_SRC)) {
      const filesToCheck = [
        path.join(FRONTEND_SRC, 'context', 'EcoWatchContext.tsx'),
        path.join(FRONTEND_SRC, 'components', 'citizen', 'CitizenDashboard.tsx'),
        path.join(FRONTEND_SRC, 'components', 'staff', 'StaffDashboard.tsx'),
        path.join(FRONTEND_SRC, 'components', 'admin', 'AdminDashboard.tsx'),
        path.join(FRONTEND_SRC, 'components', 'citizen', 'ReportWasteModal.tsx'),
        path.join(FRONTEND_SRC, 'components', 'layout', 'Navbar.tsx'),
        path.join(FRONTEND_SRC, 'App.tsx'),
      ];

      for (const file of filesToCheck) {
        if (fs.existsSync(file)) {
          const content = fs.readFileSync(file, 'utf8');
          assert.ok(!content.includes("from '../data/mockData'"), `${file} must not import from mockData`);
          assert.ok(!content.includes("from '../../data/mockData'"), `${file} must not import from mockData`);
          assert.ok(!content.includes('INITIAL_USERS'), `${file} must not use INITIAL_USERS`);
          assert.ok(!content.includes('INITIAL_WORKERS'), `${file} must not use INITIAL_WORKERS`);
          assert.ok(!content.includes('INITIAL_REPORTS'), `${file} must not use INITIAL_REPORTS`);
          assert.ok(!content.includes('INITIAL_NOTIFICATIONS'), `${file} must not use INITIAL_NOTIFICATIONS`);
          assert.ok(!content.includes('DemoWalkthroughBar'), `${file} must not use DemoWalkthroughBar`);
        }
      }
    }

    const controllerDir = fs.existsSync(path.resolve('src', 'controllers'))
      ? path.resolve('src', 'controllers')
      : path.resolve('backend', 'src', 'controllers');

    const controllerFiles = fs.readdirSync(controllerDir).filter(f => f.endsWith('.js'));
    assert.ok(controllerFiles.length >= 7, 'Backend must contain all primary controller modules');

    for (const cf of controllerFiles) {
      const content = fs.readFileSync(path.join(controllerDir, cf), 'utf8');
      assert.ok(!content.includes('INITIAL_USERS'), `${cf} must not contain INITIAL_USERS`);
      assert.ok(!content.includes('INITIAL_REPORTS'), `${cf} must not contain INITIAL_REPORTS`);
      assert.ok(!content.includes('mockData'), `${cf} must not reference mockData`);
    }
  });

  it('2. Verifies backend persistence delegates to real database and no in-memory storage fallback is used', () => {
    if (FRONTEND_SRC && fs.existsSync(path.join(FRONTEND_SRC, 'context', 'EcoWatchContext.tsx'))) {
      const contextContent = fs.readFileSync(path.join(FRONTEND_SRC, 'context', 'EcoWatchContext.tsx'), 'utf8');
      assert.ok(!contextContent.includes('ecowatch_reports'), 'EcoWatchContext must not store ecowatch_reports in localStorage');
      assert.ok(!contextContent.includes('ecowatch_workers'), 'EcoWatchContext must not store ecowatch_workers in localStorage');
      assert.ok(!contextContent.includes('ecowatch_notifications'), 'EcoWatchContext must not store ecowatch_notifications in localStorage');
    }

    const reportsPath = fs.existsSync(path.resolve('src', 'controllers', 'reports.js'))
      ? path.resolve('src', 'controllers', 'reports.js')
      : path.resolve('backend', 'src', 'controllers', 'reports.js');
    const reportsContent = fs.readFileSync(reportsPath, 'utf8');
    assert.ok(reportsContent.includes('query(') || reportsContent.includes('withTransaction('), 'Reports controller must use database query abstraction');
    assert.ok(!reportsContent.includes('global.mockReports'), 'Reports controller must not use mock persistence');
  });

  it('3. Verifies Citizen workflow and reports retrieval query real database records without bypass', () => {
    if (FRONTEND_SRC && fs.existsSync(path.join(FRONTEND_SRC, 'components', 'citizen', 'CitizenDashboard.tsx'))) {
      const citizenContent = fs.readFileSync(path.join(FRONTEND_SRC, 'components', 'citizen', 'CitizenDashboard.tsx'), 'utf8');
      assert.ok(!citizenContent.includes("userId === 'user-1'"), 'CitizenDashboard must not hardcode user-1 fallback');
      assert.ok(!citizenContent.includes('reports.length <= 10'), 'CitizenDashboard must not show all reports if <= 10');
    }

    const reportsPath = fs.existsSync(path.resolve('src', 'controllers', 'reports.js'))
      ? path.resolve('src', 'controllers', 'reports.js')
      : path.resolve('backend', 'src', 'controllers', 'reports.js');
    const reportsContent = fs.readFileSync(reportsPath, 'utf8');
    assert.ok(reportsContent.includes('citizen_id') || reportsContent.includes('req.user.id'), 'Reports controller must filter by citizen identity');
  });

  it('4. Verifies Staff & Driver workflows do not use fake fallback assignments or worker index bypass', () => {
    if (FRONTEND_SRC && fs.existsSync(path.join(FRONTEND_SRC, 'components', 'staff', 'StaffDashboard.tsx'))) {
      const staffContent = fs.readFileSync(path.join(FRONTEND_SRC, 'components', 'staff', 'StaffDashboard.tsx'), 'utf8');
      assert.ok(!staffContent.includes('workers[0]'), 'StaffDashboard must not fall back to workers[0]');
    }

    const driverPath = fs.existsSync(path.resolve('src', 'controllers', 'driver.js'))
      ? path.resolve('src', 'controllers', 'driver.js')
      : path.resolve('backend', 'src', 'controllers', 'driver.js');
    const driverContent = fs.readFileSync(driverPath, 'utf8');
    assert.ok(driverContent.includes('driver_id') || driverContent.includes('req.user.id'), 'Driver controller must enforce driver-specific authorization');
  });

  it('5. Verifies Supabase Edge Functions enforce real PostgreSQL persistence without mock fallbacks', () => {
    if (FRONTEND_SRC && fs.existsSync(path.join(FRONTEND_SRC, 'data', 'mockData.ts'))) {
      const mockDataContent = fs.readFileSync(path.join(FRONTEND_SRC, 'data', 'mockData.ts'), 'utf8');
      assert.ok(mockDataContent.includes('INITIAL_USERS: User[] = [];'), 'INITIAL_USERS must be empty');
      assert.ok(mockDataContent.includes('INITIAL_WORKERS: Worker[] = [];'), 'INITIAL_WORKERS must be empty');
      assert.ok(mockDataContent.includes('INITIAL_REPORTS: WasteReport[] = [];'), 'INITIAL_REPORTS must be empty');
      assert.ok(mockDataContent.includes('INITIAL_NOTIFICATIONS: AppNotification[] = [];'), 'INITIAL_NOTIFICATIONS must be empty');
    }

    const functionsDir = fs.existsSync(path.resolve('database', 'supabase', 'functions'))
      ? path.resolve('database', 'supabase', 'functions')
      : path.resolve('supabase', 'functions');

    const edgeReports = fs.readFileSync(path.join(functionsDir, 'reports', 'index.ts'), 'utf8');
    assert.ok(edgeReports.includes('getDbClient') || edgeReports.includes('withTransaction'), 'Edge reports function must query real database');
    assert.ok(!edgeReports.includes('MOCK_REPORTS'), 'Edge reports function must not contain mock data');
  });

  it('6. Verifies no backend credentials or secrets are leaked into code or distribution bundles', () => {
    if (FRONTEND_DIST && fs.existsSync(path.join(FRONTEND_DIST, 'assets'))) {
      const distAssetsDir = path.join(FRONTEND_DIST, 'assets');
      const files = fs.readdirSync(distAssetsDir);
      const jsFiles = files.filter(f => f.endsWith('.js'));
      if (jsFiles.length > 0) {
        for (const jsFile of jsFiles) {
          const code = fs.readFileSync(path.join(distAssetsDir, jsFile), 'utf8');
          assert.ok(!code.includes('postgresql://'), `Database connection URL must not be in bundle ${jsFile}`);
          assert.ok(!code.includes('SUPABASE_SERVICE_ROLE_KEY'), `Service role key must not be in bundle ${jsFile}`);
          assert.ok(!code.includes('CLERK_SECRET_KEY'), `Clerk secret key must not be in bundle ${jsFile}`);
          assert.ok(!code.includes('CLERK_WEBHOOK_SECRET'), `Webhook secret must not be in bundle ${jsFile}`);
        }
      }
    }

    const appPath = fs.existsSync(path.resolve('src', 'app.js'))
      ? path.resolve('src', 'app.js')
      : path.resolve('backend', 'src', 'app.js');
    const appContent = fs.readFileSync(appPath, 'utf8');
    assert.ok(appContent.includes('Internal Server Error'), 'Error handler must mask internal server errors');
    assert.ok(!appContent.includes('DATABASE_URL='), 'app.js must not leak DATABASE_URL in code');
  });
});
