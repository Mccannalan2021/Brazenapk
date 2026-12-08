# Dashboard fast path
- Home uses homeTasks: all habit definitions, open occurrences, pending reviews and returned completed occurrences. Full task history remains available through tasks. Primary-key seek pagination is used for both, without truncation.
- Manual scoped task invalidation and Realtime task invalidation also invalidate homeTasks.
- Navigation and independent widgets no longer wait for the entire dashboard dataset; dependent widgets show their own loading/retry state. Balance and notification queries stay independent. Review panels share the current-work query and wait for habit data before choosing a demand verdict.
- Habit definitions load concurrently with schedule materialization. Occurrences still wait for materialization. No schedule, consent, notification or membership policy changes.
- Structured-note type grouping uses weak immutable-snapshot indexes; parsed private payloads are not retained by the new index.
- Validate before release: pending/returned review parity with the full task set, pagination across 1000+ rows, home navigation while queries stall, retry on failed asks/reminders, account switches, task writes and Realtime cache reconciliation. Compare cold start, bytes transferred and interaction timings on a real device.
- No new native dependency or database migration in this round. No tests or device performance measurements performed. No OTA or automatic native builds.
