# Phase 3 acceptance record

The final local production build succeeded with the existing Vite large-chunk warning. The baseline was 532 tests. The standard suite passed 736 tests across 76 suites with zero skips. The separate browser and native PostgreSQL run passed one integrated scenario. Both npm audits reported zero known findings at the time of the run.

| Area | Local evidence |
| --- | --- |
| State and privacy | Phase 1 and 2 integration cases, role matrix, owner-only reports, protected evidence |
| Geographic validation | Polygon boundaries and holes, missing shapes, date line and high latitudes |
| Submission | Mobile Chrome viewport, simulated GPS, offline form, failed photo upload then successful retry, key reuse with different content |
| Queue | Desktop Chrome rendering, priority and overdue filters, reset and CSV download |
| Collection | Two simultaneous dispatches, stale replacement, duplicate start conflict, proof rejection and re-collection |
| Review | Optional separate reviewer denial, concurrent approvals, reopen, rating history and current-cycle analytics |
| Worker | Forced notification write failure and transaction rollback, simultaneous worker claims |
| Presentation | Bin mapping, empty and filtered queues, deadline ordering, CSV safety and ungraded empty wards |

The browser scenario uses form interactions for submission and filtering, then invokes the compiled frontend client and parallel HTTP requests for state transitions. Expected 400, 403 and 409 responses and a simulated notification failure are deliberate assertions. The browser harness does not exercise hosted sign-in, physical camera permissions, the entire WebGL scene, every admin button or a deployed multi-server network. Treat these as staging or device checks.
