# Report lifecycle

| Report | Latest task | Decision | Primary display | Detail |
| --- | --- | --- | --- | --- |
| submitted | none | none | Reported | New or reopened |
| verified | none | none | Reported | Validated for dispatch |
| assigned | assigned | none | Assigned | Queued |
| in_progress | in_progress | none | Assigned | Collection underway |
| in_progress | completed | pending | Proof uploaded | Awaiting review |
| in_progress | completed | rejected | Assigned | Re-collection required |
| resolved | completed | approved | Verified | Feedback or eligible reopening |
| rejected | none | none | Excluded | Show rejection reason |

Dispatch can validate and assign in one transaction. Re-collection must name the latest rejected record. A reschedule must name the current queued assignment. Approval must reference the current pending record. Only the original reporter may submit feedback or reopen. Reopening increments reopened_count and returns the report to submitted. Feedback is keyed by report and cycle. A repeat rating in that cycle updates the same entry.

The authoritative display mapping is workflow_stage in migration 019. The board selects the latest non-cancelled attempt. The UI adds detail labels. A report may have no bin link. Unlinked reports still count in the HUD. Bin colors require a matching BIN-n code and prefer active cases over prior resolved cases.
