# Public Waste Collection Monitoring System — Frontend API Contracts

**Document Version:** 2.0.0  
**Target Environment:** Express 5 REST API & Supabase PostgreSQL  
**Frontend Stack:** React 19, TypeScript, Vite, Tailwind CSS, Clerk Authentication  
**Base URL:** `/api/v1`  
**API Specification Standard:** JSON envelope with `{ status: "success", data: ... }` on 200/201 and `{ status: "error", message: "..." }` on 4xx/5xx errors.

---

## 1. Authentication & Common Headers

All authenticated endpoints require an `Authorization` Bearer token issued by Clerk:
```http
Authorization: Bearer <clerk_session_jwt>
Content-Type: application/json
```

In development/test environments only, `x-test-role: <citizen|driver|supervisor|admin>` can be supplied if configured.

### Standard Response Envelope
```typescript
export interface ApiResponse<T> {
  status: 'success';
  data: T;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ApiError {
  status: 'error';
  message: string;
  timestamp?: string;
}
```

---

## 2. Core Profile & Authentication Contracts

### 2.1 Get Current User Profile
- **Method:** `GET`
- **Endpoint:** `/api/v1/reports/me`
- **Auth:** Required (Any authenticated role)
- **Permissions:** Self-read (`profiles.id = actor.id`)
- **Status:** **Implemented & Tested**

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "id": "a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d",
    "clerk_id": "user_2test123456",
    "email": "citizen@example.com",
    "full_name": "Ramesh Kumar",
    "phone": "+919876543210",
    "role": "citizen",
    "assigned_ward_id": null,
    "preferred_language": "kn",
    "is_active": true,
    "created_at": "2026-10-20T10:00:00Z",
    "updated_at": "2026-10-22T08:30:00Z"
  }
}
```

### 2.2 Update Profile & Language Preferences
- **Method:** `PATCH`
- **Endpoint:** `/api/v1/reports/me`
- **Auth:** Required (Any authenticated role)
- **Permissions:** Self-update
- **Status:** **Implemented & Tested**

**Request Payload:**
```typescript
export interface UpdateProfileRequest {
  full_name?: string;
  phone?: string;
  preferred_language?: 'en' | 'kn' | 'hi' | 'ta' | 'te';
}
```
```json
{
  "full_name": "Ramesh K.",
  "preferred_language": "kn"
}
```

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "id": "a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d",
    "full_name": "Ramesh K.",
    "phone": "+919876543210",
    "preferred_language": "kn",
    "updated_at": "2026-10-22T19:00:00Z"
  }
}
```

---

## 3. Waste Reports & Lifecycle Contracts

### 3.1 Pre-check Duplicate Complaints
- **Method:** `POST`
- **Endpoint:** `/api/v1/reports/check-duplicate`
- **Auth:** Required (Any authenticated role)
- **Status:** **Implemented & Tested**

