import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Ban, BellOff, Bell, Copy, EyeOff, Flag, Ghost, MoreHorizontal, Send, Share2, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChatAvatar } from "./ChatAvatar";
import { UserSafetyDialogs, type ReportTarget } from "./UserSafetyDialogs";
import { useVyzunSession } from "@/hooks/use-vyzun-session";
import { useBlockActions, useMyBlocks, useMyRestrictions, useRestrictionActions } from "@/lib/safety-actions";
import { profileDisplayLink, profileLink, profileSharePayload } from "@/lib/vyzun-links";
import { cn } from "@/lib/utils";

export type MenuProfile = { id: string; username: string; displayName: string; avatarUrl: string | null; vibers: number | null; auraCards: number | null };

async function copyLink(link: string) {
  try { await navigator.clipboard.writeText(link); toast.success("Profile link copied."); }
  catch { toast.error("Copying isn't available here. Press and hold the link to copy it."); }
}

/** A shareable preview of a profile: photo, name, @handle, Vibers and Aura stats, and the vyzun.app/@handle address. */
export function ProfileShareDialog({ profile, onClose }: { profile: MenuProfile | null; onClose: () => void }) {
  const [origin, setOrigin] = useState("");
  const [canShare, setCanShare] = useState(false);
  useEffect(() => { setOrigin(window.location.origin); setCanShare(typeof navigator.share === "function"); }, []);
  if (!profile || !origin) return null;
  const payload = profileSharePayload(origin, { username: profile.username, displayName: profile.displayName, vibers: profile.vibers });
  const line = encodeURIComponent(`${payload.text} ${payload.url}`);
  async function share() {
    try { await navigator.share(payload); }
    catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) await copyLink(payload.url); }
  }
  const apps = [
    { label: "WhatsApp", href: `https://wa.me/?text=${line}` },
    { label: "X", href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(payload.text)}&url=${encodeURIComponent(payload.url)}` },
    { label: "Telegram", href: `https://t.me/share/url?url=${encodeURIComponent(payload.url)}&text=${encodeURIComponent(payload.text)}` },
    { label: "Messages", href: `sms:?&body=${line}` },
  ];
  return (
    <div role="dialog" aria-modal="true" aria-label={`Share @${profile.username}`} className="vz-dark-scope fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={onClose}>
      <div onClick={event => event.stopPropagation()} className="w-full max-w-sm rounded-t-3xl border border-border bg-popover p-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">Share profile</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full border border-border"><X className="h-4 w-4" /></button>
        </div>
        <div data-testid="profile-preview-card" className="mt-3 overflow-hidden rounded-2xl border border-border bg-[image:var(--app-background)] p-4 text-center">
          <ChatAvatar username={profile.username} avatarUrl={profile.avatarUrl} className="mx-auto h-20 w-20 text-2xl" />
          <p className="mt-3 truncate font-display text-lg font-bold">{profile.displayName}</p>
          <p className="truncate text-sm text-muted-foreground">@{profile.username}</p>
          <div className="mx-auto mt-3 grid max-w-[14rem] grid-cols-2 gap-2">
            <p className="rounded-xl border border-border py-2"><span className="block font-display text-base font-bold">{profile.vibers ?? "—"}</span><span className="text-[11px] text-muted-foreground">Vibers</span></p>
            <p className="rounded-xl border border-border py-2"><span className="block font-display text-base font-bold">{profile.auraCards ?? "—"}</span><span className="text-[11px] text-muted-foreground">Aura Cards</span></p>
          </div>
          <p className="text-gradient mt-3 truncate text-sm font-bold">{profileDisplayLink(profile.username)}</p>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {canShare
            ? <button type="button" onClick={() => void share()} className="vz-pill bg-gradient-vyzun text-primary-foreground"><Share2 className="h-4 w-4" />Share</button>
            : <a href={apps[0]!.href} target="_blank" rel="noreferrer" className="vz-pill bg-gradient-vyzun text-primary-foreground"><Send className="h-4 w-4" />WhatsApp</a>}
          <button type="button" onClick={() => void copyLink(payload.url)} className="vz-pill vz-pill-frost"><Copy className="h-4 w-4" />Copy link</button>
        </div>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {apps.slice(canShare ? 0 : 1).map(app => <a key={app.label} href={app.href} target="_blank" rel="noreferrer" className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold">{app.label}</a>)}
        </div>
      </div>
    </div>
  );
}

/** The "..." menu on someone else's profile: share, copy link, anonymous secret, mute, restrict, report, block. */
export function ProfileMenu({ profile, triggerClassName }: { profile: MenuProfile; triggerClassName?: string }) {
  const { session } = useVyzunSession();
  const me = session?.user.id;
  const navigate = useNavigate();
  const blocks = useMyBlocks(me);
  const restrictions = useMyRestrictions(me);
  const { setBlocked } = useBlockActions(me);
  const { setRestriction } = useRestrictionActions(me);
  const [open, setOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const handle = `@${profile.username}`;
  const muted = !!restrictions.data?.mute.has(profile.id);
  const restricted = !!restrictions.data?.restrict.has(profile.id);
  const blocked = !!blocks.data?.has(profile.id);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function signedIn(run: () => void) { if (!me) { toast("Sign in to do that."); return; } run(); }
  async function toggle(kind: "mute" | "restrict") {
    const on = kind === "mute" ? !muted : !restricted;
    const error = await setRestriction(profile.id, kind, on);
    if (error) { toast.error(error); return; }
    if (kind === "mute") toast.success(on ? `${handle} is muted. Their activity stays out of your notifications.` : `${handle} is unmuted.`);
    else toast.success(on ? `${handle} is restricted. Their chats are hidden from your Messages, and they aren't told.` : `${handle} is no longer restricted.`);
  }
  async function unblock() {
    const error = await setBlocked(profile.id, false);
    if (error) toast.error(error); else toast.success(`${handle} is unblocked.`);
  }

  const items = [
    { label: "Share profile", icon: Share2, run: () => setSharing(true) },
    { label: "Copy profile link", icon: Copy, run: () => void copyLink(profileLink(window.location.origin, profile.username)) },
    { label: "Send anonymous secret", icon: Ghost, run: () => void navigate({ to: "/secrets", search: { to: profile.username, tab: "inbox" } }) },
    { label: muted ? "Unmute user" : "Mute user", icon: muted ? Bell : BellOff, run: () => signedIn(() => void toggle("mute")) },
    { label: restricted ? "Unrestrict user" : "Restrict user", icon: EyeOff, run: () => signedIn(() => void toggle("restrict")) },
    { label: `Report ${handle}`, icon: Flag, run: () => signedIn(() => setReport({ kind: "user", targetId: profile.id })) },
    blocked
      ? { label: `Unblock ${handle}`, icon: ShieldCheck, run: () => signedIn(() => void unblock()) }
      : { label: `Block ${handle}`, icon: Ban, danger: true, run: () => signedIn(() => setConfirmBlock(true)) },
  ];

  return <>
    <Button variant="outline" size="icon" aria-label="More options" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(true)} className={cn("shrink-0", triggerClassName)}><MoreHorizontal className="h-4 w-4" /></Button>
    {open && (
      <div className="vz-dark-scope fixed inset-0 z-[60] flex items-end justify-center bg-black/60" onClick={() => setOpen(false)}>
        <div role="menu" aria-label={`Options for ${handle}`} onClick={event => event.stopPropagation()} className="w-full max-w-lg rounded-t-3xl border border-border bg-popover p-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
          <p className="truncate px-3 py-2 text-xs text-muted-foreground">{profile.displayName} · {handle}</p>
          {items.map(({ label, icon: Icon, run, ...rest }) => (
            <button key={label} type="button" role="menuitem" onClick={() => { setOpen(false); run(); }} className={cn("flex h-11 w-full items-center gap-3 rounded-2xl px-3 text-left text-sm font-medium active:bg-muted", "danger" in rest && "text-destructive")}>
              <Icon className="h-4 w-4 shrink-0" /><span className="min-w-0 truncate">{label}</span>
            </button>
          ))}
        </div>
      </div>
    )}
    <ProfileShareDialog profile={sharing ? profile : null} onClose={() => setSharing(false)} />
    <UserSafetyDialogs me={me} userId={profile.id} handle={handle} report={report} onReportClose={() => setReport(null)} confirmBlock={confirmBlock} onBlockClose={() => setConfirmBlock(false)} />
  </>;
}
