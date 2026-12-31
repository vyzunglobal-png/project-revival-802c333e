import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { signMedia } from "@/lib/reel-feed";
import { CHAT_MEDIA_BUCKET, type AuraAttachment, type MediaAttachment, type ReelAttachment } from "@/lib/chat-attachments";
import { ChatAvatar } from "./ChatAvatar";
import { MessageActionTrigger } from "./MessageActionTrigger";

/** Instagram-style vertical Reel card; resolves a fresh video link because stored links expire. */
export function ReelChatCard({ reel, onActions }: { reel: ReelAttachment; onActions: () => void }) {
  const fresh = useQuery({ queryKey: ["chat-reel", reel.reel_id], staleTime: 4 * 60_000, queryFn: async () => {
    const { data, error } = await supabase.from("reels").select("id,video_url,video_path,media_bucket,thumbnail_url,cover_path,cover_bucket").eq("id", reel.reel_id).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const [signed] = await signMedia([data]);
    return signed ?? null;
  } });
  const video = fresh.data?.video_url ?? reel.video_url;
  const poster = fresh.data?.thumbnail_url ?? undefined;
  if (fresh.isSuccess && !fresh.data) return <MessageActionTrigger onActions={onActions} className="rounded-2xl border border-glass-border px-4 py-3 text-xs text-muted-foreground">This Reel is no longer available.</MessageActionTrigger>;
  return <div className="relative w-44">
    <MessageActionTrigger onActions={onActions} className="relative block aspect-[9/16] w-full overflow-hidden rounded-2xl border border-glass-border bg-muted p-0">
    {video ? <video src={`${video}#t=0.1`} poster={poster} muted playsInline preload="metadata" className="h-full w-full object-cover" /> : <span className="vz-shimmer block h-full w-full" />}
    <span className="absolute inset-x-0 top-0 flex items-center gap-1.5 bg-linear-to-b from-background/80 to-transparent p-2"><ChatAvatar username={reel.creator_username} avatarUrl={reel.creator_avatar} className="h-6 w-6 text-[10px]" /><span className="truncate text-[11px] font-semibold">@{reel.creator_username}</span></span>
    {reel.caption && <span className="absolute inset-x-0 bottom-0 line-clamp-2 bg-linear-to-t from-background/85 to-transparent p-2 text-[11px]">{reel.caption}</span>}
    </MessageActionTrigger>
    <Link to="/reels" search={{ reel: reel.reel_id }} aria-label={`Play Reel by @${reel.creator_username}`} className="absolute left-1/2 top-1/2 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-background/60 backdrop-blur-sm"><Play className="h-6 w-6 fill-current" /></Link>
  </div>;
}

export function AuraChatCard({ aura }: { aura: AuraAttachment }) {
  return <Link to="/" aria-label={`Aura challenge: ${aura.score}%. Beat my Aura`} className="block w-52 overflow-hidden rounded-2xl border border-glass-border p-4 text-primary-foreground" style={{ background: `linear-gradient(140deg, ${aura.colors[0]}, ${aura.colors[1]})` }}>
    <p className="text-[10px] font-bold uppercase tracking-widest opacity-80">Aura Challenge</p>
    <p className="mt-1 font-display text-4xl font-bold">{aura.score}%</p>
    <p className="text-sm font-semibold">{aura.title}</p>
    <dl className="mt-2 grid grid-cols-2 gap-x-2 text-[11px] opacity-90">{([["Creativity", aura.creativity], ["Depth", aura.depth], ["Confidence", aura.confidence], ["Energy", aura.energy]] as const).map(([k, v]) => <div key={k} className="flex justify-between"><dt>{k}</dt><dd className="font-bold">{v}</dd></div>)}</dl>
    <p className="mt-3 rounded-full bg-background/30 py-1 text-center text-xs font-bold">Beat my Aura ➔ VYZUN</p>
  </Link>;
}


/** Fresh one-hour link for a chat file; only the two people in the chat can get one. */
export function useChatMediaUrl(path: string) {
  return useQuery({ queryKey: ["chat-media", path], staleTime: 50 * 60_000, gcTime: 55 * 60_000, retry: 1, queryFn: async () => {
    const { data, error } = await supabase.storage.from(CHAT_MEDIA_BUCKET).createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  } });
}

/** A photo, video or voice note sent in a chat. */
export function MediaChatCard({ media, onActions }: { media: MediaAttachment; onActions: () => void }) {
  const link = useChatMediaUrl(media.path);
  if (link.isError) return <MessageActionTrigger onActions={onActions} className="rounded-2xl border border-glass-border px-4 py-3 text-xs text-muted-foreground">This attachment is no longer available.</MessageActionTrigger>;
  if (!link.data) return <span role="status" aria-label="Loading attachment" className={media.kind === "audio" ? "vz-shimmer block h-12 w-56 rounded-full" : "vz-shimmer block h-44 w-52 rounded-2xl"} />;
  if (media.kind === "image") return <MessageActionTrigger onActions={onActions} className="block w-56 max-w-full overflow-hidden rounded-2xl border border-glass-border p-0"><img src={link.data} alt={media.name || "Photo"} loading="lazy" decoding="async" className="max-h-72 w-full object-cover" /></MessageActionTrigger>;
  if (media.kind === "video") return <video src={`${link.data}#t=0.1`} controls playsInline preload="metadata" aria-label={media.name || "Video"} className="max-h-72 w-56 max-w-full rounded-2xl border border-glass-border bg-muted" />;
  return <audio src={link.data} controls preload="metadata" aria-label="Voice note" className="h-11 w-60 max-w-full" />;
}