**Request Payload:**
```typescript
export interface CheckDuplicateRequest {
  latitude: number;
  longitude: number;
  category_id?: string;
  radius_meters?: number; // default 50
}
```

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "has_duplicates": true,
    "duplicates": [
      {
        "id": "rep-uuid-1",
        "report_number": "REP-20261022-A1B2C3",
        "category_id": "cat-uuid-1",
        "ward_id": "ward-uuid-1",
        "status": "in_progress",
        "priority": "high",
        "distance_meters": 18,
        "created_at": "2026-10-22T14:30:00Z"
      }
    ]
  }
}
```

### 3.2 Create Waste Report
- **Method:** `POST`
- **Endpoint:** `/api/v1/reports`
- **Auth:** Required (Any authenticated role)
- **Headers:** `Idempotency-Key` (Optional UUID/string to prevent double submission)
- **Status:** **Implemented & Tested**

**Request Payload:**
```typescript
export interface CreateReportRequest {
  ward_id: string;
  category_id: string;
  latitude: number;
  longitude: number;
  address_description?: string;
  photo_url?: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  estimated_weight_kg?: number;
}
```

**Response Body (201 Created):**
```json
{
  "status": "success",
  "data": {
    "id": "673f1d82-89b4-4b5c-a2f0-123456789abc",
    "report_number": "REP-20261022-7F3A9C12",
    "citizen_id": "user-uuid",
    "ward_id": "ward-uuid",
    "category_id": "cat-uuid",
    "latitude": "12.9715987",
    "longitude": "77.5945627",
    "address_description": "Near 5th Cross Bus Stop",
    "photo_url": "https://supabase.local/storage/v1/object/public/waste-media/reports/user-uuid/photo.jpg",
    "status": "submitted",
    "priority": "medium",
    "sla_deadline": "2026-10-24T10:00:00Z",
    "is_escalated": false,
    "reopened_count": 0,
    "created_at": "2026-10-22T10:00:00Z"
  }
}
```

### 3.3 List Waste Reports
- **Method:** `GET`
- **Endpoint:** `/api/v1/reports`
- **Auth:** Required
- **Permissions:** Citizens view own reports; Supervisors view assigned wards; Admins view all.
- **Query Parameters:**
  - `page`: default 1
  - `limit`: default 20 (max 100)
  - `status`: filter by status (`submitted`, `verified`, `assigned`, `in_progress`, `resolved`, `rejected`)
  - `ward_id`: filter by ward UUID
  - `category_id`: filter by category UUID
  - `priority`: filter by priority (`low`, `medium`, `high`, `urgent`)
  - `sort`: `created_at` or `priority`
  - `order`: `asc` or `desc`
- **Status:** **Implemented & Tested**

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": [
    {
      "id": "673f1d82-89b4-4b5c-a2f0-123456789abc",
      "report_number": "REP-20261022-7F3A9C12",
      "status": "submitted",
      "priority": "medium",
      "latitude": 12.9716,
      "longitude": 77.5946,
      "ward_name": "Indiranagar",
      "ward_number": 101,
      "category_name": "Mixed Municipal Waste",
      "photo_url": "https://...",
      "created_at": "2026-10-22T10:00:00Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

### 3.4 Export Reports to CSV
- **Method:** `GET`
- **Endpoint:** `/api/v1/reports/export/csv`
- **Auth:** Required (Admin or Supervisor)
- **Permissions:** Admin exports all; Supervisor exports assigned wards.
- **Response Headers:**
  - `Content-Type: text/csv; charset=utf-8`
  - `Content-Disposition: attachment; filename="waste-reports-export-*.csv"`
- **Security:** Cells sanitized against spreadsheet formula injection (`=`, `+`, `-`, `@`).
- **Status:** **Implemented & Tested**

### 3.5 Submit Citizen Satisfaction Feedback
- **Method:** `POST`
- **Endpoint:** `/api/v1/reports/:id/feedback`
- **Auth:** Required (Report author citizen only)
- **Permissions:** Allowed only after report status is `resolved`.
- **Status:** **Implemented & Tested**

**Request Payload:**
```typescript
export interface ReportFeedbackRequest {
  rating: number; // 1 to 5 integer
  comments?: string;
}
```

**Response Body (201 Created):**
```json
{
  "status": "success",
  "data": {
    "id": "fb-uuid-1",
    "report_id": "rep-uuid-1",
    "citizen_id": "user-uuid",
    "rating": 5,
    "comments": "Cleared very quickly, thank you!",
    "created_at": "2026-10-22T18:00:00Z"
  }
}
```

### 3.6 Reopen Resolved Complaint
- **Method:** `POST`
- **Endpoint:** `/api/v1/reports/:id/reopen`
- **Auth:** Required (Report author citizen only)
- **Rules:** Allowed only within 7 days of resolution. Transitions status back to `verified`.
- **Status:** **Implemented & Tested**

**Request Payload:**
```typescript
export interface ReopenReportRequest {
  reason: string; // Non-empty string explaining why waste is still present
}
```

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "id": "rep-uuid-1",
    "status": "verified",
    "reopened_count": 1,
    "updated_at": "2026-10-22T18:15:00Z"
  }
}
```

---

## 4. Driver & Collection Evidence Contracts

