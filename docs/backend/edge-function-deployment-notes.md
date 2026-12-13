# Edge Function deployment and observability notes

## Deployment inventory, December 13, 2026

The Supabase deployment lists show 14 active development functions and six active production functions. Version numbers are local to each project. Matching names do not establish identical code or permissions.

| Function | Development | Production | Gateway JWT verification |
|---|---:|---:|---|
| hello | 11 | 97 | Enabled |
| notify-partner | 12 | 96 | Disabled |
| send-push | 14 | 72 | Disabled |
| delete-account | 13 | 97 | Disabled |
| bm-host | 24 | 96 | Disabled |
| bm-mcp | 4 | — | Disabled |
| bm-sentry | 1 | — | Disabled |
| bm-secret-check | 12 | — | Enabled |
| create-voice-profile, delete-voice-profile, design-character-voice, save-character-voice, preview-character-voice, partner-greeting | 3 each | — | Enabled |
| Production-only function with a key-like name (redacted) | — | 4 | Enabled |

Only the six voice and greeting functions have source directories in App. Review the remaining sources in an access-controlled workspace. Keep private prompts, relationship details, credentials and user data out of Git and logs. Verify in-function caller and scheduler checks before changing gateway settings. The December 6 bm-host 503 errors still need diagnostic confirmation.

## Recovered migration evidence

The December 13 ledger comparison found 136 development and 91 production versions. They share 87 versions, leaving 49 development-only versions and four production-only hotfixes. The manifest tracks all 140 distinct versions, including five historical placeholders. Never replay the directory wholesale.

- 20261208025257 adds three scoped indexes. Check lock timing and index overlap before rollout.
- 20261208025332 adds the batch notification RPC. Both projects have the recipient- and membership-filtered single-item RPC. Only development has the batch wrapper. The app uses the existing single-item RPC when PostgREST reports a missing batch function.
- 20261209031018 adds Android Sentry storage and dispatch. Development already has the migration and bm-sentry v1. Deployment inventory does not establish device acceptance or authorize production rollout.

On both projects all ordinary and partitioned public tables had row-level security enabled. No public SECURITY DEFINER routine granted anonymous execution. These are catalog checks. They do not validate every policy or the behavior of the workers.

### Reproduce the isolated checks

From the repository root, run the following commands with Node and npm. The test creates an in-memory PostgreSQL database with synthetic identity and membership helpers. It exercises the three recovered SQL files, the original single-item function, role restrictions and the notification batch limit. It does not connect to Supabase.

```sh
test_dir=$(mktemp -d)
npm install --prefix "$test_dir" --ignore-scripts @electric-sql/pglite@0.6.3
NODE_PATH="$test_dir/node_modules" node scripts/test-recovered-migrations.cjs
node scripts/test-migration-inventory.cjs
```

## Deployment dependencies

- Migration `20261206210231_bm_partner_attention_ring` explicitly requires the compatible `send-push` worker first.
- Do not apply that migration to the separate production project until the production worker supports the new claim payload and the prerequisite tables/RPCs are present.
- The `couple_experience_voice_and_deadline_controls` migration is explicitly scoped in its source comment to the confirmed BrazenMalice BE App backend. It needs project-specific review before use elsewhere.
- Production release and OTA remain gated until the migration inventory, Edge Function versions, and target backend are reconciled.

## Safe diagnostics

- Verify the presence and spelling of `ANTHROPIC_API_KEY` in Supabase Function Secrets. Do not print or copy its value.
- If `bm-host` returns 503, distinguish `missing_supabase_env`, `missing_api_key`, and `api_key_rejected` using the safe response code. Rotate/replace a key only through the authorized provider console.
- Log only a stable request ID, function slug/version, safe error code, and upstream status. Do not log Authorization headers, API keys, full prompts, profile snapshots, or request bodies.
- A successful deployment is not a functional test. Smoke-test authenticated access, invalid sessions, role boundaries, expected RPCs, and failure handling.

## Release checklist

- [ ] Export the exact currently deployed function source and store it in an access-controlled source repository.
- [ ] Review source diffs and dependency versions before deployment.
- [ ] Confirm JWT verification is enabled unless the function has a reviewed alternative authentication mechanism.
- [ ] Verify required secret names exist without exposing secret values.
- [ ] Deploy to the designated development backend and run authenticated/unauthenticated smoke tests.
- [ ] Confirm function version, logs, and response codes after deployment.
- [ ] Only then prepare a production deployment with the matching database migration sequence and rollback plan.
