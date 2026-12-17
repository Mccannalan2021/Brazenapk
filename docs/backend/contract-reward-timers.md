# Backend task for timed reward claims

**Pending deployment.** The Supabase Backend project owns rollout. Review [the SQL](reward-claim-timers.sql) as one atomic migration against the App schema, including pg_cron, both penance tables, the points and Pet Token ledgers, and the existing claim RPCs. Keep the applied migration inventory unchanged until deployment. Older backends retain the original alert action.

## Behavior

- Only the claimant on a paid, open claim can call `bm_reward_start_timer(claim_id, duration_minutes)`. A repeat returns the original deadline. There is no automatic start on claim, approval or redemption.
- The queue wakes every 15 seconds. A warning comes ten minutes before expiry or halfway through shorter timers. Expiry posts one positive correction or token adjustment linked by source_ref. The refund uses the claim's original cost and currency. It never changes the debit. The claim stays open.
- Grace ends exactly 24 elapsed hours after the stored deadline, including during daylight saving changes or delayed processing. A warning comes one hour before grace ends. The existing mark-done RPC settles any outstanding refund in its own transaction. Timely completion permanently stops the timer even if feedback comes later.
- At grace expiry the worker records one terminal `expired` claim, one penance and both history entries. A late tap cannot reopen it. Full penance uses the severe tier for her and a pending full penance request for him. Existing review, consent and withdrawal options apply. There is no additional automatic points charge. Expired claims still count toward any lifetime availability limit.
- Existing inbox preferences govern notifications. The worker skips closed relationships. Inspect cron history and warnings if a queue row remains overdue. The UI uses device time for display only. All deadlines and state transitions use database time.

## Verification before rollout

Run `npm run test:regression`. For isolated PostgreSQL coverage, install `@electric-sql/pglite@0.6.3` in a temporary directory and set NODE_PATH to its node_modules when running `node scripts/test-reward-timer-db.cjs`. The fixture uses repository RPCs, simulated identities and a minimal schema. It invokes the worker directly and stubs cron registration.

On an isolated backend, check the cron job runs, confirm members can only read their own relationship, and verify both directions using disposable accounts. Check both apps closed through expiry, refresh, duplicate starts, Mark Done during grace, inbox delivery and the Penance screen. Confirm no duplicate payments, notifications or penance after retries. Before any rollback, stop new starts and reconcile active timers so refunds are preserved.
