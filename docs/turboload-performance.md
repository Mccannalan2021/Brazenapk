# TurboLoad and data-path efficiency

Changes in this branch:
- Home balance and inbox query results have independent readiness; temporary shortcuts appear before the remaining snapshot is ready. Existing full widget layout is restored when the data arrives. No placeholder count is presented as a confirmed balance.
- Scoped data hooks subscribe only to stable account/relationship identifiers. Full profile/session context remains available to screens that need it.
- Query option objects are memoized and background identity polling shares an existing in-flight load. Explicit post-write refresh semantics are unchanged. Stale queued reloads are rejected after account switches.
- ID-ordered collections use keyset pagination rather than increasing offsets. Existing non-ID ordered collections retain their original paging. A concurrent insertion behind the cursor can appear at the next refresh; no history is deliberately truncated.
- Record conversion reuses unchanged table arrays using weak keys, including reminder completion map identity. Home builds penance status indexes once per data change.
- The optional widget subtree waits for saved layout metadata before mounting. Fixed and force-visible widgets do not wait for layout preferences. The closed After Dark sheet no longer mounts.
- No new dependencies, native changes or backend migrations in this pass. No production publish or native build. Full regression/device verification not run; improvement has not been benchmarked.

Remaining high-risk architecture work: replacing complete historical task/record datasets with feature-specific paginated read models, expanding delta sync to individual changed rows, and changing the backend contract for initial screen reads. These require an explicit completeness and RLS audit rather than truncating existing history.