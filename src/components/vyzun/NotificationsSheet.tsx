import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { applyReadThrough, collapseNotes, isFeedNote } from "@/lib/notification-read";
import { Bell } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { myRestrictionsKey, useMyRestrictions } from "@/lib/safety-actions";

export type Note = { id: string; title: string; body: string | null; is_read: boolean; created_at: string; category?: string; actor_id?: string | null; payload?: unknown };
export const notificationsKey = (uid?: string) => ["notifications", uid] as const;
const readThroughKey = (uid: string) => ["notification-read-through", uid] as const;
const activityVisibleKey = (uid: string) => ["activity-visible", uid] as const;

export function clearNotifications(cache: QueryClient, uid: string) {
  const through = new Date().toISOString();
  cache.setQueryData(readThroughKey(uid), through);
  void cache.cancelQueries({ queryKey: notificationsKey(uid) });
  cache.setQueryData<Note[]>(notificationsKey(uid), prev => (prev ?? []).map(n => (n.is_read ? n : { ...n, is_read: true })));
  // Mark all unread notifications read in Cloud DB without client-clock skew filtering.
  void Promise.resolve(supabase.from("notifications").update({ is_read: true }).eq("user_id", uid).eq("is_read", false))
    .then(({ error }) => { if (error) toast.error("Activity read status couldn't sync. Open Activity again to retry."); })
    .catch(() => toast.error("Activity read status couldn't sync. Open Activity again to retry."));
}

export function useClearNotifications(uid: string | undefined, open = true) {
  const cache = useQueryClient();
  useEffect(() => {
    if (!open || !uid) return;
    cache.setQueryData<number>(activityVisibleKey(uid), count => (count ?? 0) + 1);
    clearNotifications(cache, uid);
    return () => { cache.setQueryData<number>(activityVisibleKey(uid), count => Math.max(0, (count ?? 1) - 1)); };
  }, [open, uid, cache]);
}

/** My notifications, kept fresh by one live subscription filtered to my own rows. */
export function useNotifications(uid?: string, live = false) {
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: notificationsKey(uid), enabled: !!uid, staleTime: 60_000,
    queryFn: async (): Promise<Note[]> => {
      const { data, error } = await supabase.from("notifications").select("id,title,body,is_read,created_at,category,actor_id,payload").neq("category", "message").order("created_at", { ascending: false }).limit(40);
      if (error) throw error;
      return applyReadThrough(data ?? [], uid ? cache.getQueryData<string>(readThroughKey(uid)) : undefined, !!uid && (cache.getQueryData<number>(activityVisibleKey(uid)) ?? 0) > 0);
    },
  });
  useEffect(() => {
    if (!uid || !live) return;
    const ch = supabase.channel(`notifications-${uid}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${uid}` }, payload => {
        const raw = payload.new as Note;
        if (!isFeedNote(raw)) return;
        const visible = (cache.getQueryData<number>(activityVisibleKey(uid)) ?? 0) > 0;
        const row = applyReadThrough([raw], cache.getQueryData<string>(readThroughKey(uid)), visible)[0];
        if (!row) return;
        cache.setQueryData<Note[]>(notificationsKey(uid), prev => (prev?.some(n => n.id === row.id) ? prev : [row, ...(prev ?? [])].slice(0, 30)));
        const muted = cache.getQueryData<{ mute: Set<string> }>(myRestrictionsKey(uid))?.mute;
        if (visible) clearNotifications(cache, uid);
        else if (!(row.actor_id && muted?.has(row.actor_id))) toast(row.title, row.body ? { description: row.body } : undefined);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: `user_id=eq.${uid}` }, payload => {
        const row = payload.new as Note;
        if (!isFeedNote(row)) return;
        const visible = (cache.getQueryData<number>(activityVisibleKey(uid)) ?? 0) > 0;
        // A repeated action refreshes its existing entry: it moves back to the top instead of adding a second row.
        const before = cache.getQueryData<Note[]>(notificationsKey(uid))?.find(n => n.id === row.id);
        const refreshed = !row.is_read && (!before || Date.parse(row.created_at) > Date.parse(before.created_at));
        cache.setQueryData<Note[]>(notificationsKey(uid), prev => applyReadThrough([row, ...(prev ?? []).filter(n => n.id !== row.id)].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 40), refreshed ? undefined : cache.getQueryData<string>(readThroughKey(uid)), visible));
        if (refreshed && visible) clearNotifications(cache, uid);
      })
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [uid, live, cache]);
  // Activity from people I muted stays out of my notifications.
  const muted = useMyRestrictions(uid).data?.mute;
  const data = useMemo(() => {
    if (!query.data) return query.data;
    return collapseNotes(muted?.size ? query.data.filter(note => !(note.actor_id && muted.has(note.actor_id))) : query.data);
  }, [query.data, muted]);
  return { ...query, data };
}

/** One app-wide live subscription: new Vibers, comments, mentions, map tags, Reel likes and Secret drops arrive instantly. */
export function LiveNotifications({ uid }: { uid?: string | undefined }) {
  useNotifications(uid, true);
  return null;
}

export function NotificationsSheet({ open, onClose, uid, onSignIn }: { open: boolean; onClose: () => void; uid?: string | undefined; onSignIn: () => void }) {
  const notes = useNotifications(uid);
  useClearNotifications(uid, open);
  return (
    <Sheet open={open} onOpenChange={o => { if (!o) onClose(); }}>
      <SheetContent side="right" className="w-full max-w-sm">
        <SheetHeader className="text-left"><SheetTitle>Notifications</SheetTitle><SheetDescription>New activity shows up here instantly.</SheetDescription></SheetHeader>
        <div className="mt-4 space-y-2 overflow-y-auto">
          {!uid && <button onClick={onSignIn} className="bg-gradient-brand w-full rounded-full py-2.5 text-sm font-semibold text-primary-foreground">Sign in to see notifications</button>}
          {uid && notes.isLoading && <div className="h-14 animate-pulse rounded-xl bg-muted" />}
          {uid && notes.isError && <p className="text-sm text-destructive">Notifications couldn't load.</p>}
          {uid && notes.isSuccess && (notes.data?.length ?? 0) === 0 && <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground"><Bell className="h-8 w-8" /><p className="text-sm">You're all caught up.</p></div>}
          {notes.data?.map(n => (
            <div key={n.id} className="rounded-xl border border-glass-border p-3">
              <p className="text-sm font-semibold">{n.title}</p>
              {n.body && <p className="text-xs text-muted-foreground">{n.body}</p>}
              <p className="mt-1 text-[10px] text-muted-foreground">{new Date(n.created_at).toLocaleString()}</p>
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
