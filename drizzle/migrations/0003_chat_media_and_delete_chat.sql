ALTER TABLE public.chat_preferences ADD COLUMN deleted_at timestamptz;
UPDATE public.chat_preferences SET deleted_at = cleared_at WHERE cleared_at IS NOT NULL;

CREATE POLICY "chat media upload member" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
    AND CASE WHEN (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN public.is_chat_member(((storage.foldername(name))[2])::uuid, (select auth.uid())) ELSE false END
  );
CREATE POLICY "chat media read member" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND CASE WHEN (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN public.is_chat_member(((storage.foldername(name))[2])::uuid, (select auth.uid())) ELSE false END
  );
CREATE POLICY "chat media delete own" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'chat-media' AND (storage.foldername(name))[1] = (select auth.uid())::text);