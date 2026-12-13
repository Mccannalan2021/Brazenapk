# Approve Not Completed: retire and save to library

Backend contract: [not-completed-retire-to-library.sql](not-completed-retire-to-library.sql).
Deploy the backend first, then release the app. Do not execute against customer records for testing. Use a disposable relationship and test accounts. No bulk cleanup is part of this release.

## Acceptance checks (not yet executed on a device or test database)

| Scenario | Expected |
| --- | --- |
| Assignee reports Not Completed | Warning explains approval can retire the entire series; task stays pending until review. |
| Giver chooses Approve normally | Existing review RPC and existing behavior remain unchanged. |
| Giver chooses Deny | Existing review RPC returns task to outstanding state. |
| Giver chooses delete then Cancel | No mutation; normal approval and denial remain available. |
| Giver confirms delete on one-time task | Inactive, hidden, exactly one saved custom entry, recipient notification. |
| Giver confirms delete on daily/weekly/custom schedule | Unfinished dates removed from lists; unreferenced dates purged, referenced dates retained as skipped audit records. No materialization on refresh. |
| Series has completed dates | Their rows, reviews, attachments and points remain unchanged. |
| Series has another pending completion, pending petition, active lock or unresolved penance | Operation fails without partial changes; resolve outstanding items first. |
| Retry same successful approval | No duplicate template, ledger mutation, or notification. |
| Assignee or unrelated account attempts RPC | Rejected. Anonymous role cannot execute. |
| Older app attempts restore or erase retirement marker | Rejected by database guard; new assignment from library is allowed. |
| Library opened by either partner | Entry appears in private Demand ideas / Saved tasks category; original schedule is described; supported repeat and points defaults prefill. Custom or weekday/weekend repeats require explicit reselection. |
| Notification tapped after retirement | No active task remains; library copy can be found by name. |
| Network failure | Error shown and action can be retried; no automatic queued deletion. |

## Scope limitations

Existing reward claims and task variants without a Not Completed report are not changed by this task-specific contract. Library name/description and suggested points follow existing library length and range limits. Historical references are kept rather than breaking related records.
