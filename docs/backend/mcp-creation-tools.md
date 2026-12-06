# BrazenMalice MCP creation tools (development candidate)

This change imports the currently deployed bm-mcp source into version control and adds five named actions. Existing app_read and app_write are retained. All calls use the authenticated user's JWT and publishable/anon key; no service-role credentials or database migrations are required.

| Tool | Purpose |
| --- | --- |
| app_create_task | One-time or repeating regular task/habit; same editor role permission |
| app_create_reward | Define a reward, not change balances or claims |
| app_create_reminder | Author-owned checklist reminder; existing approval and lock rules remain |
| app_create_shared_note | Plain text shared with partner |
| app_create_album | Create an empty shared photo album through existing RPC |

Clients must ask for missing required inputs, explicitly distinguish shared notes from private journal actions, and never claim success without a successful tool response. UUIDs supplied for table inserts must be reused on retries. Duplicate IDs are reported rather than silently overwriting. Album creation has no idempotency key in the existing RPC; check the app after an uncertain result before retrying.

Task and reward creation use the existing editor role check and database policies/guards. No automated penalty, deadline lock, account administration, direct balance changes, raw SQL, arbitrary table write, or authorization bypass is introduced. Task creation does not itself verify notification delivery.

## Validation and release

Run node scripts/test-mcp-create.cjs from the repository after installing dependencies. Unit tests validate request construction with simulated membership only. Before deployment: run Deno typecheck on index.ts, use an isolated development Supabase environment with matching schema and synthetic test accounts, exercise tools/list and tools/call over MCP, verify rows and app display, reject anonymous calls and wrong-role calls, and ensure retry conflicts do not create duplicates. Verify existing app_read/app_write behavior. The current deployed function has verify_jwt=false because it validates the bearer token using Auth; preserve that gateway behavior when testing and do not remove application authentication.

No production deployment or database changes were performed by this commit. Do not point this candidate at an unverified environment.
