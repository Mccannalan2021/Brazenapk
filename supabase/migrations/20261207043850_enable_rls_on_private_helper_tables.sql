-- Defense in depth for internal state tables.
-- Client roles have no direct table grants; SECURITY DEFINER RPCs owned by
-- postgres continue to operate without FORCE ROW LEVEL SECURITY.
SET LOCAL lock_timeout = '5s';
ALTER TABLE bm_private.family_planning_firsts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bm_private.stranger_chat_warned ENABLE ROW LEVEL SECURITY;
