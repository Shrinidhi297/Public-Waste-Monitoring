# Phase 2 authentication and security

The local branch builds on Phase 1 commit 61f691c. The Express server owns business access. The root migration series owns the database. Follow [Phase 1 setup](PHASE1.md) with the production additions below. No hosted account is required for the test suite.

## Local verification

Use Node 24 and the committed lockfiles. Run in a clean checkout without live environment values or an admin login. Package installation and audit use the npm registry. The tests use loopback HTTP, a temporary RSA key pair, in-process PGlite databases and a storage fixture.

```sh
npm ci
npm ci --prefix frontend
npm run test:all
npm audit
npm audit --prefix frontend
git diff --check
```

The baseline had 397 tests. The completed local run passed 532 tests in 76 suites, including 135 additional tests. Both npm audits returned zero findings at the time of the run. Vite warns about chunks over 500 kB. The build validates compilation and bundling. Browser interactions with hosted Clerk, real devices, Supabase policies on the deployed tenant and the GitHub-hosted CI job remain unverified.

## 2.1 Access inventory

| Surface | Required access |
| --- | --- |
| Health, readiness, wards, categories | Public reference or service metadata |
| POST /api/v1/reports/sync-profile | Verified Clerk subject. Initial account gets citizen access |
| Session, profile, board, reports, history, duplicate check, uploads, notifications, AI | Active account. Citizen reads are scoped to the owner |
| Feedback and reopen | Original reporter |
| Assignments, proof, decisions, staff tools, analytics, routing, vehicles, escalation listing, status, soft deletion and export | Admin |
| Role and active status changes, export | Admin with recent second factor in production |

The legacy Deno HTTP entry points in this checkout respond with 410. Their handler unit tests remain for historical compatibility. Updating the repository cannot disable an already deployed function.

## 2.2 Authentication

The browser sends an Authorization bearer token. The server uses Clerk verification and checks expiry, start time, issuer, authorized party, subject, pending status and configured audience. Production requires a session ID. Raw UUIDs fail in every environment. Production requires an admin second factor and a factor age of at most ten minutes for sensitive actions. New local tests exercise the real verification library with ephemeral keys.

## 2.3 Roles and administrative access

Only active citizen and admin profiles are accepted. Each request resolves the Clerk subject from PostgreSQL. Client roles, email matches and test headers confer no privileges. Role changes and suspensions recheck the actor after acquiring the transaction lock. An admin cannot remove their own access. This preserves a distinct active administrator during interactive removals. Handle suspensions explicitly in the portal. Maintain a second enrolled admin and a database-operator recovery procedure.

## 2.4 Ownership and privacy

Reports, board, history, feedback, reopening, uploads and notification reads enforce ownership. Citizens receive reduced history and board fields. Duplicate checks withhold nearby report details. Admin clients retain operational fields. Verify access with two unrelated citizens and an admin in staging.

## 2.5 Database

Migration 018 enables RLS and revokes browser table access. The trusted Express group pwm_runtime has cross-user access for authorized business operations. Express enforces citizen ownership. The separate pwm_worker group has limited SLA columns, active admin identifiers and escalation notification access. The runtime login must inherit pwm_runtime, have no table ownership or RLS bypass, and remain separate from the worker and migration operator. Production startup checks the runtime identity. PGlite tests use SET ROLE for both groups and verify access denial for anon and authenticated.

## 2.6 Evidence

The server checks actor and assignment paths, 5 MiB limit, content type, signature, successful image decoding, single frame, 8192-pixel side limit and 16 megapixels. It records SHA-256 for new uploads. Triggers protect original evidence references and digests, decided proof and history. Historical rows may lack hashes. The hash covers original bytes. Database protections do not prevent a privileged storage operator from replacing an object. Keep storage private, disallow overwrites and restrict service keys. Original files may contain location metadata.

## 2.7 Profile synchronization

After Clerk sign-in, React sends the session token to POST /api/v1/reports/sync-profile. The verified subject identifies the profile. New profiles are citizens. Existing roles and suspensions stay in PostgreSQL. Include email or primary_email_address in signed session claims to keep email current. Without either, existing addresses are retained and new profiles receive a local placeholder. Display names prefer signed names, then the UI display name. No background account updates occur. Deactivate departed users in the portal and revoke their Clerk sessions. Historical deletion records remain protected by migration 018.

