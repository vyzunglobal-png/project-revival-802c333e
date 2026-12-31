-- ===== Comment replies =====
ALTER TABLE public.post_comments ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.post_comments(id) ON DELETE CASCADE;
ALTER TABLE public.reel_comments ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.reel_comments(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS post_comments_parent_idx ON public.post_comments (parent_id);
CREATE INDEX IF NOT EXISTS reel_comments_parent_idx ON public.reel_comments (parent_id);

CREATE OR REPLACE FUNCTION public.guard_comment_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE _scope uuid; _root uuid; _found boolean;
BEGIN
  IF NEW.parent_id IS NULL THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'post_comments' THEN
    SELECT true, c.post_id, c.parent_id INTO _found, _scope, _root FROM public.post_comments c WHERE c.id = NEW.parent_id;
    IF _found IS NULL OR _scope <> NEW.post_id THEN RAISE EXCEPTION 'reply_target_missing' USING ERRCODE = 'P0001'; END IF;
  ELSE
    SELECT true, c.reel_id, c.parent_id INTO _found, _scope, _root FROM public.reel_comments c WHERE c.id = NEW.parent_id;
    IF _found IS NULL OR _scope <> NEW.reel_id THEN RAISE EXCEPTION 'reply_target_missing' USING ERRCODE = 'P0001'; END IF;
  END IF;
  -- Threads are one level deep: a reply to a reply joins the same thread.
  IF _root IS NOT NULL THEN NEW.parent_id := _root; END IF;
  RETURN NEW;
END $fn$;
REVOKE EXECUTE ON FUNCTION public.guard_comment_parent() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS post_comments_parent_guard ON public.post_comments;
CREATE TRIGGER post_comments_parent_guard BEFORE INSERT ON public.post_comments FOR EACH ROW EXECUTE FUNCTION public.guard_comment_parent();
DROP TRIGGER IF EXISTS reel_comments_parent_guard ON public.reel_comments;
CREATE TRIGGER reel_comments_parent_guard BEFORE INSERT ON public.reel_comments FOR EACH ROW EXECUTE FUNCTION public.guard_comment_parent();

-- ===== Comment likes =====
CREATE TABLE public.post_comment_likes (
  comment_id uuid NOT NULL REFERENCES public.post_comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
CREATE INDEX post_comment_likes_user_idx ON public.post_comment_likes (user_id);
GRANT SELECT, INSERT, DELETE ON public.post_comment_likes TO authenticated;
GRANT ALL ON public.post_comment_likes TO service_role;
ALTER TABLE public.post_comment_likes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "post comment likes read own" ON public.post_comment_likes FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "post comment likes insert own" ON public.post_comment_likes FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.post_comments c WHERE c.id = comment_id));
CREATE POLICY "post comment likes delete own" ON public.post_comment_likes FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE TABLE public.reel_comment_likes (
  comment_id uuid NOT NULL REFERENCES public.reel_comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
CREATE INDEX reel_comment_likes_user_idx ON public.reel_comment_likes (user_id);
GRANT SELECT, INSERT, DELETE ON public.reel_comment_likes TO authenticated;
GRANT ALL ON public.reel_comment_likes TO service_role;
ALTER TABLE public.reel_comment_likes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "reel comment likes read own" ON public.reel_comment_likes FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "reel comment likes insert own" ON public.reel_comment_likes FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.reel_comments c WHERE c.id = comment_id));
CREATE POLICY "reel comment likes delete own" ON public.reel_comment_likes FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

