# Database

This directory contains the database schema migrations, seed scripts, and SQL definitions for the **Public Waste Collection Monitoring System** PostgreSQL / Supabase database.

## Directory Structure

```text
database/
├── migrations/          # Authoritative numbered SQL migrations (001–019)
├── seeds/
│   └── dev_seed.sql     # Development-only reference data and test fixtures
└── supabase/            # Supabase config, private bucket SQL, and legacy Edge archive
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
