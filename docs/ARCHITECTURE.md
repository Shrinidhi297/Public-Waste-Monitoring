# System Architecture & Technical Design Document

**Project:** Public Waste Collection Monitoring System
**Document Version:** 1.0.0
**Target Environments:** Supabase Edge Functions (Serverless Production) & Node.js/Express 5 (Development & Fallback)

---

## 1. Executive Architectural Summary

The **Public Waste Collection Monitoring System** is a multi-tier, event-driven, role-segregated civic operations platform designed to coordinate municipal waste management. It manages the complete lifecycle of waste collection:
1. **Public/Citizen Reporting:** Citizens report waste accumulation, illegal dumping, or overflowing bins with geotags and images.
2. **Operational Dispatching:** Tasks and routes are assigned to municipal collection drivers.
3. **Execution & Evidence Recording:** Drivers update transit and collection progress, capturing photographic proof upon completion.
4. **Supervisor Verification:** Ward-bound supervisors review, approve, or reject completed collections.
5. **Administrative Oversight:** Administrators oversee ward assignments, worker allocations, fleet records, and operational auditing.

---

## 2. High-Level Architecture Topology

The platform implements a **Dual-Gateway Hybrid Topology**: a serverless Edge Function gateway for scalable production execution, accompanied by an Express 5 REST API for local development and failover resilience.

```mermaid
flowchart TD
    subgraph Clients["Client Layer"]
        CA[Web Client / React Vite]
        MA[Mobile Applications]
    end

    subgraph Identity["Identity & Authentication Layer"]
        CK[Clerk Auth Platform]
        WH[Clerk Webhooks / Svix]
    end

    subgraph Gateway["API Gateway Layer"]
        EF["Supabase Edge Functions\n(Deno / TypeScript)\nhttps://<ref>.supabase.co/functions/v1/"]
        EX["Express 5 Fallback Backend\n(Node.js >= 22 / Render)\nhttps://<host>/api/v1/"]
    end

    subgraph CoreLogic["Domain & Business Logic Services"]
        AUTH_MW["JWT & RBAC Middleware"]
        WARD_VAL["Ward Spatial Access Guard"]
        STATE_M["Status Transition State Machine"]
        ASSIGN_ENG["Assignment & Dispatch Engine"]
    end

    subgraph DataLayer["Database & Persistence (Supabase PostgreSQL)"]
        PG[(PostgreSQL Database)]
        MIG["Versioned SQL Migrations"]
        AUDIT["Audit & History Triggers"]
    end

    CA -->|1. Authenticate| CK
    MA -->|1. Authenticate| CK
    CA -->|2. Bearer JWT Requests| EF
    MA -->|2. Bearer JWT Requests| EF
    CA -.->|Fallback Requests| EX
    MA -.->|Fallback Requests| EX

    CK -->|Webhook Events: user.created, user.updated| WH
    WH -->|Signed Event POST| EF
    WH -.->|Signed Event POST| EX

    EF --> AUTH_MW
    EX --> AUTH_MW
    AUTH_MW --> WARD_VAL
    WARD_VAL --> STATE_M
    STATE_M --> ASSIGN_ENG

    ASSIGN_ENG --> PG
    AUDIT --> PG
    MIG --> PG
```

---

## 3. Subsystem Breakdown & Component Responsibilities

### 3.1. Client Applications
- **Authentication:** Authenticates with Clerk SDK; stores session JWTs and attaches `Authorization: Bearer <token>` to all API requests.
- **Failover Logic:** Primary requests target Supabase Edge Functions (`VITE_API_BASE_URL`). If the Edge Gateway is unavailable, client requests can gracefully fall back to the Express API (`VITE_FALLBACK_API_BASE_URL`).

### 3.2. Serverless Edge Functions Gateway (`backend/supabase/functions/`)
All functions run on the Deno runtime with isolated boundaries and shared security utilities (`_shared/`):
- `_shared/auth.ts`: Clerk JWT decryption, claims extraction, and database profile resolution.
- `_shared/wardAuth.ts`: Boundary validation ensuring supervisors cannot act outside assigned wards.
- `_shared/cors.ts`: Strict CORS headers and preflight handling.
- `_shared/db.ts`: Connection pooling and transactional wrapper functions.
- `reports/`: Citizen submissions, location tagging, status updates, and reporter queries.
- `driver-dashboard/`: Driver-specific assignment feed and aggregate performance metrics.
- `driver-assignment-details/`: Secure, ownership-enforced assignment breakdown for drivers.
- `assignments/`: Lifecycle transitions (`assigned` -> `in_progress` -> `completed`).
- `verification/`: Supervisor approval/rejection pipeline for completed collections.
- `admin/`: Supervisor-to-ward assignments, unassignments, and audit inspections.
- `wards/` & `categories/`: Public reference data APIs.
- `clerk-webhook/`: Svix-verified webhook handler for automatic user profile synchronization.