## 2.8 HTTP controls

The API applies origin checks, Helmet, permissions and cache headers, a 1 MiB JSON limit, field and pagination validation, request IDs and generic internal errors. Production uses shared PostgreSQL operation counters and per-process IP limits. Review trusted proxy topology before deployment. Schedule cleanup of expired security_limits rows. CSP starts in report-only mode. Validate the real sign-in, map, storage, camera and 3D origins before enabling CSP_ENFORCE=true.

## 2.9 Browser sessions

The client checks identity on focus and every minute. Revocation clears account state. Drafts are per-user and per-tab, expire after 24 hours and exclude the file and token. The UI allows discarding a saved draft. Switching users or signing out clears unrelated drafts. Legacy persistent pwm_draft_ entries are removed when the session initializes. Inform users to submit any important drafts before upgrading.

## 2.10 Streaming

SSE requires a header token and limits each account to four simultaneous connections per server process. A stream closes at token expiry or five minutes, whichever comes first. Every 25 seconds the server checks role and activity. Client reconnects use a fresh token. A session change can take up to the next heartbeat to close a stream.

## 2.11 Audit

GET /api/v1/admin/audit/security returns the latest 100 events. Profile access changes are recorded transactionally. Authentication failures, access denials, rate limits and exports use best-effort logging after the response. Monitor audit persistence errors. Events omit JWTs, request bodies and query strings. Application roles cannot update or delete the history.

## 2.12 Dependency and configuration checks

The workflow in .github/workflows/security.yml installs locked dependencies on Node 24, builds, runs tests and checks both dependency trees. Production requires explicit secure origins, verification material, database TLS and storage configuration. Use a secret manager. Keep all private values out of Vite and Git.

## 2.13 Regression suite

- tests/phase2.test.js exercises the actual Express middleware, authorization matrix, locally signed JWTs, MFA, invalid input, denial logs, stream expiry, image validation and draft lifecycle.
- tests/phase1.test.js exercises migration from 016, a fresh install, checksum reruns, restricted database roles, the SLA worker, repeat profile synchronization, evidence immutability and the compiled TypeScript client through the report lifecycle.
- Existing controller suites use explicit test-only identity and transaction fixtures. Archived driver and verification controller tests run separately from the production route restrictions. The main authorization suite imports the real application directly.

## 2.14 Admin handover and rollback

1. Back up the database, private objects, existing grants and configuration. Rehearse recovery on an isolated staging copy. Pause writers during cutover. Verify that the database uses the root migration series.
2. Run npm run migrate as the migration operator. The operator needs permission to create the two NOLOGIN groups or the DBA can precreate them. Grant pwm_runtime to a dedicated inheriting application login. Grant pwm_worker to a different inheriting job login. Use separate DATABASE_URL values for those processes. Preserve certificate verification. Supply DATABASE_CA_PATH if needed.
3. Configure the exact HTTPS FRONTEND_ORIGINS, CLERK_ISSUER and CLERK_AUTHORIZED_PARTIES without trailing slashes. Supply CLERK_JWT_KEY or CLERK_SECRET_KEY. Set CLERK_AUDIENCE if issued. Confirm the session token supplies the expected factor age. Enroll two admins before enabling production traffic. Retire previously deployed Edge writers.
4. Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY only on the server. Verify waste-photos is private and signed uploads cannot overwrite existing evidence. Run npm run check:phase1 only against an authorized configured staging project. That check contacts services.
5. Set NODE_ENV=production. Test admin MFA and renewal, cross-user denial, deletion, upload, verification and rejection, SSE reconnect and role changes. Confirm browser and worker privileges, audit persistence, CSP and proxy headers. Enable enforcement after validating the required origins.
6. If cutover fails, stop new writes, preserve events and reconcile any intervening data. Restore the matched pre-release database, objects and server configuration from the rehearsed snapshot or apply a reviewed forward fix. Avoid editing migration checksums, disabling RLS or re-enabling retired writers as a shortcut.