-- Totals only; who liked what stays private.
CREATE OR REPLACE FUNCTION public.comment_like_counts(_kind text, _ids uuid[])
RETURNS TABLE(comment_id uuid, likes bigint, mine boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
  SELECT l.comment_id, count(*)::bigint, coalesce(bool_or(l.user_id = auth.uid()), false)
  FROM public.post_comment_likes l WHERE _kind = 'post' AND l.comment_id = ANY(_ids[1:300]) GROUP BY l.comment_id
  UNION ALL
  SELECT l.comment_id, count(*)::bigint, coalesce(bool_or(l.user_id = auth.uid()), false)
  FROM public.reel_comment_likes l WHERE _kind = 'reel' AND l.comment_id = ANY(_ids[1:300]) GROUP BY l.comment_id
$fn$;
REVOKE EXECUTE ON FUNCTION public.comment_like_counts(text, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.comment_like_counts(text, uuid[]) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.post_comment_counts(_post_ids uuid[])
RETURNS TABLE(post_id uuid, comments bigint)
LANGUAGE sql STABLE SET search_path TO 'public' AS $fn$
  SELECT c.post_id, count(*)::bigint FROM public.post_comments c WHERE c.post_id = ANY(_post_ids) GROUP BY c.post_id
$fn$;
GRANT EXECUTE ON FUNCTION public.post_comment_counts(uuid[]) TO anon, authenticated, service_role;

-- ===== Search (runs with the caller's own access) =====
CREATE OR REPLACE FUNCTION public.search_reels(_q text, _tag_only boolean DEFAULT false)
RETURNS SETOF public.reels
LANGUAGE sql STABLE SET search_path TO 'public' AS $fn$
  WITH q AS (SELECT '%' || replace(replace(replace(lower(btrim(ltrim(btrim(_q), '#'))), '\', '\\'), '%', '\%'), '_', '\_') || '%' AS pat, length(btrim(ltrim(btrim(_q), '#'))) AS len)
  SELECT r.* FROM public.reels r, q
  WHERE q.len >= 1 AND q.len <= 60 AND r.is_published AND r.moderation_state = 'approved'
    AND (
      EXISTS (SELECT 1 FROM unnest(r.hashtags) h WHERE ltrim(lower(h), '#') LIKE q.pat)
      OR (NOT _tag_only AND (lower(r.caption) LIKE q.pat OR lower(coalesce(r.audio_label, '')) LIKE q.pat OR lower(coalesce(r.song_title, '')) LIKE q.pat OR lower(coalesce(r.artist_name, '')) LIKE q.pat OR lower(r.category) LIKE q.pat))
    )
  ORDER BY r.views_count DESC, r.created_at DESC
  LIMIT 30
$fn$;
GRANT EXECUTE ON FUNCTION public.search_reels(text, boolean) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.search_tags(_q text)
RETURNS TABLE(tag text, reels bigint)
LANGUAGE sql STABLE SET search_path TO 'public' AS $fn$
  WITH q AS (SELECT '%' || replace(replace(replace(lower(btrim(ltrim(btrim(_q), '#'))), '\', '\\'), '%', '\%'), '_', '\_') || '%' AS pat, length(btrim(ltrim(btrim(_q), '#'))) AS len)
  SELECT ltrim(lower(h), '#') AS tag, count(*)::bigint AS reels
  FROM public.reels r CROSS JOIN LATERAL unnest(r.hashtags) h, q
  WHERE q.len >= 1 AND q.len <= 60 AND r.is_published AND r.moderation_state = 'approved' AND ltrim(lower(h), '#') LIKE q.pat
  GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8
$fn$;
GRANT EXECUTE ON FUNCTION public.search_tags(text) TO anon, authenticated, service_role;

-- ===== Notifications: one clean entry per event, no stacking =====
CREATE OR REPLACE FUNCTION public.push_notification(_user uuid, _actor uuid, _category text, _title text, _body text, _payload jsonb, _key text, _cooldown interval)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE _id uuid; _at timestamptz; _data jsonb := coalesce(_payload, '{}'::jsonb) || jsonb_build_object('key', _key);
BEGIN
  IF _user IS NULL OR _user = _actor THEN RETURN; END IF;
  IF _actor IS NOT NULL AND EXISTS (SELECT 1 FROM public.user_restrictions r WHERE r.user_id = _user AND r.target_id = _actor AND r.kind = 'block') THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(_user::text || '|' || coalesce(_actor::text, '') || '|' || _category || '|' || _key, 7));
  SELECT n.id, n.created_at INTO _id, _at FROM public.notifications n
  WHERE n.user_id = _user AND n.actor_id IS NOT DISTINCT FROM _actor AND n.category = _category AND n.payload->>'key' = _key
    AND n.created_at > least(date_trunc('day', now()), now() - _cooldown)
  ORDER BY n.created_at DESC LIMIT 1;
  IF _id IS NULL THEN
    INSERT INTO public.notifications(user_id, actor_id, category, title, body, payload) VALUES (_user, _actor, _category, _title, _body, _data);
  ELSIF _at <= now() - _cooldown THEN
    -- Same person, same thing, same day: refresh the existing entry instead of adding another.
    UPDATE public.notifications SET title = _title, body = _body, payload = _data, is_read = false, created_at = now() WHERE id = _id;
  END IF;
END $fn$;
REVOKE EXECUTE ON FUNCTION public.push_notification(uuid, uuid, text, text, text, jsonb, text, interval) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_mentions(_actor uuid, _text text, _title text, _body text, _payload jsonb, _key text, _skip uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE _u uuid;
BEGIN
  IF _text IS NULL OR position('@' in _text) = 0 THEN RETURN; END IF;
  FOR _u IN
    SELECT p.id FROM public.profiles p
    WHERE p.username IN (
      SELECT DISTINCT unnest(ARRAY[lower(m[1]), rtrim(lower(m[1]), '.')])
      FROM regexp_matches(_text, '(?:^|[^A-Za-z0-9._@])@([A-Za-z0-9._]{2,30})', 'g') m)
      AND p.id <> ALL(coalesce(_skip, ARRAY[]::uuid[]))
    LIMIT 5
  LOOP
    PERFORM public.push_notification(_u, _actor, 'mention', _title, _body, _payload, _key, interval '15 minutes');
  END LOOP;
END $fn$;
REVOKE EXECUTE ON FUNCTION public.notify_mentions(uuid, text, text, text, jsonb, text, uuid[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_activity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE _actor text; _owner uuid; _parent uuid; _mutual boolean; _who uuid; _tag text;
BEGIN
  IF TG_TABLE_NAME = 'social_connections' THEN
    IF NEW.state <> 'active' THEN RETURN NEW; END IF;
    SELECT username INTO _actor FROM public.profiles WHERE id = NEW.follower_id;
    SELECT EXISTS (SELECT 1 FROM public.social_connections c WHERE c.follower_id = NEW.following_id AND c.following_id = NEW.follower_id AND c.state = 'active') INTO _mutual;
    IF _mutual THEN
      PERFORM public.push_notification(NEW.following_id, NEW.follower_id, 'viber', 'You vibe with each other 💜', '@' || coalesce(_actor,'someone') || ' vibes with you too', jsonb_build_object('username', _actor, 'kind', 'mutual'), 'mutual', interval '15 minutes');
    ELSE
      PERFORM public.push_notification(NEW.following_id, NEW.follower_id, 'viber', 'New Viber ✨', '@' || coalesce(_actor,'someone') || ' started vibing with you', jsonb_build_object('username', _actor, 'kind', 'vibing'), 'vibing', interval '15 minutes');
    END IF;
  ELSIF TG_TABLE_NAME = 'reel_reactions' THEN
    SELECT creator_id INTO _owner FROM public.reels WHERE id = NEW.reel_id;
    IF _owner IS NULL OR _owner = NEW.user_id THEN RETURN NEW; END IF;
    SELECT username INTO _actor FROM public.profiles WHERE id = NEW.user_id;
    PERFORM public.push_notification(_owner, NEW.user_id, 'reel_like', 'Reel liked ❤️', '@' || coalesce(_actor,'someone') || ' liked your Reel', jsonb_build_object('reel_id', NEW.reel_id, 'username', _actor), 'reel:' || NEW.reel_id, interval '15 minutes');
  ELSIF TG_TABLE_NAME = 'reel_comments' THEN
    SELECT creator_id INTO _owner FROM public.reels WHERE id = NEW.reel_id;
    SELECT username INTO _actor FROM public.profiles WHERE id = NEW.user_id;
    IF NEW.parent_id IS NOT NULL THEN
      SELECT user_id INTO _parent FROM public.reel_comments WHERE id = NEW.parent_id;
      PERFORM public.push_notification(_parent, NEW.user_id, 'comment_reply', 'New reply ↩️', '@' || coalesce(_actor,'someone') || ': ' || left(NEW.body, 80), jsonb_build_object('reel_id', NEW.reel_id, 'username', _actor), 'reel:' || NEW.reel_id, interval '0');
    END IF;
    IF _owner IS NOT NULL AND _owner IS DISTINCT FROM _parent THEN
      PERFORM public.push_notification(_owner, NEW.user_id, 'reel_comment', 'New comment 💭', '@' || coalesce(_actor,'someone') || ': ' || left(NEW.body, 80), jsonb_build_object('reel_id', NEW.reel_id, 'username', _actor), 'reel:' || NEW.reel_id, interval '0');
    END IF;
    PERFORM public.notify_mentions(NEW.user_id, NEW.body, 'You were mentioned 💬', '@' || coalesce(_actor,'someone') || ' mentioned you in a comment', jsonb_build_object('reel_id', NEW.reel_id, 'username', _actor), 'reel:' || NEW.reel_id, ARRAY[NEW.user_id, _owner, _parent]);
  ELSIF TG_TABLE_NAME = 'post_comments' THEN
    SELECT author_id INTO _owner FROM public.vibe_feed WHERE id = NEW.post_id;
    SELECT username INTO _actor FROM public.profiles WHERE id = NEW.user_id;
    IF NEW.parent_id IS NOT NULL THEN
      SELECT user_id INTO _parent FROM public.post_comments WHERE id = NEW.parent_id;
      PERFORM public.push_notification(_parent, NEW.user_id, 'comment_reply', 'New reply ↩️', '@' || coalesce(_actor,'someone') || ': ' || left(NEW.body, 80), jsonb_build_object('post_id', NEW.post_id, 'username', _actor), 'post:' || NEW.post_id, interval '0');
    END IF;
    IF _owner IS NOT NULL AND _owner IS DISTINCT FROM _parent THEN
      PERFORM public.push_notification(_owner, NEW.user_id, 'post_comment', 'New comment 💭', '@' || coalesce(_actor,'someone') || ': ' || left(NEW.body, 80), jsonb_build_object('post_id', NEW.post_id, 'username', _actor), 'post:' || NEW.post_id, interval '0');
    END IF;
    PERFORM public.notify_mentions(NEW.user_id, NEW.body, 'You were mentioned 💬', '@' || coalesce(_actor,'someone') || ' mentioned you in a comment', jsonb_build_object('post_id', NEW.post_id, 'username', _actor), 'post:' || NEW.post_id, ARRAY[NEW.user_id, _owner, _parent]);
  ELSIF TG_TABLE_NAME = 'vibe_feed' THEN
    IF NEW.moderation_state = 'removed' THEN RETURN NEW; END IF;
    IF NEW.is_anonymous THEN
      -- The author of an anonymous post is never attached to the notification.
      PERFORM public.notify_mentions(NULL, NEW.body, 'You were mentioned 💬', 'Someone mentioned you in a Vibe Feed post', jsonb_build_object('post_id', NEW.id), 'post:' || NEW.id, ARRAY[NEW.author_id]);
    ELSE
      SELECT username INTO _actor FROM public.profiles WHERE id = NEW.author_id;
      PERFORM public.notify_mentions(NEW.author_id, NEW.body, 'You were mentioned 💬', '@' || coalesce(_actor,'someone') || ' mentioned you in a post', jsonb_build_object('post_id', NEW.id, 'username', _actor), 'post:' || NEW.id, ARRAY[NEW.author_id]);
    END IF;
  ELSIF TG_TABLE_NAME = 'reels' THEN
    IF NOT (NEW.is_published AND NEW.moderation_state = 'approved' AND NEW.visibility <> 'private') THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND OLD.is_published AND OLD.moderation_state = 'approved' AND OLD.visibility <> 'private' AND OLD.tagged_usernames IS NOT DISTINCT FROM NEW.tagged_usernames THEN RETURN NEW; END IF;
    SELECT username INTO _actor FROM public.profiles WHERE id = NEW.creator_id;
    FOR _who IN SELECT p.id FROM public.profiles p WHERE p.username IN (SELECT ltrim(lower(t), '@') FROM unnest(NEW.tagged_usernames) t) AND p.id <> NEW.creator_id LIMIT 10 LOOP
      PERFORM public.push_notification(_who, NEW.creator_id, 'mention', 'You were tagged 🎬', '@' || coalesce(_actor,'someone') || ' tagged you in a Reel', jsonb_build_object('reel_id', NEW.id, 'username', _actor), 'reel:' || NEW.id, interval '15 minutes');
    END LOOP;
    PERFORM public.notify_mentions(NEW.creator_id, NEW.caption, 'You were mentioned 💬', '@' || coalesce(_actor,'someone') || ' mentioned you in a Reel', jsonb_build_object('reel_id', NEW.id, 'username', _actor), 'reel:' || NEW.id, ARRAY[NEW.creator_id]);
  ELSIF TG_TABLE_NAME = 'campus_pins' THEN
    IF TG_OP = 'UPDATE' AND OLD.note IS NOT DISTINCT FROM NEW.note THEN RETURN NEW; END IF;
    IF position('@' in NEW.note) = 0 THEN RETURN NEW; END IF;
    SELECT username INTO _actor FROM public.profiles WHERE id = NEW.user_id;
    FOR _who IN
      SELECT p.id FROM public.profiles p
      WHERE p.username IN (SELECT DISTINCT unnest(ARRAY[lower(m[1]), rtrim(lower(m[1]), '.')]) FROM regexp_matches(NEW.note, '(?:^|[^A-Za-z0-9._@])@([A-Za-z0-9._]{2,30})', 'g') m)
        AND p.id <> NEW.user_id
      LIMIT 5
    LOOP
      PERFORM public.push_notification(_who, NEW.user_id, 'map_pin', 'Tagged on the Campus Map 📍', '@' || coalesce(_actor,'someone') || ' tagged you on a map pin', jsonb_build_object('pin_id', NEW.id, 'username', _actor), 'pin:' || NEW.id, interval '15 minutes');
    END LOOP;
  ELSIF TG_TABLE_NAME = 'secret_messages' THEN
    INSERT INTO public.notifications(user_id, category, title, body, payload)
    VALUES (NEW.recipient_id, 'secret', 'New Secret drop 👻', 'Someone sent you an anonymous secret', '{}'::jsonb);
  END IF;
  RETURN NEW;
END $fn$;
REVOKE EXECUTE ON FUNCTION public.notify_activity() FROM PUBLIC, anon, authenticated;

-- Private messages stay in the inbox; they no longer create notifications.
DROP TRIGGER IF EXISTS chat_messages_notify ON public.chat_messages;
DELETE FROM public.notifications WHERE category = 'message';

DROP TRIGGER IF EXISTS post_comments_notify ON public.post_comments;
CREATE TRIGGER post_comments_notify AFTER INSERT ON public.post_comments FOR EACH ROW EXECUTE FUNCTION public.notify_activity();
DROP TRIGGER IF EXISTS vibe_feed_notify ON public.vibe_feed;
CREATE TRIGGER vibe_feed_notify AFTER INSERT ON public.vibe_feed FOR EACH ROW EXECUTE FUNCTION public.notify_activity();
DROP TRIGGER IF EXISTS reels_notify ON public.reels;
CREATE TRIGGER reels_notify AFTER INSERT OR UPDATE OF is_published, moderation_state, visibility, tagged_usernames ON public.reels FOR EACH ROW EXECUTE FUNCTION public.notify_activity();
DROP TRIGGER IF EXISTS campus_pins_notify ON public.campus_pins;
CREATE TRIGGER campus_pins_notify AFTER INSERT OR UPDATE OF note ON public.campus_pins FOR EACH ROW EXECUTE FUNCTION public.notify_activity();

CREATE INDEX IF NOT EXISTS notifications_dedupe_idx ON public.notifications (user_id, actor_id, category, created_at DESC);