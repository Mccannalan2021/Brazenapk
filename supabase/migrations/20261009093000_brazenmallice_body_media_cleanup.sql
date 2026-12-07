-- Storage removal reads an object before deleting it, so the uploader must be able to see an
-- unattached upload (failed insert or deleted row) to clean it up. Partners still see only objects
-- referenced by an accessible bm_body_media row.
alter policy bm_body_media_read on storage.objects
  using (bucket_id='bm-body-media' and (bm_private.body_media_readable(name)
    or (owner_id=(select auth.uid())::text and not bm_private.body_media_referenced(name))));
