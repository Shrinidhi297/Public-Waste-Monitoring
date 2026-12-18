# Phase 3 • Municipal collection workflow

Branch workflow/phase-3 builds on ce2098b. Express is the sole live business gateway. Apply the root migrations through 019 as a coordinated release. No hosted credentials are needed for the local suites.

| Work | Main change or verification |
| --- | --- |
| 3.1 Audit | [Action and data inventory](WORKFLOW_MATRIX.md) maps the two portals and flags deployment assumptions |
| 3.2 Lifecycle | [State rules](REPORT_LIFECYCLE.md), PostgreSQL transition guard and board stage function |
| 3.3 Submission | Reference confirmation, inline errors, secure drafts, retry fingerprint checks, same-file upload reuse |
| 3.4 Location | GPS accuracy warning, timed reverse lookup, manual address preservation, optional polygon checks |
| 3.5 Duplicates | Configurable radius and age, high latitude and date-line handling |
| 3.6 Admin | Combined search, date, priority, category, ward, overdue, stage, sorting and 15-row pages |
| 3.7 Dispatch | Atomic rescheduling, stale attempt rejection and exclusive in-progress operator and vehicle |
| 3.8 Proof | Assignment-bound private uploads, original photo viewing, proof history, upload failure checks |
| 3.9 Decisions | Serialized decisions, optional separate approver and repeat collection after rejection |
| 3.10 Feedback | Comments, whole-number validation and one rating per resolution cycle |
| 3.11 Notifications | Recipient-specific links, bounded seen IDs, live or polling indicator and reconnect |
| 3.12 SLA | Conditional claim and rollback on notification failure, overdue display |
| 3.13 Analytics | Current-cycle ratings, duration from resolution time, neutral unlinked bins, safe CSV export |
| 3.14 Reliability | [Business rules](BUSINESS_RULES.md), retry conflicts and PostgreSQL race checks |
| 3.15 Acceptance | [Local setup](LOCAL_TESTING.md) and [test scenarios](TEST_SCENARIOS.md) |
| 3.16 Release | [Admin checklist and recovery](ADMIN_HANDOVER.md) |

The board fetches the whole authorized snapshot for HUD totals. Pagination is client-side. Measure board size and signed URL volume before increasing workload. The 3D city is illustrative. Only matched bin codes receive live colors. Cross-server refresh uses polling. File-name classification is a heuristic with uncalibrated scores. Routing is a distance estimate. No hardware or model training is involved.
