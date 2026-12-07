# API Contract & Frontend Integration Specification

This document defines the stable, authoritative API specification for the **Public Waste Collection Monitoring System**. It is designed to integrate seamlessly with both the temporary React/Vite frontend and the replacement frontend being developed.

---

## 1. Architecture & Hosting

- **API Gateway**: Supabase Edge Functions (`https://<project-ref>.supabase.co/functions/v1/`)
- **Fallback Backend**: Node.js Express 5 API (`https://<express-host>/api/v1/`)
- **Authentication**: Clerk JWT Bearer tokens
- **Database**: Supabase PostgreSQL (source of truth for roles and authorization)

---

## 2. Environment Configuration

Frontend applications must define the following environment variables:

| Variable | Description | Example |
| :--- | :--- | :--- |
| `VITE_CLERK_PUBLISHABLE_KEY` | Clerk Publishable Key for authentication | `pk_test_...` |
| `VITE_API_BASE_URL` | Base URL for Edge Functions | `https://hcvvkufstsecrklodobo.supabase.co/functions/v1` |
| `VITE_FALLBACK_API_BASE_URL` | Optional fallback to Express backend | `http://localhost:5000/api/v1` |

---

## 3. Standard Request & Response Envelope

### Headers
Every authenticated request must include:
```http
Authorization: Bearer <clerk_session_jwt>
Content-Type: application/json
```

### Success Response Envelope (HTTP 200, 201)
```json
{
  "status": "success",
  "data": { ... }
}
```

### Error Response Envelope (HTTP 400, 401, 403, 404, 409, 422, 500)
```json
{
  "status": "error",
  "message": "Human-readable safe error message"
}
```

---

## 4. Endpoints Reference

### A. Reference Data (Public / Authenticated)
#### 1. List Wards
- **Endpoint**: `GET /wards`
- **Auth**: None required (public reference)
- **Response**: Array of ward objects sorted by `ward_number ASC`.
```json
{
  "status": "success",
  "data": [
    {
      "id": "22222222-2222-2222-2222-222222222222",
      "ward_number": 1,
      "name": "Central Zone Ward 1",
      "zone_name": "Central",
      "description": "Commercial district",
      "supervisor_id": null
    }
  ]
}
```

#### 2. Get Ward Details
- **Endpoint**: `GET /wards/:id`
- **Auth**: None required

#### 3. List Waste Categories
- **Endpoint**: `GET /categories`
- **Auth**: None required
- **Response**: Active categories with colors:
```json
{
  "status": "success",
  "data": [
    {
      "id": "44444444-4444-4444-4444-444444444444",
      "code": "ORGANIC",
      "name": "Organic Waste",
      "description": "Compostable organic refuse",
      "color_code": "#10B981",
      "is_active": true
    }
  ]
}
```

---

### B. Waste Reports (Citizen / Supervisor / Admin)
#### 1. Create Report
- **Endpoint**: `POST /reports`
- **Auth**: Authenticated citizen (or optional reporter in dev)
- **Payload**:
```json
{
  "ward_id": "22222222-2222-2222-2222-222222222222",
  "category_id": "44444444-4444-4444-4444-444444444444",
  "bin_id": "optional-uuid",
  "latitude": 12.971598,
  "longitude": 77.594566,
  "address_description": "Corner of 5th Main & 2nd Cross",
  "description": "Overflowing public dustbin near the park entrance",
  "photo_url": "https://storage.example.com/waste-reports/photo.jpg",
  "priority": "medium"
}
```
- **Response (201)**: Created report with unique `report_number` (e.g. `REP-20261020-A1B2`) and status `submitted`.

#### 2. List Reports
- **Endpoint**: `GET /reports?status=submitted&ward_id=...&page=1&limit=20`
- **Auth**: Role-scoped (supervisors restricted to assigned wards; citizens to their reports).

#### 3. Get Report Details
- **Endpoint**: `GET /reports/:id`

#### 4. Transition Report Status
- **Endpoint**: `PATCH /reports/:id/status`
- **Auth**: Active supervisor assigned to ward, or admin
- **Payload**:
```json
{
  "status": "verified",
  "reason": "Inspected on-site; scheduled for assignment"
}
```

---

