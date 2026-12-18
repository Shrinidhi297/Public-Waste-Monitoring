# Frontend, Express and database inventory

Paths use /api/v1. Clerk session authentication and profile resolution precede protected handlers.

| User action | Express operation | Principal database or storage work |
| --- | --- | --- |
| Open form | GET wards, categories | Public reference fields |
| Check location | POST reports/check-duplicate | Active nearby waste_reports, private details withheld |
| Upload | POST uploads/presigned-url, signed PUT | Private waste-photos path scoped by actor and optionally assignment |
| Submit | POST reports | Verify object, insert waste_reports and report_status_history |
| Refresh queue, HUD and map | GET reports/board | Owner or admin snapshot, latest task, proof, feedback and signed URLs |
| Reject invalid report | PATCH reports/:id/status | Rejection with reason and history |
| Dispatch or reschedule | POST assignments | Validate profiles, vehicle and report, optionally cancel old assignment, create new task |
| Start | PATCH assignments/:id/start | Lock and update task and report |
| Finish | PATCH assignments/:id/complete | Verify proof, insert collection_records and complete assignment |
| Approve or reject | PATCH verification/:id/approve or reject | Decide pending record, resolve only on approval |
| Rate or reopen | POST reports/:id/feedback or reopen | Owner check, cycle-scoped feedback or new active cycle |
| Archive | DELETE reports/:id | Soft deletion and history, blocked during collection |
| Alerts | GET notifications and notifications/stream | Recipient-scoped inbox, live invalidations and 30-second fallback |
| Overdue scan | bin/sla-escalation-job.js | Conditional update and admin notifications inside a transaction |
| Export | GET reports/export/csv | MFA-protected CSV with formula-safe cells |
| Analytics | GET analytics/overview, performance, ward-cleanliness, hotspots | Aggregated report, feedback and collection data |

Report history triggers persist notifications inside the workflow transaction. The initiating citizen receives an on-screen submission receipt. Express invalidates authorized boards after successful writes. Personal data is excluded from invalidation messages. Legacy handler fixtures do not confer production privileges.
