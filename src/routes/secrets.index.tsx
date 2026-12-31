import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Fragment, useEffect, useRef, useState, lazy, Suspense } from "react";
import { SponsoredVibe, SPONSOR_EVERY, useSponsoredVibes } from "@/components/vyzun/SponsoredVibe";
import { ArrowLeft, ImagePlus, MessageCircle, MessageSquare, X } from "lucide-react";
import { PostComments } from "@/components/vyzun/PostComments";
import { ProfileLink } from "@/components/vyzun/ProfileLink";
import { REACTIONS, useVyzun, type ReactionKey } from "@/lib/vyzun-store";
import { cn } from "@/lib/utils";
import { SecretCard } from "@/components/vyzun/SecretCard";
import { ErrorBoundary } from "@/components/vyzun/ErrorBoundary";
import { useEntitlements } from "@/lib/entitlements";
import { PaidActionSheet, type PaidAction } from "@/components/vyzun/PaidActionSheet";
import { SendSecretPanel } from "@/components/vyzun/SendSecretPanel";
import { SuspenseReveals } from "@/components/vyzun/SuspenseReveals";
import { FeedPostMenu } from "@/components/vyzun/FeedPostMenu";
import { useVyzunSession } from "@/hooks/use-vyzun-session";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { moderateMessage } from "@/lib/message-safety.functions";
import { BLOCKED_WORDS_MESSAGE, containsBlockedWords, safetyErrorMessage } from "@/lib/safety";
import { sanitizeText, validateImageFile, validateUploadPath } from "@/lib/sanitize";
import { isHttpMediaUrl, POST_MEDIA_BUCKET, resolvePermanentMediaUrl } from "@/lib/reel-feed";
import { invalidateLocalCache } from "@/lib/local-cache";
import { Button } from "@/components/ui/button";
import { fetchVibePost, sharedVibePostKey, useVibeFeed, vibeFeedKey, type VibePage } from "@/lib/vibe-feed";
import { isRealPostId } from "@/lib/feed-post-actions";
import { shouldPrefetchFeed, videoWindow } from "@/lib/feed-pagination";
import { uploadWithProgress } from "@/lib/upload";
import { PostVideo } from "@/components/vyzun/PostVideo";
import { readableVideoDuration } from "@/lib/video-compatibility";
import { compressImage } from "@/lib/image-compress";
import { showsOnProfile } from "@/lib/post-crop";
import { Switch } from "@/components/ui/switch";
import { canSubmitPost, feedVideoProblem, mediaMarker, publishErrorMessage, type PublishStage } from "@/lib/vibe-publish";

const PostImageEditor = lazy(() => import("@/components/vyzun/PostImageEditor"));
const CampusRadar = lazy(() => import("@/components/vyzun/CampusRadar").then(m => ({ default: m.CampusRadar })));

