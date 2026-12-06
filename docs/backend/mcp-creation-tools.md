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

## AI handbook and maintenance

On connection, the MCP initialization instructions explain safe app usage. The read-only `app_help` tool exposes a feature map with descriptions of all 84 existing read/write operations and all five creation tools. Call it without arguments for a catalog, or with `{"action":"app_create_task"}` (or an existing RPC name) for a specific description. Creation entries include exact input schemas, sample arguments and the destination in the app. Legacy entries list allowed parameter names only; their required inputs, nested payload definitions, enums and permission rules remain those of the original database RPCs. The examples are fictional and must never be submitted without a user request.

The explanatory notes are maintained in `supabase/functions/bm-mcp/ai-guide.ts`. The actual action allowlists in `index.ts` and the creation schemas in `create-actions.ts` are authoritative; the help tool cannot enable or execute another action. Regression tests check guide coverage when an allowlist changes. No app data or credentials are used by the handbook. Reconnect/refresh tools in the AI client after an authorized deployment so it discovers the new help tool.

The handbook is intended to improve the AI's understanding, not to override database authorization or guarantee that every legacy action behaves as documented without integration testing.