### C. Driver APIs
#### 1. Driver Dashboard Summary
- **Endpoint**: `GET /driver-dashboard?status=assigned&page=1&limit=10`
- **Auth**: Active `driver` role only
- **Response**:
```json
{
  "status": "success",
  "data": {
    "summary": {
      "total_assigned": 5,
      "in_progress": 1,
      "completed_today": 3
    },
    "assignments": [
      {
        "id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        "status": "assigned",
        "scheduled_date": "2026-10-20",
        "vehicle_registration": "KA-01-EA-1234",
        "ward_name": "Ward 10",
        "report_id": "...",
        "bin_id": null
      }
    ],
    "pagination": { "page": 1, "limit": 10, "total": 5 }
  }
}
```

#### 2. Driver Assignment Details
- **Endpoint**: `GET /driver-assignment-details?assignmentId=:id` or `GET /driver-assignment-details/:id`
- **Auth**: Active assigned driver only (strict driver isolation)

#### 3. Start Collection
- **Endpoint**: `PATCH /assignments/:id/start`
- **Auth**: Assigned driver only
- **Transitions**: `assigned` -> `in_progress`

#### 4. Complete Collection
- **Endpoint**: `PATCH /assignments/:id/complete`
- **Auth**: Assigned driver only
- **Payload**:
```json
{
  "after_photo_url": "https://storage.example.com/collections/after-cleanup.jpg",
  "notes": "Cleared 240L bin, area swept clean"
}
```
- **Transitions**: `in_progress` -> `completed` (creates pending collection record for supervisor verification).

---

### D. Supervisor Verification APIs
#### 1. List Pending Records
- **Endpoint**: `GET /verification/pending?page=1&limit=20`
- **Auth**: Active `supervisor` role only (scoped strictly to assigned wards)

#### 2. Approve Collection
- **Endpoint**: `PATCH /verification/:recordId/approve`
- **Auth**: Active supervisor assigned to the record's ward
- **Payload**: `{ "notes": "Verified clean" }`
- **Transitions**: Collection record `approved`, associated report `resolved`.

#### 3. Reject Collection
- **Endpoint**: `PATCH /verification/:recordId/reject`
- **Auth**: Active supervisor assigned to the record's ward
- **Payload**:
```json
{
  "rejection_reason": "Incomplete cleanup; debris still visible on curb."
}
```
- **Transitions**: Collection record `rejected`, assignment returned to driver for remediation.

---

### E. Administration APIs
#### 1. List Supervisor Ward Assignments
- **Endpoint**: `GET /admin/supervisors/:supervisorId/wards`
- **Auth**: Active `admin` role only

#### 2. Assign Ward to Supervisor
- **Endpoint**: `POST /admin/supervisors/:supervisorId/wards`
- **Auth**: Active `admin` role only
- **Payload**: `{ "ward_id": "...", "reason": "Zone rebalancing" }`
- **Transitions**: Inserts into `supervisor_ward_assignments` and append-only `supervisor_ward_assignment_history`.

#### 3. Remove Ward from Supervisor
- **Endpoint**: `DELETE /admin/supervisors/:supervisorId/wards/:wardId`
- **Auth**: Active `admin` role only

#### 4. List System Users
- **Endpoint**: `GET /admin/users`
- **Auth**: Active `admin` role only
- **Query**: `role`, `is_active`, `search`, `page`, `limit`

#### 5. Update User Role
- **Endpoint**: `PATCH /admin/users/:id/role`
- **Auth**: Active `admin` role only
- **Payload**: `{ "role": "driver" }` (Allowed: `citizen`, `driver`, `supervisor`, `admin`)

#### 6. Update User Status
- **Endpoint**: `PATCH /admin/users/:id/status`
- **Auth**: Active `admin` role only
- **Payload**: `{ "is_active": false }`

#### 7. Create & Update Wards
- **Endpoint**: `POST /admin/wards`
- **Auth**: Active `admin` role only
- **Payload**: `{ "ward_number": 105, "name": "Koramangala", "zone_name": "South", "boundary_geojson": { ... } }`
- **Endpoint**: `PATCH /admin/wards/:id`

#### 8. Create & Update Categories
- **Endpoint**: `POST /admin/categories`
- **Auth**: Active `admin` role only
- **Payload**: `{ "code": "E_WASTE", "name": "Electronic Waste", "name_kn": "ವಿದ್ಯುನ್ಮಾನ ತ್ಯಾಜ್ಯ", "name_hi": "ई-कचरा" }`
- **Endpoint**: `PATCH /admin/categories/:id`

#### 9. Supervisor Assignment Audit History
- **Endpoint**: `GET /admin/audit/supervisors`
- **Auth**: Active `admin` role only
- **Query**: `supervisor_id`, `ward_id`, `page`, `limit`

