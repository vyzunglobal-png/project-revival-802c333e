import { haptic } from "@/lib/feedback";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Ban, Bell, BellOff, EyeOff, Flag, MoreHorizontal, Pin, ArrowLeft, BadgeCheck, Copy, Crown, MapPin, Phone, Reply, ScanFace, Search, Send, Share2, ShieldCheck, Trash2, Video, X } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ChatInfoSheet, type SharedItem } from "./ChatInfoSheet";
import { UserSafetyDialogs, type ReportTarget } from "./UserSafetyDialogs";
import { auraMatchBanner } from "@/lib/aura-match";
import { DEFAULT_LOOK, readChatLooks, withinVanishWindow, writeChatLooks, type ChatLook } from "@/lib/chat-look";
import { Logo } from "./Logo";
import { ChatAvatar } from "@/components/vyzun/ChatAvatar";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useVyzunSession } from "@/hooks/use-vyzun-session";
import { useVyzun } from "@/lib/vyzun-store";
import { useBlockActions, useMyBlocks, useMyRestrictions, useRestrictionActions } from "@/lib/safety-actions";
import { safetyErrorMessage } from "@/lib/safety";
import { cn } from "@/lib/utils";
import { Link, useNavigate } from "@tanstack/react-router";
import { NAV_DESTINATIONS, extractNavMarker, parseNavIntent, type NavTarget } from "@/lib/vyzun-nav";
import { startDirectChat } from "@/lib/social";
import { prefetchChatThread } from "@/lib/prefetch";
import { ChatComposer } from "./ChatComposer";
import { ActionDialog } from "./ActionDialog";
import { PaidActionSheet, type PaidAction } from "./PaidActionSheet";
import { CHAT_MEDIA_BUCKET, chatMessageText, chatMessageShareText, parseAttachment } from "@/lib/chat-attachments";
import { AuraChatCard, MediaChatCard, ReelChatCard } from "./ChatCards";
import { compressImage } from "@/lib/image-compress";
import { uploadWithProgress } from "@/lib/upload";
import { MessageActionTrigger } from "./MessageActionTrigger";
import { GUIDE_ANSWERS, GUIDE_STARTERS, type GuideAction } from "@/lib/vyzun-guide";

const VIP_HALO: PaidAction = { title: "VIP Halo", price: "$4.99/mo", description: "A glowing VIP Halo on your Campus Map pin and profile. It appears only after a verified payment." };

function GuideActions({ actions, onHalo }: { actions: GuideAction[]; onHalo: () => void }) {
  return <div className="mt-3 flex flex-wrap gap-2" aria-label="Quick actions">{actions.map(action => {
    if (action === "map") return <Button key={action} asChild size="sm" variant="aiCta"><Link to="/secrets" search={{ tab: "map" }}><MapPin />Open Campus Map</Link></Button>;
    if (action === "scan") return <Button key={action} asChild size="sm" variant="aiCta"><Link to="/"><ScanFace />Scan Face Now</Link></Button>;
    if (action === "halo") return <Button key={action} size="sm" variant="aiCtaPremium" onClick={onHalo}><Crown />Buy VIP Halo</Button>;
    if (action === "reels") return <Button key={action} asChild size="sm" variant="aiCta"><Link to="/reels" search={{}}>Open Reels</Link></Button>;
    return <Button key={action} asChild size="sm" variant="aiCta"><Link to="/secrets" search={{}}>Open Secrets</Link></Button>;
  })}</div>;
}

const TASKS = [{ key: "guide", label: "App guide" }, { key: "hooks", label: "Video hooks" }, { key: "scripts", label: "Scripts" }, { key: "bio", label: "Bio" }, { key: "safety", label: "Brand safety" }] as const;
type Task = typeof TASKS[number]["key"];

const ICEBREAKERS = GUIDE_STARTERS;

type ChatRow = { id: string; kind: string; last_message_at: string | null };
type ChatMsg = { id: string; body: string | null; attachment?: unknown; sender_id: string; created_at: string; reply_to?: string | null; status?: "sending" | "failed" | undefined };
type ChatPref = { chat_id: string; muted: boolean; pinned_at: string | null; archived: boolean; cleared_at: string | null; deleted_at: string | null };
const SURPRISE_GIFT: PaidAction = { title: "Surprise Vibe Pack", price: "$1.99", description: "A surprise set of animated vibe stickers to send in chat. What a pack can contain is shown before you pay." };
const bubbleWrap = "w-fit min-w-0 max-w-full break-words [overflow-wrap:anywhere] [word-break:break-word]";

/** A callback whose identity never changes but always runs the latest version, so memoised children don't re-render. */
function useStable<A extends unknown[], R>(fn: (...args: A) => R) {
  const latest = useRef(fn);
  latest.current = fn;
  return useCallback((...args: A) => latest.current(...args), []);
}
type PeopleMap = Record<string, { id: string; username: string; display_name: string | null; avatar_url: string | null }>;