### 3.3. Express 5 Backend (`src/`)
- Serves as the self-contained development and failover application server.
- Built on Express 5, Helmet, CORS, and connection-pooled `pg` client.
- Implements graceful shutdown (`shutdown.js`) with active request draining and database connection pool termination.

### 3.4. Database Layer (PostgreSQL)
- Serves as the single source of truth for identities, operational records, and business state.
- Relies on 11 deterministic, checksum-validated SQL migrations.
- Database triggers automatically populate immutable history and audit tables (`waste_report_history`, `supervisor_ward_assignment_history`).

---

## 4. Security & Role-Based Access Control (RBAC)

### 4.1. Identity vs. Authorization Separation
- **Identity Provider (Clerk):** Issues signed JWTs proving user identity and email.
- **Authorization Authority (PostgreSQL `profiles` / `users`):** The application database determines user roles and active status. Even if a JWT is valid, unauthorized or deactivated users are rejected with `403 Forbidden`.

```mermaid
sequenceDiagram
    autonumber
    actor User as Client (Citizen / Worker)
    participant Clerk as Clerk Auth
    participant API as Edge Function / Express
    participant DB as PostgreSQL

    User->>Clerk: Login with credentials / OAuth
    Clerk-->>User: Issue Session JWT
    User->>API: HTTP Request + Bearer JWT
    API->>API: Verify Clerk JWT Signature & Expiry
    API->>DB: Query user profile & role by clerk_user_id
    alt User Inactive or Not Found
        API-->>User: 403 Forbidden / 401 Unauthorized
    else Authorized
        API->>API: Validate Role & Ward Boundary
        API->>DB: Execute Parameterized Query / Transaction
        DB-->>API: Return Result
        API-->>User: 200/201 Standard JSON Envelope
    end
```

### 4.2. Role Hierarchy & Access Matrix

| Role | Allowed Scopes & Actions | Isolation Boundary |
| :--- | :--- | :--- |
| **Public / Anonymous** | Read active wards (`/wards`) and categories (`/categories`). | Read-only |
| **Citizen** (`citizen`) | Submit waste reports; view own reported issues (`reporter_id == auth.user_id`). | Strict record ownership |
| **Driver** (`driver`) | View assigned tasks; inspect assignment details; transition assignment state; upload completion proof. | Strict assignment ownership |
| **Supervisor** (`supervisor`) | View pending collections; approve or reject completed collections with notes; view assigned ward reports. | **Ward Boundary**: Enforced via `supervisor_ward_assignments` |
| **Admin** (`admin`) | Assign/unassign supervisors to wards; manage fleet and categories; access audit history and user lists. | Global municipal authority |

---

## 5. Domain Lifecycle & State Machines

### 5.1. Waste Report State Machine
Citizen-submitted reports move through a strict, unidirectional status flow:

```mermaid
stateDiagram-v2
    [*] --> submitted: Citizen Creates Report
    submitted --> verified: Supervisor Verifies Report
    submitted --> rejected: Supervisor Rejects Invalid Report
    verified --> assigned: Admin/Supervisor Assigns to Driver
    assigned --> in_progress: Driver Begins Collection
    in_progress --> resolved: Collection Verified & Approved
    resolved --> [*]
    rejected --> [*]
```

### 5.2. Collection Assignment State Machine
Collection tasks dispatched to drivers transition through distinct checkpoints:

```mermaid
stateDiagram-v2
    [*] --> assigned: Task Created
    assigned --> in_progress: Driver Starts Route
    in_progress --> completed: Driver Collects & Submits Evidence
    completed --> verified: Supervisor Approves
    completed --> rejected: Supervisor Rejects (Requires Redo)
    rejected --> in_progress: Driver Retries / Re-collects
    verified --> [*]
```

---

## 6. Entity-Relationship Model (Database Architecture)

