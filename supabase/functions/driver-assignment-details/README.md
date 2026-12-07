# Supabase Edge Function: `driver-assignment-details`

This directory contains the Supabase Edge Function implementation for the driver assignment details vertical slice:
`GET /api/v1/driver/assignments/:assignmentId` -> `GET https://<project-ref>.supabase.co/functions/v1/driver-assignment-details/<assignmentId>`

---

## 1. Overview & Architecture

- **Runtime**: Supabase Edge Runtime (Deno-compatible TypeScript).
- **Endpoint**: `driver-assignment-details`
- **Method**: Strictly `GET` (and `OPTIONS` for CORS preflight).
- **Authentication**: Cryptographic verification of Clerk JWT (`Authorization: Bearer <token>`).
- **Authorization**:
  - The Clerk token subject claim (`sub`) maps to `profiles.clerk_user_id`.
  - Authoritative verification against PostgreSQL `profiles` table: must have `role = 'driver'` and `is_active = true`.
  - Ownership enforcement: SQL queries `collection_assignments` with `WHERE a.id = $1 AND a.driver_id = $2`.
  - Never trusts client-supplied user IDs or roles.

---

## 2. Required Environment Variables & Secrets

Configure the following secrets in your Supabase project. **Do not include real secret values in source control.**

| Secret Name | Required | Description |
|---|:---:|---|
| `DATABASE_URL` | Yes | Supabase PostgreSQL direct/pooler connection string with SSL (`postgres://...`). |
| `DATABASE_SSL` | Optional | Set to `'true'` (default) to require SSL for PostgreSQL connections. |
| `FRONTEND_ORIGINS` | Yes | Comma-separated list of allowed frontend origins (e.g. `https://waste-monitoring.vercel.app`). |
| `CLERK_SECRET_KEY` | Yes | Clerk production secret key (`sk_live_...`) for token cryptographic verification. |
| `CLERK_JWT_KEY` | Optional | Clerk instance public JWT key (PEM format) for local JWT signature verification. |
| `CLERK_ISSUER` | Optional | Expected Clerk issuer URL (e.g. `https://clerk.<your-domain>.com` or `https://<instance>.clerk.accounts.dev`). |
| `CLERK_AUDIENCE` | Optional | Expected token audience if configured in Clerk JWT templates. |
| `CLERK_AUTHORIZED_PARTIES` | Optional | Comma-separated list of authorized origins / client application IDs. |
| `NODE_ENV` | Optional | Set to `'production'` in production to disable mock auth test bypasses. |

---

## 3. Setting Production Function Secrets

Use the Supabase CLI to configure secrets in your remote project:

```bash
# Link your local project to your remote Supabase project
supabase link --project-ref <your-project-ref>

# Set the required function secrets
supabase secrets set \
  DATABASE_URL="postgres://postgres:[YOUR-DB-PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres?sslmode=require" \
  FRONTEND_ORIGINS="https://waste-monitoring.vercel.app,http://localhost:5173" \
  CLERK_SECRET_KEY="sk_live_..." \
  NODE_ENV="production"
```

Or set them via the Supabase Dashboard:
**Project Settings** > **Edge Functions** > **Secrets**.

---

## 4. Function Deployment

Deploy the function to Supabase using the CLI:

```bash
# Deploy function with JWT gateway verification disabled
# (Required because Clerk handles JWT token verification programmatically inside the function)
supabase functions deploy driver-assignment-details --no-verify-jwt
```

> **Note on `--no-verify-jwt`**: Supabase Edge Functions gateway by default attempts to verify incoming tokens against Supabase Auth. Because this application authenticates users via Clerk, `--no-verify-jwt` ensures that Clerk Bearer tokens reach the function, where our code validates them cryptographically.

---

## 5. Post-Deployment Smoke Test

Once deployed, invoke the function with `curl`:

### 5.1 CORS Preflight Check
```bash
curl -i -X OPTIONS "https://<your-project-ref>.supabase.co/functions/v1/driver-assignment-details" \
  -H "Origin: https://waste-monitoring.vercel.app" \
  -H "Access-Control-Request-Method: GET" \
  -H "Access-Control-Request-Headers: Authorization,Content-Type"
```
**Expected Response:**
`HTTP/1.1 204 No Content` with `Access-Control-Allow-Origin: https://waste-monitoring.vercel.app`.

### 5.2 Unauthenticated Request Check
```bash
curl -i "https://<your-project-ref>.supabase.co/functions/v1/driver-assignment-details/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
```
**Expected Response:**
`HTTP/1.1 401 Unauthorized` with `{"status":"error","message":"Authentication required. Valid authenticated credentials are required."}`.

### 5.3 Authorized Driver Details Check
```bash
curl -i "https://<your-project-ref>.supabase.co/functions/v1/driver-assignment-details/<assignment-uuid>" \
  -H "Authorization: Bearer <clerk-session-token>" \
  -H "Origin: https://waste-monitoring.vercel.app"
```
**Expected Response:**
`HTTP/1.1 200 OK`
```json
{
  "status": "success",
  "data": {
    "id": "<assignment-uuid>",
    "assignment_code": "ASN-...",
    "status": "in_progress",
    "scheduled_date": "2026-10-20",
    "vehicle": { ... },
    "report": { ... },
    "bin": { ... },
    "ward": { ... },
    "collection_record": { ... }
  }
}
```

### 5.4 Accessing Another Driver's Assignment (Ownership Isolation)
```bash
# Invoking with a driver token that does NOT own the assignment
curl -i "https://<your-project-ref>.supabase.co/functions/v1/driver-assignment-details/<other-driver-assignment-uuid>" \
  -H "Authorization: Bearer <driver2-clerk-token>"
```
**Expected Response:**
`HTTP/1.1 404 Not Found` with `{"status":"error","message":"Collection assignment not found"}`.
