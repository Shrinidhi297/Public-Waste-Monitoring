# Phases 4–8 Summary & Final Acceptance Checklist

Branch: `feat/phases-4-8` (created from `checkpoint/phases-1-3` at `7b3d1e1`).
`main` and `checkpoint/phases-1-3` were **not** modified, and no deployment, push, or live database migration was performed.

## Phase 4 — UI/UX, Responsive Design & Accessibility
- Added keyboard-only **skip navigation link** (`.skip-link` → `#main-content` with `tabIndex={-1}`).
- Added `aria-label` and `aria-current="page"` across primary and mobile navigation in `Navbar.tsx`, plus `aria-controls` on the mobile menu button and 44px minimum touch target.
- Upgraded `NotificationBell.tsx`: `aria-live="polite"` toast announcer, `aria-expanded` / `aria-haspopup` / `aria-controls`, `Escape` key handler returning focus to the bell button, keyboard-accessible `<button>` notification items, and inline `role="alert"` error banner replacing blocking `alert()`.
- Upgraded `LocationPickerMap.tsx`: `role="application"` + descriptive `aria-label` on map container, `aria-label` on style/GPS/zoom controls, `motion-safe:animate-spin`.
- Upgraded `SceneHUD.tsx` and `Landing.tsx`: screen-reader live telemetry summary (`sr-only`, `aria-live="polite"`), `motion-safe:` animations, and `aria-hidden="true"` on decorative icons.
- Upgraded `AnchoredCard.tsx`: `Escape` key dismissal and 36px minimum close button target.
- Respected `prefers-reduced-motion` inside Lenis smooth scrolling configuration in `App.tsx`.

## Phase 5 — Performance & Scalability (Measured Before vs. After)

Exact production Vite build output (`npm run frontend:build`):

| Asset | Baseline (Before) | Phase 5 (After) | Change |
| --- | --- | --- | --- |
| `index.js` (app shell + Landing) | `429.62 kB` (gzip `117.80 kB`) | `117.91 kB` (gzip `35.58 kB`) | **−72.6%** raw (−69.8% gzip) |
| `index.css` | `65.06 kB` (gzip `15.73 kB`) | `50.08 kB` (gzip `9.35 kB`) | **−23.0%** raw (−40.6% gzip) |
| `vendor.js` | `207.30 kB` (gzip `67.21 kB`) | `207.30 kB` (gzip `67.21 kB`) | Unchanged (cached) |
| `clerk.js` (split chunk) | Bundled in `index.js` | `76.20 kB` (gzip `18.92 kB`) | Separately cacheable |
| `Auth.js` (lazy route) | Bundled in `index.js` | `1.90 kB` (gzip `0.85 kB`) | Loaded on demand |
| `CitizenReport.js` (lazy route) | Bundled in `index.js` | `25.11 kB` (gzip `8.54 kB`) | Loaded on demand |
| `CitizenReport.css` (Leaflet CSS) | Bundled in `index.css` | `15.04 kB` (gzip `6.38 kB`) | Loaded on demand |
| `leaflet.js` (split chunk) | Bundled in `index.js` | `149.43 kB` (gzip `43.24 kB`) | Loaded on `/report` only |
| `AdminPortal.js` (lazy route) | Bundled in `index.js` | `46.97 kB` (gzip `9.91 kB`) | Loaded on demand |
| `CityCanvas3D.js` (lazy 3D) | Bundled in `index.js` | `13.52 kB` (gzip `4.29 kB`) | Desktop `/` only |
| `three.js` (3D WebGL) | `814.83 kB` (gzip `218.86 kB`) | `815.93 kB` (gzip `219.40 kB`) | **Not downloaded on mobile or non-landing routes** |

### Backend Index & Query Review
No speculative SQL migrations were added. Root migrations `018_security.sql` and `019_workflow_integrity.sql` already provide targeted partial/composite indexes:
- `running_vehicle` unique partial index on `collection_assignments(vehicle_id) WHERE status='in_progress'`
- `running_operator` unique partial index on `collection_assignments(driver_id) WHERE status='in_progress'`
- `open_sla_deadline` partial index on `waste_reports(sla_deadline) WHERE deleted_at IS NULL AND NOT is_escalated AND status NOT IN ('resolved','rejected')`
- `board_by_owner` partial composite index on `waste_reports(reporter_id, created_at DESC, id) WHERE deleted_at IS NULL`
- `security_limits_expiry`, `security_audit_time`, and `webhook_subject`

**Workload limitation:** Load testing against a hosted multi-region PostgreSQL instance with production-scale data (100k+ rows) and live SSE replica fan-out was not run locally.

## Phase 6 — Analytics, AI Assistance & Route Planning
- Fixed `optimizeWaypoints()` single-waypoint return bug in `src/controllers/routing.js` so it always returns a structured object.
- Added deterministic tie-breaking by waypoint ID / input order and optional `return_to_start` leg distance calculation.
- Added explicit `assumptions` and `limitations` to route responses (Haversine great-circle estimate, 25 km/h urban speed, 8 min/stop service time, no live traffic, no capacity constraints).
- Updated `src/controllers/ai.js` to explicitly mark `requires_human_review: true`, `calibrated: false`, `heuristic_notice`, and `limitations`, stating clearly that it is a URL-keyword heuristic (not ML) and sends no private media or locations externally.
- Added metric `definitions` metadata to `/api/v1/analytics/overview` and `/api/v1/analytics/ward-cleanliness`.
- Added unit tests in `tests/phase6.test.js`.

## Phase 7 — Deployment Readiness & Monitoring
- Added safe in-process operational request counters (`requests_total`, `errors_4xx`, `errors_5xx`, `started_at`) on `GET /health` with zero PII or tokens.
- Honored valid incoming UUID `X-Request-Id` headers for request correlation in `src/security/policy.js`.
- Created [Operator Runbook](RUNBOOK.md) covering reproducible Node.js builds, production env validation, role separation, migration order, health/readiness/monitoring, graceful shutdown, backups, rollback, and remaining administrator-only actions.
- Docker support was subsequently removed per project requirements; Node.js and npm are the sole supported build and runtime workflow.

## Final Acceptance Checklist

- [x] Citizen submission, GPS/pinning, duplicate check, offline drafts (verified by existing test suite)
- [x] Strict citizen ownership isolation & admin RBAC (verified by `tests/phase2.test.js` & controller tests)
- [x] Dispatch, proof-of-work upload, rejection, re-collection, verification, feedback, reopening (verified by `tests/phase1.test.js`, `tests/phase3.test.js`, `tests/verification.test.js`)
- [x] Scoped notifications, SSE expiry, SLA escalation claim & rollback (verified by existing suites)
- [x] Analytics definitions, safe CSV formula-injection export, deterministic routing, honest AI heuristic disclosures (`tests/analyticsAndExport.test.js`, `tests/routingVehiclesAi.test.js`, `tests/phase6.test.js`)
- [x] Skip link, keyboard navigation, ARIA live regions, Escape handlers, inline notification errors, reduced-motion support (Phase 4)
- [x] Route-level lazy loading & deferred Three.js bundle on mobile/non-landing routes (Phase 5)
- [x] Health metrics, request correlation, non-Docker Node.js operator runbook (Phase 7)
- [ ] Real hosted browser device checks (iOS Safari, Android Chrome), hosted Clerk MFA, and Supabase RLS/Storage policies (require external infrastructure/credentials — not run locally)
