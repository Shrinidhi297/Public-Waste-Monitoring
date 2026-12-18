# Phase 1 integration and release guide

React uses Express at `/api/v1`. Clerk authenticates the session. Express loads the active PostgreSQL profile, authorizes operations and returns the board state. Supabase stores images privately. The browser uses signed upload and download URLs. Authenticated Express server-sent events invalidate scoped views. Polling every 30 seconds, focus and reconnect recover missed events. Live events are local to each Express process, so other replicas can lag until polling.

## Local verification

Use Node 24 and npm. From the repository root run

```sh
npm ci
npm ci --prefix frontend
npm run test:all
npm run check:phase1
```

The build runs first because the SPA routing test needs frontend/dist. Tests run against isolated fixtures. The integration test compiles the TypeScript client, starts Express, runs PostgreSQL in PGlite and exercises both roles. JWT verification and the storage HTTP service are simulated. The read-only configuration check expects real staging settings and returns a nonzero exit code if required settings are missing. It does not run migrations.

## Environment and deployment

1. Use separate development, staging and production resources. Copy the root and frontend .env.example templates to .env in their respective directories. Keep credentials out of Git and chat.
2. Configure DATABASE_URL with a direct or session-pooled PostgreSQL connection for migrations. Keep TLS verification enabled for hosted infrastructure. Set CLERK_SECRET_KEY or CLERK_JWT_KEY, CLERK_WEBHOOK_SECRET, the exact FRONTEND_ORIGINS and CLERK_AUTHORIZED_PARTIES, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server. The default private bucket is waste-photos.
3. Set VITE_CLERK_PUBLISHABLE_KEY for the same Clerk instance. Use VITE_API_BASE_URL=/api/v1 for Vite on port 5173 and Express on 5000, or an absolute HTTPS Express URL ending in /api/v1 for a separate static host. Rebuild after changing Vite variables. Without a Clerk key the build displays a configuration notice.
4. On a fresh, isolated target run `npm run migrate`. Only root migrations are authoritative. The runner checks checksums and takes an advisory lock. It omits obsolete client grants from 016 and 017 revokes browser access to the application tables and old role-parameterized RPCs. Retire direct writers and legacy Edge endpoints before switching existing traffic. Never run database/migrations or supabase/migrations as an additional installation path.
5. For Supabase, run supabase/schema_and_seed.sql after the root migrations to provision the private bucket. Verify generic policies on storage.objects also deny public writes and deletes. For a custom bucket, provision it separately with the same private configuration and change SUPABASE_STORAGE_BUCKET. The server validates file type, image signature and byte count. Review abandoned upload objects against report and record references before any cleanup.
6. Configure Clerk's signed user.created, user.updated and user.deleted webhooks at the Express URL ending in /api/v1/webhooks/clerk. New identities are citizens. After sign-in, verify the Clerk user ID and provision an administrator using a trusted database operator. Never infer admin status from an email, browser field or metadata. Confirm access for at least one real administrator before cutover.
7. Provision wards, active categories and available vehicles. The optional development seed requires NODE_ENV=development, ALLOW_DEV_SEED=true and DATABASE_DEV_TARGET_ID matching the isolated development database name. Run `npm run seed` there only. Seed identities do not authenticate real users.
8. Run `npm run dev` locally. For same-origin deployment run `npm run frontend:build` and `npm start` with NODE_ENV=production. For split hosting publish frontend/dist separately and keep Express on a host that supports streaming. Forward Authorization and disable response buffering for /api/v1/notifications/stream. The Vercel SPA rewrites do not deploy Express.
9. Check /health and /ready, run `npm run check:phase1` with the actual deployment environment and validate the staging scenario below. Run the existing SLA job with `node bin/sla-escalation-job.js` from one scheduled worker after validating the target.

## Existing data and rollback

Back up the database, storage objects and previous deployment configuration. Rehearse a restore in staging first. A root 016 upgrade is tested. The historical portal bootstrap, archived as docs/legacy-supabase.sql.txt, used a different schema and removed ward columns. The runner stops when it detects this shape. Do not bypass the check. Use a separate database and map Clerk subjects to profiles, recover ward/category UUIDs, copy media, preserve source IDs and compare counts and evidence per report. Quarantine ambiguous verified/completed records for manual review. Never infer resolution from the old UI label alone. Preserve rejected attempts and audit history. No automatic live conversion is performed.

Retain any browser queues under pwm_pending_sync_reports_v1 for owner review. Match report numbers and photos to the database before resubmitting. The new client saves owner-specific text/location drafts, never a durable local photo. After reload reattach the file and retry. A successful submission clears that draft. Local previews cannot substitute for stored evidence.

Before cutover freeze legacy writes, recheck counts and referenced media, then switch frontend and API together. For rollback stop new writes, retain a copy of new records, restore the matched prior app/database and storage configuration, and reconcile post-cutover changes before reopening. Do not run the legacy SQL as a rollback.

## Acceptance checks

| Operation | Database expectation | Portal |
|---|---|---|
| Citizen submits a GPS or pinned report with a photo | submitted, history and admin notice | Reported |
| Admin schedules an operator and vehicle | verified during triage, then assigned in one transaction | Assigned |
| Admin starts work | assignment and report in_progress | Assigned |
| Admin uploads proof | completed assignment, pending record, report in_progress | Proof uploaded |
| Admin rejects with reason | original evidence retained, new attempt required | Recollection required |
| Admin dispatches again | new assignment associated with the same report | Assigned |
| Admin approves new proof | approved record and resolved report | Verified |
| Owner reopens within seven days | verified for redispatch, previous records retained | Reported |

Use two separate browser sessions, plus a second citizen to confirm data isolation. Verify the original and cleanup photos actually load before approving. Test duplicate clicks, retries, missing proof, archive restrictions, stale decisions and inactive profiles. Check read receipts and toast behavior after reconnect. Compare the HUD with the report list. Its twelve city markers are illustrative, not geographic telemetry. Test feedback, reopening and overdue notifications. Confirm an unavailable database returns 503, and that an offline draft never claims success. Keep production traffic on the existing release until all live checks pass.