### 4.1 Driver Dashboard Tasks
- **Method:** `GET`
- **Endpoint:** `/api/v1/driver/tasks`
- **Auth:** Required (`driver` role)
- **Status:** **Implemented & Tested**

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": [
    {
      "id": "ca-uuid-1",
      "assignment_code": "ASN-20261022-001",
      "status": "assigned",
      "scheduled_date": "2026-10-22",
      "report_id": "rep-uuid-1",
      "report_number": "REP-20261022-A1B2",
      "latitude": 12.9716,
      "longitude": 77.5946,
      "address_description": "Behind Metro Station",
      "waste_category": "Plastic Waste"
    }
  ]
}
```

### 4.2 Start Collection Assignment
- **Method:** `PATCH`
- **Endpoint:** `/api/v1/driver/assignments/:id/start`
- **Auth:** Required (Assigned driver)
- **Status:** **Implemented & Tested**

### 4.3 Complete Collection Assignment with Photo Evidence
- **Method:** `PATCH`
- **Endpoint:** `/api/v1/driver/assignments/:id/complete`
- **Auth:** Required (Assigned driver)
- **Status:** **Implemented & Tested**

**Request Payload:**
```typescript
export interface CompleteAssignmentRequest {
  after_photo_url: string; // Mandatory URL of clean site photo
  before_photo_url?: string;
  weight_collected_kg?: number;
  driver_notes?: string;
}
```

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "assignment_id": "ca-uuid-1",
    "status": "completed",
    "completed_at": "2026-10-22T16:30:00Z",
    "record_id": "cr-uuid-1",
    "verification_status": "pending"
  }
}
```

---

## 5. Supervisor Verification & Ward Scoping

### 5.1 Pending Verification Queue
- **Method:** `GET`
- **Endpoint:** `/api/v1/verification/pending`
- **Auth:** Required (`supervisor` or `admin`)
- **Permissions:** Scoped to supervisor's assigned wards in `supervisor_ward_assignments`.
- **Status:** **Implemented & Tested**

### 5.2 Approve Collection Record
- **Method:** `PATCH`
- **Endpoint:** `/api/v1/verification/:recordId/approve`
- **Auth:** Required (`supervisor` or `admin`)
- **Effects:** Marks record `approved`, transitions report to `resolved`, dispatches notifications.
- **Status:** **Implemented & Tested**

### 5.3 Reject Collection Record
- **Method:** `PATCH`
- **Endpoint:** `/api/v1/verification/:recordId/reject`
- **Auth:** Required (`supervisor` or `admin`)
- **Payload:** `{ "rejection_reason": "Trash remains on pavement" }`
- **Status:** **Implemented & Tested**

---

## 6. Vehicle Telemetry, Capacity & Routing

### 6.1 Update Vehicle Live GPS Telemetry
- **Method:** `POST`
- **Endpoint:** `/api/v1/vehicles/:id/location`
- **Auth:** Required (`driver` or `admin`)
- **Status:** **Implemented & Tested**

**Request Payload:**
```typescript
export interface IngestLocationRequest {
  latitude: number;
  longitude: number;
  speed_kmh?: number;
  heading?: number;
}
```

### 6.2 Get Live Vehicle Locations & Stale Detection
- **Method:** `GET`
- **Endpoint:** `/api/v1/vehicles/locations`
- **Auth:** Required (Any authenticated role)
- **Status:** **Implemented & Tested**

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": [
    {
      "id": "v-uuid-1",
      "vehicle_number": "KA-01-EA-5544",
      "vehicle_type": "tipper_truck",
      "capacity_kg": 2500,
      "status": "on_route",
      "current_latitude": 12.9716,
      "current_longitude": 77.5946,
      "last_gps_at": "2026-10-22T18:55:00Z",
      "is_stale": false
    }
  ]
}
```

### 6.3 Vehicle Capacity Utilization
- **Method:** `GET`
- **Endpoint:** `/api/v1/vehicles/:id/capacity`
- **Auth:** Required (Any authenticated role)
- **Status:** **Implemented & Tested**

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "vehicle_id": "v-uuid-1",
    "vehicle_number": "KA-01-EA-5544",
    "capacity_kg": 2500,
    "collected_weight_today_kg": 1250,
    "remaining_capacity_kg": 1250,
    "utilization_percentage": 50,
    "is_over_capacity": false,
    "active_tasks_count": 2,
    "completed_tasks_count": 3
  }
}
```

### 6.4 Geofence Deviation Check
- **Method:** `POST`
- **Endpoint:** `/api/v1/vehicles/:id/geofence-check`
- **Auth:** Required (`driver` or `admin`)
- **Status:** **Implemented & Tested**

