# Production Deployment & Hosting Guide

This document outlines the deployment configuration, environment variables, health verification, and smoke tests for the **Public Waste Collection Monitoring System** across:
1. **Render Web Service** (Express fallback backend)
2. **Supabase Edge Functions** (Serverless production architecture)

---

## Part 1: Render Production Deployment (Express Fallback)

### 1. Service Specification

- **Service Type**: Web Service
- **Runtime**: Node.js (`node >= 22`, tested on Node 24)
- **Repository Branch**: Deploy from your production branch (e.g., `main` or release branch)
- **Region**: Select the region closest to your Supabase PostgreSQL instance (e.g., Oregon, Frankfurt) to minimize database query latency.
- **Root Directory**: `.` (or project root if in a monorepo)
- **Build Command**:
  ```bash
  npm install
  ```
- **Start Command**:
  ```bash
  npm start
  ```
- **Health Check Path**:
  ```
  /health
  ```
  > Render pings this endpoint during zero-downtime rolling deploys. The `/health` endpoint is lightweight and verifies process responsiveness without database roundtrips.

---

### 2. Environment Variables

Configure the following environment variables in the Render Dashboard (**Environment** tab of your Web Service):

| Variable | Required | Example / Default | Description |
|---|:---:|---|---|
| `NODE_ENV` | Yes | `production` | Enables production error sanitization and optimized logging. |
| `PORT` | Yes (Auto) | Render injects `10000` | The backend binds to `process.env.PORT` (defaults to `3000` locally). |
| `HOST` | Recommended | `0.0.0.0` | IP interface to bind. `0.0.0.0` is required for Render container routing. |
| `DATABASE_URL` | Yes | `postgres://user:password@db.supabase.co:5432/postgres?sslmode=require` | Supabase PostgreSQL pooled or direct connection string with TLS/SSL enabled. |
| `DATABASE_SSL` | Optional | `true` | Explicitly enforces TLS for database connections (`true` by default in production). |
| `DATABASE_REJECT_UNAUTHORIZED` | Optional | `true` | Set to `false` only if Supabase self-signed certificates require relaxed verification. Default is `true`. |
| `DATABASE_POOL_MAX` | Optional | `20` | Maximum number of pooled database connections per container instance. |
| `DATABASE_POOL_IDLE_TIMEOUT_MS` | Optional | `10000` | Pool client idle cleanup threshold in milliseconds. |
| `DATABASE_POOL_CONN_TIMEOUT_MS` | Optional | `5000` | Connection acquisition timeout before failing. |
| `FRONTEND_ORIGINS` | Yes | `https://waste-monitoring.vercel.app,http://localhost:5173` | Comma-separated list of allowed frontend origins for CORS. |
| `CLERK_PUBLISHABLE_KEY` | Yes | `pk_live_...` | Clerk production publishable key for JWT verification. |
| `CLERK_SECRET_KEY` | Yes | `sk_live_...` | Clerk production secret key for backend API client and token validation. |
| `CLERK_WEBHOOK_SECRET` | Yes | `whsec_...` | Svix webhook secret configured in Clerk Dashboard for user sync events. |
| `SHUTDOWN_TIMEOUT_MS` | Optional | `10000` | Grace period in milliseconds for draining inflight requests and DB pool before termination. |

---

### 3. Database Migration Safety

- **Do Not Run Auto-Migrations on Startup**: The backend is configured not to run database migrations automatically on server startup to avoid connection exhaustion and concurrent migration conflicts during rolling deploys.
- **Run Migrations Deliberately**:
  Before deploying new application code that depends on database changes, check migration status and apply pending migrations via one-off commands or manual migration runner:
  ```bash
  npm run migrate:status
  npm run migrate
  ```
- **Checksum Verification**: The migration runner validates migration checksums against the `schema_migrations` table to detect file tampering or out-of-sequence changes.

---

## Part 2: Supabase Edge Functions Deployment (Target Architecture)

The system has been completely migrated to modular, Deno-compatible Supabase Edge Functions under `supabase/functions/`.

### 1. Migrated Edge Functions Directory

| Function Name | Entry Point | Route / Capability | Method(s) | Auth Boundary |
|---|---|---|---|---|
| `driver-assignment-details` | `supabase/functions/driver-assignment-details/index.ts` | Detailed view of driver's own assignment | `GET` | Driver only (strict ownership) |
| `driver-dashboard` | `supabase/functions/driver-dashboard/index.ts` | Driver collection assignments & summary stats | `GET` | Driver only |
| `assignments` | `supabase/functions/assignments/index.ts` | Assignment creation, listing, lifecycle (start/complete) | `GET`, `POST`, `PATCH` | Role-based (Admin/Supervisor/Driver) |
| `verification` | `supabase/functions/verification/index.ts` | Supervisor pending collection verification & approve/reject | `GET`, `PATCH` | Supervisor only (ward-isolated) |
| `reports` | `supabase/functions/reports/index.ts` | Waste report creation, listing, details & status update | `GET`, `POST`, `PATCH` | Public/Citizen/Supervisor/Admin |
| `wards` | `supabase/functions/wards/index.ts` | Wards reference data listing & details | `GET` | Public reference |
| `categories` | `supabase/functions/categories/index.ts` | Active waste categories reference data | `GET` | Public reference |
| `admin` | `supabase/functions/admin/index.ts` | Supervisor-to-ward assignments & atomic audit tracking | `GET`, `POST`, `DELETE` | Admin only |
| `clerk-webhook` | `supabase/functions/clerk-webhook/index.ts` | User lifecycle profile sync (`user.created`, `user.updated`, `user.deleted`) | `POST` | Svix signature verified |

