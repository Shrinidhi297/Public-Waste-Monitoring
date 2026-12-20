# Original text-ID Supabase project

Set WARDLESS=true in the root .env and VITE_WARDLESS=true in frontend/.env before building. Use the project URL and publishable key (SUPABASE_URL and SUPABASE_ANON_KEY), Clerk publishable key in both environments, CLERK_ISSUER, CLERK_AUTHORIZED_PARTIES and FRONTEND_ORIGINS. Use the same exact origin for the browser and SQL policy. For the combined local server use http://localhost:3000. Restart Express and rebuild Vite after changing settings.

## Project owner setup

The keys can invoke the installed function with a signed Clerk session. They cannot install SQL or configure the Supabase dashboard.

1. Back up the original project and test against a staging copy. Compare the original text-ID table definitions with the columns used by database/wardless.sql. Do not execute docs/legacy-supabase.sql.txt or run the numbered migration series on this schema. Check existing triggers, access policies, and profile ownership. In particular, confirm clients cannot change roles, profiles, reports or evidence outside authorized operations. This script does not replace existing grants, triggers or policies.
2. Configure Clerk as a third-party provider in Supabase. Confirm signed sessions have role authenticated, the expected issuer and authorized party, subject and session ID. Admins need MFA and a matching active profiles row. Use an existing verified Clerk subject to link an existing profile. The function never merges accounts by email.
3. Create a private Storage bucket pwm-wardless limited to JPEG, WebP and PNG, maximum 5 MiB. Keep the original waste-photos bucket intact. Check that other policies do not grant public access, overwrite or deletion. Original public URLs in that project are preserved. Check any other historical media format separately.
4. In a reviewed copy of database/wardless.sql replace REPLACE_CLERK_ISSUER and REPLACE_FRONTEND_ORIGIN throughout with exact origins without trailing slashes. The SQL defines a new private schema, authenticated workflow RPC, health response and scoped storage policies. Run once as project owner after staging validation. It does not seed, reset, backfill or drop original tables. Existing records are only changed through explicit application operations. Prior report snapshots are stored for wardless updates.
5. Confirm /ready reports connected and waste_categories is accessible. Check actual Clerk sign-in, private image upload and review, notifications, redelivery and existing data in staging. The readiness endpoint alone cannot verify any user's permissions. Stop writes and restore the prior app configuration if staging checks fail. Preserve new history and storage during rollback.

## Local checks

Use Node 24 with Chrome installed. Set DOTENV_CONFIG_PATH to NUL on Windows or /dev/null on Unix for isolated tests. Run npm run test:all and npm run test:workflow. Set PWM_BROWSER_TEST=true and run node --test backend/tests/wardless.test.js to include the wardless Chrome submission and admin list. The test uses transient PGlite with local schema fixtures, simulated JWT and Storage and no hosted database writes.

The adapter covers the portal lifecycle, notification polling and report CSV export. The standalone analytics, fleet, route optimization and SLA worker APIs remain specific to the numbered PostgreSQL schema. The new mode does not use the legacy Edge Functions or webhooks.

## Guest reporting

The wardless /report page allows signed-out submissions. The guest endpoint accepts a photo, category, location and description and returns only the report number. It creates no profile and grants no history access. New installs require the guest function and private photo table in database/wardless.sql. Keep pwm_wardless outside exposed schemas. Guest photo bytes are stored there and returned to admins on the report board. Monitor board size and apply upstream request limits. Do not rerun the full installer on an existing installation.
