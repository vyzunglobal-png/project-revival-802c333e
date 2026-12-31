/** Comments on a Vibe Feed post or a Reel, shown as one-level threads. */
export type CommentKind = "post" | "reel";
export type CommentRow = {
  id: string; body: string; user_id: string; created_at: string; parent_id: string | null;
  username?: string | undefined; avatar_url?: string | null | undefined;
  likes: number; liked: boolean; status?: "sending" | undefined;
};
export type CommentThread = CommentRow & { replies: CommentRow[] };

export const commentsKey = (kind: CommentKind, targetId: string | null) => ["comments", kind, targetId] as const;

/** Newest comments first; replies under their comment, oldest first. A reply whose comment is missing stands alone. */
export function buildThreads(rows: CommentRow[]): CommentThread[] {
  const byTime = (a: CommentRow, b: CommentRow) => Date.parse(a.created_at) - Date.parse(b.created_at);
  const roots = new Map<string, CommentThread>();
  for (const row of rows) if (!row.parent_id) roots.set(row.id, { ...row, replies: [] });
  for (const row of rows) {
    if (!row.parent_id) continue;
    const parent = roots.get(row.parent_id);
    if (parent) parent.replies.push(row); else roots.set(row.id, { ...row, replies: [] });
  }
  const list = [...roots.values()].sort((a, b) => byTime(b, a));
  for (const thread of list) thread.replies.sort(byTime);
  return list;
}

/** The comment a reply attaches to: threads are one level deep, so a reply to a reply joins the same thread. */
export const threadRootId = (comment: Pick<CommentRow, "id" | "parent_id">) => comment.parent_id ?? comment.id;

/** Only the author removes a comment; the Reel's creator may also clear comments on their Reel. */
export function commentActions(comment: Pick<CommentRow, "user_id">, viewerId: string | undefined, canModerate = false) {
  const own = !!viewerId && comment.user_id === viewerId;
  return { canDelete: own || (!!viewerId && canModerate), canReport: !!viewerId && !own };
}

export function commentAgo(ts: string, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - new Date(ts).getTime()) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** Up to two letters for the picture box when someone has no photo. */
export function commentInitials(username: string | null | undefined) {
  const parts = (username ?? "").split(/[._\s]+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}` : (parts[0] ?? "").slice(0, 2);
  return letters.toUpperCase() || "V";
}