---

### 2. Edge Function Secrets Configuration

Before deploying functions, set the required production secrets in your Supabase project using the Supabase CLI (`npx supabase`):

```bash
# Link local repository to your Supabase project (project ref: hcvvkufstsecrklodobo)
npx supabase link --project-ref hcvvkufstsecrklodobo

# Set production function secrets
npx supabase secrets set \
  DATABASE_URL="postgres://postgres:[YOUR-DB-PASSWORD]@db.hcvvkufstsecrklodobo.supabase.co:5432/postgres?sslmode=require" \
  FRONTEND_ORIGINS="https://waste-monitoring.vercel.app,http://localhost:5173" \
  CLERK_SECRET_KEY="sk_live_..." \
  CLERK_WEBHOOK_SECRET="whsec_..." \
  NODE_ENV="production"
```

Alternatively, secrets can be configured in the Supabase Dashboard under **Project Settings** > **Edge Functions** > **Secrets**.

---

### 3. Deploying Edge Functions

Deploy functions individually or in dependency order with `--no-verify-jwt`:

```bash
# Step 1: Deploy Reference Data Functions (Public / No side-effects)
npx supabase functions deploy wards --no-verify-jwt
npx supabase functions deploy categories --no-verify-jwt

# Step 2: Deploy Citizen & Reporting Functions
npx supabase functions deploy reports --no-verify-jwt

# Step 3: Deploy Driver Functions
npx supabase functions deploy driver-dashboard --no-verify-jwt
npx supabase functions deploy driver-assignment-details --no-verify-jwt

# Step 4: Deploy Lifecycle & Operational Functions
npx supabase functions deploy assignments --no-verify-jwt
npx supabase functions deploy verification --no-verify-jwt

# Step 5: Deploy Administration & Webhooks
npx supabase functions deploy admin --no-verify-jwt
npx supabase functions deploy clerk-webhook --no-verify-jwt
```

> **Why `--no-verify-jwt`?**
> Supabase Edge Functions gateway by default expects Supabase Auth JWTs. Since this system uses Clerk for identity authentication, `--no-verify-jwt` passes the incoming Clerk Bearer token to the Edge Function, where `_shared/auth.ts` cryptographically validates it and resolves the authoritative PostgreSQL database profile.

---

### 4. Clerk Webhook Configuration for Edge Functions

1. Navigate to **Clerk Dashboard** > **Webhooks** > **Add Endpoint**.
2. Set the **Endpoint URL** to:
   ```
   https://hcvvkufstsecrklodobo.supabase.co/functions/v1/clerk-webhook
   ```
3. Subscribe to the events:
   - `user.created`
   - `user.updated`
   - `user.deleted`
4. Copy the generated signing secret (`whsec_...`) and configure it via `npx supabase secrets set CLERK_WEBHOOK_SECRET="whsec_..."`.

---

### 5. Post-Deployment Smoke Tests

Once deployed, perform the following remote smoke tests against the live endpoints:

#### 5.1 Public Reference Data Check
```bash
curl -i "https://hcvvkufstsecrklodobo.supabase.co/functions/v1/wards"
curl -i "https://hcvvkufstsecrklodobo.supabase.co/functions/v1/categories"
```
**Expected Response:** `HTTP/1.1 200 OK` with JSON array of wards/categories.

#### 5.2 Unauthenticated Access Rejection
```bash
curl -i "https://hcvvkufstsecrklodobo.supabase.co/functions/v1/driver-dashboard"
```
**Expected Response:** `HTTP/1.1 401 Unauthorized`.

#### 5.3 CORS Preflight Verification
```bash
curl -i -X OPTIONS "https://hcvvkufstsecrklodobo.supabase.co/functions/v1/reports" \
  -H "Origin: https://waste-monitoring.vercel.app" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: Authorization,Content-Type"
```
**Expected Response:** `HTTP/1.1 204 No Content` with `Access-Control-Allow-Origin: https://waste-monitoring.vercel.app`.

---

### 6. Rollback Procedures

- **Edge Functions**: Deploy previous commit or revision using `git checkout <commit> && npx supabase functions deploy <function-name> --no-verify-jwt`.
- **Backend Fallback**: The Express backend remains fully operational. Frontend clients can switch their `VITE_API_BASE_URL` back to the Express endpoint at any time without database downtime.
