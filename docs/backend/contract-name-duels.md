# Live baby-name duels

The Name Picker tournament runs on one Supabase session shared by both active members of a relationship. The session row lives in `public.bm_baby_name_duels`; `relationship_id` is protected by RLS and Realtime is enabled for the table.

## Session contract

- `source_type`: `personal` or `shared`; `gender`: `girl` or `boy`.
- `candidate_ids` records the selected starting names. `pool` is a server-built snapshot in randomized order; each item has `id`, `name`, `gender`, `origin`, and `meaning`.
- `round_number` is the current round. One successful choice removes the other name from the tournament and puts the winner at the end of the pool. The first transaction to lock the row settles a simultaneous pick; stale-round calls return the current session.
- `status` is `active`, `completed`, or `abandoned`. `champion` is set only when the pool reaches one name. Source baby-name, vote, and match rows are never modified by the duel.
- One active duel is allowed per relationship. Abandoned sessions can be resumed only by restarting; inactive sessions older than seven days are retired when a new duel begins.

## RPCs

- `bm_baby_name_duel_start(p_source_type text, p_gender text, p_candidate_ids uuid[]) returns jsonb` — derives the relationship and member from `auth.uid()`, validates every candidate against the caller's hearted names or shared mutual matches, then creates a random session. If one is already active, it returns that session.
- `bm_baby_name_duel_choose(p_duel_id uuid, p_round_number integer, p_name_id uuid) returns jsonb` — checks membership, locks the session row, and advances exactly one round.
- `bm_baby_name_duel_abandon(p_duel_id uuid) returns jsonb` — retires the session without changing the source lists.

All functions are `SECURITY DEFINER`, use an empty `search_path`, check the caller's active relationship, and are executable only by `authenticated`. The table grants authenticated users `SELECT` only; writes go through the RPCs. An intentionally started personal duel reveals only the selected user's hearted candidates to their partner for that session.
