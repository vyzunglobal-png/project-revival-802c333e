ALTER TABLE public.vibe_feed ADD COLUMN show_on_profile boolean NOT NULL DEFAULT true;
UPDATE public.vibe_feed SET show_on_profile = false WHERE is_anonymous;
ALTER TABLE public.vibe_feed ADD CONSTRAINT vibe_feed_anon_not_on_profile CHECK (NOT (is_anonymous AND show_on_profile));
GRANT SELECT (show_on_profile) ON public.vibe_feed TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.profile_posts(_user_id uuid)
RETURNS TABLE(id uuid, body text, image_url text, video_url text, media_path text, media_bucket text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT p.id, p.body, p.image_url, p.video_url, p.media_path, p.media_bucket, p.created_at FROM public.vibe_feed p
  WHERE p.public_author_id = _user_id AND p.show_on_profile AND p.moderation_state <> 'removed' ORDER BY p.created_at DESC LIMIT 60
$$;
GRANT EXECUTE ON FUNCTION public.profile_posts(uuid) TO anon, authenticated, service_role;