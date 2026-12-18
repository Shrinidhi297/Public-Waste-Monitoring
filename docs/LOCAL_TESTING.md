# Local verification without administrator accounts

Use Node 24, npm and installed Google Chrome. Run from the project root as a regular user. The Windows run used Node 24.13.1. Package installation and audits use the npm registry. No Clerk or Supabase dashboard, Docker daemon, local service password or production database is needed.

```sh
npm ci
npm ci --prefix frontend
npm run test:all
npm run test:workflow
npm audit
npm audit --prefix frontend
git diff --check
```

Run test:all first because the browser harness loads the built CSS. The second command in the test pair launches Chrome via playwright-core. Set CHROME_CHANNEL=msedge to try an installed Edge instead. Chrome is the locally verified browser. Run in a clean checkout without deployed environment settings.

The test runner starts an isolated embedded PostgreSQL server on loopback with a temporary random password. The schema uses root migrations 001 through 019. The QA-only esbuild entry replaces the identity hook, loads the real React pages and restricts browser traffic to the local server and fixtures. The injected verifier is confined to the test process. The normal frontend build does not import qa. Photo storage and reverse-geocoding responses are simulated. Database requests use a real connection pool. PGlite tests separately exercise restricted roles.

The harness closes the browser, server and database. Interrupted runs can leave an ignored qa/pg-* test directory. Confirm that the exact temporary cluster is stopped before removing its generated directory. Avoid running any migration or staging check against shared infrastructure for local verification.
