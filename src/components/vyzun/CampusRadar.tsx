import { Bell, Crown, Gift, Lock, LocateFixed, Megaphone, MapPin, Navigation, Radio, Search, Sparkles, Store, Swords, LocateFixed as Recenter, Unlock, X, Zap } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import type { PaidAction } from "./PaidActionSheet";
import { ActionDialog } from "./ActionDialog";
import { useVyzunSession } from "@/hooks/use-vyzun-session";
import { supabase } from "@/integrations/supabase/client";
import { directionsUrl, isSpotLive, sponsoredSpotsKey, suggestUsernames, useSponsoredSpots, type SponsoredSpot, campusPinsKey, filterPins, findPinByUsername, hintCreditsKey, hintMode, hintCents, HINT_OPTIONS, useHintCredits, normalizePinLocation, parseMapSearch, PIN_EMOJIS, SEARCH_DEBOUNCE_MS, searchPlaces, useCampusPins, useFriendIds, useMyPinHints, useSpotlights, type CampusPin, type LatLng, type MapFilter, type PlaceResult } from "@/lib/campus-pins";
import { entitlementsKey, useEntitlements, usePublicPerks } from "@/lib/entitlements";
import { CAMPUS_TAKEOVER, HINT_CREDIT_PACKS, PIN_HINT, SPOTLIGHT_TIERS, SURPRISE_PACK, VIBE_BOOST, VIP_HALO, productPrice } from "@/lib/pricing";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ErrorBoundary } from "./ErrorBoundary";
import { VibeMap, type VibeMapHandle } from "./VibeMap";
import { cn } from "@/lib/utils";

function hoursLeft(expires: string) {
  const h = Math.max(0, (new Date(expires).getTime() - Date.now()) / 3_600_000);
  return h >= 1 ? `${Math.floor(h)}h left` : `${Math.max(1, Math.round(h * 60))}m left`;
}

const FILTERS: ReadonlyArray<readonly [MapFilter, string]> = [["all", "All"], ["friends", "Friends"], ["near", "Near Me"]];
const SPOT_PIN: PaidAction = { title: "Sponsored Café / Spot Pin", price: "$99/mo", description: "Make your glowing café or spot pin visible to everyone on the Vibe Map, with your offer for students nearby. It goes live only after a verified payment." };
const field = "w-full rounded-xl border border-glass-border bg-transparent px-3 py-2 text-sm outline-hidden";
const spotWhere = (label: string, at: LatLng) => label || `${at.lat.toFixed(5)}, ${at.lng.toFixed(5)}`;
type CafeForm = { name: string; offer: string; label: string; at: LatLng | null };
const VIP_GLOW: PaidAction = { title: VIP_HALO.name, price: productPrice(VIP_HALO), description: `${VIP_HALO.blurb} It switches on only after a verified payment.` };
const HALO_LABEL = `Add VIP Halo · ${productPrice(VIP_HALO)}`;
const TAKEOVER: PaidAction = { title: CAMPUS_TAKEOVER.name, price: productPrice(CAMPUS_TAKEOVER), description: "Replace the campus banner with your own message for one hour. It runs only after a verified payment." };
const boostRow = "flex w-full items-center gap-3 rounded-2xl border border-glass-border px-4 py-3 text-left tap active:tap-active";
const round = "h-9 w-9 rounded-full bg-background";
const mapPill = "vz-pill vz-pill-frost h-9 gap-1 px-2 text-[11px] tracking-tight";

