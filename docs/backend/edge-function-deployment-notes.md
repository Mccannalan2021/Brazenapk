# Edge Function deployment and observability notes

Audit snapshot: 2026-12-07. This document records observed deployment compatibility, not a complete source-code security certification.

## Source custody

Most deployed Edge Function source is currently managed in Supabase rather than tracked under `supabase/functions` in the App repository. Only selected operational notes are present in Git.

Do not copy the full `bm-host` source into this public repository without first removing its private persona prompt and personal relationship details. Keep the complete prompt/source in an access-controlled location, with secrets managed separately in Supabase.

For each deployment, record the function slug, source revision/hash, target project, deployed version, `verify_jwt` setting, and smoke-test result. Never record secret values, bearer tokens, full user prompts, or private couple data in logs or Git.

## Observed function versions

| Function | Development | Separate production project | Notes |
|---|---:|---:|---|
| `bm-host` | v22 | Not verified in this review | Three HTTP 503 responses were observed on Dec 6. The function returns non-secret diagnostic codes for missing Supabase environment, missing Anthropic key, or rejected key. The response body was not retained in inspected logs. |
| `send-push` | v12 | v72 | Development supports `attention_alert_id` and the partner-attention sound. The inspected production worker does not yet support `attention_alert_id`. |
| `notify-partner` | Source reviewed | Not fully compared | Verify caller identity and internal scheduler-token checks before changing `verify_jwt`. |
| `delete-account` | Source reviewed | Not fully compared | Privileged deletion must remain tied to the authenticated caller. |
| `bm-mcp` | Source reviewed | Not fully compared | Bearer-token validation must remain in the function. |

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