export const Route = createFileRoute("/secrets/")({
  validateSearch: (search: Record<string, unknown>): { to?: string; tab?: "inbox" | "feed" | "map"; post?: string } => ({
    ...(typeof search['post'] === "string" && isRealPostId(search['post']) ? { post: search['post'] } : {}),
    ...(typeof search['to'] === "string" ? { to: search['to'].replace(/^@/, "").slice(0, 30) } : {}),
    ...(search['tab'] === "inbox" || search['tab'] === "feed" || search['tab'] === "map" ? { tab: search['tab'] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "VYZUN Secrets — Anonymous Inbox, Vibe Feed & Campus Map" },
      {
        name: "description",
        content: "Get anonymous secrets, reply privately, post to the Vibe Feed and explore your campus radar map on VYZUN.",
      },
      { property: "og:title", content: "VYZUN Secrets — Anonymous Inbox, Vibe Feed & Campus Map" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      {
        property: "og:description",
        content: "Anonymous secrets that burn in 24 hours, the Vibe Feed and a live campus radar.",
      },
    ],
  }),
  component: SecretsPage,
});

function SecretsPage() {
  const { state, update } = useVyzun();
  const { to, tab: initialTab, post: sharedPostId } = Route.useSearch();
  const { session } = useVyzunSession();
  const queryClient = useQueryClient();
  const moderation = useServerFn(moderateMessage);
  const [posting, setPosting] = useState(false);
  const [creating, setCreating] = useState(false);
  const vibeFeedQuery = useVibeFeed(session?.user.id);
  const sponsors = useSponsoredVibes();
  // Platinum perk: no sponsored posts between Vibe Feed posts.
  const plan = useEntitlements();
  const [activePost, setActivePost] = useState(0);
  const feedRoot = useRef<HTMLDivElement>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  /** What the publish is doing right now, shown next to the progress bar. */
  const [publishStep, setPublishStep] = useState<"checking" | "uploading" | "saving" | null>(null);
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const navigate = useNavigate();
  // Secrets auto-expire 24h after arrival (enforced by the database); refresh each minute so expired ones drop off.
  const inbox = useQuery({ queryKey: ["secret-inbox", session?.user.id], enabled: !!session, refetchInterval: 60_000, queryFn: async () => {
    const { data, error } = await supabase.from("secret_messages").select("id,body,hint,created_at").eq("recipient_id", session?.user.id ?? "").eq("is_hidden", false).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(50);
    if (error) throw error;
    return (data ?? []).map(m => ({ id: m.id, body: m.body, hint: m.hint, createdAt: new Date(m.created_at).getTime() }));
  } });
  const messages = session ? (inbox.data ?? []) : state.secrets;
  async function removeSecret(id: string) {
    if (session) { const { error } = await supabase.from("secret_messages").update({ is_hidden: true }).eq("id", id); if (error) { setMediaError("Could not hide this message."); return; } await inbox.refetch(); }
    else update(s => ({ secrets: s.secrets.filter(x => x.id !== id) }));
  }
  async function replySecret(id: string, text: string) {
    if (!session) { setMediaError("Sign in to send a private reply."); return; }
    if (containsBlockedWords(text)) { setMediaError(BLOCKED_WORDS_MESSAGE); return; }
    try { const safe = await moderation({ data: { body: text } }); if (!safe.allowed) { setMediaError("Please keep replies kind."); return; }
      const { error } = await supabase.from("secret_replies").insert({ message_id: id, author_id: session.user.id, body: text });
      setMediaError(error ? (safetyErrorMessage(error) ?? "Could not send reply.") : "Private reply sent.");
    } catch { setMediaError("Safety checks are unavailable. Reply was not sent."); }
  }
  const [tab, setTab] = useState<"inbox" | "feed" | "map">(initialTab ?? "inbox");
  useEffect(() => { if (initialTab) setTab(initialTab); }, [initialTab]);
  const [draft, setDraft] = useState("");
  const [anon, setAnon] = useState(true);
  const [paid, setPaid] = useState<PaidAction | null>(null);
  const [image, setImage] = useState<{ blob: File; previewUrl: string } | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  /** Set when the last publish attempt failed; the composer keeps its content so Retry can resend it. */
  const [canRetry, setCanRetry] = useState(false);
  const [preparing, setPreparing] = useState(false);
  /** The photo waiting in the crop editor, and whether a public post should appear on the author's profile. */
  const [editing, setEditing] = useState<File | null>(null);
  const [profileWanted, setProfileWanted] = useState(true);
  const showOnProfile = showsOnProfile(anon, profileWanted);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (image?.previewUrl.startsWith("blob:")) URL.revokeObjectURL(image.previewUrl);
  }, [image]);

  const reacting = useRef(new Set<string>());
  async function react(id: string, key: ReactionKey) {
    if (!session) { setMediaError("Sign in to react to posts."); return; }
    if (reacting.current.has(id)) return;
    reacting.current.add(id);
    const cacheKey = vibeFeedKey(session.user.id);
    await queryClient.cancelQueries({ queryKey: cacheKey });
    const before = queryClient.getQueryData<InfiniteData<VibePage>>(cacheKey);
    const previous = before?.pages.flatMap(page => page.items).find(post => post.id === id)?.mine;
    const next = previous === key ? null : key;
    queryClient.setQueryData<InfiniteData<VibePage>>(cacheKey, data => data ? { ...data, pages: data.pages.map(page => ({ ...page, items: page.items.map(post => {
      if (post.id !== id) return post;
      const reactions = { ...post.reactions };
      if (previous) reactions[previous] = Math.max(0, reactions[previous] - 1);
      if (next) reactions[next] += 1;
      return { ...post, mine: next, reactions };
    }) })) } : data);
    try {
      const { error } = next ? await supabase.from("feed_reactions").upsert({ post_id: id, user_id: session.user.id, reaction: next }, { onConflict: "post_id,user_id" }) : await supabase.from("feed_reactions").delete().eq("post_id", id).eq("user_id", session.user.id);
      if (error) throw error;
    } catch { queryClient.setQueryData(cacheKey, before); setMediaError("Reaction could not be saved."); }
    finally { reacting.current.delete(id); }
  }

  async function pickImage(file: File | undefined) {
    setMediaError(null); setCanRetry(false);
    if (!file) return;
    if (file.type.startsWith("video/")) {
      const problem = feedVideoProblem(file);
      if (problem) { setMediaError(problem); return; }
      setPreparing(true);
      try {
        const tooLong = feedVideoProblem(file, await readableVideoDuration(file));
        if (tooLong) { setMediaError(tooLong); return; }
      }
      catch (error) { setMediaError(error instanceof Error ? error.message : "That video cannot play."); return; }
      finally { setPreparing(false); }
      setImage({ blob: file, previewUrl: URL.createObjectURL(file) });
      return;
    }
    const mime = (file.type || "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) { setMediaError("Only JPEG, PNG, or WebP images are supported."); return; }
    // Photos open in the crop editor first; its result is resized and compressed on the device before upload.
    setEditing(file);
  }

  async function applyEditedPhoto(file: File) {
    setEditing(null);
    setPreparing(true);
    try {
      const ready = await compressImage(file);
      const problem = validateImageFile(ready);
      if (problem) { setMediaError(problem); return; }
      setImage({ blob: ready, previewUrl: URL.createObjectURL(ready) });
    } catch (error) {
      console.error("[vibe-feed] photo could not be prepared", error);
      setMediaError(error instanceof Error ? error.message : "That photo can't be opened.");
    } finally { setPreparing(false); }
  }

  async function post() {
    const body = sanitizeText(draft, 500);
    if (!body && !image) return;
    if (!session) { setMediaError("Sign in to publish a confession."); return; }
    if (body && containsBlockedWords(body)) { setMediaError(BLOCKED_WORDS_MESSAGE); return; }
    if (posting) return;
    setPosting(true);
    setUploadProgress(0);
    setPublishStep(null);
    setMediaError(null); setCanRetry(false);
    const media = image;
    let uploadedPath: string | null = null;
    let uploadedBucket = POST_MEDIA_BUCKET;
    let postId = "";
    let stage: PublishStage = "moderation";
    const video = !!media && media.blob.type.startsWith("video/");
    try {
      if (body) {
        setPublishStep("checking");
        // The AI safety check always runs for text; one automatic retry covers a brief hiccup.
        let safe: { allowed: boolean };
        try { safe = await moderation({ data: { body } }); }
        catch (first) { console.warn("[vibe-feed] safety check failed once, retrying", first); safe = await moderation({ data: { body } }); }
        if (!safe.allowed) { setMediaError("Bullying or hate speech is prohibited."); return; }
      }
      const id = crypto.randomUUID();
      if (media) {
        stage = "upload";
        setPublishStep("uploading");
        // Photos and short videos share the private posts bucket, which also accepts anonymous uploads.
        uploadedBucket = POST_MEDIA_BUCKET;
        const ext = media.blob.type.split("/")[1]?.split(";")[0]?.replace(/[^a-z0-9]/gi, "") || "bin";
        // Anonymous media lives under anon/ with a random name, so its link never carries the uploader's id.
        const folder = anon ? "anon" : session.user.id;
        const path = `${folder}/${anon ? crypto.randomUUID() : id}.${ext}`;
        if (!validateUploadPath(folder, path)) throw new Error("Invalid upload path.");
        await uploadWithProgress(uploadedBucket, path, media.blob, setUploadProgress);
        uploadedPath = path;
      }
      stage = "save";
      setPublishStep("saving");
      // The row is saved first: private media can only be linked once its post exists, and the feed re-signs links on every read.
      const marker = uploadedPath ? mediaMarker(uploadedBucket, uploadedPath) : null;
      const { data: saved, error } = await supabase
        .from("vibe_feed")
        .insert({ id, author_id: session.user.id, body, image_url: video ? null : marker, video_url: video ? marker : null, media_path: uploadedPath, media_bucket: uploadedPath ? uploadedBucket : null, is_anonymous: anon, show_on_profile: showOnProfile, moderation_state: "clean" })
        .select("id")
        .single();
      if (error || !saved) {
        console.error("[vibe-feed] post could not be saved", error);
        setMediaError(safetyErrorMessage(error) ?? publishErrorMessage("save", error)); setCanRetry(true);
        return;
      }
      postId = saved.id;
    }
    catch (error) {
      console.error(`[vibe-feed] publish failed at "${stage}"`, error);
      setMediaError(publishErrorMessage(stage, error)); setCanRetry(true);
      return;
    }
    finally { if (!postId && uploadedPath) await supabase.storage.from(uploadedBucket).remove([uploadedPath]).catch(() => undefined); setPosting(false); setPublishStep(null); }
    // Show the new post at once: a fresh private link when it can be made, otherwise the copy still on this device.
    let shownMedia: string | null = null;
    if (media && uploadedPath) {
      shownMedia = await resolvePermanentMediaUrl(uploadedBucket, uploadedPath).catch(() => null);
      if (!isHttpMediaUrl(shownMedia)) shownMedia = URL.createObjectURL(media.blob);
    }
    const createdPost = {
      id: postId,
      author: anon ? "anon" : state.profile.username,
      anonymous: anon,
      body,
      image: video ? null : shownMedia,
      video: video ? shownMedia : null,
      createdAt: Date.now(),
      reactions: { vibe: 0, curious: 0, savage: 0, lol: 0 },
      mine: null as ReactionKey | null,
      saved: false,
      own: true,
      comments: 0,
    };
    invalidateLocalCache("vibe-feed");
    void queryClient.invalidateQueries({ queryKey: ["profile-posts"] });
    queryClient.setQueryData<InfiniteData<VibePage>>(vibeFeedKey(session.user.id), data => data ? { ...data, pages: data.pages.map((page, i) => i === 0 ? { ...page, items: [createdPost, ...page.items.filter(p => p.id !== postId)] } : page) } : { pages: [{ items: [createdPost], nextCursor: undefined }], pageParams: [null] });
    void queryClient.invalidateQueries({ queryKey: vibeFeedKey(session.user.id), refetchType: "none" });
    setDraft("");
    setImage(null);
    setMediaError(null);
    setCreating(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  // A post opened from a shared link is shown first, once, above the regular feed.
  const sharedPost = useQuery({ queryKey: sharedVibePostKey(sharedPostId ?? "", session?.user.id), enabled: !!sharedPostId, staleTime: 60_000, queryFn: () => fetchVibePost(sharedPostId ?? "", session?.user.id) });
  const pagedFeed = vibeFeedQuery.data?.pages.flatMap(page => page.items) ?? [];
  const shared = sharedPostId ? sharedPost.data ?? null : null;
  const mergedFeed = shared ? [shared, ...pagedFeed.filter(post => post.id !== shared.id)] : pagedFeed;
  useEffect(() => {
    if (tab !== "feed") return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.65) continue;
        const index = Number((entry.target as HTMLElement).dataset['feedIndex']);
        setActivePost(index);
        if (shouldPrefetchFeed(index, mergedFeed.length) && vibeFeedQuery.hasNextPage && !vibeFeedQuery.isFetchingNextPage && !vibeFeedQuery.isFetchNextPageError) void vibeFeedQuery.fetchNextPage();
      }
    }, { threshold: 0.65 });
    feedRoot.current?.querySelectorAll("[data-feed-index]").forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [tab, mergedFeed.length, vibeFeedQuery.hasNextPage, vibeFeedQuery.isFetchingNextPage, vibeFeedQuery.isFetchNextPageError, vibeFeedQuery.fetchNextPage]);

  return (
      <div className="pb-28">
      <header className="app-chrome sticky top-0 z-30 px-5 py-4">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-2xl font-bold tracking-tight">
            <span aria-hidden>👻 </span>SECRETS
          </h1>
          <div className="flex items-center gap-2">
          <Link to="/messages" aria-label="Open messages" className="bg-gradient-vyzun grid h-11 w-11 place-items-center rounded-xl text-primary-foreground shadow-[var(--glow-neon)]"><MessageCircle className="h-5 w-5" /></Link>
          </div>
        </div>
        <div className="glass-surface mt-4 grid grid-cols-3 gap-1 rounded-2xl p-1">
          {(
            [
              ["inbox", "Anonymous Inbox"],
              ["feed", "Vibe Feed"],
              ["map", "Campus Map"],
            ] as const
          ).map(([t, label]) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              aria-pressed={tab === t}
              className={cn(
                "rounded-xl py-2 text-xs font-semibold text-muted-foreground transition-colors",
                tab === t && "bg-gradient-vyzun text-primary-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-lg px-5">
        {tab === "inbox" && (
          <section className="space-y-3">
            <SendSecretPanel username={state.profile.username} initialTo={to ?? ""} />
            {inbox.isLoading && session && <p role="status" className="text-sm text-muted-foreground">Loading inbox…</p>}
            {inbox.isError && <p role="alert" className="text-sm text-destructive">Inbox could not be loaded.</p>}
            {messages.length === 0 && !inbox.isLoading && (
              <div className="glass-card p-6 text-center">
                <p className="text-sm text-muted-foreground">No secrets yet. Share your link to get anonymous notes.</p>
              </div>
            )}
            {messages.map((m) => (
              <SecretCard
                key={m.id}
                message={m}
                onPay={setPaid}
                onReply={(text) => void replySecret(m.id, text)}
                onDelete={() => void removeSecret(m.id)}
              />
            ))}
          </section>
        )}

        {tab === "map" && <ErrorBoundary label="The Campus Map"><Suspense fallback={<p role="status" className="glass-card p-6 text-center text-sm text-muted-foreground">Loading map…</p>}><CampusRadar onPay={setPaid} /></Suspense></ErrorBoundary>}


        {tab === "feed" && (
          <section>
            <div className={creating ? "vz-fullscreen vz-post-creator fixed inset-0 z-[65] flex h-dvh flex-col overflow-y-auto bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))]" : "glass-card p-4"}>
              {creating && <header className="mb-4 flex items-center gap-3"><Button variant="ghost" size="icon" aria-label="Back" onClick={() => setCreating(false)}><ArrowLeft /></Button><h2 className="font-display text-lg font-semibold">New Post</h2></header>}
              <p className="mb-3 text-xs leading-relaxed text-muted-foreground">🔒 Protected by AI moderation. Bullying or hate speech is strictly prohibited.</p>
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value.slice(0, 500))}
                rows={3}
                placeholder="Share a secret, confession or vibe…"
                onFocus={() => setCreating(true)}
                aria-label="New Vibe Feed post"
                className="block w-full resize-none bg-transparent px-4 py-3 text-sm leading-relaxed outline-none placeholder:text-muted-foreground"
              />

              {image && (
                <div className="relative mt-2 overflow-hidden rounded-xl border border-glass-border">
                  {image.blob.type.startsWith("video/") ? <video src={image.previewUrl} controls playsInline preload="metadata" className="max-h-56 w-full object-contain" /> : <img src={image.previewUrl} alt="Attached photo preview" className="max-h-56 w-full object-contain" />}
                  <button
                    onClick={() => {
                      setImage(null);
                      if (fileRef.current) fileRef.current.value = "";
                    }}
                    aria-label="Remove photo"
                    className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full border border-glass-border bg-background/80 tap active:tap-active"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
              {preparing && <p role="status" className="mt-2 text-xs text-muted-foreground">Checking your file…</p>}
              {posting && <div className="mt-3 rounded-xl border border-glass-border px-3 py-2.5">
                <div className="flex items-center justify-between gap-3 text-xs font-medium"><span role="status">{publishStep === "uploading" ? `Uploading ${image?.blob.type.startsWith("video/") ? "video" : "photo"}…` : publishStep === "saving" ? "Saving your post…" : "Running the safety check…"}</span>{publishStep === "uploading" && <span className="tabular-nums text-muted-foreground">{Math.round(uploadProgress * 100)}%</span>}</div>
                <div role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={publishStep === "saving" ? 100 : Math.round(uploadProgress * 100)} className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                  <div className={cn("bg-gradient-brand h-full rounded-full transition-[width] duration-200", publishStep === "checking" && "animate-pulse")} style={{ width: `${publishStep === "saving" ? 100 : publishStep === "uploading" ? Math.max(4, Math.round(uploadProgress * 100)) : 8}%` }} />
                </div>
              </div>}
              {mediaError && (
                <div role="alert" className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-destructive/40 px-3 py-2">
                  <p className="min-w-0 text-xs text-destructive">{mediaError}</p>
                  {canRetry && <Button type="button" size="sm" variant="outline" disabled={posting} onClick={() => void post()} className="shrink-0">Retry</Button>}
                </div>
              )}

              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                className="hidden"
                onChange={(e) => pickImage(e.target.files?.[0])}
              />

              <label className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-glass-border px-3 py-2.5">
                <span className="min-w-0">
                  <span className="block text-sm font-medium">Show on my profile</span>
                  <span className="block text-[11px] text-muted-foreground">{anon ? "Anonymous posts never appear on your profile." : showOnProfile ? "This post will be in your profile's Posts." : "Only in the Vibe Feed, not on your profile."}</span>
                </span>
                <Switch aria-label="Show on my profile" checked={showOnProfile} disabled={anon} onCheckedChange={setProfileWanted} />
              </label>

              <div className={cn("flex min-w-0 items-center gap-2", creating ? "sticky bottom-0 mt-auto bg-background pt-4" : "mt-2")}>
                <button
                  onClick={() => { setAnon((a) => !a); setProfileWanted(true); }}
                  aria-pressed={anon}
                  className={cn(
                    "min-w-0 truncate rounded-full border border-glass-border px-3 py-1.5 text-xs tap active:tap-active",
                    anon && "bg-gradient-vyzun text-primary-foreground",
                  )}
                >
                  {anon ? "Anonymous" : `@${state.profile.username}`}
                </button>
                <button
                  onClick={() => fileRef.current?.click()}
                  aria-label="Attach photo or video"
                  title="Attach photo or video"
                  className="ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-glass-border text-cyan tap active:tap-active"
                >
                  <ImagePlus className="h-5 w-5" />
                </button>
                <button
                  onClick={post}
                  disabled={posting || preparing || !canSubmitPost(draft, !!image)}
                  className="shrink-0 rounded-full bg-gradient-brand px-6 py-3 text-sm font-semibold text-primary-foreground tap active:tap-active disabled:opacity-50"
                >
                  {posting ? uploadProgress > 0 ? `Uploading ${Math.round(uploadProgress * 100)}%` : "Publishing…" : "Post"}
                </button>
              </div>
            </div>


            {editing && <Suspense fallback={null}><PostImageEditor file={editing} onCancel={() => { setEditing(null); if (fileRef.current) fileRef.current.value = ""; }} onApply={file => void applyEditedPhoto(file)} /></Suspense>}
            <ErrorBoundary label="The Vibe Feed"><div ref={feedRoot} className="mt-4 space-y-3">
              {vibeFeedQuery.isLoading && <p role="status">Loading posts…</p>}
              {sharedPostId && sharedPost.isSuccess && !sharedPost.data && <p role="status" className="text-sm text-muted-foreground">The shared post is no longer available.</p>}
              {vibeFeedQuery.isError && <Button onClick={() => void vibeFeedQuery.refetch()}>Retry loading posts</Button>}
              {mergedFeed.map((p, index) => (<Fragment key={p.id}>
                {index > 0 && index % SPONSOR_EVERY === 0 && sponsors.data?.length && !plan.perks.adFree ? <SponsoredVibe vibe={sponsors.data[(index / SPONSOR_EVERY - 1) % sponsors.data.length]!} /> : null}
                <article data-feed-index={index} className="vibe-feed-item glass-card p-4">
                  <div className="flex min-w-0 items-center justify-between gap-2"><p className="min-w-0 truncate text-xs text-muted-foreground">
                    {p.anonymous ? "Anonymous" : <ProfileLink username={p.author} label={`Open @${p.author}'s profile`} className="font-semibold text-foreground hover:underline" before={() => navigate({ to: "/secrets", search: { tab: "feed", ...(isRealPostId(p.id) ? { post: p.id } : {}) }, replace: true })}>@{p.author}</ProfileLink>}{p.id === shared?.id && " · Shared post"}
                  </p><FeedPostMenu post={p} /></div>
                  {p.body && <p className="mt-1.5 text-sm">{p.body}</p>}
                  {p.image && (
                    <img
                      src={p.image}
                      alt="Vibe Feed attachment"
                      loading="lazy"
                      className="mt-3 max-h-80 w-full rounded-xl border border-glass-border object-cover"
                    />
                  )}
                  {p.video && (videoWindow(index, activePost) !== "poster" && !creating && !image ? <PostVideo src={p.video} active={index === activePost} /> : <div className="mt-3 aspect-video bg-muted" aria-label="Video post" />)}
                  {p.anonymous && <SuspenseReveals kind="post" targetId={p.id} onPay={setPaid} />}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {REACTIONS.map((r) => (
                      <button
                        key={r.key}
                        onClick={() => void react(p.id, r.key)}
                        aria-label={r.label}
                        className={cn(
                          "flex items-center gap-1 rounded-full border border-glass-border px-2.5 py-1 text-xs tap active:tap-active",
                          p.mine === r.key && "bg-gradient-vyzun text-primary-foreground",
                        )}
                      >
                        <span aria-hidden>{r.emoji}</span>
                        {p.reactions[r.key]}
                      </button>
                    ))}
                    {isRealPostId(p.id) && <button type="button" onClick={() => setCommentsFor(p.id)} aria-label={`Comments (${p.comments ?? 0})`} className="ml-auto flex items-center gap-1 rounded-full border border-glass-border px-2.5 py-1 text-xs tap active:tap-active"><MessageSquare className="h-3.5 w-3.5 text-cyan" />{p.comments ?? 0}</button>}
                  </div>
                </article>
              </Fragment>))}
              {vibeFeedQuery.isFetchingNextPage && <p role="status">Loading more posts…</p>}
              {vibeFeedQuery.isFetchNextPageError && <Button onClick={() => void vibeFeedQuery.fetchNextPage()}>Retry loading more posts</Button>}
            </div></ErrorBoundary>
          </section>
        )}
      </main>
      {mediaError && tab === "inbox" && <p role="status" className="mx-auto max-w-lg px-5 pt-3 text-sm text-muted-foreground">{mediaError}</p>}

      <PaidActionSheet action={paid} onClose={() => setPaid(null)} />
      <PostComments postId={commentsFor} onClose={() => setCommentsFor(null)} onSignIn={() => { setCommentsFor(null); update({ onboarded: false }); }}
        onDelta={(postId, delta) => queryClient.setQueryData<InfiniteData<VibePage>>(vibeFeedKey(session?.user.id), data => data ? { ...data, pages: data.pages.map(page => ({ ...page, items: page.items.map(post => post.id === postId ? { ...post, comments: Math.max(0, (post.comments ?? 0) + delta) } : post) })) } : data)} />
    </div>
  );
}
