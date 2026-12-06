SET LOCAL lock_timeout='5s';
CREATE POLICY bm_member_channel_read ON realtime.messages FOR SELECT TO authenticated USING (
 extension IN ('broadcast','presence')
 AND CASE WHEN realtime.topic() ~ '^bm-(rel|live):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 THEN bm_private.live_topic_allowed(realtime.topic()) ELSE false END
);
CREATE POLICY bm_member_channel_presence ON realtime.messages FOR INSERT TO authenticated WITH CHECK (
 extension = 'presence'
 AND CASE WHEN realtime.topic() ~ '^bm-(rel|live):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 THEN bm_private.live_topic_allowed(realtime.topic()) ELSE false END
);
DO $$ BEGIN
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='realtime' AND tablename='messages' AND policyname IN ('bm_member_channel_read','bm_member_channel_presence')) <> 2 THEN RAISE EXCEPTION 'Realtime policy verification failed'; END IF;
END $$;
