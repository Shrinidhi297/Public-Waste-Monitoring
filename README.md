> **Phases 4–8 completion** — See [summary & acceptance checklist](docs/PHASES_4_8_SUMMARY.md) and the [operator runbook](docs/RUNBOOK.md).

> **Phase 3 workflow** — See [operating rules and changes](docs/PHASE3.md), [local testing](docs/LOCAL_TESTING.md) and [migration 019 handover](docs/ADMIN_HANDOVER.md).

> **Phase 2 security** — Start with the [local checks and administrator handover](docs/PHASE2.md). Migration 018 and dedicated database roles are required for production.

> **Phase 1 integration** — See [setup, database migration and acceptance checks](docs/PHASE1.md) first. The architecture and demo descriptions below predate this branch. Use Express for all portal operations. Do not deploy the legacy Edge writers or bootstrap SQL against the integrated database.

<div align="center">

# 🌿 Public Waste Collection Monitoring System

### *A Full-Stack, Real-Time Municipal Civic Auditing, 3D Spatial Monitoring, and Operations Platform*

[![Node.js](https://img.shields.io/badge/Node.js-v20%2B%20%7C%20v22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-18%20%2B%20TypeScript-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Three.js](https://img.shields.io/badge/3D%20WebGL-Three.js%20%2B%20R3F-000000?logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Express.js](https://img.shields.io/badge/Express-5.x-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL%20%2B%20Edge%20%2B%20Realtime-3ECF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![Clerk](https://img.shields.io/badge/Auth-Clerk%20JWT%20%2B%20Svix-6C47FF?logo=clerk&logoColor=white)](https://clerk.com/)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

[1. Executive Summary & Objectives](#1-executive-summary--project-objectives) •
[2. System Architecture](#2-system-architecture--hybrid-topology) •
[3. Roles & Operational Workflows](#3-roles-permissions--operational-workflows) •
[4. Technology Stack](#4-complete-technology-stack) •
[5. Database Design](#5-database-design-migrations--schema) •
[6. Frontend & 3D Visualization](#6-frontend-architecture-3d-control-board--real-time-ux) •
[7. API & Edge Specification](#7-rest-api--supabase-edge-functions-specification) •
[8. Security & Reliability](#8-security-performance--reliability-engineering) •
[9. Setup & Deployment](#9-installation-environment--operational-scripts) •
[10. Testing & QA](#10-testing--quality-assurance) •
[11. Repository Structure](#11-repository-structure)

</div>

---

> **Note for Report Generation:** This `README.md` serves as a complete, self-contained technical specification of the **Public Waste Collection Monitoring System**, covering the problem statement, objectives, hybrid architecture, relational database schema, RBAC security model, REST API & Deno Edge endpoints, 3D WebGL frontend implementation, real-time notifications, testing coverage, and deployment workflows.

---

## 1. Executive Summary & Project Objectives

### 1.1 Problem Statement
Traditional municipal waste management suffers from four critical operational gaps:
1. **Unverified "Ghost Collections":** Collection stops are often marked complete on paper without photographic or spatial evidence that refuse was actually cleared.
2. **Lack of Citizen Feedback Loops:** Residents reporting overflowing or damaged bins have no real-time visibility into whether a complaint was acknowledged, scheduled, or resolved.
3. **Fragmented Dispatch & Verification Silos:** Splitting simple municipal workflows across disconnected portals slows resolution times and creates audit gaps.
4. **Delayed SLA Escalations:** Overdue high-priority reports remain unaddressed when deadlines are not continuously monitored and escalated.

### 1.2 Solution Overview
The **Public Waste Collection Monitoring System** unifies citizen civic reporting, fleet dispatch, timestamped photographic proof of collection, administrative audit verification, and interactive 3D spatial monitoring into a single verifiable audit chain:

$$\text{Reported} \longrightarrow \text{Assigned} \longrightarrow \text{Proof Uploaded} \longrightarrow \text{Verified}$$

A waste collection stop **cannot advance past collection without mandatory photographic proof**, and **never counts as resolved until an administrator audits and verifies the before/after evidence** into an append-only audit trail.

### 1.3 Core Project Objectives
- **Enforce Verifiable Civic Accountability:** Mandate photographic proof-of-work and immutable status transitions before resolving reports.
- **Streamline Operational Governance (2-Tier RBAC):** Consolidate reporting under the **Citizen** role and unify operational dispatch, proof capture, verification, fleet management, and ward governance under the **Admin** role.
- **Provide Real-Time Spatial Visibility:** Combine a persistent Three.js / React Three Fiber 3D municipal control board, Leaflet GPS mapping, and live Supabase Realtime telemetry (`Ward 1 Live` for Citizens, `Municipal Live` for Admins).
- **Deliver Immediate Multimodal Alerts:** Stream real-time in-app notifications paired with a zero-dependency Web Audio API **"Dong"** modal bell chime synthesizer.
- **Ensure Dual-Gateway High Availability:** Support both serverless **Supabase Edge Functions (Deno)** and a production **Express 5 REST API (Node.js)** capable of serving the built React SPA directly.

---

## 2. System Architecture & Hybrid Topology

The platform employs a **Dual-Gateway Hybrid Architecture**, allowing the React/TypeScript SPA to operate seamlessly against either the Express 5 REST server (which also serves the static production bundle from `frontend/dist`) or serverless Supabase Edge Functions, backed by Supabase PostgreSQL, Supabase Realtime WebSockets, Supabase Storage, and Clerk Authentication.

```mermaid
flowchart TD
    subgraph ClientTier["Client Tier (React 18 + Vite + TypeScript + Three.js)"]
        UI["Single Page Application (SPA)\nOverview 3D Board • Citizen Portal • Admin Portal"]
        HUD["Role-Aware SceneHUD\n(Ward 1 Live / Municipal Live)"]
        AUDIO["Web Audio Synthesizer\n(Multi-Partial 'Dong' Chime)"]
        UI --> HUD
        UI --> AUDIO
    end

    subgraph AuthTier["Identity & Webhook Sync"]
        CLERK["Clerk Auth Provider\n(JWT Bearer Sessions)"]
        WEBHOOK["Clerk Svix Webhooks\n(user.created / updated / deleted)"]
    end

    subgraph GatewayTier["Dual API Gateway Tier"]
        EXP["Express 5 REST API & Static SPA Server\n(Node.js >= 20, Port 5000)"]
        EDGE["Supabase Edge Functions\n(Deno / TypeScript Serverless)"]
    end

    subgraph SecurityLayer["Middleware & Domain Guardrails"]
        RATE["Sliding-Window Rate Limiters"]
        JWT["JWT Extraction & DB Profile Resolution"]
        WARD["Universal Admin / Citizen Boundary Guard"]
        DUPE["Spatial Duplicate Detection"]
    end

    subgraph DataTier["Data, Storage & Realtime Tier (Supabase PostgreSQL 15)"]
        PG[("PostgreSQL Database\n(12+ Tables, Triggers, Check Constraints)")]
        RT["Supabase Realtime Publications\n(waste_reports, notifications, bins, assignments)"]
        BUCKET["Supabase Storage\n('waste-photos' Public Bucket)"]
        MIG["Advisory-Locked Migration Runner\n(SHA-256 Checksum Verified)"]
    end

    UI -->|Authenticate| CLERK
    UI -->|REST / JSON + Bearer JWT| EXP
    UI -->|Serverless Invocation| EDGE
    UI <-->|WebSocket Subscriptions| RT
    UI -->|Photo Proof Uploads| BUCKET

    CLERK -->|Signed Event| WEBHOOK
    WEBHOOK -->|POST /api/v1/webhooks/clerk| EXP
    WEBHOOK -->|POST /clerk-webhook| EDGE

    EXP --> RATE --> JWT --> WARD --> PG
    EDGE --> RATE --> JWT --> WARD --> PG
    PG --> RT
    MIG --> PG
```

---

## 3. Roles, Permissions & Operational Workflows

### 3.1 Streamlined 2-Tier RBAC Model
Following architectural consolidation (database migration `015` / Supabase migration `20261125000000`), legacy `driver` and `supervisor` roles were merged into the **`admin`** role so municipal staff have unified end-to-end operational capability without fragmented dashboards.

| Role | Access Routes | Primary Responsibilities | Authorization Boundary |
| :--- | :--- | :--- | :--- |
| **Citizen** (`citizen`) | `/`, `/report`, `/sign-in`, `/sign-up` | • Submits dustbin issues (Full, Overflowing, Damaged) with GPS coordinates, Leaflet map pinning, and photo uploads.<br>• Monitors personal submissions, status history, and community `Ward 1 Live` telemetry.<br>• Submits satisfaction feedback or reopens resolved issues if cleanup was incomplete. | Strict ownership for personal mutations (`reporter_id == profile.id`); public read access for reference wards and waste categories. |
| **Admin** (`admin`) | `/`, `/report`, `/admin` *(legacy `/driver` & `/supervisor` redirect to `/admin`)* | • Full global municipal oversight across all wards (`Municipal Live` telemetry).<br>• Schedules collections, creates/starts/completes collection assignments, and uploads proof-of-work cleanup photos.<br>• Verifies, approves, or rejects proof photos with mandatory audit reasoning.<br>• Manages users, role elevations (`citizen` ↔ `admin`), account activation, wards, categories, fleet vehicles, SLA escalations, and CSV audit exports. | Global administrative clearance across all wards, endpoints, and operational queues (self-demotion protected). |

> **Identity & Super-Admin Sync:** User authentication is managed by Clerk (`useAuthRole.tsx`). Role authority is persisted in PostgreSQL (`profiles.role`) and synchronized via Clerk metadata and Svix webhooks.

### 3.2 Domain State Machines

#### A. Waste Report Lifecycle (`waste_reports.status` & `ui_state`)
```mermaid
stateDiagram-v2
    direction LR
    [*] --> submitted: Citizen Files Report ('Reported')
    submitted --> assigned: Admin Dispatches / Schedules ('Assigned')
    submitted --> verified: Admin Direct Validation
    submitted --> rejected: Admin Rejects Invalid Report
    verified --> assigned: Collection Scheduled ('Assigned')
    assigned --> in_progress: Collection En Route ('Assigned')
    in_progress --> completed: Proof Photo Uploaded ('Proof uploaded')
    completed --> resolved: Admin Verifies & Approves ('Verified')
    resolved --> submitted: Citizen Reopens Incomplete Cleanup
    resolved --> [*]
    rejected --> [*]
```

#### B. Collection Assignment Lifecycle (`collection_assignments.status`)
```mermaid
stateDiagram-v2
    direction LR
    [*] --> assigned: Admin Creates Assignment
    assigned --> in_progress: Admin Marks Route Started
    in_progress --> completed: Mandatory After-Photo Proof Uploaded
    completed --> verified: Admin Approves Collection Record
    completed --> rejected: Admin Rejects Proof (Mandatory Reason)
    rejected --> in_progress: Re-collect & Upload New Proof
    verified --> [*]
```

---

## 4. Complete Technology Stack

| Layer | Technologies & Packages | Purpose in System |
| :--- | :--- | :--- |
| **Frontend Core** | React `18.3.1`, TypeScript `5.6.3`, Vite `5.4.10`, React Router DOM `6.27.0` | Component architecture, strict type safety, fast HMR/bundling, client-side SPA routing. |
| **3D Visualization** | Three.js `0.169.0`, `@react-three/fiber` `8.17.10`, `@react-three/drei` `9.114.0` | Interactive 3D municipal ward board, animated compactor trucks, dynamic colored bins, central depot, and scroll-driven camera orbit. |
| **UI, Styling & Maps** | Tailwind CSS `3.4.14`, Lucide React `0.453.0`, Leaflet `1.9.4`, Lenis `1.3.27`, TanStack Query `5.59.16` | Dark/Light glassmorphic design system, interactive GPS map picker, smooth scrolling, and server-state caching. |
| **Backend API** | Node.js (`v20+`/`v22+`), Express `5.3.0`, Helmet `8.3.0`, CORS `2.8.6`, `dotenv` `18.0.8` | REST API routing, centralized error masking, security headers, CORS allowlisting, and serving `frontend/dist`. |
| **Edge Functions** | Supabase Edge Functions (Deno / TypeScript) | Low-latency cloud-edge endpoints sharing common auth, CORS, DB, and ward authorization helpers. |
| **Database & Realtime** | PostgreSQL 15, `pg` `8.23.1`, `@supabase/supabase-js` `2.118.0` | Relational persistence, advisory-locked migrations, Realtime Postgres Changes pub/sub, and Storage bucket (`waste-photos`). |
| **Authentication** | `@clerk/clerk-react` `5.14.0`, `@clerk/backend` `3.25.0`, `standardwebhooks` `1.0.0` | JWT verification, login/signup UI widgets, and Svix webhook signature validation. |
| **Audio Feedback** | Browser Web Audio API (`frontend/src/lib/sound.ts`) | Multi-partial harmonic modal synthesis generating a resonant `"Dong"` bell chime without external MP3/WAV files. |
| **Testing** | Native Node.js Test Runner (`node:test`, `node:assert`) | Zero-dependency unit, integration, security, database concurrency, and Edge function simulation tests. |

---

## 5. Database Design, Migrations & Schema

### 5.1 Entity-Relationship Overview

```mermaid
erDiagram
    wards ||--o{ profiles : "hosts"
    wards ||--o{ bins : "contains"
    wards ||--o{ waste_reports : "scoped_to"
    wards ||--o{ collection_vehicles : "assigned_to"
    wards ||--o{ supervisor_ward_assignments : "mapped_in"
    waste_categories ||--o{ bins : "categorizes"
    waste_categories ||--o{ waste_reports : "classifies"
    profiles ||--o{ waste_reports : "submits"
    profiles ||--o{ collection_assignments : "executes"
    profiles ||--o{ notifications : "receives"
    waste_reports ||--o{ report_status_history : "logs"
    waste_reports ||--o{ collection_assignments : "dispatched_as"
    bins ||--o{ collection_assignments : "serviced_by"
    collection_vehicles ||--o{ collection_assignments : "uses"
    collection_assignments ||--|| collection_records : "verified_by_proof"
```

### 5.2 Core Tables (`supabase/schema_and_seed.sql` & `migrations/`)
1. **`wards`** — Municipal ward boundaries, ward numbers, zones, and descriptions.
2. **`profiles`** — Authenticated users (`clerk_user_id`, `email`, `full_name`, `phone_number`, `role CHECK (role IN ('citizen', 'admin'))`, `ward_id`, `is_active`).
3. **`waste_categories`** — Active municipal waste types (`General Municipal`, `Organic & Green Waste`, `Dry Recyclables`, etc.) with hex color codes and default priorities.
4. **`bins`** — Registered curb bins with GPS coordinates, capacity (liters), fill level percentage, status (`active`, `full`, `damaged`, `maintenance`, `inactive`), and `last_cleaned_at`.
5. **`collection_vehicles`** — Fleet registry (`compactor`, `tipper_truck`, `mini_truck`, `electric_cart`), payload capacities, live locations, and status.
6. **`waste_reports`** — Citizen reports with unique `report_number`, geolocation, issue description, initial `photo_url`, lifecycle `status`, `ui_state`, `priority`, `sla_deadline`, `is_escalated`, proof photo fields, verification metadata, and `audit_trail` JSONB log.
7. **`report_status_history`** — Normalized status transition audit trail recording previous/new status, actor ID, and justification reason.
8. **`collection_assignments`** — Scheduled dispatch tasks linking a `waste_report` or `bin` to an operator and vehicle with `started_at` and `completed_at` timestamps.
9. **`collection_records`** — Proof-of-work verification records requiring `after_photo_url`, `weight_collected_kg`, `verification_status` (`pending`, `approved`, `rejected`), and justification notes.
10. **`notifications`** — Persistent notification feed (`NEW_REPORT`, `TASK_ASSIGNED`, `TASK_COMPLETED`, `system`) supporting unread tracking and real-time broadcasts.
11. **`supervisor_ward_assignments` & `supervisor_ward_assignment_history`** — Ward allocation tables preserved for schema continuity, backed by append-only immutability triggers (`prevent_ward_history_tampering()`).
12. **`schema_migrations`** — Tracks executed SQL migrations alongside SHA-256 integrity checksums.

### 5.3 Migration History (`migrations/` & `supabase/migrations/`)
| Migration | Summary |
| :--- | :--- |
| `001` – `004` | Migration tracking table, `wards`, `profiles`, and ward foreign key constraints. |
| `005` – `008` | `waste_categories`, `bins`, `collection_vehicles`, `waste_reports`, `report_status_history`, `collection_assignments`, and `collection_records`. |
| `009` – `011` | `notifications`, triggers, `supervisor_ward_assignments`, and tamper-proof `supervisor_ward_assignment_history`. |
| `012` – `014` | System gap enhancements (SLA escalation, duplicate checks, citizen feedback, reopen workflow), operations/quality tables, and enhanced notifications. |
| `015` & `20261125000000` | Removes `driver` and `supervisor` roles; migrates existing `profiles` and `auth.users` metadata to `admin`; enforces `CHECK (role IN ('citizen', 'admin'))`; updates RLS policies and `handle_new_user()` signup trigger default to `'citizen'`. |

---

## 6. Frontend Architecture, 3D Control Board & Real-Time UX

### 6.1 Application Routes (`frontend/src/App.tsx`)
- **`/` (`Landing.tsx`)**: Hero overview paired with the persistent 3D Living Green City control board, interactive 4-stage lifecycle inspector, and architectural breakdown.
- **`/report` (`CitizenReport.tsx`)**: 3-step Citizen waste reporting wizard with issue categorization, 1-click GPS geolocation + Nominatim reverse geocoding, interactive Leaflet `LocationPickerMap`, custom photo upload (Supabase Storage / base64 fallback), live citizen tracking timeline, and `"Dong"` sound confirmation.
- **`/admin` (`AdminPortal.tsx`)**: Unified command portal protected by `<RouteGuard allowedRoles={['admin']}>` combining:
  - **Reports Overview & KPIs**: City-wide filtering by ward, status, and search query; resolution metrics; quick verification and record deletion.
  - **Verification & Audit (`AdminVerification.tsx`)**: Inspection queue comparing citizen before-photos against cleanup after-photos, collection scheduling, approval/rejection with mandatory justification notes, and timeline `<AuditTrail />`.
  - **Collections & Proofs (`AdminCollections.tsx`)**: Operational task execution, route start, mandatory photo proof upload, and completion dispatch.
  - **Personnel & Fleet Tabs**: RBAC summary (`Citizen` & `Admin`) and fleet tracking.
- **`/driver` & `/supervisor`**: Automatically redirected to `/admin` via `<Navigate to="/admin" replace />` so no legacy bookmarks result in 404 errors.
- **`/sign-in` & `/sign-up` (`Auth.tsx`)**: Clerk-powered authentication pages respecting active Light/Dark theme.

### 6.2 3D Living Green City & Role-Aware `SceneHUD`
- **Interactive 3D Board (`frontend/src/scene/`):** Fixed Three.js canvas (`CityScene.tsx`) featuring 12 animated ward perimeter bins (`Bins.tsx`), 2 animated compactor trucks (`GarbageTrucks.tsx`), Central Depot (`CentralDepot.tsx`), procedural glass city buildings (`Buildings.tsx`), trees (`Trees.tsx`), floating particles, and screen-projected interactive popups (`AnchoredCard.tsx`).
- **Role-Aware Real-Time `SceneHUD.tsx`:** Displays live counts for `Reported`, `Assigned`, `Proof uploaded`, and `Verified` synced directly to `useReports()` and Supabase Realtime (`public:waste_reports`), flashing a glowing pulse animation whenever a report transitions:
  - **Citizen view:** `Ward 1 Live [Citizen]` (scoped to local Ward 1 community telemetry).
  - **Admin view:** `Municipal Live [Admin]` (scoped globally across all municipal wards).
  - *Note on Stability:* All React hooks in `SceneHUD.tsx` execute unconditionally before the landing-route visibility check, ensuring smooth client-side navigation without Rules-of-Hooks crashes.

### 6.3 Real-Time Notification Bell & "Dong" Sound Engine
- **`frontend/src/lib/sound.ts`**: Synthesizes a warm bronze bell `"Dong"` ($E_4 \approx 329.63\text{ Hz}$ fundamental with strike transient, tierce, quint, octave, decime, and resonant hum overtones) using the Web Audio API, complete with browser autoplay unlock on first user interaction and `localStorage` volume/mute persistence.
- **`frontend/src/components/NotificationBell.tsx`**: Subscribes to real-time notifications, displays a floating toast popup, triggers `playDongSound()`, and provides **Mute/Unmute (`Dong`/`Muted`)** and **Preview (`Test`)** controls right in the dropdown header.

---

## 7. REST API & Supabase Edge Functions Specification

All Express endpoints are mounted under `/api/v1` and return standardized JSON envelopes (`{ status: 'success', data }` or `{ status: 'error', message }`).

### 7.1 Core REST Endpoints (`src/routes/`)
| Module | Method & Endpoint | Access Boundary | Description |
| :--- | :--- | :--- | :--- |
| **System** | `GET /health`, `GET /ready` | Public | Lightweight process health and PostgreSQL connection readiness checks. |
| **Reference** | `GET /api/v1/wards`, `GET /api/v1/wards/:id` | Public | List all municipal wards or retrieve single ward details (`Cache-Control: public`). |
| **Reference** | `GET /api/v1/categories` | Public | List active waste categories and default severity priorities. |
| **Reports** | `POST /api/v1/reports` | Citizen / Admin | Submit waste issue with GPS coordinates, photo, and description. |
| **Reports** | `GET /api/v1/reports`, `GET /api/v1/reports/:id` | Citizen / Admin | Paginated report listing and detailed lookup. |
| **Reports** | `GET /api/v1/reports/:id/history` | Citizen / Admin | Retrieve full chronological status transition history. |
| **Reports** | `PATCH /api/v1/reports/:id/status` | Admin | Transition report status enforcing strict unidirectional state rules. |
| **Reports** | `POST /api/v1/reports/check-duplicate` | Citizen / Admin | Geospatial proximity check preventing duplicate concurrent reports. |
| **Reports** | `POST /api/v1/reports/:id/feedback`, `POST /api/v1/reports/:id/reopen` | Citizen / Admin | Submit citizen satisfaction feedback or reopen resolved complaints. |
| **Reports** | `GET /api/v1/reports/export/csv`, `GET /api/v1/reports/escalations` | Admin | Export sanitized CSV operational logs and query SLA-escalated reports. |
| **Profile Sync** | `GET /api/v1/reports/me`, `PATCH /api/v1/reports/me`, `POST /api/v1/reports/sync-profile` | Authenticated | Retrieve/update user profile and sync Clerk JWT claims cleanly. |
| **Assignments** | `POST /api/v1/assignments`, `GET /api/v1/assignments`, `GET /api/v1/assignments/:id` | Admin | Dispatch tasks, inspect assignment lists, and retrieve assignment details. |
| **Assignments** | `PATCH /api/v1/assignments/:id/start`, `PATCH /api/v1/assignments/:id/complete` | Admin | Mark route started and complete task with mandatory cleanup photo proof. |
| **Operations** | `GET /api/v1/driver/dashboard`, `GET /api/v1/driver/assignments/:assignmentId` | Admin | Operational assignments feed, stats summary, and detailed task lookup. |
| **Verification** | `GET /api/v1/verification/pending` | Admin | Pending photo-proof verification queue. |
| **Verification** | `PATCH /api/v1/verification/:recordId/approve`, `.../reject` | Admin | Certify collection clean (resolving report) or reject proof with reason. |
| **Admin** | `GET /api/v1/admin/users`, `PATCH /api/v1/admin/users/:id/role`, `.../status` | Admin | Manage user accounts, toggle active state, and update roles (`citizen`/`admin`). |
| **Admin** | `GET /api/v1/admin/workers`, `POST/PATCH /api/v1/admin/wards`, `.../categories` | Admin | View active staff roster; create/update wards and waste categories. |
| **Admin** | `GET/POST/DELETE /api/v1/admin/supervisors/:supervisorId/wards`, `GET /api/v1/admin/audit/supervisors` | Admin | Manage ward allocations atomically with tamper-proof audit records. |
| **Notifications** | `GET /api/v1/notifications`, `GET /api/v1/notifications/stream`, `PATCH .../read`, `.../read-all` | Authenticated | Fetch notifications, open SSE real-time stream, and mark notifications read. |
| **Analytics & Fleet** | `GET /api/v1/analytics/{overview,hotspots,ward-cleanliness,performance}` | Admin | Operational KPIs, geographic hotspots, cleanliness scores, and active personnel stats. |
| **Vehicles & AI** | `GET /api/v1/vehicles/locations`, `GET .../capacity`, `POST .../location`, `.../geofence-check` | Admin | Live fleet GPS updates, payload capacity tracking, and ward geofence checks. |
| **Routing & Media** | `POST /api/v1/routes/optimize`, `POST /api/v1/ai/classify-waste`, `POST /api/v1/uploads/presigned-url` | Authenticated / Admin | Route optimization, waste image classification, and direct media upload URLs. |
| **Webhooks** | `POST /api/v1/webhooks/clerk` | Svix Signature | Synchronize Clerk user creation, updates, and soft deletions into PostgreSQL. |

### 7.2 Supabase Edge Functions (`supabase/functions/`)
Edge microservices mirror backend capabilities in Deno/TypeScript:
`admin`, `assignments`, `categories`, `clerk-webhook`, `driver-assignment-details`, `driver-dashboard`, `reports`, `verification`, and `wards` (powered by `_shared/auth.ts`, `_shared/cors.ts`, `_shared/db.ts`, `_shared/wardAuth.ts`, and `_shared/assignmentFormat.ts`).

---

## 8. Security, Performance & Reliability Engineering

- **Authoritative Database RBAC:** Roles and `is_active` checks are verified directly from PostgreSQL (`profiles`) rather than trusting client-supplied headers in production.
- **SPA Hosting & Security Headers (`src/app.js`):** Express serves static assets and client-side SPA routes from `frontend/dist` for HTML requests while keeping unmatched `/api/*` and non-HTML routes returning structured `404` JSON responses. Uses `helmet` security headers configured to permit Clerk, Supabase, Google Fonts, and map tiles.
- **Sliding-Window Rate Limiting (`src/middlewares/rateLimiter.js`):** 300 req/min general API limiter, 30 req/min mutation limiter, and 120 req/min webhook limiter.
- **Log Sanitization (`sanitizeLogMessage`):** Automatically redacts `postgres://` passwords, Clerk keys (`sk_live_`, `sk_test_`, `pk_live_`, `pk_test_`), and Svix webhook secrets (`whsec_`) before logging.
- **Advisory-Locked Checksummed Migrations (`bin/migrate.js`):** Prevents concurrent migration races with PostgreSQL session advisory locks and verifies SHA-256 file checksums.
- **Automated SLA Escalation Job (`bin/sla-escalation-job.js`):** Scans unresolved overdue reports past `sla_deadline`, flags them as escalated, and notifies active admins.
- **Graceful Shutdown (`src/shutdown.js`):** Traps `SIGTERM` / `SIGINT`, drains inflight HTTP requests, and cleanly closes PostgreSQL connection pools.

---

## 9. Installation, Environment & Operational Scripts

### Prerequisites
- **Node.js** `v20.0.0+` (tested on Node 22 & 24)
- **PostgreSQL 15+** or hosted **Supabase** project
- **Clerk** account for authentication keys

### Environment Variables
1. **Root `.env`** (see `.env.example`):
   ```ini
   NODE_ENV=development
   PORT=5000
   DATABASE_URL=postgresql://postgres:PASSWORD@aws-0-region.pooler.supabase.com:5432/postgres?sslmode=require
   SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
   CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   CLERK_WEBHOOK_SECRET=whsec_...
   FRONTEND_ORIGINS=http://localhost:5173,http://localhost:3000,http://localhost:5000
   ```
2. **Frontend `frontend/.env`**:
   ```ini
   VITE_CLERK_PUBLISHABLE_KEY=pk_test_...
   VITE_API_BASE_URL=http://localhost:5000/api/v1
   ```

### Operational Commands
```bash
# Install backend and frontend dependencies
npm install
npm install --prefix frontend

# Run database migrations & seed development fixtures
npm run migrate
npm run seed

# Start full development environment (Express backend :5000 + Vite frontend :5173)
npm run dev

# Build production frontend SPA into frontend/dist
npm run frontend:build

# Start unified production server (serves API + built frontend SPA on :5000)
npm start
```

---

## 10. Testing & Quality Assurance

All automated suites run natively via Node.js (`node:test` and `node:assert`) without third-party test runner overhead:

```bash
# Run complete backend unit, integration, and security test suites (388 tests)
npm test

# Run Supabase Edge Function simulation suite (69 tests)
npm run test:edge

# Verify TypeScript compilation and Vite production bundle
npm run frontend:build
```

### Verified Test Coverage Summary
- Run `npm run test:all` after installing dependencies in both packages. The Edge suite is included.
- **Security & Auth:** JWT validation, malformed/expired token rejection, inactive profile blocking, role escalation prevention, CORS allowlisting, rate limit enforcement, and secret redaction.
- **Operational Workflows:** Report lifecycle state transitions, duplicate proximity detection, mandatory proof-photo checks, admin verification/rejection rollbacks, audit log immutability, SLA escalation dispatch, and SPA fallback serving (`src/app.js`).

---

## 11. Repository Structure

```text
Public-Waste-collection-Monitoring-System1/
├── bin/                            # Operational scripts (dev.js, migrate.js, seed.js, sla-escalation-job.js)
├── certs/                          # PostgreSQL TLS/SSL root certificates
├── database/                       # Mirror SQL migrations & development seeds
│   ├── migrations/                 # 001 through 015
│   └── seeds/                      # dev_seed.sql
├── docs/                           # Technical specifications
│   ├── API_CONTRACT.md             # Full REST request/response specifications
│   ├── ARCHITECTURE.md             # Deep architectural design & sequence diagrams
│   ├── DEPLOYMENT.md               # Render & Supabase Edge deployment guide
│   ├── MEMORY.md                   # Project invariants & RBAC architecture notes
│   └── README.md                   # Backend module specifications
├── frontend/                       # React 18 + TypeScript + Three.js + Vite SPA
│   ├── dist/                       # Production build served by Express or CDN
│   └── src/
│       ├── components/             # Navbar, NotificationBell, RouteGuard, AuditTrail, LocationPickerMap, StateChip
│       ├── hooks/                  # useAuthRole, useBoardInteraction, useReports, useTheme
│       ├── lib/                    # api.ts, constants.ts, sound.ts ('Dong' synthesizer), supabaseClient.ts, utils.ts
│       ├── pages/                  # Landing, CitizenReport, AdminPortal, AdminVerification, AdminCollections, Auth
│       ├── scene/                  # CityScene, Bins, GarbageTrucks, CentralDepot, SceneHUD, AnchoredCard, CameraController
│       └── styles/                 # Tailwind CSS variables & glassmorphism design tokens
├── migrations/                     # Primary advisory-locked SQL migrations (001 through 015)
├── src/                            # Express 5 REST API & SPA host
│   ├── config/                     # database.js (PostgreSQL pool + in-memory dev fallback)
│   ├── controllers/                # admin, ai, analytics, assignments, categories, driver, notifications, reports, routing, uploads, vehicles, verification, wards, webhooks
│   ├── middlewares/                # auth.js, rateLimiter.js
│   ├── routes/                     # Modular Express routers
│   ├── services/                   # duplicateDetection.js, notifications.js, wardAuthorization.js
│   ├── app.js                      # Express app, security middleware, API routes, SPA static server, error handler
│   ├── server.js                   # HTTP server entry point
│   └── shutdown.js                 # Graceful POSIX signal shutdown handler
├── supabase/
│   ├── functions/                  # Deno Edge Functions (admin, assignments, categories, clerk-webhook, driver-*, reports, verification, wards, _shared)
│   ├── migrations/                 # 20261125000000_remove_driver_and_supervisor_roles.sql
│   └── schema_and_seed.sql         # Private bucket setup after root migrations
├── tests/                          # 75+ automated test suites (unit, integration, edge)
├── package.json                    # Scripts & backend dependencies
└── README.md                       # Complete project report & documentation
```

---

## 📄 License

This project is licensed under the [MIT License](LICENSE) — free to use and adapt for academic, municipal, and commercial civic infrastructure initiatives.
