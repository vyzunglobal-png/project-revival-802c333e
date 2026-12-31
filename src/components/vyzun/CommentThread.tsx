import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, ChevronUp, Copy, CornerDownRight, Flag, Heart, Loader2, MessageSquare, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ActionDialog } from "@/components/vyzun/ActionDialog";
import { ProfileLink } from "@/components/vyzun/ProfileLink";
import { useVyzunSession } from "@/hooks/use-vyzun-session";
import { supabase } from "@/integrations/supabase/client";
import { buildThreads, commentActions, commentAgo, commentInitials, commentsKey, threadRootId, type CommentKind, type CommentRow } from "@/lib/comments";
import { postReelComment } from "@/lib/message-safety.functions";
import { BLOCKED_WORDS_MESSAGE, containsBlockedWords, safetyErrorMessage } from "@/lib/safety";
import { REPORT_REASONS, type ReportReason } from "@/lib/safety-actions";
import { sanitizeText } from "@/lib/sanitize";
import { cn } from "@/lib/utils";

async function fetchComments(kind: CommentKind, targetId: string): Promise<CommentRow[]> {
  const columns = "id,body,user_id,created_at,parent_id";
  const res = kind === "post"
    ? await supabase.from("post_comments").select(columns).eq("post_id", targetId).order("created_at", { ascending: false }).limit(200)
    : await supabase.from("reel_comments").select(columns).eq("reel_id", targetId).order("created_at", { ascending: false }).limit(200);
  if (res.error) throw res.error;
  const rows = res.data ?? [];
  const authors = [...new Set(rows.map(c => c.user_id))];
  const [people, likes] = await Promise.all([
    authors.length ? supabase.from("profiles").select("id,username,avatar_url").in("id", authors) : Promise.resolve({ data: [], error: null }),
    rows.length ? supabase.rpc("comment_like_counts", { _kind: kind, _ids: rows.map(c => c.id) }) : Promise.resolve({ data: [], error: null }),
  ]);
  const who = new Map((people.data ?? []).map(p => [p.id, p]));
  const liked = new Map((likes.data ?? []).map(l => [l.comment_id, l]));
  return rows.map(c => ({ ...c, username: who.get(c.user_id)?.username, avatar_url: who.get(c.user_id)?.avatar_url ?? null, likes: Number(liked.get(c.id)?.likes ?? 0), liked: !!liked.get(c.id)?.mine }));
}

/** Rounded-square picture box with a gradient edge; initials when there is no photo. */
function CommentAvatar({ username, avatarUrl, small }: { username?: string | undefined; avatarUrl?: string | null | undefined; small?: boolean }) {
  const { profile } = useVyzunSession();
  const photo = profile && username === profile.username ? profile.avatar_url : avatarUrl;
  return (
    <span className={cn("bg-gradient-brand block shrink-0 p-[2px]", small ? "h-8 w-8 rounded-[10px]" : "h-10 w-10 rounded-[13px]")}>
      <span className={cn("grid h-full w-full place-items-center overflow-hidden border border-background bg-muted font-bold text-foreground", small ? "rounded-[8px] text-[10px]" : "rounded-[11px] text-xs")}>
        {photo ? <img src={photo} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : commentInitials(username)}
      </span>
    </span>
  );
}

const action = "flex h-8 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-muted-foreground active:bg-muted";

/**
 * Comments with likes, replies, copy, delete and report for a Vibe Feed post or a Reel.
 * Every picture box and @username opens that person's profile.
 */