**Request Payload:**
```typescript
export interface GeofenceCheckRequest {
  latitude: number;
  longitude: number;
  max_deviation_meters?: number; // default 1000m
}
```

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "within_geofence": true,
    "distance_to_nearest_stop_meters": 120,
    "threshold_meters": 1000,
    "alert": null
  }
}
```

### 6.5 Route Optimization (TSP Algorithm)
- **Method:** `POST`
- **Endpoint:** `/api/v1/routes/optimize`
- **Auth:** Required (`driver`, `supervisor`, `admin`)
- **Status:** **Implemented & Tested**

**Request Payload:**
```typescript
export interface OptimizeRouteRequest {
  start_location: { latitude: number; longitude: number };
  stops: Array<{
    id: string;
    latitude: number;
    longitude: number;
    priority?: 'low' | 'medium' | 'high' | 'urgent';
    title?: string;
  }>;
}
```

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "total_stops": 3,
    "estimated_distance_meters": 4200,
    "optimized_stops": [
      {
        "sequence": 1,
        "id": "stop-2",
        "latitude": 12.972,
        "longitude": 77.595,
        "leg_distance_meters": 450
      }
    ]
  }
}
```

---

## 7. Analytics & Ward Cleanliness Scoring

### 7.1 Overview Dashboard Analytics
- **Method:** `GET`
- **Endpoint:** `/api/v1/analytics/overview`
- **Auth:** Required (`supervisor` or `admin`)
- **Permissions:** Supervisor sees assigned wards; Admin sees system-wide.
- **Status:** **Implemented & Tested**

### 7.2 Accumulation Hotspots
- **Method:** `GET`
- **Endpoint:** `/api/v1/analytics/hotspots?days=30`
- **Auth:** Required (Any authenticated role)
- **Status:** **Implemented & Tested**

### 7.3 Ward Cleanliness Scoring
- **Method:** `GET`
- **Endpoint:** `/api/v1/analytics/ward-cleanliness`
- **Auth:** Required (`supervisor` or `admin`)
- **Status:** **Implemented & Tested**

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "wards": [
      {
        "ward_id": "ward-uuid-1",
        "ward_number": 101,
        "ward_name": "Indiranagar",
        "total_reports": 50,
        "resolved_reports": 45,
        "active_reports": 5,
        "escalated_reports": 2,
        "avg_feedback_rating": 4.5,
        "cleanliness_score": 87.5,
        "cleanliness_grade": "B"
      }
    ]
  }
}
```

### 7.4 Automated Operational Performance Insights
- **Method:** `GET`
- **Endpoint:** `/api/v1/analytics/performance`
- **Auth:** Required (`supervisor` or `admin`)
- **Status:** **Implemented & Tested**

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "total_reports": 120,
    "total_resolved_reports": 110,
    "average_resolution_hours": 3.75,
    "escalation_rate_percent": 8.3,
    "reopened_reports_count": 3,
    "total_collections_approved": 95,
    "total_weight_collected_kg": 32450.0,
    "average_satisfaction_rating": 4.6
  }
}
```

---

## 8. In-App Notifications Contracts

### 8.1 List Notifications
- **Method:** `GET`
- **Endpoint:** `/api/v1/notifications?unread_only=true`
- **Auth:** Required (Any authenticated role)
- **Permissions:** Scoped to `recipient_id = actor.id`.
- **Status:** **Implemented & Tested**

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "unread_count": 2,
    "notifications": [
      {
        "id": "notif-uuid-1",
        "title": "Task Assigned",
        "message": "New collection assignment ASN-20261022-001 has been dispatched.",
        "type": "assignment_dispatch",
        "entity_type": "collection_assignment",
        "entity_id": "ca-uuid-1",
        "is_read": false,
        "created_at": "2026-10-22T11:00:00Z"
      }
    ]
  }
}
```

### 8.2 Mark Notification as Read
- **Method:** `PATCH`
- **Endpoint:** `/api/v1/notifications/:id/read`
- **Auth:** Required (Recipient only)
- **Status:** **Implemented & Tested**

### 8.3 Mark All Notifications as Read
- **Method:** `POST`
- **Endpoint:** `/api/v1/notifications/mark-all-read`
- **Auth:** Required (Recipient only)
- **Status:** **Implemented & Tested**

---

## 9. Secure Media Storage & AI Classification

### 9.1 Presigned Upload URL
- **Method:** `POST`
- **Endpoint:** `/api/v1/uploads/presigned-url`
- **Auth:** Required (Any authenticated role)
- **Limits:** Max file size 5MB (`5242880` bytes); MIME types `image/jpeg`, `image/png`, `image/webp`.
- **Status:** **Implemented & Tested**

**Request Payload:**
```typescript
export interface PresignedUploadRequest {
  file_name: string;
  file_type: 'image/jpeg' | 'image/png' | 'image/webp';
  file_size: number;
  folder?: 'reports' | 'evidence';
}
```

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "bucket": "waste-media",
    "path": "reports/user-uuid/1729600000000_a1b2c3d4_photo.jpg",
    "upload_url": "https://supabase.local/storage/v1/object/waste-media/reports/user-uuid/1729600000000_a1b2c3d4_photo.jpg",
    "public_url": "https://supabase.local/storage/v1/object/public/waste-media/reports/user-uuid/1729600000000_a1b2c3d4_photo.jpg",
    "file_type": "image/jpeg",
    "max_bytes": 5242880
  }
}
```

