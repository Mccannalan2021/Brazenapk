# Brazen performance and recovery
Preferences > Performance engine is a device-local setting (no backend write).
- Adaptive: normal behavior, with extra backoff on the activity/history read while the server is struggling.
- Full: normal refresh timing and limited shortcut route prefetch on press-in. No speculative private database prefetch added by this patch.
- Lightweight: smaller virtualized-feed render batches and windows, static skeletons, reduced navigation animations, and less frequent activity polling.
- Essential membership, notifications, reminders, timers, safety controls, ledger, and token queries retain existing refresh rules.
Existing offline draft and scoped cache behavior is retained. No silent offline mutation replay or automatic success for consequential operations. Preference toggles have a per-key write guard. Optional widgets have a user-triggered render recovery boundary, not automatic mutation retries.
Image picker compression is tuned on native devices; known oversized assets are rejected before allocating upload buffers. Private avatars do not use persistent image caching.
Inbox lookup/sorting work is memoized. Shared FeedList already uses FlatList and now adapts render batches; other long lists must be converted screen by screen.
No new SDK, schema migration, or native build required for this patch. OTA compatibility is expected, not proven. Tests intentionally not executed at user's request. No speedup measurements are claimed.
Remaining: app-wide safe optimistic writes, offline mutation queue, backend query plans/indexes, transactional RPC changes, conflict policy, complete list conversion, private image caching and full device coverage. Those require separate per-function/backend contracts; do not make blind changes to permissions, financial/points state, safety or consent.
