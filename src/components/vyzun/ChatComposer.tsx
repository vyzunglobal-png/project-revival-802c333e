import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Camera, Gift, ImagePlus, Mic, Plus, Send, Smile, Square, Swords, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionDialog } from "./ActionDialog";
import { validChatPreview } from "@/lib/chat-media";

/** Tallest the message box grows before it scrolls inside itself. */
const MAX_BOX_PX = 130;

type Props = {
  onBattle: () => void;
  onLoot: () => void;
  onSend?: ((text: string) => Promise<boolean>) | undefined;
  /** Sends a photo, video or voice note with an optional caption; reports upload progress from 0 to 1. */
  onSendMedia?: ((file: File, text: string, onProgress: (fraction: number) => void) => Promise<boolean>) | undefined;
};

/** Text delivers live through `onSend`; a photo, video or voice note is previewed first and delivered through `onSendMedia`. */
export const ChatComposer = memo(function ChatComposer({ onBattle, onLoot, onSend, onSendMedia }: Props) {
  const [draft, setDraft] = useState("");
  const [picker, setPicker] = useState(false);
  const [tray, setTray] = useState(false);
  const [recording, setRecording] = useState(false);
  const [media, setMedia] = useState<{ url: string; type: string; name: string; file: File } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (recorder.current?.state === "recording") recorder.current.stop(); stream.current?.getTracks().forEach(track => track.stop()); }; }, []);
  useEffect(() => () => { if (media) URL.revokeObjectURL(media.url); }, [media]);

  // One row when empty; grows with the text up to MAX_BOX_PX, then scrolls.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    if (!el.scrollHeight) return;
    el.style.height = `${Math.min(el.scrollHeight, MAX_BOX_PX)}px`;
    el.style.overflowY = el.scrollHeight > MAX_BOX_PX ? "auto" : "hidden";
  }, [draft]);

  /** Puts the cursor back in the box on the next frame, so the phone keyboard stays open after Send. */
  function refocus() {
    requestAnimationFrame(() => box.current?.focus({ preventScroll: true }));
  }
  function preview(file?: File) {
    if (!file) return;
    if (!validChatPreview(file)) { setNotice("Choose a nonempty photo, video or audio file up to 20 MB."); return; }
    setMedia({ url: URL.createObjectURL(file), type: file.type, name: file.name, file });
  }
  async function record() {
    if (recording) { recorder.current?.stop(); return; }
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setNotice("Voice recording is unavailable in this browser."); return; }
      const audio = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { audio.getTracks().forEach(track => track.stop()); return; }
      stream.current = audio;
      const next = new MediaRecorder(audio); recorder.current = next;
      const parts: BlobPart[] = [];
      next.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
      next.onstop = () => { audio.getTracks().forEach(track => track.stop()); if (!alive.current) return; setRecording(false); preview(new File(parts, "voice-note.webm", { type: next.mimeType || "audio/webm" })); };
      next.start(); setRecording(true);
    } catch { setNotice("Microphone access was denied. Your draft is still here."); }
  }
  async function submit() {
    if (progress !== null) return;
    const text = draft.trim().slice(0, 2000);
    if (media) {
      if (!onSendMedia) { setNotice("Sign in and open a chat to send photos, videos and voice notes. Nothing was sent."); return; }
      setProgress(0);
      const sent = await onSendMedia(media.file, text, setProgress);
      if (!alive.current) return;
      setProgress(null);
      if (sent) { setMedia(null); setDraft(""); }
      refocus();
      return;
    }
    if (!onSend) { setNotice("Sign in and open a chat to send messages. Nothing was sent."); return; }
    if (!text) return;
    setDraft("");
    void onSend(text);
    refocus();
  }
  const busy = progress !== null;
  return <div className="space-y-2">
    {media && <div className="relative rounded-lg border border-cyan/30 p-3"><p className="mb-2 truncate text-xs text-muted-foreground">{busy ? `Sending… ${Math.round((progress ?? 0) * 100)}%` : `Ready to send · ${media.name}`}</p>{media.type.startsWith("image/") ? <img src={media.url} alt="Attachment preview" className="max-h-40 w-full object-contain" /> : media.type.startsWith("video/") ? <video src={media.url} controls className="max-h-40 w-full" /> : <audio src={media.url} controls className="w-full" />}<Button variant="ghost" size="icon" aria-label="Remove attachment" disabled={busy} onClick={() => setMedia(null)}><Trash2 /></Button></div>}
    {recording && <div role="status" className="flex h-12 items-center justify-center gap-1" aria-label="Recording voice note">{Array.from({ length: 18 }, (_, i) => <span key={i} className="voice-wave h-6 w-1 rounded-full bg-cyan" />)}</div>}
    {picker && <div className="flex flex-wrap gap-2 rounded-lg border border-glass-border p-2">{["✨", "🔥", "💜", "😂", "👀", "🫶", "🎉", "💎"].map(emoji => <Button variant="ghost" size="icon" key={emoji} onPointerDown={event => event.preventDefault()} onClick={() => setDraft(text => text + emoji)}>{emoji}</Button>)}</div>}
    {tray && <div className="vz-tray flex justify-around rounded-2xl p-2" role="menu" aria-label="Attach">{[
      { label: "Camera", icon: Camera, action: () => camera.current?.click() },
      { label: "Gallery", icon: ImagePlus, action: () => upload.current?.click() },
      { label: recording ? "Stop" : "Voice", icon: recording ? Square : Mic, action: () => void record() },
      { label: "Battle", icon: Swords, action: onBattle },
      { label: "Gift", icon: Gift, action: onLoot },
    ].map(({ label, icon: Icon, action }) => <button key={label} type="button" role="menuitem" onClick={() => { action(); setTray(false); }} className="flex flex-col items-center gap-1 text-[10px]"><span className="vz-share-circle !h-10 !w-10"><Icon className="h-4 w-4" /></span>{label}</button>)}</div>}
    <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="vz-capsule flex items-end gap-1.5 rounded-3xl p-1.5">
        <button type="button" aria-label="Attach" aria-expanded={tray} onClick={() => setTray(v => !v)} className={`vz-share-circle !h-9 !w-9 shrink-0 transition-transform ${tray ? "rotate-45" : ""}`}><Plus className="h-4 w-4" /></button>
        <button type="button" aria-label="Emoji" onPointerDown={event => event.preventDefault()} onClick={() => setPicker(v => !v)} className="grid h-9 w-9 shrink-0 place-items-center text-muted-foreground"><Smile className="h-5 w-5" /></button>
        <textarea
          ref={box}
          rows={1}
          enterKeyHint="send"
          maxLength={2000}
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }}
          aria-label="Message"
          placeholder={media ? "Add a caption…" : "Message..."}
          className="max-h-[130px] min-w-0 flex-1 resize-none self-center bg-transparent px-1 py-1.5 text-sm leading-5 outline-none placeholder:text-muted-foreground"
        />
        {draft.trim() || media
          // Keeping focus in the box on press is what stops the phone keyboard from closing.
          ? <button type="submit" disabled={busy} aria-label="Send private message" onPointerDown={event => event.preventDefault()} className="vz-share-circle vz-pop !h-9 !w-9 shrink-0 disabled:opacity-60"><Send className="h-4 w-4" /></button>
          : <button type="button" aria-label={recording ? "Stop recording" : "Record voice note"} onClick={() => void record()} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-foreground">{recording ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}</button>}
      </div>
    </form>
    <input ref={upload} type="file" accept="image/*,video/*,audio/*" className="hidden" onChange={event => { preview(event.target.files?.[0]); event.target.value = ""; }} />
    <input ref={camera} type="file" accept="image/*,video/*" capture="user" className="hidden" onChange={event => { preview(event.target.files?.[0]); event.target.value = ""; }} />
    <ActionDialog title={notice ? "Chat status" : null} description={notice ?? undefined} onClose={() => setNotice(null)} />
  </div>;
});