export function CampusRadar({ onPay }: { onPay: (a: PaidAction) => void }) {
  const { session, profile } = useVyzunSession();
  const myId = session?.user.id;
  const cache = useQueryClient();
  const pins = useCampusPins();
  const friends = useFriendIds(myId);
  const map = useRef<VibeMapHandle>(null);
  const [filter, setFilter] = useState<MapFilter>("all");
  const [near, setNear] = useState<LatLng | null>(null);
  const [filterNote, setFilterNote] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<PlaceResult[]>([]);
  const [placeNote, setPlaceNote] = useState<string | null>(null);
  const search = useRef<{ timer?: ReturnType<typeof setTimeout>; run?: AbortController; done?: string; chosen?: string }>({});
  const [searchState, setSearchState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [searchNote, setSearchNote] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [placing, setPlacing] = useState<"pin" | "spot" | null>(null);
  // The pin being moved; null while adding a new one.
  const [editing, setEditing] = useState<CampusPin | null>(null);
  const [boost, setBoost] = useState(false);
  const [spotlight, setSpotlight] = useState(false);
  const [spotlightNote, setSpotlightNote] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockNote, setUnlockNote] = useState<string | null>(null);
  const plan = useEntitlements();
  const lit = useSpotlights();
  const [spot, setSpot] = useState<LatLng | null>(null);
  const [emoji, setEmoji] = useState<string>(PIN_EMOJIS[0]);
  const [note, setNote] = useState("");
  const [tier, setTier] = useState<number | null>(null);
  const [hint, setHint] = useState("");
  const [wantGlow, setWantGlow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<CampusPin | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const spots = useSponsoredSpots(myId);
  const mySpot = spots.data?.find(item => item.owner_id === myId);
  const [cafeOpen, setCafeOpen] = useState(false);
  const [cafe, setCafe] = useState<CafeForm>({ name: "", offer: "", label: "", at: null });
  const [cafeQuery, setCafeQuery] = useState("");
  const [cafePlaces, setCafePlaces] = useState<PlaceResult[]>([]);
  const [cafeSearch, setCafeSearch] = useState<"idle" | "loading" | "done" | "error">("idle");
  const cafeRun = useRef<AbortController | null>(null);
  const [cafeSaving, setCafeSaving] = useState(false);
  const [cafeError, setCafeError] = useState<string | null>(null);
  const [cafeId, setCafeId] = useState<string | null>(null);
  const shownCafe: SponsoredSpot | undefined = cafeId ? spots.data?.find(item => item.id === cafeId) : undefined;
  const all = pins.data;
  const myPins = useMemo(() => (all ?? []).filter(p => p.user_id === myId), [all, myId]);
  const mine = myPins[0];
  const canAddPin = myPins.length < plan.perks.pinLimit;
  const myHints = useMyPinHints(myId);
  const credits = useHintCredits(myId).data ?? 0;
  const owners = useMemo(() => [...new Set((all ?? []).map(p => p.user_id))], [all]);
  const publicPerks = usePublicPerks(owners);
  const noSpotlights = useMemo(() => new Set<string>(), []);
  const noPerks = useMemo(() => ({}), []);
  // A hint someone else left on the selected pin, shown once this viewer has unlocked it.
  const selectedHint = useQuery({
    queryKey: ["pin-hint", selected?.id, myId], enabled: !!selected && selected.user_id !== myId && selected.hint_price_cents != null && (!!myId || hintMode(selected.hint_price_cents) === "teaser"), staleTime: 60_000,
    queryFn: async () => (await supabase.rpc("reveal_pin_hint", { _pin: selected?.id ?? "" })).data ?? null,
  });

  // Pin views are sent in small batches, once per pin per visit, for the owner's Campus Analytics.
  const seen = useRef({ sent: new Set<string>(), queue: [] as string[], timer: undefined as ReturnType<typeof setTimeout> | undefined });
  const trackSeen = useCallback((ids: string[]) => {
    const state = seen.current;
    for (const id of ids) if (!state.sent.has(id)) { state.sent.add(id); state.queue.push(id); }
    if (!state.queue.length || state.timer) return;
    state.timer = setTimeout(() => {
      state.timer = undefined;
      const batch = state.queue.splice(0, 50);
      if (batch.length) void supabase.rpc("track_pin_events", { _views: batch }).then(() => undefined);
    }, 2000);
  }, []);
  useEffect(() => () => clearTimeout(seen.current.timer), []);
  const selectPin = useCallback((pin: CampusPin) => {
    setUnlockNote(null);
    setSelected(pin);
    if (pin.user_id !== myId && !pin.pending) void supabase.rpc("track_pin_events", { _tap: pin.id }).then(() => undefined);
  }, [myId]);

  const visible = useMemo(() => filterPins(all ?? [], filter, { ...(friends.data ? { friendIds: friends.data } : {}), near }), [all, filter, friends.data, near]);
  const parsed = useMemo(() => parseMapSearch(query), [query]);
  const placeQuery = parsed?.kind === "place" ? parsed.query : null;
  const typedUser = parsed?.kind === "user" ? parsed.username : null;
  const [userPrefix, setUserPrefix] = useState<string | null>(null);
  useEffect(() => { const timer = setTimeout(() => setUserPrefix(typedUser), SEARCH_DEBOUNCE_MS); return () => clearTimeout(timer); }, [typedUser]);
  const userHits = useQuery({ queryKey: ["map-user-suggest", userPrefix], enabled: !!userPrefix, staleTime: 60_000, queryFn: () => suggestUsernames(userPrefix ?? "") });

  function goToPlace(place: PlaceResult) {
    setOpen(false);
    // The name now in the box is a chosen result, not a new search; Enter again returns to this same place.
    search.current.chosen = place.name; search.current.done = place.name;
    setQuery(place.name); setPlaces([place]); setPlaceNote(null);
    map.current?.flyTo(place);
    map.current?.markPlace(place);
  }

  /** Looks a place up now; `fly` goes straight to the top match (Search button / Enter). */
  function lookUp(text: string, fly: boolean) {
    const state = search.current;
    clearTimeout(state.timer);
    state.run?.abort();
    const controller = new AbortController();
    state.run = controller;
    setSearchState("loading");
    searchPlaces(text, controller.signal)
      .then(found => {
        if (controller.signal.aborted) return;
        state.done = text;
        setPlaces(found.places); setPlaceNote(found.note ?? null); setSearchState("done");
        const top = found.places[0];
        if (fly && top) goToPlace(top);
      })
      .catch(() => { if (!controller.signal.aborted) { setPlaces([]); setPlaceNote(null); setSearchState("error"); } });
  }

  // Debounced worldwide place search; each new keystroke cancels the request before it.
  useEffect(() => {
    const state = search.current;
    if (placeQuery && placeQuery === state.chosen) return;
    delete state.chosen;
    state.run?.abort();
    if (!placeQuery) { setPlaces([]); setPlaceNote(null); setSearchState("idle"); return; }
    setSearchState("loading");
    state.timer = setTimeout(() => lookUp(placeQuery, false), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(state.timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeQuery]);
  useEffect(() => () => search.current.run?.abort(), []);

  async function goToUser(username: string) {
    setOpen(false);
    setSearchNote(null);
    const pin = all?.find(p => p.username?.toLowerCase() === username) ?? await findPinByUsername(username).catch(() => null);
    if (!pin) { setSearchNote(`@${username} isn't sharing a pin right now.`); return; }
    setFilter("all");
    map.current?.flyTo({ lat: pin.lat, lng: pin.lng, zoom: 17 });
    selectPin(pin);
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault();
    if (parsed?.kind === "user") { void goToUser(parsed.username); return; }
    if (!placeQuery) { if (query.trim()) setSearchNote("Type at least 2 letters of a school, village, town or city."); return; }
    setOpen(true);
    const top = places[0];
    if (searchState === "done" && search.current.done === placeQuery) { if (top) goToPlace(top); }
    else lookUp(placeQuery, true);
  }

  function clearSearch() {
    setQuery(""); setOpen(false); setSearchNote(null);
    map.current?.markPlace(null);
  }

  function chooseFilter(next: MapFilter) {
    setFilterNote(null);
    if (next === "friends" && !session) { setFilter("friends"); setFilterNote("Sign in to see pins from people you vibe with."); return; }
    if (next !== "near") { setFilter(next); return; }
    if (typeof navigator === "undefined" || !navigator.geolocation) { setFilterNote("This device can't share its location. Search for your school or town instead."); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Rounded to about 1 km and kept on this device only; it is never saved or shown to others.
        const here = { lat: Math.round(pos.coords.latitude * 100) / 100, lng: Math.round(pos.coords.longitude * 100) / 100 };
        setLocating(false); setNear(here); setFilter("near");
        map.current?.flyTo({ ...here, zoom: 13 });
      },
      () => { setLocating(false); setFilter("all"); setFilterNote("Location is off, so Near Me can't center the map. Allow location for this site, or search for your school or town."); },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  }

  /** Starts placing: a new pin when there is room for one, otherwise a move of the given (or latest) pin. */
  function startPinning(move?: CampusPin) {
    if (!session) { setNotice("Sign in to drop your pin on the Campus Map."); return; }
    setEditing(move ?? (canAddPin ? null : mine ?? null));
    setPlacing("pin");
    setNotice(null);
  }

  function pickSpot(at: LatLng) {
    if (placing === "spot") {
      setCafe(form => ({ ...form, at: normalizePinLocation(at.lat, at.lng), label: "" }));
      setPlacing(null); setCafeOpen(true);
      return;
    }
    setSpot(normalizePinLocation(at.lat, at.lng));
    setEmoji(editing?.emoji ?? PIN_EMOJIS[0]);
    setNote(editing?.note ?? "");
    setTier(editing?.hint_price_cents ?? null);
    setHint(editing ? myHints.data?.[editing.id] ?? "" : "");
    setWantGlow(false);
    setPlacing(null);
  }

  async function savePin() {
    if (!session || !spot) return;
    const price = tier !== null && hint.trim() ? tier : null;
    const hasHalo = !!editing?.glow || plan.perks.halo;
    const glowAfter = wantGlow && !hasHalo;
    setSaving(true);
    const previous = cache.getQueryData<CampusPin[]>(campusPinsKey);
    const optimistic: CampusPin = { id: editing?.id ?? crypto.randomUUID(), user_id: session.user.id, emoji, note: note.trim(), lat: spot.lat, lng: spot.lng, hint_price_cents: price, glow: editing?.glow ?? false, expires_at: new Date(Date.now() + plan.perks.pinHours * 3_600_000).toISOString(), username: profile?.username, avatar_url: profile?.avatar_url ?? null, pending: true };
    cache.setQueryData<CampusPin[]>(campusPinsKey, prev => [optimistic, ...(prev ?? []).filter(p => p.id !== optimistic.id && (plan.perks.pinLimit > 1 || p.user_id !== session.user.id))]);
    setSpot(null);
    const { error } = await supabase.rpc("save_campus_pin", { _emoji: emoji, _note: note.trim().slice(0, 80), _lat: spot.lat, _lng: spot.lng, ...(price !== null ? { _hint_price_cents: price, _hint: hint.trim().slice(0, 120) } : {}), ...(editing ? { _pin_id: editing.id } : {}) });
    setSaving(false); setEditing(null);
    if (error) {
      cache.setQueryData(campusPinsKey, previous);
      setNotice(error.message.includes("pin_limit") ? `You already have ${plan.perks.pinLimit} active ${plan.perks.pinLimit === 1 ? "pin" : "pins"}. Move or remove one first.` : "Your pin couldn't be saved. Try again.");
      void cache.invalidateQueries({ queryKey: campusPinsKey });
      return;
    }
    void cache.invalidateQueries({ queryKey: campusPinsKey });
    void cache.invalidateQueries({ queryKey: ["my-pin-hint"] });
    if (glowAfter) onPay(VIP_GLOW);
  }

  /** Platinum Creator perk: spotlight one of my pins for 24 hours, once a month. The server checks the plan and the credit. */
  async function spendSpotlightCredit(pin: CampusPin) {
    setSpotlightNote(null);
    const { error } = await supabase.rpc("use_spotlight_credit", { _pin: pin.id });
    if (error) { setSpotlightNote(error.message.includes("credit_used") ? "This month's Spotlight credit is already used." : "The Spotlight couldn't start. Try again."); return; }
    setSpotlightNote("Your pin is in the Campus Spotlight for 24 hours.");
    void cache.invalidateQueries({ queryKey: ["campus-spotlights"] });
    void cache.invalidateQueries({ queryKey: entitlementsKey(myId) });
  }

  /** Spend one Hint Credit on a Locked Mystery Hint. The server checks the pin, takes the credit and records the unlock. */
  async function useCredit(pin: CampusPin) {
    setUnlocking(true); setUnlockNote(null);
    const { error } = await supabase.rpc("use_hint_credit", { _pin: pin.id });
    setUnlocking(false);
    void cache.invalidateQueries({ queryKey: hintCreditsKey(myId) });
    if (error) { setUnlockNote(error.message.includes("no_credits") ? "You have no Hint Credits left." : "The hint couldn't be unlocked. No credit was used. Try again."); return; }
    void selectedHint.refetch();
  }

  async function removePin(pin: CampusPin) {
    const previous = cache.getQueryData<CampusPin[]>(campusPinsKey);
    cache.setQueryData<CampusPin[]>(campusPinsKey, prev => (prev ?? []).filter(p => p.id !== pin.id));
    setSelected(null);
    const { error } = await supabase.from("campus_pins").delete().eq("id", pin.id);
    if (error) { cache.setQueryData(campusPinsKey, previous); setNotice("Couldn't remove your pin."); }
  }

  function openCafe() {
    if (!session) { setNotice("Sign in to claim a café or spot pin on the map."); return; }
    setCafe(mySpot ? { name: mySpot.name, offer: mySpot.offer, label: mySpot.place_label, at: { lat: mySpot.lat, lng: mySpot.lng } } : { name: "", offer: "", label: "", at: null });
    setCafeQuery(""); setCafePlaces([]); setCafeSearch("idle"); setCafeError(null); setCafeOpen(true);
  }

  function findCafePlace(e: FormEvent) {
    e.preventDefault(); e.stopPropagation();
    const text = cafeQuery.trim();
    if (text.length < 2) return;
    cafeRun.current?.abort();
    const controller = new AbortController();
    cafeRun.current = controller;
    setCafeSearch("loading");
    searchPlaces(text, controller.signal)
      .then(found => { if (!controller.signal.aborted) { setCafePlaces(found.places.slice(0, 5)); setCafeSearch("done"); } })
      .catch(() => { if (!controller.signal.aborted) { setCafePlaces([]); setCafeSearch("error"); } });
  }

  function chooseCafePlace(place: PlaceResult) {
    setCafe(form => ({ ...form, at: normalizePinLocation(place.lat, place.lng), label: [place.name, place.detail].filter(Boolean).join(", ").slice(0, 160) }));
    setCafePlaces([]); setCafeSearch("idle");
  }

  async function saveCafe() {
    const at = cafe.at, name = cafe.name.trim();
    if (!session || !at || name.length < 2) return;
    setCafeSaving(true); setCafeError(null);
    const { data, error } = await supabase.rpc("save_sponsored_spot", { _name: name.slice(0, 60), _offer: cafe.offer.trim().slice(0, 120), _place_label: cafe.label.slice(0, 160), _lat: at.lat, _lng: at.lng });
    if (error || !data) { setCafeSaving(false); setCafeError("Your café pin couldn't be saved. Try again."); return; }
    await cache.refetchQueries({ queryKey: sponsoredSpotsKey });
    setCafeSaving(false); setCafeOpen(false);
    map.current?.flyTo({ ...at, zoom: 17 });
    setCafeId(data);
  }

  async function removeCafe(spotPin: SponsoredSpot) {
    setCafeId(null);
    const { error } = await supabase.from("sponsored_spots").delete().eq("id", spotPin.id);
    if (error) setNotice("Couldn't remove your café pin.");
    void cache.invalidateQueries({ queryKey: sponsoredSpotsKey });
  }

  function pay(action: PaidAction) {
    setSelected(null);
    onPay(action);
  }

  const showResults = open && (parsed?.kind === "user" || searchState !== "idle");

  return (
    <section className="space-y-3">
      <button
        onClick={() =>
          onPay({
            title: "Inter-Campus Battle Pass",
            price: "$1.99",
            description: "Join an inter-campus Aura event. Participation activates only after verified payment; no global individual leaderboard.",
          })
        }
        className="glass-card flex w-full items-center gap-3 px-4 py-3 text-left tap active:tap-active"
      >
        <Swords className="h-5 w-5 shrink-0 text-magenta" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Inter-Campus Battle Pass</span>
          <span className="text-xs text-muted-foreground">Join your campus rivalry for $1.99</span>
        </span>
        <span className="rounded-full bg-gradient-vyzun px-2.5 py-1 text-[11px] font-bold text-primary-foreground">JOIN</span>
      </button>

      <button onClick={() => { setSpotlightNote(null); setSpotlight(true); }} className="glass-card flex w-full items-center gap-3 px-4 py-3 text-left tap active:tap-active">
        <Crown className="h-5 w-5 shrink-0 text-gold" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Daily Campus Spotlight</span>
          <span className="text-xs text-muted-foreground">Fixed prices from $49/day · no bidding</span>
        </span>
        <span className="rounded-full bg-gradient-gold px-2.5 py-1 text-[11px] font-bold text-background">VIEW</span>
      </button>

      <div className="relative z-20">
        <form role="search" onSubmit={submitSearch} className="neon-search flex items-center gap-2 pl-4 pr-1.5">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            value={query}
            onChange={e => { setQuery(e.target.value); setOpen(true); setSearchNote(null); }}
            onFocus={() => setOpen(true)}
            type="search" enterKeyHint="search" autoComplete="off" maxLength={120}
            placeholder="School, village, city or @username"
            aria-label="Search the map"
            className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-hidden placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
          />
          {query && <button type="button" aria-label="Clear search" onClick={clearSearch} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted-foreground"><X className="h-4 w-4" /></button>}
          <button type="submit" className="shrink-0 rounded-full bg-gradient-vyzun px-3.5 py-1.5 text-xs font-bold text-primary-foreground tap active:tap-active">Search</button>
        </form>
        {showResults && (
          <div className="absolute inset-x-0 top-full mt-1 max-h-64 overflow-y-auto rounded-2xl border border-glass-border bg-background p-1 shadow-lg">
            {parsed?.kind === "user" && <button type="button" onClick={() => void goToUser(parsed.username)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-muted"><MapPin className="h-4 w-4 shrink-0 text-cyan" />Jump to @{parsed.username}'s pin</button>}
            {parsed?.kind === "user" && (userHits.data ?? []).filter(name => name.toLowerCase() !== parsed.username).map(name => (
              <button key={name} type="button" onClick={() => { setQuery(`@${name}`); void goToUser(name.toLowerCase()); }} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-muted"><span className="font-semibold">@{name}</span></button>
            ))}
            {parsed?.kind === "place" && searchState === "loading" && <p role="status" className="px-3 py-2.5 text-sm text-muted-foreground">Searching…</p>}
            {parsed?.kind === "place" && searchState === "error" && (
              <div role="alert" className="space-y-2 px-3 py-2.5 text-sm text-muted-foreground">
                <p>Search isn't reachable right now. Check your connection and try again.</p>
                <Button type="button" size="sm" variant="outline" onClick={() => lookUp(parsed.query, false)}>Try again</Button>
              </div>
            )}
            {parsed?.kind === "place" && searchState === "done" && places.length === 0 && (
              <div role="status" className="space-y-1.5 px-3 py-2.5 text-sm">
                <p className="font-semibold">No place found for "{parsed.query}".</p>
                <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                  <li>Try another spelling, or the English spelling.</li>
                  <li>Add the city or state, like "Westwood, Los Angeles".</li>
                  <li>For a small school or shop, search its street, village or town, then zoom in.</li>
                </ul>
                <Button type="button" size="sm" variant="outline" onClick={() => lookUp(parsed.query, false)}>Try again</Button>
              </div>
            )}
            {parsed?.kind === "place" && searchState === "done" && placeNote && <p role="status" className="px-3 py-2 text-xs text-muted-foreground">{placeNote}</p>}
            {parsed?.kind === "place" && searchState === "done" && places.map(place => (
              <button key={place.id} type="button" onClick={() => goToPlace(place)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 rounded-xl px-3 py-2 text-left hover:bg-muted">
                <span className="truncate text-sm font-semibold">{place.name}</span>
                <span className="rounded-full border border-glass-border px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">{place.kind}</span>
                {place.detail && <span className="col-span-2 truncate text-xs text-muted-foreground">{place.detail}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      {searchNote && <p role="status" className="px-1 text-xs text-muted-foreground">{searchNote}</p>}

      <div className="flex flex-wrap gap-2">
        <div className="flex gap-2" role="group" aria-label="Filter pins">
          {FILTERS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={filter === value} disabled={value === "near" && locating} onClick={() => chooseFilter(value)}
              className={cn("glass-surface flex h-9 items-center gap-1 rounded-full px-3.5 text-xs font-semibold text-muted-foreground", filter === value && "bg-gradient-vyzun text-primary-foreground")}>
              {value === "near" && <LocateFixed className="h-3.5 w-3.5" />}{value === "near" && locating ? "Locating…" : label}
            </button>
          ))}
        </div>
      </div>
      {filterNote && <p role="status" className="px-1 text-xs text-muted-foreground">{filterNote}</p>}

      <div className={cn("relative isolate h-[65dvh] min-h-[460px] overflow-hidden rounded-3xl border border-glass-border bg-background", placing && "ring-2 ring-cyan")}>
        <ErrorBoundary label="The map" className="absolute inset-0 z-[1] grid place-content-center gap-3 bg-background p-6 text-center">
          <VibeMap ref={map} pins={visible} spots={spots.data ?? []} perks={publicPerks.data ?? noPerks} spotlights={lit.data ?? noSpotlights} myId={myId} placing={placing !== null} onPick={pickSpot} onSelect={selectPin} onSpot={item => setCafeId(item.id)} onSeen={trackSeen} />
        </ErrorBoundary>

        {/* Boost sits on the map, level with Recenter; plain until its sheet is open. */}
        {!placing && <button type="button" aria-haspopup="dialog" aria-pressed={boost} onClick={() => setBoost(true)}
          className={cn("absolute left-3 top-3 z-10 flex h-9 items-center gap-1 rounded-full border border-input bg-background px-3 text-xs font-semibold text-foreground active:scale-95", boost && "border-transparent bg-gradient-vyzun text-primary-foreground shadow-[var(--glow-cyan)]")}>
          <Zap className="h-3.5 w-3.5" />Boost
        </button>}
        {/* Pinch, scroll and drag move the map; Recenter returns to the starting view. */}
        <Button variant="outline" size="icon" aria-label="Recenter map" title="Recenter map" onClick={() => map.current?.reset()} className={cn(round, "absolute right-3 top-3 z-10")}><Recenter className="h-4 w-4" /></Button>

        {placing && <p role="status" className="absolute inset-x-14 top-3 z-10 rounded-xl bg-background px-3 py-2 text-center text-xs font-semibold">{placing === "spot" ? "Tap the map where your café or spot is" : editing ? "Tap the new spot for your pin" : "Tap any spot to drop your pin"} · <button className="text-cyan underline" onClick={() => { if (placing === "spot") setCafeOpen(true); setPlacing(null); setEditing(null); }}>Cancel</button></p>}
        {pins.isSuccess && <span className="absolute bottom-16 left-3 z-10 rounded-full bg-background px-2.5 py-1 text-[10px] font-semibold">● Live · {visible.length} {visible.length === 1 ? "pin" : "pins"}</span>}
        {pins.isError && <span role="alert" className="absolute bottom-16 left-3 z-10 rounded-full bg-background px-2.5 py-1 text-[10px] font-semibold">Pins couldn't load · <button className="text-cyan underline" onClick={() => void pins.refetch()}>Retry</button></span>}

        <button onClick={() => startPinning()} className="vz-pill absolute bottom-3 left-1/2 z-10 -translate-x-1/2 bg-gradient-vyzun px-5 text-primary-foreground">
          <MapPin className="h-4 w-4" /> {!mine ? "Pin Yours" : canAddPin ? `Add Pin ${myPins.length + 1}/${plan.perks.pinLimit}` : "Move Pin"} · Free
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Vibe actions">
        <button type="button" onClick={() => onPay({ title: SURPRISE_PACK.name, price: productPrice(SURPRISE_PACK), description: SURPRISE_PACK.blurb })} className={cn(mapPill, "w-full min-w-0")}><Gift className="h-3 w-3 shrink-0 text-magenta" />Surprise Vibe</button>
        <button type="button" onClick={() => onPay({ title: VIBE_BOOST.name, price: productPrice(VIBE_BOOST), description: `${VIBE_BOOST.blurb} Delivered only after a verified payment.` })} className={cn(mapPill, "w-full min-w-0")}><Sparkles className="h-3 w-3 shrink-0 text-magenta" />Vibe Boost · {productPrice(VIBE_BOOST)}</button>
      </div>
      <ActionDialog title={spot ? (editing ? "Move your pin" : "Drop your pin") : null} description={`Visible to everyone on the Campus Map for ${plan.perks.pinHours} hours.`} onClose={() => { setSpot(null); setEditing(null); }}>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Pin emoji">
          {PIN_EMOJIS.map(e => <Button key={e} type="button" variant={emoji === e ? "default" : "outline"} size="icon" aria-pressed={emoji === e} onClick={() => setEmoji(e)}>{e}</Button>)}
        </div>
        <input value={note} onChange={e => setNote(e.target.value)} maxLength={80} placeholder="Add a short note (optional)" aria-label="Pin note" className="w-full rounded-xl border border-glass-border bg-transparent px-3 py-2 text-sm outline-hidden" />
        <div className="space-y-2">
          <p className="text-xs font-semibold">Hint on your pin</p>
          <div className="grid gap-2" role="radiogroup" aria-label="Hint type">
            {HINT_OPTIONS.map(option => {
              const on = hintMode(tier) === option.mode;
              return (
                <button key={option.mode} type="button" role="radio" aria-checked={on} onClick={() => setTier(hintCents(option.mode))} className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl border px-3 py-2 text-left tap active:tap-active", on ? "border-cyan bg-cyan/10" : "border-glass-border")}>
                  <span className="min-w-0"><span className="block text-sm font-semibold">{option.label}</span><span className="block text-xs text-muted-foreground">{option.note}</span></span>
                  <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", option.tag === "Paid" ? "border-gold/60 text-gold" : "border-emerald/60 text-emerald")}>{option.tag}</span>
                </button>
              );
            })}
          </div>
          {tier !== null && <input value={hint} onChange={e => setHint(e.target.value)} maxLength={120} placeholder={hintMode(tier) === "locked" ? "Your locked hint" : "Your teaser hint"} aria-label="Hint text" className="w-full rounded-xl border border-glass-border bg-transparent px-3 py-2 text-sm outline-hidden" />}
        </div>
        {editing?.glow || plan.perks.halo
          ? <p className="flex items-center gap-1.5 text-xs font-semibold text-gold"><Sparkles className="h-3.5 w-3.5" />VIP Halo is active on your pin</p>
          : <label className="flex items-center gap-2 rounded-xl border border-gold/50 px-3 py-2 text-sm font-semibold"><input type="checkbox" checked={wantGlow} onChange={e => setWantGlow(e.target.checked)} className="h-4 w-4 accent-[var(--vz-gold)]" /><Sparkles className="h-4 w-4 text-gold" /><span className="min-w-0"><span className="block">{HALO_LABEL}</span><span className="block text-xs font-normal text-muted-foreground">Glowing halo ring + priority visibility. App feature, no user payouts.</span></span></label>}
        <Button className="bg-gradient-vyzun" disabled={saving || (tier !== null && !hint.trim())} onClick={() => void savePin()}><MapPin />{saving ? "Pinning…" : "Drop pin"}</Button>
      </ActionDialog>
      <ActionDialog title={selected ? `${selected.emoji} @${selected.username ?? "viber"}` : null} description={selected ? `${selected.note || "Dropped a pin here."} · ${hoursLeft(selected.expires_at)}` : undefined} onClose={() => setSelected(null)}>
        {selected && (selected.user_id === myId
          ? <>
              {selected.hint_price_cents != null && <p className="text-sm text-muted-foreground">{hintMode(selected.hint_price_cents) === "teaser" ? "Your Free Teaser Hint" : `Your Locked Mystery Hint (${productPrice(PIN_HINT)} to unlock)`}: <span className="font-semibold text-foreground">{myHints.data?.[selected.id] || "…"}</span></p>}
              {selected.glow || plan.perks.halo ? <p className="flex items-center gap-1.5 text-xs font-semibold text-gold"><Sparkles className="h-3.5 w-3.5" />VIP Halo is active</p> : <Button variant="outline" className="border-gold/60" onClick={() => pay(VIP_GLOW)}><Sparkles className="text-gold" />{HALO_LABEL}</Button>}
              {plan.perks.spotlightCredit && (lit.data?.has(selected.id)
                ? <p className="flex items-center gap-1.5 text-xs font-semibold text-gold"><Crown className="h-3.5 w-3.5" />In the Campus Spotlight</p>
                : <Button variant="outline" className="border-gold/60" disabled={plan.spotlightUsed} onClick={() => void spendSpotlightCredit(selected)}><Crown className="text-gold" />{plan.spotlightUsed ? "Spotlight credit used this month" : "Use my monthly Spotlight credit"}</Button>)}
              {spotlightNote && <p role="status" className="text-xs text-muted-foreground">{spotlightNote}</p>}
              <div className="grid grid-cols-2 gap-2"><Button variant="outline" onClick={() => { const pin = selected; setSelected(null); startPinning(pin); }}>Move pin</Button><Button variant="outline" className="border-destructive/60 text-destructive" onClick={() => void removePin(selected)}>Remove pin</Button></div>
            </>
          : <>
              {selected.hint_price_cents != null && (selectedHint.data
                ? <p className="flex items-start gap-2 rounded-xl border border-glass-border px-3 py-2 text-sm"><Unlock className="mt-0.5 h-4 w-4 shrink-0 text-emerald" /><span className="min-w-0 break-words"><span className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{hintMode(selected.hint_price_cents) === "teaser" ? "Free Teaser Hint" : "Mystery Hint unlocked"}</span>{selectedHint.data}</span></p>
                : hintMode(selected.hint_price_cents) === "locked" && !selectedHint.isLoading && (
                  <div className="space-y-2 rounded-xl border border-glass-border p-3">
                    <p className="flex items-center gap-2 text-sm font-semibold"><Lock className="h-4 w-4 shrink-0 text-gold" />Locked Mystery Hint</p>
                    {!session
                      ? <p className="text-xs text-muted-foreground">Sign in to unlock hints.</p>
                      : <>
                          {credits > 0
                            ? <Button className="w-full bg-gradient-vyzun" disabled={unlocking} onClick={() => void useCredit(selected)}><Unlock />{unlocking ? "Unlocking…" : "Use 1 Hint Credit"}</Button>
                            : <Button className="w-full bg-gradient-vyzun" onClick={() => pay({ title: "Unlock Hint", price: productPrice(PIN_HINT), description: `See the Locked Mystery Hint @${selected.username ?? "viber"} left on this pin. App feature only, no user payouts. It unlocks only after a verified payment.` })}><Unlock />Unlock Hint · {productPrice(PIN_HINT)}</Button>}
                          <p className="text-xs text-muted-foreground">{credits > 0 ? `You have ${credits} Hint ${credits === 1 ? "Credit" : "Credits"}.` : "Or save with a bundle of Hint Credits:"}</p>
                          <div className="grid grid-cols-2 gap-2">
                            {HINT_CREDIT_PACKS.map((pack, i) => <Button key={pack.id} variant="outline" className="h-auto whitespace-normal px-2 py-2 text-xs" onClick={() => pay({ title: pack.name, price: productPrice(pack), description: `${pack.blurb} Credits are added only after a verified payment.` })}>{i === 0 ? "Get " : ""}{pack.name} · {productPrice(pack)}</Button>)}
                          </div>
                          {unlockNote && <p role="alert" className="text-xs font-semibold text-destructive">{unlockNote}</p>}
                        </>}
                  </div>
                ))}
              {selected.username && <div className="grid grid-cols-2 gap-2"><Button asChild variant="outline"><Link to="/profile" search={{ u: selected.username }}>View profile</Link></Button><Button asChild className="bg-gradient-secret"><Link to="/messages" search={{ to: selected.username }}>Message</Link></Button></div>}
            </>)}
      </ActionDialog>
      <ActionDialog title={spotlight ? "Daily Campus Spotlight" : null} description="Your pin is highlighted on the Campus Map for one day. Three fixed prices — nobody bids." onClose={() => setSpotlight(false)}>
        {SPOTLIGHT_TIERS.map(item => (
          <button key={item.id} type="button" className={boostRow} onClick={() => { setSpotlight(false); onPay({ title: item.name, price: productPrice(item), description: `${item.blurb} It starts only after a verified payment.` }); }}>
            <Crown className="h-5 w-5 shrink-0 text-gold" />
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.name.replace("Daily Campus Spotlight · ", "")}</span><span className="block text-xs text-muted-foreground">{item.blurb}</span></span>
            <span className="shrink-0 text-sm font-bold">{productPrice(item)}</span>
          </button>
        ))}
        {plan.perks.spotlightCredit && <p className="text-xs text-muted-foreground">Platinum Creator: {plan.spotlightUsed ? "this month's Spotlight credit is used." : "you have one Spotlight credit this month. Tap one of your pins to use it."}</p>}
      </ActionDialog>
      <Sheet open={boost} onOpenChange={setBoost}>
        <SheetContent side="bottom" className="vz-modal-surface mx-auto max-w-lg rounded-t-3xl pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
          <SheetHeader><SheetTitle className="flex items-center gap-2"><Zap className="h-5 w-5 text-cyan" />Boost</SheetTitle><SheetDescription>Stand out on the Campus Map. Each boost starts only after a verified payment.</SheetDescription></SheetHeader>
          <div className="mt-4 grid gap-2">
            <button type="button" className={boostRow} onClick={() => { setBoost(false); onPay(TAKEOVER); }}><Radio className="h-5 w-5 shrink-0 text-magenta" /><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Campus Takeover</span><span className="block text-xs text-muted-foreground">Your message on the campus banner for one hour</span></span><span className="shrink-0 text-sm font-bold">$199/hr</span></button>
            <button type="button" className={boostRow} onClick={() => { setBoost(false); onPay(VIP_GLOW); }}><Sparkles className="h-5 w-5 shrink-0 text-gold" /><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">VIP Halo</span><span className="block text-xs text-muted-foreground">{plan.perks.halo ? "Included in your Platinum plan" : "Glowing halo ring + priority visibility"}</span></span><span className="shrink-0 text-sm font-bold">{productPrice(VIP_HALO)}</span></button>
            <button type="button" className={boostRow} onClick={() => { setBoost(false); openCafe(); }}><Store className="h-5 w-5 shrink-0 text-emerald" /><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Advertise Your Café / Spot</span><span className="block text-xs text-muted-foreground">A gold pin with your student offer</span></span><span className="shrink-0 text-sm font-bold">$99/mo</span></button>
          </div>
        </SheetContent>
      </Sheet>
      <ActionDialog title={cafeOpen ? "Claim Your Café / Spot Pin ($99/mo)" : null} description="Your pin shows to you as a preview first. It goes live for everyone after the $99/mo payment." onClose={() => setCafeOpen(false)}>
        <input value={cafe.name} onChange={e => setCafe(form => ({ ...form, name: e.target.value }))} maxLength={60} placeholder="Café / Spot name" aria-label="Café or spot name" className={field} />
        <input value={cafe.offer} onChange={e => setCafe(form => ({ ...form, offer: e.target.value }))} maxLength={120} placeholder="Tagline or student offer (optional)" aria-label="Tagline or student offer" className={field} />
        <div className="space-y-2">
          <p className="text-xs font-semibold">Location</p>
          <form onSubmit={findCafePlace} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <input value={cafeQuery} onChange={e => setCafeQuery(e.target.value)} type="search" autoComplete="off" maxLength={120} placeholder="Search street, area or town" aria-label="Search café location" className={field} />
            <Button type="submit" variant="outline" disabled={cafeQuery.trim().length < 2 || cafeSearch === "loading"}>{cafeSearch === "loading" ? "Finding…" : "Find"}</Button>
          </form>
          {cafeSearch === "error" && <p role="alert" className="text-xs text-muted-foreground">Search isn't reachable right now. Tap the spot on the map instead.</p>}
          {cafeSearch === "done" && cafePlaces.length === 0 && <p role="status" className="text-xs text-muted-foreground">No place found. Try another spelling, or tap the spot on the map.</p>}
          {cafePlaces.map(place => (
            <button key={place.id} type="button" onClick={() => chooseCafePlace(place)} className="block w-full rounded-xl border border-glass-border px-3 py-2 text-left hover:bg-muted">
              <span className="block truncate text-sm font-semibold">{place.name}</span>
              {place.detail && <span className="block truncate text-xs text-muted-foreground">{place.detail}</span>}
            </button>
          ))}
          <Button type="button" variant="outline" className="w-full" onClick={() => { setCafeOpen(false); setPlacing("spot"); }}><MapPin />Tap the spot on the map</Button>
          <p role="status" className="text-xs text-muted-foreground">{cafe.at ? <>Pin location: <span className="font-semibold text-foreground">{spotWhere(cafe.label, cafe.at)}</span></> : "No location chosen yet."}</p>
        </div>
        {cafeError && <p role="alert" className="text-xs font-semibold text-destructive">{cafeError}</p>}
        <Button className="bg-gradient-gold text-background" disabled={cafeSaving || !cafe.at || cafe.name.trim().length < 2} onClick={() => void saveCafe()}><Store />{cafeSaving ? "Saving…" : mySpot ? "Update preview pin" : "Place preview pin"}</Button>
      </ActionDialog>
      <ActionDialog title={shownCafe ? `☕ ${shownCafe.name}` : null} description={shownCafe ? (isSpotLive(shownCafe) ? "Sponsored café / spot" : "Preview · not visible to others until the $99/mo payment is made") : undefined} onClose={() => setCafeId(null)}>
        {shownCafe && <>
          {shownCafe.offer && <p className="rounded-xl border border-gold/50 px-3 py-2 text-sm font-semibold">{shownCafe.offer}</p>}
          <p className="flex items-start gap-1.5 text-sm text-muted-foreground"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold" /><span className="min-w-0 break-words">{spotWhere(shownCafe.place_label, shownCafe)}</span></p>
          <Button asChild className="bg-gradient-gold text-background"><a href={directionsUrl(shownCafe)} target="_blank" rel="noreferrer"><Navigation />Claim Offer / Directions</a></Button>
          {shownCafe.owner_id === myId && <>
            {!isSpotLive(shownCafe) && <Button className="bg-gradient-vyzun" onClick={() => { setCafeId(null); onPay(SPOT_PIN); }}>Activate for everyone · $99/mo</Button>}
            <div className="grid grid-cols-2 gap-2"><Button variant="outline" onClick={() => { setCafeId(null); openCafe(); }}>Edit</Button><Button variant="outline" className="border-destructive/60 text-destructive" onClick={() => void removeCafe(shownCafe)}>Remove</Button></div>
          </>}
        </>}
      </ActionDialog>
      <ActionDialog title={notice ? "Campus Map" : null} description={notice ?? undefined} onClose={() => setNotice(null)} />

      <button
        onClick={() =>
          onPay({
            title: "Mega Blast",
            price: "$49.99",
            description: "Send one moderated message as a notification to up to 5,000 students on your campus who allow campus alerts.",
          })
        }
        className="glass-card flex w-full items-center gap-3 px-4 py-3 text-left tap active:tap-active"
      >
        <Megaphone className="h-5 w-5 shrink-0 text-cyan" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Mega Blast</span>
          <span className="text-xs text-muted-foreground">Up to 5,000 opted-in campus alerts</span>
        </span>
        <span className="flex items-center gap-1 text-sm font-bold">
          <Bell className="h-3.5 w-3.5" /> $49.99
        </span>
      </button>
    </section>
  );
}
