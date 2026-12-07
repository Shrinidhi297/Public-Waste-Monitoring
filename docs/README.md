# Public Waste Collection Monitoring System

**A backend-driven platform for transparent, accountable, and efficient public waste collection management.**

A software system designed to digitize waste reporting, coordinate collection operations, manage staff responsibilities, and support verification through role-based access control and a centralized database.

---

## Overview

The **Public Waste Collection Monitoring System** aims to improve how public waste collection activities are reported, assigned, monitored, and verified.

The backend provides APIs for citizens to report waste-related issues, drivers to manage collection assignments, supervisors to verify completed work, and administrators to manage operational responsibilities.

Built around **Node.js, Express, Supabase, PostgreSQL, and Clerk authentication**, the system emphasizes secure API access, data integrity, traceable operations, and automated testing.

## Key Features

### Citizen Services
- Submit reports about waste collection issues.
- Retrieve reports associated with the authenticated citizen.
- Access available waste categories and wards.
- Track report status through the reporting workflow.

### Collection Operations
- Provide drivers with assignment and dashboard data.
- Retrieve assignment details for authorized users.
- Support collection status transitions.
- Record collection completion evidence where supported by the configured storage workflow.

### Supervisor Management
- Manage verification of collection activities.
- Verify or reject completed collection records.
- Restrict supervisor access to assigned wards.
- Maintain traceability of supervisor-to-ward assignment changes.

### Administration
- Manage administrative operations through protected APIs.
- Assign and unassign supervisors to wards.
- Retrieve operational information and worker records.
- Maintain audit history for relevant administrative actions.

### Security and Data Integrity
- Clerk-based authentication.
- Server-side authentication and role-based authorization.
- PostgreSQL-backed user profiles and role information.
- Ward-level access restrictions.
- Input validation and controlled status transitions.
- Webhook signature verification for Clerk events.
- Database constraints and relationships to protect data integrity.

## System Architecture

The application follows a backend-first architecture with a centralized PostgreSQL database.

```mermaid
flowchart TD
    A[Client Applications] --> B[Clerk Authentication]
    B --> C[Authenticated API Requests]
    C --> D[Supabase Edge Functions]
    C --> E[Express Development API]
    D --> F[Authorization and Business Logic]
    E --> F
    F --> G[Supabase PostgreSQL]
    H[Clerk Webhooks] --> I[Signature Verification]
    I --> J[User Profile Synchronization]
    J --> G
```

**Architecture responsibilities**

- **Clerk:** Identity management and authentication.
- **Supabase Edge Functions:** Server-side API execution.
- **Express:** Local development or fallback API support, where configured.
- **PostgreSQL:** Persistent application data, relationships, constraints, and role information.
- **Database migrations:** Version-controlled schema evolution.
- **Automated tests:** Verification of API behavior, authentication, authorization, and business rules.

The Express fallback and Edge Functions must be configured for their intended environments; they should not be assumed to be interchangeable production services.

## Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | JavaScript runtime |
| Express.js | HTTP API and local development support |
| Supabase | Backend platform and database integration |
| PostgreSQL | Relational data storage |
| Supabase Edge Functions | Server-side API execution |
| Clerk | Authentication and identity management |
| SQL migrations | Database schema versioning |
| GitHub Actions | Continuous integration and automated checks |
| Node.js test runner | Backend and API testing |

## API Modules

The backend includes the following reported API modules.

| Module | Responsibility |
|---|---|
| `wards` | Ward information |
| `categories` | Waste category information |
| `reports` | Waste report management |
| `driver-dashboard` | Driver dashboard information |
| `driver-assignment-details` | Assignment details |
| `assignments` | Collection assignment operations |
| `verification` | Supervisor verification workflow |
| `admin` | Administrative operations and assignments |
| `clerk-webhook` | Clerk event and profile synchronization |

Exact routes, request schemas, and response formats should be documented from the current implementation rather than inferred from module names.

## Database Design

The database is organized around the core entities required for waste reporting and collection operations.

Reported tables include:

- `profiles`
- `wards`
- `waste_categories`
- `waste_reports`
- `report_status_history`
- `collection_vehicles`
- `bins`
- `collection_assignments`
- `collection_records`
- `supervisor_ward_assignments`
- `supervisor_ward_assignment_history`
- `notifications`
- `schema_migrations`

Foreign keys, check constraints, and migration-managed schema changes support relational consistency and maintainability.

**Database principles**
- Keep persistent application data in PostgreSQL.
- Enforce permissions on the server, not only in the client.
- Validate relationships and status transitions.
- Preserve relevant audit and status history.
- Apply schema changes through reviewed migrations.

## Authentication and Authorization

Authentication is handled through Clerk, while application roles are maintained in PostgreSQL.

The backend is designed around role-based permissions for:

- **Citizens:** Manage their own reports.
- **Drivers:** Access their assigned collection work.
- **Supervisors:** Verify activities within their authorized wards.
- **Administrators:** Perform authorized system-wide administrative operations.

The backend must independently validate requests and enforce resource ownership. A role or user identifier supplied by a client must not, by itself, grant access.

Clerk webhook events should be validated using their signatures before processing. Sensitive credentials must remain in environment variables or the relevant secret-management system and must never be committed to Git.

## Getting Started

### Prerequisites

Install the following before running the project:

