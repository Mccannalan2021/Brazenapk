CREATE INDEX IF NOT EXISTS bm_habit_occurrences_relationship_id_id_idx ON public.bm_habit_occurrences USING btree (relationship_id, id);
