import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ActionDialog } from "./ActionDialog";
import { supabase } from "@/integrations/supabase/client";
import { REPORT_REASONS, myBlocksKey, myRestrictionsKey } from "@/lib/safety-actions";
import { vibeFeedKey } from "@/lib/vibe-feed";

export type SettingsList = "saved" | "block" | "mute" | "restrict" | "reports";
type PersonKind = "block" | "mute" | "restrict";

const COPY: Record<SettingsList, { title: string; description: string; empty: string; undo: string; done: string }> = {
  saved: { title: "Saved posts", description: "Posts you saved from the Vibe Feed. Only you can see this list.", empty: "You haven't saved any posts yet. Open ⋯ on a post and choose Save.", undo: "Unsave", done: "Removed from Saved posts." },
  block: { title: "Blocked accounts", description: "Blocked people can't message you and their Reels are hidden. They aren't told.", empty: "You haven't blocked anyone.", undo: "Unblock", done: "Unblocked." },
  mute: { title: "Muted accounts", description: "Muted people stay out of your notifications. They aren't told.", empty: "You haven't muted anyone.", undo: "Unmute", done: "Unmuted." },
  restrict: { title: "Restricted accounts", description: "Restricted people's chats are hidden from your Messages. They aren't told.", empty: "You haven't restricted anyone.", undo: "Unrestrict", done: "No longer restricted." },
  reports: { title: "Reported history", description: "Reports you sent. They stay private and are reviewed by the safety team.", empty: "You haven't reported anything.", undo: "", done: "" },
};
const REPORT_KIND: Record<string, string> = { user: "Account", reel: "Reel", chat: "Chat", post: "Post" };
const REPORT_STATE: Record<string, string> = { open: "In review", reviewing: "In review", resolved: "Reviewed", actioned: "Action taken", dismissed: "No action needed" };
const reasonLabel = (key: string) => REPORT_REASONS.find(reason => reason.key === key)?.label ?? key.replace(/_/g, " ");
const day = (value: string) => new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

type Item = { key: string; title: string; detail: string; postId?: string; targetId?: string };

async function load(kind: SettingsList, userId: string): Promise<Item[]> {
  if (kind === "saved") {
    const { data, error } = await supabase.from("saved_feed_posts").select("post_id,created_at").eq("user_id", userId).order("created_at", { ascending: false }).order("post_id", { ascending: false }).limit(100);
    if (error) throw error;
    const ids = (data ?? []).map(row => row.post_id);
    const { data: posts, error: postError } = ids.length ? await supabase.from("vibe_feed").select("id,body,is_anonymous,image_url,video_url").in("id", ids).neq("moderation_state", "removed") : { data: [], error: null };
    if (postError) throw postError;
    const byId = new Map((posts ?? []).map(post => [post.id, post]));
    return (data ?? []).map(row => {
      const post = byId.get(row.post_id);
      const media = post?.video_url ? "Video post" : post?.image_url ? "Photo post" : "Post";
      return { key: row.post_id, postId: row.post_id, title: post ? post.body.trim() || media : "This post is no longer available", detail: `${post ? (post.is_anonymous ? "Anonymous · " : "") + media + " · " : ""}Saved ${day(row.created_at)}` };
    });
  }
  if (kind === "reports") {
    const { data, error } = await supabase.from("reports").select("id,target_kind,reason,state,created_at").eq("reporter_id", userId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(100);
    if (error) throw error;
    return (data ?? []).map(row => ({ key: row.id, title: `${REPORT_KIND[row.target_kind] ?? "Content"} · ${reasonLabel(row.reason)}`, detail: `${REPORT_STATE[row.state] ?? "In review"} · ${day(row.created_at)}` }));
  }
  const { data, error } = await supabase.from("user_restrictions").select("id,target_id,created_at").eq("user_id", userId).eq("kind", kind).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(200);
  if (error) throw error;
  const ids = [...new Set((data ?? []).map(row => row.target_id))];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id,username,display_name").in("id", ids) : { data: [] };
  const names = new Map((people ?? []).map(person => [person.id, person]));
  return (data ?? []).map(row => {
    const person = names.get(row.target_id);
    return { key: row.id, targetId: row.target_id, title: person ? `@${person.username}` : "Account", detail: `${person?.display_name ? person.display_name + " · " : ""}Since ${day(row.created_at)}` };
  });
}

/** Settings lists: Saved posts, Blocked, Muted, Restricted and Reported history, each with its undo action. */
export function SettingsListDialog({ kind, userId, onClose, onLeave }: { kind: SettingsList | null; userId: string | undefined; onClose: () => void; onLeave: () => void }) {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const key = ["settings-list", kind, userId] as const;
  const list = useQuery({ queryKey: key, enabled: !!kind && !!userId, staleTime: 0, queryFn: () => load(kind ?? "saved", userId ?? "") });
  const copy = kind ? COPY[kind] : null;

  async function undo(item: Item) {
    if (!kind || !userId || kind === "reports") return;
    // The row leaves the list at once and comes back only if saving the change fails.
    const before = cache.getQueryData<Item[]>(key);
    cache.setQueryData<Item[]>(key, rows => rows?.filter(row => row.key !== item.key));
    const { error } = kind === "saved"
      ? await supabase.from("saved_feed_posts").delete().eq("user_id", userId).eq("post_id", item.key)
      : await supabase.from("user_restrictions").delete().eq("id", item.key);
    if (error) { cache.setQueryData(key, before); toast.error("That didn't save. Try again."); return; }
    toast.success(item.targetId ? `${item.title}: ${COPY[kind].done.toLowerCase()}` : COPY[kind].done);
    if (kind === "saved") { void cache.invalidateQueries({ queryKey: vibeFeedKey(userId) }); return; }
    const person: PersonKind = kind;
    void cache.invalidateQueries({ queryKey: person === "block" ? myBlocksKey(userId) : myRestrictionsKey(userId) });
    void cache.invalidateQueries({ queryKey: ["direct-chats", userId] });
    if (person === "block") void cache.invalidateQueries({ queryKey: ["reel-feed"] });
  }

  function open(item: Item) {
    if (!item.postId) return;
    onLeave();
    void navigate({ to: "/secrets", search: { tab: "feed", post: item.postId } });
  }

  return (
    <ActionDialog title={copy?.title ?? null} description={copy?.description} onClose={onClose}>
      {!userId && <p className="text-sm text-muted-foreground">Sign in to see this list.</p>}
      {list.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading…</p>}
      {list.isError && <Button variant="outline" onClick={() => void list.refetch()}>Couldn't load · Retry</Button>}
      {list.isSuccess && list.data.length === 0 && <p className="text-sm text-muted-foreground">{copy?.empty}</p>}
      <ul className="grid gap-2" aria-label={copy?.title}>{list.data?.map(item => (
        <li key={item.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border px-3 py-2">
          <span className="min-w-0"><span className="block truncate text-sm font-semibold">{item.title}</span><span className="block truncate text-[11px] text-muted-foreground">{item.detail}</span></span>
          {kind !== "reports" && <span className="flex shrink-0 gap-1.5">
            {kind === "saved" && <Button size="sm" variant="outline" onClick={() => open(item)}>Open</Button>}
            <Button size="sm" variant="outline" onClick={() => void undo(item)}>{copy?.undo}</Button>
          </span>}
        </li>
      ))}</ul>
    </ActionDialog>
  );
}