- Node.js version compatible with the repository configuration.
- npm.
- Git.
- Access to the configured Supabase project.
- A Clerk development instance and the required authentication configuration.

### 1. Project Directory

Navigate to the project root directory:

```bash
cd Public-Waste-collection-Monitoring-System
```

### 2. Install dependencies

Inspect the repository's `package.json` files and install dependencies in the appropriate project directory.

For a root-level Node.js project:

```bash
npm ci
```

If the backend has a separate package directory and lockfile, install its dependencies there as well. Use the existing lockfiles rather than creating new ones unnecessarily.

### 3. Configure environment variables

Create the appropriate local environment file based on the project's existing configuration and environment-variable validation.

Variable names reported by the project include:

```dotenv
CLERK_SECRET_KEY=
CLERK_WEBHOOK_SECRET=
CLERK_PUBLISHABLE_KEY=
DATABASE_URL=
FRONTEND_ORIGINS=
NODE_ENV=development
```

These names must be checked against the current code and deployment environment before use. Configure only the variables required by the selected runtime.

**Important security notes**
- Never commit `.env` files or real credentials.
- Use separate development and production credentials.
- Keep the webhook signing secret private.
- Configure CORS for explicitly trusted origins in production.
- Do not expose privileged database credentials to clients.

### 4. Database setup

Configure the database connection using the project's existing Supabase and PostgreSQL configuration.

Review the migration files before applying them. Apply migrations only to the intended development database and follow the repository's documented migration procedure.

Do not run destructive schema changes against a production database without an approved backup and migration plan.

### 5. Run the backend

Use the existing scripts defined in `package.json`.

For example, if the repository defines a development script:

```bash
npm run dev
```

The exact command and local API address depend on the current configuration. Consult the repository scripts and server entry point before starting the application.

### 6. Run the tests

Use the test commands defined by the current repository.

Common examples, when the corresponding scripts or files exist:

```bash
npm test
node --test tests/cors.test.js
npm run test:edge
```

Check the current `package.json` before running each command. Some test suites may require environment variables or a configured local service.

GitHub Actions should run the same relevant checks in a reproducible environment. A successful local test run alone does not establish that the remote workflow is passing.

## Testing and Quality Assurance

The project includes backend and Edge Function tests intended to cover areas such as:

- API request validation and response handling.
- CORS configuration.
- Authentication and authorization.
- Role-based access restrictions.
- Report ownership and assignment access.
- Clerk webhook verification and profile synchronization.
- Database-related business rules.
- Regression prevention for existing functionality.

Run the relevant test suites before submitting changes. Record actual test results in pull requests and CI reports; do not treat unverified test counts as guarantees.

## Continuous Integration

GitHub Actions is used to automate backend quality checks.

A reliable CI pipeline should:

1. Check out the repository.
2. Install the supported Node.js version.
3. Install dependencies from lockfiles.
4. Configure non-production test environment variables.
5. Run backend tests.
6. Run Edge Function tests.
7. Validate formatting or diff integrity where configured.
8. Report failures clearly.

Production secrets should not be required for unit tests that can run with safe test fixtures. Integration tests that require external services should declare their prerequisites explicitly.

## Project Structure

The exact structure may evolve as the backend is maintained. The following is a conceptual guide; verify the actual paths in the repository.

```text
Public-Waste-Collection-Monitoring-System/
├── .github/
│   └── workflows/
├── src/
│   ├── app.js
│   ├── controllers/
│   ├── routes/
│   ├── middleware/
│   └── services/
├── supabase/
│   ├── functions/
│   └── migrations/
├── tests/
├── backend/
│   ├── src/
│   ├── tests/
│   └── package.json
├── package.json
├── package-lock.json
└── README.md
```

Some directories may not exist in the current repository. Use the actual repository tree as the source of truth and remove this example section's unsupported paths before publishing the README.

## Engineering Principles

The project follows these development priorities:

- **Security first:** Authenticate requests and enforce authorization on the server.
- **Data integrity:** Use relational constraints and reviewed database migrations.
- **Maintainability:** Keep API responsibilities and business logic organized.
- **Traceability:** Preserve relevant status changes and administrative audit history.
- **Testability:** Validate business rules and prevent regressions through automated tests.
- **Reliable delivery:** Use CI to detect failures before changes are integrated.

## Current Development Status

The project has reported implementations for API modules, Clerk authentication, PostgreSQL-backed role management, database migrations, and backend/Edge Function tests.

Before marking the project production-ready, verify the current GitHub Actions status, deployed Edge Functions, database migration state, webhook configuration, and any required evidence-storage integration.

## Future Improvements

Potential areas for continued development include:

- More comprehensive API integration and end-to-end tests.
- Operational metrics and performance monitoring.
- Improved audit reporting and error observability.
- Rate limiting and additional abuse protection.
- Documented API contracts and example requests.
- Verified evidence-photo storage and access policies.
- Automated migration validation and deployment checks.

## Contributing

Contributions should preserve existing business logic and security guarantees.

1. Review the existing implementation before editing.
2. Keep changes focused and avoid unrelated modifications.
3. Add or update tests for behavior changes.
4. Validate migrations before applying them.
5. Never commit credentials or production data.
6. Review CI results before merging.

## License

No license has been specified in this README. Add the appropriate license file and update this section once the project owner has selected a license.

---

**Public Waste Collection Monitoring System** — building toward more accountable, transparent, and reliable public waste collection operations.
