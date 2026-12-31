ALTER TABLE public.campus_pins DROP CONSTRAINT IF EXISTS campus_pins_hint_price_cents_check;
UPDATE public.campus_pins SET hint_price_cents = 0 WHERE hint_price_cents IS NOT NULL AND hint_price_cents < 99;
ALTER TABLE public.campus_pins ADD CONSTRAINT campus_pins_hint_price_cents_check CHECK (hint_price_cents IN (0, 99));
COMMENT ON COLUMN public.campus_pins.hint_price_cents IS 'NULL = no hint, 0 = Free Teaser Hint (anyone can read), 99 = Locked Mystery Hint ($0.99 or 1 Hint Credit)';

ALTER TABLE public.unlocked_hints DROP CONSTRAINT IF EXISTS unlocked_hints_source_check;
ALTER TABLE public.unlocked_hints ADD CONSTRAINT unlocked_hints_source_check CHECK (source IN ('ad', 'payment', 'plan', 'credit'));

CREATE TABLE public.hint_credits (
  user_id uuid PRIMARY KEY,
  balance integer NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.hint_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hint_credits FROM anon, authenticated;
GRANT SELECT ON public.hint_credits TO authenticated;
CREATE POLICY "hint credits owner read" ON public.hint_credits FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

CREATE OR REPLACE FUNCTION public.save_campus_pin(_emoji text, _note text, _lat double precision, _lng double precision, _hint_price_cents integer DEFAULT NULL::integer, _hint text DEFAULT NULL::text, _pin_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  _me uuid := auth.uid();
  _pin uuid;
  _live integer;
  _limit integer;
  _text text := nullif(btrim(coalesce(_hint, '')), '');
  _price integer := CASE WHEN nullif(btrim(coalesce(_hint, '')), '') IS NULL THEN NULL WHEN coalesce(_hint_price_cents, 0) >= 99 THEN 99 ELSE 0 END;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(_me::text, 42));
  DELETE FROM public.campus_pins WHERE user_id = _me AND expires_at <= now();
  _limit := CASE WHEN public.active_plan(_me) = 'prime_creator' THEN 3 ELSE 1 END;
  IF _pin_id IS NOT NULL THEN
    SELECT id INTO _pin FROM public.campus_pins WHERE id = _pin_id AND user_id = _me;
    IF _pin IS NULL THEN RAISE EXCEPTION 'pin_not_found'; END IF;
  ELSE
    SELECT count(*) INTO _live FROM public.campus_pins WHERE user_id = _me;
    IF _live >= _limit THEN
      IF _limit > 1 THEN RAISE EXCEPTION 'pin_limit'; END IF;
      SELECT id INTO _pin FROM public.campus_pins WHERE user_id = _me ORDER BY created_at DESC LIMIT 1;
    END IF;
  END IF;
  IF _pin IS NULL THEN
    INSERT INTO public.campus_pins (user_id, emoji, note, lat, lng, hint_price_cents)
    VALUES (_me, _emoji, left(coalesce(_note, ''), 80), _lat, _lng, _price)
    RETURNING id INTO _pin;
  ELSE
    UPDATE public.campus_pins SET emoji = _emoji, note = left(coalesce(_note, ''), 80), lat = _lat, lng = _lng, hint_price_cents = _price WHERE id = _pin;
  END IF;
  IF _price IS NULL THEN
    DELETE FROM public.campus_pin_hints WHERE pin_id = _pin;
  ELSE
    INSERT INTO public.campus_pin_hints (pin_id, user_id, hint) VALUES (_pin, _me, left(_text, 120))
    ON CONFLICT (pin_id) DO UPDATE SET hint = EXCLUDED.hint, updated_at = now();
  END IF;
  RETURN _pin;
END $function$;

CREATE OR REPLACE FUNCTION public.reveal_pin_hint(_pin uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT h.hint FROM public.campus_pin_hints h JOIN public.campus_pins p ON p.id = h.pin_id
  WHERE h.pin_id = _pin AND p.expires_at > now()
    AND (p.hint_price_cents < 99
      OR p.user_id = (select auth.uid())
      OR EXISTS (SELECT 1 FROM public.unlocked_hints u WHERE u.viewer_id = (select auth.uid()) AND u.target_kind = 'pin' AND u.target_id = _pin
        AND u.source IN ('payment', 'credit')))
$function$;
REVOKE EXECUTE ON FUNCTION public.reveal_pin_hint(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.reveal_pin_hint(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.use_hint_credit(_pin uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _me uuid := auth.uid(); _left integer;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.campus_pins p JOIN public.campus_pin_hints h ON h.pin_id = p.id
                 WHERE p.id = _pin AND p.user_id <> _me AND p.expires_at > now() AND p.hint_price_cents >= 99) THEN
    RAISE EXCEPTION 'hint_not_locked';
  END IF;
  IF EXISTS (SELECT 1 FROM public.unlocked_hints u WHERE u.viewer_id = _me AND u.target_kind = 'pin' AND u.target_id = _pin AND u.source IN ('payment', 'credit')) THEN
    RETURN (SELECT coalesce((SELECT balance FROM public.hint_credits WHERE user_id = _me), 0));
  END IF;
  UPDATE public.hint_credits SET balance = balance - 1, updated_at = now() WHERE user_id = _me AND balance > 0 RETURNING balance INTO _left;
  IF _left IS NULL THEN RAISE EXCEPTION 'no_credits'; END IF;
  INSERT INTO public.unlocked_hints (viewer_id, target_kind, target_id, tier, source) VALUES (_me, 'pin', _pin, 1, 'credit')
  ON CONFLICT (viewer_id, target_kind, target_id, tier) DO UPDATE SET source = 'credit';
  RETURN _left;
END $function$;
REVOKE EXECUTE ON FUNCTION public.use_hint_credit(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.use_hint_credit(uuid) TO authenticated, service_role;