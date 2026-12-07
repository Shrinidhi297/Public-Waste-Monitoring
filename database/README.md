# Database

This directory contains the database schema migrations, seed scripts, and SQL definitions for the **Public Waste Collection Monitoring System** PostgreSQL / Supabase database.

## Directory Structure

```text
database/
├── migrations/          # Numbered SQL migration files executed sequentially
│   ├── 001_initial_schema.sql
│   ├── 002_bins_and_assignments.sql
│   ├── 003_collection_records.sql
│   ├── 004_drop_collection_photos.sql
│   ├── 005_audit_logs.sql
│   ├── 006_reports_status_check.sql
│   ├── 007_ward_boundaries.sql
│   ├── 008_assignments_ward_id.sql
│   ├── 009_clerk_auth_integration.sql
│   ├── 010_create_supervisor_ward_assignments.sql
│   └── 011_create_supervisor_ward_assignment_history.sql
└── seeds/
    └── dev_seed.sql     # Development-only reference data and test fixtures
```

## Running Migrations

Migrations are managed by the transactional advisory-locked migration runner (`backend/bin/migrate.js`).

From the project root:
```bash
npm run migrate
```

Or from inside `backend/`:
```bash
npm run migrate
```

Safety properties enforced:
- Exclusive PostgreSQL advisory lock (`ADVISORY_LOCK_ID`) prevents concurrent migration execution.
- SHA-256 checksum verification detects unauthorized alterations to previously applied migrations.
- Each migration executes in its own isolated transaction (`BEGIN` / `DDL` / `COMMIT`).
- Unhandled errors trigger immediate `ROLLBACK` and advisory lock release.

## Running Development Seed Data

From the project root:
```bash
npm run seed
```

Safety properties enforced:
- `NODE_ENV` must be `development`.
- `ALLOW_DEV_SEED` must be `true`.
- Authoritative target database check (`current_database()`) prevents accidental execution against production.
