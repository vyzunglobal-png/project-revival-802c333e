import { useState } from "react";
import { CommentThread } from "@/components/vyzun/CommentThread";
import { ProfileLink } from "@/components/vyzun/ProfileLink";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useVyzunSession } from "@/hooks/use-vyzun-session";
import { REACTIONS, type ReactionKey } from "@/lib/vyzun-store";
import { cn } from "@/lib/utils";
import type { ProfilePost } from "@/lib/profile-posts";

/** Full view of one post: vibe reactions and comments, saved live. */
export function PostViewer({ post, author, onClose }: { post: ProfilePost | null; author: string; onClose: () => void }) {
  const { session, profile } = useVyzunSession();
  const uid = session?.user.id;
  const cache = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const id = post?.id ?? "";
  const reactions = useQuery({ queryKey: ["post-reactions", id, uid], enabled: !!post, queryFn: async () => {
    const [totals, mine] = await Promise.all([
      supabase.rpc("feed_reaction_counts", { _post_ids: [id] }),
      uid ? supabase.from("feed_reactions").select("reaction").eq("post_id", id).eq("user_id", uid).maybeSingle() : Promise.resolve({ data: null, error: null }),
    ]);
    if (totals.error) throw totals.error;
    const counts: Record<ReactionKey, number> = { vibe: 0, curious: 0, savage: 0, lol: 0 };
    for (const r of totals.data ?? []) counts[r.reaction] = Number(r.total);
    return { counts, mine: (mine.data?.reaction ?? null) as ReactionKey | null };
  } });
  const react = useMutation({
    mutationFn: async (key: ReactionKey) => {
      if (!uid) throw new Error("Sign in to vibe.");
      const next = reactions.data?.mine === key ? null : key;
      const { error: e } = next ? await supabase.from("feed_reactions").upsert({ post_id: id, user_id: uid, reaction: next }, { onConflict: "post_id,user_id" }) : await supabase.from("feed_reactions").delete().eq("post_id", id).eq("user_id", uid);
      if (e) throw e;
    },
    onSuccess: () => { void cache.invalidateQueries({ queryKey: ["post-reactions", id] }); void cache.invalidateQueries({ queryKey: ["vibe-feed"] }); },
    onError: e => setError(e instanceof Error ? e.message : "Reaction could not be saved."),
  });
  if (!post) return null;
  return <div role="dialog" aria-modal="true" aria-label="Post" className="fixed inset-0 z-[70] flex flex-col bg-background text-foreground">
    <header className="flex items-center justify-between border-b border-border px-4 py-3"><ProfileLink username={author} before={onClose} className="text-sm font-semibold hover:underline">@{author}</ProfileLink><Button variant="ghost" size="icon" aria-label="Close post" onClick={onClose}><X /></Button></header>
    <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col pt-4">
      <CommentThread kind="post" targetId={id} userId={uid} username={profile?.username} avatarUrl={profile?.avatar_url} beforeProfile={onClose}
        header={<>
          <article className="glass-card p-4">
            {post.body && <p className="text-sm">{post.body}</p>}
            {post.image && <img src={post.image} alt="Post attachment" className="mt-3 max-h-[60vh] w-full rounded-xl object-contain" />}
            {post.video && <video src={post.video} controls playsInline preload="metadata" className="mt-3 max-h-[60vh] w-full rounded-xl" />}
            <div className="mt-3 flex flex-wrap gap-2">{REACTIONS.map(r => <button key={r.key} onClick={() => react.mutate(r.key)} aria-label={r.label} className={cn("flex items-center gap-1 rounded-full border border-glass-border px-2.5 py-1 text-xs", reactions.data?.mine === r.key && "bg-gradient-vyzun text-primary-foreground")}><span aria-hidden>{r.emoji}</span>{reactions.data?.counts[r.key] ?? 0}</button>)}</div>
          </article>
          {error && <p role="alert" className="mt-2 text-center text-xs text-destructive">{error}</p>}
          <h3 className="mb-2 mt-5 text-sm font-semibold">Comments</h3>
        </>} />
    </div>
  </div>;
}