export function CommentThread({ kind, targetId, userId, username, avatarUrl, canModerate = false, header, scroll = true, onSignIn, onDelta, onCount, beforeProfile }: {
  kind: CommentKind; targetId: string | null; userId?: string | undefined; username?: string | undefined; avatarUrl?: string | null | undefined;
  /** The Reel's creator may remove any comment on it. */
  canModerate?: boolean;
  /** Shown above the comments inside the same scrolling area. */
  header?: ReactNode; scroll?: boolean;
  onSignIn?: (() => void) | undefined; onDelta?: ((delta: number) => void) | undefined; onCount?: ((total: number) => void) | undefined;
  /** Runs just before a profile opens, so Back returns here. */
  beforeProfile?: (() => void | Promise<void>) | undefined;
}) {
  const cache = useQueryClient();
  const postToReel = useServerFn(postReelComment);
  const key = commentsKey(kind, targetId);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<CommentRow | null>(null);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [reporting, setReporting] = useState<CommentRow | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const comments = useQuery({ queryKey: key, enabled: !!targetId, staleTime: 15_000, queryFn: () => fetchComments(kind, targetId ?? "") });
  const threads = useMemo(() => buildThreads(comments.data ?? []), [comments.data]);
  const total = comments.data?.length ?? 0;
  useEffect(() => { if (comments.isSuccess) onCount?.(total); }, [comments.isSuccess, total, onCount]);
  useEffect(() => { setReplyTo(null); setDraft(""); setError(null); setOpen(new Set()); }, [targetId]);

  const patch = (fn: (rows: CommentRow[]) => CommentRow[]) => cache.setQueryData<CommentRow[]>(key, prev => fn(prev ?? []));

  function startReply(comment: CommentRow) {
    if (!userId) { onSignIn?.(); return; }
    setReplyTo(comment);
    setOpen(prev => new Set(prev).add(threadRootId(comment)));
    setDraft(text => (text.trim() ? text : comment.username ? `@${comment.username} ` : ""));
    requestAnimationFrame(() => input.current?.focus());
  }

  async function submit() {
    const body = sanitizeText(draft, 300);
    if (!body || !targetId) return;
    if (!userId) { onSignIn?.(); return; }
    if (containsBlockedWords(body)) { setError(BLOCKED_WORDS_MESSAGE); return; }
    setError(null);
    const id = crypto.randomUUID();
    const target = replyTo;
    const parentId = target ? threadRootId(target) : null;
    patch(rows => [{ id, body, user_id: userId, created_at: new Date().toISOString(), parent_id: parentId, username, avatar_url: avatarUrl ?? null, likes: 0, liked: false, status: "sending" }, ...rows]);
    onDelta?.(1);
    setDraft(""); setReplyTo(null);
    try {
      if (kind === "reel") {
        const result = await postToReel({ data: { id, reelId: targetId, body, ...(parentId ? { parentId } : {}) } });
        if (!result.ok) throw new Error(result.message);
      } else {
        const { error: e } = await supabase.from("post_comments").insert({ id, post_id: targetId, user_id: userId, body, parent_id: parentId });
        if (e) throw new Error(safetyErrorMessage(e) ?? (e.message || "Your comment wasn't posted. Try again."));
      }
      patch(rows => rows.map(c => (c.id === id ? { ...c, status: undefined } : c)));
    } catch (e) {
      patch(rows => rows.filter(c => c.id !== id));
      onDelta?.(-1);
      setDraft(body); setReplyTo(target);
      setError(e instanceof Error && e.message ? e.message : "Your comment wasn't posted. Try again.");
    }
  }

  async function toggleLike(comment: CommentRow) {
    if (!userId) { onSignIn?.(); return; }
    if (comment.status) return;
    const next = !comment.liked;
    const apply = (liked: boolean) => patch(rows => rows.map(c => (c.id === comment.id ? { ...c, liked, likes: Math.max(0, c.likes + (liked ? 1 : -1)) } : c)));
    apply(next);
    const likes = kind === "post" ? supabase.from("post_comment_likes") : supabase.from("reel_comment_likes");
    const { error: e } = next
      ? await likes.upsert({ comment_id: comment.id, user_id: userId }, { onConflict: "comment_id,user_id", ignoreDuplicates: true })
      : await likes.delete().eq("comment_id", comment.id).eq("user_id", userId);
    if (e) { apply(!next); toast.error("Your like couldn't be saved. Try again."); }
  }

  async function copy(comment: CommentRow) {
    try { await navigator.clipboard.writeText(comment.body); toast.success("Comment copied"); }
    catch { toast.error("Couldn't copy the comment."); }
  }

  async function remove(comment: CommentRow) {
    const before = cache.getQueryData<CommentRow[]>(key);
    const gone = (before ?? []).filter(c => c.id === comment.id || c.parent_id === comment.id).length;
    patch(rows => rows.filter(c => c.id !== comment.id && c.parent_id !== comment.id));
    onDelta?.(-gone);
    const { error: e } = kind === "post" ? await supabase.from("post_comments").delete().eq("id", comment.id) : await supabase.from("reel_comments").delete().eq("id", comment.id);
    if (e) { cache.setQueryData(key, before); onDelta?.(gone); setError("That comment couldn't be deleted. Try again."); }
  }

  async function report(reason: ReportReason) {
    if (!reporting || !userId) return;
    setBusy(true);
    const { error: e } = await supabase.from("reports").insert({ reporter_id: userId, target_kind: kind === "post" ? "post_comment" : "reel_comment", target_id: reporting.id, reason });
    setBusy(false); setReporting(null);
    if (e) toast.error(safetyErrorMessage(e) ?? "The report couldn't be sent. Try again.");
    else toast.success("Report sent", { description: "Our safety team will review it. Reports are private." });
  }

  function Item({ c, reply }: { c: CommentRow; reply?: boolean }) {
    const name = c.username ?? "viber";
    const can = commentActions(c, userId, canModerate);
    const face = <CommentAvatar username={c.username} avatarUrl={c.avatar_url} small={!!reply} />;
    return (
      <div data-comment={c.id} className={cn("flex min-w-0 gap-2.5", c.status && "opacity-60")}>
        {c.username ? <ProfileLink username={c.username} before={beforeProfile} label={`Open @${c.username}'s profile`} className="shrink-0 self-start">{face}</ProfileLink> : face}
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-baseline gap-1.5 text-xs">
            {c.username ? <ProfileLink username={c.username} before={beforeProfile} className="min-w-0 truncate font-semibold text-foreground hover:underline">@{name}</ProfileLink> : <span className="font-semibold">@{name}</span>}
            <time dateTime={c.created_at} className="shrink-0 text-[11px] text-muted-foreground">{c.status ? "posting…" : commentAgo(c.created_at)}</time>
          </p>
          <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-snug [overflow-wrap:anywhere]">{c.body}</p>
          {!c.status && <div className="-ml-2 mt-1 flex flex-wrap items-center gap-x-0.5">
            <button type="button" aria-pressed={c.liked} aria-label={c.liked ? "Unlike comment" : "Like comment"} onClick={() => void toggleLike(c)} className={cn(action, c.liked && "text-magenta")}><Heart className={cn("h-3.5 w-3.5", c.liked && "fill-current")} /><span data-likes>{c.likes}</span></button>
            <button type="button" onClick={() => startReply(c)} className={action}><CornerDownRight className="h-3.5 w-3.5" />Reply</button>
            <button type="button" onClick={() => void copy(c)} className={action}><Copy className="h-3.5 w-3.5" />Copy</button>
            {can.canDelete && <button type="button" onClick={() => void remove(c)} className={cn(action, "text-destructive")}><Trash2 className="h-3.5 w-3.5" />Delete</button>}
            {can.canReport && <button type="button" onClick={() => setReporting(c)} className={action}><Flag className="h-3.5 w-3.5" />Report</button>}
          </div>}
        </div>
      </div>
    );
  }

  return <>
    <div className={cn("min-h-24 flex-1 px-4 pb-3", scroll && "overflow-y-auto")}>
      {header}
      <div className="space-y-2.5">
        {comments.isLoading && <div role="status" aria-label="Loading comments" className="h-16 animate-pulse rounded-2xl bg-muted" />}
        {comments.isError && <p role="alert" className="text-center text-sm text-muted-foreground">Comments couldn't load. <button className="text-cyan underline" onClick={() => void comments.refetch()}>Retry</button></p>}
        {comments.isSuccess && !threads.length && <div className="flex flex-col items-center gap-2 py-4 text-center"><MessageSquare className="h-8 w-8 text-cyan" /><p className="text-sm text-muted-foreground">No comments yet. Be the first!</p></div>}
        {threads.map(thread => {
          const shown = open.has(thread.id);
          return (
            <article key={thread.id} className="rounded-2xl border border-border bg-card p-3 text-card-foreground">
              {Item({ c: thread })}
              {thread.replies.length > 0 && <div className="ml-5 mt-2 border-l-2 border-border pl-3">
                <button type="button" aria-expanded={shown} onClick={() => setOpen(prev => { const next = new Set(prev); if (shown) next.delete(thread.id); else next.add(thread.id); return next; })} className="flex h-8 items-center gap-1 text-xs font-semibold text-cyan">
                  {shown ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}{shown ? "Hide replies" : `View ${thread.replies.length} ${thread.replies.length === 1 ? "reply" : "replies"}`}
                </button>
                {shown && <div className="mt-1 space-y-3">{thread.replies.map(r => <div key={r.id}>{Item({ c: r, reply: true })}</div>)}</div>}
              </div>}
            </article>
          );
        })}
      </div>
    </div>
    {error && <p role="alert" className="px-4 pb-2 text-xs text-destructive">{error}</p>}
    {replyTo && <div className="mx-4 mb-2 flex items-center gap-2 rounded-xl border border-border bg-muted px-3 py-1.5 text-xs text-muted-foreground">
      <CornerDownRight className="h-3.5 w-3.5 shrink-0" /><span className="min-w-0 flex-1 truncate">Replying to <span className="font-semibold text-foreground">@{replyTo.username ?? "viber"}</span></span>
      <button type="button" aria-label="Cancel reply" onClick={() => { setReplyTo(null); setDraft(""); }} className="grid h-6 w-6 shrink-0 place-items-center rounded-full"><X className="h-3.5 w-3.5" /></button>
    </div>}
    <form className="flex gap-2 px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <input ref={input} value={draft} onChange={e => setDraft(e.target.value)} aria-label={replyTo ? "Write a reply" : "Add a comment"} placeholder={!userId ? "Sign in to comment" : replyTo ? `Reply to @${replyTo.username ?? "viber"}…` : "Add a comment…"} disabled={!userId && !onSignIn} maxLength={300} className="min-w-0 flex-1 rounded-full border border-border bg-background px-4 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground" />
      <Button type="submit" size="icon" className="shrink-0 rounded-full bg-gradient-secret" aria-label={replyTo ? "Post reply" : "Post comment"} disabled={(!userId && !onSignIn) || (!!userId && !draft.trim())}>{comments.isFetching && !comments.isLoading ? <Loader2 className="animate-spin" /> : <Send />}</Button>
    </form>
    <ActionDialog title={reporting ? "Report comment" : null} description="Why are you reporting this? Reports are private." onClose={() => setReporting(null)}>
      <div className="grid gap-2">{REPORT_REASONS.map(r => <Button key={r.key} variant="outline" disabled={busy} className="justify-start" onClick={() => void report(r.key)}>{r.label}</Button>)}</div>
    </ActionDialog>
  </>;
}