```mermaid
erDiagram
    PROFILES ||--o{ WASTE_REPORTS : "submits"
    PROFILES ||--o{ COLLECTION_ASSIGNMENTS : "assigned to (driver)"
    PROFILES ||--o{ SUPERVISOR_WARD_ASSIGNMENTS : "manages (supervisor)"
    
    WARDS ||--o{ WASTE_REPORTS : "contains"
    WARDS ||--o{ BINS : "located in"
    WARDS ||--o{ SUPERVISOR_WARD_ASSIGNMENTS : "assigned to"
    
    CATEGORIES ||--o{ WASTE_REPORTS : "categorizes"
    
    WASTE_REPORTS ||--o{ WASTE_REPORT_HISTORY : "tracks changes"
    WASTE_REPORTS ||--o{ COLLECTION_ASSIGNMENTS : "triggers"
    
    COLLECTION_ASSIGNMENTS ||--o{ COLLECTION_RECORDS : "records completion"
    COLLECTION_RECORDS ||--o{ VERIFICATIONS : "reviewed by"
    
    SUPERVISOR_WARD_ASSIGNMENTS ||--o{ SUPERVISOR_WARD_ASSIGNMENT_HISTORY : "audits changes"

    PROFILES {
        uuid id PK
        string clerk_user_id UK
        string email
        string role
        boolean is_active
        timestamp created_at
    }

    WARDS {
        uuid id PK
        int ward_number UK
        string name
        string zone_name
        uuid supervisor_id FK
    }

    CATEGORIES {
        uuid id PK
        string name UK
        string description
        string default_priority
        boolean is_active
    }

    WASTE_REPORTS {
        uuid id PK
        string report_number UK
        uuid reporter_id FK
        uuid ward_id FK
        uuid category_id FK
        string status
        string priority
        string description
        string image_url
        point coordinates
    }

    COLLECTION_ASSIGNMENTS {
        uuid id PK
        uuid report_id FK
        uuid driver_id FK
        uuid ward_id FK
        string status
        timestamp assigned_at
        timestamp completed_at
    }

    COLLECTION_RECORDS {
        uuid id PK
        uuid assignment_id FK
        uuid driver_id FK
        string completion_notes
        string proof_image_url
        numeric collected_weight_kg
        timestamp collected_at
    }

    VERIFICATIONS {
        uuid id PK
        uuid collection_record_id FK
        uuid supervisor_id FK
        string status
        string notes
        timestamp verified_at
    }

    SUPERVISOR_WARD_ASSIGNMENTS {
        uuid id PK
        uuid supervisor_id FK
        uuid ward_id FK
        timestamp assigned_at
    }
```

---

## 7. Fault Tolerance, Resiliency & Operations

### 7.1. Database Migration Safety
- **No Automatic Startup Migrations:** Prevents connection saturation and deadlock during rolling updates.
- **Checksum Integrity:** `schema_migrations` tracks MD5 hashes of applied scripts to prevent out-of-order execution or silent tampering.
- **Atomic Transactions:** DDL and DML operations execute in transactions where supported, ensuring zero partial-migration state.

### 7.2. Graceful Shutdown & Connection Pooling
- Express implements POSIX signal listeners (`SIGTERM`, `SIGINT`).
- Enforces an active draining window (`SHUTDOWN_TIMEOUT_MS = 10000`) allowing inflight HTTP requests to complete before closing the database pool.
- Supabase Edge Functions execute ephemerally with localized connection pooling and cleanup.

### 7.3. Uniform API Envelope Specification
Both the Edge Functions and Express API adhere to a unified response structure:

```json
// Success Response (HTTP 200, 201)
{
  "status": "success",
  "data": { ... }
}

// Error Response (HTTP 4xx, 5xx)
{
  "status": "error",
  "message": "Sanitized error message safe for client consumption"
}
```

---

## 8. Development, Testing & Verification Strategy

- **Native Test Runner:** Utilizes Node.js built-in test runner (`node:test`, `node:assert`), eliminating heavy external testing frameworks.
- **Test Categories:**
  - `npm test`: Executes the complete test suite.
  - `npm run test:edge`: Executes Edge Function integration tests simulating Supabase runtime headers and request bodies.
- **Local Development Watch:** `npm run dev` boots Express using Node's native `--watch` flag for zero-dependency live reload.
