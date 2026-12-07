# Project Memory: Public Waste Collection Monitoring System

## 1. Project Overview & Identity
- **Project Name:** Public Waste Collection Monitoring System
- **Domain:** Municipal waste reporting, collection dispatching, supervisor verification, and civic accountability.
- **Repository Path:** `d:\Projects\Public-Waste-collection-Monitoring-System`
- **Core Objective:** Provide a resilient, secure backend platform facilitating end-to-end waste collection tracking—from citizen reporting and driver dispatching to supervisor verification and administrative governance.

---

## 2. Core Architecture & Stack

### Technology Stack
- **Runtime:** Node.js (v18+ / v20+) & Deno (Supabase Edge Functions)
- **API Framework:** Express.js 5.x (Development & Fallback Backend)
- **Serverless API Gateway:** Supabase Edge Functions (Deno runtime, TypeScript)
- **Database:** Supabase PostgreSQL with SQL schema migrations
- **Authentication & Identity:** Clerk (JWT bearer tokens, Webhook sync)
- **Security & Middleware:** Helmet, CORS, standardwebhooks, parameterized SQL queries

### Architecture Diagram
```
[Client Web / Mobile] 
        │
        ▼ (JWT Bearer Token)
┌────────────────────────────────────────────────────────┐
│                   API Gateway Layer                    │
│  - Supabase Edge Functions: /functions/v1/<endpoint>   │
│  - Express Fallback Server: /api/v1/<endpoint>         │
└───────────────────────────┬────────────────────────────┘
                            │
               ┌────────────┴────────────┐
               ▼                         ▼
      [Authentication & RBAC]    [Clerk Webhook Listener]
      - Clerk JWT validation     - Signature verification
      - DB user profile sync     - User sync to PostgreSQL
               │                         │
               └────────────┬────────────┘
                            ▼
               [Supabase PostgreSQL DB]
        (Tables, Triggers, Constraints, RLS)
```

---

## 3. Role-Based Access Control (RBAC) & Actor Workflows

The PostgreSQL `users` table is the authoritative source of truth for user roles and active status.

| Role | Responsibilities & Capabilities |
| :--- | :--- |
| **Citizen** (`citizen`) | Submits waste reports with location & images; tracks own submitted reports; views public wards and waste categories. |
| **Driver** (`driver`) | Views assigned collection routes/tasks; retrieves assignment details; updates collection status (`in_progress`, `completed`); uploads completion proof. |
| **Supervisor** (`supervisor`) | Oversees collections within designated wards (`supervisor_wards`); verifies completed collections (`approved` or `rejected` with notes). |
| **Admin** (`admin`) | Manages wards, categories, supervisor assignments, worker profiles; inspects audit logs and operational metrics. |

---

## 4. Key Data Entities & Database Relationships

- **`users`**: Synced from Clerk (`clerk_user_id`, `role`, `email`, `first_name`, `last_name`, `is_active`).
- **`wards`**: Municipal zones (`ward_number`, `name`, `zone_name`, `supervisor_id`).
- **`waste_categories`**: Reference categories (`household`, `commercial`, `hazardous`, etc.).
- **`waste_reports`**: Citizen-submitted complaints (`reporter_id`, `ward_id`, `category_id`, `status`, `coordinates`, `image_url`).
- **`collection_assignments`**: Dispatched tasks for drivers linked to reports or scheduled routes (`driver_id`, `ward_id`, `status`).
- **`collections`**: Collection records executed by drivers with timestamp and completion notes.
- **`verifications`**: Supervisor approvals/rejections with audit notes and ward constraint validation.
- **`supervisor_wards`**: Mapping table assigning supervisors to specific geographic wards.

---

## 5. API Design & Standard Contract

All endpoints adhere to a standardized JSON response envelope:

### Success Envelope (HTTP 200, 201)
```json
{
  "status": "success",
  "data": { ... }
}
```

### Error Envelope (HTTP 4xx, 5xx)
```json
{
  "status": "error",
  "message": "Human-readable safe error message"
}
```