function ago(ts: string | null) {
  if (!ts) return "";
  const seconds = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

/** Shared full-screen and sheet content. No fabricated threads, unread counts or delivery states. */
export function MessagesView({ startWith }: { startWith?: string } = {}) {
  const { session, loading: sessionLoading } = useVyzunSession();
  const { update } = useVyzun();
  const blocks = useMyBlocks(session?.user.id);
  const restrictions = useMyRestrictions(session?.user.id);
  const { setRestriction } = useRestrictionActions(session?.user.id);
  const { setBlocked } = useBlockActions(session?.user.id);
  const [infoOpen, setInfoOpen] = useState(false);
  const [threadSearch, setThreadSearch] = useState<string | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [looks, setLooks] = useState<Record<string, ChatLook>>({});
  useEffect(() => { if (session?.user.id) setLooks(readChatLooks(session.user.id)); }, [session?.user.id]);
  const signIn = () => update({ onboarded: false });
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [active, setActive] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLElement>(null);
  const [call, setCall] = useState<null | "audio" | "video">(null);
  const [task, setTask] = useState<Task>("guide");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [answers, setAnswers] = useState<{ prompt: string; text: string; actions?: GuideAction[]; nav?: NavTarget }[]>([]);
  const [search, setSearch] = useState("");
  const [battle, setBattle] = useState(false);
  const [paid, setPaid] = useState<PaidAction | null>(null);
  const [menuFor, setMenuFor] = useState<ChatMsg | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMsg | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const lastCardTap = useRef<{ id: string; at: number } | null>(null);
  const threads = useQuery({
    queryKey: ["direct-chats", session?.user.id], enabled: !!session, retry: 1, staleTime: 15_000,
    queryFn: async () => {
      const uid = session?.user.id ?? "";
      const { data: chatRows, error } = await supabase.from("chats").select("id,kind,last_message_at").order("last_message_at", { ascending: false }).limit(30);
      if (error) throw error;
      const chats: ChatRow[] = chatRows ?? [];
      const ids = chats.map(chat => chat.id);
      if (!ids.length) return { chats, people: {} as PeopleMap, unread: {} as Record<string, number> };
      const [participants, unreadRows] = await Promise.all([
        supabase.from("chat_participants").select("chat_id,user_id").in("chat_id", ids).neq("user_id", uid),
        supabase.from("chat_messages").select("chat_id").in("chat_id", ids).neq("sender_id", uid).is("read_at", null).limit(500),
      ]);
      if (participants.error) throw participants.error;
      if (unreadRows.error) throw unreadRows.error;
      const memberIds = [...new Set((participants.data ?? []).map(row => row.user_id))];
      const { data: profiles, error: profileError } = memberIds.length
        ? await supabase.from("profiles").select("id,username,display_name,avatar_url").in("id", memberIds)
        : { data: [], error: null };
      if (profileError) throw profileError;
      const people: PeopleMap = {};
      for (const row of participants.data ?? []) {
        const profile = profiles?.find(item => item.id === row.user_id);
        if (profile) people[row.chat_id] = { id: profile.id, username: profile.username, display_name: profile.display_name, avatar_url: profile.avatar_url };
      }
      const unread: Record<string, number> = {};
      for (const row of unreadRows.data ?? []) unread[row.chat_id] = (unread[row.chat_id] ?? 0) + 1;
      return { chats, people, unread };
    },
  });
  const prefsKey = ["chat-prefs", session?.user.id] as const;
  const prefs = useQuery({ queryKey: prefsKey, enabled: !!session, staleTime: 60_000, queryFn: async () => {
    const { data, error } = await supabase.from("chat_preferences").select("chat_id,muted,pinned_at,archived,cleared_at,deleted_at");
    if (error) throw error;
    return Object.fromEntries((data ?? []).map(p => [p.chat_id, p])) as Record<string, ChatPref>;
  } });
  const [showArchived, setShowArchived] = useState(false);
  const [chatMenu, setChatMenu] = useState<string | null>(null);
  const press = useRef<{ timer: number; fired: boolean } | null>(null);
  /** Save one of my own chat settings; the list updates instantly and rolls back on failure. */
  async function setPref(chatId: string, patch: Partial<Omit<ChatPref, "chat_id">>) {
    const uid = session?.user.id;
    if (!uid) return;
    const before = cache.getQueryData<Record<string, ChatPref>>(prefsKey);
    const current = before?.[chatId] ?? { chat_id: chatId, muted: false, pinned_at: null, archived: false, cleared_at: null, deleted_at: null };
    cache.setQueryData<Record<string, ChatPref>>(prefsKey, prev => ({ ...prev, [chatId]: { ...current, ...patch } }));
    const { error } = await supabase.from("chat_preferences").upsert({ user_id: uid, ...current, ...patch, chat_id: chatId }, { onConflict: "user_id,chat_id" });
    if (error) { cache.setQueryData(prefsKey, before); setNotice("That change couldn't be saved. Try again."); }
  }
  function startPress(chatId: string) {
    press.current = { fired: false, timer: window.setTimeout(() => { if (press.current) press.current.fired = true; haptic(40); setChatMenu(chatId); }, 500) };
  }
  function endPress() { if (press.current) window.clearTimeout(press.current.timer); }
  const chatKey = (chatId: string | null) => ["direct-chat", session?.user.id, chatId] as const;
  const messages = useQuery({ queryKey: chatKey(active), enabled: !!session && !!active && active !== "ai", retry: 1, staleTime: Infinity,
    queryFn: async (): Promise<ChatMsg[]> => {
      const { data, error } = await supabase.from("chat_messages").select("id,body,sender_id,created_at,reply_to,attachment").eq("chat_id", active ?? "").is("deleted_at", null).gt("created_at", prefs.data?.[active ?? ""]?.cleared_at ?? "1970-01-01").order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return (data ?? []).reverse();
    },
  });

  // Open a chat requested from a profile ("Message" button).
  const started = useRef<string | null>(null);
  useEffect(() => {
    if (!startWith || started.current === startWith || sessionLoading) return;
    if (!session) { setNotice(`Sign in to message @${startWith}.`); return; }
    started.current = startWith;
    void startDirectChat(startWith).then(result => {
      if ("error" in result) { setNotice(result.error); return; }
      setActive(result.chatId);
      void cache.invalidateQueries({ queryKey: ["direct-chats", session.user.id] });
    });
  }, [startWith, session, sessionLoading, cache]);

  // Live delivery: one subscription; RLS only streams messages from my own chats.
  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) return;
    const channel = supabase
      .channel(`chat-messages-${uid}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, (payload) => {
        const row = payload.new as ChatMsg & { chat_id: string };
        cache.setQueryData<ChatMsg[]>(["direct-chat", uid, row.chat_id], (prev) => {
          if (!prev) return prev;
          if (prev.some(m => m.id === row.id)) return prev.map(m => (m.id === row.id ? { ...m, status: undefined } : m));
          return [...prev, { id: row.id, body: row.body, attachment: row.attachment ?? null, sender_id: row.sender_id, created_at: row.created_at, reply_to: row.reply_to ?? null }];
        });
        void cache.invalidateQueries({ queryKey: ["direct-chats", uid] });
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "chat_messages" }, (payload) => {
        const gone = (payload.old as { id?: string }).id;
        if (!gone) return;
        for (const [key, list] of cache.getQueriesData<ChatMsg[]>({ queryKey: ["direct-chat", uid] })) {
          if (list?.some(m => m.id === gone)) cache.setQueryData<ChatMsg[]>(key, list.filter(m => m.id !== gone));
        }
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [session?.user.id, cache]);

  // Mark received messages read while the chat is open.
  const lastId = messages.data?.[messages.data.length - 1]?.id;
  useEffect(() => {
    if (!session || !active || active === "ai" || !lastId) return;
    void supabase.rpc("mark_chat_read", { _chat_id: active }).then(() => cache.invalidateQueries({ queryKey: ["direct-chats", session.user.id] }));
  }, [session, active, lastId, cache]);

  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [lastId, answers.length, active]);

  // When the phone keyboard opens, the thread shrinks to the visible area so the composer stays above the keys.
  useEffect(() => {
    const view = window.visualViewport, el = thread.current;
    if (!active || !view || !el) return;
    const fit = () => { el.style.height = `${view.height}px`; el.style.top = `${view.offsetTop}px`; bottom.current?.scrollIntoView({ block: "end" }); };
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => { view.removeEventListener("resize", fit); view.removeEventListener("scroll", fit); el.style.height = ""; el.style.top = ""; };
  }, [active]);

  /** Optimistic send: shows instantly, confirms on save, marks failed on error. */
  async function sendChat(text: string): Promise<boolean> {
    const uid = session?.user.id;
    if (!uid || !active || active === "ai") return false;
    const chatId = active;
    const id = crypto.randomUUID();
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    const optimistic: ChatMsg = { id, body: text, sender_id: uid, created_at: new Date().toISOString(), reply_to: reply, status: "sending" };
    cache.setQueryData<ChatMsg[]>(chatKey(chatId), prev => [...(prev ?? []), optimistic]);
    const { error } = await supabase.from("chat_messages").insert({ id, chat_id: chatId, sender_id: uid, body: text, reply_to: reply });
    cache.setQueryData<ChatMsg[]>(chatKey(chatId), prev => (prev ?? []).map(m => (m.id === id ? { ...m, status: error ? "failed" : undefined } : m)));
    setNotice(error ? (safetyErrorMessage(error) ?? "Message not sent. Check your connection and tap retry.") : null);
    if (!error) void cache.invalidateQueries({ queryKey: ["direct-chats", uid] });
    return !error;
  }

  /** Photo, video or voice note: photos are shrunk on the device, the file goes to private chat storage, then the message is saved. */
  async function sendMedia(file: File, text: string, onProgress: (fraction: number) => void): Promise<boolean> {
    const uid = session?.user.id;
    if (!uid || !active || active === "ai") return false;
    const chatId = active;
    try {
      const ready = file.type.startsWith("image/") ? await compressImage(file) : file;
      const kind = ready.type.startsWith("image/") ? "image" as const : ready.type.startsWith("video/") ? "video" as const : "audio" as const;
      const ext = (ready.name.includes(".") ? ready.name.split(".").pop() ?? "" : "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || (kind === "audio" ? "webm" : kind === "video" ? "mp4" : "jpg");
      const path = `${uid}/${chatId}/${crypto.randomUUID()}.${ext}`;
      await uploadWithProgress(CHAT_MEDIA_BUCKET, path, ready, onProgress);
      const reply = replyTo?.id ?? null;
      const { error } = await supabase.from("chat_messages").insert({ chat_id: chatId, sender_id: uid, body: text || null, reply_to: reply, attachment: { type: "media", kind, bucket: CHAT_MEDIA_BUCKET, path, name: ready.name.slice(0, 80) } });
      if (error) {
        void supabase.storage.from(CHAT_MEDIA_BUCKET).remove([path]);
        setNotice(safetyErrorMessage(error) ?? "Your attachment couldn't be sent. It is still here — tap Send to try again.");
        return false;
      }
      setReplyTo(null); setNotice(null);
      void cache.invalidateQueries({ queryKey: chatKey(chatId) });
      void cache.invalidateQueries({ queryKey: ["direct-chats", uid] });
      return true;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "";
      setNotice(/^(Only|Images|Videos|That) /.test(detail) ? detail : "Your attachment couldn't be sent. It is still here — tap Send to try again.");
      return false;
    }
  }

  async function retry(message: ChatMsg) {
    if (!active) return;
    cache.setQueryData<ChatMsg[]>(chatKey(active), prev => (prev ?? []).filter(m => m.id !== message.id));
    await sendChat(message.body ?? "");
  }

  /** Unsend my own message: disappears instantly, restored if the server refuses. */
  async function unsend(message: ChatMsg) {
    if (!active) return;
    const chatId = active;
    const before = cache.getQueryData<ChatMsg[]>(chatKey(chatId));
    cache.setQueryData<ChatMsg[]>(chatKey(chatId), prev => (prev ?? []).filter(m => m.id !== message.id));
    if (message.status === "failed") return;
    const { error } = await supabase.from("chat_messages").delete().eq("id", message.id);
    if (error) { cache.setQueryData(chatKey(chatId), before); setNotice("Couldn't unsend. Try again."); }
  }
  async function copyText(text: string) {
    try { await navigator.clipboard.writeText(text); setNotice("Copied"); } catch { setNotice("Copy isn't available here."); }
  }
  async function shareText(text: string) {
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e instanceof DOMException && e.name === "AbortError") return; } }
    await copyText(text);
  }
  /**
   * "Clear messages only" empties the conversation on my side and keeps it in my list.
   * "Delete entire chat" also removes it from my list; a new message from the other person brings it back empty.
   * The other person keeps their own copy either way.
   */
  async function deleteChat(chatId: string, whole: boolean) {
    if (!session) return;
    setConfirmDelete(null);
    const now = new Date().toISOString();
    await setPref(chatId, whole ? { cleared_at: now, deleted_at: now, pinned_at: null, archived: false } : { cleared_at: now });
    if (whole) {
      cache.removeQueries({ queryKey: chatKey(chatId) });
      if (active === chatId) { setActive(null); setInfoOpen(false); }
      toast.success("Chat deleted.");
    } else {
      cache.setQueryData<ChatMsg[]>(chatKey(chatId), []);
      toast.success("Messages cleared.");
    }
  }
  function onCardTap(chatId: string) {
    if (press.current?.fired) { press.current = null; return; }
    setActive(chatId); setNotice(null);
  }

  function goTo(target: NavTarget) {
    const dest = NAV_DESTINATIONS[target];
    window.setTimeout(() => { void navigate({ to: dest.to, search: (dest.search ?? {}) as never }); }, 650);
  }

  const visibleChats = useMemo(() => {
    const query = search.trim().toLowerCase();
    const blocked = blocks.data;
    const p = prefs.data ?? {};
    const chats = (threads.data?.chats ?? []).filter(chat => {
      const id = threads.data?.people[chat.id]?.id;
      if (id && blocked?.has(id)) return false;
      // Restricted people can still write, but their chats stay out of my Messages.
      if (id && restrictions.data?.restrict.has(id)) return false;
      const pref = p[chat.id];
      // A deleted chat stays gone until someone sends a new message.
      if (pref?.deleted_at && (!chat.last_message_at || chat.last_message_at <= pref.deleted_at)) return false;
      return !!pref?.archived === showArchived;
    }).sort((a, b) => (p[b.id]?.pinned_at ?? "").localeCompare(p[a.id]?.pinned_at ?? ""));
    if (!query) return chats;
    return chats.filter(chat => (threads.data?.people[chat.id]?.username ?? "").toLowerCase().includes(query));
  }, [search, threads.data, blocks.data, restrictions.data, prefs.data, showArchived]);
  const archivedCount = (threads.data?.chats ?? []).filter(c => prefs.data?.[c.id]?.archived).length;

  async function send() {
    const prompt = draft.trim();
    if (!prompt || busy) return;
    setNotice(null);
    // Smart Action Navigation: obvious "take me to…" requests route instantly, even for guests.
    const intent = parseNavIntent(prompt);
    if (intent) {
      setAnswers(items => [...items, { prompt, text: `Taking you to ${NAV_DESTINATIONS[intent].label} ✨`, nav: intent }]);
      setDraft("");
      goTo(intent);
      return;
    }
    setBusy(true);
    setDraft("");
    const limit = session ? 2000 : 600;
    const history = answers.slice(session ? -4 : -2).flatMap(a => [{ role: "user" as const, content: a.prompt.slice(0, limit) }, { role: "assistant" as const, content: a.text.slice(0, limit) }]);
    const index = answers.length;
    // Show the question right away with an empty reply that fills in as words stream back.
    setAnswers(items => [...items, { prompt, text: "" }]);
    const patch = (text: string, nav?: NavTarget) => setAnswers(items => items.map((a, i) => (i === index ? { ...a, text, ...(nav ? { nav } : {}) } : a)));
    try {
      const res = await fetch("/api/public/vyzun-ai", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: prompt.slice(0, limit), context: task, history }),
      });
      if (!res.ok || !res.body) {
        const message = await res.text().catch(() => "");
        setAnswers(items => items.filter((_, i) => i !== index)); setDraft(prompt);
        setNotice(message || "VYZUN AI could not connect. Your prompt is still here.");
        return;
      }
      const reader = res.body.getReader(); const decoder = new TextDecoder(); let raw = ""; let frame = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        raw += decoder.decode(value, { stream: true });
        // Batch paints to one per animation frame so long replies stay smooth.
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; patch(raw.replace(/\[\[nav:[a-z]*\]?\]?\s*$/i, "")); });
      }
      if (frame) cancelAnimationFrame(frame);
      const { text, target } = extractNavMarker(raw);
      patch(text || "On it ✨", target ?? undefined);
      if (target) goTo(target);
    } catch {
      setAnswers(items => items.filter((_, i) => i !== index)); setDraft(prompt);
      setNotice("VYZUN AI could not connect. Your prompt is still here.");
    } finally { setBusy(false); }
  }

  function openAI(prompt?: string) {
    setActive("ai");
    setNotice(null);
    if (!prompt) return;
    const guide = GUIDE_ANSWERS[prompt as keyof typeof GUIDE_ANSWERS];
    if (guide) { setTask("guide"); setAnswers(items => [...items, { prompt, text: guide.text, actions: guide.actions }]); }
    else setDraft(prompt);
  }

  const person = active && active !== "ai" ? threads.data?.people[active] ?? null : null;
  const activePref = active ? prefs.data?.[active] : undefined;
  const activeLook = (active && looks[active]) || DEFAULT_LOOK;
  const isRestricted = !!person && !!restrictions.data?.restrict.has(person.id);
  const isBlocked = !!person && !!blocks.data?.has(person.id);
  const handle = person ? `@${person.username}` : "This person";
  // Direct chats already show who the person is, and no verified match score exists for them: the banner renders nothing.
  const matchBanner = auraMatchBanner({ official: active === "ai", anonymous: false, unmasked: true, score: null });
  const shownMessages = useMemo(() => {
    const kept = withinVanishWindow(messages.data ?? [], activeLook.vanish, Date.now());
    const term = threadSearch?.trim().toLowerCase();
    return term ? kept.filter(message => chatMessageText(message).toLowerCase().includes(term)) : kept;
  }, [messages.data, activeLook.vanish, threadSearch]);
  const shared: SharedItem[] = useMemo(() => (messages.data ?? []).flatMap(message => {
    const attachment = parseAttachment(message.attachment);
    if (attachment?.type === "reel") return [{ id: message.id, label: attachment.caption || `Reel by @${attachment.creator_username}`, detail: "Reel", reelId: attachment.reel_id }];
    if (attachment?.type === "aura") return [{ id: message.id, label: attachment.title, detail: `${attachment.score}% Aura` }];
    if (attachment?.type === "media") return [{ id: message.id, label: attachment.name || "Attachment", detail: attachment.kind, media: attachment }];
    return [];
  }), [messages.data]);
  function setLook(patch: Partial<ChatLook>) {
    const uid = session?.user.id;
    if (!uid || !active) return;
    setLooks(prev => { const next = { ...prev, [active]: { ...(prev[active] ?? DEFAULT_LOOK), ...patch } }; writeChatLooks(uid, next); return next; });
  }
  const stableSend = useStable(sendChat);
  const stableSendMedia = useStable(sendMedia);
  const openBattle = useCallback(() => setBattle(true), []);
  const openGift = useCallback(() => setPaid(SURPRISE_GIFT), []);
  async function toggleMute() {
    if (!active) return;
    const next = !activePref?.muted;
    await setPref(active, { muted: next });
    toast.success(next ? "Chat muted." : "Chat unmuted.");
  }
  async function toggleRestrict() {
    if (!person) return;
    const error = await setRestriction(person.id, "restrict", !isRestricted);
    if (error) { toast.error(error); return; }
    if (isRestricted) { toast.success(`${handle} is no longer restricted.`); return; }
    toast.success(`${handle} is restricted. Their chat is hidden from your Messages, and they aren't told.`);
    setInfoOpen(false); setActive(null);
  }
  async function toggleBlock() {
    if (!person) return;
    if (!isBlocked) { setConfirmBlock(true); return; }
    const error = await setBlocked(person.id, false);
    if (error) toast.error(error); else toast.success(`${handle} is unblocked.`);
  }

  return <section ref={thread} className={active ? "vz-chat-thread fixed inset-0 z-50 flex h-dvh flex-col overflow-hidden" : "space-y-4"}>
    {!active ? <>
      <button onClick={() => openAI()} className="glass-card relative w-full p-4 text-left tap active:tap-active">
        <span aria-hidden className="bg-gradient-secret absolute right-3 top-3 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider text-primary-foreground">PINNED ›</span>
        <div className="flex items-center gap-3">
          <Logo className="h-14 w-14 shrink-0 rounded-[24%] object-cover" />
          <span className="min-w-0">
            <span className="flex items-center gap-2 font-semibold">✨ VYZUN AI <BadgeCheck className="h-4 w-4 text-cyan" /></span>
            <span className="block text-xs text-muted-foreground">Verified Vibe Guide · always pinned first</span>
          </span>
        </div>
      </button>
      <label className="neon-search flex items-center gap-2 px-4 py-2.5">
        <Search className="h-4 w-4 shrink-0 text-cyan" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search chats" aria-label="Search chats" maxLength={30} className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
      </label>
      {!session && <div className="flex items-center justify-between gap-3 rounded-xl border border-glass-border p-3"><p className="text-sm text-muted-foreground">Sign in to start private 1:1 chats.</p><Button size="sm" className="bg-gradient-secret shrink-0" onClick={signIn}>Sign in to chat</Button></div>}
      {threads.isLoading && <div role="status" aria-label="Loading chats" className="space-y-2">{[0, 1, 2].map(i => <span key={i} className="vz-shimmer h-16 rounded-xl" />)}</div>}
      {threads.isError && <div role="alert" className="flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">Your chats couldn’t connect.</p><Button variant="outline" onClick={() => void threads.refetch()}>Retry</Button></div>}
      {session && threads.isSuccess && visibleChats.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{search.trim() ? "No chats match that name." : "No active chats yet."}</p>}
      {session && (archivedCount > 0 || showArchived) && <button type="button" onClick={() => setShowArchived(v => !v)} className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-sm text-muted-foreground"><Archive className="h-4 w-4" />{showArchived ? "← Back to chats" : `Archived (${archivedCount})`}</button>}
      {visibleChats.map((thread, i) => {
        const person = threads.data?.people[thread.id];
        const unread = threads.data?.unread[thread.id] ?? 0;
        const pref = prefs.data?.[thread.id];
        return <Button key={thread.id} variant="outline" onPointerDown={() => prefetchChatThread(cache, thread.id)} onTouchStart={() => startPress(thread.id)} onTouchEnd={endPress} onTouchMove={endPress} onContextMenu={e => { e.preventDefault(); endPress(); haptic(40); setChatMenu(thread.id); }} onClick={() => onCardTap(thread.id)} aria-label={`Chat with ${person?.username ? `@${person.username}` : "private chat"} · hold for options`} className="glass-surface vz-no-select h-auto w-full justify-start gap-3 rounded-2xl p-3">
          <ChatAvatar username={person?.username} avatarUrl={person?.avatar_url} />
          <span className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-semibold">{person?.username ? `@${person.username}` : `Private chat ${i + 1}`}</span>{thread.last_message_at && <span className="block text-[11px] text-muted-foreground">Active {ago(thread.last_message_at)} ago</span>}</span>
          {pref?.pinned_at && <Pin aria-label="Pinned" className="h-3.5 w-3.5 shrink-0 text-cyan" />}
          {pref?.muted && <BellOff aria-label="Muted" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
          {unread > 0 && <span aria-label={`${unread} unread`} className="bg-gradient-secret grid h-5 min-w-5 place-items-center rounded-full px-1 text-[10px] font-bold text-primary-foreground">{unread > 9 ? "9+" : unread}</span>}
        </Button>;
      })}
    </> : <div className="mx-auto flex h-full min-h-0 w-full max-w-lg flex-col px-4 pt-[env(safe-area-inset-top)]">
      <div className="vz-sticky-head grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
        <Button variant="ghost" size="icon" aria-label="Back to all chats" onClick={() => { setActive(null); setNotice(null); setThreadSearch(null); setInfoOpen(false); }}><ArrowLeft className="h-5 w-5" /></Button>
        {active === "ai"
          ? <h2 className="flex min-w-0 items-center gap-2"><Logo className="h-9 w-9 shrink-0 rounded-[24%] object-cover" /><span className="min-w-0"><span className="block truncate text-sm font-semibold">VYZUN AI</span><span className="block truncate text-[11px] text-muted-foreground">Verified Vibe Guide</span></span></h2>
          : <button type="button" disabled={!person} onClick={() => setInfoOpen(true)} aria-label={person ? `Chat info for ${person.display_name || person.username}` : "Chat info"} className="flex min-w-0 items-center gap-2 text-left active:opacity-80">
              <ChatAvatar username={person?.username} avatarUrl={person?.avatar_url} className="h-9 w-9 text-sm" />
              <span className="min-w-0"><span className="block truncate text-sm font-semibold">{person ? person.display_name || person.username : "Private chat"}</span>{person && <span className="block truncate text-[11px] text-muted-foreground">@{person.username}</span>}</span>
            </button>}
        {active === "ai" ? <span className="w-9" aria-hidden /> : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="More options"><MoreHorizontal className="h-5 w-5" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => setCall("audio")}><Phone />Audio call</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setCall("video")}><Video />Video call</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void toggleMute()}>{activePref?.muted ? <Bell /> : <BellOff />}{activePref?.muted ? "Unmute" : "Mute"}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setInfoOpen(true)}><ShieldCheck />Privacy & safety</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!person} onSelect={() => void toggleRestrict()}><EyeOff />{isRestricted ? "Unrestrict" : "Restrict"}</DropdownMenuItem>
              <DropdownMenuItem disabled={!person} onSelect={() => void toggleBlock()} className="text-destructive"><Ban />{isBlocked ? "Unblock" : "Block"}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setReport(person ? { kind: "user", targetId: person.id } : { kind: "chat", targetId: active })}><Flag />Report</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setConfirmDelete(active)} className="text-destructive"><Trash2 />Delete chat</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {active !== "ai" && threadSearch !== null && <label className="neon-search mt-1 flex shrink-0 items-center gap-2 px-4"><Search className="h-4 w-4 shrink-0 text-muted-foreground" /><input autoFocus value={threadSearch} onChange={event => setThreadSearch(event.target.value)} placeholder="Search in this chat" aria-label="Search in this chat" maxLength={60} className="w-full min-w-0 bg-transparent py-2 text-sm outline-hidden placeholder:text-muted-foreground" /><button type="button" aria-label="Close search" onClick={() => setThreadSearch(null)} className="grid h-7 w-7 shrink-0 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button></label>}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain py-3">
      {active === "ai" ? <>
        <div className="chat-ambience rounded-lg border border-magenta/30 p-4"><p className="text-sm leading-relaxed">Hey, I’m VYZUN AI ✨ your Verified Vibe Guide. Ask me anything — or say “take me to the map”, “open reels” or “go to my profile” and I’ll take you there.</p><div className="mt-3 flex flex-wrap gap-2">{ICEBREAKERS.map(prompt => <Button key={prompt} size="sm" variant="outline" className="h-auto whitespace-normal rounded-full text-left text-xs" onClick={() => openAI(prompt)}>{prompt}</Button>)}</div><GuideActions actions={["map", "scan", "halo"]} onHalo={() => setPaid(VIP_HALO)} /></div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="AI task">{TASKS.map(t => <Button key={t.key} size="sm" variant={task === t.key ? "default" : "outline"} onClick={() => setTask(t.key)}>{t.label}</Button>)}</div>
        <div className="min-h-40 space-y-4" aria-live="polite">{answers.map((answer, i) => <div key={i} className="space-y-2"><p className={cn("vz-bubble-out ml-auto max-w-[82%] rounded-2xl rounded-br-md px-4 py-2.5 text-sm", bubbleWrap)}>{answer.prompt}</p><div className={cn("mr-auto max-w-[82%] rounded-2xl rounded-bl-md border border-glass-border px-4 py-3", bubbleWrap)}>{answer.text ? <p className="whitespace-pre-wrap text-sm leading-relaxed">{answer.text}</p> : <span role="status" aria-label="VYZUN AI is typing" className="vz-typing inline-flex py-1"><span /><span /><span /></span>}{answer.actions && <GuideActions actions={answer.actions} onHalo={() => setPaid(VIP_HALO)} />}{answer.nav && <Button size="sm" variant="aiCta" className="mt-3" onClick={() => goTo(answer.nav!)}>Open {NAV_DESTINATIONS[answer.nav].label}</Button>}</div></div>)}</div>
      </> : <>
        {matchBanner && <div className="vz-mini-capsule flex h-8 items-center gap-2 rounded-full pl-3 pr-1 text-[11px]">
          <span className="min-w-0 flex-1 truncate font-semibold text-cyan">✨ Aura Match · {matchBanner.score}%</span>
          <button type="button" onClick={() => setPaid({ title: "Instant Identity Unmask", price: "$4.99", description: "Identity is revealed only with both participants’ consent and a verified mutual match." })} className="bg-gradient-brand h-6 shrink-0 rounded-full px-2.5 font-bold text-primary-foreground active:scale-95">$4.99 Unmask</button>
        </div>}
        {messages.isLoading && <div role="status" aria-label="Loading messages" className="space-y-2">{[60, 40, 70].map((w, i) => <span key={i} className={cn("vz-shimmer h-9 rounded-2xl", i % 2 && "ml-auto")} style={{ width: `${w}%` }} />)}</div>}
        {messages.isError && <p role="alert" className="text-sm text-destructive">Messages could not be loaded.</p>}
        {messages.isSuccess && shownMessages.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{threadSearch?.trim() ? "No messages match that search." : messages.data.length ? "Older messages are hidden by Disappearing messages." : "Say hi 👋 Messages arrive live."}</p>}
        <div className={cn("space-y-2", `vz-tint-${activeLook.tint}`)} aria-live="polite">{shownMessages.map(message => {
          const mine = message.sender_id === session?.user.id;
          const attachment = parseAttachment(message.attachment);
          const showText = !attachment || (attachment.type === "media" && !!message.body);
          return <div key={message.id} className={cn("flex w-full", mine ? "justify-end" : "justify-start")}>
            <div className={cn("flex w-fit min-w-0 max-w-[82%] flex-col gap-1", mine ? "ml-auto items-end" : "mr-auto items-start")}>
              {attachment?.type === "reel" ? <ReelChatCard reel={attachment} onActions={() => setMenuFor(message)} /> : attachment?.type === "aura" ? <AuraChatCard aura={attachment} /> : attachment?.type === "media" ? <MediaChatCard media={attachment} onActions={() => setMenuFor(message)} /> : null}
              {showText && <MessageActionTrigger onActions={() => setMenuFor(message)} className={cn("vz-msg-bubble block whitespace-pre-wrap rounded-2xl border border-glass-border px-4 py-2.5 text-left text-sm", bubbleWrap, mine ? "vz-bubble-out rounded-br-md" : "rounded-bl-md", message.status === "sending" && "opacity-70")}>
                {message.reply_to && (() => { const q = messages.data?.find(m => m.id === message.reply_to); return <span className="mb-1 block truncate border-l-2 border-magenta pl-2 text-[11px] opacity-80">{q ? chatMessageText(q) : "Original message"}</span>; })()}
                {message.body ?? "Media message"}
              </MessageActionTrigger>}
              {mine && message.status === "failed" ? <button onClick={() => void retry(message)} className="text-[11px] text-destructive underline">Not sent · Tap to retry</button> : <span className="text-[10px] text-muted-foreground">{message.status === "sending" ? "Sending…" : ago(message.created_at)}</span>}
            </div>
          </div>;
        })}</div>
      </>}
        <div ref={bottom} />
      </div>
      <div className="shrink-0 space-y-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
        {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        {active === "ai" ? <form onSubmit={e => { e.preventDefault(); void send(); }} className="flex items-end gap-2"><textarea value={draft} onChange={e => setDraft(e.target.value)} maxLength={2000} rows={2} aria-label="Message VYZUN AI" placeholder={task === "guide" ? "Ask anything — or say “open reels”…" : "What are you creating?"} className="min-w-0 flex-1 resize-none rounded-xl border border-glass-border bg-background px-3 py-2 text-sm" /><Button type="submit" aria-label="Send to VYZUN AI" disabled={busy || !draft.trim()} className="bg-gradient-brand h-11 w-11 shrink-0 rounded-full p-0"><Send className="h-4 w-4" /></Button></form> : <>
          {replyTo && <div className="vz-mini-capsule flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs"><Reply className="h-3.5 w-3.5 shrink-0 text-magenta" /><span className="min-w-0 flex-1 truncate">Replying to: {chatMessageText(replyTo)}</span><button aria-label="Cancel reply" onClick={() => setReplyTo(null)}><X className="h-4 w-4" /></button></div>}
          <ChatComposer onSend={stableSend} onSendMedia={stableSendMedia} onBattle={openBattle} onLoot={openGift} />
        </>}
      </div>
    </div>}
    {!active && notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    <ActionDialog title={battle ? "Aura Battle" : null} description="A holographic duel needs both participants’ shared Aura Cards and consent. No opponent score or match is available yet." onClose={() => setBattle(false)}><Button asChild className="bg-gradient-vyzun"><Link to="/">Create your Aura Card</Link></Button></ActionDialog>
    <PaidActionSheet action={paid} onClose={() => setPaid(null)} />
    {chatMenu && (() => { const pref = prefs.data?.[chatMenu]; const name = threads.data?.people[chatMenu]?.username; const close = () => setChatMenu(null); return <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]" onClick={close}>
      <div role="menu" aria-label="Chat actions" className="vz-msg-menu w-full max-w-sm overflow-hidden rounded-3xl p-2" onClick={e => e.stopPropagation()}>
        <p className="px-3 py-2 text-xs text-muted-foreground">{name ? `@${name}` : "Private chat"}</p>
        {[
          { label: pref?.muted ? "🔔 Unmute" : "🔇 Mute", run: () => void setPref(chatMenu, { muted: !pref?.muted }) },
          { label: pref?.pinned_at ? "📌 Unpin" : "📌 Pin", run: () => void setPref(chatMenu, { pinned_at: pref?.pinned_at ? null : new Date().toISOString() }) },
          { label: pref?.archived ? "📦 Unarchive" : "📦 Archive Chat", run: () => void setPref(chatMenu, { archived: !pref?.archived }) },
          { label: "🗑️ Delete Chat", danger: true, run: () => setConfirmDelete(chatMenu) },
        ].map(item => <button key={item.label} role="menuitem" onClick={() => { item.run(); close(); }} className={cn("flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-sm font-medium active:bg-muted", item.danger && "text-destructive")}>{item.label}</button>)}
      </div>
    </div>; })()}
    {menuFor && <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]" onClick={() => setMenuFor(null)}>
      <div role="menu" aria-label="Message actions" className="vz-msg-menu w-full max-w-sm overflow-hidden rounded-3xl p-2" onClick={e => e.stopPropagation()}>
        <p className="line-clamp-2 px-3 py-2 text-xs text-muted-foreground">{chatMessageText(menuFor)}</p>
        {[
          ...(menuFor.sender_id === session?.user.id ? [{ label: "Unsend", icon: Trash2, danger: true, run: () => void unsend(menuFor) }] : []),
          { label: "Copy Text", icon: Copy, run: () => void copyText(chatMessageText(menuFor)) },
          { label: "Reply", icon: Reply, run: () => setReplyTo(menuFor) },
          { label: "Share Message", icon: Share2, run: () => void shareText(chatMessageShareText(menuFor, window.location.origin)) },
        ].map(({ label, icon: Icon, run, ...rest }) => <Button variant="ghost" key={label} role="menuitem" onClick={() => { run(); setMenuFor(null); }} className={cn("h-auto w-full justify-start gap-3 rounded-2xl px-3 py-3 text-sm font-medium active:bg-muted", "danger" in rest && "text-destructive")}><Icon className="h-4 w-4" />{label}</Button>)}
      </div>
    </div>}
    <ChatInfoSheet person={infoOpen ? person : null} onClose={() => setInfoOpen(false)} muted={!!activePref?.muted} onMute={() => void toggleMute()} look={activeLook} onLook={setLook} shared={shared} onSearch={() => setThreadSearch("")} restricted={isRestricted} blocked={isBlocked} onRestrict={() => void toggleRestrict()} onBlock={() => void toggleBlock()} onReport={() => { if (person) setReport({ kind: "user", targetId: person.id }); }} />
    <UserSafetyDialogs me={session?.user.id} userId={person?.id} handle={handle} report={report} onReportClose={() => setReport(null)} confirmBlock={confirmBlock} onBlockClose={() => setConfirmBlock(false)} onBlocked={() => { setInfoOpen(false); setActive(null); }} />
    <ActionDialog title={confirmDelete ? "Delete this chat?" : null} description="This changes only your side. The other person keeps their copy of the conversation." onClose={() => setConfirmDelete(null)}>
      {confirmDelete && <div className="grid gap-2">
        <Button variant="outline" className="h-auto flex-col items-start gap-0.5 whitespace-normal py-3 text-left" onClick={() => void deleteChat(confirmDelete, false)}><span className="font-semibold">Clear messages only</span><span className="text-xs font-normal text-muted-foreground">Empties the conversation and keeps the chat in your list.</span></Button>
        <Button variant="destructive" className="h-auto flex-col items-start gap-0.5 whitespace-normal py-3 text-left" onClick={() => void deleteChat(confirmDelete, true)}><span className="font-semibold">Delete entire chat</span><span className="text-xs font-normal opacity-90">Removes the chat and all its messages from your Messages.</span></Button>
      </div>}
    </ActionDialog>
    <ActionDialog title={call ? (call === "audio" ? "Audio call" : "Video call") : null} description={`${call === "video" ? "Video" : "Audio"} calls with ${handle} aren't switched on yet, so no call was placed.`} onClose={() => setCall(null)}>
      <div className="flex flex-col items-center gap-3">
        <ChatAvatar username={person?.username} avatarUrl={person?.avatar_url} className="h-20 w-20 text-2xl" />
        <p className="text-sm font-semibold">{person ? person.display_name || person.username : "Private chat"}</p>
        <Button className="w-full" onClick={() => setCall(null)}>Message instead</Button>
      </div>
    </ActionDialog>
  </section>;
}