### 9.2 AI Waste Image Classification
- **Method:** `POST`
- **Endpoint:** `/api/v1/ai/classify-waste`
- **Auth:** Required (Any authenticated role)
- **Status:** **Implemented & Tested**

**Request Payload:**
```typescript
export interface ClassifyWasteRequest {
  image_url: string;
  notes?: string;
}
```

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": {
    "category_code": "PLASTIC",
    "category_name": "Dry & Recyclable Plastic",
    "confidence": 0.88,
    "suggested_priority": "high",
    "estimated_weight_range_kg": { "min": 25, "max": 60 },
    "detected_overflow": true,
    "model_info": {
      "model": "waste-vision-heuristic-v1",
      "mode": "production-heuristic-pipeline"
    }
  }
}
```

---

## 10. Administrative Management Contracts

### 10.1 List System Users
- **Method:** `GET`
- **Endpoint:** `/api/v1/admin/users?page=1&limit=20&role=driver`
- **Auth:** Required (`admin` role)
- **Status:** **Implemented & Tested**

### 10.2 Update User Role
- **Method:** `PATCH`
- **Endpoint:** `/api/v1/admin/users/:id/role`
- **Auth:** Required (`admin` role)
- **Payload:** `{ "role": "supervisor" }`
- **Rule:** Admins cannot demote themselves (`409 Conflict`).
- **Status:** **Implemented & Tested**

### 10.3 Update User Account Status (Activation / Deactivation)
- **Method:** `PATCH`
- **Endpoint:** `/api/v1/admin/users/:id/status`
- **Auth:** Required (`admin` role)
- **Payload:** `{ "is_active": false }`
- **Rule:** Admins cannot deactivate themselves (`409 Conflict`).
- **Status:** **Implemented & Tested**

### 10.4 Supervisor Ward Assignments Audit Log
- **Method:** `GET`
- **Endpoint:** `/api/v1/admin/audit/supervisors`
- **Auth:** Required (`admin` role)
- **Status:** **Implemented & Tested**

---

## 11. Reference Data (Wards & Categories)

### 11.1 List Wards with Boundaries
- **Method:** `GET`
- **Endpoint:** `/api/v1/wards`
- **Auth:** Optional / Public
- **Caching:** `Cache-Control: public, max-age=60, stale-while-revalidate=300`
- **Status:** **Implemented & Tested**

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": [
    {
      "id": "ward-uuid-1",
      "ward_number": 101,
      "name": "Indiranagar",
      "boundary_geojson": {
        "type": "Polygon",
        "coordinates": [[[77.59, 12.97], [77.60, 12.97], [77.60, 12.98], [77.59, 12.98], [77.59, 12.97]]]
      }
    }
  ]
}
```

### 11.2 List Categories with Multilingual Translations
- **Method:** `GET`
- **Endpoint:** `/api/v1/categories`
- **Auth:** Optional / Public
- **Caching:** `Cache-Control: public, max-age=60, stale-while-revalidate=300`
- **Status:** **Implemented & Tested**

**Response Body (200 OK):**
```json
{
  "status": "success",
  "data": [
    {
      "id": "cat-uuid-1",
      "code": "PLASTIC",
      "name": "Plastic Waste",
      "name_kn": "ಪ್ಲಾಸ್ಟಿಕ್ ತ್ಯಾಜ್ಯ",
      "name_hi": "प्लास्टिक कचरा",
      "description": "Recyclable plastic packaging and bottles",
      "priority_multiplier": "1.20",
      "is_active": true
    }
  ]
}
```