### Key API Modules
1. **Reference Data:** `GET /wards`, `GET /wards/:id`, `GET /categories`
2. **Citizen Reports:** `POST /reports`, `GET /reports`, `GET /reports/:id`
3. **Driver Operations:** `GET /driver/dashboard`, `GET /driver/assignments/:id`, `POST /driver/collections`
4. **Supervisor Operations:** `GET /verifications/pending`, `POST /verifications`
5. **Admin Operations:** `POST /admin/assign-supervisor`, `DELETE /admin/assign-supervisor`, `GET /admin/users`
6. **Webhooks:** `POST /clerk-webhook` (Listens to `user.created`, `user.updated`, `user.deleted`)

---

## 6. Directory Structure

```
d:\Projects\Public-Waste-collection-Monitoring-System\
├── backend/                       # Backend root & Supabase Edge Functions
│   ├── supabase/
│   │   └── functions/
│   │       ├── _shared/           # Shared auth, cors, and database utilities
│   │       ├── admin/             # Admin management functions
│   │       ├── assignments/       # Collection assignments
│   │       ├── categories/        # Category lookup
│   │       ├── clerk-webhook/     # Clerk webhook listener & user sync
│   │       ├── driver-dashboard/  # Driver assignments & metrics
│   │       ├── reports/           # Report submission & queries
│   │       ├── verification/      # Supervisor verification flows
│   │       └── wards/             # Ward listings & details
├── bin/                           # Operational scripts (migrate.js, seed.js)
├── migrations/                    # SQL schema migration files
├── seeds/                         # Seed data for local & staging environments
├── src/                           # Express 5 fallback REST API
│   ├── app.js                     # Express application setup
│   ├── config/                    # DB pool, Clerk, and environment configuration
│   ├── controllers/              # Route controllers
│   ├── middlewares/              # Auth, error handling, rate limiting
│   ├── routes/                    # API v1 route declarations
│   ├── services/                  # Business logic services
│   └── server.js                  # Express entry point
├── tests/                         # Node.js native test runner test suite
├── .env.example                   # Reference environment variables
├── API_CONTRACT.md                # Authoritative frontend-backend API specification
├── ARCHITECTURE.md                # Comprehensive technical architecture & system design
├── DEPLOYMENT.md                  # Deployment guides for Supabase & Express
├── MEMORY.md                      # Persistent project memory & developer guidelines
└── README.md                      # Project setup and overview
```

---

## 7. Environment Variables Reference

Critical configuration keys (see `.env.example` for comprehensive list):
- `PORT`: Express server port (default: `5000`)
- `NODE_ENV`: `development` | `production` | `test`
- `DATABASE_URL`: Direct PostgreSQL connection string
- `SUPABASE_URL`: Supabase project URL
- `SUPABASE_SERVICE_ROLE_KEY`: Privileged key for Edge Functions / DB operations
- `CLERK_PUBLISHABLE_KEY`: Public Clerk key
- `CLERK_SECRET_KEY`: Backend Clerk API secret key
- `CLERK_WEBHOOK_SECRET`: Secret used to verify standardwebhooks from Clerk

---

## 8. Common Commands & Workflows

| Action | Command |
| :--- | :--- |
| **Start Express Server** | `npm start` |
| **Dev Mode (Watch)** | `npm run dev` |
| **Run All Tests** | `npm test` |
| **Run Edge Tests** | `npm run test:edge` |
| **Run DB Migrations** | `npm run migrate` |
| **Seed Database** | `npm run seed` |
| **Supabase CLI** | `npm run supabase -- <command>` |

---

## 9. Critical Guidelines & Architectural Invariants

1. **Database as Source of Truth for Roles:** While Clerk handles authentication, authorization and role checks MUST query or validate against the PostgreSQL `users` table.
2. **Ward Isolation for Supervisors:** Supervisors cannot verify or alter collections outside their assigned wards in `supervisor_wards`.
3. **Webhook Verification:** Clerk webhooks must always be verified using `svix` / `standardwebhooks` before mutating user records.
4. **Idempotency & Safety:** Ensure database migrations are reversible or sequential, and SQL operations use parameterized inputs to prevent SQL injection.
5. **Envelope Consistency:** Both Supabase Edge Functions and Express API must return responses matching the `{ status: "success" | "error", data?: ..., message?: ... }` contract.