---

### F. Notifications APIs
#### 1. List Notifications
- **Endpoint**: `GET /notifications`
- **Auth**: Authenticated user
- **Query**: `unread_only=true`, `page=1`, `limit=20`
- **Response**: `{ notifications: [...], unread_count: 3, pagination: { ... } }`

#### 2. Mark Single Notification as Read
- **Endpoint**: `PATCH /notifications/:id/read`
- **Auth**: Authenticated user (must be recipient)

#### 3. Mark All Notifications as Read
- **Endpoint**: `PATCH /notifications/read-all`
- **Auth**: Authenticated user

---

### G. Report History & User Profile Updates
#### 1. Report Status History Audit
- **Endpoint**: `GET /reports/:id/history`
- **Auth**: Authenticated user
- **Response**: Array of chronological transitions with actor names and notes.

#### 2. Update Profile & Language
- **Endpoint**: `PATCH /reports/me`
- **Auth**: Authenticated user
- **Payload**: `{ "full_name": "...", "phone_number": "...", "preferred_language": "kn" }` (Allowed: `en`, `kn`, `hi`, `ta`, `te`)

---

### H. Dashboard Analytics & Hotspots
#### 1. Overview Analytics
- **Endpoint**: `GET /analytics/overview`
- **Auth**: `supervisor` (scoped to assigned wards) or `admin` (system-wide)
- **Response**: Summary of report statuses, resolution rate %, collection weights, ward breakdown, and active staff counts.

#### 2. Spatial Hotspot Predictions
- **Endpoint**: `GET /analytics/hotspots?days=30`
- **Auth**: Public or Authenticated
- **Response**: Geographic clusters with report counts and severity (`low`, `moderate`, `high`, `critical`).

---

### I. CSV Exports
#### 1. Export Reports to CSV
- **Endpoint**: `GET /reports/export/csv`
- **Auth**: `supervisor` or `admin`
- **Query**: `ward_id`, `status`, `date_from`, `date_to`
- **Security**: Sanitized against spreadsheet formula injection (`=`, `+`, `-`, `@`).

---

### J. Vehicle Live GPS Telemetry
#### 1. Ingest Vehicle Coordinates
- **Endpoint**: `POST /vehicles/:id/location`
- **Auth**: `driver` or `admin`
- **Payload**: `{ "latitude": 12.9716, "longitude": 77.5946, "speed_kmh": 32.5, "heading": 180 }`

#### 2. Query Active Vehicle Locations
- **Endpoint**: `GET /vehicles/locations`
- **Auth**: Authenticated staff

---

### K. Route Optimization & AI Vision
#### 1. Optimize Collection Route
- **Endpoint**: `POST /routes/optimize`
- **Payload**: `{ "start_location": { "latitude": 12.97, "longitude": 77.59 }, "waypoints": [ ... ] }`
- **Algorithm**: Nearest-Neighbor TSP with Haversine distance matrix.

#### 2. AI Waste Image Classification
- **Endpoint**: `POST /ai/classify-waste`
- **Payload**: `{ "photo_url": "https://..." }`
- **Response**: Dominant waste category, confidence score, suggested priority, and overflow detection.

---


## 5. Drop-in TypeScript API Client

Frontend projects can copy this standard client (`src/api/client.ts`):

```typescript
import { useAuth } from '@clerk/clerk-react';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';

export class ApiError extends Error {
  statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
  }
}

export async function createApiClient(getToken: () => Promise<string | null>) {
  async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const token = await getToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const url = `${API_BASE_URL.replace(/\/+$/, '')}/${endpoint.replace(/^\/+/, '')}`;
    const response = await fetch(url, { ...options, headers });

    if (!response.ok) {
      let errorMessage = `Request failed with status ${response.status}`;
      try {
        const errorBody = await response.json();
        errorMessage = errorBody.message || errorMessage;
      } catch {
        // fallback
      }
      throw new ApiError(errorMessage, response.status);
    }

    if (response.status === 204) {
      return {} as T;
    }

    return response.json();
  }

  return {
    get: <T>(endpoint: string) => request<T>(endpoint, { method: 'GET' }),
    post: <T>(endpoint: string, body?: any) =>
      request<T>(endpoint, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
    patch: <T>(endpoint: string, body?: any) =>
      request<T>(endpoint, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined }),
    delete: <T>(endpoint: string, body?: any) =>
      request<T>(endpoint, { method: 'DELETE', body: body ? JSON.stringify(body) : undefined }),
  };
}
```
